/// <reference path="../pb_data/types.d.ts" />

// Zakup.KG — схема базы данных (согласованный черновик).
// 17 коллекций + 2 расчётные (debts, daily_sales).
//
// Значения «выбор» хранятся латиницей:
//   role:    shop (магазин), supplier (поставщик), courier (доставщик)
//   status компании: pending (на проверке), active (работает), blocked (заблокирована)
//   status заказа:   new (новый), in_work (в работе), delivered (доставлен), rejected (отклонён)

migrate((app) => {
  // ---------- общие куски правил доступа ----------
  // Админ Zakup.KG (отдельная коллекция входа).
  const ADMIN = "(@request.auth.collectionName = 'admins' && @request.auth.active = true)";
  // Вошедший магазин/поставщик/доставщик, не заблокирован, его компания не заблокирована.
  const USER = "(@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.company.status != 'blocked')";
  // То же, но компания уже прошла проверку.
  const WORKING = "(" + USER + " && @request.auth.company.status = 'active')";

  const created = { type: "autodate", name: "created", onCreate: true, onUpdate: false };
  const updated = { type: "autodate", name: "updated", onCreate: true, onUpdate: true };
  const imageTypes = ["image/jpeg", "image/png", "image/webp"];

  const save = (data) => {
    const c = new Collection(data);
    app.save(c);
    return c;
  };
  const rel = (name, collection, opts) =>
    Object.assign({ type: "relation", name: name, collectionId: collection.id, maxSelect: 1, cascadeDelete: false }, opts || {});

  // ---------- 16. Причины отказа ----------
  const rejectReasons = save({
    type: "base",
    name: "reject_reasons",
    listRule: ADMIN + " || " + USER,
    viewRule: ADMIN + " || " + USER,
    createRule: ADMIN,
    updateRule: ADMIN,
    deleteRule: null,
    fields: [
      { type: "text", name: "text", required: true, max: 200 },
      { type: "number", name: "sort_order", onlyInt: true },
      { type: "bool", name: "active" },
      created, updated,
    ],
  });

  // ---------- 3. Категории ----------
  const categories = save({
    type: "base",
    name: "categories",
    listRule: ADMIN + " || " + USER,
    viewRule: ADMIN + " || " + USER,
    createRule: ADMIN,
    updateRule: ADMIN,
    deleteRule: null,
    fields: [
      { type: "text", name: "name", required: true, max: 100 },
      { type: "number", name: "sort_order", onlyInt: true },
      { type: "bool", name: "active" },
      created, updated,
    ],
    indexes: ["CREATE UNIQUE INDEX idx_categories_name ON categories (name)"],
  });

  // ---------- 2. Компании ----------
  // Правила записываются ниже, после users (им нужны поля аккаунта).
  const companies = save({
    type: "base",
    name: "companies",
    fields: [
      { type: "select", name: "type", required: true, maxSelect: 1, values: ["supplier", "shop"] },
      { type: "text", name: "name", required: true, max: 200 },
      { type: "text", name: "inn", required: true, pattern: "^[0-9]{14}$" },
      { type: "text", name: "address", required: true, max: 300 },
      { type: "text", name: "city", max: 100 },
      { type: "text", name: "phone", max: 20 },
      { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending", "active", "blocked"] },
      { type: "text", name: "block_reason", max: 500 },
      { type: "number", name: "delivery_days", onlyInt: true, min: 0 },
      { type: "number", name: "payment_defer_days", onlyInt: true, min: 0 },
      { type: "file", name: "logo", maxSelect: 1, maxSize: 5242880, mimeTypes: imageTypes, thumbs: ["100x100"] },
      created, updated,
    ],
    indexes: ["CREATE UNIQUE INDEX idx_companies_inn ON companies (inn)"],
  });

  // ---------- 1. Аккаунты (встроенная коллекция users) ----------
  const users = app.findCollectionByNameOrId("users");
  // Вход по телефону и паролю, почта не нужна.
  users.passwordAuth.enabled = true;
  users.passwordAuth.identityFields = ["phone"];
  users.oauth2.enabled = false;
  users.otp.enabled = false;
  users.mfa.enabled = false;
  const email = users.fields.getByName("email");
  email.required = false;
  // Убираем поле name из стандартного шаблона, добавим своё.
  if (users.fields.getByName("name")) users.fields.removeByName("name");
  if (users.fields.getByName("avatar")) users.fields.removeByName("avatar");
  users.fields.add(new TextField({ name: "phone", required: true, pattern: "^\\+?[0-9]{9,15}$" }));
  users.fields.add(new TextField({ name: "name", required: true, max: 100 }));
  users.fields.add(new SelectField({ name: "role", required: true, maxSelect: 1, values: ["shop", "supplier", "courier"] }));
  users.fields.add(new RelationField({ name: "company", collectionId: companies.id, maxSelect: 1, cascadeDelete: false }));
  users.fields.add(new BoolField({ name: "blocked" }));
  users.fields.add(new TextField({ name: "block_reason", max: 500 }));
  users.fields.add(new SelectField({ name: "language", maxSelect: 1, values: ["ru", "ky"] }));
  users.fields.add(new FileField({ name: "avatar", maxSelect: 1, maxSize: 5242880, mimeTypes: imageTypes, thumbs: ["100x100"] }));
  users.fields.add(new DateField({ name: "last_login" }));
  users.indexes = users.indexes.filter((i) => i.indexOf("email") === -1 || i.indexOf("UNIQUE") !== -1);
  users.indexes.push("CREATE UNIQUE INDEX idx_users_phone ON users (phone)");
  users.indexes.push("CREATE INDEX idx_users_company ON users (company)");

  // Заблокированный аккаунт или аккаунт заблокированной компании войти не может.
  users.authRule = "blocked = false && company.status != 'blocked'";
  // Поставщик управляет своими доставщиками (в т.ч. меняет им пароль без старого пароля).
  const OWN_COURIER = "(" + WORKING + " && @request.auth.role = 'supplier' && role = 'courier' && company = @request.auth.company)";
  users.manageRule = ADMIN + " || " + OWN_COURIER;
  users.listRule = ADMIN + " || id = @request.auth.id || " + OWN_COURIER;
  users.viewRule = users.listRule; // дополняется ниже, когда появится коллекция orders
  const NO_PRIVILEGED_FIELDS = "@request.body.company:isset = false && @request.body.blocked:isset = false && @request.body.block_reason:isset = false";
  users.createRule =
    ADMIN +
    // регистрация магазина или поставщика (без входа)
    " || (@request.auth.id = '' && (@request.body.role = 'shop' || @request.body.role = 'supplier') && " + NO_PRIVILEGED_FIELDS + ")" +
    // поставщик добавляет доставщика; компанию ставит сервер
    " || (" + WORKING + " && @request.auth.role = 'supplier' && @request.body.role = 'courier' && " + NO_PRIVILEGED_FIELDS + ")";
  users.updateRule =
    ADMIN +
    " || ((id = @request.auth.id || " + OWN_COURIER + ") && @request.body.role:isset = false && " + NO_PRIVILEGED_FIELDS + ")";
  users.deleteRule = ADMIN + " || " + OWN_COURIER;
  app.save(users);

  // Правила компаний.
  const OWN_COMPANY = "id = @request.auth.company";
  companies.listRule = ADMIN + " || (" + USER + " && (status = 'active' || " + OWN_COMPANY + "))";
  companies.viewRule = companies.listRule;
  // Компанию создаёт сам аккаунт при регистрации (у него ещё нет компании). Статус и тип ставит сервер.
  companies.createRule =
    ADMIN +
    " || (@request.auth.collectionName = 'users' && @request.auth.blocked = false && @request.auth.role != 'courier' && @request.auth.company = '' && @request.body.status:isset = false && @request.body.block_reason:isset = false)";
  // Название, ИНН, адрес, город, телефон, статус — только админ (через запросы на изменение).
  companies.updateRule =
    ADMIN +
    " || (" + USER + " && @request.auth.role != 'courier' && " + OWN_COMPANY +
    " && @request.body.type:isset = false && @request.body.name:isset = false && @request.body.inn:isset = false" +
    " && @request.body.address:isset = false && @request.body.city:isset = false && @request.body.phone:isset = false" +
    " && @request.body.status:isset = false && @request.body.block_reason:isset = false)";
  companies.deleteRule = null;
  app.save(companies);

  // ---------- 1а. Админы (отдельная коллекция входа) ----------
  const admins = new Collection({ type: "auth", name: "admins" });
  admins.passwordAuth.enabled = true;
  admins.passwordAuth.identityFields = ["phone"];
  admins.oauth2.enabled = false;
  admins.otp.enabled = false;
  admins.mfa.enabled = false;
  admins.fields.getByName("email").required = false;
  admins.fields.add(new TextField({ name: "phone", required: true, pattern: "^\\+?[0-9]{9,15}$" }));
  admins.fields.add(new TextField({ name: "name", required: true, max: 100 }));
  admins.fields.add(new BoolField({ name: "active" }));
  admins.fields.add(new DateField({ name: "last_login" }));
  admins.fields.add(new AutodateField(created));
  admins.fields.add(new AutodateField(updated));
  admins.indexes.push("CREATE UNIQUE INDEX idx_admins_phone ON admins (phone)");
  admins.authRule = "active = true";
  admins.manageRule = ADMIN;
  admins.listRule = ADMIN;
  admins.viewRule = ADMIN;
  admins.createRule = ADMIN;
  admins.updateRule = ADMIN;
  admins.deleteRule = null;
  app.save(admins);

  // ---------- 4. Товары ----------
  const products = save({
    type: "base",
    name: "products",
    listRule: ADMIN + " || (" + USER + " && (supplier = @request.auth.company || (hidden = false && archived = false && in_stock = true && supplier.status = 'active')))",
    viewRule: ADMIN + " || (" + USER + " && (supplier = @request.auth.company || (hidden = false && archived = false && in_stock = true && supplier.status = 'active')))",
    createRule: "(" + WORKING + " && @request.auth.role = 'supplier' && @request.body.supplier = @request.auth.company && @request.body.hidden:isset = false && @request.body.hidden_reason:isset = false)",
    updateRule: ADMIN + " || (" + WORKING + " && @request.auth.role = 'supplier' && supplier = @request.auth.company && @request.body.supplier:isset = false && @request.body.hidden:isset = false && @request.body.hidden_reason:isset = false)",
    deleteRule: null, // товары не удаляются, а уходят в архив
    fields: [
      rel("supplier", companies, { required: true }),
      rel("category", categories, { required: true }),
      { type: "text", name: "name", required: true, max: 200 },
      { type: "text", name: "barcode", max: 50 },
      { type: "number", name: "volume", min: 0 },
      { type: "select", name: "volume_unit", maxSelect: 1, values: ["ml", "l", "g", "kg", "pcs"] },
      { type: "select", name: "pack_type", required: true, maxSelect: 1, values: ["piece", "box", "block", "kg"] },
      { type: "number", name: "pack_qty", onlyInt: true, min: 0 },
      { type: "number", name: "price", required: true, min: 0 },
      { type: "number", name: "old_price", min: 0 },
      { type: "text", name: "description", max: 2000 },
      { type: "file", name: "photos", maxSelect: 5, maxSize: 5242880, mimeTypes: imageTypes, thumbs: ["200x200", "600x0"] },
      { type: "bool", name: "in_stock" },
      { type: "bool", name: "returnable" },
      { type: "bool", name: "is_new" },
      { type: "bool", name: "hidden" },
      { type: "text", name: "hidden_reason", max: 500 },
      { type: "bool", name: "archived" },
      created, updated,
    ],
    indexes: [
      "CREATE INDEX idx_products_supplier ON products (supplier)",
      "CREATE INDEX idx_products_category ON products (category)",
      "CREATE INDEX idx_products_barcode ON products (barcode)",
    ],
  });

  // ---------- 5. Заказы ----------
  const ORDER_PARTY =
    "(" + USER + " && ((@request.auth.role = 'shop' && shop = @request.auth.company)" +
    " || (@request.auth.role = 'supplier' && supplier = @request.auth.company)" +
    " || (@request.auth.role = 'courier' && courier = @request.auth.id)))";
  const orders = save({
    type: "base",
    name: "orders",
    listRule: ADMIN + " || " + ORDER_PARTY,
    viewRule: ADMIN + " || " + ORDER_PARTY,
    // Заказ создаёт магазин (вместе со строками, одним пакетным запросом).
    createRule: "(" + WORKING + " && @request.auth.role = 'shop' && @request.body.shop = @request.auth.company)",
    updateRule:
      ADMIN +
      // поставщик: принять, отклонить, дата поставки, доставщик, оплата
      " || (" + WORKING + " && @request.auth.role = 'supplier' && supplier = @request.auth.company" +
      " && @request.body.shop:isset = false && @request.body.supplier:isset = false && @request.body.number:isset = false" +
      " && @request.body.total:isset = false && @request.body.urgent:isset = false && @request.body.wanted_date:isset = false)" +
      // доставщик: только «доставлен»
      " || (" + USER + " && @request.auth.role = 'courier' && courier = @request.auth.id && status = 'in_work'" +
      " && @request.body.status = 'delivered' && @request.body.courier:isset = false && @request.body.paid:isset = false" +
      " && @request.body.delivery_date:isset = false && @request.body.reject_reason:isset = false && @request.body.total:isset = false)",
    deleteRule: null, // заказы хранятся всегда
    fields: [
      { type: "number", name: "number", onlyInt: true, min: 1 },
      rel("shop", companies, { required: true }),
      rel("supplier", companies, { required: true }),
      { type: "select", name: "status", required: true, maxSelect: 1, values: ["new", "in_work", "delivered", "rejected"] },
      { type: "bool", name: "urgent" },
      { type: "date", name: "wanted_date" },
      { type: "date", name: "delivery_date" },
      { type: "date", name: "accepted_at" },
      rel("reject_reason", rejectReasons),
      { type: "text", name: "reject_comment", max: 500 },
      rel("courier", users),
      // Имя доставщика копируется сюда, чтобы остаться в заказе после удаления доставщика.
      { type: "text", name: "courier_name", max: 100 },
      { type: "date", name: "delivered_at" },
      { type: "bool", name: "paid" },
      { type: "date", name: "paid_at" },
      { type: "number", name: "total", min: 0 },
      created, updated,
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_orders_number ON orders (number)",
      "CREATE INDEX idx_orders_shop ON orders (shop, status)",
      "CREATE INDEX idx_orders_supplier ON orders (supplier, status)",
      "CREATE INDEX idx_orders_courier ON orders (courier)",
    ],
  });

  // ---------- 6. Строки заказа ----------
  const ITEM_PARTY =
    "(" + USER + " && ((@request.auth.role = 'shop' && order.shop = @request.auth.company)" +
    " || (@request.auth.role = 'supplier' && order.supplier = @request.auth.company)" +
    " || (@request.auth.role = 'courier' && order.courier = @request.auth.id)))";
  save({
    type: "base",
    name: "order_items",
    listRule: ADMIN + " || " + ITEM_PARTY,
    viewRule: ADMIN + " || " + ITEM_PARTY,
    // Название, цену и единицу сервер берёт из товара сам.
    createRule: "(" + WORKING + " && @request.auth.role = 'shop' && order.shop = @request.auth.company && order.status = 'new')",
    updateRule: ADMIN,
    // Поставщик может убрать строку, пока заказ не доставлен; сумму пересчитывает сервер.
    deleteRule: ADMIN + " || (" + WORKING + " && @request.auth.role = 'supplier' && order.supplier = @request.auth.company && (order.status = 'new' || order.status = 'in_work'))",
    fields: [
      rel("order", orders, { required: true, cascadeDelete: true }),
      rel("product", products, { required: true }),
      { type: "text", name: "name", max: 200 },
      { type: "text", name: "volume_text", max: 50 },
      { type: "text", name: "unit", max: 20 },
      { type: "number", name: "price", min: 0 },
      { type: "number", name: "qty", required: true, min: 0.001 },
      created, updated,
    ],
    indexes: ["CREATE INDEX idx_order_items_order ON order_items (\"order\")"],
  });

  // ---------- 7. Уведомления ----------
  const MY_NOTIFICATION =
    "(" + USER + " && company = @request.auth.company && (user = @request.auth.id || (user = '' && @request.auth.role != 'courier')))";
  save({
    type: "base",
    name: "notifications",
    listRule: ADMIN + " || " + MY_NOTIFICATION,
    viewRule: ADMIN + " || " + MY_NOTIFICATION,
    createRule: null, // создаёт только сервер
    updateRule:
      MY_NOTIFICATION +
      " && @request.body.company:isset = false && @request.body.user:isset = false && @request.body.kind:isset = false" +
      " && @request.body.text:isset = false && @request.body.from_company:isset = false && @request.body.order:isset = false",
    deleteRule: null,
    fields: [
      rel("company", companies, { required: true, cascadeDelete: true }),
      rel("user", users, { cascadeDelete: true }),
      { type: "select", name: "kind", required: true, maxSelect: 1, values: ["new_order", "accepted", "rejected", "delivered", "payment", "new_product", "broadcast"] },
      { type: "text", name: "text", required: true, max: 500 },
      rel("from_company", companies),
      rel("order", orders),
      { type: "bool", name: "read" },
      created, updated,
    ],
    indexes: ["CREATE INDEX idx_notifications_company ON notifications (company, read)"],
  });

  // ---------- 8. Обращения в поддержку ----------
  const tickets = save({
    type: "base",
    name: "support_tickets",
    listRule: ADMIN + " || (@request.auth.collectionName = 'users' && user = @request.auth.id)",
    viewRule: ADMIN + " || (@request.auth.collectionName = 'users' && user = @request.auth.id)",
    createRule:
      // «Забыли пароль» — без входа, только с телефоном
      "(@request.auth.id = '' && @request.body.kind = 'password_reset' && @request.body.phone != '' && @request.body.user:isset = false)" +
      " || (" + USER + " && @request.body.user = @request.auth.id)",
    updateRule: ADMIN, // закрывает админ
    deleteRule: null,
    fields: [
      { type: "select", name: "kind", required: true, maxSelect: 1, values: ["question", "password_reset"] },
      rel("user", users),
      { type: "text", name: "phone", max: 20 },
      rel("company", companies),
      { type: "text", name: "subject", required: true, max: 200 },
      { type: "select", name: "status", required: true, maxSelect: 1, values: ["open", "closed"] },
      { type: "date", name: "closed_at" },
      created, updated,
    ],
    indexes: ["CREATE INDEX idx_tickets_status ON support_tickets (status)"],
  });

  // ---------- 9. Сообщения в обращениях ----------
  save({
    type: "base",
    name: "ticket_messages",
    listRule: ADMIN + " || (@request.auth.collectionName = 'users' && ticket.user = @request.auth.id)",
    viewRule: ADMIN + " || (@request.auth.collectionName = 'users' && ticket.user = @request.auth.id)",
    createRule:
      "(" + ADMIN + " && @request.body.admin = @request.auth.id && @request.body.user:isset = false)" +
      " || (" + USER + " && ticket.user = @request.auth.id && ticket.status = 'open' && @request.body.user = @request.auth.id && @request.body.admin:isset = false)",
    // Менять можно только отметку «прочитано».
    updateRule:
      "(" + ADMIN + " || (" + USER + " && ticket.user = @request.auth.id))" +
      " && @request.body.text:isset = false && @request.body.ticket:isset = false && @request.body.user:isset = false && @request.body.admin:isset = false",
    deleteRule: null,
    fields: [
      rel("ticket", tickets, { required: true }),
      rel("user", users),
      rel("admin", admins),
      { type: "text", name: "text", required: true, max: 4000 },
      { type: "bool", name: "read" },
      created, updated,
    ],
    indexes: ["CREATE INDEX idx_ticket_messages_ticket ON ticket_messages (ticket)"],
  });

  // ---------- 10. Запросы на изменение данных компании ----------
  save({
    type: "base",
    name: "profile_change_requests",
    listRule: ADMIN + " || (" + USER + " && company = @request.auth.company)",
    viewRule: ADMIN + " || (" + USER + " && company = @request.auth.company)",
    createRule:
      "(" + USER + " && @request.auth.role != 'courier' && @request.body.company = @request.auth.company" +
      " && @request.body.requested_by = @request.auth.id && @request.body.decided_by:isset = false)",
    updateRule: ADMIN,
    deleteRule: null,
    fields: [
      rel("company", companies, { required: true }),
      rel("requested_by", users, { required: true }),
      // {"name": {"old": "...", "new": "..."}, "address": {...}}
      { type: "json", name: "changes", required: true, maxSize: 20000 },
      { type: "select", name: "status", required: true, maxSelect: 1, values: ["new", "approved", "rejected"] },
      rel("decided_by", admins),
      created, updated,
    ],
  });

  // ---------- 11. Документы ----------
  const documents = save({
    type: "base",
    name: "legal_documents",
    listRule: "", // документы нужны ещё до регистрации
    viewRule: "",
    createRule: ADMIN,
    updateRule: ADMIN,
    deleteRule: null,
    fields: [
      { type: "select", name: "kind", required: true, maxSelect: 1, values: ["offer", "agreement", "privacy"] },
      { type: "text", name: "version", required: true, max: 20 },
      { type: "editor", name: "body", required: true },
      { type: "date", name: "published_at", required: true },
      created, updated,
    ],
    indexes: ["CREATE UNIQUE INDEX idx_legal_documents_version ON legal_documents (kind, version)"],
  });

  // ---------- 12. Согласия с документами ----------
  save({
    type: "base",
    name: "document_acceptances",
    listRule: ADMIN + " || (@request.auth.collectionName = 'users' && user = @request.auth.id)",
    viewRule: ADMIN + " || (@request.auth.collectionName = 'users' && user = @request.auth.id)",
    createRule: "@request.auth.collectionName = 'users' && @request.body.user = @request.auth.id",
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", users, { required: true, cascadeDelete: true }),
      rel("document", documents, { required: true }),
      created,
    ],
    indexes: ["CREATE UNIQUE INDEX idx_acceptances_user_doc ON document_acceptances (user, document)"],
  });

  // ---------- 13. Журнал действий ----------
  save({
    type: "base",
    name: "audit_log",
    listRule: ADMIN,
    viewRule: ADMIN,
    createRule: null, // пишет только сервер
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("admin", admins, { required: true }),
      { type: "text", name: "action", required: true, max: 200 },
      { type: "text", name: "target", max: 200 },
      { type: "text", name: "reason", max: 500 },
      created,
    ],
  });

  // ---------- 14. Рассылки ----------
  save({
    type: "base",
    name: "broadcasts",
    listRule: ADMIN,
    viewRule: ADMIN,
    createRule: ADMIN + " && @request.body.sent_by = @request.auth.id",
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "text", required: true, max: 1000 },
      { type: "select", name: "audience", required: true, maxSelect: 1, values: ["all", "suppliers", "shops"] },
      rel("sent_by", admins, { required: true }),
      created,
    ],
  });

  // ---------- 15. Настройки ----------
  save({
    type: "base",
    name: "settings",
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    createRule: ADMIN,
    updateRule: ADMIN,
    deleteRule: null,
    fields: [
      { type: "text", name: "key", required: true, max: 50 },
      { type: "bool", name: "enabled" },
      created, updated,
    ],
    indexes: ["CREATE UNIQUE INDEX idx_settings_key ON settings (key)"],
  });

  // ---------- Расчётные: долги ----------
  // Доставлено и не оплачено, по паре магазин — поставщик.
  save({
    type: "view",
    name: "debts",
    listRule: ADMIN + " || (" + USER + " && @request.auth.role != 'courier' && (shop = @request.auth.company || supplier = @request.auth.company))",
    viewRule: ADMIN + " || (" + USER + " && @request.auth.role != 'courier' && (shop = @request.auth.company || supplier = @request.auth.company))",
    viewQuery:
      "SELECT (o.shop || '_' || o.supplier) AS id, o.shop AS shop, o.supplier AS supplier," +
      " SUM(o.total) AS sum, COUNT(o.id) AS orders_count, MIN(o.delivered_at) AS oldest_date" +
      " FROM orders o WHERE o.status = 'delivered' AND o.paid = FALSE" +
      " GROUP BY o.shop, o.supplier",
  });

  // ---------- Расчётные: отчёт по дням ----------
  // День считается по времени Бишкека (UTC+6). Отклонённые заказы не считаются.
  save({
    type: "view",
    name: "daily_sales",
    listRule: ADMIN + " || (" + USER + " && @request.auth.role = 'supplier' && supplier = @request.auth.company)",
    viewRule: ADMIN + " || (" + USER + " && @request.auth.role = 'supplier' && supplier = @request.auth.company)",
    viewQuery:
      "SELECT (o.supplier || '_' || date(o.created, '+6 hours')) AS id, o.supplier AS supplier," +
      " date(o.created, '+6 hours') AS day, COUNT(o.id) AS orders_count, SUM(o.total) AS sum" +
      " FROM orders o WHERE o.status != 'rejected'" +
      " GROUP BY o.supplier, date(o.created, '+6 hours')",
  });

  // Магазин видит доставщика, который везёт его заказ.
  {
    const u = app.findCollectionByNameOrId("users");
    const SEES_USER =
      "id = @request.auth.id || " + OWN_COURIER +
      " || (" + USER + " && @request.auth.role = 'shop' && @collection.orders:o.courier = id && @collection.orders:o.shop = @request.auth.company)";
    u.listRule = ADMIN + " || " + SEES_USER;
    u.viewRule = u.listRule;
    app.save(u);
  }

  // Заказ со строками отправляется одним пакетным запросом.
  const settings = app.settings();
  settings.batch.enabled = true;
  settings.batch.maxRequests = 100;
  app.save(settings);
}, (app) => {
  const names = [
    "daily_sales", "debts", "settings", "broadcasts", "audit_log", "document_acceptances",
    "legal_documents", "profile_change_requests", "ticket_messages", "support_tickets",
    "notifications", "order_items", "orders", "products", "admins",
  ];
  for (const n of names) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
  // Поля users и сами companies/categories/reject_reasons откатываются вручную при необходимости.
  for (const n of ["companies", "categories", "reject_reasons"]) {
    try {
      const users = app.findCollectionByNameOrId("users");
      if (n === "companies" && users.fields.getByName("company")) {
        users.fields.removeByName("company");
        app.save(users);
      }
      app.delete(app.findCollectionByNameOrId(n));
    } catch (_) {}
  }
});
