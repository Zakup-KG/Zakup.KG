/// <reference path="../pb_data/types.d.ts" />

// Отказ от части товара при доставке. qty — сколько магазин принял (по нему считаются сумма, долг, накладная и отчёт),
// ordered_qty — сколько было заказано (0 — строку приняли целиком), refuse_reason — почему не взяли.
// Заполняет только сервер (pb_hooks/orders.pb.js), когда доставщик отмечает доставку.
// Строка может быть не принята целиком, поэтому qty теперь может быть 0; при оформлении заказа 0 не пускает хук.
migrate((app) => {
  const c = app.findCollectionByNameOrId("order_items");
  const qty = c.fields.getByName("qty");
  qty.required = false;
  qty.min = 0;
  c.fields.add(new NumberField({ name: "ordered_qty", min: 0 }));
  c.fields.add(new SelectField({ name: "refuse_reason", maxSelect: 1, values: ["damaged", "expiry", "wrong", "missing", "unwanted"] }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("order_items");
  c.fields.removeByName("ordered_qty");
  c.fields.removeByName("refuse_reason");
  app.save(c); // qty остаётся необязательным: в базе уже могут быть строки с 0
});
