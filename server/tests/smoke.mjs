// Проверка основных сценариев на живом PocketBase.
// Запуск: см. server/README.md (раздел «Проверка»).
//   PB_URL=http://127.0.0.1:8090 PB_SU_EMAIL=... PB_SU_PASSWORD=... node tests/smoke.mjs

import http from "node:http";

const URL_ = process.env.PB_URL || "http://127.0.0.1:8090";
const SU_EMAIL = process.env.PB_SU_EMAIL;
const SU_PASSWORD = process.env.PB_SU_PASSWORD;

let passed = 0;
let failed = 0;
const ok = (cond, name, extra) => {
  if (cond) { passed++; console.log("  ok  " + name); }
  else { failed++; console.log("  FAIL " + name + (extra ? " — " + JSON.stringify(extra) : "")); }
};

async function api(method, path, body, token) {
  const res = await fetch(URL_ + path, {
    method,
    headers: Object.assign({ "Content-Type": "application/json" }, token ? { Authorization: token } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
}
const create = (col, body, token) => api("POST", `/api/collections/${col}/records`, body, token);
const update = (col, id, body, token) => api("PATCH", `/api/collections/${col}/records/${id}`, body, token);
const view = (col, id, token) => api("GET", `/api/collections/${col}/records/${id}`, null, token);
const list = (col, token, q = "") => api("GET", `/api/collections/${col}/records?perPage=200${q}`, null, token);
const login = async (col, identity, password) =>
  (await api("POST", `/api/collections/${col}/auth-with-password`, { identity, password })).data?.token;

const run = Date.now().toString().slice(-6);
const phone = (n) => "+99670" + run + n;
const inn = (n) => ("1" + run + n).padEnd(14, "0");

const su = await login("_superusers", SU_EMAIL, SU_PASSWORD);
if (!su) { console.error("Не удалось войти суперпользователем"); process.exit(1); }

console.log("Админ");
const adminPhone = phone("01");
await create("admins", { phone: adminPhone, name: "Админ", active: true, password: "admin12345", passwordConfirm: "admin12345" }, su);
const admin = await login("admins", adminPhone, "admin12345");
ok(!!admin, "админ входит по телефону");
const adminRec = (await api("POST", "/api/collections/admins/auth-refresh", null, admin)).data.record;

console.log("Регистрация");
async function register(role, n, companyName) {
  const p = phone(n);
  const u = await create("users", { phone: p, name: companyName + " владелец", role, password: "pass12345", passwordConfirm: "pass12345" });
  const t = await login("users", p, "pass12345");
  const c = await create("companies", { type: role === "shop" ? "supplier" : "shop", name: companyName, inn: inn(n), address: "Бишкек" }, t);
  return { user: u.data, token: t, company: c.data, phone: p };
}
const sup = await register("supplier", "11", "Дистрибьютор");
const shop = await register("shop", "21", "Магазин Ак-Жол");
ok(sup.company?.status === "pending", "новая компания на проверке", sup.company);
ok(shop.company?.type === "shop", "тип компании ставится по роли аккаунта, а не из приложения");
const selfActive = await register("shop", "22", "Хитрый магазин");
ok(!selfActive.company?.id || selfActive.company.status === "pending", "компания не может сама себя одобрить");

const second = await create("users", { phone: phone("12"), name: "Второй", role: "supplier", company: sup.company.id, password: "pass12345", passwordConfirm: "pass12345" });
ok(second.status >= 400, "нельзя подставить компанию при регистрации");
const badCourier = await create("users", { phone: phone("13"), name: "Курьер?", role: "courier", password: "pass12345", passwordConfirm: "pass12345" });
ok(badCourier.status >= 400, "доставщика нельзя зарегистрировать самому");
const secondCompany = await create("companies", { type: "supplier", name: "Ещё одна", inn: inn("14"), address: "Ош" }, sup.token);
ok(secondCompany.status >= 400, "второй компании у аккаунта быть не может");

const pendingProduct = await create("products", { supplier: sup.company.id, category: "", name: "x", pack_type: "piece", price: 1 }, sup.token);
ok(pendingProduct.status >= 400, "поставщик на проверке не добавляет товары");

console.log("Админ одобряет компании");
await update("companies", sup.company.id, { status: "active" }, admin);
await update("companies", shop.company.id, { status: "active" }, admin);
const log1 = await list("audit_log", admin);
ok(log1.data.items.some((i) => i.action === "Одобрил компанию"), "одобрение попало в журнал");
// токены перевыпускать не нужно: правила читают компанию из базы
const supSelfEdit = await update("companies", sup.company.id, { name: "Новое имя" }, sup.token);
ok(supSelfEdit.status >= 400, "название компании сам не поменяешь");
const supTerms = await update("companies", sup.company.id, { delivery_days: 1, payment_defer_days: 7 }, sup.token);
ok(supTerms.status === 200, "сроки доставки и отсрочку поставщик меняет сам", supTerms.data);
ok(sup.company.payment_defer_days === 15, "новый поставщик получает отсрочку 15 дней", sup.company);
ok((await update("companies", sup.company.id, { payment_defer_days: 0 }, sup.token)).status >= 400, "отсрочку меньше 1 дня не поставить");
ok((await update("companies", sup.company.id, { payment_defer_days: 91 }, sup.token)).status >= 400, "отсрочку больше 90 дней не поставить");

console.log("Товары");
const cats = await list("categories", sup.token);
ok(cats.data.items.length >= 21, "категории из справочника (не меньше 21)", cats.data.items.length);
const milk = await create("products", { supplier: sup.company.id, category: cats.data.items[0].id, name: "Молоко 3,2%", volume: 1, volume_unit: "l", pack_type: "box", pack_qty: 12, price: 960, in_stock: true }, sup.token);
const kefir = await create("products", { supplier: sup.company.id, category: cats.data.items[0].id, name: "Кефир", pack_type: "piece", price: 85, in_stock: true }, sup.token);
const gone = await create("products", { supplier: sup.company.id, category: cats.data.items[0].id, name: "Сметана", pack_type: "piece", price: 120, in_stock: false }, sup.token);
ok(milk.status === 200 && kefir.status === 200, "поставщик добавил товары", milk.data);
const shopCatalog = await list("products", shop.token);
ok(shopCatalog.data.items.length === 2, "магазин не видит товар не в наличии", shopCatalog.data.items.map((i) => i.name));
const hideBySupplier = await update("products", milk.data.id, { hidden: true }, sup.token);
ok(hideBySupplier.status >= 400, "отметку «скрыт» ставит только админ");
const shopEdits = await update("products", milk.data.id, { price: 1 }, shop.token);
ok(shopEdits.status >= 400, "магазин не меняет чужой товар");
const cheaper = await update("products", gone.data.id, { price: 100 }, sup.token);
const renamed = await update("products", gone.data.id, { name: "Сметана 20%", old_price: 999 }, sup.token);
ok(cheaper.data.price === 100 && renamed.status === 200 && !("old_price" in cheaper.data) && !("old_price" in renamed.data), "цена меняется, старой цены и скидок нет", renamed.data);

console.log("Доставщик");
const courierPhone = phone("15");
const courier = await create("users", { phone: courierPhone, name: "Азамат", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, sup.token);
ok(courier.status === 200 && courier.data.company === sup.company.id, "поставщик добавил доставщика, компания поставлена сервером", courier.data);
ok(!!(await login("users", courierPhone, "pass12345")), "доставщик входит по телефону и паролю");
const newPass = await update("users", courier.data.id, { password: "newpass123", passwordConfirm: "newpass123" }, sup.token);
ok(newPass.status === 200, "поставщик меняет пароль доставщику без старого пароля", newPass.data);
const courierToken = await login("users", courierPhone, "newpass123");
ok(!!courierToken, "доставщик входит с новым паролем");

console.log("Кто что видит: товары и компании");
{
  const rival = await register("supplier", "31", "Конкурент");
  const waitSup = await register("supplier", "32", "Поставщик ждёт");
  await update("companies", rival.company.id, { status: "active" }, admin);
  const rivalCourier = await create("users", { phone: phone("33"), name: "Чужой курьер", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, rival.token);
  const rivalCourierT = await login("users", phone("33"), "pass12345");
  const juice = await create("products", { supplier: rival.company.id, category: cats.data.items[0].id, name: "Сок конкурента", pack_type: "piece", price: 70, in_stock: true }, rival.token);
  ok(rivalCourier.status === 200 && juice.status === 200, "второй поставщик работает", juice.data);
  const lonePhone = phone("34");
  await create("users", { phone: lonePhone, name: "Без компании", role: "shop", password: "pass12345", passwordConfirm: "pass12345" });
  const lone = await login("users", lonePhone, "pass12345");
  const others = [["неодобренный магазин", selfActive.token, []], ["неодобренный поставщик", waitSup.token, []], ["аккаунт без компании", lone, []],
    ["гость", undefined, []], ["второй поставщик", rival.token, [juice.data.id]], ["доставщик второго", rivalCourierT, [juice.data.id]]];
  for (const [who, t, own] of others) {
    const seen = (await list("products", t)).data.items || [];
    ok(seen.every((p) => own.includes(p.id)) && seen.length === own.length, who + " не видит чужие товары списком", seen.map((p) => p.name));
    ok((await view("products", kefir.data.id, t)).status === 404, who + " не открывает чужой товар по id");
  }
  ok((await list("products", sup.token)).data.items.every((p) => p.supplier === sup.company.id), "поставщик видит только свои товары");
  ok((await view("products", juice.data.id, courierToken)).status === 404, "доставщик не открывает товар чужого поставщика");
  const feed = (await list("products", shop.token)).data.items.map((p) => p.name);
  ok(feed.includes("Кефир") && feed.includes("Сок конкурента"), "одобренный магазин видит каталог всех поставщиков", feed);

  const cos = async (t) => ((await list("companies", t)).data.items || []).map((c) => c.name).sort().join();
  ok((await cos(lone)) === "", "аккаунт без компании не видит чужие ИНН и телефоны", await cos(lone));
  ok((await cos(selfActive.token)) === "Хитрый магазин", "неодобренный магазин видит только свою компанию", await cos(selfActive.token));
  ok((await cos(waitSup.token)) === "Поставщик ждёт", "неодобренный поставщик видит только свою компанию", await cos(waitSup.token));
  ok((await cos(rival.token)) === "Конкурент", "поставщик не видит других поставщиков", await cos(rival.token));
  ok((await cos(shop.token)) === ["Дистрибьютор", "Конкурент", "Магазин Ак-Жол"].join(), "магазин видит поставщиков и не видит другие магазины", await cos(shop.token));
  await update("products", juice.data.id, { archived: true, in_stock: false }, rival.token);
  await update("companies", rival.company.id, { status: "blocked", block_reason: "тест" }, admin);
}

console.log("Защита аккаунта и заявок");
{
  ok((await update("users", shop.user.id, { phone: phone("35") }, shop.token)).status === 400, "номер для входа сам себе не сменить");
  ok((await update("users", courier.data.id, { phone: courierPhone, name: "Азамат" }, sup.token)).status === 200, "поставщик правит своего доставщика");
  const reset = await create("support_tickets", { kind: "password_reset", user: shop.user.id, phone: sup.phone, subject: "Сброс" }, shop.token);
  ok(reset.data.kind === "question" && reset.data.phone === shop.phone, "вошедший не просит сброс пароля на чужой номер", reset.data);
  await update("support_tickets", reset.data.id, { status: "closed" }, admin);
  const bad = await create("profile_change_requests", { company: shop.company.id, requested_by: shop.user.id, changes: { name: { new: { a: 1 } } } }, shop.token);
  ok(bad.status === 400, "новое название — только текст", bad.data);
  const fake = await create("profile_change_requests", { company: selfActive.company.id, requested_by: selfActive.user.id, changes: { name: { old: "Подделка", new: "Новое" } } }, selfActive.token);
  ok(fake.data.changes?.name?.old === "Хитрый магазин", "«было» в заявке пишет сервер", fake.data);
  await update("profile_change_requests", fake.data.id, { status: "rejected", reject_reason: "тест" }, admin);
  const long = await create("broadcasts", { audience: "all", text: "я".repeat(501), sent_by: adminRec.id }, admin);
  ok(long.status === 400, "рассылка длиннее уведомления не принимается", long.data);
  const funnel = { "Tailscale-Funnel-Request": "?1" };
  const hit = (path, method = "GET", token) => fetch(URL_ + path, { method, headers: { ...funnel, "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: method === "POST" ? JSON.stringify({ identity: SU_EMAIL, password: SU_PASSWORD }) : undefined }).then((r) => r.status);
  const suCol = (await api("GET", "/api/collections/_superusers", null, su)).data.id;
  for (const name of ["_superusers", "_SUPERUSERS", "_super%75sers", suCol]) {
    ok((await hit(`/api/collections/${name}/auth-with-password`, "POST")) === 404, "вход разработчика из интернета закрыт: " + name);
  }
  ok((await hit("/_/")) === 404 && (await hit("/api/settings", "GET", su)) === 404, "панель и ключ разработчика из интернета не действуют");
  // Админка из интернета закрыта так же: страница, вход и ключ сотрудника; без Funnel (Tailscale, сам сервер) — открыта
  const admCol = (await api("GET", "/api/collections/admins", null, su)).data.id, shutAdmin = [];
  for (const [p, m, t] of [["/admin/"], ["/admin"], ["/admin/js/main.js"], ["/api/collections/admins/auth-with-password", "POST"], ["/api/collections/ADMINS/auth-with-password", "POST"], [`/api/collections/${admCol}/auth-with-password`, "POST"],
    ["/api/collections/admins/auth-refresh", "POST", admin], ["/api/collections/companies/records", "GET", admin], ["/api/batch", "POST", admin]]) shutAdmin.push(await hit(p, m, t));
  const raw = (path) => new Promise((done) => http.get({ host: new URL(URL_).hostname, port: new URL(URL_).port, path, headers: funnel }, (r) => { r.resume(); done(r.statusCode); }));
  for (const p of ["/app/%2e%2e/admin/", "/app/..%2fadmin/index.html", "/%61dmin/", "/admin%2findex.html"]) shutAdmin.push(await raw(p)); // fetch такие адреса исправляет сам
  ok(shutAdmin.every((x) => x === 404) && (await fetch(URL_ + "/admin/")).status === 200 && (await list("companies", admin)).status === 200, "админка из интернета закрыта, через Tailscale открывается", shutAdmin);
  ok((await hit("/api/collections/products/records", "GET", shop.token)) === 200 && (await hit("/app/")) === 200, "обычные запросы и сайт из интернета работают");
  const filt = (f, t, sort = "") => list("products", t, `&filter=${encodeURIComponent(f)}&sort=${encodeURIComponent(sort)}`).then((r) => r.status);
  ok((await filt('supplier.orders_via_supplier.total > 1', shop.token)) === 400 && (await filt("", shop.token, "supplier.name")) === 400, "фильтр через чужие таблицы пользователям закрыт");
  ok((await filt('name ~ "a.b \\" c.d" || barcode = "1.x"', shop.token)) === 200, "точка внутри текста поиска не мешает");
  ok((await filt('supplier.name ~ "Дистр"', admin)) === 200, "админу фильтр по связям нужен и работает");
  const cc = (await api("GET", "/api/zakup/catalog-counts", null, shop.token)).data, ccNo = (await api("GET", "/api/zakup/catalog-counts", null, selfActive.token)).data;
  const seenNow = (await list("products", shop.token)).data.items.length;
  ok(cc.total === seenNow && Object.values(cc.counts).reduce((a, b) => a + b, 0) === seenNow && ccNo.total === 0, "числа у категорий совпадают с каталогом, неодобренному — пусто", [cc, seenNow, ccNo]);
  for (const p of ["/app/", "/admin/"]) {
    const csp = (await fetch(URL_ + p)).headers.get("content-security-policy") || "";
    ok(csp.includes("script-src 'self';") && !(await (await fetch(URL_ + p)).text()).match(/<script>/), "страница " + p + " выполняет только свои скрипты", csp);
  }
}

console.log("Заказ");
// Клиент заранее придумывает id заказа (15 символов a-z0-9), чтобы заказ и строки ушли одним запросом.
const orderId = ("o" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
const batch = await api("POST", "/api/batch", {
  requests: [
    { method: "POST", url: "/api/collections/orders/records", body: { id: orderId, shop: shop.company.id, supplier: sup.company.id, total: 1, status: "delivered", payment: "defer", defer_days: 99 } },
    { method: "POST", url: "/api/collections/order_items/records", body: { order: orderId, product: milk.data.id, qty: 2, price: 1 } },
    { method: "POST", url: "/api/collections/order_items/records", body: { order: orderId, product: kefir.data.id, qty: 10 } },
  ],
}, shop.token);
ok(batch.status === 200, "магазин создал заказ со строками одним пакетным запросом", batch.data);
ok(batch.data[0] && batch.data[0].body.defer_days === 7, "заказ берёт срок отсрочки у поставщика, а не из запроса", batch.data[0] && batch.data[0].body);
const failBatch = await api("POST", "/api/batch", {
  requests: [
    { method: "POST", url: "/api/collections/orders/records", body: { shop: shop.company.id, supplier: sup.company.id } },
    { method: "POST", url: "/api/collections/order_items/records", body: { order: "nonexistent0000", product: gone.data.id, qty: 1 } },
  ],
}, shop.token);
const ordersAfterFail = await list("orders", shop.token);
ok(failBatch.status >= 400 && ordersAfterFail.data.items.length === 1, "если строка не прошла — заказ не сохраняется", failBatch.data);
let order = (await api("GET", `/api/collections/orders/records/${orderId}`, null, shop.token)).data;
ok(order.status === "new", "статус ставит сервер");
ok(order.total === 960 * 2 + 85 * 10, "сумма считается по ценам из базы, а не из приложения", order.total);
ok(order.number > 0, "номер заказа поставлен сервером", order.number);
const huge = await create("order_items", { order: orderId, product: kefir.data.id, qty: 100001 }, shop.token);
ok(huge.status >= 400, "больше 100 000 единиц в строке не заказать");
const goneItem = await create("order_items", { order: orderId, product: gone.data.id, qty: 1 }, shop.token);
ok(goneItem.status >= 400, "товар не в наличии заказать нельзя");

const badStatus = await update("orders", orderId, { status: "delivered" }, sup.token);
ok(badStatus.status >= 400, "нельзя перескочить из «новый» в «доставлен»");
const accept = await update("orders", orderId, { status: "in_work", courier: courier.data.id, delivery_date: "2026-12-02 00:00:00.000Z" }, sup.token);
ok(accept.status === 200 && accept.data.courier_name === "Азамат" && accept.data.accepted_at, "поставщик принял и назначил доставщика", accept.data);

const shopSeesUsers = await list("users", shop.token);
ok(shopSeesUsers.data.items.some((u) => u.id === courier.data.id) && !shopSeesUsers.data.items.some((u) => u.id === sup.user.id),
  "магазин видит своего доставщика, но не чужие аккаунты", shopSeesUsers.data.items.map((u) => u.name));
const notes = await list("notifications", shop.token);
ok(notes.data.items.some((n) => n.kind === "accepted"), "магазин получил уведомление «принят»");
const supNotes = await list("notifications", sup.token);
ok(supNotes.data.items.some((n) => n.kind === "new_order"), "поставщик получил уведомление о новом заказе");
const courierNotes = await list("notifications", courierToken);
ok(courierNotes.data.items.length === 1 && courierNotes.data.items[0].kind === "assigned" && courierNotes.data.items[0].text.indexOf("Вам назначен заказ") === 0,
  "доставщик получил уведомление о назначении и не видит уведомления компании", courierNotes.data.items);
const supSeesCourierNote = (await list("notifications", sup.token)).data.items.some((n) => n.kind === "assigned");
ok(!supSeesCourierNote, "уведомление доставщика не видно поставщику");

const courierOrders = await list("orders", courierToken);
ok(courierOrders.data.items.length === 1, "доставщик видит назначенный ему заказ");
const courierPay = await update("orders", orderId, { paid: true }, courierToken);
ok(courierPay.status >= 400, "доставщик не отмечает оплату");
// Доставка по QR (включена в настройках): код доставки видит только магазин
const codeOf = async (id) => (await view("order_secrets", id, shop.token)).data?.code;
const code1 = await codeOf(orderId);
ok(typeof code1 === "string" && code1.length >= 6, "магазин видит код доставки своего заказа", code1);
ok((await view("order_secrets", orderId, courierToken)).status === 404, "доставщик не видит код доставки");
ok((await view("order_secrets", orderId, sup.token)).status === 404, "поставщик не видит код доставки");
ok((await list("order_secrets", courierToken)).data.items.length === 0, "доставщик не находит коды списком");
ok((await update("orders", orderId, { status: "delivered" }, courierToken)).status >= 400, "без QR-кода доставку не отметить");
ok((await update("orders", orderId, { status: "delivered", delivery_code: "wrongcod" }, courierToken)).status >= 400, "с чужим кодом доставку не отметить");
ok((await update("orders", orderId, { status: "delivered", delivery_code: orderId }, courierToken)).status >= 400, "номер заказа вместо кода не подходит");
const delivered = await update("orders", orderId, { status: "delivered", delivery_code: code1 }, courierToken);
ok(delivered.status === 200 && delivered.data.delivered_at, "доставщик отметил «доставлен»", delivered.data);
const back = await update("orders", orderId, { status: "new" }, sup.token);
ok(back.status >= 400, "статус назад не идёт");

console.log("Кто видит какие компании");
await update("companies", selfActive.company.id, { status: "active" }, admin);
const names = async (token) => ((await list("companies", token)).data.items || []).map((c) => c.name);
const shopSees = await names(shop.token), otherSees = await names(selfActive.token), supCos = await names(sup.token);
ok(shopSees.includes("Дистрибьютор") && shopSees.includes("Магазин Ак-Жол"), "магазин видит поставщика и себя", shopSees);
ok(!shopSees.includes("Хитрый магазин"), "магазин не видит другие магазины", shopSees);
ok(!otherSees.includes("Магазин Ак-Жол"), "чужой магазин не видит данные магазина", otherSees);
ok(supCos.includes("Магазин Ак-Жол") && !supCos.includes("Хитрый магазин"), "поставщик видит только магазины своих заказов", supCos);
ok((await view("companies", shop.company.id, selfActive.token)).status === 404, "карточку чужого магазина не открыть по id");
const courierCos = await names(courierToken);
ok(courierCos.includes("Магазин Ак-Жол") && !courierCos.includes("Хитрый магазин"), "доставщик видит магазин своего заказа и не видит чужие", courierCos);
const courierOrder = await api("GET", `/api/collections/orders/records/${orderId}?expand=shop`, null, courierToken);
ok(courierOrder.data?.expand?.shop?.name === "Магазин Ак-Жол", "в заказе у доставщика есть магазин: название, адрес, телефон", courierOrder.data?.expand);

console.log("Долги и отчёт");
const debts = await list("debts", shop.token);
ok(debts.data.items.length === 1 && debts.data.items[0].sum === order.total, "долг магазина = сумма доставленного неоплаченного", debts.data);
const daily = await list("daily_sales", sup.token);
ok(daily.data.items.length === 1 && daily.data.items[0].orders_count === 1, "отчёт по дням у поставщика", daily.data);
const shopDaily = await list("daily_sales", shop.token);
ok(shopDaily.data.items.length === 0, "магазин не видит отчёт поставщика");
await update("orders", orderId, { paid: true }, sup.token);
ok((await update("orders", orderId, { paid: false }, sup.token)).status === 400, "погашенный долг поставщик не возвращает");
const debts2 = await list("debts", shop.token);
ok(debts2.data.items.length === 0, "после оплаты долга нет");

console.log("Оплата при доставке и служебные поля");
async function placeOrder(payment) {
  const id = ("p" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
  const r = await api("POST", "/api/batch", { requests: [
    { method: "POST", url: "/api/collections/orders/records", body: { id, shop: shop.company.id, supplier: sup.company.id, payment } },
    { method: "POST", url: "/api/collections/order_items/records", body: { order: id, product: kefir.data.id, qty: 2 } },
  ] }, shop.token);
  return r.status === 200 ? id : null;
}
const acceptBy = (id, courierId) => update("orders", id, { status: "in_work", courier: courierId, delivery_date: "2026-12-03 06:00:00.000Z" }, sup.token);

const nowId = await placeOrder("now");
await acceptBy(nowId, courier.data.id);
const nowDone = await update("orders", nowId, { status: "delivered", delivery_code: await codeOf(nowId) }, courierToken);
ok(nowDone.status === 200 && nowDone.data.paid === true && !!nowDone.data.paid_at, "заказ «сразу» после доставки сам отмечен оплаченным", nowDone.data);
const lateDefer = await update("orders", nowId, { payment: "defer" }, courierToken);
ok(lateDefer.status >= 400, "отсрочку после доставки не поставить");
const lateDate = await update("orders", nowId, { delivery_date: "2026-12-09 06:00:00.000Z" }, sup.token);
ok(lateDate.status >= 400, "дату поставки у доставленного заказа не поменять");
const lateComment = await update("orders", nowId, { reject_comment: "задним числом" }, sup.token);
ok(lateComment.status >= 400, "причину отказа без отказа не написать");

const deferId = await placeOrder("defer");
await acceptBy(deferId, courier.data.id);
// Без «Доставки по QR» код не нужен
const qrSetting = (await list("settings", admin)).data.items.find((x) => x.key === "qr_delivery");
await update("settings", qrSetting.id, { enabled: false }, admin);
const deferDone = await update("orders", deferId, { status: "delivered" }, courierToken);
await update("settings", qrSetting.id, { enabled: true }, admin);
ok(deferDone.status === 200 && deferDone.data.paid === false, "заказ в отсрочку после доставки становится долгом", deferDone.data);
const termAfter = await update("companies", sup.company.id, { payment_defer_days: 10 }, sup.token);
ok(termAfter.status === 200 && (await view("orders", deferId, shop.token)).data.defer_days === 7, "смена срока у поставщика не меняет срок сделанного заказа");
ok((await update("orders", deferId, { defer_days: 30 }, sup.token)).data.defer_days === 7, "срок отсрочки в заказе не поменять");
const term10 = await placeOrder("defer");
ok((await view("orders", term10, shop.token)).data.defer_days === 10, "новый заказ — с новым сроком поставщика");
const courierDebt = await update("orders", deferId, { paid: true }, courierToken);
ok(courierDebt.status === 200 && courierDebt.data.paid === true, "доставщик отметил погашение долга", courierDebt.data);
ok((await list("notifications", sup.token)).data.items.some((n) => n.text.indexOf("Доставщик Азамат: долг по заказу") === 0), "поставщик узнал, что долг погасил доставщик");

const courier2Phone = phone("16");
const courier2 = await create("users", { phone: courier2Phone, name: "Бакыт", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, sup.token);
const moveId = await placeOrder("now");
await acceptBy(moveId, courier.data.id);
const moved = await update("orders", moveId, { courier: courier2.data.id }, sup.token);
ok(moved.status === 200 && moved.data.courier_name === "Бакыт", "поставщик передал заказ другому доставщику", moved.data);
const fakeName = await update("orders", moveId, { courier_name: "Чужое имя", accepted_at: "2020-01-01 00:00:00.000Z" }, sup.token);
ok(fakeName.status === 200 && fakeName.data.courier_name === "Бакыт" && fakeName.data.accepted_at === moved.data.accepted_at, "имя доставщика и даты из запроса не принимаются", fakeName.data);
ok((await list("notifications", courierToken)).data.items.some((n) => n.text.indexOf("передан другому доставщику") !== -1), "прежний доставщик узнал, что заказ снят с него");
const courier2Token = await login("users", courier2Phone, "pass12345");
ok((await list("notifications", courier2Token)).data.items.some((n) => n.kind === "assigned" && n.order === moveId), "новый доставщик получил уведомление о назначении");

console.log("Удаление доставщика");
const del = await api("DELETE", `/api/collections/users/records/${courier.data.id}`, null, sup.token);
ok(del.status === 204, "поставщик удалил доставщика одной кнопкой", del.data);
order = (await api("GET", `/api/collections/orders/records/${orderId}`, null, shop.token)).data;
ok(order.courier_name === "Азамат", "имя доставщика осталось в заказе");
ok(!(await login("users", courierPhone, "newpass123")), "удалённый доставщик не входит");

console.log("Поддержка");
const reset = await create("support_tickets", { kind: "password_reset", phone: shop.phone, subject: "Забыл пароль" });
ok(reset.status === 200 && reset.data.status === "open", "«Забыли пароль» без входа", reset.data);
const guestQuestion = await create("support_tickets", { kind: "question", subject: "Привет" });
ok(guestQuestion.status >= 400, "без входа — только сброс пароля");
const t = await create("support_tickets", { kind: "question", user: shop.user.id, subject: "Вопрос по заказу" }, shop.token);
ok(t.status === 200 && t.data.company === shop.company.id, "магазин написал в поддержку", t.data);
const answer = await create("ticket_messages", { ticket: t.data.id, admin: adminRec.id, text: "Здравствуйте!" }, admin);
ok(answer.status === 200, "админ ответил", answer.data);
const supSees = await list("support_tickets", sup.token);
ok(supSees.data.items.length === 0, "чужие обращения не видны");

console.log("Запрос на изменение данных");
const req = await create("profile_change_requests", { company: shop.company.id, requested_by: shop.user.id, changes: { address: { old: "Бишкек", new: "Бишкек, Чуй 1" } } }, shop.token);
ok(req.status === 200 && req.data.status === "new", "магазин отправил запрос", req.data);
const bad = await create("profile_change_requests", { company: shop.company.id, requested_by: shop.user.id, changes: { status: "active" } }, shop.token);
ok(bad.status >= 400, "через запрос нельзя менять статус");
await update("profile_change_requests", req.data.id, { status: "approved" }, admin);
const shopCompany = (await api("GET", `/api/collections/companies/records/${shop.company.id}`, null, shop.token)).data;
ok(shopCompany.address === "Бишкек, Чуй 1", "после одобрения адрес обновился", shopCompany);

console.log("Блокировка и рассылка");
const bc = await create("broadcasts", { text: "Завтра выходной", audience: "shops", sent_by: adminRec.id }, admin);
ok(bc.status === 200, "админ отправил рассылку", bc.data);
const shopNotes2 = await list("notifications", shop.token);
ok(shopNotes2.data.items.some((n) => n.kind === "broadcast"), "магазин получил рассылку");
await update("users", shop.user.id, { blocked: true, block_reason: "Тест" }, admin);
ok(!(await login("users", shop.phone, "pass12345")), "заблокированный аккаунт не входит");
const log2 = await list("audit_log", admin);
ok(log2.data.items.some((i) => i.action === "Заблокировал аккаунт" && i.reason === "Тест"), "блокировка в журнале с причиной");
const userAudit = await list("audit_log", sup.token);
ok(userAudit.data.items.length === 0, "журнал виден только админам");

const settingsOff = await list("settings", admin);
const acceptOrders = settingsOff.data.items.find((s) => s.key === "accept_orders");
await update("settings", acceptOrders.id, { enabled: false }, admin);
await update("users", shop.user.id, { blocked: false }, admin);
const shopToken2 = await login("users", shop.phone, "pass12345");
const closed = await create("orders", { shop: shop.company.id, supplier: sup.company.id }, shopToken2);
ok(closed.status >= 400, "при выключенном приёме заказов заказ не принимается");
await update("settings", acceptOrders.id, { enabled: true }, admin);

console.log("Документы");
async function uploadDoc(fields, file, token) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append("file", new Blob([file.data], { type: file.type }), file.name);
  const res = await fetch(URL_ + "/api/collections/legal_documents/records", { method: "POST", headers: token ? { Authorization: token } : {}, body: fd });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const pdf = { name: "offer.pdf", type: "application/pdf", data: "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n" };
const docFields = { kind: "offer", version: "t" + run, published_at: new Date().toISOString() };
const noFile = await uploadDoc(docFields, null, admin);
ok(noFile.status === 400, "версия документа без файла и текста не сохраняется", noFile.data);
const txt = await uploadDoc(docFields, { name: "a.txt", type: "text/plain", data: "hi" }, admin);
ok(txt.status === 400, "в документ можно загрузить только PDF или Word");
const userDoc = await uploadDoc(docFields, pdf, sup.token);
ok(userDoc.status >= 400, "пользователь не может выложить документ");
const doc = await uploadDoc(docFields, pdf, admin);
ok(doc.status === 200 && !!doc.data.file, "админ загрузил файл новой версии документа", doc.data);
const docFile = await fetch(URL_ + "/api/files/legal_documents/" + doc.data.id + "/" + doc.data.file);
ok(docFile.status === 200, "файл документа скачивается без входа");
const docAccept = await create("document_acceptances", { user: sup.user.id, document: doc.data.id }, sup.token);
ok(docAccept.status === 200, "пользователь принимает новую версию");
const log3 = await list("audit_log", admin);
ok(log3.data.items.some((i) => i.action === "Опубликовал новую версию документа" && i.target === "Публичная оферта t" + run), "публикация документа в журнале");

console.log("Админ-панель");
const oid2 = ("a" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
const b2 = await api("POST", "/api/batch", { requests: [
  { method: "POST", url: "/api/collections/orders/records", body: { id: oid2, shop: shop.company.id, supplier: sup.company.id } },
  { method: "POST", url: "/api/collections/order_items/records", body: { order: oid2, product: kefir.data.id, qty: 1 } },
] }, shopToken2);
ok(b2.status === 200, "ещё один заказ для проверки отмены", b2.data);
await update("orders", oid2, { status: "in_work" }, sup.token);
const noReason = await update("orders", oid2, { status: "rejected" }, admin);
ok(noReason.status >= 400, "админ не может отменить заказ без причины");
const cancel = await update("orders", oid2, { status: "rejected", reject_comment: "Тест отмены" }, admin);
ok(cancel.status === 200 && cancel.data.status === "rejected", "админ отменил заказ в работе", cancel.data);
const supNotes3 = await list("notifications", sup.token);
ok(supNotes3.data.items.some((n) => n.text.indexOf("отменён Zakup.KG: Тест отмены") !== -1), "поставщик получил уведомление об отмене");
const log4 = await list("audit_log", admin);
ok(log4.data.items.some((i) => i.action === "Отменил заказ" && i.reason === "Тест отмены"), "отмена заказа в журнале с причиной");

const req2 = await create("profile_change_requests", { company: shop.company.id, requested_by: shop.user.id, changes: { phone: { old: "", new: "+996700000000" } } }, shopToken2);
const rej2 = await update("profile_change_requests", req2.data.id, { status: "rejected", reject_reason: "Номер не отвечает" }, admin);
ok(rej2.status === 200 && rej2.data.reject_reason === "Номер не отвечает", "отказ по запросу на изменение с причиной", rej2.data);

const selfOff = await update("admins", adminRec.id, { active: false }, admin);
ok(selfOff.status >= 400, "админ не может отключить доступ сам себе");

const phoneR = await api("POST", `/api/zakup/users/${sup.user.id}/phone`, null, admin);
ok(phoneR.status === 200 && phoneR.data.phone === sup.phone, "админ видит полный телефон (с записью в журнал)");
const phoneU = await api("POST", `/api/zakup/users/${sup.user.id}/phone`, null, shopToken2);
ok(phoneU.status >= 400, "пользователь не может смотреть чужие телефоны");
const supOld = await login("users", sup.phone, "pass12345");
const logout = await api("POST", `/api/zakup/users/${sup.user.id}/logout`, null, admin);
ok(logout.status === 200, "админ завершил сеансы пользователя");
const refresh = await api("POST", "/api/collections/users/auth-refresh", null, supOld);
ok(refresh.status === 401, "после завершения сеансов старый вход не работает");
const log5 = await list("audit_log", admin);
ok(log5.data.items.some((i) => i.action === "Завершил сеансы") && log5.data.items.some((i) => i.action === "Открыл полный телефон"), "сеансы и просмотр телефона в журнале");

console.log("Исправления после аудита");
{
  const S = await register("supplier", "51", "Поставщик Аудит"), A = await register("shop", "52", "Магазин Аудит"), B = await register("shop", "53", "Магазин Сосед");
  for (const x of [S, A, B]) await update("companies", x.company.id, { status: "active" }, admin);
  const cat = (await list("categories", su)).data.items[0].id;
  const goods = [];
  for (let i = 0; i < 150; i++) goods.push((await create("products", { supplier: S.company.id, category: cat, name: "Позиция " + i, pack_type: "piece", price: 10, in_stock: true }, su)).data.id);
  const newId = () => ("a" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
  const send = async (who, items, id = newId()) => ({ id, r: await api("POST", "/api/batch", { requests: [
    { method: "POST", url: "/api/collections/orders/records", body: { id, shop: who.company.id, supplier: S.company.id, payment: "now" } },
    ...items.map((product) => ({ method: "POST", url: "/api/collections/order_items/records", body: { order: id, product, qty: 2 } })),
  ] }, who.token) });

  // Запросы к базе: HEAD — по тем же правилам, что и GET
  const heavy = "/api/collections/products/records?filter=" + encodeURIComponent("supplier.orders_via_supplier.total > 1");
  for (const [who, token] of [["магазин", A.token], ["без входа", ""]]) {
    const st = [];
    for (const method of ["GET", "HEAD"]) st.push((await fetch(URL_ + heavy, { method, headers: token ? { Authorization: token } : {} })).status);
    ok(st.every((x) => x === 400), "фильтр через связь закрыт для GET и HEAD: " + who, st);
  }
  const ex = (col, q, token) => api("GET", `/api/collections/${col}/records${q}`, null, token);
  ok((await ex("companies", "?expand=products_via_supplier", A.token)).status === 400 && (await ex("orders", "?expand=order_items_via_order.order.order_items_via_order", A.token)).status === 400
    && (await ex("companies", "/" + A.company.id + "?expand=users_via_company", A.token)).status === 400, "все товары поставщика и вложенность по кругу одним запросом не получить");
  const exBatch = await api("POST", "/api/batch", { requests: [{ method: "PATCH", url: `/api/collections/companies/records/${A.company.id}?expand=products_via_supplier`, body: {} }] }, A.token);
  ok(exBatch.status === 400, "вложенные данные в пакете — по тем же правилам", exBatch.status);

  // Заказ на 150 позиций: сумма верная, при повторной отправке с тем же номером записи второго заказа нет
  const big = await send(A, goods);
  const bigOrder = (await view("orders", big.id, A.token)).data;
  ok(big.r.status === 200 && bigOrder.total === 3000, "заказ на 150 товаров уходит, сумма верная", [big.r.status, bigOrder.total]);
  const again = await send(A, goods, big.id);
  ok(again.r.status === 400 && (await list("orders", A.token)).data.totalItems === 1, "повторная отправка того же заказа не создаёт второй", again.r.status);

  // Доставщик: магазин видит его и тогда, когда заказов несколько
  const cp = phone("54");
  const cour = (await create("users", { phone: cp, name: "Курьер Аудит", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, S.token)).data;
  const near = await send(B, goods.slice(0, 1)), next = await send(A, goods.slice(0, 1));
  await update("orders", big.id, { status: "in_work", courier: cour.id }, S.token);
  const seen = (await api("GET", `/api/collections/orders/records/${big.id}?expand=courier,order_items_via_order.product`, null, A.token)).data;
  ok(seen.expand?.courier?.phone === cp && seen.expand?.order_items_via_order?.length === 150, "магазин видит телефон доставщика, когда заказов несколько", seen.expand?.courier);
  ok(!(await list("users", B.token)).data.items.some((u) => u.id === cour.id), "чужой магазин этого доставщика не видит");
  const mine = (await list("orders", A.token, "&filter=" + encodeURIComponent("status = 'new' || status = 'in_work'"))).data;
  ok(mine.totalItems === 2 && mine.items.every((o) => o.shop === A.company.id), "список заказов с условием «или» — только свои", mine.totalItems);

  // Заблокированные доставщик и магазин
  await update("users", cour.id, { blocked: true, block_reason: "тест" }, admin);
  ok((await update("orders", next.id, { status: "in_work", courier: cour.id }, S.token)).status === 400, "заблокированному доставщику заказ не назначить");
  await update("companies", B.company.id, { status: "blocked", block_reason: "тест" }, admin);
  ok((await update("orders", near.id, { status: "in_work" }, S.token)).status === 400, "заказ заблокированного магазина не принять");
  await update("companies", B.company.id, { status: "active", block_reason: "" }, admin);

  // Длинная причина отмены: уведомления доходят всем троим
  const before = (await list("notifications", su, "&filter=" + encodeURIComponent(`order = '${big.id}'`))).data.totalItems;
  await update("orders", big.id, { status: "rejected", reject_comment: "П".repeat(500) }, admin);
  const after = (await list("notifications", su, "&filter=" + encodeURIComponent(`order = '${big.id}'`))).data.totalItems;
  ok(after - before === 3, "отмена с длинной причиной: уведомления получили магазин, поставщик и доставщик", after - before);

  // Номер телефона в другой записи — тот же аккаунт
  const d9 = A.phone.slice(-9), same = "+996" + d9;
  await create("users", { phone: same, name: "Первый", role: "shop", password: "pass12345", passwordConfirm: "pass12345" });
  const twins = [];
  for (const p of ["996" + d9, "0" + d9, "+0" + d9, "00996" + d9, d9]) twins.push((await create("users", { phone: p, name: "Двойник", role: "shop", password: "pass12345", passwordConfirm: "pass12345" })).status);
  ok(twins.every((x) => x === 400), "второй аккаунт на тот же номер в другой записи не создать", twins);
  const lone = await login("users", same, "pass12345");
  const race = await Promise.all([1, 2, 3, 4].map((i) => create("companies", { name: "Гонка", inn: ("8" + run + i).padEnd(14, "0"), address: "Бишкек" }, lone)));
  ok(race.filter((x) => x.status === 200).length === 1, "из нескольких запросов сразу создаётся одна компания", race.map((x) => x.status));

  // Запрос на изменение данных: занятый ИНН не проходит, компания и заявка не расходятся
  const ask = (changes) => create("profile_change_requests", { company: A.company.id, requested_by: A.user.id, changes }, A.token);
  ok((await ask({ inn: { new: B.company.inn } })).status === 400 && (await ask({ inn: { new: "123" } })).status === 400 && (await ask({ city: { new: "Б".repeat(101) } })).status === 400,
    "заявку с чужим или неверным ИНН и слишком длинным городом сервер не принимает");
  const freeInn = ("7" + run + "9").padEnd(14, "0");
  const wish = await ask({ inn: { new: freeInn }, city: { new: "Ош" } });
  ok(wish.status === 200 && (await ask({ city: { new: "Ош" } })).status === 400, "вторая заявка, пока первая на проверке, не принимается", wish.data);
  const late = phone("55");
  await create("users", { phone: late, name: "Успел раньше", role: "shop", password: "pass12345", passwordConfirm: "pass12345" });
  await create("companies", { name: "Успел раньше", inn: freeInn, address: "Бишкек" }, await login("users", late, "pass12345"));
  const no = await update("profile_change_requests", wish.data.id, { status: "approved" }, admin);
  const co = (await view("companies", A.company.id, su)).data;
  ok(no.status === 400 && /ИНН/.test(no.data.message) && (await view("profile_change_requests", wish.data.id, su)).data.status === "new" && co.city !== "Ош",
    "ИНН успели занять: одобрение отклонено с объяснением, заявка и компания не изменились", [no.data, co.city]);

  const claims = JSON.parse(Buffer.from(A.token.split(".")[1], "base64url"));
  ok(Math.abs(claims.exp - Date.now() / 1000 - 30 * 86400) < 600, "вход магазина действует 30 дней", claims.exp);

  // Живые обновления: подписка с условием или вложенными данными не принимается, обычная работает
  const live = new AbortController();
  const reader = (await fetch(URL_ + "/api/realtime", { signal: live.signal })).body.getReader();
  const clientId = JSON.parse(new TextDecoder().decode((await reader.read()).value).match(/data:(.*)/)[1]).clientId;
  const topic = (q) => "companies/*?options=" + encodeURIComponent(JSON.stringify({ query: q }));
  const sub = async (subscriptions) => (await api("POST", "/api/realtime", { clientId, subscriptions }, A.token)).status;
  ok(await sub([topic({ filter: "inn ~ '1%'" })]) === 400 && await sub([topic({ expand: "products_via_supplier" })]) === 400 && await sub(["orders/*", "companies/*"]) === 204,
    "подписка с условием не принимается, обычная работает");
  live.abort();

  // Дальше рассылки: эти компании в них не участвуют, получатели — те же, что раньше
  for (const x of [S, A, B]) await update("companies", x.company.id, { status: "blocked", block_reason: "конец проверки" }, su);
}

console.log("Исправления после второго аудита");
{
  // Запрос как из интернета: адрес клиента передаёт прокси, и действуют ограничения частоты
  const web = async (method, path, body, token, ip) => {
    const r = await fetch(URL_ + path, { method, headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...(token ? { Authorization: token } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => null) };
  };
  const S = await register("supplier", "61", "Поставщик Сеть"), A = await register("shop", "62", "ОсОО «Ак-Сүт» Ёлка");
  for (const x of [S, A]) await update("companies", x.company.id, { status: "active" }, admin);
  const cat = (await list("categories", su)).data.items[0].id;
  const add = (name) => ({ method: "POST", url: "/api/collections/products/records", body: { supplier: S.company.id, category: cat, name, pack_type: "piece", price: 10, in_stock: true } });

  const imports = [];
  for (let k = 0; k < 3; k++) imports.push(await web("POST", "/api/batch", { requests: Array.from({ length: 50 }, (_, i) => add(`Прайс ${k}-${i}`)) }, S.token, "85.26.1.1"));
  ok(imports.every((r) => r.status === 200), "прайс на 150 новых товаров загружается из интернета", imports.map((r) => r.status));
  const goods = imports.flatMap((r) => r.data.map((x) => x.body.id));
  const send = (items) => {
    const id = ("w" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
    return web("POST", "/api/batch", { requests: [
      { method: "POST", url: "/api/collections/orders/records", body: { id, shop: A.company.id, supplier: S.company.id, payment: "now" } },
      ...items.map((product) => ({ method: "POST", url: "/api/collections/order_items/records", body: { order: id, product, qty: 1 } })),
    ] }, A.token, "85.26.1.2");
  };
  const sent = [await send(goods), await send(goods.slice(0, 40))];
  ok(sent.every((r) => r.status === 200), "заказы на 150 и 40 товаров подряд уходят из интернета", sent.map((r) => [r.status, r.data?.data]));

  // Пакет: только после входа и без своих заголовков у запросов внутри
  const ticket = (headers) => ({ method: "POST", url: "/api/collections/support_tickets/records", body: { kind: "password_reset", phone: phone("63"), subject: "Сброс" }, ...(headers ? { headers } : {}) });
  const n = async () => (await list("support_tickets", su)).data.totalItems, was = await n();
  const shut = [await web("POST", "/api/batch", { requests: [ticket()] }, "", "85.26.1.3"), await web("POST", "/api/batch", { requests: [ticket({ "X-Forwarded-For": "9.9.9.9" })] }, A.token, "85.26.1.3"), await web("POST", "/api/batch", { requests: [ticket({ Authorization: S.token })] }, A.token, "85.26.1.3")];
  ok(shut.map((r) => r.status).join() === "401,400,400" && (await n()) === was, "пакет без входа и пакет со своими заголовками не принимаются", shut.map((r) => r.status));

  // Поиск: большие и маленькие буквы, кавычки, ё и кыргызские буквы не мешают
  const milk = (await create("products", { ...add("Молоко «Көк-Сүт» Ёлочка").body, barcode: "46001234", search: "обман" }, S.token)).data;
  const found = async (col, q, token) => (await list(col, token, "&filter=" + encodeURIComponent(`search ~ '${q}'`))).data.items || [];
  const hits = [];
  for (const q of ["молоко", "кок-сут елочка", "46001234"]) hits.push((await found("products", q, A.token)).some((p) => p.id === milk.id));
  ok(hits.every(Boolean) && !(await found("products", "обман", A.token)).length, "поиск товара маленькими буквами; своё значение search клиент не поставит", hits);
  await update("products", milk.id, { name: "Айран" }, S.token);
  ok((await found("products", "айран", A.token)).some((p) => p.id === milk.id) && (await found("companies", "осоо ак-сут елка", admin)).some((c) => c.id === A.company.id), "поиск обновляется с названием, компании ищутся так же");

  // Магазин отменяет заказ, пока поставщик его не принял
  const cancel = (id, token) => api("POST", `/api/zakup/orders/${id}/cancel`, {}, token);
  const one = async () => { // без адреса клиента: заказов подряд больше, чем разрешено из интернета
    const id = ("c" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
    await api("POST", "/api/batch", { requests: [
      { method: "POST", url: "/api/collections/orders/records", body: { id, shop: A.company.id, supplier: S.company.id, payment: "now" } },
      { method: "POST", url: "/api/collections/order_items/records", body: { order: id, product: goods[0], qty: 1 } },
    ] }, A.token);
    return id;
  };
  const first = await one();
  const C = await register("shop", "64", "Магазин Чужой");
  await update("companies", C.company.id, { status: "active" }, admin);
  const foreign = [await cancel(first, C.token), await cancel(first, S.token), await cancel(first, "")].map((r) => r.status);
  const own = await cancel(first, A.token), done = (await view("orders", first, A.token)).data, twice = await cancel(first, A.token);
  ok(foreign.join() === "404,403,401" && own.status === 200 && done.status === "rejected" && done.shop_cancelled === true && twice.status === 400, "магазин отменяет свой новый заказ, чужие — нет", [foreign, own, done.status, twice.status]);
  const told = (await list("notifications", S.token, "&filter=" + encodeURIComponent(`order = '${first}' && kind = 'rejected'`))).data.items;
  ok(told.length === 1 && /^Магазин отменил заказ № \d+: ОсОО/.test(told[0].text), "поставщик получил уведомление об отмене", told.map((x) => x.text));
  const taken = await one();
  await update("orders", taken, { status: "in_work", shop_cancelled: true }, S.token);
  const lateNo = await cancel(taken, A.token), kept = (await view("orders", taken, S.token)).data;
  ok(lateNo.status === 400 && /уже принял/.test(lateNo.data.message) && kept.status === "in_work" && kept.shop_cancelled === false, "принятый заказ магазин не отменит; отметку об отмене поставщик не поставит", [lateNo.data, kept.status, kept.shop_cancelled]);
  const race = [];
  for (let i = 0; i < 8; i++) {
    const id = await one(), [no, yes] = await Promise.all([cancel(id, A.token), update("orders", id, { status: "in_work" }, S.token)]), end = (await view("orders", id, A.token)).data.status;
    race.push((no.status === 200) !== (yes.status === 200) && end === (no.status === 200 ? "rejected" : "in_work"));
  }
  ok(race.every(Boolean), "отмена и принятие одновременно: проходит только одно", race);
  await update("companies", C.company.id, { status: "blocked", block_reason: "конец проверки" }, su);

  // Вход закрыт: причину видит только тот, кто знает пароль
  await update("companies", A.company.id, { status: "blocked", block_reason: "ИНН не совпадает" }, admin);
  const enter = (password) => api("POST", "/api/collections/users/auth-with-password", { identity: A.phone, password });
  const right = await enter("pass12345"), wrong = await enter("pass54321");
  ok(right.status === 403 && /Причина: ИНН не совпадает/.test(right.data.message) && wrong.status === 400 && !/ИНН/.test(JSON.stringify(wrong.data)), "вход в заблокированную компанию: причина только при верном пароле", [right, wrong]);
  await update("companies", S.company.id, { status: "blocked", block_reason: "конец проверки" }, su);

  const comment = await api("GET", "/api/collections/products/records?filter=" + encodeURIComponent("//'\nsupplier.name='x'//'"), null, S.token);
  ok(comment.status === 400, "условие через связь не спрятать в комментарий", comment.status);
  const js = await fetch(URL_ + "/app/js/core.js"), again = await fetch(URL_ + "/app/js/core.js", { headers: { "If-Modified-Since": js.headers.get("last-modified") || "" } });
  ok(js.headers.get("cache-control") === "no-cache" && again.status === 304, "страницы сайта браузер сверяет с сервером, повторно не скачивает", [js.headers.get("cache-control"), again.status]);
}

console.log("Повторная заявка компании");
{
  const N = await register("supplier", "71", "Поставщик Новый"), M = await register("shop", "72", "Магазин Готовый");
  const again = (body, token) => api("POST", "/api/zakup/company/reapply", body, token);
  const good = { name: "ОсОО «Исправленный»", inn: inn("73"), address: "Бишкек, Чуй 10", phone: "0700 12-34-56" };
  const co = async () => (await view("companies", N.company.id, su)).data;
  const news = async (x) => (await list("notifications", x.token, "&sort=-created")).data.items.map((n) => n.text);
  await update("companies", M.company.id, { status: "active" }, admin);
  ok((await news(M))[0] === "Компания проверена, можно работать", "одобренная компания получает уведомление", await news(M));

  const early = await again(good, N.token), active = await again(good, M.token), anon = await again(good);
  ok(early.status === 400 && /Дождитесь ответа/.test(early.data.message) && active.status === 400 && anon.status === 401, "снова отправить можно только отклонённую заявку", [early, active, anon.status]);

  await create("profile_change_requests", { company: N.company.id, requested_by: N.user.id, changes: { name: "Старый запрос" } }, N.token);
  await update("companies", N.company.id, { status: "rejected", block_reason: "ИНН не найден в базе." }, admin);
  const t = await login("users", N.phone, "pass12345"), mine = (await view("companies", N.company.id, t)).data;
  ok(!!t && mine.status === "rejected" && mine.block_reason === "ИНН не найден в базе.", "отклонённая компания входит и видит причину", mine);
  ok((await news(N))[0] === "Заявка отклонена: ИНН не найден в базе. Исправьте данные в профиле и отправьте снова.", "и получает уведомление с причиной", await news(N));
  const log = (await list("audit_log", admin, "&sort=-created")).data.items.find((x) => x.target === "Поставщик Новый");
  ok(log?.action === "Отклонил заявку компании" && log.reason === "ИНН не найден в базе.", "отказ записан в журнал", log);

  // Права — как у компании на проверке: ни товаров, ни доставщиков, ни смены статуса в обход Zakup.KG
  const closed = [
    await create("products", { supplier: N.company.id, category: (await list("categories", t)).data.items[0].id, name: "x", pack_type: "piece", price: 1 }, t),
    await create("users", { phone: phone("74"), name: "Доставщик", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, t),
    await update("companies", N.company.id, { status: "active" }, t),
    await update("companies", N.company.id, { name: "Другое" }, t),
  ].map((r) => r.status);
  ok(closed.every((s) => s >= 400) && !(await list("products", t)).data.items.length, "до одобрения товары, доставщики и статус закрыты", closed);

  const bad = [{ ...good, inn: "123" }, { ...good, name: " " }, { ...good, address: "" }, { ...good, phone: "12" }, { ...good, name: ["x"] }, { ...good, name: "я".repeat(201) }, {}];
  const badRes = await Promise.all(bad.map((b) => again(b, t)));
  ok(badRes.every((r) => r.status === 400 && /[а-я]/i.test(r.data.message)) && (await co()).status === "rejected", "неверные данные не принимаются", badRes.map((r) => [r.status, r.data?.message]));
  const taken = await again({ ...good, inn: M.company.inn }, t);
  ok(taken.status === 400 && /^Такой ИНН уже зарегистрирован/.test(taken.data.message), "чужой ИНН не принимается", taken.data);

  const both = await Promise.all([again({ ...good, status: "active", type: "shop" }, t), again(good, t)]);
  const sent = await co();
  ok(both.map((r) => r.status).sort().join() === "200,400" && sent.status === "pending" && sent.type === "supplier", "заявка уходит на проверку один раз, статус и тип из запроса не берутся", [both, sent.status, sent.type]);
  ok(sent.name === good.name && sent.inn === good.inn && sent.address === good.address && sent.phone === "+996700123456" && sent.search.includes("исправленный"), "новые данные сохранены", sent);
  const kept = (await list("profile_change_requests", admin, `&filter=${encodeURIComponent(`company = '${N.company.id}'`)}`)).data.items;
  ok(sent.block_reason === "ИНН не найден в базе." && kept.length === 1 && kept[0].status === "approved" && kept[0].changes.inn.old === N.company.inn && kept[0].changes.inn.new === good.inn,
    "админ видит прошлую причину и что исправлено; старый запрос на изменение убран", kept);

  // Админ решает по данным, которые видел: пока карточка открыта, компания могла их изменить
  await update("companies", N.company.id, { status: "rejected", block_reason: "Телефон не отвечает" }, admin);
  const around = await create("profile_change_requests", { company: N.company.id, requested_by: N.user.id, changes: { name: "В обход" } }, t);
  ok(around.status === 400 && /отклонена/.test(around.data.message), "отклонённая компания меняет данные только повторной заявкой", around);
  const seenOf = (c) => Object.fromEntries(["name", "inn", "city", "address", "phone"].map((k) => [k, c[k]])), old = await co();
  await again({ ...good, name: "Другая фирма", inn: inn("75") }, t);
  const blind = [await update("companies", N.company.id, { status: "active", seen: seenOf(old) }, admin), await update("companies", N.company.id, { status: "rejected", block_reason: "x", seen: seenOf(old) }, admin)];
  ok(blind.every((r) => r.status === 400 && /Проверьте данные ещё раз/.test(r.data.message)) && (await co()).status === "pending", "данные, которых админ не видел, не одобрить и не отклонить", blind);
  let ghost = 0;
  for (let i = 0; i < 6; i++) {
    await update("companies", N.company.id, { status: "rejected", block_reason: "ещё раз" }, su);
    const was = await co(), next = { ...good, name: "Фирма " + i };
    const [a, b] = await Promise.all([again(next, t), update("companies", N.company.id, { status: "active", seen: seenOf(was) }, admin)]);
    const c = await co();
    if ([a, b].filter((r) => r.status === 200).length !== 1 || (a.status === 200) !== (c.name === next.name) || (b.status === 200) !== (c.status === "active")) ghost++;
  }
  ok(ghost === 0, "заявка и решение в одну секунду: проходит только первое", ghost);
  await update("companies", N.company.id, { status: "rejected", block_reason: "Телефон не отвечает" }, su);
  await again(good, t);
  await update("companies", N.company.id, { status: "active", seen: seenOf(await co()) }, admin);
  const done = await co(), why = (await list("audit_log", admin, "&sort=-created")).data.items.find((x) => x.action === "Одобрил компанию" && x.target === good.name);
  ok(/^Название: Фирма|^Название: Другая фирма/.test(why?.reason || "") && why.reason.endsWith("→ " + good.name), "в журнале — что компания исправила", why);
  ok(done.status === "active" && done.block_reason === "" && (await news(N))[0] === "Компания проверена, можно работать", "после одобрения компания работает, причина стёрта", [done.status, done.block_reason]);

  const cour = await create("users", { phone: phone("74"), name: "Доставщик", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, t);
  await update("companies", N.company.id, { status: "rejected", block_reason: "x" }, su);
  ok((await again(good, await login("users", phone("74"), "pass12345"))).status === 403 && cour.status === 200, "доставщик заявку не отправляет");
  await update("companies", N.company.id, { status: "blocked", block_reason: "Мошенничество" }, admin);
  ok((await again(good, t)).status >= 400 && (await co()).status === "blocked" && !(await login("users", N.phone, "pass12345")), "заблокированная компания не входит и заявку не отправит");
  await update("companies", M.company.id, { status: "blocked", block_reason: "конец проверки" }, su);
}

console.log("Одновременные изменения одной записи");
{
  const S = await register("supplier", "76", "Поставщик Параллельный"), B = await register("shop", "77", "Магазин Большой"), V = await register("shop", "78", "Магазин Нарушитель");
  for (const x of [S, B, V]) await update("companies", x.company.id, { status: "active" }, su);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), uid = () => ("r" + Math.random().toString(36).slice(2) + "0".repeat(15)).slice(0, 15);
  const cat = (await list("categories", S.token)).data.items[0].id, ids = Array.from({ length: 400 }, uid);
  const batch = (requests, token) => api("POST", "/api/batch", { requests }, token);
  const made = await batch(ids.map((id, i) => ({ method: "POST", url: "/api/collections/products/records", body: { id, supplier: S.company.id, category: cat, name: "Товар " + i, pack_type: "piece", price: 100, in_stock: true } })), S.token);
  ok(made.status === 200, "400 товаров одним запросом", made.data);

  // Пока база занята большим чужим заказом, админ блокирует аккаунт, а приложение этого аккаунта обновляет вход
  let open = 0;
  for (let i = 0; i < 3; i++) {
    await update("users", V.user.id, { blocked: false }, admin);
    const t = await login("users", V.phone, "pass12345"), order = uid();
    const busy = batch([{ method: "POST", url: "/api/collections/orders/records", body: { id: order, shop: B.company.id, supplier: S.company.id, payment: "now" } },
      ...ids.map((product) => ({ method: "POST", url: "/api/collections/order_items/records", body: { order, product, qty: 1 } }))], B.token);
    await wait(120);
    const block = update("users", V.user.id, { blocked: true, block_reason: "Нарушение" }, admin);
    await wait(30);
    const [, b] = await Promise.all([busy, block, api("POST", "/api/collections/users/auth-refresh", null, t)]);
    const u = (await view("users", V.user.id, su)).data, still = await api("POST", "/api/collections/users/auth-refresh", null, t);
    if (b.status !== 200 || !u.blocked || still.status === 200 || (await login("users", V.phone, "pass12345"))) open++;
  }
  ok(open === 0, "блокировка аккаунта не теряется", open);
  const wrong = await api("POST", "/api/collections/users/auth-with-password", { identity: V.phone, password: "неверный пароль" });
  const wrongB = await api("POST", "/api/collections/users/auth-with-password", { identity: B.phone, password: "неверный пароль" });
  ok(wrong.status === 400 && JSON.stringify(wrong.data) === JSON.stringify(wrongB.data), "неверный пароль: ответ не выдаёт, что аккаунт закрыт", [wrong, wrongB]);

  let lost = 0;
  for (let i = 0; i < 3; i++) {
    const part = ids.slice(i * 50, i * 50 + 50), price = 200 + i;
    const prices = batch(part.map((id) => ({ method: "PATCH", url: "/api/collections/products/records/" + id, body: { price } })), S.token);
    await wait(10);
    const [a, b] = await Promise.all([prices, update("products", part[45], { hidden: true, hidden_reason: "Проверка" }, admin)]);
    const p = (await view("products", part[45], su)).data;
    if (a.status !== 200 || b.status !== 200 || p.price !== price || !p.hidden) lost++;
  }
  ok(lost === 0, "цена из прайса и «скрыт» у одного товара сохраняются обе", lost);
  let stale = 0;
  for (let i = 0; i < 6; i++) {
    const id = ids[200 + i], name = "Сметана " + i, barcode = String(47000000 + i);
    await Promise.all([update("products", id, { name }, S.token), update("products", id, { barcode }, S.token)]);
    const p = (await view("products", id, su)).data;
    if (p.name !== name || p.barcode !== barcode || p.search !== "сметана " + i + " " + barcode) stale++;
  }
  ok(stale === 0, "название и штрихкод в одну секунду: товар находится по обоим", stale);

  // Доставщик отмечает доставку, а поставщик передаёт заказ другому: проходит только одно
  const c1 = await create("users", { phone: phone("79"), name: "Первый", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, S.token);
  const c2 = await create("users", { phone: phone("80"), name: "Второй", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, S.token);
  const ct = await login("users", phone("79"), "pass12345"), day = new Date(Date.now() + 864e5).toISOString().slice(0, 10) + " 00:00:00.000Z";
  const qr = (await list("settings", admin)).data.items.find((x) => x.key === "qr_delivery");
  await update("settings", qr.id, { enabled: false }, admin);
  let mixed = 0; const seenRes = [];
  for (let i = 0; i < 8; i++) {
    const id = uid();
    await batch([{ method: "POST", url: "/api/collections/orders/records", body: { id, shop: B.company.id, supplier: S.company.id, payment: "now" } }, { method: "POST", url: "/api/collections/order_items/records", body: { order: id, product: ids[399], qty: 1 } }], B.token);
    await update("orders", id, { status: "in_work", courier: c1.data.id, delivery_date: day }, S.token);
    const [a, b] = await Promise.all([update("orders", id, { status: "delivered", paid: true }, ct), update("orders", id, { courier: c2.data.id }, S.token)]);
    const o = (await view("orders", id, su)).data, first = a.status === 200;
    seenRes.push([a.status, b.status, o.status]);
    if (first === (b.status === 200) || o.status !== (first ? "delivered" : "in_work") || o.courier_name !== (first ? "Первый" : "Второй") || o.courier !== (first ? c1 : c2).data.id) mixed++;
  }
  await update("settings", qr.id, { enabled: qr.enabled }, admin);
  ok(mixed === 0, "доставка и смена доставщика в одну секунду: проходит только первое", seenRes);

  // Условие через связь не пройдёт, как ни расставляй кавычки
  const ask = async (filter) => (await list("products", B.token, "&filter=" + encodeURIComponent(filter))).status;
  const tricks = ["id != 'a\\\n' && supplier.search ~ 'п' && id != ''", "id != 'a\\\\' || id != ' && supplier.search ~ \"п\" && id != 'x'", "id != \"a\\\\\" || id != \" && supplier.search ~ 'п' && id != \"x\"",
    "id != 'a\\\\' && supplier.search ~ 'п' && id != 'b'", "id != \"a\\\\\" && supplier.search ~ \"п\" && id != \"b\"", "id != 'a\\\\\\\\' && supplier.search ~ 'п' && id != 'b'"];
  const res = await Promise.all(tricks.map(ask)), fine = await Promise.all(["name ~ 'О\\'Кей a.b // c'", "search ~ 'товар' && search ~ '1'"].map(ask));
  ok(res.every((s) => s === 400) && fine.every((s) => s === 200), "условия через связь не принимаются, обычный текст в поиске — да", [res, fine]);
}

console.log("Сжатие ответов: страницы читаются");
// fetch распаковывает gzip один раз: если ответ сжат дважды, вместо HTML/JSON придут двоичные байты
const page = async (path) => { const r = await fetch(URL_ + path, { headers: { "Accept-Encoding": "gzip" } }); return { status: r.status, text: await r.text(), enc: r.headers.get("content-encoding") }; };
const dash = await page("/_/");
ok(dash.status === 200 && /<html/i.test(dash.text), "панель PocketBase /_/ открывается (не сжата дважды)", dash.text.slice(0, 80));
const site = await page("/app/");
ok(site.status === 200 && /<html/i.test(site.text) && site.enc === "gzip", "сайт /app/ сжат и читается", site.enc);
const apiPage = await page("/api/health");
ok(apiPage.status === 200 && JSON.parse(apiPage.text).code === 200, "ответ API сжат и читается");

// Push: вместо Google — свой маленький сервер, который проверяет подпись и запоминает сообщения.
// Нужны переменные у сервера и у теста: ZAKUP_FIREBASE_KEY (путь к файлу, тест создаст его сам) и у сервера
// ZAKUP_FCM_URL=http://127.0.0.1:8099. Без них раздел пропускается.
if (process.env.ZAKUP_FIREBASE_KEY) {
  console.log("Push-уведомления");
  const { createServer } = await import("node:http");
  const { generateKeyPairSync, createVerify } = await import("node:crypto");
  const { writeFileSync, rmSync } = await import("node:fs");
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const got = [];
  let tokens = 0, signed = false, answer = () => [200, { name: "ok" }];
  const google = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let out = [404, {}];
      if (req.url === "/token") {
        tokens++;
        const jwt = new URLSearchParams(raw).get("assertion").split(".");
        const claims = JSON.parse(Buffer.from(jwt[1], "base64url"));
        signed = createVerify("RSA-SHA256").update(jwt[0] + "." + jwt[1]).verify(publicKey, jwt[2], "base64url") &&
          claims.iss === "push@test" && claims.scope.endsWith("/firebase.messaging");
        out = [200, { access_token: "t-" + tokens, expires_in: 3600 }];
      } else if (req.url === "/v1/projects/zakup-test/messages:send" && /^Bearer t-\d+$/.test(req.headers.authorization)) {
        const m = JSON.parse(raw).message;
        out = answer(m);
        if (out[0] === 200) got.push(m);
      }
      setTimeout(() => { res.writeHead(out[0], { "Content-Type": "application/json" }); res.end(JSON.stringify(out[1])); }, 300);
    });
  });
  await new Promise((r) => google.listen(8099, "127.0.0.1", r));
  const until = async (f, ms = 5000) => { for (let t = 0; t < ms; t += 50) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const reg = (fid, token) => api("POST", "/api/zakup/push/register", { fid, platform: "android" }, token);
  const supT = await login("users", sup.phone, "pass12345");
  const shopT = shopToken2;

  const off = await reg("fid-supplier-0001", supT);
  ok(off.status === 200 && off.data.enabled === false, "без ключа Firebase сервер отвечает: push выключены", off);
  writeFileSync(process.env.ZAKUP_FIREBASE_KEY, JSON.stringify({ project_id: "zakup-test", client_email: "push@test", private_key: privateKey, token_uri: "http://127.0.0.1:8099/token" }));
  const on = await reg("fid-supplier-0001", supT);
  ok(on.status === 200 && on.data.enabled === true, "с ключом push включены", on);
  ok((await reg("fid-supplier-0002")).status === 401, "без входа телефон не зарегистрировать");
  ok((await reg("плохой", supT)).status === 400, "неверный номер установки отклонён");
  await reg("fid-shop-000001", shopT);
  ok((await list("push_devices", supT)).status === 403, "список телефонов пользователям закрыт");
  ok((await api("POST", "/api/zakup/push/flush", {})).status === 404, "отправку снаружи не запустить");

  const cast = (text) => create("broadcasts", { audience: "all", text, sent_by: adminRec.id }, admin);
  const t0 = Date.now();
  ok((await cast("Проверка push 1")).status === 200, "рассылка отправлена");
  const took = Date.now() - t0;
  const forText = (t) => got.filter((m) => m.notification.body === t).map((m) => m.fid).sort();
  await until(() => forText("Проверка push 1").length === 2);
  ok(forText("Проверка push 1").join() === "fid-shop-000001,fid-supplier-0001", "push пришёл поставщику и магазину, по одному", got);
  ok(took < 300, "запрос не ждёт ответа Google", took);
  // Два пропуска — если в эту секунду очередь разбирал и cron
  ok(signed && tokens <= 2, "пропуск Google подписан верно и берётся один раз", tokens);
  ok(got[0]?.android.priority === "HIGH" && got[0]?.android.notification.channel_id === "zakup_main", "push срочный, канал приложения");

  const tk = await create("support_tickets", { kind: "question", user: shop.user.id, subject: "Вопрос про push" }, shopT);
  await create("ticket_messages", { ticket: tk.data.id, admin: adminRec.id, text: "Ответ push" }, admin);
  await until(() => forText("Новый ответ поддержки: Ответ push").length > 0);
  ok(forText("Новый ответ поддержки: Ответ push").join() === "fid-shop-000001", "ответ поддержки приходит только автору");

  await reg("fid-shop-000001", supT);
  await cast("Проверка push 2");
  await until(() => forText("Проверка push 2").length === 2);
  const devs = await list("push_devices", su);
  ok(devs.data.items.length === 2 && devs.data.items.every((d) => d.user === sup.user.id), "телефон после смены аккаунта привязан к новому", devs.data);

  answer = (m) => (m.fid === "fid-shop-000001" ? [404, { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }] : [200, {}]);
  await cast("Проверка push 3");
  ok(await until(async () => (await list("push_devices", su)).data.items.length === 1), "телефон без приложения убран из списка");
  answer = () => [503, {}];
  await cast("Проверка push 4");
  ok(await until(async () => (await list("push_queue", su)).data.items.some((q) => q.text === "Проверка push 4" && q.attempts === 1 && q.device)), "при сбое Google push остаётся в очереди на повтор");
  answer = () => [200, {}];
  await cast("Проверка push 5");
  await until(() => forText("Проверка push 4").length === 1);
  ok(forText("Проверка push 4").length === 1 && tokens <= 2, "после сбоя push дошёл, пропуск прежний", tokens);

  await api("POST", "/api/zakup/push/unregister", { fid: "fid-supplier-0001" }, shopT);
  ok((await list("push_devices", su)).data.items.length === 1, "чужой телефон не отключить");
  await api("POST", "/api/zakup/push/unregister", { fid: "fid-supplier-0001" }, supT);
  ok((await list("push_devices", su)).data.items.length === 0, "после выхода телефон отключён");
  await reg("fid-supplier-0001", supT);
  await api("POST", `/api/zakup/users/${sup.user.id}/logout`, null, admin);
  ok((await list("push_devices", su)).data.items.length === 0, "после завершения сеансов телефон отключён");
  rmSync(process.env.ZAKUP_FIREBASE_KEY);
  google.close();
} else {
  console.log("Push-уведомления: пропущено (нет ZAKUP_FIREBASE_KEY)");
}

console.log(`\nИтого: ${passed} ok, ${failed} fail`);
process.exit(failed ? 1 : 0);
