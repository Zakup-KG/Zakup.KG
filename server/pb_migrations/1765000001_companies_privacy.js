/// <reference path="../pb_data/types.d.ts" />

// Кто какие компании видит (ИНН, телефон, адрес).
// Раньше любой пользователь видел все активные компании — магазин мог выгрузить данные всех других магазинов.
// Теперь: своя компания; поставщики из каталога (активные); стороны своих заказов — магазин видит поставщиков,
// у которых заказывал (даже если тот потом заблокирован), поставщик и его доставщики видят магазины своих заказов.
const ADMIN = "(@request.auth.collectionName = 'admins' && @request.auth.active = true)";
const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
const NEW_RULE = ADMIN + " || (" + USER + " && (" +
  "id = @request.auth.company" +
  " || (type = 'supplier' && status = 'active')" +
  " || (@collection.orders:o1.shop = id && @collection.orders:o1.supplier = @request.auth.company)" +
  " || (@collection.orders:o2.supplier = id && @collection.orders:o2.shop = @request.auth.company)" +
  "))";
const OLD_RULE = ADMIN + " || (" + USER + " && (status = 'active' || id = @request.auth.company))";

migrate((app) => {
  const c = app.findCollectionByNameOrId("companies");
  c.listRule = NEW_RULE;
  c.viewRule = NEW_RULE;
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("companies");
  c.listRule = OLD_RULE;
  c.viewRule = OLD_RULE;
  app.save(c);
});
