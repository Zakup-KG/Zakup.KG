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

function recalcOrderTotal(app, orderId) {
  const order = app.findRecordById("orders", orderId);
  const items = app.findRecordsByFilter("order_items", "order = {:o}", "", 0, 0, { o: orderId });
  let total = 0;
  for (const it of items) total += it.getFloat("price") * it.getFloat("qty");
  order.set("total", round2(total));
  app.save(order);
}

// Текст не длиннее поля в базе: длинное название или причина раньше срывали запись, и уведомление не приходило никому.
const cut = (s, max) => (String(s).length > max ? String(s).slice(0, max - 1) + "…" : String(s));

// Номер телефона в одном виде: +996 и 9 цифр. «0700 12-34-56», «996700123456» и «+996700123456» — один и тот же номер,
// второй аккаунт на него не завести.
function normPhone(value) {
  const d = String(value || "").replace(/\D/g, "").replace(/^00/, "").replace(/^9960(?=\d{9}$)/, "996").replace(/^0(?=\d{9}$)/, "996");
  return d ? "+" + (d.length === 9 ? "996" + d : d) : "";
}

// ИНН уже есть у другой компании (закрытые не считаются: их ИНН свободен).
function innTaken(app, inn, exceptId) {
  const list = app.findRecordsByFilter("companies", "inn = {:inn} && id != {:id}", "", 0, 0, { inn: inn, id: exceptId || "" });
  return list.some((c) => !c.getString("closed_at"));
}

function notify(app, data) {
  const r = new Record(app.findCollectionByNameOrId("notifications"));
  r.load({
    company: data.company,
    user: data.user || "",
    kind: data.kind,
    text: cut(data.text, 500),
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
  r.load({ admin: adminId, action: cut(action, 200), target: cut(target || "", 200), reason: cut(reason || "", 500) });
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
      if (to === "rejected") { action = "Отклонил заявку компании"; reason = r.getString("block_reason"); }
      if (to === "blocked") { action = "Заблокировал компанию"; reason = r.getString("block_reason"); }
      if (to === "active") action = from === "blocked" ? "Разблокировал компанию" : "Одобрил компанию";
      // Повторная заявка: в журнал — что компания в ней исправила
      if (to === "active" && from === "pending" && was.getString("block_reason")) reason = reapplyChanges(e.app, r.id);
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

// Что компания исправила в последней повторной заявке: «ИНН: 1… → 2…; Название: …».
function reapplyChanges(app, companyId) {
  const last = app.findRecordsByFilter("profile_change_requests", "company = {:c} && status = 'approved' && decided_by = ''", "-created", 1, 0, { c: companyId });
  if (!last.length) return "";
  const changes = JSON.parse(toString(last[0].get("changes"))) || {}, names = { name: "Название", inn: "ИНН", address: "Адрес", phone: "Телефон" };
  return Object.keys(names).filter((k) => changes[k] && changes[k].old !== changes[k].new)
    .map((k) => names[k] + ": " + (changes[k].old || "—") + " → " + changes[k].new).join("; ");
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

module.exports = {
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
  normPhone,
  innTaken,
  checkOneAccountPerCompany,
  audit,
};
