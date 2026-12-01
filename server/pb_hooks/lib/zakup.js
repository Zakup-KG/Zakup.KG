// Общие функции серверной логики Zakup.KG.
// Подключается в обработчиках так: const z = require(`${__hooks}/lib/zakup.js`)

const PACK_UNIT = { piece: "шт", box: "кор", block: "бл", kg: "кг" };
const VOLUME_UNIT = { ml: "мл", l: "л", g: "г", kg: "кг", pcs: "шт" };

// Статус заказа идёт только вперёд.
const NEXT_STATUS = {
  new: ["in_work", "rejected"],
  in_work: ["delivered"],
  delivered: [],
  rejected: [],
};

// Поля компании, которые меняются только через запрос на изменение.
const COMPANY_REQUEST_FIELDS = ["name", "inn", "address", "city", "phone"];

function authCollection(e) {
  return e.auth ? e.auth.collection().name : "";
}

function isUser(e) {
  return authCollection(e) === "users";
}

function isAdmin(e) {
  return authCollection(e) === "admins";
}

function setting(app, key) {
  try {
    return app.findFirstRecordByData("settings", "key", key).getBool("enabled");
  } catch (_) {
    return true; // нет записи — переключатель считается включённым
  }
}

function orderNumberText(n) {
  const s = String(n);
  return s.length >= 4 ? s : "0000".slice(s.length) + s;
}

function nextOrderNumber(app) {
  const last = app.findRecordsByFilter("orders", "number > 0", "-number", 1, 0);
  return last.length ? last[0].getInt("number") + 1 : 1;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function recalcOrderTotal(app, orderId) {
  const order = app.findRecordById("orders", orderId);
  const items = app.findRecordsByFilter("order_items", "order = {:o}", "", 0, 0, { o: orderId });
  let total = 0;
  for (const it of items) total += it.getFloat("price") * it.getFloat("qty");
  order.set("total", round2(total));
  app.save(order);
}

function notify(app, data) {
  const r = new Record(app.findCollectionByNameOrId("notifications"));
  r.load({
    company: data.company,
    user: data.user || "",
    kind: data.kind,
    text: data.text,
    from_company: data.from_company || "",
    order: data.order || "",
    read: false,
  });
  app.save(r);
}

// Один аккаунт на одну компанию. Доставщики не считаются.
function checkOneAccountPerCompany(app, record) {
  const company = record.getString("company");
  if (!company || record.getString("role") === "courier") return;
  const others = app.findRecordsByFilter(
    "users",
    "company = {:c} && role != 'courier' && id != {:id}",
    "", 1, 0,
    { c: company, id: record.id }
  );
  if (others.length) {
    throw new BadRequestError("У этой компании уже есть аккаунт. Один аккаунт на одну компанию.");
  }
}

function audit(app, adminId, action, target, reason) {
  const r = new Record(app.findCollectionByNameOrId("audit_log"));
  r.load({ admin: adminId, action: action, target: target || "", reason: reason || "" });
  app.save(r);
}

// Понятное описание действия админа для журнала.
function describeAdminAction(e, verb) {
  const r = e.record;
  const name = r.collection().name;
  const label = r.getString("name") || r.getString("text") || r.getString("key") || r.id;
  let action = verb + ": " + name;
  let reason = "";

  if (name === "companies" && r.getString("status") === "blocked" && r.original().getString("status") !== "blocked") {
    action = "Заблокировал компанию";
    reason = r.getString("block_reason");
  } else if (name === "companies" && r.getString("status") === "active" && r.original().getString("status") !== "active") {
    action = "Одобрил компанию";
  } else if (name === "users" && r.getBool("blocked") && !r.original().getBool("blocked")) {
    action = "Заблокировал аккаунт";
    reason = r.getString("block_reason");
  } else if ((name === "users" || name === "admins") && verb === "Изменил" && e.requestInfo().body["password"]) {
    action = "Сбросил пароль";
  } else if (name === "products" && r.getBool("hidden") && !r.original().getBool("hidden")) {
    action = "Скрыл товар";
    reason = r.getString("hidden_reason");
  } else if (name === "legal_documents" && verb === "Создал") {
    const kinds = { offer: "Публичная оферта", agreement: "Пользовательское соглашение", privacy: "Политика конфиденциальности" };
    action = "Опубликовал новую версию документа";
    return { action: action, target: (kinds[r.getString("kind")] || r.getString("kind")) + " " + r.getString("version"), reason: "" };
  } else if (name === "profile_change_requests" && r.getString("status") !== r.original().getString("status")) {
    action = r.getString("status") === "approved" ? "Одобрил запрос на изменение" : "Отклонил запрос на изменение";
  }
  return { action: action, target: name + " / " + label, reason: reason };
}

module.exports = {
  describeAdminAction,
  PACK_UNIT,
  VOLUME_UNIT,
  NEXT_STATUS,
  COMPANY_REQUEST_FIELDS,
  isUser,
  isAdmin,
  setting,
  orderNumberText,
  nextOrderNumber,
  round2,
  recalcOrderTotal,
  notify,
  checkOneAccountPerCompany,
  audit,
};
