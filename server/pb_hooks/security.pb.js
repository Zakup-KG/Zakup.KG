/// <reference path="../pb_data/types.d.ts" />

// Панель разработчика PocketBase (/_/) и вход разработчика — только не из интернета.
// Tailscale Funnel помечает каждый запрос из интернета заголовком Tailscale-Funnel-Request. Такие запросы к панели
// получают «не найдено». С ваших устройств в сети Tailscale (тот же адрес https://….ts.net, но приложение Tailscale
// включено) и с самого сервера (ssh -L 8030:127.0.0.1:8030 …, потом http://127.0.0.1:8030/_/) панель открывается.
// Отключить защиту (не советуем): переменная окружения ZAKUP_PUBLIC_DASHBOARD=1 для службы.
routerUse((e) => {
  const path = e.request.url.path;
  const dashboard = path === "/_" || path.startsWith("/_/") || path.startsWith("/api/collections/_superusers/");
  if (dashboard && e.request.header.get("Tailscale-Funnel-Request") && $os.getenv("ZAKUP_PUBLIC_DASHBOARD") !== "1") {
    throw new NotFoundError();
  }
  return e.next();
});
