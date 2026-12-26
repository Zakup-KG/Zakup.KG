// Магазин: лента, каталог, карточка товара, корзина, заказы.
import {
  pb, S, R, $, $$, esc, fmt, toast, sheet, closeSheet, go, push, back, nav, renderNav, openTab, errText, act, confirmSheet, working, store,
  items, orderNo, dm, dmy, hm, ago, todayISO, dateValue, supOf, pillOf, rejectText, ORDER_EXPAND, newId,
  TYPE, volText, nameVol, prodPhoto, zimg, emptyBox, loadingBox, errorBox, moreBtn, view, plural, posWord, callBtns, catName, searchFilter, perWord
} from './core.js';
import { qrCard, fillQR, loadSecret, deferTerms, supDeferDays, itemRows, payBlock, invoiceCard, invButtons, prepareInv, hasInvoice } from './common.js';
import { flag } from './auth.js';

const NEW_DAYS = 14;   // «Новинка» — товар добавлен за последние 14 дней
const isNew = p => Date.now() - new Date(String(p.created).replace(' ', 'T')) < NEW_DAYS * 864e5;
const supName = p => (p.expand && p.expand.supplier && p.expand.supplier.name) || '';
const remember = list => list.forEach(p => { S.prod[p.id] = p; });

// ---------- Корзина (хранится в браузере для каждого аккаунта) ----------
// [{ pid, q, urgent }]
let cart = [];
const cartKey = () => 'zk-cart-' + (S.me ? S.me.id : '');
// Оплата заказа: now — сразу при получении, defer — в отсрочку. Последний выбор запоминается.
const payKey = () => 'zk-pay-' + (S.me ? S.me.id : '');
const payMode = () => { try { return localStorage.getItem(payKey()) === 'defer' ? 'defer' : 'now'; } catch (_) { return 'now'; } };
export function loadCart() { try { cart = JSON.parse(store.get(cartKey(), '[]')) || []; } catch (e) { cart = []; } S.badges.cart = cart.length; }
const saveCart = () => { store.set(cartKey(), cart.length ? JSON.stringify(cart) : null); S.badges.cart = cart.length; renderNav(); };
R.loadCart = loadCart;
function addToCart(it) {
  const ex = cart.find(c => c.pid === it.pid);
  if (ex) { ex.q += it.q; ex.urgent = ex.urgent || it.urgent; } else cart.push(it);
  saveCart();
}

// ---------- Отправка заказа без дублей ----------
// Связь может оборваться, когда сервер заказ уже принял, а ответ не дошёл. Поэтому номер записи заказа и его товары
// запоминаем до отправки: { <поставщик>: { id, q: { <товар>: <количество> } } }. Ещё одно нажатие отправляет заказ с тем же
// номером, второй такой сервер не примет, а дошедший находим по номеру и убираем его товары из корзины.
const ORDER_MAX = 499;   // товаров в одном заказе: пакет на сервере — до 500 запросов (миграция 1765600000)
const sendKey = () => 'zk-send-' + (S.me ? S.me.id : '');
const sending = () => { try { return JSON.parse(store.get(sendKey(), '{}')) || {}; } catch (e) { return {}; } };
function setSending(sup, v) { const p = sending(); if (v) p[sup] = v; else delete p[sup]; store.set(sendKey(), Object.keys(p).length ? JSON.stringify(p) : null); }
// true — заказ на сервере, false — его там нет, null — узнать не вышло
async function arrived(sup) {
  const s = sending()[sup]; if (!s) return false;
  try { await pb.collection('orders').getOne(s.id, { fields: 'id' }); } catch (ex) { return ex.status === 404 ? false : null; }
  cart.forEach(c => { c.q -= s.q[c.pid] || 0; });
  cart = cart.filter(c => c.q > 0);
  setSending(sup, null); saveCart();
  return true;
}
// Дошедшие заказы прошлых попыток: их номера записей
async function settleSent() {
  const ids = [], p = sending();
  for (const sup of Object.keys(p)) if (await arrived(sup)) ids.push(p[sup].id);
  return ids;
}
// Товары по номерам записей. Частями: длина условия в запросе ограничена, и большая корзина целиком не помещалась.
async function productsByIds(ids) {
  const parts = [];
  for (let i = 0; i < ids.length; i += 50) parts.push(ids.slice(i, i + 50));
  return (await Promise.all(parts.map(x => pb.collection('products').getFullList({ filter: x.map(id => pb.filter('id = {:id}', { id })).join(' || '), expand: 'supplier' })))).flat();
}

// ---------- Карточка товара в списке ----------
function shopCard(p, grid) {
  const flagNew = isNew(p) ? '<span class="flag new">Новинка</span>' : '';
  const price = '<span class="p-price">' + fmt(p.price) + ' с <small>/ ' + perWord(p) + '</small></span>';
  const sup = '<span class="xs muted">' + esc(supName(p)) + '</span>';
  const inCart = cart.find(c => c.pid === p.id);
  const add = !p.in_stock ? '<span class="pill out" style="font-size:11px">Нет в наличии</span>'
    : inCart ? '<span class="mini-step" aria-label="Количество в корзине"><span role="button" tabindex="0" data-cstep="' + p.id + ':-1" aria-label="Меньше">−</span><b>' + inCart.q + '</b><span role="button" tabindex="0" data-cstep="' + p.id + ':1" aria-label="Больше">+</span></span>'
    : '<span class="add" role="button" tabindex="0" data-quick="' + p.id + '" aria-label="В корзину"><svg class="ic"><use href="#i-add"/></svg></span>';
  const foot = '<span class="card-foot">' + price + add + '</span>', img = zimg(prodPhoto(p), prodPhoto(p, '600x0'), nameVol(p));
  return grid
    ? '<button type="button" class="pcard scard rise" data-item="' + p.id + '">' + flagNew + img + '<span class="grow"><span class="p-name">' + esc(p.name) + '</span><span class="p-vol">' + esc(volText(p)) + '</span>' + sup + '</span>' + foot + '</button>'
    : '<button type="button" class="pcard scard row-card rise" data-item="' + p.id + '"><span class="row" style="gap:12px;align-items:flex-start">' + img + '<span class="grow" style="gap:3px">' + flagNew + '<span class="p-name">' + esc(p.name) + (volText(p) ? ' <span class="p-vol">, ' + esc(volText(p)) + '</span>' : '') + '</span>' + sup + '</span></span>' + foot + '</button>';
}
function cardClick(e) {
  if (e.target.closest('[data-more]')) { const f = R['more_' + e.currentTarget.id]; if (f) f(); return; }
  const q = e.target.closest('[data-quick]');
  if (q) { e.stopPropagation(); const p = S.prod[q.dataset.quick]; addToCart({ pid: p.id, q: 1, urgent: false }); redrawCards(); return; }
  const st = e.target.closest('[data-cstep]');
  if (st) {
    e.stopPropagation();
    const [id, k] = st.dataset.cstep.split(':'), i = cart.findIndex(c => c.pid === id);
    if (i > -1) { cart[i].q += +k; if (cart[i].q < 1) cart.splice(i, 1); }
    saveCart(); redrawCards(); return;
  }
  if (e.target.closest('.mini-step')) return;
  const b = e.target.closest('[data-item]');
  if (b) { openItem(b.dataset.item); push('m-item'); }
}
// Перерисовать карточки без нового запроса (прокрутка не сбивается)
let feedList = [], feedTotal = 0, catList = [], catTotal = 0;
function redrawCards() { if (nav.cur === 'm-feed') drawFeed(); if (nav.cur === 'm-catalog') drawCatalog(); }
// Пусто: товаров правда нет или каталог ещё закрыт, потому что компания на проверке
const noGoods = () => (working() ? emptyBox('i-search', 'Ничего не найдено') : emptyBox('i-lock', 'Каталог откроется, когда Zakup.KG проверит вашу компанию'));
const VISIBLE = 'in_stock = true && hidden = false && archived = false';

// ---------- Лента ----------
const FEED_F = [['all', 'Все'], ['new', 'Новинки']];
let feedF = 'all', feedPage = 1;
async function renderFeed(keep) {
  if (!keep) feedPage = 1;
  $('#f-filter').innerHTML = FEED_F.map(([k, t]) => '<button type="button" class="chip' + (k === feedF ? ' on' : '') + '" data-ff="' + k + '">' + t + '</button>').join('');
  const q = ($('#f-search').value || '').trim(), f = [VISIBLE];
  if (q) f.push(searchFilter(q));
  else if (feedF === 'new') f.push(pb.filter('created >= {:d}', { d: new Date(Date.now() - NEW_DAYS * 864e5) }));
  $('#f-title').textContent = q ? 'Поиск' : feedF === 'new' ? 'Новинки' : 'Свежие товары';
  try {
    const r = await pb.collection('products').getList(1, feedPage * 40, { filter: f.join(' && '), sort: '-created', expand: 'supplier' });
    feedList = r.items; feedTotal = r.totalItems; remember(feedList);
    if (q) $('#f-title').textContent = 'Найдено: ' + feedTotal;
    drawFeed();
  } catch (ex) { if (ex.status !== 401) $('#f-list').innerHTML = errorBox(ex); }
}
function drawFeed() {
  const box = $('#f-list'); box.className = 'plist' + (view.feed === 'grid' ? ' grid' : '');
  box.innerHTML = feedList.length ? feedList.map(p => shopCard(p, view.feed === 'grid')).join('') + moreBtn(feedList.length, feedTotal) : noGoods();
}
R.tab_feed = () => renderFeed();
R.view_feed = drawFeed;
R['more_f-list'] = () => { feedPage++; renderFeed(true); };
$('#f-filter').addEventListener('click', e => { const b = e.target.closest('[data-ff]'); if (b) { feedF = b.dataset.ff; $('#f-search').value = ''; renderFeed(); } });
$('#f-search').addEventListener('input', (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => renderFeed(), 250); }; })());
$('#f-list').addEventListener('click', cardClick);

// ---------- Каталог ----------
let cat = '', catPage = 1, catCounts = {};
async function renderCatalog(keep) {
  if (!keep) catPage = 1;
  const q = ($('#c-search').value || '').trim(), f = [VISIBLE];
  if (cat) f.push(pb.filter('category = {:c}', { c: cat }));
  if (q) f.push(searchFilter(q));
  try {
    const [r] = await Promise.all([
      pb.collection('products').getList(1, catPage * 40, { filter: f.join(' && '), sort: 'name,price', expand: 'supplier' }),
      keep ? null : pb.send('/api/zakup/catalog-counts', {}).then(x => { catCounts = { '': x.total }; S.cats.forEach(c => { catCounts[c.id] = x.counts[c.id] || 0; }); }).catch(() => {})
    ]);
    catList = r.items; catTotal = r.totalItems; remember(catList);
    drawCatalog();
  } catch (ex) { if (ex.status !== 401) $('#c-list').innerHTML = errorBox(ex); }
}
function drawCatalog() {
  $('#c-cats').innerHTML = [{ id: '', name: 'Все' }].concat(S.cats).map(c => '<button type="button" class="chip' + (c.id === cat ? ' on' : '') + '" data-cat="' + c.id + '">' + esc(c.name) + (catCounts[c.id] != null ? '<span class="cnt">' + catCounts[c.id] + '</span>' : '') + '</button>').join('');
  const box = $('#c-list'); box.className = 'plist' + (view.catalog === 'grid' ? ' grid' : '');
  box.innerHTML = catList.length ? catList.map(p => shopCard(p, view.catalog === 'grid')).join('') + moreBtn(catList.length, catTotal) : noGoods();
}
R.tab_catalog = () => renderCatalog();
R.view_catalog = drawCatalog;
R['more_c-list'] = () => { catPage++; renderCatalog(true); };
$('#c-cats').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; renderCatalog(true); } });
$('#c-search').addEventListener('input', (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => renderCatalog(true), 250); }; })());
$('#c-list').addEventListener('click', cardClick);

// ---------- Подробнее о товаре ----------
let it = null;
function openItem(id, cartIdx) {
  const p = S.prod[id], c = cartIdx != null ? cart[cartIdx] : null;
  it = { p, q: c ? c.q : 1, urgent: c ? !!c.urgent : false, cartIdx: c ? cartIdx : null };
  const big = prodPhoto(p, '600x0');
  $('#it-img').src = big || ''; $('#it-img').hidden = !big; $('#it-img').dataset.zoom = big; $('#it-img').dataset.zname = nameVol(p);
  $('#it-name').textContent = nameVol(p);
  $('#it-sup').textContent = supName(p);
  $('#it-price').innerHTML = fmt(p.price) + ' с <small>' + TYPE[p.pack_type].per + '</small>';
  $('#it-avail').innerHTML = p.in_stock ? '' : '<span class="pill out">Нет в наличии</span>';
  $('#it-desc').textContent = p.description || 'Поставщик пока не добавил описание.';
  $('#it-desc-box').open = false;
  $('#it-props').innerHTML = [['Штрихкод', p.barcode || '—'], ['Категория', catName(p.category) || '—'], ['Тип фасовки', TYPE[p.pack_type].name], ['Кол-во в упак.', TYPE[p.pack_type].packL ? (p.pack_qty || '—') + ' шт' : '—'], ['Обмен и возврат', p.returnable ? 'Возможен' : 'Нет']]
    .map(([k, v]) => '<div class="kv"><span>' + k + '</span><span>' + esc(v) + '</span></div>').join('');
  $('#it-unit').textContent = 'в ' + TYPE[p.pack_type].inU;
  $('#it-add').textContent = it.cartIdx != null ? 'Обновить в корзине' : 'В корзину';
  renderItem();
}
function renderItem() {
  const p = it.p;
  if (!flag('urgent_orders')) it.urgent = false;
  $('#it-urgent-box').hidden = !flag('urgent_orders');
  $('#it-urgent').checked = it.urgent; $('#it-urgent-box').classList.toggle('on', it.urgent);
  $('#it-q').value = it.q; $('#it-minus').disabled = it.q <= 1;
  $('#it-total').textContent = fmt(p.price * it.q) + ' с';
  $('#it-add').disabled = !p.in_stock;
}
$('#it-urgent').addEventListener('change', e => { it.urgent = e.target.checked; renderItem(); });
$('#it-minus').addEventListener('click', () => { if (it.q > 1) { it.q--; renderItem(); } });
$('#it-plus').addEventListener('click', () => { it.q++; renderItem(); });
$('#it-q').addEventListener('change', e => { it.q = Math.max(1, parseInt(e.target.value, 10) || 1); renderItem(); });
$('#it-add').addEventListener('click', () => {
  if (it.cartIdx != null) { Object.assign(cart[it.cartIdx], { q: it.q, urgent: it.urgent }); saveCart(); renderCart(); }
  else { addToCart({ pid: it.p.id, q: it.q, urgent: it.urgent }); }
  redrawCards(); back();
});

// ---------- Корзина ----------
async function renderCart() {
  const body = $('#cart-body');
  // Обновить цены и наличие: товар мог закончиться или подорожать
  const need = cart.map(c => c.pid);
  if (need.length) {
    try {
      const fresh = await productsByIds(need);
      need.forEach(id => { if (!fresh.find(p => p.id === id)) S.prod[id] = Object.assign({}, S.prod[id] || { id, name: 'Товар', pack_type: 'piece', price: 0 }, { in_stock: false, gone: true }); });
      remember(fresh);
    } catch (ex) { if (ex.status === 401) return; }
  }
  $('#cart-clear').hidden = !cart.length; $('#cart-bar').hidden = !cart.length;
  if (!cart.length) {
    body.innerHTML = '<div class="empty" style="padding-top:60px"><svg class="ic"><use href="#i-cart"/></svg><span>Корзина пуста</span><button type="button" class="btn" data-tabgo="catalog" style="margin-top:6px">Перейти в каталог</button></div>';
    renderNav(); return;
  }
  const ok = c => { const p = S.prod[c.pid]; return p && p.in_stock && !p.gone; };
  const warn = !flag('accept_orders') ? '<div class="banner-off"><svg class="ic"><use href="#i-help"/></svg>Zakup.KG временно остановил приём заказов. Корзина сохранится.</div>'
    : !working() ? '<div class="banner-off"><svg class="ic"><use href="#i-help"/></svg>Заказы можно отправлять после проверки компании. Корзина сохранится.</div>' : '';
  body.innerHTML = warn + '<div class="card" style="gap:12px;padding:12px 14px">' + cart.map((c, i) => {
    const p = S.prod[c.pid] || { name: 'Товар', price: 0, pack_type: 'piece' }, off = !ok(c);
    return (i ? '<div class="divider"></div>' : '') + '<div class="cart-row' + (off ? ' off' : '') + '"><button type="button" class="cart-open" data-copen="' + i + '">' + zimg(prodPhoto(p), prodPhoto(p, '600x0'), nameVol(p), 'sm') +
      '<span class="grow" style="gap:2px"><span class="bold" style="font-size:14px">' + esc(p.name) + (volText(p) ? ', ' + esc(volText(p)) : '') + '</span>' +
      '<span class="xs muted">' + esc(supName(p)) + '</span>' + (off ? '<span class="small bold" style="color:var(--red)">Нет в наличии, не попадёт в заказ</span>' : '<span class="small bold">' + fmt(p.price) + ' с × ' + c.q + ' ' + TYPE[p.pack_type].unit + ' = ' + fmt(p.price * c.q) + ' с</span>') + '</span></button>' +
      '<span class="cart-ctl">' + (flag('urgent_orders') && !off ? '<label class="urg-mini' + (c.urgent ? ' on' : '') + '"><svg class="ic"><use href="#i-fire"/></svg>СРОЧНО<input type="checkbox" data-curg="' + i + '"' + (c.urgent ? ' checked' : '') + ' aria-label="Срочно"></label>' : '') +
      (off ? '' : '<span class="stepper sm"><button type="button" data-cq="' + i + ':-1" aria-label="Меньше"' + (c.q > 1 ? '' : ' disabled') + '>−</button><input class="qin" type="number" min="1" value="' + c.q + '" data-cin="' + i + '" aria-label="Количество"><button type="button" data-cq="' + i + ':1" aria-label="Больше">+</button></span>') +
      '<button type="button" class="eye" data-cdel="' + i + '" aria-label="Удалить"><svg class="ic"><use href="#i-trash"/></svg></button></span></div>';
  }).join('') + '</div>' + payCard();
  const live = cart.filter(ok), total = live.reduce((s, c) => s + S.prod[c.pid].price * c.q, 0);
  const nSup = new Set(live.map(c => S.prod[c.pid].supplier)).size;
  $('#cart-total').textContent = fmt(total) + ' с';
  $('#cart-send').textContent = nSup > 1 ? 'Оформить ' + nSup + ' ' + plural(nSup, 'заказ', 'заказа', 'заказов') : 'Оформить заказ';
  $('#cart-send').disabled = !flag('accept_orders') || !working() || !live.length;
  renderNav();
}
R.tab_cart = async () => {
  if (Object.keys(sending()).length && (await settleSent()).length) toast('Заказ уже отправлен, он в разделе «Заказы»');
  return renderCart();
};
// Выбор оплаты под списком: сразу или в отсрочку. Срок отсрочки у каждого поставщика свой.
function deferCartText() {
  const sups = {};
  cart.forEach(c => { const p = S.prod[c.pid]; if (p && p.in_stock && !p.gone) { const co = (p.expand && p.expand.supplier) || {}; sups[p.supplier] = { name: co.name || 'Поставщик', days: supDeferDays(co) }; } });
  const list = Object.values(sups), days = new Set(list.map(x => x.days));
  if (days.size <= 1) return deferTerms(list.length ? list[0].days : supDeferDays());
  return 'Отсрочка с доставки: ' + list.map(x => esc(x.name) + ' — ' + x.days + ' дн.').join('; ') + '. Долг можно погасить досрочно.';
}
function payCard() {
  const m = payMode();
  return '<div class="card" style="gap:10px;padding:12px 14px"><span class="bold">Оплата</span>' +
    '<div class="seg" role="radiogroup" aria-label="Оплата"><button type="button" role="radio" data-paym="now" class="' + (m === 'now' ? 'on' : '') + '" aria-checked="' + (m === 'now') + '">Сразу</button><button type="button" role="radio" data-paym="defer" class="' + (m === 'defer' ? 'on' : '') + '" aria-checked="' + (m === 'defer') + '">В отсрочку</button></div>' +
    '<span class="xs muted">' + (m === 'now' ? 'Оплата при получении заказа' : deferCartText()) + '</span></div>';
}
$('#cart-body').addEventListener('change', e => {
  const u = e.target.closest('[data-curg]'); if (u) { cart[+u.dataset.curg].urgent = u.checked; saveCart(); renderCart(); return; }
  const i = e.target.closest('[data-cin]'); if (i) { cart[+i.dataset.cin].q = Math.max(1, parseInt(i.value, 10) || 1); saveCart(); renderCart(); }
});
$('#cart-body').addEventListener('click', e => {
  const pm = e.target.closest('[data-paym]'); if (pm) { try { localStorage.setItem(payKey(), pm.dataset.paym); } catch (_) {} renderCart(); return; }
  const s = e.target.closest('[data-cq]'), d = e.target.closest('[data-cdel]'), o = e.target.closest('[data-copen]');
  if (s) { const [i, k] = s.dataset.cq.split(':'); cart[+i].q = Math.max(1, cart[+i].q + +k); saveCart(); renderCart(); }
  else if (d) { cart.splice(+d.dataset.cdel, 1); saveCart(); renderCart(); }
  else if (o && !e.target.closest('[data-zoom]')) { const i = +o.dataset.copen, p = S.prod[cart[i].pid]; if (p && !p.gone) { openItem(cart[i].pid, i); push('m-item'); } }
});
$('#cart-clear').addEventListener('click', () => confirmSheet('Очистить корзину?', '', 'Очистить', 'danger', () => { cart = []; saveCart(); renderCart(); }));
// Отправка: один заказ на каждого поставщика, заказ и его строки — одним пакетом (всё или ничего)
$('#cart-send').addEventListener('click', async () => {
  if (!flag('accept_orders')) { toast('Приём заказов временно остановлен'); return; }
  const btn = $('#cart-send'); btn.disabled = true;
  const made = await settleSent(), failed = [], groups = {};
  cart.forEach(c => { const p = S.prod[c.pid]; if (p && p.in_stock && !p.gone) (groups[p.supplier] = groups[p.supplier] || []).push(c); });
  for (const sup of Object.keys(groups)) {
    const rows = groups[sup], urgent = flag('urgent_orders') && rows.some(c => c.urgent), id = (sending()[sup] || {}).id || newId();
    const name = (S.prod[rows[0].pid].expand && S.prod[rows[0].pid].expand.supplier ? S.prod[rows[0].pid].expand.supplier.name : 'поставщик') + ': ';
    if (rows.length > ORDER_MAX) { failed.push(name + 'в одном заказе не больше 499 товаров, отправьте его частями'); continue; }
    setSending(sup, { id, q: Object.fromEntries(rows.map(c => [c.pid, c.q])) });
    try {
      const b = pb.createBatch();
      b.collection('orders').create({ id, shop: S.co.id, supplier: sup, urgent, payment: payMode(), wanted_date: urgent ? dateValue(todayISO()) : '' });
      rows.forEach(c => b.collection('order_items').create({ order: id, product: c.pid, qty: c.q }));
      await b.send();
      made.push(id);
      cart = cart.filter(c => !rows.includes(c));
      setSending(sup, null);
    } catch (ex) {
      if (ex.status === 401) return;
      // Ответа нет — даём связи секунду и спрашиваем, дошёл ли заказ
      if (!ex.status) await new Promise(r => setTimeout(r, 1000));
      const there = await arrived(sup);
      if (there) { made.push(id); continue; }
      // Сервер отказал (цена, наличие): заказа нет, в следующий раз — новый номер
      if (there === false && ex.status >= 400 && ex.status < 500) setSending(sup, null);
      failed.push(name + errText(ex));
    }
  }
  saveCart();
  if (failed.length) toast('Не отправлено: ' + failed.join('; '), true);
  if (made.length) {
    let nums = [];
    try { nums = (await pb.collection('orders').getFullList({ filter: made.map(id => pb.filter('id = {:id}', { id })).join(' || '), fields: 'number' })).map(o => orderNo(o.number)); } catch (_) {}
    if (!failed.length) toast(made.length === 1 ? 'Заказ № ' + (nums[0] || '') + ' отправлен' : 'Отправлено заказов: ' + made.length + ' (по поставщикам)');
    soFilter = 'sent'; openTab('sorders');
  } else { btn.disabled = false; renderCart(); }
});

// ---------- Заказы магазина ----------
const SO_F = [['sent', 'Запросы', "status = 'new'"], ['acc', 'Принят / Отказ', "(status = 'in_work' || status = 'rejected')"], ['done', 'Доставлено', "status = 'delivered'"]];
let soFilter = 'acc', soPage = 1;
// Линия статусов: путь заказа от отправки до доставки (или отказа)
function lineup(o) {
  const r = o.status === 'rejected' ? rejectText(o) : null;
  const steps = r
    ? [['Отправлен', ago(o.created), 1], r.shop ? ['Отменён', 'вами', 1, 'bad'] : ['Отказ', r.text, 1, 'bad']]
    : [['Отправлен', ago(o.created), 1], ['Принят', o.status !== 'new' ? 'поставка ' + dm(o.delivery_date) : 'ждём', o.status !== 'new'], ['Доставлен', o.status === 'delivered' ? dm(o.delivered_at) + ' ' + hm(o.delivered_at) : '', o.status === 'delivered']];
  return '<div class="lineup' + (r ? ' two' : '') + '">' + steps.map(([t, sub, done, bad], i) =>
    '<div class="lu' + (done ? ' done' : '') + (bad ? ' bad' : '') + (done && (!steps[i + 1] || !steps[i + 1][2]) ? ' cur' : '') + '"><span class="lu-dot">' + (done ? '<svg class="ic"><use href="#' + (bad ? 'i-x' : 'i-check') + '"/></svg>' : '') + '</span>' +
    '<b>' + t + '</b><span>' + esc(sub || '') + '</span></div>').join('') + '</div>';
}
const soHead = o => { const s = supOf(o); return '<div class="between" style="align-items:flex-start;gap:10px"><span class="grow" style="gap:2px"><span style="font-size:17px;font-weight:800">' + esc(s.name || '') + '</span>' +
  '<span class="so-num"><span class="xs muted">Заказ № ' + orderNo(o.number) + '</span><b>' + fmt(o.total) + ' с</b>' + (o.urgent && o.status === 'new' ? '<span class="u-mark">СРОЧНО</span>' : '') + '</span></span>' + callBtns(s.phone, s.name) + '</div>' + lineup(o); };
async function renderShopOrders(keep) {
  if (!keep) soPage = 1;
  try {
    const [counts, r] = await Promise.all([
      Promise.all(SO_F.map(f => pb.collection('orders').getList(1, 1, { filter: f[2], fields: 'id' }).then(x => x.totalItems))),
      pb.collection('orders').getList(1, soPage * 30, { filter: SO_F.find(f => f[0] === soFilter)[2], sort: '-created', expand: 'supplier,reject_reason' })
    ]);
    $('#so-filter').innerHTML = SO_F.map(([k, t], i) => '<button type="button" class="chip' + (k === soFilter ? ' on' : '') + '" data-sof="' + k + '" role="tab" aria-selected="' + (k === soFilter) + '">' + t + '<span class="cnt">' + counts[i] + '</span></button>').join('');
    $('#so-list').innerHTML = r.items.length ? r.items.map(o => '<div class="card so-card rise' + (o.status === 'rejected' ? ' rej' : '') + '" role="button" tabindex="0" data-so="' + o.id + '">' + soHead(o) + '</div>').join('') + moreBtn(r.items.length, r.totalItems)
      : emptyBox('i-doc', ({ sent: 'Нет отправленных запросов', acc: 'Нет принятых или отклонённых заказов', done: 'Пока нет доставленных заказов' })[soFilter]);
  } catch (ex) { if (ex.status !== 401) $('#so-list').innerHTML = errorBox(ex); }
  renderNav();
}
R.tab_sorders = () => renderShopOrders();
$('#so-filter').addEventListener('click', e => { const b = e.target.closest('[data-sof]'); if (b) { soFilter = b.dataset.sof; renderShopOrders(); } });
$('#so-list').addEventListener('click', e => {
  if (e.target.closest('a')) return;   // звонок / WhatsApp
  if (e.target.closest('[data-more]')) { soPage++; renderShopOrders(true); return; }
  const c = e.target.closest('[data-so]'); if (c) openShopOrder(c.dataset.so);
});
let curSO = null;
const openFolds = new Set();
async function openShopOrder(id, noPush) {
  try { curSO = await pb.collection('orders').getOne(id, { expand: ORDER_EXPAND }); } catch (ex) { toast(errText(ex), true); return; }
  // Код для QR доставки — только у заказа в работе
  curSO.secret = curSO.status === 'in_work' && flag('qr_delivery') ? await loadSecret(curSO) : '';
  renderShopOrder();
  if (!noPush && nav.cur !== 'm-order') push('m-order');
}
R.openShopOrder = openShopOrder;
function renderShopOrder() {
  const o = curSO;
  $('#mo-title').textContent = 'Заказ № ' + orderNo(o.number);
  let h = '<div class="card rise so-card' + (o.status === 'rejected' ? ' rej' : '') + '">' + soHead(o) + '</div>';
  if (o.status === 'rejected') { const r = rejectText(o); h += '<div class="info-line red rise"><svg class="ic"><use href="#i-x"/></svg>' + (r.shop ? 'Вы отменили этот заказ' : r.admin ? 'Заказ отменён Zakup.KG: ' : 'Поставщик отклонил заказ: ') + esc(r.text) + '</div>'; }
  if (o.status === 'in_work' && o.courier_name) h += '<div class="info-line rise"><svg class="ic"><use href="#i-truck"/></svg>Доставит ' + esc(o.courier_name) + ', поставка ' + dmy(o.delivery_date) + '</div>';
  h += '<div class="card rise" style="gap:10px"><div class="between"><span class="bold" style="font-size:16px">Товары</span><span class="xs muted">' + posWord(items(o).length) + '</span></div>' + itemRows(o) +
    '<div class="divider"></div><div class="total-row"><span class="bold">Итого</span><span class="price">' + fmt(o.total) + ' с</span></div>' + payBlock(o) + '</div>';
  // Доставка по QR: магазин показывает код доставщику, когда тот привёз заказ
  if (o.status === 'in_work' && flag('qr_delivery')) h += qrCard(o, o.secret);
  if (items(o).some(l => l.product)) h += '<button type="button" class="btn lg rise" data-reorder><svg class="ic"><use href="#i-cart"/></svg>Повторить заказ</button>';
  // Пока поставщик не принял, магазин может передумать
  if (o.status === 'new') h += '<button type="button" class="btn lg ghost rise" style="color:var(--red)" data-ocancel>Отменить заказ</button>';
  if (hasInvoice(o)) h += '<div class="card rise" style="padding:4px 16px"><details class="fold first" data-fold="' + o.id + '"' + (openFolds.has(o.id) ? ' open' : '') + '><summary><svg class="ic"><use href="#i-pdf"/></svg>Накладная<svg class="ic chev2"><use href="#i-down"/></svg></summary><div class="fold-in">' +
    invoiceCard(o) + invButtons() + '</div></details></div>';
  $('#mo-body').innerHTML = h;
  if (hasInvoice(o)) prepareInv($('#mo-body .inv'), o);
  fillQR($('#mo-body'));
}
// Повторить заказ: все товары заказа падают в корзину, магазин сам убирает лишнее или меняет количество
$('#mo-body').addEventListener('click', e => {
  if (!e.target.closest('[data-reorder]') || !curSO) return;
  const rows = items(curSO).filter(l => l.product);
  rows.forEach(l => addToCart({ pid: l.product, q: +l.qty || 1, urgent: false }));
  toast('Товары заказа в корзине. Уберите лишнее или измените количество');
  openTab('cart');
});
$('#mo-body').addEventListener('click', e => {
  if (!e.target.closest('[data-ocancel]') || !curSO) return;
  const id = curSO.id, n = orderNo(curSO.number);
  confirmSheet('Отменить заказ № ' + n + '?', 'Поставщик получит уведомление. Вернуть отменённый заказ нельзя, но его можно повторить.', 'Да, отменить', 'danger', async () => {
    const ok = await act(() => pb.send('/api/zakup/orders/' + id + '/cancel', { method: 'POST' }), 'Заказ № ' + n + ' отменён');
    openShopOrder(id, true);
    return ok;
  });
});
$('#mo-body').addEventListener('toggle', e => {
  const d = e.target.closest && e.target.closest('details[data-fold]'); if (!d) return;
  if (d.open) openFolds.add(d.dataset.fold); else openFolds.delete(d.dataset.fold);
}, true);

// Живые обновления
R.shopLive = col => {
  if (col !== 'orders') return;
  if (nav.cur === 'm-orders') renderShopOrders(true);
  else if (nav.cur === 'm-order' && curSO) openShopOrder(curSO.id, true);
};
