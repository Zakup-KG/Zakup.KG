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
