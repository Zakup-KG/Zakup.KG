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

// Опубликованную версию сотрудник не меняет: ни файл, ни номер, ни дату. Отметка о принятии доказывает, с каким именно
// текстом человек согласился. Нужна правка — «Новая версия». Ошибку в загрузке исправляет разработчик в служебной панели.
onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  if (z.isAdmin(e)) throw new BadRequestError("Опубликованный документ изменить нельзя. Добавьте новую версию.");
  e.next();
}, "legal_documents");
