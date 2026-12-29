// Общие помощники админки: связь с PocketBase, вывод на экран, окна, уведомления.
import PocketBase from '../vendor/pocketbase.es.mjs';

// Админка лежит на том же сервере, что и PocketBase (папка pb_public/admin).
export const pb = new PocketBase(window.ZK_API || location.origin);
pb.autoCancellation(false);

export const me = () => pb.authStore.record || {};

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const ic = (id, extra) => '<svg class="ic"' + (extra || '') + '><use href="#' + id + '"/></svg>';
export const tag = (t, c, i) => '<span class="tag ' + (c || '') + '">' + (i ? ic(i) : '') + esc(t) + '</span>';
export const muted = t => '<span class="muted">' + esc(t) + '</span>';
export const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };

// ---------- Даты (время Бишкека) ----------
// PocketBase хранит даты в UTC: "2026-12-01 10:00:00.000Z".
const TZ = 'Asia/Bishkek';
export const toDate = s => s ? new Date(String(s).replace(' ', 'T')) : null;
export const fmtDate = s => s ? toDate(s).toLocaleDateString('ru-RU', { timeZone: TZ }) : '';
export const fmtTime = s => s ? toDate(s).toLocaleTimeString('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '';
export const fmtDateTime = s => s ? fmtDate(s) + ' ' + fmtTime(s) : '';
export const todayISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ }); // ГГГГ-ММ-ДД
export const dayISO = d => d.toLocaleDateString('sv-SE', { timeZone: TZ });
export const todayStart = () => new Date(todayISO() + 'T00:00:00+06:00');
// «5 мин назад», «сегодня, 09:12», «вчера, 21:30», «28.11.2026»
export function fmtAgo(s) {
  if (!s) return '';
  const d = toDate(s), min = Math.round((Date.now() - d) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return min + ' мин назад';
  const day = dayISO(d), today = todayISO(), y = dayISO(new Date(Date.now() - 864e5));
  if (day === today) return 'сегодня, ' + fmtTime(s);
  if (day === y) return 'вчера, ' + fmtTime(s);
  return fmtDate(s);
}
export const waitText = min => min < 60 ? min + ' мин' : Math.floor(min / 60) + ' ч ' + (min % 60) + ' мин';

// ---------- Числа и телефоны ----------
export const fmtMoney = n => Math.round(+n || 0).toLocaleString('ru-RU').replace(/\s/g, ' ');
export const fmtSize = b => b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' КБ' : (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';
const d9 = p => String(p || '').replace(/\D/g, '').slice(-9);
export const fmtPhone = p => { const d = d9(p); return d.length === 9 ? '+996 ' + d.slice(0, 3) + ' ' + d.slice(3, 5) + ' ' + d.slice(5, 7) + ' ' + d.slice(7) : String(p || ''); };
export const maskPhone = p => { const d = d9(p); return d.length === 9 ? '+996 ' + d.slice(0, 3) + ' •• •• ' + d.slice(7) : '•••'; };
export const fullPhone = digits9 => '+996' + digits9;
// Поле ввода телефона: «+996» и 9 цифр.
export const phoneInput = (id, value) => '<div class="inp phone-inp"><span class="cc">+996</span><input id="' + id + '" inputmode="numeric" placeholder="500 12 34 56" value="' + esc(value || '') + '" style="border:none;outline:none;background:none;font:inherit;color:inherit;flex:1;min-width:0;height:100%"></div>';
document.addEventListener('input', e => {
  const t = e.target; if (!t.closest || !t.closest('.phone-inp')) return;
  const d = t.value.replace(/\D/g, '').replace(/^996(?=\d{9})/, '').slice(0, 9);
  t.value = d.replace(/^(\d{3})(\d{0,2})(\d{0,2})(\d{0,2}).*/, (m, a, b, c, x) => [a, b, c, x].filter(Boolean).join(' '));
});
document.addEventListener('click', e => { const w = e.target.closest && e.target.closest('.phone-inp'); if (w && e.target === w) w.querySelector('input').focus(); });

// Временный пароль: буквы и цифры без похожих символов (l, 1, 0, o).
export function genPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyz', n = '23456789'; let p = '';
  for (let i = 0; i < 10; i++) { const s = i % 3 === 2 ? n : a; p += s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length]; }
  return p;
}

// ---------- Запросы ----------
// Сколько записей подходит под фильтр (без загрузки самих записей).
export const count = (col, filter) => pb.collection(col).getList(1, 1, { filter: filter || '', fields: 'id' }).then(r => r.totalItems);
// Склеить условия фильтра через «и».
export const and = (...parts) => parts.filter(Boolean).map(p => '(' + p + ')').join(' && ');

// Понятный текст ошибки сервера.
export function errText(err) {
  if (!err) return 'Ошибка';
  if (err.status === 0) return 'Нет связи с сервером';
  if (err.status === 401) return 'Сеанс закончился, войдите снова';
  if (err.status === 403) return 'Нет доступа';
  if (err.status === 404) return 'Запись не найдена';
  if (err.status === 429) return 'Слишком много попыток. Подождите минуту и попробуйте снова';
  const data = err.response && err.response.data;
  if (data && typeof data === 'object') {
    const first = Object.values(data)[0];
    if (first && first.message) return first.message;
  }
  return (err.response && err.response.message) || err.message || 'Ошибка';
}

// Выполнить действие с понятным сообщением об успехе или ошибке.
export async function act(fn, okText) {
  try { const r = await fn(); if (okText) toast(okText); return r === undefined ? true : r; }
  catch (ex) { toast(errText(ex), true); return false; }
}

// ---------- Перерисовка текущего раздела ----------
let _rerender = () => {};
export const setRerender = f => { _rerender = f; };
export const rerender = () => _rerender();

// ---------- Уведомление внизу экрана ----------
let toastT;
export function toast(t, bad) {
  $('#toast-t').textContent = t;
  $('#toast').classList.toggle('bad', !!bad);
  $('#toast').classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => $('#toast').classList.remove('show'), bad ? 4000 : 2800);
}

// ---------- Модальное окно ----------
// onOk может быть асинхронным; вернёт false — окно остаётся открытым.
export function modal(html, onOk) {
  $('#modal-root').innerHTML = '<div class="modal-bg" data-mclose><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
  const inp = $('#modal-root input:not([type=file]), #modal-root select, #modal-root textarea'); if (inp) inp.focus();
  const ok = $('#m-ok');
  if (ok) ok.onclick = async () => {
    ok.disabled = true;
    try { if ((await onOk()) !== false) closeModal(); }
    finally { ok.disabled = false; }
  };
}
export const closeModal = () => { $('#modal-root').innerHTML = ''; };
export const modalOpen = () => !!$('#modal-root').innerHTML;
$('#modal-root').addEventListener('click', e => {
  if (e.target.matches('[data-mclose]') || e.target.closest('button[data-mclose]')) closeModal();
});
const btns = (ok, cls) => '<div class="row" style="justify-content:flex-end"><button class="btn ghost" data-mclose>Отмена</button><button class="btn ' + (cls || '') + '" id="m-ok">' + ok + '</button></div>';
export const modalButtons = btns;
export function modalError(t) { const e = $('#m-err'); if (e) { e.textContent = t; e.hidden = false; } return false; }

// Окно с причиной. cb(текст) — асинхронный; вернёт false — окно остаётся.
export function reasonModal(title, okText, cls, hint, cb, required = true) {
  modal('<h3>' + esc(title) + '</h3><div class="field"><label for="m-in">' + (required ? 'Причина' : 'Комментарий') + '</label><textarea class="inp" id="m-in" maxlength="500" placeholder="' + esc(hint || 'Запишется в журнал действий') + '"></textarea></div><span class="err" id="m-err" hidden></span>' + btns(okText, cls),
    async () => {
      const v = $('#m-in').value.trim();
      if (required && !v) return modalError('Укажите причину');
      return cb(v);
    });
}

// Простое подтверждение.
export function confirmModal(title, text, okText, cls, cb) {
  modal('<h3>' + esc(title) + '</h3>' + (text ? '<p class="small muted">' + text + '</p>' : '') + '<span class="err" id="m-err" hidden></span>' + btns(okText, cls), cb);
}

// Окно «Новый пароль».
export function passwordModal(who, cb) {
  modal('<h3>Новый пароль</h3><span class="small muted">' + esc(who) + '</span><div class="field"><label for="m-in">Временный пароль</label><input class="inp mono" id="m-in" value="' + genPassword() + '" autocomplete="off"></div><span class="xs muted">Сообщите пароль по телефону. Все сеансы этого аккаунта завершатся.</span><span class="err" id="m-err" hidden></span>' + btns('Сохранить'),
    async () => {
      const v = $('#m-in').value.trim();
      if (v.length < 8) return modalError('Минимум 8 символов');
      return cb(v);
    });
}

// ---------- Боковая панель деталей ----------
let drawerKey = null, drawerOpenFn = null;
export function drawer(head, body, foot) {
  $('#drawer-root').innerHTML = '<div class="drawer-bg" data-dclose></div><aside class="drawer" role="dialog" aria-modal="true"><div class="drawer-h"><div class="grow">' + head + '</div><button class="icon-btn" data-dclose aria-label="Закрыть">' + ic('i-x') + '</button></div><div class="drawer-b">' + body + '</div>' + (foot ? '<div class="drawer-f">' + foot + '</div>' : '') + '</aside>';
}
// Запомнить, как открыть панель заново (после изменений и живых обновлений).
export function drawerLoading(key, reopen) {
  drawerKey = key; drawerOpenFn = reopen;
  if (!$('#drawer-root .drawer')) drawer('<h3>Загрузка…</h3>', '<div class="mt-load">Загружаем…</div>', '');
}
export const drawerIs = key => drawerKey === key && !!$('#drawer-root .drawer');
// Панель всё ещё ждёт эти данные (её не закрыли и не открыли другую, пока шла загрузка).
export const drawerWants = key => drawerKey === key;
export function reopenDrawer() { if ($('#drawer-root .drawer') && drawerOpenFn && !modalOpen()) drawerOpenFn(); }
export function closeDrawer() { $('#drawer-root').innerHTML = ''; drawerKey = null; drawerOpenFn = null; }
$('#drawer-root').addEventListener('click', e => { if (e.target.closest('[data-dclose]')) closeDrawer(); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (modalOpen()) closeModal(); else closeDrawer(); });

// ---------- Кусочки разметки ----------
export const tabs = (list, cur, counts) => '<div class="tabs">' + list.map(([k, t]) => '<button class="tab' + (k === cur ? ' on' : '') + '" data-tab="' + k + '">' + t + (counts && counts[k] != null ? '<span class="n">' + counts[k] + '</span>' : '') + '</button>').join('') + '</div>';
export const searchBox = (value, ph) => '<input class="inp" id="q" type="search" value="' + esc(value || '') + '" placeholder="' + esc(ph) + '" autocomplete="off">';
export const moreRow = (shown, total, cols) => total > shown ? '<tr style="cursor:default"><td colspan="' + cols + '" class="empty"><button class="btn ghost sm" data-more>Показать ещё (' + shown + ' из ' + total + ')</button></td></tr>' : '';
export const emptyRow = (cols, t) => '<tr style="cursor:default"><td colspan="' + cols + '" class="empty">' + (t || 'Ничего не найдено') + '</td></tr>';
export const loadingCard = () => '<div class="card"><div class="mt-load">Загружаем…</div></div>';
export const errorCard = ex => '<div class="card"><div class="empty">Не удалось загрузить: ' + esc(errText(ex)) + '</div><button class="btn ghost sm" data-retry style="align-self:center">Повторить</button></div>';
// Поиск. База различает большие и маленькие русские буквы, поэтому у товаров, компаний и пользователей сервер хранит
// название маленькими буквами в поле search (pb_hooks/lib/search.js), и запрос готовим так же.
export const plain = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/ң/g, 'н').replace(/[«»"“”„]/g, '').replace(/\s+/g, ' ').trim();
// Каждое слово ищем отдельно, дефис — как пробел: «ак сут» и «сут молоко» находят «Молоко Ак-Сүт».
export const bySearch = q => '(' + (plain(q).split(/[\s\-‐‑–—%\\]+/).filter(Boolean).slice(0, 6).map(w => pb.filter('search ~ {:w}', { w })).join(' && ') || "id = ''") + ')';
// Для остальных полей (адрес, категория, журнал) ищем каждое слово в разных написаниях: как ввели, маленькими, с большой, большими.
export function like(q, ...fields) {
  const forms = w => { const low = w.toLowerCase(); return [...new Set([w, low, low.charAt(0).toUpperCase() + low.slice(1), w.toUpperCase()])]; };
  const words = q.split(/\s+/).filter(Boolean).slice(0, 5).map(forms);
  return fields.map(x => '(' + words.map(fs => '(' + fs.map(v => pb.filter(x + ' ~ {:v}', { v })).join(' || ') + ')').join(' && ') + ')').join(' || ');
}
// Условие «название компании похоже на q» для фильтра: сначала находим компании, потом сравниваем по их id.
// Искать сразу по supplier.name нельзя: на десятках тысяч заказов такой запрос занимал полминуты.
export async function byCompany(q, ...fields) {
  const r = await pb.collection('companies').getList(1, 40, { filter: bySearch(q), fields: 'id', skipTotal: true });
  return r.items.map(c => fields.map(x => x + " = '" + c.id + "'").join(' || '));
}
// Склеить условия через «или».
export const or = (...parts) => parts.flat().filter(Boolean).join(' || ');
// Безопасное значение для фильтра PocketBase.
export const f = (expr, params) => pb.filter(expr, params);

// Подписи значений из базы.
export const ROLE = { shop: 'Магазин', supplier: 'Поставщик', courier: 'Доставщик' };
export const CO_TYPE = { supplier: 'Поставщик', shop: 'Магазин' };
export const coTag = s => s === 'active' ? tag('Работает', 'green') : s === 'pending' ? tag('На проверке', 'amber') : s === 'rejected' ? tag('Заявка отклонена', 'red') : tag('Заблокирована', 'red');
export const ORDER_ST = { new: ['Новый', 'blue'], in_work: ['В работе', 'amber'], delivered: ['Доставлен', 'green'], rejected: ['Отказ', 'red'] };
export const orderTag = o => (o.shop_cancelled ? tag('Отменён', 'red') : tag(ORDER_ST[o.status][0], ORDER_ST[o.status][1])) + (o.urgent ? ' ' + tag('Срочно', 'red', 'i-fire') : '');
export const payTag = o => o.status !== 'delivered' ? muted('—') : o.paid ? tag('Оплачен', 'green') : tag('Долг', 'red');
export const orderNo = n => String(n || '').padStart(4, '0');

// Переход в раздел сразу на нужную вкладку (например, с Главной на «На проверке»).
const presetTabs = {};
export function goTab(page, tabKey) { presetTabs[page] = tabKey; if (location.hash === '#' + page) rerender(); else location.hash = page; }
export function takeTab(page) { const t = presetTabs[page]; delete presetTabs[page]; return t; }
