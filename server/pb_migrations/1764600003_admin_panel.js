/// <reference path="../pb_data/types.d.ts" />

// Доработки для админ-панели.
// - Запрос на изменение данных: причина отказа, чтобы приложение могло её показать.
migrate((app) => {
  const c = app.findCollectionByNameOrId("profile_change_requests");
  c.fields.add(new TextField({ name: "reject_reason", max: 500 }));
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("profile_change_requests");
  c.fields.removeByName("reject_reason");
  app.save(c);
});
