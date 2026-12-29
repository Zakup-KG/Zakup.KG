// Проверка запросов обычных пользователей (security.pb.js, orders.pb.js): что можно просить в filter, sort и expand.
// Приложение, сайт и ZSklad укладываются в эти правила; админам и разработчику можно всё.

// Фильтр и сортировка — только по полям самой коллекции. Условие через связь заставляет базу перебирать чужие таблицы, а по
// числу найденных строк можно было бы гадать о чужих данных.
function checkFilter(filter, sort) {
  for (const text of [outsideQuotes(String(filter || "")), outsideQuotes(String(sort || ""))]) {
    // Комментарии в фильтре клиентам не нужны, а кавычка внутри комментария сбила бы разбор строк
    if (text.indexOf("//") !== -1 || /[A-Za-z_]\w*\s*\.\s*[A-Za-z_@]/.test(text)) throw new BadRequestError("Такой фильтр не поддерживается.");
  }
}

// Фильтр без текста в кавычках. Конец текста ищем точно как PocketBase: такая же кавычка, перед которой нет «\».
function outsideQuotes(s) {
  let out = "", quote = "", prev = "";
  for (const ch of s) {
    if (quote) {
      if (ch === quote && prev !== "\\") { quote = ""; out += "''"; }
    } else if (ch === "'" || ch === '"') quote = ch;
    else out += ch;
    prev = quote === ch ? "" : ch;
  }
  return out;
}

// Подписка на живые обновления: просит ли она свои условия, порядок или вложенные данные. Запись вида \u0066ilter — то же
// слово другими знаками; наши клиенты так не пишут.
function asksMore(options) {
  return /\\u|"(filter|expand|sort)"/i.test(options);
}

// Вложенные данные. Прямые связи (заказ → магазин) — по одной записи, их можно. Обратные (поставщик → все его товары)
// тянут тысячи записей, поэтому из них — только строки заказа, один раз и первым шагом.
function checkExpand(expand) {
  for (const path of String(expand || "").split(",")) {
    path.trim().split(".").forEach((step, i) => {
      if (step.indexOf("_via_") !== -1 && !(i === 0 && step === "order_items_via_order")) {
        throw new BadRequestError("Такие вложенные данные не поддерживаются.");
      }
    });
  }
}

// Параметр из адреса запроса внутри пакета: /api/collections/orders/records?expand=shop
function paramOf(url, name) {
  const text = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch (_) { return s; } };
  const i = String(url).indexOf("?");
  if (i === -1) return "";
  for (const pair of String(url).slice(i + 1).split("&")) {
    const k = pair.indexOf("=");
    if (text(k === -1 ? pair : pair.slice(0, k)) === name) return k === -1 ? "" : text(pair.slice(k + 1));
  }
  return "";
}

// Условие «моё» для списков, где правило доступа и так отдаёт только своё. Права оно не меняет, а базе даёт найти строки по
// индексу: без него она перебирала всю таблицу заказов и уведомлений на каждый экран.
function ownFilter(auth, collection) {
  const role = auth.getString("role"), company = auth.getString("company");
  if (!company) return "";
  if (collection === "notifications") return "company = '" + company + "'";
  if (collection === "orders" && role === "courier") return "courier = '" + auth.id + "'";
  if (collection === "orders") return (role === "shop" ? "shop" : "supplier") + " = '" + company + "'";
  if (collection === "products" && role !== "shop") return "supplier = '" + company + "'";
  return "";
}

module.exports = { checkFilter, checkExpand, asksMore, paramOf, ownFilter };
