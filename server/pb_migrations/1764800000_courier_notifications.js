/// <reference path="../pb_data/types.d.ts" />

// Уведомления доставщику: новый вид «assigned» — заказ назначен, снят или отменён.
// Такое уведомление адресовано одному доставщику (поле user), его видит только он.
migrate((app) => {
  const c = app.findCollectionByNameOrId("notifications");
  const f = c.fields.getByName("kind");
  if (f.values.indexOf("assigned") === -1) f.values = f.values.concat(["assigned"]);
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("notifications");
  const f = c.fields.getByName("kind");
  f.values = f.values.filter((v) => v !== "assigned");
  app.save(c);
});
