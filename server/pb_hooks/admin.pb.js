/// <reference path="../pb_data/types.d.ts" />

// Действия админ-панели, которых нет в обычном API записей.
// Доступны только вошедшему активному админу; каждое действие пишется в журнал.

// Завершить все сеансы аккаунта: старые токены перестают работать, приложение покажет вход.
routerAdd("POST", "/api/zakup/users/{id}/logout", (e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  z.requireActiveAdmin(e);
  const user = e.app.findRecordById("users", e.request.pathValue("id"));
  user.refreshTokenKey();
  e.app.save(user);
  z.audit(e.app, e.auth.id, "Завершил сеансы", user.getString("name") + ", " + user.getString("phone"), "");
  return e.json(200, { ok: true });
}, $apis.requireAuth("admins"));

// Показать полный номер телефона. Список пользователей в админке показывает номер скрытым.
routerAdd("POST", "/api/zakup/users/{id}/phone", (e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  z.requireActiveAdmin(e);
  const user = e.app.findRecordById("users", e.request.pathValue("id"));
  z.audit(e.app, e.auth.id, "Открыл полный телефон", user.getString("name"), "");
  return e.json(200, { phone: user.getString("phone") });
}, $apis.requireAuth("admins"));
