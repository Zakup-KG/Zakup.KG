/// <reference path="../pb_data/types.d.ts" />

// Защита от перебора паролей и спама: ограничение частоты запросов с одного адреса.
// Раньше ограничения были выключены — пароль можно было подбирать без остановки.
//
// Сервер стоит за Tailscale Funnel: все запросы приходят к PocketBase с 127.0.0.1, а настоящий адрес клиента
// прокси дописывает в X-Forwarded-For (последним). Берём правый адрес (useLeftmostIP = false): его подставил
// сам прокси, подделать его клиент не может.
migrate((app) => {
  const s = app.settings();
  s.trustedProxy.headers = ["X-Forwarded-For"];
  s.trustedProxy.useLeftmostIP = false;
  s.rateLimits.enabled = true;
  // Запросы с самого сервера (без X-Forwarded-For: проверки, smoke-тест) не ограничиваем.
  // Если прокси вдруг не передаст адрес клиента, ограничения не включатся вовсе — ничего не сломается.
  s.rateLimits.excludedIPs = ["127.0.0.1", "::1"];
  s.rateLimits.rules = [
    // Вход по паролю (магазины, поставщики, доставщики, админы, разработчик): 10 попыток в минуту
    { label: "*:auth", maxRequests: 10, duration: 60 },
    // Регистрация и заявки «Забыли пароль» — против спама
    { label: "users:create", maxRequests: 5, duration: 60 },
    { label: "support_tickets:create", maxRequests: 5, duration: 60 },
    { label: "*:create", maxRequests: 30, duration: 10 },
    { label: "/api/batch", maxRequests: 10, duration: 5 },
    { label: "/api/", maxRequests: 600, duration: 10 },
  ];
  app.save(s);
}, (app) => {
  const s = app.settings();
  s.rateLimits.enabled = false;
  s.rateLimits.excludedIPs = [];
  s.trustedProxy.headers = [];
  app.save(s);
});
