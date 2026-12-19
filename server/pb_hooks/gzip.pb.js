/// <reference path="../pb_data/types.d.ts" />

// Сжатие ответов (gzip): списки товаров и заказов в JSON, сайт и веб-версия приложения становятся в 3–5 раз меньше,
// поэтому быстрее доходят через Tailscale Funnel и мобильный интернет. Клиент сам просит сжатие (Accept-Encoding).
// Не сжимаем живые обновления (/api/realtime — поток событий, их нельзя копить) и файлы (/api/files — фото уже сжаты).
routerUse((e) => {
  const path = e.request.url.path;
  if (path.startsWith("/api/realtime") || path.startsWith("/api/files/")) return e.next();
  return $apis.gzip().func(e);
});
