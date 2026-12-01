/// <reference path="../pb_data/types.d.ts" />

// Больше категорий товаров для продуктового магазина.
// Уже существующие категории не трогаем: добавляем только те, которых ещё нет.
const MORE_CATEGORIES = [
  "Мясо и птица",
  "Колбасы и деликатесы",
  "Рыба и морепродукты",
  "Овощи и фрукты",
  "Яйца",
  "Крупы и макароны",
  "Масло и соусы",
  "Консервы",
  "Замороженные продукты",
  "Чай и кофе",
  "Снеки и орехи",
  "Детское питание",
  "Бытовая химия",
  "Гигиена и уход",
  "Хозтовары",
  "Корм для животных",
];

migrate((app) => {
  const c = app.findCollectionByNameOrId("categories");
  let order = 6;
  for (const name of MORE_CATEGORIES) {
    let exists = null;
    try {
      exists = app.findFirstRecordByData("categories", "name", name);
    } catch (_) {
      exists = null;
    }
    if (exists) continue;
    const r = new Record(c);
    r.load({ name, sort_order: order++, active: true });
    app.save(r);
  }
}, (app) => {
  for (const name of MORE_CATEGORIES) {
    try {
      const r = app.findFirstRecordByData("categories", "name", name);
      // Категорию с товарами не удаляем
      const used = app.countRecords("products", $dbx.hashExp({ category: r.id }));
      if (!used) app.delete(r);
    } catch (_) {}
  }
});
