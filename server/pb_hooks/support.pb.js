/// <reference path="../pb_data/types.d.ts" />

// Поддержка, запросы на изменение, рассылки, журнал действий админов.

// ---------- Обращения ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  r.set("status", "open");
  r.set("closed_at", "");
  if (z.isUser(e)) {
    r.set("user", e.auth.id);
    r.set("company", e.auth.getString("company"));
    if (!r.getString("phone")) r.set("phone", e.auth.getString("phone"));
  } else if (!e.auth) {
    // «Забыли пароль» без входа: только телефон.
    r.set("kind", "password_reset");
    r.set("user", "");
    r.set("company", "");
    if (!r.getString("subject")) r.set("subject", "Сброс пароля");
  }
  e.next();
}, "support_tickets");

onRecordUpdateRequest((e) => {
  const r = e.record;
  if (r.getString("status") !== r.original().getString("status")) {
    r.set("closed_at", r.getString("status") === "closed" ? new DateTime() : "");
  }
  e.next();
}, "support_tickets");

// ---------- Запросы на изменение данных компании ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  const changes = r.get("changes");
  const keys = Object.keys(changes ? JSON.parse(toString(changes)) || {} : {});
  if (!keys.length) throw new BadRequestError("Нет изменений.");
  for (const k of keys) {
    if (z.COMPANY_REQUEST_FIELDS.indexOf(k) === -1) {
      throw new BadRequestError("Поле «" + k + "» нельзя изменить через запрос.");
    }
  }
  r.set("status", "new");
  r.set("decided_by", "");
  e.next();
}, "profile_change_requests");

onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  const from = r.original().getString("status");
  const to = r.getString("status");
  if (from === to) return e.next();
  if (from !== "new") throw new BadRequestError("По этому запросу уже есть решение.");

  if (z.isAdmin(e)) r.set("decided_by", e.auth.id);
  e.next();

  // Одобрено — переносим новые данные в компанию.
  if (to === "approved") {
    const changes = JSON.parse(toString(r.get("changes")));
    const company = e.app.findRecordById("companies", r.getString("company"));
    for (const k of Object.keys(changes)) {
      if (z.COMPANY_REQUEST_FIELDS.indexOf(k) === -1) continue;
      const v = changes[k];
      company.set(k, v !== null && typeof v === "object" && "new" in v ? v.new : v);
    }
    e.app.save(company);
  }
}, "profile_change_requests");

// ---------- Рассылки ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  if (z.isAdmin(e)) r.set("sent_by", e.auth.id);
  e.next();

  const audience = r.getString("audience");
  let filter = "status = 'active'";
  if (audience === "suppliers") filter += " && type = 'supplier'";
  if (audience === "shops") filter += " && type = 'shop'";
  const companies = e.app.findRecordsByFilter("companies", filter, "", 0, 0);
  for (const c of companies) {
    z.notify(e.app, { company: c.id, kind: "broadcast", text: r.getString("text") });
  }
}, "broadcasts");

// ---------- Журнал действий админов ----------
// Каждое действие админа (создание, изменение, удаление записи) само попадает в журнал.
onRecordCreateRequest((e) => {
  e.next();
  if (!e.auth || e.auth.collection().name !== "admins") return;
  const z = require(`${__hooks}/lib/zakup.js`);
  const d = z.describeAdminAction(e, "Создал");
  if (d) z.audit(e.app, e.auth.id, d.action, d.target, d.reason);
});

onRecordUpdateRequest((e) => {
  // describe() смотрит на original(), поэтому собираем описание до сохранения.
  const z = require(`${__hooks}/lib/zakup.js`);
  const isAdmin = z.isAdmin(e);
  const d = isAdmin ? z.describeAdminAction(e, "Изменил") : null;
  e.next();
  if (!isAdmin || !d) return;
  z.audit(e.app, e.auth.id, d.action, d.target, d.reason);
});

onRecordDeleteRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const isAdmin = z.isAdmin(e);
  const d = isAdmin ? z.describeAdminAction(e, "Удалил") : null;
  e.next();
  if (!isAdmin || !d) return;
  z.audit(e.app, e.auth.id, d.action, d.target, d.reason);
});
