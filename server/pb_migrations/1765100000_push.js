/// <reference path="../pb_data/types.d.ts" />

// Push-уведомления через Firebase (pb_hooks/push.pb.js, pb_hooks/lib/push.js).
// push_devices — телефоны, на которые слать push: приложение присылает свой номер установки Firebase (FID) после входа.
// push_queue — очередь отправки: строка живёт до отправки (обычно меньше секунды), потом удаляется.
// Правил доступа нет: обе коллекции видит и меняет только сервер.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  app.save(new Collection({
    type: "base",
    name: "push_devices",
    fields: [
      { type: "relation", name: "user", required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "fid", required: true, max: 200 },
      { type: "text", name: "platform", max: 20 },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_push_devices_fid ON push_devices (fid)",
      "CREATE INDEX idx_push_devices_user ON push_devices (user)",
    ],
  }));
  app.save(new Collection({
    type: "base",
    name: "push_queue",
    fields: [
      { type: "text", name: "company", max: 20 },
      { type: "text", name: "user", max: 20 },
      { type: "text", name: "device", max: 20 }, // повтор: только на этот телефон
      { type: "text", name: "text", required: true, max: 1000 },
      { type: "text", name: "order", max: 20 },
      { type: "number", name: "attempts" },
      { type: "autodate", name: "created", onCreate: true },
    ],
  }));
}, (app) => {
  for (const n of ["push_queue", "push_devices"]) app.delete(app.findCollectionByNameOrId(n));
});
