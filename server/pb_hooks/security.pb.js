/// <reference path="../pb_data/types.d.ts" />

// Панель разработчика PocketBase (/_/) и вход разработчика — только не из интернета.
// Tailscale Funnel помечает каждый запрос из интернета заголовком Tailscale-Funnel-Request. Такие запросы к панели
// получают «не найдено». С ваших устройств в сети Tailscale (тот же адрес https://….ts.net, но приложение Tailscale
// включено) и с самого сервера (ssh -L 8030:127.0.0.1:8030 …, потом http://127.0.0.1:8030/_/) панель открывается.
// Отключить защиту (не советуем): переменная окружения ZAKUP_PUBLIC_DASHBOARD=1 для службы.
routerUse((e) => {
  if (!e.request.header.get("Tailscale-Funnel-Request") || $os.getenv("ZAKUP_PUBLIC_DASHBOARD") === "1") return e.next();
  const path = e.request.url.path;
  if (path === "/_" || path.startsWith("/_/")) throw new NotFoundError();
  // Ключ разработчика из интернета не действует нигде.
  if (e.auth && e.auth.isSuperuser()) throw new NotFoundError();
  // Коллекцию разработчиков можно назвать и по id, и любыми буквами (_SUPERUSERS), поэтому сверяем не адрес, а саму её.
  const m = path.match(/^\/api\/collections\/([^/]+)/);
  if (m) {
    let name = "";
    try { name = e.app.findCachedCollectionByNameOrId(m[1]).name; } catch (_) { /* такой коллекции нет — ответит сам PocketBase */ }
    if (name === "_superusers") throw new NotFoundError();
  }
  return e.next();
});

// Прежняя веб-версия приложения удалена: по старой ссылке открывается сайт.
routerAdd("GET", "/mobile/{path...}", (e) => e.redirect(302, "/app/"));

// Сайт и админка: браузер выполняет только наши скрипты и никуда, кроме этого сервера, данные не отправляет. Если в
// названии товара или в сообщении окажется вредный код, он не запустится. Ещё сайт нельзя встроить в чужую страницу.
routerUse((e) => {
  const path = e.request.url.path;
  if (path.startsWith("/app/") || path.startsWith("/admin/")) {
    const headers = require(`${__hooks}/lib/headers.js`);
    for (const k in headers) e.response.header().set(k, headers[k]);
  }
  return e.next();
});

// Фильтр и сортировка обычных пользователей — только по полям самой коллекции. Условие через связь
// (supplier.orders_via_supplier.total > …) заставляет базу перебирать чужие таблицы: один такой запрос занимал сервер на
// полминуты, а по числу найденных строк можно было бы гадать о чужих данных. Приложению и ZSklad такие условия не нужны.
routerUse((e) => {
  if (e.request.method !== "GET" || !/^\/api\/collections\/[^/]+\/records\/?$/.test(e.request.url.path)) return e.next();
  if (e.auth && (e.auth.isSuperuser() || e.auth.collection().name === "admins")) return e.next();
  const q = e.request.url.query();
  const text = (q.get("filter") + " " + q.get("sort")).replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/g, "''");
  if (/[A-Za-z_]\w*\s*\.\s*[A-Za-z_@]/.test(text)) throw new BadRequestError("Такой фильтр не поддерживается.");
  // ИНН доставщику не отдаётся (accounts.pb.js), поэтому и подобрать его фильтром нельзя.
  if (e.auth && e.auth.getString("role") === "courier" && /\binn\b/i.test(text)) throw new BadRequestError("Такой фильтр не поддерживается.");
  return e.next();
});
