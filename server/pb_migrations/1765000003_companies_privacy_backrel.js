/// <reference path="../pb_data/types.d.ts" />

// Кто какие компании видит — то же, что 1765000001_companies_privacy.js, но через обратные связи заказов
// (orders_via_shop, orders_via_supplier) вместо @collection.orders:o1. На PocketBase 0.43 прежнее правило
// не давало доставщику увидеть магазин заказа (в заказе пустое название, адрес и телефон магазина).
// Отдельное условие для доставщика: он видит магазины заказов, назначенных лично ему.
const ADMIN = "(@request.auth.collectionName = 'admins' && @request.auth.active = true)";
const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
const NEW_RULE = ADMIN + " || (" + USER + " && (" +
  "id = @request.auth.company" +
  " || (type = 'supplier' && status = 'active')" +
  " || orders_via_shop.supplier ?= @request.auth.company" +
  " || orders_via_shop.courier ?= @request.auth.id" +
  " || orders_via_supplier.shop ?= @request.auth.company" +
  "))";
const OLD_RULE = ADMIN + " || (" + USER + " && (" +
  "id = @request.auth.company" +
  " || (type = 'supplier' && status = 'active')" +
  " || (@collection.orders:o1.shop = id && @collection.orders:o1.supplier = @request.auth.company)" +
  " || (@collection.orders:o2.supplier = id && @collection.orders:o2.shop = @request.auth.company)" +
  "))";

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
