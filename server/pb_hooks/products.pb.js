/// <reference path="../pb_data/types.d.ts" />

// Товары: старую цену ставит сервер.
// Когда поставщик меняет цену, прежняя цена сама записывается в «Старая цена» (old_price).
// Если новая цена ниже, магазин видит старую зачёркнутой и товар попадает в «Скидки».
// Вручную старую цену больше не вводят: без смены цены она остаётся прежней.
onRecordUpdate((e) => {
  const r = e.record;
  const before = r.original();
  const was = before.getFloat("price");
  const now = r.getFloat("price");
  if (now !== was) {
    r.set("old_price", was);
  } else {
    r.set("old_price", before.getFloat("old_price"));
  }
  e.next();
}, "products");
