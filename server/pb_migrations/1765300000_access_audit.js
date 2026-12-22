/// <reference path="../pb_data/types.d.ts" />

// Аудит доступа (декабрь 2026).
//
// Товары. Раньше каталог и цены всех поставщиков видел любой вошедший: неодобренная компания, конкурент-поставщик,
// доставщик. Теперь чужие товары видит только магазин с одобренной компанией; поставщик и его доставщик — свои.
//
// Компании. Аккаунт без компании (сразу после регистрации) видел все компании с ИНН и телефонами: его пустая компания
// «совпадала» с пустой связью у компаний без заказов. Каждое сравнение с компанией теперь требует, чтобы она была.
// Каталог поставщиков открыт одобренным магазинам; остальные видят свою компанию и стороны своих заказов.
const ADMIN = "(@request.auth.collectionName = 'admins' && @request.auth.active = true)";
const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company != '' && @request.auth.company.status != 'blocked')";
const SHOP = "@request.auth.role = 'shop'";
const ACTIVE_SHOP = "(" + SHOP + " && @request.auth.company.status = 'active')";

const PRODUCTS = ADMIN + " || (" + USER + " && (" +
  "(@request.auth.role != 'shop' && supplier = @request.auth.company)" +
  " || (" + ACTIVE_SHOP + " && hidden = false && archived = false && in_stock = true && supplier.status = 'active')" +
  "))";
const COMPANIES = ADMIN + " || (" + USER + " && (" +
  "id = @request.auth.company" +
  " || (" + ACTIVE_SHOP + " && type = 'supplier' && status = 'active')" +
  " || (" + SHOP + " && orders_via_supplier.shop ?= @request.auth.company)" +
  " || (@request.auth.role = 'supplier' && orders_via_shop.supplier ?= @request.auth.company)" +
  " || (@request.auth.role = 'courier' && orders_via_shop.courier ?= @request.auth.id)" +
  "))";

// Прежние правила — для отката.
const OLD_USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
const OLD_PRODUCTS = ADMIN + " || (" + OLD_USER + " && (supplier = @request.auth.company || (hidden = false && archived = false && in_stock = true && supplier.status = 'active')))";
const OLD_COMPANIES = ADMIN + " || (" + OLD_USER + " && (" +
  "id = @request.auth.company" +
  " || (type = 'supplier' && status = 'active')" +
  " || orders_via_shop.supplier ?= @request.auth.company" +
  " || orders_via_shop.courier ?= @request.auth.id" +
  " || orders_via_supplier.shop ?= @request.auth.company" +
  "))";

const setRules = (app, name, rule) => {
  const c = app.findCollectionByNameOrId(name);
  c.listRule = rule;
  c.viewRule = rule;
  app.save(c);
};
const setMax = (app, name, field, max) => {
  const c = app.findCollectionByNameOrId(name);
  c.fields.getByName(field).max = max;
  app.save(c);
};

migrate((app) => {
  setRules(app, "products", PRODUCTS);
  setRules(app, "companies", COMPANIES);
  // Разумные пределы: опечатка или шутка не даст заказ на триллион сомов.
  setMax(app, "order_items", "qty", 100000);
  setMax(app, "products", "price", 10000000);
  setMax(app, "products", "old_price", 10000000);
  // Уведомление вмещает 500 символов: рассылка длиннее сохранялась, но никому не приходила.
  setMax(app, "broadcasts", "text", 500);
}, (app) => {
  setRules(app, "products", OLD_PRODUCTS);
  setRules(app, "companies", OLD_COMPANIES);
  setMax(app, "order_items", "qty", null);
  setMax(app, "products", "price", null);
  setMax(app, "products", "old_price", null);
  setMax(app, "broadcasts", "text", 1000);
});
