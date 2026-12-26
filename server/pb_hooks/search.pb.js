/// <reference path="../pb_data/types.d.ts" />

// Поиск без учёта больших и маленьких букв: поле search всегда заполняет сервер, что бы ни прислал клиент.
onRecordCreate((e) => {
  require(`${__hooks}/lib/search.js`).fill(e.record);
  e.next();
}, "products", "companies", "users");

onRecordUpdate((e) => {
  require(`${__hooks}/lib/search.js`).fill(e.record);
  e.next();
}, "products", "companies", "users");
