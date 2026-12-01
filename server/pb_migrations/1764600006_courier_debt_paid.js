/// <reference path="../pb_data/types.d.ts" />

// Погашение долга по отсрочке может отметить и доставщик этого заказа (и поставщик, как раньше).
// Доставщику можно только поставить paid = true у своего доставленного неоплаченного заказа в отсрочку.
const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
const COURIER_DEBT = " || (" + USER + " && @request.auth.role = 'courier' && courier = @request.auth.id" +
  " && status = 'delivered' && payment = 'defer' && paid = false && @request.body.paid = true" +
  " && @request.body.status:isset = false && @request.body.payment:isset = false && @request.body.courier:isset = false" +
  " && @request.body.delivery_date:isset = false && @request.body.reject_reason:isset = false && @request.body.total:isset = false)";
migrate((app) => {
  const c = app.findCollectionByNameOrId("orders");
  if (c.updateRule.indexOf(COURIER_DEBT) === -1) c.updateRule = c.updateRule + COURIER_DEBT;
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("orders");
  c.updateRule = c.updateRule.replace(COURIER_DEBT, "");
  app.save(c);
});
