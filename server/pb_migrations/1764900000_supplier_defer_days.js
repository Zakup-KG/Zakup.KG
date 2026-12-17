/// <reference path="../pb_data/types.d.ts" />

// Срок отсрочки — у каждого поставщика свой (companies.payment_defer_days, 1–90 дней).
// Заказ запоминает срок своего поставщика при оформлении (orders.defer_days): если поставщик потом
// поменяет срок, уже сделанные заказы и долги считаются по старому.
// Раньше срок был общий — 15 дней: его получают поставщики без срока и все старые заказы.
migrate((app) => {
  const c = app.findCollectionByNameOrId("orders");
  if (!c.fields.getByName("defer_days")) {
    c.fields.add(new NumberField({ name: "defer_days", onlyInt: true, min: 0 }));
    app.save(c);
  }
  app.db().newQuery("UPDATE orders SET defer_days = 15 WHERE defer_days IS NULL OR defer_days < 1").execute();
  app.db().newQuery("UPDATE companies SET payment_defer_days = 15 WHERE type = 'supplier' AND (payment_defer_days IS NULL OR payment_defer_days < 1)").execute();
}, (app) => {
  const c = app.findCollectionByNameOrId("orders");
  c.fields.removeByName("defer_days");
  app.save(c);
});
