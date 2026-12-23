/// <reference path="../pb_data/types.d.ts" />

// Отметки о принятии документов остаются после удаления аккаунта: они доказывают договор, хранить их нужно ещё 3 года.
// Раньше они стирались вместе с аккаунтом. Теперь связь с аккаунтом очищается, а имя, телефон и компанию сервер
// записывает в саму отметку в момент удаления (pb_hooks/accounts.pb.js). Клиент эти поля задать не может.
const KEPT = ["user_name", "user_phone", "company", "user_deleted"];
const OLD_CREATE = "@request.auth.collectionName = 'users' && @request.body.user = @request.auth.id";
const NEW_CREATE = OLD_CREATE + KEPT.map((f) => " && @request.body." + f + ":isset = false").join("");
// У отметок удалённых аккаунтов user пустой, поэтому «один раз на документ» — только для живых аккаунтов.
const INDEX = "CREATE UNIQUE INDEX idx_acceptances_user_doc ON document_acceptances (user, document) WHERE user != ''";

const setUser = (c, required) => {
  const f = c.fields.getByName("user");
  f.required = required;
  f.cascadeDelete = required;
};

migrate((app) => {
  const c = app.findCollectionByNameOrId("document_acceptances");
  setUser(c, false);
  c.fields.add(new TextField({ name: "user_name", max: 100 }));
  c.fields.add(new TextField({ name: "user_phone", max: 20 }));
  c.fields.add(new RelationField({ name: "company", collectionId: app.findCollectionByNameOrId("companies").id, maxSelect: 1, cascadeDelete: false }));
  c.fields.add(new DateField({ name: "user_deleted" }));
  c.createRule = NEW_CREATE;
  c.indexes = [INDEX];
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("document_acceptances");
  c.createRule = OLD_CREATE;
  for (const f of KEPT) c.fields.removeByName(f);
  setUser(c, true);
  // Индекс остаётся новым: прежний не создать, если есть отметки удалённых аккаунтов.
  app.save(c);
});
