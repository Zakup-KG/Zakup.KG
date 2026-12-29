// Общее для сайта Zakup.KG: связь с PocketBase, состояние, навигация по экранам, окна, форматы.
import PocketBase, { LocalAuthStore } from '../vendor/pocketbase.es.mjs';

// Сайт лежит на том же сервере, что и PocketBase (папка pb_public/app).
// Свой ключ входа, чтобы вход в админку в этом же браузере не мешал входу на сайт.
export const pb = new PocketBase(window.ZK_API || location.origin, new LocalAuthStore('zk_app_auth'));
pb.autoCancellation(false);

export const $ = (s, r) => (r || document).querySelector(s);
export const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
export const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = n => Math.round(+n || 0).toLocaleString('ru-RU');
export const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
export const posWord = n => n + ' ' + plural(n, 'позиция', 'позиции', 'позиций');
export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
};
export const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };

// ---------- Состояние ----------
// role: shop | supplier | courier (как в базе)
export const S = {
  me: null, co: null, role: null,
  cats: [], reasons: [], flags: {},
  couriers: [],          // доставщики поставщика
  prod: {},              // товары, которые уже видели (для корзины и карточки)
  unread: 0, badges: {}
};
// Реестр функций экранов: модули кладут сюда свои render-функции, чтобы не было круговых импортов.
export const R = {};

// ---------- Даты (время Бишкека) ----------
const TZ = 'Asia/Bishkek';
export const toDate = s => s ? new Date(String(s).replace(' ', 'T')) : null;
export const dayISO = d => d.toLocaleDateString('sv-SE', { timeZone: TZ });
export const todayISO = () => dayISO(new Date());
export const addDays = (iso, n) => { const d = new Date(iso + 'T06:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Дата без времени хранится как полдень по Бишкеку, чтобы день не съезжал.
export const dateValue = iso => iso + ' 06:00:00.000Z';
export const isoOf = s => s ? dayISO(toDate(s)) : '';
export const dm = s => { const i = isoOf(s); return i ? i.slice(8, 10) + '.' + i.slice(5, 7) : ''; };
export const dmy = s => { const i = isoOf(s); return i ? i.slice(8, 10) + '.' + i.slice(5, 7) + '.' + i.slice(0, 4) : ''; };
export const hm = s => s ? toDate(s).toLocaleTimeString('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '';
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const dLong = iso => +iso.slice(8, 10) + ' ' + MON[+iso.slice(5, 7) - 1];
// Сколько дней от сегодня (0 — сегодня, 1 — завтра, -1 — вчера)
export const dayDiff = s => { const i = isoOf(s); return i ? Math.round((new Date(i + 'T06:00:00Z') - new Date(todayISO() + 'T06:00:00Z')) / 864e5) : null; };
export const dayWord = k => k === 0 ? 'сегодня' : k === 1 ? 'завтра' : k === 2 ? 'послезавтра' : '';
export function ago(s) {
  if (!s) return '';
  const min = Math.round((Date.now() - toDate(s)) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return min + ' мин назад';
  if (min < 60 * 6) return Math.floor(min / 60) + ' ч назад';
  const k = dayDiff(s);
  if (k === 0) return 'сегодня, ' + hm(s);
  if (k === -1) return 'вчера, ' + hm(s);
  return dmy(s);
}

// ---------- Телефоны ----------
export const ph9 = p => String(p || '').replace(/\D/g, '').replace(/^996(?=\d{9}$)/, '').slice(-9);
export const fullPhone = d9 => '+996' + d9;
export const fmtPhone = p => { const d = ph9(p); return d.length === 9 ? '+996 ' + d.slice(0, 3) + ' ' + d.slice(3, 5) + ' ' + d.slice(5, 7) + ' ' + d.slice(7) : String(p || ''); };
export const phoneMask = v => { const d = String(v).replace(/\D/g, '').replace(/^996(?=\d{9})/, '').slice(0, 9); return [d.slice(0, 3), d.slice(3, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' '); };
// Кавычки и знаки не считаем: у «ОсОО «Ак-Сүт»» буквы ОА
export const initials = n => (String(n || '').match(/[\p{L}\p{N}][^\s]*/gu) || ['?']).map(w => w[0]).slice(0, 2).join('').toUpperCase();
export const shortName = n => { const [a, b] = String(n || '').split(' '); return b ? a + ' ' + b[0] + '.' : a || ''; };

// ---------- Товары ----------
export const TYPE = {
  box: { name: 'Коробка', unit: 'кор', per: 'за коробку', packL: 'Кол-во в коробке, шт', inU: 'коробках' },
  block: { name: 'Блок', unit: 'бл', per: 'за блок', packL: 'Кол-во в блоке, шт', inU: 'блоках' },
  kg: { name: 'Весовой', unit: 'кг', per: 'за кг', packL: null, inU: 'килограммах' },
  piece: { name: 'Штучный', unit: 'шт', per: 'за шт', packL: null, inU: 'штуках' }
};
// «90 с / шт», «900 с / коробка»: у штучных и весовых — единица, а не слово «штучный»
export const perWord = p => { const t = TYPE[p.pack_type] || TYPE.piece; return t.packL ? t.name.toLowerCase() : t.unit; };
export const VOL_U = { ml: 'мл', l: 'л', g: 'г', kg: 'кг', pcs: 'шт' };
export const volText = p => p && p.volume ? String(p.volume).replace('.', ',') + ' ' + (VOL_U[p.volume_unit] || '') : '';
export const nameVol = p => p.name + (volText(p) ? ', ' + volText(p) : '');
// Строка заказа: объём сервер записал с точкой («0.5 л»), показываем как в каталоге — «0,5 л»
export const lineName = l => l.name + (l.volume_text ? ', ' + String(l.volume_text).replace('.', ',') : '');
// Текст для поиска — как его готовит сервер (pb_hooks/lib/search.js): база различает большие и маленькие русские буквы
export const plain = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/ү/g, 'у').replace(/ө/g, 'о').replace(/ң/g, 'н').replace(/[«»"“”„]/g, '').replace(/\s+/g, ' ').trim();
// Каждое слово ищем отдельно, дефис — как пробел: «ак сут» и «сут молоко» находят «Молоко Ак-Сүт».
export const searchFilter = q => plain(q).split(/[\s\-‐‑–—%\\]+/).filter(Boolean).slice(0, 6).map(w => pb.filter('search ~ {:w}', { w })).join(' && ') || "id = ''";
export const photoURL = (rec, file, thumb) => file ? pb.files.getURL(rec, file, thumb ? { thumb } : undefined) : '';
export const prodPhoto = (p, thumb) => p && p.photos && p.photos.length ? photoURL(p, p.photos[0], thumb || '200x200') : '';
export const catName = id => (S.cats.find(c => c.id === id) || {}).name || '';
// Картинка с увеличением по клику
export function zimg(src, big, name, cls) {
  if (!src) return '<span class="pimg noimg' + (cls ? ' ' + cls : '') + '" style="display:grid;place-items:center;color:var(--muted)"><svg class="ic"><use href="#i-camera"/></svg></span>';
  return '<span class="pimg' + (cls ? ' ' + cls : '') + '" data-zoom="' + esc(big || src) + '" data-zname="' + esc(name || '') + '"><img alt="" loading="lazy" src="' + esc(src) + '"></span>';
}

// ---------- Заказы ----------
export const orderNo = n => String(n || '').padStart(4, '0');
export const items = o => (o.expand && o.expand.order_items_via_order) || [];
export const lineSum = l => (+l.price || 0) * (+l.qty || 0);
export const qtyText = l => String(l.qty).replace('.', ',') + ' ' + (l.unit || '');
export const coName = c => (c && c.name) || '—';
export const shopOf = o => (o.expand && o.expand.shop) || {};
export const supOf = o => (o.expand && o.expand.supplier) || {};
export function pillOf(o, forShop) {
  if (o.status === 'rejected') return '<span class="pill out">' + (o.shop_cancelled ? 'Отменён' : 'Отклонён') + '</span>';
  if (o.status === 'new' && o.urgent) return '<span class="pill urgent"><svg class="ic" style="width:13px;height:13px"><use href="#i-fire"/></svg>Срочно</span>';
  if (o.status === 'new') return forShop ? '<span class="pill new">Отправлен</span>' : '<span class="pill new">Новый</span>';
  if (o.status === 'in_work') return '<span class="pill work">Поставка ' + dm(o.delivery_date) + '</span>';
  return '<span class="pill done">Доставлен</span>';
}
// Причина отказа: от поставщика (из справочника и комментарий), отмена Zakup.KG (только комментарий) или самим магазином
export function rejectText(o) {
  const r = o.expand && o.expand.reject_reason;
  if (o.shop_cancelled) return { shop: true, text: '' };
  if (!o.reject_reason && o.reject_comment) return { admin: true, text: o.reject_comment };
  const t = r ? r.text : '';
  return { admin: false, text: o.reject_comment && t !== o.reject_comment ? (t === 'Другое' || !t ? o.reject_comment : t + ': ' + o.reject_comment) : t };
}
export const ORDER_EXPAND = 'shop,supplier,reject_reason,order_items_via_order.product';

// ---------- Ошибки ----------
export function errText(err) {
  if (!err) return 'Ошибка';
  if (err.status === 0) return 'Нет связи с сервером';
  if (err.status === 401) return 'Сеанс закончился, войдите снова';
  if (err.status === 403) return 'Нет доступа';
  if (err.status === 404) return 'Запись не найдена';
  if (err.status === 429) return 'Слишком много попыток. Подождите минуту и попробуйте снова';
  const data = err.response && err.response.data;
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      if (v && v.code === 'validation_not_unique') return NOT_UNIQUE[k] || (FIELD[k] || k) + ': уже занято';
      if (v && k === 'inn' && /^validation_/.test(v.code || '')) return 'ИНН: нужно 14 цифр';
      if (v && v.code === 'validation_required') return (FIELD[k] || k) + ': заполните поле';
      // Свои сообщения PocketBase пишет по-английски — вместо них общий текст
      if (v && v.message) return /[а-яё]/i.test(v.message) ? (FIELD[k] ? FIELD[k] + ': ' : '') + v.message : FIELD[k] ? FIELD[k] + ': проверьте значение' : 'Не получилось, попробуйте ещё раз';
      if (v && typeof v === 'object') { const f = Object.values(v)[0]; if (f && f.response) return errText({ status: f.response.status === 429 ? 429 : undefined, response: f.response }); }
    }
  }
  const m = (err.response && err.response.message) || err.message || '';
  // Общие ответы сервера без подробностей — понятным текстом
  if (/^Failed to (create|update|delete) record/.test(m)) return 'Нет прав на это действие. Обновите страницу: возможно, в другой вкладке вошли другим аккаунтом';
  if (/^The requested resource wasn't found/.test(m)) return 'Запись не найдена';
  if (/^Something went wrong/.test(m)) return 'Ошибка на сервере, попробуйте ещё раз';
  if (/^Failed to authenticate/.test(m)) return 'Неверный номер или пароль';
  return !m ? 'Ошибка' : /[а-яё]/i.test(m) ? m : 'Не получилось, попробуйте ещё раз';
}
const NOT_UNIQUE = { inn: 'Такой ИНН уже зарегистрирован', phone: 'Этот номер уже зарегистрирован', barcode: 'Такой штрихкод уже есть' };
const FIELD = { phone: 'Телефон', inn: 'ИНН', name: 'Название', password: 'Пароль', address: 'Адрес', photos: 'Фото', price: 'Цена', barcode: 'Штрихкод' };
// Ответ 429 на сам пакет или на один из запросов внутри него
export const tooOften = ex => ex.status === 429 || Object.values((((ex.response || {}).data || {}).requests) || {}).some(x => x && x.response && x.response.status === 429);
// Сервер сейчас не может ответить: нет связи, перегрузка или перезапуск. Вход при этом не стираем (как в приложении).
export const serverBusy = ex => !!ex && (ex.status === 0 || ex.status === 429 || ex.status >= 500);
export async function act(fn, okText) {
  try { const r = await fn(); if (okText) toast(okText); return r === undefined ? true : r; }
  catch (ex) { if (ex && ex.status === 401) return false; toast(errText(ex), true); return false; }
}

// ---------- Уведомление внизу экрана ----------
let toastT;
export function toast(text, bad) {
  $('#toast-text').textContent = text;
  $('#toast').classList.toggle('bad', !!bad);
  $('#toast').classList.add('show'); clearTimeout(toastT);
  toastT = setTimeout(() => $('#toast').classList.remove('show'), bad ? 4200 : 2600);
}

// ---------- Окно снизу (на компьютере — по центру) ----------
export function sheet(html) { $('#sheet-in').innerHTML = '<span class="handle"></span>' + html; $('#sheet').hidden = false; }
export const closeSheet = () => { $('#sheet').hidden = true; $('#sheet-in').innerHTML = ''; };
export const sheetOpen = () => !$('#sheet').hidden;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet' || e.target.closest('[data-close]')) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!$('#lightbox').hidden) $('#lightbox').hidden = true; else if (sheetOpen()) closeSheet(); });
export function confirmSheet(title, text, okText, cls, onOk) {
  sheet('<span class="h2">' + esc(title) + '</span>' + (text ? '<span class="small muted" style="text-align:center;line-height:1.45">' + text + '</span>' : '') +
    '<button type="button" class="btn lg ' + (cls || '') + '" id="cf-yes">' + esc(okText) + '</button><button type="button" class="btn lg ghost" data-close>Отмена</button>');
  $('#cf-yes').onclick = async () => { const b = $('#cf-yes'); b.disabled = true; try { if ((await onOk()) !== false) closeSheet(); } finally { if ($('#cf-yes')) b.disabled = false; } };
}

// ---------- Экраны и переходы ----------
export const nav = { cur: 'a-login', hist: [], tab: null };
export const TABS = {
  // invoices, debts и report — только в левом меню на компьютере; на телефоне они открываются из профиля
  supplier: { orders: 's-orders', products: 's-products', couriers: 's-couriers', invoices: 's-invoices', debts: 's-debts', report: 's-report', profile: 's-profile' },
  courier: { corders: 'c-orders', profile: 's-profile' },
  shop: { feed: 'm-feed', catalog: 'm-catalog', cart: 'm-cart', sorders: 'm-orders', profile: 's-profile' }
};
export const HOME_TAB = { supplier: 'orders', shop: 'feed', courier: 'corders' };
function animIn(el, cls) { el.hidden = false; el.classList.remove('in-right', 'in-left', 'out-left', 'out-right', 'fade-in', 'anim'); void el.offsetWidth; el.classList.add(cls, 'anim'); }
function animOut(el, cls) {
  el.classList.remove('in-right', 'in-left', 'out-left', 'out-right', 'fade-in', 'anim'); void el.offsetWidth; el.classList.add(cls);
  setTimeout(() => { if (el.id !== nav.cur) el.hidden = true; el.classList.remove(cls); }, 360);
}
export function go(id, dir) {
  if (id === nav.cur) return;
  const from = $('#' + nav.cur), to = $('#' + id);
  if (dir === 'push') { nav.hist.push(nav.cur); animOut(from, 'out-left'); animIn(to, 'in-right'); $$('.body', to).forEach(b => { b.scrollTop = 0; }); }
  else if (dir === 'back') { animOut(from, 'out-right'); animIn(to, 'in-left'); }
  else { nav.hist.length = 0; $$('.screen').forEach(s => { if (s !== to) s.hidden = true; }); animIn(to, 'fade-in'); }
  to.classList.toggle('as-tab', dir === 'fade' && Object.values(TABS[S.role] || {}).includes(id));
  nav.cur = id; $('#app').classList.toggle('in-auth', id.startsWith('a-'));
}
export const back = () => go(nav.hist.pop() || TABS[S.role][HOME_TAB[S.role]], 'back');
export function openTab(t) {
  nav.tab = t;
  const f = R['tab_' + t]; if (f) f();
  go(TABS[S.role][t], 'fade'); renderNav();
}
// Открыть экран деталей поверх текущего
export function push(id) { go(id, 'push'); }

// ---------- Меню разделов ----------
// side — левое меню на компьютере: у поставщика там ещё Накладные, Долги и Отчёт
export function navHTML(active, side) {
  const b = S.badges, t = (k, ic, label, badge) => '<button type="button" class="tab' + (k === active ? ' on' : '') + '" data-tabgo="' + k + '"><svg class="ic"><use href="#' + ic + '"/></svg>' + label +
    (badge ? '<span class="badge-n' + (k === 'cart' ? ' green' : '') + '">' + badge + '</span>' : '') + '</button>';
  if (S.role === 'supplier') return t('orders', 'i-doc', 'Заказы', b.newOrders) + t('products', 'i-box', 'Товары') + t('couriers', 'i-truck', 'Доставщики') + (side ? t('invoices', 'i-pdf', 'Накладные') + t('debts', 'i-wallet', 'Долги') + t('report', 'i-chart', 'Отчёт') : '') + t('profile', 'i-user', 'Профиль') +
    (active !== 'products' ? '' : '<button type="button" class="fab" data-fab aria-label="Добавить товар"><svg class="ic"><use href="#i-add"/></svg></button>');
  if (S.role === 'courier') return t('corders', 'i-doc', 'Заказы', b.work) + t('profile', 'i-user', 'Профиль');
  return t('feed', 'i-feed', 'Лента') + t('catalog', 'i-grid', 'Каталог') + t('cart', 'i-cart', 'Корзина', b.cart) + t('sorders', 'i-doc', 'Заказы') + t('profile', 'i-user', 'Профиль');
}
export function renderNav() {
  $$('[data-nav]').forEach(n => {
    n.classList.toggle('five', S.role === 'shop'); n.classList.toggle('four', S.role === 'supplier'); n.classList.toggle('two', S.role === 'courier'); n.classList.remove('three');
    n.innerHTML = S.role ? navHTML(n.closest('.screen').dataset.tab) : '';
  });
  $('#side-tabs').innerHTML = S.role ? navHTML(nav.tab, true).replace(/(<button type="button" class="fab[^>]*>)(<svg[\s\S]*?<\/svg>)/, '$1$2<span>Добавить товар</span>') : '';
  $$('.dot-n[data-ndot]').forEach(d => { d.hidden = !S.unread; });
  syncBanners();
}
// Полоса сверху: компания на проверке или заявка отклонена (тогда — причина и кнопка «Исправить и отправить снова»)
export const working = () => S.co && S.co.status === 'active';
export function syncBanners() {
  const no = !!S.co && S.co.status === 'rejected';
  let t = no ? 'Заявка отклонена' : '';
  if (S.co && S.co.status === 'pending') t = S.role === 'shop' ? 'Компания на проверке Zakup.KG. Каталог и заказы откроются после проверки.'
    : S.role === 'supplier' ? 'Компания на проверке Zakup.KG. Товары и заказы откроются после проверки.' : 'Компания поставщика на проверке Zakup.KG.';
  $$('[data-pending]').forEach(b => {
    b.hidden = !t; b.querySelector('.pend-t').textContent = t;
    const why = b.querySelector('.msg-why'); why.textContent = no ? S.co.block_reason || '' : ''; why.hidden = !why.textContent;
    b.querySelector('[data-reapply]').hidden = !no || S.role === 'courier';
  });
}

// ---------- Фото крупно ----------
$('#lightbox').addEventListener('click', () => { $('#lightbox').hidden = true; });
document.addEventListener('click', e => {
  const z = e.target.closest('[data-zoom]'); if (!z || e.target.closest('[data-back]')) return;
  e.preventDefault(); e.stopPropagation();
  $('#lb-img').innerHTML = '<img alt="" src="' + esc(z.dataset.zoom) + '">'; $('#lb-name').textContent = z.dataset.zname || ''; $('#lightbox').hidden = false;
}, true);

// ---------- Кнопки связи ----------
const HI = encodeURIComponent('Здравствуйте! Пишу по заказу в Zakup.KG');
export function callBtns(phone, who) {
  const d = ph9(phone); if (d.length !== 9) return '';
  return '<span class="so-ct"><a class="c-btn call sm" href="tel:+996' + d + '" aria-label="Позвонить: ' + esc(who) + '" title="' + esc(fmtPhone(phone)) + '"><svg class="ic"><use href="#i-call"/></svg></a>' +
    '<a class="c-btn wa sm" href="https://wa.me/996' + d + '?text=' + HI + '" target="_blank" rel="noopener" aria-label="WhatsApp: ' + esc(who) + '"><svg viewBox="0 0 24 24"><use href="#i-wa"/></svg></a></span>';
}
export const emptyBox = (ic, t) => '<div class="empty"><svg class="ic"><use href="#' + ic + '"/></svg><span>' + esc(t) + '</span></div>';
export const loadingBox = () => '<div class="empty"><span class="small muted">Загружаем…</span></div>';
export const errorBox = ex => '<div class="empty"><svg class="ic"><use href="#i-help"/></svg><span>Не удалось загрузить: ' + esc(errText(ex)) + '</span></div>';
export const moreBtn = (shown, total) => total > shown ? '<button type="button" class="btn ghost more-btn" data-more>Показать ещё (' + shown + ' из ' + total + ')</button>' : '';

// Вид список / блоки, запоминается для каждого экрана
export const view = {};
['orders', 'products', 'feed', 'catalog'].forEach(k => { view[k] = store.get('zk-v-' + k, k === 'catalog' || k === 'feed' ? 'grid' : 'list'); });
export function syncViewSw() {
  $$('.view-btn').forEach(b => {
    const grid = view[b.dataset.view] === 'grid';
    b.innerHTML = '<svg class="ic"><use href="#' + (grid ? 'i-list' : 'i-grid') + '"/></svg>';
    b.setAttribute('aria-label', grid ? 'Показать списком' : 'Показать блоками');
  });
}
$$('.view-btn').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.view; view[k] = view[k] === 'grid' ? 'list' : 'grid'; store.set('zk-v-' + k, view[k]); syncViewSw();
  const f = R['view_' + k]; if (f) f();
}));

// Безопасный HTML документа из админки (без скриптов и обработчиков)
export function safeHTML(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach(n => n.remove());
  doc.querySelectorAll('*').forEach(n => { [...n.attributes].forEach(a => { if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name); }); });
  return doc.body.innerHTML;
}

// Загрузка скриптов по требованию (Excel, PDF)
const libs = {};
export const loadScript = src => libs[src] || (libs[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete libs[src]; no(new Error('нет связи')); }; document.head.appendChild(s); }));
export function download(file) { const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }

// Случайный id записи PocketBase (15 символов a-z0-9) для пакетного заказа
export function newId() { const a = 'abcdefghijklmnopqrstuvwxyz0123456789', b = crypto.getRandomValues(new Uint8Array(15)); return Array.from(b, x => a[x % 36]).join(''); }
