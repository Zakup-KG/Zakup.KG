/// <reference path="../pb_data/types.d.ts" />

// Push-уведомления на телефон при закрытом приложении. Как устроено — pb_hooks/lib/push.js,
// как включить — server/deploy/README.md, раздел «Push-уведомления».

// Уведомление из колокольчика сохранено → push тому же получателю.
onRecordAfterCreateSuccess((e) => {
  e.next();
  try {
    const r = e.record;
    require(`${__hooks}/lib/push.js`).enqueue(e.app, { company: r.getString("company"), user: r.getString("user") }, r.getString("text"), r.getString("order"));
  } catch (err) {
    e.app.logger().warn("Push не поставлен в очередь", "error", String(err)); // заказ из-за push не ломается
  }
}, "notifications");

// Ответ поддержки → push автору обращения. Без текста ответа: push идёт через Google, переписка туда не попадает.
onRecordAfterCreateSuccess((e) => {
  e.next();
  try {
    const r = e.record;
    if (!r.getString("admin")) return;
    const user = e.app.findRecordById("support_tickets", r.getString("ticket")).getString("user");
    if (user) require(`${__hooks}/lib/push.js`).enqueue(e.app, { user: user }, "Новый ответ поддержки. Откройте приложение, чтобы прочитать", "");
  } catch (err) {
    e.app.logger().warn("Push не поставлен в очередь", "error", String(err));
  }
}, "ticket_messages");

// Вход пользователя стал недействителен (сменил пароль, заблокирован, сеансы завершены) → его телефоны больше не получают
// push. После нового входа приложение пришлёт телефон снова.
onRecordUpdate((e) => {
  const was = e.record.original().getString("tokenKey");
  e.next();
  if (e.record.getString("tokenKey") === was) return;
  for (const d of e.app.findRecordsByFilter("push_devices", "user = {:u}", "", 0, 0, { u: e.record.id })) e.app.delete(d);
}, "users");

// Приложение после входа: «шлите push на этот телефон». Один телефон — один аккаунт: прежняя привязка снимается.
routerAdd("POST", "/api/zakup/push/register", (e) => {
  const body = e.requestInfo().body || {};
  const fid = String(body["fid"] || "");
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(fid)) throw new BadRequestError("Неверный номер установки.");
  e.app.runInTransaction((tx) => {
    for (const d of tx.findRecordsByFilter("push_devices", "fid = {:f}", "", 0, 0, { f: fid })) tx.delete(d);
    // Не больше 10 телефонов на аккаунт: самые старые убираем
    for (const d of tx.findRecordsByFilter("push_devices", "user = {:u}", "-created", 0, 9, { u: e.auth.id })) tx.delete(d);
    const r = new Record(tx.findCollectionByNameOrId("push_devices"));
    r.load({ user: e.auth.id, fid: fid, platform: String(body["platform"] || "").slice(0, 20) });
    tx.save(r);
  });
  return e.json(200, { enabled: require(`${__hooks}/lib/push.js`).enabled() });
}, $apis.requireAuth("users"));

// Выход из аккаунта: этот телефон больше не получает push.
routerAdd("POST", "/api/zakup/push/unregister", (e) => {
  const fid = String((e.requestInfo().body || {})["fid"] || "");
  for (const d of e.app.findRecordsByFilter("push_devices", "fid = {:f} && user = {:u}", "", 0, 0, { f: fid, u: e.auth.id })) e.app.delete(d);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// Отправка очереди: сервер вызывает сам себя (lib/push.js, kick). Без секрета из памяти сервера — «не найдено».
routerAdd("POST", "/api/zakup/push/flush", (e) => {
  const secret = e.app.store().get("push-secret");
  if (!secret || !$security.equal(e.request.header.get("X-Zakup-Push"), secret)) throw new NotFoundError();
  return e.json(200, { sent: require(`${__hooks}/lib/push.js`).flush(e.app) });
});

// Запасной путь и повторы: раз в минуту.
cronAdd("zakup-push", "* * * * *", () => {
  try {
    require(`${__hooks}/lib/push.js`).flush($app);
  } catch (err) {
    $app.logger().warn("Push: очередь не разобрана", "error", String(err));
  }
});
