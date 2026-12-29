/// <reference path="../pb_data/types.d.ts" />

// Повторная заявка: POST /api/zakup/company/reapply { name, inn, address, phone }.
// Zakup.KG отклонил заявку компании (status = rejected, причина — block_reason) → владелец исправляет данные и отправляет
// снова, компания опять «на проверке». Причина прошлого отказа остаётся до решения: её видит сотрудник Zakup.KG.
routerAdd("POST", "/api/zakup/company/reapply", (e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const u = e.auth, id = u.getString("company");
  if (u.getString("role") === "courier" || !id) throw new ForbiddenError("Заявку отправляет владелец компании.");
  if (u.getBool("blocked")) throw new ForbiddenError("Вход закрыт Zakup.KG.");
  const body = e.requestInfo().body || {};
  const text = (k) => (typeof body[k] === "string" ? body[k].trim() : "");
  const name = text("name"), inn = text("inn"), address = text("address"), phone = z.normPhone(text("phone"));
  if (!name || name.length > 200 || !address || address.length > 300 || !/^\+\d{9,15}$/.test(phone)) {
    throw new BadRequestError("Проверьте новые данные компании.");
  }
  if (!/^\d{14}$/.test(inn)) throw new BadRequestError("ИНН: нужно 14 цифр");

  e.app.runInTransaction((tx) => {
    const c = tx.findRecordById("companies", id);
    const status = c.getString("status");
    if (status === "pending") throw new BadRequestError("Заявка уже отправлена. Дождитесь ответа Zakup.KG.");
    if (status !== "rejected") throw new BadRequestError("Снова отправить можно только отклонённую заявку.");
    if (z.innTaken(tx, inn, id)) throw new BadRequestError("Такой ИНН уже зарегистрирован");
    const next = { name: name, inn: inn, address: address, phone: phone }, changes = {};
    for (const k in next) {
      changes[k] = { old: c.getString(k), new: next[k] };
      c.set(k, next[k]);
    }
    c.set("status", "pending");
    tx.save(c);
    // Прежний запрос на изменение данных больше не нужен: одобренный позже, он вернул бы старые данные.
    for (const r of tx.findRecordsByFilter("profile_change_requests", "company = {:c} && status = 'new'", "", 0, 0, { c: id })) tx.delete(r);
    // «Было → стало» для сотрудника Zakup.KG и для журнала (z.reapplyChanges). Решения по этой записи не нужно: данные уже в карточке.
    const log = new Record(tx.findCollectionByNameOrId("profile_change_requests"));
    log.load({ company: id, requested_by: u.id, changes: changes, status: "approved" });
    tx.save(log);
  });
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// Решение по заявке: компания получает уведомление (и push), причина отказа — в нём же.
// Решают по тем данным, которые видели: админка присылает их в seen. Компания успела их изменить — сотрудник проверяет снова.
onRecordUpdateRequest((e) => {
  const r = e.record, was = r.original(), from = was.getString("status"), to = r.getString("status");
  if (to === "active") r.set("block_reason", "");
  if (from === to || (from !== "pending" && from !== "rejected") || (to !== "active" && to !== "rejected")) return e.next();

  const seen = (e.requestInfo().body || {})["seen"] || {};
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      const now = tx.findRecordById("companies", r.id);
      const same = (f) => now.getString(f) === (typeof seen[f] === "string" ? seen[f] : was.getString(f));
      if (now.getString("status") !== from || !["name", "inn", "city", "address", "phone"].every(same)) {
        throw new BadRequestError("Заявка изменилась, пока была открыта. Проверьте данные ещё раз.");
      }
      e.next();
    });
  } finally {
    e.app = app;
  }
  const why = r.getString("block_reason").trim().replace(/\.+$/, "");
  try {
    require(`${__hooks}/lib/zakup.js`).notify(e.app, {
      company: r.id, kind: "broadcast",
      text: to === "active" ? "Компания проверена, можно работать"
        : "Заявка отклонена" + (why ? ": " + (why.length > 380 ? why.slice(0, 379) + "…" : why) : "") + ". Исправьте данные в профиле и отправьте снова.",
    });
  } catch (err) {
    e.app.logger().warn("Уведомление о решении по заявке не отправлено", "error", String(err)); // само решение уже сохранено
  }
}, "companies");
