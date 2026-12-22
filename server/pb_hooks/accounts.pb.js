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

// Срок отсрочки: у магазина его нет, у поставщика — от 1 до 90 дней.
onRecordUpdateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);
  const r = e.record;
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
