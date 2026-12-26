/// <reference path="../pb_data/types.d.ts" />

// Магазин может отменить свой заказ, пока поставщик его не принял (pb_hooks/orders_cancel.pb.js). Такой заказ получает статус
// «rejected» с отметкой shop_cancelled: в списках видно, что отказал не поставщик.
//
// Скидок больше нет: ни зачёркнутой старой цены, ни раздела «Скидки». Поле old_price удаляется вместе со значениями;
// откат вернёт поле пустым.
migrate((app) => {
  const o = app.findCollectionByNameOrId("orders");
  o.fields.add(new BoolField({ name: "shop_cancelled" }));
  app.save(o);
  const p = app.findCollectionByNameOrId("products");
  p.fields.removeByName("old_price");
  app.save(p);
}, (app) => {
  const o = app.findCollectionByNameOrId("orders");
  o.fields.removeByName("shop_cancelled");
  app.save(o);
  const p = app.findCollectionByNameOrId("products");
  p.fields.add(new NumberField({ name: "old_price", min: 0, max: 10000000 }));
  app.save(p);
});
