/// <reference path="../pb_data/types.d.ts" />

// Исправления после аудита (декабрь 2026).
//
// Вход действует 30 дней вместо 5: магазин, который заказывает раз в неделю, не вводит пароль каждый раз. Каждый запуск
// приложения продлевает срок. Смена пароля, блокировка и «Завершить сеансы» закрывают вход сразу, как и раньше.
// У админов — по-прежнему 5 дней.
//
// Доставщик. Магазин видит доставщика своих заказов. Прежнее условие «все заказы платформы — его и мои» было верно, только
// пока заказ один; теперь «есть хотя бы один такой заказ».
//
// Пакет — до 500 запросов вместо 100: заказ на 100 и больше товаров не отправлялся.
//
// Индексы: свежие товары, каталог по названию, список заказов и журнал в админке, заявки и обращения.
const DAY = 86400;
const OLD_COURIER = "@collection.orders:o.courier = id && @collection.orders:o.shop = @request.auth.company";
const NEW_COURIER = "@request.auth.company != '' && orders_via_courier.shop ?= @request.auth.company";
const INDEXES = [
  ["products", "CREATE INDEX idx_products_created ON products (created)"],
  ["products", "CREATE INDEX idx_products_name ON products (name, price)"],
  ["orders", "CREATE INDEX idx_orders_created ON orders (created)"],
  ["audit_log", "CREATE INDEX idx_audit_log_created ON audit_log (created)"],
  ["support_tickets", "CREATE INDEX idx_tickets_user ON support_tickets (user)"],
  ["profile_change_requests", "CREATE INDEX idx_change_requests_company ON profile_change_requests (company, status)"],
];
const nameOf = (sql) => sql.match(/INDEX\s+`?(\w+)/)[1];

function setUsers(app, days, from, to) {
  const u = app.findCollectionByNameOrId("users");
  if (u.viewRule.indexOf(from) === -1) throw new Error("users: не найдено условие про доставщика");
  u.listRule = u.listRule.replace(from, to);
  u.viewRule = u.viewRule.replace(from, to);
  u.authToken.duration = days * DAY;
  app.save(u);
}

function setBatch(app, max, seconds) {
  const s = app.settings();
  s.batch.maxRequests = max;
  s.batch.timeout = seconds;
  app.save(s);
}

migrate((app) => {
  setUsers(app, 30, OLD_COURIER, NEW_COURIER);
  setBatch(app, 500, 10);
  for (const [name, sql] of INDEXES) {
    const c = app.findCollectionByNameOrId(name);
    c.indexes = c.indexes.filter((i) => nameOf(i) !== nameOf(sql)).concat([sql]);
    app.save(c);
  }
}, (app) => {
  setUsers(app, 5, NEW_COURIER, OLD_COURIER);
  setBatch(app, 100, 3);
  for (const [name, sql] of INDEXES) {
    const c = app.findCollectionByNameOrId(name);
    c.indexes = c.indexes.filter((i) => nameOf(i) !== nameOf(sql));
    app.save(c);
  }
});
