/// <reference path="../pb_data/types.d.ts" />

// Аккаунты, компании, товары.

// ---------- Аккаунты ----------
onRecordCreateRequest((e) => {
  const z = require(`${__hooks}/lib/zakup.js`);

  e.record.set("phone", z.normPhone(e.record.getString("phone")));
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
  if (e.record.getString("phone") !== e.record.original().getString("phone")) {
    e.record.set("phone", z.normPhone(e.record.getString("phone")));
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
  e.record.ignoreUnchangedFields(true); // как в fields.pb.js: здесь запись сохраняется без хуков
  e.record.set("last_login", new DateTime());
  e.app.unsafeWithoutHooks().saveNoValidate(e.record);
  e.next();
}, "users", "admins");

// Вход закрыт администратором — сразу говорим причину. Только тому, кто ввёл верный пароль: чужому по номеру телефона
// ничего не сообщаем.
onRecordAuthWithPasswordRequest((e) => {
  const u = e.record;
  if (u) {
    let why = null;
    if (u.getBool("blocked")) why = u.getString("block_reason");
    else if (u.getString("company")) {
      const c = e.app.findRecordById("companies", u.getString("company"));
      if (c.getString("status") === "blocked") why = c.getString("block_reason");
    }
    if (why !== null) {
      // Пароль неверный — тот же ответ, что и у любого аккаунта, и без второй проверки пароля в e.next()
      if (!u.validatePassword(e.password)) throw new BadRequestError("Failed to authenticate.");
      throw new ForbiddenError("Вход закрыт Zakup.KG." + (why ? " Причина: " + why : ""));
    }
  }
  e.next();
}, "users");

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

  if (!z.isUser(e)) return e.next();

  // Привязываем аккаунт к его компании. Всё в одной операции: из двух запросов сразу компанию создаст только первый.
  const app = e.app;
  try {
    app.runInTransaction((tx) => {
      e.app = tx;
      if (tx.findRecordById("users", e.auth.id).getString("company")) throw new BadRequestError("У вашего аккаунта уже есть компания.");
      e.next();
      const user = tx.findRecordById("users", e.auth.id);
      user.set("company", e.record.id);
      tx.save(user);
    });
  } finally {
    e.app = app;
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
