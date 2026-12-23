// Проверка основных сценариев на живом PocketBase.
// Запуск: см. server/README.md (раздел «Проверка»).
//   PB_URL=http://127.0.0.1:8090 PB_SU_EMAIL=... PB_SU_PASSWORD=... node tests/smoke.mjs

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
const milk = await create("products", { supplier: sup.company.id, category: cats.data.items[0].id, name: "Молоко 3,2%", volume: 1, volume_unit: "l", pack_type: "box", pack_qty: 12, price: 960, old_price: 1500, in_stock: true }, sup.token);
const kefir = await create("products", { supplier: sup.company.id, category: cats.data.items[0].id, name: "Кефир", pack_type: "piece", price: 85, in_stock: true }, sup.token);
ok(milk.data.old_price === 0, "у нового товара старой цены нет, даже если её прислали", milk.data);
const gone = await create("products", { supplier: sup.company.id, category: cats.data.items[0].id, name: "Сметана", pack_type: "piece", price: 120, in_stock: false }, sup.token);
ok(milk.status === 200 && kefir.status === 200, "поставщик добавил товары", milk.data);
const shopCatalog = await list("products", shop.token);
ok(shopCatalog.data.items.length === 2, "магазин не видит товар не в наличии", shopCatalog.data.items.map((i) => i.name));
const hideBySupplier = await update("products", milk.data.id, { hidden: true }, sup.token);
ok(hideBySupplier.status >= 400, "отметку «скрыт» ставит только админ");
const shopEdits = await update("products", milk.data.id, { price: 1 }, shop.token);
ok(shopEdits.status >= 400, "магазин не меняет чужой товар");
const cheaper = await update("products", gone.data.id, { price: 100 }, sup.token);
ok(cheaper.data.old_price === 120, "при смене цены старая цена ставится сама", cheaper.data);
const manualOld = await update("products", gone.data.id, { name: "Сметана 20%", old_price: 999 }, sup.token);
ok(manualOld.data.old_price === 120, "старую цену вручную не поменять", manualOld.data);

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
  ok((await hit("/api/collections/products/records", "GET", shop.token)) === 200, "обычные запросы из интернета работают");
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
    { method: "POST", url: "/api/collections/order_items/records", body: { order: orderId, product: milk.data.id, qty: 2, price: 960 } },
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
const newId = () => ("z" + run + Math.random().toString(36).slice(2) + "000000000000000").slice(0, 15);
const inDay = (n) => new Date(Date.now() + n * 864e5).toISOString();
// Заказ одним пакетом: строки — [товар, количество, цена, которую видел магазин]
const tryOrder = async (lines, token = shop.token, supplier = sup.company.id, id = newId(), shopId = shop.company.id) => ({ id, ...(await api("POST", "/api/batch", { requests: [
  { method: "POST", url: "/api/collections/orders/records", body: { id, shop: shopId, supplier } },
  ...lines.map(([product, qty, price]) => ({ method: "POST", url: "/api/collections/order_items/records", body: { order: id, product, qty, price } })),
] }, token)) });
const why = (r) => JSON.stringify(r.data);
ok((await tryOrder([[kefir.data.id, 100001]])).status === 400, "больше 100 000 единиц в строке не заказать");
ok(/нет в каталоге/.test(why(await tryOrder([[gone.data.id, 1]]))), "товар не в наличии заказать нельзя");
ok(/В заказе нет товаров/.test(why(await tryOrder([]))), "пустой заказ не отправить");
ok((await create("orders", { shop: shop.company.id, supplier: sup.company.id }, shop.token)).status === 400, "заказ без пакета с товарами не принимается");
ok((await create("order_items", { order: orderId, product: kefir.data.id, qty: 1 }, shop.token)).status === 400 &&
  (await api("POST", "/api/batch", { requests: [{ method: "POST", url: "/api/collections/order_items/records", body: { order: orderId, product: kefir.data.id, qty: 1 } }] }, shop.token)).status === 400,
  "в отправленный заказ товар не дописать");
const stale = await tryOrder([[kefir.data.id, 1, 80]]);
ok(stale.status === 400 && /изменилась: было 80 с, стало 85 с/.test(why(stale)), "цена изменилась — заказ не уходит молча по новой", stale.data);
ok((await list("orders", shop.token)).data.items.length === 1, "после отклонённых попыток заказов не прибавилось");

const badStatus = await update("orders", orderId, { status: "delivered" }, sup.token);
ok(badStatus.status >= 400, "нельзя перескочить из «новый» в «доставлен»");
const accept = await update("orders", orderId, { status: "in_work", courier: courier.data.id, delivery_date: inDay(1) }, sup.token);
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
ok(!("inn" in courierOrder.data.expand.shop) && !("inn" in (await view("companies", shop.company.id, courierToken)).data), "ИНН магазина доставщик не получает");
ok((await api("GET", "/api/collections/companies/records?filter=" + encodeURIComponent("inn ~ '1'"), null, courierToken)).status === 400, "подобрать ИНН фильтром доставщик не может");
ok((await view("companies", sup.company.id, courierToken)).data.inn === sup.company.inn && (await view("companies", shop.company.id, sup.token)).data.inn === shop.company.inn,
  "ИНН своей компании доставщик видит, поставщик видит ИНН магазина");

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
const acceptBy = (id, courierId) => update("orders", id, { status: "in_work", courier: courierId, delivery_date: inDay(1) }, sup.token);

const nowId = await placeOrder("now");
await acceptBy(nowId, courier.data.id);
const nowDone = await update("orders", nowId, { status: "delivered", delivery_code: await codeOf(nowId) }, courierToken);
ok(nowDone.status === 200 && nowDone.data.paid === true && !!nowDone.data.paid_at, "заказ «сразу» после доставки сам отмечен оплаченным", nowDone.data);
const lateDefer = await update("orders", nowId, { payment: "defer" }, courierToken);
ok(lateDefer.status >= 400, "отсрочку после доставки не поставить");
const lateDate = await update("orders", nowId, { delivery_date: inDay(5) }, sup.token);
ok(lateDate.status >= 400, "дату поставки у доставленного заказа не поменять");
const lateComment = await update("orders", nowId, { reject_comment: "задним числом" }, sup.token);
ok(lateComment.status >= 400, "причину отказа без отказа не написать");

console.log("Правила заказа");
const cut = await tryOrder([[milk.data.id, 2], [kefir.data.id, 4]]);
const cutLines = (await list("order_items", sup.token, `&filter=order='${cut.id}'`)).data.items;
const lineOf = (p) => cutLines.find((l) => l.product === p.data.id).id;
for (const [d, text] of [[inDay(-3), "прошедшую"], [inDay(45), "дальше 30 дней"]]) {
  ok((await update("orders", cut.id, { status: "in_work", courier: courier.data.id, delivery_date: d }, sup.token)).status === 400, "дату поставки " + text + " не указать");
}
const cutBatch = await api("POST", "/api/batch", { requests: [
  { method: "DELETE", url: "/api/collections/order_items/records/" + lineOf(kefir) },
  { method: "PATCH", url: "/api/collections/orders/records/" + cut.id, body: { status: "in_work", courier: courier.data.id, delivery_date: inDay(1), removed_items: "подделка" } },
] }, sup.token);
const cutOrder = (await view("orders", cut.id, shop.token)).data;
ok(cutBatch.status === 200 && cutBatch.data[1].body.total === 1920 && cutOrder.total === 1920 && cutOrder.removed_items === "Кефир — 4 шт", "поставщик убрал товар до принятия, в заказе видно какой", cutOrder);
ok((await list("notifications", shop.token)).data.items.some((n) => /принят\. Нет в наличии: Кефир — 4 шт\. Сумма: 1920 с/.test(n.text)), "магазин узнал, чего не будет, из уведомления", (await list("notifications", shop.token)).data.items.filter((n) => n.order === cut.id).map((n) => n.text));
ok((await api("DELETE", "/api/collections/order_items/records/" + lineOf(milk), null, sup.token)).status >= 400, "из принятого заказа товар не убрать");
ok((await api("DELETE", "/api/collections/order_items/records/" + lineOf(milk), null, admin)).status >= 400 && (await update("order_items", lineOf(milk), { price: 1 }, admin)).status >= 400,
  "сотрудник Zakup.KG строки заказа не меняет");
ok((await update("orders", cut.id, { delivery_date: inDay(400) }, sup.token)).status === 400 && (await update("orders", cut.id, { delivery_date: inDay(2) }, sup.token)).status === 200,
  "дату поставки принятого заказа можно перенести, но не дальше 30 дней");
const bare = await tryOrder([[kefir.data.id, 1]]);
const bareLine = (await list("order_items", sup.token, `&filter=order='${bare.id}'`)).data.items[0].id;
await api("DELETE", "/api/collections/order_items/records/" + bareLine, null, sup.token);
ok(/не осталось товаров/.test(why(await update("orders", bare.id, { status: "in_work", courier: courier.data.id, delivery_date: inDay(1) }, sup.token))), "заказ без товаров не принять");
const noDate = await tryOrder([[kefir.data.id, 1]]);
const noDateDone = await update("orders", noDate.id, { status: "in_work", courier: courier.data.id }, sup.token);
ok(noDateDone.status === 200 && Math.abs(new Date(noDateDone.data.delivery_date.replace(" ", "T")) - Date.now()) < 864e5, "принят без даты — поставка сегодня", noDateDone.data);
const noDateCode = await codeOf(noDate.id);
const taps = await Promise.all([1, 2, 3, 4].map(() => update("orders", noDate.id, { status: "delivered", delivery_code: noDateCode }, courierToken)));
const tapNotes = (await list("notifications", shop.token)).data.items.filter((n) => n.order === noDate.id && n.kind === "delivered").length;
ok(taps.filter((r) => r.status === 200).length === 1 && tapNotes === 1, "четыре нажатия «Доставлен» сразу — одна доставка и одно уведомление", [taps.map((r) => r.status), tapNotes]);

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
const closed = await tryOrder([[kefir.data.id, 1]], shopToken2);
ok(/Приём заказов сейчас выключен/.test(why(closed)), "при выключенном приёме заказов заказ не принимается");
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
// Изменённый документ — не раньше чем через месяц; разработчик может поставить любую дату
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString();
const early = await uploadDoc({ kind: "offer", version: "e" + run, published_at: inDays(27) }, pdf, admin);
ok(early.status === 400 && /за месяц/.test(early.data.message), "новая версия раньше чем через месяц не публикуется", early.data);
const later = await uploadDoc({ kind: "offer", version: "l" + run, published_at: inDays(33) }, pdf, admin);
ok(later.status === 200, "новая версия через месяц публикуется", later.data);
ok((await update("legal_documents", later.data.id, { published_at: inDays(1) }, admin)).status === 400, "приблизить дату новой версии нельзя");
const swap = new FormData();
swap.append("file", new Blob(["%PDF-1.4\n% другой текст\n%%EOF"], { type: "application/pdf" }), "swap.pdf");
const swapped = await fetch(URL_ + "/api/collections/legal_documents/records/" + doc.data.id, { method: "PATCH", headers: { Authorization: admin }, body: swap });
ok(swapped.status === 400 && (await view("legal_documents", doc.data.id, admin)).data.file === doc.data.file, "подменить файл опубликованного документа нельзя", swapped.status);
ok((await update("legal_documents", doc.data.id, { version: "x" + run }, admin)).status === 400, "изменить номер опубликованной версии нельзя");
ok((await uploadDoc({ kind: "privacy", version: "p" + run, published_at: inDays(0) }, pdf, admin)).status === 200, "первая версия документа действует сразу");

// Удалили аккаунт — отметка о принятии документа остаётся вместе с тем, кто принимал
const leaver = await register("shop", "17", "Уходящий магазин");
const leaverAccept = await create("document_acceptances", { user: leaver.user.id, document: doc.data.id }, leaver.token);
ok((await create("document_acceptances", { user: leaver.user.id, document: later.data.id, user_name: "Другой" }, leaver.token)).status >= 400, "имя в отметке пользователь не задаёт");
const leaver2 = await register("shop", "18", "Второй уходящий");
await create("document_acceptances", { user: leaver2.user.id, document: doc.data.id }, leaver2.token);
ok((await api("DELETE", `/api/collections/users/records/${leaver.user.id}`, null, su)).status === 204, "аккаунт с принятыми документами удаляется");
ok((await api("DELETE", `/api/collections/users/records/${leaver2.user.id}`, null, su)).status === 204, "второй аккаунт, принявший ту же версию, тоже");
const kept = (await view("document_acceptances", leaverAccept.data.id, admin)).data;
ok(kept.user === "" && kept.user_phone === leaver.phone && kept.user_name && kept.company === leaver.company.id && kept.document === doc.data.id && !!kept.user_deleted,
  "после удаления аккаунта отметка хранит имя, телефон и компанию", kept);
ok((await view("document_acceptances", leaverAccept.data.id, sup.token)).status === 404, "чужую отметку пользователь не видит");
console.log("Удаление аккаунта");
const byeSup = await register("supplier", "41", "Уходящий поставщик");
await update("companies", byeSup.company.id, { status: "active" }, admin);
const byeItem = await create("products", { supplier: byeSup.company.id, category: cats.data.items[0].id, name: "Последний товар", pack_type: "piece", price: 10, in_stock: true }, byeSup.token);
const byeCourier = await create("users", { phone: phone("42"), name: "Его доставщик", role: "courier", password: "pass12345", passwordConfirm: "pass12345" }, byeSup.token);
const byeShop = await register("shop", "43", "Магазин на прощание");
await update("companies", byeShop.company.id, { status: "active" }, admin);
const byeOrder = await tryOrder([[byeItem.data.id, 1, 10]], byeShop.token, byeSup.company.id, undefined, byeShop.company.id);
const delUser = (id, token) => api("DELETE", `/api/collections/users/records/${id}`, null, token);
const tooEarly = await delUser(byeSup.user.id, admin);
ok(byeOrder.status === 200 && tooEarly.status === 400 && /Сначала завершите или отмените заказы: №/.test(tooEarly.data.message), "аккаунт с незавершённым заказом не удалить", tooEarly.data);
await update("orders", byeOrder.id, { status: "rejected", reject_comment: "Закрываемся" }, admin);
ok((await delUser(byeSup.user.id, admin)).status === 204, "после отмены заказа аккаунт удаляется");
const byeCompany = (await view("companies", byeSup.company.id, admin)).data;
ok(byeCompany.status === "blocked" && !!byeCompany.closed_at && byeCompany.block_reason === "Аккаунт удалён", "компания удалённого аккаунта закрыта", byeCompany);
ok(!(await list("products", byeShop.token)).data.items.some((p) => p.id === byeItem.data.id) && !(await login("users", phone("42"), "pass12345")) && byeCourier.status === 200,
  "её товаров нет в каталоге, её доставщик не входит");
ok((await tryOrder([[byeItem.data.id, 1, 10]], byeShop.token, byeSup.company.id, undefined, byeShop.company.id)).status === 400, "заказ закрытой компании не отправить");
ok((await update("companies", byeSup.company.id, { status: "active" }, admin)).status === 400, "закрытую компанию не открыть");
const again = await register("supplier", "41", "Вернулся");
ok(!!again.company?.id && again.company.inn === byeSup.company.inn && !again.company.closed_at, "владелец регистрируется заново с тем же номером и ИНН", again.company);
ok((await create("companies", { type: "supplier", name: "Двойник", inn: again.company.inn, address: "Ош" }, (await register("shop", "41", "x")).token)).status >= 400, "занятый ИНН второй раз не зарегистрировать");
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

console.log("Сжатие ответов: страницы читаются");
// fetch распаковывает gzip один раз: если ответ сжат дважды, вместо HTML/JSON придут двоичные байты
const page = async (path) => { const r = await fetch(URL_ + path, { headers: { "Accept-Encoding": "gzip" } }); return { status: r.status, text: await r.text(), enc: r.headers.get("content-encoding") }; };
const dash = await page("/_/");
ok(dash.status === 200 && /<html/i.test(dash.text), "панель PocketBase /_/ открывается (не сжата дважды)", dash.text.slice(0, 80));
const site = await page("/app/");
ok(site.status === 200 && /<html/i.test(site.text) && site.enc === "gzip", "сайт /app/ сжат и читается", site.enc);
const csp = (await fetch(URL_ + "/app/")).headers.get("content-security-policy") || "";
ok(csp && !/https?:/.test(csp) && !/https:\/\/fonts\./.test(site.text + (await page("/admin/")).text), "сайт и админка ничего не загружают с чужих адресов", csp);
ok((await fetch(URL_ + "/fonts/manrope-cyrillic.woff2")).status === 200, "шрифт сайта отдаёт свой сервер");
const oldWeb = await fetch(URL_ + "/mobile/index.html", { redirect: "manual" });
ok(oldWeb.status === 302 && oldWeb.headers.get("location") === "/app/", "старая ссылка /mobile/ открывает сайт", oldWeb.status);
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
      } else if (req.url === "/v1/projects/zakup-test/messages:send" && req.headers.authorization === "Bearer t-" + tokens) {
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
  ok(signed && tokens === 1, "пропуск Google подписан верно и берётся один раз", tokens);
  ok(got[0]?.android.priority === "HIGH" && got[0]?.android.notification.channel_id === "zakup_main", "push срочный, канал приложения");

  const tk = await create("support_tickets", { kind: "question", user: shop.user.id, subject: "Вопрос про push" }, shopT);
  await create("ticket_messages", { ticket: tk.data.id, admin: adminRec.id, text: "Ответ push" }, admin);
  const replyPush = "Новый ответ поддержки. Откройте приложение, чтобы прочитать";
  await until(() => forText(replyPush).length > 0);
  ok(forText(replyPush).join() === "fid-shop-000001", "ответ поддержки приходит только автору");
  ok(!JSON.stringify(got).includes("Ответ push"), "текст ответа поддержки в Google не уходит");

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
  ok(forText("Проверка push 4").length === 1, "после сбоя push дошёл");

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
