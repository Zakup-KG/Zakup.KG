/// <reference path="../pb_data/types.d.ts" />

// Отмена заказа магазином: POST /api/zakup/orders/<id>/cancel. Только свой заказ и только пока поставщик его не принял;
// после принятия — договориться с поставщиком или написать в поддержку. Поставщик получает уведомление.
routerAdd("POST", "/api/zakup/orders/{id}/cancel", (e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const u = e.auth, shopId = u.getString("company");
  if (u.getString("role") !== "shop" || !shopId) throw new ForbiddenError("Отменить заказ может только магазин.");
  e.app.runInTransaction((tx) => {
    const shop = tx.findRecordById("companies", shopId);
    if (u.getBool("blocked") || shop.getString("status") === "blocked") throw new ForbiddenError("Вход закрыт Zakup.KG.");
    let o = null;
    try { o = tx.findRecordById("orders", e.request.pathValue("id")); } catch (_) { /* нет такого заказа */ }
    if (!o || o.getString("shop") !== shopId) throw new NotFoundError("Заказ не найден.");
    const status = o.getString("status");
    if (status === "rejected") throw new BadRequestError("Заказ уже отменён.");
    if (status !== "new") throw new BadRequestError("Поставщик уже принял заказ. Чтобы отменить его, позвоните поставщику.");
    o.set("status", "rejected");
    o.set("shop_cancelled", true);
    o.set("reject_comment", "Магазин отменил заказ"); // для ZSklad и прежних версий приложения
    tx.save(o);
    z.notify(tx, {
      company: o.getString("supplier"), kind: "rejected", from_company: shopId, order: o.id,
      text: "Магазин отменил заказ № " + z.orderNumberText(o.getInt("number")) + ": " + shop.getString("name"),
    });
  });
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// Отметку ставит только этот файл, из запроса она не принимается.
onRecordCreateRequest((e) => {
  e.record.set("shop_cancelled", false);
  e.next();
}, "orders");

// Два изменения одного заказа в ту же секунду: побеждает первое, второй человек получает объяснение. Магазин отменяет, а
// поставщик принимает; доставщик отмечает доставку, а поставщик передаёт заказ другому доставщику.
onRecordUpdateRequest((e) => {
  const r = e.record, was = r.original();
  r.set("shop_cancelled", was.getBool("shop_cancelled"));
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      const now = tx.findRecordById("orders", r.id);
      if (["status", "courier", "payment", "paid"].some((f) => String(now.get(f)) !== String(was.get(f)))) {
        throw new BadRequestError(now.getBool("shop_cancelled") ? "Магазин уже отменил этот заказ." : "Заказ уже изменился. Обновите страницу.");
      }
      e.next();
    });
  } finally {
    e.app = app;
  }
}, "orders");
