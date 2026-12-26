/// <reference path="../pb_data/types.d.ts" />

// Второй аудит (26 декабря 2026).
//
// Ограничения частоты. Строки внутри пакета PocketBase считает по одной, и общий предел «30 новых записей за 10 секунд»
// не давал отправить из интернета заказ больше чем на 30 товаров и загрузить прайс больше чем на 30 новых позиций.
// Для строк заказа и товаров предел теперь свой. Вход сотрудников Zakup.KG — 5 попыток в минуту.
// Пакет — не больше 5 МБ: самый большой заказ занимает около 100 КБ, фото пакетом не отправляются.
//
// Поиск. База сравнивает русские и кыргызские буквы с учётом регистра: «молоко» не находило «Молоко». У товаров, компаний и
// пользователей появилось поле search — тот же текст маленькими буквами. Заполняет его сервер (pb_hooks/search.pb.js).
const LIMITS = [
  { label: "order_items:create", maxRequests: 5000, duration: 10 },
  { label: "products:create", maxRequests: 1000, duration: 10 },
  { label: "admins:auth", maxRequests: 5, duration: 60 },
];
const SOURCES = { products: ["name", "barcode"], companies: ["name"], users: ["name"] };

// Как в pb_hooks/lib/search.js на день этой миграции
const plain = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").replace(/ү/g, "у").replace(/ө/g, "о").replace(/ң/g, "н")
  .replace(/[«»"“”„]/g, "").replace(/\s+/g, " ").trim();

const rulesOf = (s) => s.rateLimits.rules.map((r) => ({ label: r.label, maxRequests: r.maxRequests, duration: r.duration, audience: r.audience }));
const isNew = (r) => LIMITS.some((x) => x.label === r.label);

migrate((app) => {
  const s = app.settings();
  s.rateLimits.rules = LIMITS.concat(rulesOf(s).filter((r) => !isNew(r)));
  s.batch.maxBodySize = 5 * 1024 * 1024;
  app.save(s);

  for (const name in SOURCES) {
    const c = app.findCollectionByNameOrId(name);
    c.fields.add(new TextField({ name: "search", max: 1000 }));
    app.save(c);
    const cols = SOURCES[name];
    const rows = arrayOf(new DynamicModel({ id: "", a: "", b: "" }));
    app.db().newQuery("SELECT id, " + cols[0] + " AS a, " + (cols[1] || "''") + " AS b FROM {{" + name + "}}").all(rows);
    for (const r of rows) {
      app.db().newQuery("UPDATE {{" + name + "}} SET search = {:s} WHERE id = {:id}").bind({ s: plain(r.a + " " + r.b), id: r.id }).execute();
    }
  }
}, (app) => {
  for (const name in SOURCES) {
    const c = app.findCollectionByNameOrId(name);
    c.fields.removeByName("search");
    app.save(c);
  }
  const s = app.settings();
  s.rateLimits.rules = rulesOf(s).filter((r) => !isNew(r));
  s.batch.maxBodySize = 0;
  app.save(s);
});
