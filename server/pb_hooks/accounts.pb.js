/// <reference path="../pb_data/types.d.ts" />

// Аккаунты, компании, товары.

// ---------- Аккаунты ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);

  if (z.isUser(e)) {
    // Поставщик добавляет доставщика: роль и компанию ставит сервер.
    e.record.set("role", "courier");
    e.record.set("company", e.auth.getString("company"));
    e.record.set("blocked", false);
    e.record.set("block_reason", "");
  } else if (!e.auth) {
    // Регистрация магазина или поставщика: компания создаётся следующим шагом.
    e.record.set("company", "");
    e.record.set("blocked", false);
    e.record.set("block_reason", "");
  }
  z.checkOneAccountPerCompany(e.app, e.record);

  e.next();
}, "users");

onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  // Заблокированный аккаунт сразу выходит со всех устройств.
  if (e.record.getBool("blocked") && !e.record.original().getBool("blocked")) {
    e.record.refreshTokenKey();
  }
  // Телефон — это вход в аккаунт: сам себе его не меняют (доставщику — его поставщик, остальным — Zakup.KG).
  if (z.isUser(e) && e.auth.id === e.record.id && e.record.getString("phone") !== e.record.original().getString("phone")) {
    throw new BadRequestError("Номер для входа меняет поддержка Zakup.KG.");
  }
  if (e.record.getString("company") !== e.record.original().getString("company") ||
      e.record.getString("role") !== e.record.original().getString("role")) {
    z.checkOneAccountPerCompany(e.app, e.record);
  }
  e.next();
}, "users");

// Магазин видит доставщика, который везёт его заказ: имя, телефон, фото — без служебных полей аккаунта.
onRecordEnrich((e) => {
  const who = e.requestInfo ? e.requestInfo.auth : null;
  if (who && who.collection().name === "users" && who.id !== e.record.id && who.getString("role") !== "supplier") {
    e.record.hide("last_login", "blocked", "block_reason", "language", "created", "updated");
  }
  e.next();
}, "users");

// Аккаунт удаляют.
// Отметки о принятии документов остаются как доказательство договора (хранить 3 года). Связь с аккаунтом PocketBase очистит
// сам, поэтому кто принимал — имя, телефон, компания — записываем в саму отметку.
// Компания владельца закрывается: товары уходят из каталога, новые заказы ей не отправить, её доставщики не войдут, ИНН
// свободен для новой регистрации. Пока есть незавершённые заказы, аккаунт не удалить: вторая сторона осталась бы без ответа.
onRecordDelete((e) => {
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      const u = e.record, companyId = u.getString("role") === "courier" ? "" : u.getString("company");
      if (companyId) {
        const open = tx.findRecordsByFilter("orders", "(shop = {:c} || supplier = {:c}) && (status = 'new' || status = 'in_work')", "number", 10, 0, { c: companyId });
        if (open.length) {
          const z = require(`${__hooks}/lib/zakup.js`);
          throw new BadRequestError("Сначала завершите или отмените заказы: № " + open.map((o) => z.orderNumberText(o.getInt("number"))).join(", ") + ".");
        }
      }
      for (const a of tx.findRecordsByFilter("document_acceptances", "user = {:u}", "", 0, 0, { u: u.id })) {
        a.load({ user_name: u.getString("name"), user_phone: u.getString("phone"), company: u.getString("company"), user_deleted: new DateTime() });
        tx.save(a);
      }
      e.next();
      if (companyId) {
        const c = tx.findRecordById("companies", companyId);
        c.load({ status: "blocked", block_reason: "Аккаунт удалён", closed_at: new DateTime() });
        tx.save(c);
      }
    });
  } finally {
    e.app = app;
  }
}, "users");

// Последний вход.
onRecordAuthRequest((e) => {
  e.record.set("last_login", new DateTime());
  e.app.unsafeWithoutHooks().saveNoValidate(e.record);
  e.next();
}, "users", "admins");

// ---------- Компании ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);

  if (z.isUser(e)) {
    // Новая компания всегда «на проверке», тип — по роли аккаунта.
    e.record.set("status", "pending");
    e.record.set("block_reason", "");
    e.record.set("type", e.auth.getString("role"));
  } else if (!e.record.getString("status")) {
    e.record.set("status", "pending");
  }
  e.record.set("closed_at", "");
  if (e.record.getString("type") === "shop") {
    e.record.set("delivery_days", 0);
    e.record.set("payment_defer_days", 0);
  } else {
    z.checkDeferDays(e.record, true);
  }

  e.next();

  // Привязываем аккаунт к его компании.
  if (z.isUser(e)) {
    const user = e.app.findRecordById("users", e.auth.id);
    user.set("company", e.record.id);
    e.app.save(user);
  }
}, "companies");

// Доставщику ИНН магазина не нужен: он видит название, адрес и телефон. ИНН своей компании — видит.
onRecordEnrich((e) => {
  const who = e.requestInfo ? e.requestInfo.auth : null;
  if (who && who.collection().name === "users" && who.getString("role") === "courier" && who.getString("company") !== e.record.id) {
    e.record.hide("inn");
  }
  e.next();
}, "companies");

// Срок отсрочки: у магазина его нет, у поставщика — от 1 до 90 дней.
onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
  // Закрытую компанию (аккаунт владельца удалён) не открыть: у неё нет владельца, а ИНН мог занять новый аккаунт.
  if (!e.hasSuperuserAuth()) {
    r.set("closed_at", r.original().get("closed_at"));
    if (r.getString("closed_at") && r.getString("status") !== "blocked") {
      throw new BadRequestError("Аккаунт этой компании удалён. Владелец может зарегистрироваться заново.");
    }
  }
  if (r.getString("type") === "shop") r.set("payment_defer_days", 0);
  else if (r.getInt("payment_defer_days") !== r.original().getInt("payment_defer_days")) z.checkDeferDays(r, false);
  e.next();
}, "companies");

// ---------- Товары ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  if (z.isUser(e)) {
    e.record.set("supplier", e.auth.getString("company"));
    e.record.set("hidden", false);
    e.record.set("hidden_reason", "");
    // Старую цену ставит сервер при смене цены, у нового товара её нет.
    e.record.set("old_price", 0);
  }
  const supplier = e.app.findRecordById("companies", e.record.getString("supplier"));
  if (supplier.getString("type") !== "supplier") {
    throw new BadRequestError("Товар может принадлежать только поставщику.");
  }
  e.next();
}, "products");

// ---------- Сотрудники Zakup.KG ----------
// Сотрудник не может отключить доступ сам себе (иначе можно остаться без админов).
onRecordUpdateRequest((e) => {
  if (e.auth && e.auth.collection().name === "admins" && e.auth.id === e.record.id && !e.record.getBool("active")) {
    throw new BadRequestError("Нельзя отключить доступ самому себе.");
  }
  if (!e.record.getBool("active") && e.record.original().getBool("active")) {
    e.record.refreshTokenKey();
  }
  e.next();
}, "admins");
