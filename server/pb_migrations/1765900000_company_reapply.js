/// <reference path="../pb_data/types.d.ts" />

// Отклонённая заявка — отдельный статус компании «rejected». Раньше отказ ставил «blocked», как за нарушение: вход закрывался,
// и исправить данные компания не могла. Теперь она входит, видит причину (block_reason) и отправляет заявку снова
// (pb_hooks/reapply.pb.js). Права у неё те же, что у компании на проверке: каталог, заказы и товары закрыты.
//
// Уже отклонённые компании переводятся в новый статус. Их узнаём по журналу действий: последнее решение по компании — этот
// самый отказ с этой причиной. Если после отказа её разблокировали и заблокировали снова или в базе есть компания с таким
// же названием, она остаётся «blocked». Откат возвращает «blocked» всем.
const setValues = (app, values) => {
  const c = app.findCollectionByNameOrId("companies");
  c.fields.getByName("status").values = values;
  app.save(c);
};
const LIMIT = { label: "POST /api/zakup/company/reapply", maxRequests: 10, duration: 60 };
const setLimit = (app, on) => {
  const s = app.settings();
  const rest = s.rateLimits.rules.map((r) => ({ label: r.label, maxRequests: r.maxRequests, duration: r.duration, audience: r.audience }))
    .filter((r) => r.label !== LIMIT.label);
  s.rateLimits.rules = on ? [LIMIT].concat(rest) : rest;
  app.save(s);
};

migrate((app) => {
  setValues(app, ["pending", "active", "rejected", "blocked"]);
  setLimit(app, true);
  app.db().newQuery(
    "UPDATE companies SET status = 'rejected' WHERE status = 'blocked' AND block_reason != ''" +
    " AND (SELECT COUNT(*) FROM companies x WHERE x.name = companies.name) = 1" +
    " AND (SELECT a.action || '|' || a.reason FROM audit_log a WHERE a.target = companies.name AND a.action IN" +
    " ('Отклонил заявку компании', 'Заблокировал компанию', 'Разблокировал компанию', 'Одобрил компанию')" +
    " ORDER BY a.created DESC, a.rowid DESC LIMIT 1) = 'Отклонил заявку компании|' || block_reason"
  ).execute();
}, (app) => {
  app.db().newQuery("UPDATE companies SET status = 'blocked' WHERE status = 'rejected'").execute();
  setLimit(app, false);
  setValues(app, ["pending", "active", "blocked"]);
});
