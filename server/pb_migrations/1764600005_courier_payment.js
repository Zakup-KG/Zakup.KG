/// <reference path="../pb_data/types.d.ts" />

// Доставщик при доставке отмечает оплату: заказ «сразу» оплачен (paid) или по просьбе магазина в отсрочку (payment).
// Проверки — в pb_hooks/orders.pb.js. Здесь из правила доставщика убирается запрет на поле paid.
const FROM = "@request.body.status = 'delivered' && @request.body.courier:isset = false && @request.body.paid:isset = false";
const TO = "@request.body.status = 'delivered' && @request.body.courier:isset = false";
migrate((app) => {
  const c = app.findCollectionByNameOrId("orders");
  c.updateRule = c.updateRule.replace(FROM, TO);
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("orders");
  c.updateRule = c.updateRule.replace(TO, FROM);
  app.save(c);
});
