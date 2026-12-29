/// <reference path="../pb_data/types.d.ts" />

// Отклонённая заявка — отдельный статус компании «rejected». Раньше отказ ставил «blocked», как за нарушение: вход закрывался,
// и исправить данные компания не могла. Теперь она входит, видит причину (block_reason) и отправляет заявку снова
// (pb_hooks/reapply.pb.js). Права у неё те же, что у компании на проверке: каталог, заказы и товары закрыты.
//
// Уже отклонённые компании переводятся в новый статус. Их узнаём по журналу действий: тот же отказ с той же причиной.
// Откат возвращает им «blocked».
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
    "UPDATE companies SET status = 'rejected' WHERE status = 'blocked' AND block_reason != '' AND EXISTS (" +
    "SELECT 1 FROM audit_log a WHERE a.action = 'Отклонил заявку компании' AND a.target = companies.name AND a.reason = companies.block_reason)"
  ).execute();
}, (app) => {
  app.db().newQuery("UPDATE companies SET status = 'blocked' WHERE status = 'rejected'").execute();
  setLimit(app, false);
  setValues(app, ["pending", "active", "blocked"]);
});
