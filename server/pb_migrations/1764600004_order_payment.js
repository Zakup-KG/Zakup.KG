/// <reference path="../pb_data/types.d.ts" />

// Способ оплаты заказа, его выбирает магазин при заказе:
// now — сразу при получении, defer — в отсрочку (срок — payment_defer_days поставщика).
// У старых заказов поле пустое, они считаются «сразу».
migrate((app) => {
  const c = app.findCollectionByNameOrId("orders");
  c.fields.add(new SelectField({ name: "payment", maxSelect: 1, values: ["now", "defer"] }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("orders");
  c.fields.removeByName("payment");
  app.save(c);
});
