/// <reference path="../pb_data/types.d.ts" />

// Секретный код доставки у каждого заказа — для «Доставки по QR».
// Код видит только магазин этого заказа (и админ Zakup.KG): он зашит в QR-код в заказе магазина.
// Доставщик узнаёт код, только отсканировав QR у магазина, и присылает его вместе с «доставлен»;
// без верного кода сервер доставку не примет (pb_hooks/orders.pb.js). id записи = id заказа.
const ADMIN = "(@request.auth.collectionName = 'admins' && @request.auth.active = true)";
const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
const SHOP_ONLY = ADMIN + " || (" + USER + " && @request.auth.role = 'shop' && order.shop = @request.auth.company)";

migrate((app) => {
  const orders = app.findCollectionByNameOrId("orders");
  const c = new Collection({
    type: "base",
    name: "order_secrets",
    listRule: SHOP_ONLY,
    viewRule: SHOP_ONLY,
    createRule: null, // создаёт только сервер
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "relation", name: "order", required: true, collectionId: orders.id, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "code", required: true, max: 20 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_order_secrets_order ON order_secrets (`order`)"],
  });
  app.save(c);
  // Коды для уже сделанных заказов
  const all = app.findAllRecords("orders");
  for (const o of all) {
    const s = new Record(c);
    s.set("id", o.id);
    s.set("order", o.id);
    s.set("code", $security.randomStringWithAlphabet(8, "abcdefghjkmnpqrstuvwxyz23456789"));
    app.save(s);
  }
}, (app) => {
  app.delete(app.findCollectionByNameOrId("order_secrets"));
});
