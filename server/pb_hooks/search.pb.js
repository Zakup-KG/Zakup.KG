/// <reference path="../pb_data/types.d.ts" />

// Поиск без учёта больших и маленьких букв: поле search всегда заполняет сервер, что бы ни прислал клиент.
onRecordCreate((e) => {
  require(`${__hooks}/lib/search.js`).fill(e.record);
  e.next();
}, "products", "companies", "users");

onRecordUpdate((e) => {
  const search = require(`${__hooks}/lib/search.js`), r = e.record;
  search.fill(r);
  const changed = r.getString("search") !== r.original().getString("search");
  e.next();
  if (changed && r.collection().name === "products") search.refresh(e.app, r.id);
}, "products", "companies", "users");
