/// <reference path="../pb_data/types.d.ts" />

// ---------- Документы ----------
// У версии документа должен быть файл или текст.
onRecordValidate((e) => {
  const r = e.record;
  // Только что загруженный файл ещё не имеет имени: get() возвращает сам файл, а не строку.
  const file = r.get("file");
  const hasFile = !!file && (typeof file !== "string" || file !== "");
  if (!hasFile && !r.getString("body").replace(/<[^>]*>/g, "").trim()) {
    throw new BadRequestError("Загрузите файл документа или впишите текст.");
  }
  e.next();
}, "legal_documents");

// Изменения документа вступают в силу не раньше чем через месяц: столько пользователи должны знать о них заранее
// (Цифровой кодекс, ст. 114). Первая версия документа — с любого дня. Правило для сотрудников; разработчик в служебной
// панели может поставить любую дату.
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  if (z.isAdmin(e)) z.checkDocumentDate(e.app, e.record);
  e.next();
}, "legal_documents");

onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const was = e.record.original();
  if (z.isAdmin(e) && (e.record.getString("published_at") !== was.getString("published_at") || e.record.getString("kind") !== was.getString("kind"))) {
    z.checkDocumentDate(e.app, e.record);
  }
  e.next();
}, "legal_documents");
