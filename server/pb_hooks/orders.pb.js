/// <reference path="../pb_data/types.d.ts" />

// Заказы и строки заказа.
// Заказ со строками отправляется одним пакетным запросом (POST /api/batch):
// сначала заказ, потом строки. Либо сохраняется всё, либо ничего.

onBatchRequest((e) => {
  require(`${__hooks}/lib/zakup.js`).checkOrderBatch(e);
  return e.next();
});

// ---------- Новый заказ ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;

  z.onlyInBatch(e);
  if (!z.setting(e.app, "accept_orders")) {
    throw new BadRequestError("Приём заказов сейчас выключен.");
  }
  if (r.getBool("urgent") && !z.setting(e.app, "urgent_orders")) {
    throw new BadRequestError("Срочные заказы сейчас выключены.");
  }

  const supplier = e.app.findRecordById("companies", r.getString("supplier"));
  if (supplier.getString("type") !== "supplier" || supplier.getString("status") !== "active") {
    throw new BadRequestError("Этот поставщик сейчас не принимает заказы.");
  }
  const shop = e.app.findRecordById("companies", r.getString("shop"));
  if (shop.getString("type") !== "shop") {
    throw new BadRequestError("Заказ может сделать только магазин.");
  }

  // Всё служебное ставит сервер.
  r.set("number", z.nextOrderNumber(e.app));
  r.set("status", "new");
  r.set("total", 0);
  if (r.getString("payment") !== "defer") r.set("payment", "now");
  // Срок отсрочки заказ берёт у поставщика и хранит у себя: дальнейшая смена срока его не трогает.
  r.set("defer_days", supplier.getInt("payment_defer_days") || z.DEFER_DAYS_DEFAULT);
  r.set("paid", false);
  r.set("paid_at", "");
  r.set("accepted_at", "");
  r.set("delivered_at", "");
  r.set("delivery_date", "");
  r.set("courier", "");
  r.set("courier_name", "");
  r.set("reject_reason", "");
  r.set("reject_comment", "");
  r.set("removed_items", "");
  // Желаемая дата бывает только у срочного заказа и не раньше сегодняшнего дня.
  if (!r.getBool("urgent")) r.set("wanted_date", "");
  else if (!z.deliveryDateOk(r.getString("wanted_date"))) r.set("wanted_date", z.todayNoon());

  e.next();

  z.createDeliveryCode(e.app, r.id);

  z.notify(e.app, {
    company: r.getString("supplier"),
    kind: "new_order",
    text: (r.getBool("urgent") ? "Новый срочный заказ № " : "Новый заказ № ") +
      z.orderNumberText(r.getInt("number")) + " от " + shop.getString("name") +
      (r.getString("payment") === "defer" ? ", в отсрочку" : ""),
    from_company: r.getString("shop"),
    order: r.id,
  });
}, "orders");

// ---------- Изменение заказа ----------
onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  const old = r.original();

  for (const f of ["shop", "supplier", "number", "total", "urgent", "wanted_date"]) {
    if (String(r.get(f)) !== String(old.get(f))) {
      throw new BadRequestError("Поле «" + f + "» в заказе менять нельзя.");
    }
  }

  const from = old.getString("status");
  const to = r.getString("status");
  const changed = (f) => String(r.get(f)) !== String(old.get(f));

  // Эти поля ставит только сервер (ниже): значения из запроса не принимаются.
  for (const f of ["courier_name", "accepted_at", "delivered_at", "paid_at", "defer_days", "removed_items"]) r.set(f, old.get(f));
  // Дата поставки — только при принятии заказа или у заказа в работе; причина отказа — только при отказе.
  if (changed("delivery_date")) {
    if (to !== "in_work") throw new BadRequestError("Дату поставки можно указать только при принятии заказа или у заказа в работе.");
    if (from === "in_work") z.checkDeliveryDate(r.getString("delivery_date"));
  }
  if ((changed("reject_reason") || changed("reject_comment")) && !(to === "rejected" && from !== "rejected")) {
    throw new BadRequestError("Причину отказа можно указать только при отказе.");
  }

  // Оплата при доставке отмечает доставщик: заказ «сразу» — оплачен, либо по просьбе магазина — в отсрочку.
  // Заказ в отсрочку после доставки — долг; погашение отмечает поставщик.
  const isCourier = e.auth && e.auth.collection().name === "users" && e.auth.getString("role") === "courier";
  const oldPay = old.getString("payment") || "now";
  const payChanged = r.getString("payment") !== old.getString("payment");
  if (payChanged && !(isCourier && from === "in_work" && to === "delivered" && oldPay === "now" && r.getString("payment") === "defer")) {
    throw new BadRequestError("Отсрочку при доставке может отметить только доставщик.");
  }
  const deferred = payChanged;
  if (isCourier) {
    if (r.getBool("paid") && r.getString("payment") === "defer" && from !== "delivered") {
      throw new BadRequestError("Заказ в отсрочку отмечается как долг, не как оплаченный.");
    }
    // Оплату доставщик отмечает при доставке, а позже — только погашение долга по отсрочке
    const debtPaid = from === "delivered" && to === "delivered" && oldPay === "defer" && !old.getBool("paid") && r.getBool("paid");
    if (r.getBool("paid") !== old.getBool("paid") && !(from === "in_work" && to === "delivered") && !debtPaid) {
      throw new BadRequestError("Доставщик отмечает оплату только при доставке или погашении долга.");
    }
    // Заказ «сразу» без отсрочки при доставке считается оплаченным
    if (from === "in_work" && to === "delivered" && r.getString("payment") !== "defer") r.set("paid", true);
  }
  // Доставка по QR: «доставлен» принимается только с секретным кодом из QR в заказе магазина
  // (delivery_code в теле запроса). Код видит только магазин, поэтому отметить доставку, не побывав у магазина,
  // нельзя — ни из приложения, ни запросом в обход него. Админ Zakup.KG может без кода.
  if (from === "in_work" && to === "delivered" && !z.isAdmin(e) && z.setting(e.app, "qr_delivery")) {
    const body = e.requestInfo().body || {};
    if (!z.deliveryCodeOk(e.app, r.id, body["delivery_code"])) {
      throw new BadRequestError("Доставку нужно подтвердить QR-кодом из заказа магазина.");
    }
  }
  // Админ Zakup.KG может отменить заказ и в работе; причину пишет текстом.
  const adminCancel = z.isAdmin(e) && to === "rejected" && from !== to;
  if (from !== to) {
    if (z.NEXT_STATUS[from].indexOf(to) === -1 && !(adminCancel && from === "in_work")) {
      throw new BadRequestError("Статус заказа нельзя сменить с «" + from + "» на «" + to + "».");
    }
    if (to === "in_work") {
      if (!e.app.countRecords("order_items", $dbx.exp("[[order]] = {:o}", { o: r.id }))) {
        throw new BadRequestError("В заказе не осталось товаров. Отклоните его.");
      }
      if (!r.getString("delivery_date")) r.set("delivery_date", z.todayNoon());
      z.checkDeliveryDate(r.getString("delivery_date"));
      r.set("accepted_at", new DateTime());
    }
    if (to === "delivered") r.set("delivered_at", new DateTime());
    if (to === "rejected" && !r.getString("reject_reason") && !(adminCancel && r.getString("reject_comment").trim())) {
      throw new BadRequestError("Укажите причину отказа.");
    }
  }

  if (r.getBool("paid") !== old.getBool("paid")) {
    if (r.getBool("paid") && to !== "delivered") {
      throw new BadRequestError("Оплату можно отметить только у доставленного заказа.");
    }
    // Погашенный долг не «возвращается»: иначе поставщик мог бы молча повесить на магазин уже оплаченный заказ.
    if (!r.getBool("paid") && !z.isAdmin(e)) {
      throw new BadRequestError("Заказ уже отмечен оплаченным. Если это ошибка, напишите в поддержку.");
    }
    r.set("paid_at", r.getBool("paid") ? new DateTime() : "");
  }

  const courierId = r.getString("courier");
  if (courierId !== old.getString("courier")) {
    if (to === "delivered" || to === "rejected") {
      throw new BadRequestError("Доставщика можно менять только у нового заказа или заказа в работе.");
    }
    if (courierId) {
      const courier = e.app.findRecordById("users", courierId);
      if (courier.getString("role") !== "courier" || courier.getString("company") !== r.getString("supplier")) {
        throw new BadRequestError("Это не доставщик этого поставщика.");
      }
      r.set("courier_name", courier.getString("name"));
    } else {
      r.set("courier_name", "");
    }
  }

  // Два запроса сразу (двойное нажатие, поставщик и админ одновременно): второй увидит, что заказ уже изменился.
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      const now = tx.findRecordById("orders", r.id);
      if (now.getString("status") !== from || now.getBool("paid") !== old.getBool("paid")) {
        throw new BadRequestError("Заказ уже изменился. Откройте его ещё раз.");
      }
      e.app = tx;
      e.next();
    });
  } finally {
    e.app = app;
  }

  const num = z.orderNumberText(r.getInt("number"));
  const shopId = r.getString("shop");
  const supplierId = r.getString("supplier");
  if (from !== to) {
    if (to === "in_work") {
      const gone = r.getString("removed_items");
      const text = "Заказ № " + num + " принят" + (gone
        ? ". Нет в наличии: " + (gone.length > 300 ? gone.slice(0, 299) + "…" : gone) + ". Сумма: " + String(r.getFloat("total")).replace(".", ",") + " с" : "");
      z.notify(e.app, { company: shopId, kind: "accepted", text: text, from_company: supplierId, order: r.id });
    }
    if (to === "rejected" && adminCancel) {
      const text = "Заказ № " + num + " отменён Zakup.KG: " + r.getString("reject_comment");
      z.notify(e.app, { company: shopId, kind: "rejected", text: text, from_company: supplierId, order: r.id });
      z.notify(e.app, { company: supplierId, kind: "rejected", text: text, from_company: shopId, order: r.id });
    } else if (to === "rejected") {
      z.notify(e.app, { company: shopId, kind: "rejected", text: "Заказ № " + num + " отклонён", from_company: supplierId, order: r.id });
    }
    if (to === "delivered") {
      const how = r.getString("payment") === "defer" ? (deferred ? ", магазин попросил отсрочку" : ", в отсрочку") : (r.getBool("paid") ? ", оплачен" : "");
      z.notify(e.app, { company: shopId, kind: "delivered", text: "Заказ № " + num + " доставлен" + how, from_company: supplierId, order: r.id });
      z.notify(e.app, { company: supplierId, kind: "delivered", text: "Заказ № " + num + " доставлен" + how, from_company: shopId, order: r.id });
    }
  }
  // Доставщику: заказ назначен, снят с него или отменён. Уведомление видит только он.
  const courierNow = r.getString("courier"), courierWas = old.getString("courier");
  const toCourier = (courierId, text) => z.notify(e.app, { company: supplierId, user: courierId, kind: "assigned", text: text, from_company: shopId, order: r.id });
  if (to === "in_work" && courierNow && (courierNow !== courierWas || from !== "in_work")) {
    let shopName = "";
    try { shopName = e.app.findRecordById("companies", shopId).getString("name"); } catch (_) {}
    const day = z.dayMonth(r.getString("delivery_date"));
    toCourier(courierNow, "Вам назначен заказ № " + num + (shopName ? ": " + shopName : "") + (day ? ", поставка " + day : ""));
  }
  if (from === "in_work" && courierWas && courierWas !== courierNow) {
    toCourier(courierWas, "Заказ № " + num + " передан другому доставщику");
  }
  if (from === "in_work" && to === "rejected" && courierWas && courierWas === courierNow) {
    toCourier(courierWas, "Заказ № " + num + " отменён" + (r.getString("reject_comment") ? ": " + r.getString("reject_comment") : ""));
  }

  if (r.getBool("paid") && !old.getBool("paid") && from === "delivered") {
    z.notify(e.app, { company: shopId, kind: "payment", text: "Долг по заказу № " + num + " погашен", from_company: supplierId, order: r.id });
    if (isCourier) z.notify(e.app, { company: supplierId, kind: "payment", text: "Доставщик " + e.auth.getString("name") + ": долг по заказу № " + num + " погашен", from_company: shopId, order: r.id });
  }
}, "orders");

// ---------- Строка заказа ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;

  z.onlyInBatch(e);
  const order = e.app.findRecordById("orders", r.getString("order"));
  if (order.getString("status") !== "new") {
    throw new BadRequestError("В заказ, который уже в работе, нельзя добавить товар.");
  }
  const product = e.app.findRecordById("products", r.getString("product"));
  if (product.getString("supplier") !== order.getString("supplier")) {
    throw new BadRequestError("Товар другого поставщика нельзя добавить в этот заказ.");
  }
  if (!product.getBool("in_stock") || product.getBool("hidden") || product.getBool("archived")) {
    throw new BadRequestError("Товара «" + product.getString("name") + "» сейчас нет в каталоге.");
  }

  const qty = r.getFloat("qty");
  const pack = product.getString("pack_type");
  if (pack !== "kg" && Math.floor(qty) !== qty) {
    throw new BadRequestError("Количество должно быть целым.");
  }

  // Приложение присылает цену, которую видел магазин. Поставщик успел её поменять — заказ не уходит молча по новой.
  const seen = (e.requestInfo().body || {})["price"];
  if (seen !== undefined && seen !== null && Number(seen) !== product.getFloat("price")) {
    const som = (n) => String(n).replace(".", ",") + " с";
    throw new BadRequestError("Цена «" + product.getString("name") + "» изменилась: было " + som(Number(seen)) + ", стало " + som(product.getFloat("price")) + ". Проверьте корзину и отправьте ещё раз.");
  }

  // Название, цена и единица — из товара на сервере, а не из приложения.
  r.set("name", product.getString("name"));
  r.set("price", product.getFloat("price"));
  r.set("unit", z.PACK_UNIT[pack] || pack);
  const volume = product.getFloat("volume");
  const vUnit = product.getString("volume_unit");
  r.set("volume_text", volume ? String(volume) + " " + (z.VOLUME_UNIT[vUnit] || vUnit) : "");

  e.next();

  z.recalcOrderTotal(e.app, order.id);
}, "order_items");

// Поставщик убрал товар, которого нет (только до принятия): сумма пересчитывается, а что убрано — остаётся в заказе.
// Заказ меняем до e.next(): в пакете следующий запрос («принять заказ») выполняется внутри него и должен видеть новую сумму.
onRecordDeleteRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      z.dropOrderItem(tx, e.record);
      e.next();
    });
  } finally {
    e.app = app;
  }
}, "order_items");
