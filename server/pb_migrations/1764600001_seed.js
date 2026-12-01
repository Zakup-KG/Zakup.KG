/// <reference path="../pb_data/types.d.ts" />

// Начальные справочники и переключатели (из макетов).
migrate((app) => {
  const add = (collectionName, rows) => {
    const c = app.findCollectionByNameOrId(collectionName);
    for (const data of rows) {
      const r = new Record(c);
      r.load(data);
      app.save(r);
    }
  };

  add("categories", [
    { name: "Молочка", sort_order: 1, active: true },
    { name: "Хлеб", sort_order: 2, active: true },
    { name: "Напитки", sort_order: 3, active: true },
    { name: "Бакалея", sort_order: 4, active: true },
    { name: "Сладости", sort_order: 5, active: true },
  ]);

  add("reject_reasons", [
    { text: "Нет в наличии", sort_order: 1, active: true },
    { text: "Загруженность доставки", sort_order: 2, active: true },
    { text: "Другое", sort_order: 3, active: true },
  ]);

  add("settings", [
    { key: "accept_orders", enabled: true }, // Приём заказов
    { key: "urgent_orders", enabled: true }, // Срочные заказы
    { key: "qr_delivery", enabled: true }, // Доставка по QR
  ]);
}, (app) => {
  for (const name of ["categories", "reject_reasons", "settings"]) {
    const c = app.findCollectionByNameOrId(name);
    for (const r of app.findAllRecords(c)) app.delete(r);
  }
});
