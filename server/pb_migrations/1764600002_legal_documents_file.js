/// <reference path="../pb_data/types.d.ts" />

// Документы: файл версии (PDF или Word). Текст документа становится необязательным:
// у версии должен быть файл или текст (проверяет pb_hooks/documents.pb.js).
migrate((app) => {
  const c = app.findCollectionByNameOrId("legal_documents");
  c.fields.add(new FileField({
    name: "file",
    maxSelect: 1,
    maxSize: 10485760, // 10 МБ
    mimeTypes: [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    protected: false, // документы открывают ещё до регистрации
  }));
  c.fields.getByName("body").required = false;
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("legal_documents");
  c.fields.removeByName("file");
  c.fields.getByName("body").required = true;
  app.save(c);
});
