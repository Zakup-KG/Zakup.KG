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

// Сайт и админка: браузер выполняет только наши скрипты и никуда, кроме этого сервера, данные не отправляет. Если в
// названии товара или в сообщении окажется вредный код, он не запустится. Ещё сайт нельзя встроить в чужую страницу.
routerUse((e) => {
  const path = e.request.url.path;
  if (path.startsWith("/app/") || path.startsWith("/admin/")) {
    const headers = require(`${__hooks}/lib/headers.js`);
    for (const k in headers) e.response.header().set(k, headers[k]);
    // Страницы и скрипты браузер каждый раз сверяет с сервером (если не менялись — ответ пустой): после обновления сервера
    // никто не остаётся на старой версии. Готовые библиотеки меняются редко — на сутки.
    e.response.header().set("Cache-Control", path.indexOf("/vendor/") !== -1 ? "max-age=86400" : "no-cache");
  }
  return e.next();
});

// Запросы обычных пользователей: что можно просить в filter, sort и expand — lib/query.js.
routerUse((e) => {
  const path = e.request.url.path;
  if (!path.startsWith("/api/collections/")) return e.next();
  if (e.auth && (e.auth.isSuperuser() || e.auth.collection().name === "admins")) return e.next();
  const query = require(`${__hooks}/lib/query.js`);
  const q = e.request.url.query();
  query.checkExpand(q.get("expand"));
  const m = path.match(/^\/api\/collections\/([^/]+)\/records\/?$/);
  // HEAD — тот же запрос к базе, что и GET, только ответ без тела
  if (!m || (e.request.method !== "GET" && e.request.method !== "HEAD")) return e.next();
  query.checkFilter(q.get("filter"), q.get("sort"));
  if (e.auth) {
    let name = "";
    try { name = e.app.findCachedCollectionByNameOrId(m[1]).name; } catch (_) { /* такой коллекции нет — ответит сам PocketBase */ }
    const own = query.ownFilter(e.auth, name), asked = q.get("filter");
    // Длина фильтра в PocketBase ограничена (3500 символов): длинный не удлиняем
    if (own && asked.length < 3000) {
      q.set("filter", own + (asked.trim() ? " && (" + asked + ")" : ""));
      e.request.url.rawQuery = q.encode();
    }
  }
  return e.next();
});

// То же для запросов внутри пакета. Пакет — только после входа: приложению, сайту и ZSklad без входа он не нужен.
// Свои заголовки у запросов внутри пакета не принимаем: ограничения частоты считаются по адресу из настоящего запроса.
onBatchRequest((e) => {
  if (!e.auth) throw new UnauthorizedError("Войдите в аккаунт.");
  for (const q of e.batch) {
    for (const k in q.headers || {}) {
      if (!/^(content-type|accept-language)$/i.test(k)) throw new BadRequestError("Такой запрос не поддерживается.");
    }
  }
  if (!(e.auth && (e.auth.isSuperuser() || e.auth.collection().name === "admins"))) {
    const query = require(`${__hooks}/lib/query.js`);
    for (const q of e.batch) query.checkExpand(query.paramOf(q.url, "expand"));
  }
  return e.next();
});

// То же для живых обновлений: условия и вложенные данные в подписке приложению и сайту не нужны.
onRealtimeSubscribeRequest((e) => {
  if (!(e.auth && (e.auth.isSuperuser() || e.auth.collection().name === "admins"))) {
    const query = require(`${__hooks}/lib/query.js`);
    for (const topic of e.subscriptions) {
      if (query.asksMore(query.paramOf(topic, "options"))) throw new BadRequestError("Такая подписка не поддерживается.");
    }
  }
  return e.next();
});
