/// <reference path="../pb_data/types.d.ts" />

// Товары: старую цену ставит сервер.
// Когда поставщик меняет цену, прежняя цена сама записывается в «Старая цена» (old_price).
// Если новая цена ниже, магазин видит старую зачёркнутой и товар попадает в «Скидки».
// Вручную старую цену больше не вводят: без смены цены она остаётся прежней.
onRecordUpdate((e) => {
  const r = e.record;
  const before = r.original();
  const was = before.getFloat("price");
  const now = r.getFloat("price");
  if (now !== was) {
    r.set("old_price", was);
  } else {
    r.set("old_price", before.getFloat("old_price"));
  }
  e.next();
}, "products");

// Сколько товаров в каждой категории каталога — одним запросом. Раньше приложение спрашивало каждую категорию
// отдельно, и каталог открывался на несколько секунд позже. Условия — как в правиле доступа products для магазина.
routerAdd("GET", "/api/zakup/catalog-counts", (e) => {
  const counts = {};
  let total = 0;
  const companyId = e.auth.getString("company");
  const company = companyId ? e.app.findRecordById("companies", companyId) : null;
  if (e.auth.getString("role") === "shop" && !e.auth.getBool("blocked") && company && company.getString("status") === "active") {
    const rows = arrayOf(new DynamicModel({ category: "", n: 0 }));
    e.app.db().newQuery(
      "SELECT p.category AS category, COUNT(*) AS n FROM products p JOIN companies c ON c.id = p.supplier AND c.status = 'active'" +
      " WHERE p.hidden = FALSE AND p.archived = FALSE AND p.in_stock = TRUE GROUP BY p.category"
    ).all(rows);
    for (const r of rows) { counts[r.category] = r.n; total += r.n; }
  }
  return e.json(200, { total: total, counts: counts });
}, $apis.requireAuth("users"));
