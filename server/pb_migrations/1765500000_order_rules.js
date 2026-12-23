/// <reference path="../pb_data/types.d.ts" />

// Правила заказа и удаление аккаунта (аудит веток, декабрь 2026).
//
// Строки заказа. Поставщик убирает товар, которого нет, только до принятия (соглашение, п. 4.3); раньше сервер разрешал
// это и у принятого заказа. Что убрано, сервер записывает в orders.removed_items: магазин видит это в заказе и в
// уведомлении. Сотрудники строки заказа не меняют и не удаляют: сумма при этом не пересчитывалась.
//
// Компании. Когда удаляют аккаунт владельца, компания закрывается (status = blocked, closed_at — когда), и её ИНН
// освобождается: владелец может зарегистрироваться заново. Поля заполняет только сервер (pb_hooks/accounts.pb.js).
const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
const WORKING = "(" + USER + " && @request.auth.company.status = 'active')";
const ADMIN = "(@request.auth.collectionName = 'admins' && @request.auth.active = true)";
const MINE = "(" + WORKING + " && @request.auth.role = 'supplier' && @request.auth.company != '' && order.supplier = @request.auth.company && ";
const INN = "CREATE UNIQUE INDEX idx_companies_inn ON companies (inn)";

const setIndex = (app, sql) => {
  const c = app.findCollectionByNameOrId("companies");
  c.indexes = c.indexes.filter((i) => i.indexOf("idx_companies_inn") === -1).concat([sql]);
  return c;
};

migrate((app) => {
  const orders = app.findCollectionByNameOrId("orders");
  orders.fields.add(new TextField({ name: "removed_items", max: 2000 }));
  app.save(orders);

  const items = app.findCollectionByNameOrId("order_items");
  items.updateRule = null;
  items.deleteRule = MINE + "order.status = 'new')";
  app.save(items);

  const companies = setIndex(app, INN + " WHERE closed_at = ''");
  companies.fields.add(new DateField({ name: "closed_at" }));
  app.save(companies);
}, (app) => {
  const orders = app.findCollectionByNameOrId("orders");
  orders.fields.removeByName("removed_items");
  app.save(orders);

  const items = app.findCollectionByNameOrId("order_items");
  items.updateRule = ADMIN;
  items.deleteRule = ADMIN + " || " + MINE + "(order.status = 'new' || order.status = 'in_work'))";
  app.save(items);

  // Если закрытая компания уже зарегистрирована заново, прежний индекс не создать: сначала удалите одну из двух.
  const companies = setIndex(app, INN);
  companies.fields.removeByName("closed_at");
  app.save(companies);
});
