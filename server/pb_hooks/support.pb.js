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
    // Вошедший пишет только от себя: «Забыли пароль» на чужой номер так не отправить.
    r.set("kind", "question");
    r.set("phone", e.auth.getString("phone"));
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
  const raw = r.get("changes");
  const changes = (raw ? JSON.parse(toString(raw)) : null) || {};
  const keys = Object.keys(changes);
  if (!keys.length) throw new BadRequestError("Нет изменений.");
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      if (tx.findRecordsByFilter("profile_change_requests", "company = {:c} && status = 'new'", "", 1, 0, { c: r.getString("company") }).length) {
        throw new BadRequestError("Прошлая заявка ещё на проверке. Дождитесь ответа Zakup.KG.");
      }
      // «Было» пишет сервер из карточки компании: по нему сотрудник Zakup.KG решает, одобрять ли запрос.
      const company = tx.findRecordById("companies", r.getString("company"));
      if (company.getString("status") === "rejected") {
        throw new BadRequestError("Заявка компании отклонена. Исправьте данные и отправьте её снова.");
      }
      const clean = {};
      for (const k of keys) {
        if (z.COMPANY_REQUEST_FIELDS.indexOf(k) === -1) {
          throw new BadRequestError("Поле «" + k + "» нельзя изменить через запрос.");
        }
        const v = changes[k];
        let next = v !== null && typeof v === "object" && "new" in v ? v.new : v;
        // Пределы — как у полей компании: заявку, которую потом нельзя одобрить, не принимаем сразу
        const max = { name: 200, city: 100 }[k] || 300;
        if (typeof next !== "string" || !next.trim() || next.length > max) throw new BadRequestError("Проверьте новые данные компании.");
        next = next.trim();
        if (k === "phone") next = z.normPhone(next);
        if (k === "phone" && !/^\+\d{9,15}$/.test(next)) throw new BadRequestError("Проверьте новые данные компании.");
        if (k === "inn" && !/^\d{14}$/.test(next)) throw new BadRequestError("ИНН: нужно 14 цифр");
        if (k === "inn" && z.innTaken(tx, next, company.id)) throw new BadRequestError("Такой ИНН уже зарегистрирован");
        clean[k] = { old: company.getString(k), new: next };
      }
      r.set("changes", clean);
      r.set("status", "new");
      r.set("decided_by", "");
      e.next();
    });
  } finally {
    e.app = app;
  }
}, "profile_change_requests");

onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  const from = r.original().getString("status");
  const to = r.getString("status");
  if (from === to) return e.next();
  if (from !== "new") throw new BadRequestError("По этому запросу уже есть решение.");

  if (z.isAdmin(e)) r.set("decided_by", e.auth.id);
  if (to !== "approved") return e.next();

  // Одобрено: сначала меняем компанию, потом отмечаем заявку, одной операцией. Новые данные не подошли (ИНН успел занять
  // другой) — заявка остаётся новой, и сотрудник видит почему. Раньше она отмечалась одобренной, а компания не менялась.
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      if (tx.findRecordById("profile_change_requests", r.id).getString("status") !== "new") {
        throw new BadRequestError("По этому запросу уже есть решение.");
      }
      const changes = JSON.parse(toString(r.get("changes")));
      const company = tx.findRecordById("companies", r.getString("company"));
      for (const k of Object.keys(changes)) {
        if (z.COMPANY_REQUEST_FIELDS.indexOf(k) === -1) continue;
        const v = changes[k];
        company.set(k, v !== null && typeof v === "object" && "new" in v ? v.new : v);
      }
      if (z.innTaken(tx, company.getString("inn"), company.id)) {
        throw new BadRequestError("Такой ИНН уже есть у другой компании. Данные не изменены: отклоните заявку и напишите причину.");
      }
      try {
        tx.save(company);
      } catch (_) {
        throw new BadRequestError("Новые данные не подошли, компания не изменена. Отклоните заявку и напишите причину.");
      }
      e.next();
    });
  } finally {
    e.app = app;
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
