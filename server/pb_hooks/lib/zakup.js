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

// Для своих маршрутов админки: только вошедший активный админ.
function requireActiveAdmin(e) {
  if (!isAdmin(e) || !e.auth.getBool("active")) {
    throw new ForbiddenError("Только для сотрудников Zakup.KG.");
  }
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

// Дата из базы («2026-12-16 06:00:00.000Z») как «16.12» по времени Бишкека (UTC+6).
function dayMonth(s) {
  if (!s) return "";
  const d = new Date(String(s).replace(" ", "T"));
  if (isNaN(d.getTime())) return "";
  d.setTime(d.getTime() + 6 * 3600e3);
  const p = (n) => (n < 10 ? "0" : "") + n;
  return p(d.getUTCDate()) + "." + p(d.getUTCMonth() + 1);
}

function nextOrderNumber(app) {
  const last = app.findRecordsByFilter("orders", "number > 0", "-number", 1, 0);
  return last.length ? last[0].getInt("number") + 1 : 1;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function recalcOrderTotal(app, orderId, skipItem, removed) {
  const order = app.findRecordById("orders", orderId);
  const items = app.findRecordsByFilter("order_items", "order = {:o}", "", 0, 0, { o: orderId });
  let total = 0;
  for (const it of items) if (it.id !== skipItem) total += it.getFloat("price") * it.getFloat("qty");
  order.set("total", round2(total));
  if (removed) {
    const all = (order.getString("removed_items") ? order.getString("removed_items") + ", " : "") + removed;
    order.set("removed_items", all.length > 2000 ? all.slice(0, 1999) + "…" : all);
  }
  app.save(order);
}

// Строку сейчас уберут: сумма заказа без неё, а в заказе запись, чего не будет.
function dropOrderItem(app, item) {
  recalcOrderTotal(app, item.getString("order"), item.id, item.getString("name") + " — " + qtyText(item.getFloat("qty"), item.getString("unit")));
}

function qtyText(n, unit) {
  return String(round2(n)).replace(".", ",") + " " + unit;
}

// Дата поставки: от сегодня до 30 дней вперёд, день — по Бишкеку. Пустая при принятии заказа — сегодня.
const DELIVERY_DAYS_MAX = 30;
const bishkekDay = (ms) => Math.floor((ms + 6 * 3600e3) / 864e5);

function todayNoon() {
  return new Date(bishkekDay(Date.now()) * 864e5 + 6 * 3600e3).toISOString().replace("T", " ");
}

// Через сколько дней дата поставки; NaN — даты нет.
const daysAhead = (value) => bishkekDay(new Date(String(value).replace(" ", "T")).getTime()) - bishkekDay(Date.now());

function deliveryDateOk(value) {
  const n = daysAhead(value);
  return n >= 0 && n <= DELIVERY_DAYS_MAX;
}

function checkDeliveryDate(value) {
  if (deliveryDateOk(value)) return;
  throw new BadRequestError(daysAhead(value) > 0 ? "Дата поставки — не дальше " + DELIVERY_DAYS_MAX + " дней." : "Дата поставки уже прошла. Выберите сегодня или позже.");
}

// Заказ и его строки приходят одним пакетом: пустой заказ не отправить, в отправленный товар не дописать.
// Вызывается до обработки пакета (onBatchRequest).
function checkOrderBatch(e) {
  const nameOf = (url) => {
    const m = String(url).match(/^\/api\/collections\/([^/?]+)\/records\/?(\?|$)/);
    if (!m) return "";
    try { return e.app.findCachedCollectionByNameOrId(decodeURIComponent(m[1])).name; } catch (_) { return ""; }
  };
  const orders = {}, lines = [];
  for (const q of e.batch) {
    const method = String(q.method).toUpperCase();
    if (method !== "POST" && method !== "PUT") continue;
    const name = nameOf(q.url), body = q.body || {};
    if (name === "orders") orders[String(body["id"] || "")] = 0;
    if (name === "order_items") lines.push(String(body["order"] || ""));
  }
  for (const id of lines) {
    if (!(id in orders)) throw new BadRequestError("В отправленный заказ нельзя добавить товар. Оформите новый заказ.");
    orders[id]++;
  }
  for (const id in orders) {
    if (!orders[id]) throw new BadRequestError("В заказе нет товаров.");
  }
}

// Заказ и строки вне пакета создаёт только разработчик.
function onlyInBatch(e) {
  if (e.requestInfo().context !== "batch" && !e.hasSuperuserAuth()) {
    throw new BadRequestError("Заказ отправляется вместе с товарами, одним запросом.");
  }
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

// Понятное описание действия админа для журнала. null — действие в журнал не пишется.
const COLLECTION_NAMES = {
  companies: "компания", users: "аккаунт", admins: "сотрудник", categories: "категория",
  reject_reasons: "причина отказа", products: "товар", orders: "заказ", order_items: "строка заказа",
  support_tickets: "обращение", ticket_messages: "сообщение в обращении", profile_change_requests: "запрос на изменение",
  legal_documents: "документ", broadcasts: "рассылка", settings: "функция приложения",
};
const SETTING_NAMES = { accept_orders: "Приём заказов", urgent_orders: "Срочные заказы", qr_delivery: "Доставка по QR" };
const DOC_KINDS = { offer: "Публичная оферта", agreement: "Пользовательское соглашение", privacy: "Политика конфиденциальности" };
const AUDIENCE = { all: "всем", suppliers: "поставщикам", shops: "магазинам" };

function describeAdminAction(e, verb) {
  const r = e.record;
  const name = r.collection().name;
  const was = verb === "Изменил" ? r.original() : null;
  const changed = (f) => was && String(r.get(f)) !== String(was.get(f));
  const label = r.getString("name") || r.getString("text") || r.getString("subject") || r.id;
  let action = verb + ": " + (COLLECTION_NAMES[name] || name);
  let target = label;
  let reason = "";

  if (name === "companies") {
    target = r.getString("name");
    if (changed("status")) {
      const to = r.getString("status"), from = was.getString("status");
      if (to === "blocked") { action = from === "pending" ? "Отклонил заявку компании" : "Заблокировал компанию"; reason = r.getString("block_reason"); }
      if (to === "active") action = from === "pending" ? "Одобрил компанию" : "Разблокировал компанию";
    }
  } else if (name === "users" || name === "admins") {
    target = r.getString("name") + ", " + r.getString("phone");
    if (verb === "Создал" && name === "admins") action = "Добавил сотрудника";
    else if (verb === "Изменил" && e.requestInfo().body["password"]) action = "Сбросил пароль";
    else if (changed("blocked")) { action = r.getBool("blocked") ? "Заблокировал аккаунт" : "Разблокировал аккаунт"; reason = r.getString("block_reason"); }
    else if (changed("active")) action = r.getBool("active") ? "Включил доступ сотруднику" : "Отключил доступ сотруднику";
  } else if (name === "products") {
    if (changed("hidden")) { action = r.getBool("hidden") ? "Скрыл товар" : "Вернул товар в каталог"; reason = r.getString("hidden_reason"); }
  } else if (name === "orders") {
    target = "Заказ № " + orderNumberText(r.getInt("number"));
    if (changed("status")) {
      action = r.getString("status") === "rejected" ? "Отменил заказ" : "Сменил статус заказа на «" + r.getString("status") + "»";
      reason = r.getString("reject_comment");
    }
  } else if (name === "profile_change_requests") {
    try { target = e.app.findRecordById("companies", r.getString("company")).getString("name"); } catch (_) {}
    if (changed("status")) {
      action = r.getString("status") === "approved" ? "Одобрил изменение данных" : "Отклонил изменение данных";
      reason = r.getString("reject_reason");
    }
  } else if (name === "support_tickets") {
    target = "Обращение: " + r.getString("subject");
    if (changed("status")) action = r.getString("status") === "closed" ? "Закрыл обращение" : "Открыл обращение снова";
  } else if (name === "ticket_messages") {
    if (verb === "Создал") {
      action = "Ответил на обращение";
      try { target = e.app.findRecordById("support_tickets", r.getString("ticket")).getString("subject"); } catch (_) {}
    } else {
      return null; // отметка «прочитано» в журнал не пишется
    }
  } else if (name === "legal_documents" && verb === "Создал") {
    action = "Опубликовал новую версию документа";
    target = (DOC_KINDS[r.getString("kind")] || r.getString("kind")) + " " + r.getString("version");
  } else if (name === "settings") {
    target = SETTING_NAMES[r.getString("key")] || r.getString("key");
    if (changed("enabled")) action = r.getBool("enabled") ? "Включил функцию" : "Выключил функцию";
  } else if (name === "broadcasts") {
    action = "Отправил рассылку " + (AUDIENCE[r.getString("audience")] || "");
  } else if (name === "categories" || name === "reject_reasons") {
    const what = name === "categories" ? "категорию" : "причину отказа";
    if (verb === "Создал") action = "Добавил " + what;
    else if (changed("active")) action = (r.getBool("active") ? "Вернул " : "Убрал ") + what;
    else action = "Изменил " + what;
  }
  return { action: action, target: target, reason: reason };
}

// Срок отсрочки поставщика: по умолчанию 15 дней, можно от 1 до 90.
const DEFER_DAYS_DEFAULT = 15;
const DEFER_DAYS_MAX = 90;

// Проверяет срок отсрочки поставщика. Пустой срок у новой компании — 15 дней.
function checkDeferDays(company, isNew) {
  const n = company.getInt("payment_defer_days");
  if (isNew && n < 1) { company.set("payment_defer_days", DEFER_DAYS_DEFAULT); return; }
  if (n < 1 || n > DEFER_DAYS_MAX) {
    throw new BadRequestError("Срок отсрочки — от 1 до " + DEFER_DAYS_MAX + " дней.");
  }
}

// Секретный код доставки заказа (для «Доставки по QR»): создаётся вместе с заказом, видит только магазин.
function createDeliveryCode(app, orderId) {
  const s = new Record(app.findCollectionByNameOrId("order_secrets"));
  s.set("id", orderId);
  s.set("order", orderId);
  s.set("code", $security.randomStringWithAlphabet(8, "abcdefghjkmnpqrstuvwxyz23456789"));
  app.save(s);
}

// Код из запроса совпадает с кодом заказа?
function deliveryCodeOk(app, orderId, code) {
  if (!code) return false;
  try {
    return app.findRecordById("order_secrets", orderId).getString("code") === String(code).trim();
  } catch (_) {
    return false;
  }
}

// Самый ранний день (по Бишкеку), с которого может действовать изменённый документ: полный месяц и не меньше 30 дней
// после сегодняшнего. Так же считает админка (pb_public/admin/js/pages/documents.js).
function earliestDocumentDay() {
  const t = new Date(Date.now() + 6 * 3600e3);
  const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  return new Date(Math.max(Date.UTC(y, m + 1, d), Date.UTC(y, m, d + 30)) + 864e5);
}

function checkDocumentDate(app, r) {
  const inForce = app.findRecordsByFilter("legal_documents", "kind = {:k} && id != {:id} && published_at <= @now", "", 1, 0, { k: r.getString("kind"), id: r.id });
  if (!inForce.length) return; // первая версия
  const day = earliestDocumentDay();
  const at = new Date(r.getString("published_at").replace(" ", "T")).getTime();
  if (!(at >= day.getTime() - 6 * 3600e3)) {
    throw new BadRequestError("Новая версия вступает в силу не раньше " + dayMonth(day.toISOString()) + "." + day.getUTCFullYear() + ": пользователей предупреждают за месяц.");
  }
}

module.exports = {
  dropOrderItem,
  todayNoon,
  deliveryDateOk,
  checkDeliveryDate,
  checkOrderBatch,
  onlyInBatch,
  checkDocumentDate,
  createDeliveryCode,
  deliveryCodeOk,
  checkDeferDays,
  DEFER_DAYS_DEFAULT,
  DEFER_DAYS_MAX,
  describeAdminAction,
  PACK_UNIT,
  VOLUME_UNIT,
  NEXT_STATUS,
  COMPANY_REQUEST_FIELDS,
  isUser,
  isAdmin,
  requireActiveAdmin,
  setting,
  orderNumberText,
  dayMonth,
  nextOrderNumber,
  round2,
  recalcOrderTotal,
  notify,
  checkOneAccountPerCompany,
  audit,
};
