// Текст для поиска: маленькими буквами, без кавычек, ё = е; кыргызские ү, ө, ң — как у, о, н (их часто нет на клавиатуре).
// То же самое делают приложение (mobile/lib/core.dart), сайт и админка (js/core.js) с тем, что человек ввёл в поиск.
const FIELDS = { products: ["name", "barcode"], companies: ["name"], users: ["name"] };

const plain = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").replace(/ү/g, "у").replace(/ө/g, "о").replace(/ң/g, "н")
  .replace(/[«»"“”„]/g, "").replace(/\s+/g, " ").trim();

function fill(record) {
  const name = record.collection().name;
  record.set("search", plain(FIELDS[name].map((f) => record.getString(f)).join(" ")).slice(0, 1000));
}

// Название и штрихкод одного товара изменили двумя запросами сразу: собираем текст заново из того, что оказалось в базе.
function refresh(app, id) {
  const r = app.findRecordById("products", id), was = r.getString("search");
  fill(r);
  if (r.getString("search") === was) return;
  app.db().newQuery("UPDATE products SET search = {:s} WHERE id = {:id} AND name = {:name} AND barcode = {:barcode}")
    .bind({ s: r.getString("search"), id: id, name: r.getString("name"), barcode: r.getString("barcode") }).execute();
}

module.exports = { plain, fill, refresh };
