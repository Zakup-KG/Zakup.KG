// Поставщик: заказы, товары, доставщики, отчёт.
import {
  pb, S, R, $, $$, esc, fmt, toast, sheet, closeSheet, go, push, back, nav, renderNav, openTab, errText, act, confirmSheet, working,
  items, orderNo, dm, dmy, hm, ago, dLong, todayISO, addDays, dateValue, isoOf, dayDiff, dayWord, shopOf, pillOf, rejectText, ORDER_EXPAND,
  TYPE, VOL_U, volText, nameVol, prodPhoto, photoURL, zimg, emptyBox, loadingBox, errorBox, moreBtn, view, plural, posWord,
  fmtPhone, ph9, phoneMask, fullPhone, initials, shortName, callBtns, loadScript, catName
} from './core.js';
import { itemRows, liveItems, liveSum, payBlock, togglePay, invoiceBlock, prepareInv, hasInvoice } from './common.js';

// =====================================================================
//                               ЗАКАЗЫ
// =====================================================================
const FILTERS = [['new', 'Новые', "status = 'new'"], ['work', 'В работе', "status = 'in_work'"], ['done', 'Завершённые', "(status = 'delivered' || status = 'rejected')"]];
const SORT = { new: '-urgent,created', work: 'delivery_date,created', done: '-updated' };
let oFilter = 'new', oPage = 1, oList = [], oTotal = 0;
async function renderOrders(keep) {
  const box = $('#o-list');
  if (!keep) { oPage = 1; }
  try {
    const [counts, res] = await Promise.all([
      Promise.all(FILTERS.map(f => pb.collection('orders').getList(1, 1, { filter: f[2], fields: 'id' }).then(r => r.totalItems))),
      pb.collection('orders').getList(1, oPage * 30, { filter: FILTERS.find(f => f[0] === oFilter)[2], sort: SORT[oFilter], expand: 'shop,order_items_via_order' })
    ]);
    S.badges.newOrders = counts[0]; renderNav();
    $('#o-filter').innerHTML = FILTERS.map(([k, t], i) => '<button type="button" class="chip' + (k === oFilter ? ' on' : '') + '" data-of="' + k + '" role="tab" aria-selected="' + (k === oFilter) + '">' + t + '<span class="cnt">' + counts[i] + '</span></button>').join('');
    oList = res.items; oTotal = res.totalItems;
    box.className = 'olist' + (view.orders === 'grid' ? ' grid' : '');
    box.innerHTML = oList.length ? oList.map(o => {
      const s = shopOf(o), cls = o.status === 'new' ? (o.urgent ? ' is-urgent' : ' is-new') : '';
      return '<button type="button" class="ocard oc2 rise' + cls + '" data-order="' + o.id + '"><span class="oc-top"><span class="oc-n">№ ' + orderNo(o.number) + '</span>' + pillOf(o) + '</span>' +
        '<span class="o-name">' + esc(s.name || '') + '</span>' +
        '<span class="oc-meta"><span class="muted">' + posWord(items(o).length) + ', ' + ago(o.created) + (o.payment === 'defer' ? ', в отсрочку' : '') + '</span><span class="o-sum">' + fmt(o.total) + ' с</span></span>' +
        (o.status === 'in_work' ? (o.courier ? '<span class="o-cour"><svg class="ic"><use href="#i-truck"/></svg>' + esc(shortName(o.courier_name)) + '</span>' : '<span class="o-cour none"><svg class="ic"><use href="#i-truck"/></svg>Доставщик не назначен</span>') : '') +
        '</button>';
    }).join('') + moreBtn(oList.length, oTotal) : emptyBox('i-doc', oFilter === 'new' ? 'Новых заказов нет' : oFilter === 'work' ? 'Нет заказов в работе' : 'Пока нет завершённых заказов');
  } catch (ex) { if (ex.status !== 401) box.innerHTML = errorBox(ex); }
}
R.tab_orders = () => renderOrders();
R.view_orders = () => renderOrders(true);
$('#o-filter').addEventListener('click', e => { const b = e.target.closest('[data-of]'); if (b) { oFilter = b.dataset.of; renderOrders(); } });
$('#o-list').addEventListener('click', e => {
  if (e.target.closest('[data-more]')) { oPage++; renderOrders(true); return; }
  const b = e.target.closest('[data-order]'); if (b) openOrder(b.dataset.order);
});

// ---------- Заказ поставщика ----------
let curOrder = null, pickDay = null, pickCourier = null;
const out = new Set();   // строки, которых нет в наличии (уберутся при принятии)
async function loadCouriers() {
  S.couriers = await pb.collection('users').getFullList({ filter: "role = 'courier'", sort: 'name' });
  return S.couriers;
}
export async function openOrder(id, noPush) {
  try {
    const o = await pb.collection('orders').getOne(id, { expand: ORDER_EXPAND });
    if (!curOrder || curOrder.id !== o.id) { out.clear(); pickDay = o.status === 'new' && o.urgent ? 0 : null; pickCourier = o.courier || null; }
    curOrder = o;
    if (!S.couriers.length) await loadCouriers().catch(() => {});
    renderOrder();
    if (!noPush && nav.cur !== 's-order') push('s-order');
  } catch (ex) { toast(errText(ex), true); }
}
R.openSupplierOrder = openOrder;
const courierById = id => S.couriers.find(c => c.id === id);
function courierBlock(o, title, edit) {
  const id = o.status === 'new' ? pickCourier : o.courier, c = courierById(id);
  const name = c ? c.name : (id ? o.courier_name : '');
  return '<div class="card rise" style="gap:10px"><span class="bold" style="font-size:16px">' + title + '</span>' +
    (name ? '<div class="cour-card"><span class="cr-av">' + esc(initials(name)) + '</span><span class="grow" style="gap:2px"><b>' + esc(name) + '</b><span class="small muted">' + (c ? fmtPhone(c.phone) : '') + '</span></span>' + (edit ? '<button type="button" class="linkbtn" data-assign>Изменить</button>' : '') + '</div>'
      : edit ? '<button type="button" class="btn lg ghost" data-assign><svg class="ic"><use href="#i-truck"/></svg>Выбрать доставщика</button>' : '<span class="muted">Не указан</span>') + '</div>';
}
const DAYS = [['Сегодня', 0], ['Завтра', 1], ['Послезавтра', 2]];
function renderOrder() {
  const o = curOrder, s = shopOf(o), bar = $('#od-bar');
  $('#od-title').textContent = 'Заказ № ' + orderNo(o.number); $('#od-pill').innerHTML = pillOf(o);
  let h = '';
  if (o.status === 'new' && o.urgent) h += '<div class="urgent-bar rise"><svg class="ic"><use href="#i-fire"/></svg><span class="grow"><b>СРОЧНО</b><span class="small" style="opacity:.9">Магазин просит привезти ' + (o.wanted_date ? (dayWord(dayDiff(o.wanted_date)) || '') + ' ' + dmy(o.wanted_date) : 'сегодня') + '</span></span></div>';
  h += '<div class="card rise"><div class="between" style="align-items:flex-start;gap:10px"><div class="grow" style="gap:3px"><span style="font-size:18px;font-weight:800">' + esc(s.name || '') + '</span><span class="small muted">' + esc(s.address || '') + '</span><span class="xs muted">' + ago(o.created) + '</span></div>' + callBtns(s.phone, s.name) + '</div></div>';
  h += '<div class="card rise" style="gap:10px"><div class="between"><span class="bold" style="font-size:16px">Товары</span><span class="xs muted">' + posWord(liveItems(o, out).length) + '</span></div>' + itemRows(o, o.status === 'new', out) +
    '<div class="divider"></div><div class="total-row"><span class="bold" style="font-size:15px">Итого</span><span class="price">' + fmt(o.status === 'new' ? liveSum(o, out) : o.total) + ' с</span></div>' +
    payBlock(o, true) + '</div>';
  if (o.status === 'new') {
    if (o.urgent) {
      const k = o.wanted_date ? Math.max(0, dayDiff(o.wanted_date)) : 0;
      pickDay = k;
      h += '<div class="card rise" style="gap:10px"><span class="bold" style="font-size:16px">Дата поставки</span>' +
        '<div class="dates one"><button type="button" class="date-opt urgent on" role="radio" aria-checked="true"><b>' + ((DAYS.find(x => x[1] === k) || [dmy(o.wanted_date)])[0]) + '</b><span>' + dLong(addDays(todayISO(), k)) + '</span></button></div></div>';
    } else {
      h += '<div class="card rise" style="gap:10px"><span class="bold" style="font-size:16px">Дата поставки</span><div class="dates" role="radiogroup" aria-label="Дата поставки">' +
        DAYS.map(([t, k]) => '<button type="button" class="date-opt' + (pickDay === k ? ' on' : '') + '" data-day="' + k + '" role="radio" aria-checked="' + (pickDay === k) + '"><b>' + t + '</b><span>' + dLong(addDays(todayISO(), k)) + '</span></button>').join('') + '</div></div>';
    }
    h += courierBlock(o, 'Доставщик', true);
    if (s.status === 'blocked') h = '<div class="banner-off rise"><svg class="ic"><use href="#i-lock"/></svg>Магазин заблокирован Zakup.KG, принять заказ нельзя</div>' + h;
    const ready = working() && pickDay != null && pickCourier && liveItems(o, out).length > 0;
    bar.innerHTML = '<div class="bar-row"><button type="button" class="btn lg ghost" id="od-reject"' + (working() ? '' : ' disabled') + '>Отклонить</button><button type="button" class="btn lg" id="od-accept"' + (ready ? '' : ' disabled') + '>' + (pickDay == null ? 'Принять заказ' : 'Принять на ' + dm(dateValue(addDays(todayISO(), pickDay)))) + '</button></div>';
    bar.hidden = false;
  } else if (o.status === 'in_work') {
    const k = dayDiff(o.delivery_date);
    h += '<div class="info-line rise"><svg class="ic"><use href="#i-cal"/></svg>Поставка ' + (dayWord(k) ? dayWord(k) + ', ' : '') + dmy(o.delivery_date) + '</div>' + courierBlock(o, 'Доставщик', true) + invoiceBlock(o);
    if (o.courier) { bar.hidden = true; bar.innerHTML = ''; }
    else { bar.innerHTML = '<button type="button" class="btn lg" data-assign><svg class="ic"><use href="#i-truck"/></svg>Назначить доставщика</button>'; bar.hidden = false; }
  } else if (o.status === 'rejected') {
    const r = rejectText(o);
    h += '<div class="info-line red rise"><svg class="ic"><use href="#i-x"/></svg>' + (r.admin ? 'Отменён Zakup.KG: ' : 'Отклонён: ') + esc(r.text) + '</div>';
    bar.hidden = true; bar.innerHTML = '';
  } else {
    h += '<div class="info-line grey rise"><svg class="ic"><use href="#i-check"/></svg>Доставлено ' + dmy(o.delivered_at) + ' в ' + hm(o.delivered_at) + '</div>' + courierBlock(o, 'Доставил', false) + invoiceBlock(o);
    bar.hidden = true; bar.innerHTML = '';
  }
  $('#od-body').innerHTML = h;
  if (hasInvoice(o)) prepareInv($('#od-body .inv'), o);
}
$('#od-body').addEventListener('click', async e => {
  const ox = e.target.closest('[data-out]');
  if (ox) { const id = ox.dataset.out; if (out.has(id)) out.delete(id); else out.add(id); if (!liveItems(curOrder, out).length) toast('Если нет ничего, отклоните заказ'); renderOrder(); return; }
  const pay = e.target.closest('[data-pay]');
  if (pay) { if (await togglePay(curOrder)) openOrder(curOrder.id, true); return; }
  const d = e.target.closest('[data-day]');
  if (d) { pickDay = +d.dataset.day; renderOrder(); return; }
  if (e.target.closest('[data-assign]')) openAssign(curOrder);
});
$('#od-bar').addEventListener('click', async e => {
  if (e.target.closest('#od-reject')) { openReject(); return; }
  if (e.target.closest('[data-assign]')) { openAssign(curOrder); return; }
  const acc = e.target.closest('#od-accept');
  if (!acc || acc.disabled) return;
  const o = curOrder; acc.disabled = true;
  // Одним пакетом: убрать строки, которых нет, и принять заказ.
  const ok = await act(async () => {
    const b = pb.createBatch();
    out.forEach(id => b.collection('order_items').delete(id));
    b.collection('orders').update(o.id, { status: 'in_work', delivery_date: dateValue(addDays(todayISO(), pickDay)), courier: pickCourier });
    await b.send();
  }, 'Заказ № ' + orderNo(o.number) + ' принят');
  if (!ok) { acc.disabled = false; return; }
  out.clear(); await openOrder(o.id, true); renderOrders(true);
  setTimeout(() => { const inv = $('#od-body .inv'); if (inv) inv.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 150);
});
function openReject() {
  const reasons = S.reasons.length ? S.reasons : [];
  let pick = reasons[0] ? reasons[0].id : null;
  const other = id => { const r = reasons.find(x => x.id === id); return !r || r.text === 'Другое'; };
  const draw = () => {
    sheet('<span class="h2">Отклонить заказ № ' + orderNo(curOrder.number) + '?</span>' +
      '<div class="reasons">' + reasons.map(r => '<button type="button" class="reason' + (r.id === pick ? ' on' : '') + '" data-reason="' + r.id + '"><span class="radio"></span>' + esc(r.text) + '</button>').join('') + '</div>' +
      '<textarea id="rj-text" class="rj-text" maxlength="500" placeholder="' + (other(pick) ? 'Напишите причину' : 'Комментарий для магазина (не обязательно)') + '"></textarea>' +
      '<button type="button" class="btn lg danger" id="rj-yes">Отклонить заказ</button><button type="button" class="btn lg ghost" data-close>Отмена</button>');
    $$('#sheet-in [data-reason]').forEach(b => { b.onclick = () => { const t = $('#rj-text').value; pick = b.dataset.reason; draw(); $('#rj-text').value = t; if (other(pick)) $('#rj-text').focus(); }; });
    $('#rj-yes').onclick = async () => {
      const txt = ($('#rj-text').value || '').trim();
      if (!pick) { toast('Причины отказа не настроены, напишите в поддержку'); return; }
      if (other(pick) && !txt) { toast('Напишите причину отказа'); return; }
      $('#rj-yes').disabled = true;
      const o = curOrder;
      const ok = await act(() => pb.collection('orders').update(o.id, { status: 'rejected', reject_reason: pick, reject_comment: txt }), 'Заказ № ' + orderNo(o.number) + ' отклонён');
      if (ok) { closeSheet(); openOrder(o.id, true); renderOrders(true); } else if ($('#rj-yes')) $('#rj-yes').disabled = false;
    };
  };
  draw();
}
// Назначение доставщика
async function openAssign(o) {
  try { await loadCouriers(); } catch (ex) { toast(errText(ex), true); return; }
  if (!S.couriers.length) { toast('Сначала добавьте доставщика во вкладке «Доставщики»'); return; }
  let busy = {};
  try { (await pb.collection('orders').getFullList({ filter: "status = 'in_work' && courier != ''", fields: 'courier' })).forEach(x => { busy[x.courier] = (busy[x.courier] || 0) + 1; }); } catch (_) {}
  const curId = o.status === 'new' ? pickCourier : o.courier;
  sheet('<span class="h2">Кто доставит заказ № ' + orderNo(o.number) + '?</span><div class="pick-list">' +
    S.couriers.filter(c => !c.blocked).map(c => '<button type="button" class="pick-c' + (curId === c.id ? ' on' : '') + '" data-pickc="' + c.id + '"><span class="cr-av">' + esc(initials(c.name)) + '</span><span class="grow"><b>' + esc(c.name) + '</b><span class="xs muted">' + (busy[c.id] ? 'В работе: ' + busy[c.id] : 'Свободен') + '</span></span>' + (curId === c.id ? '<svg class="ic" style="color:var(--green)"><use href="#i-check"/></svg>' : '') + '</button>').join('') +
    '</div><button type="button" class="btn lg ghost" data-close>Отмена</button>');
  $$('[data-pickc]').forEach(b => b.onclick = async () => {
    const c = courierById(b.dataset.pickc);
    if (o.status === 'new') { pickCourier = c.id; closeSheet(); renderOrder(); toast('Доставщик: ' + shortName(c.name)); return; }
    b.disabled = true;
    if (await act(() => pb.collection('orders').update(o.id, { courier: c.id }), 'Заказ № ' + orderNo(o.number) + ' доставит ' + shortName(c.name))) { closeSheet(); openOrder(o.id, true); renderOrders(true); }
    else b.disabled = false;
  });
}

// =====================================================================
//                               ТОВАРЫ
// =====================================================================
let pPage = 1, pList = [], pTotal = 0;
async function renderProducts(keep) {
  if (!keep) pPage = 1;
  const q = ($('#p-search').value || '').trim(), box = $('#p-list');
  const f = ['archived = false', S.co ? pb.filter('supplier = {:s}', { s: S.co.id }) : ''];
  if (q) f.push(pb.filter('(name ~ {:q} || barcode ~ {:q})', { q }));
  try {
    const res = await pb.collection('products').getList(1, pPage * 40, { filter: f.filter(Boolean).join(' && '), sort: '-created' });
    pList = res.items; pTotal = res.totalItems;
    pList.forEach(p => { S.prod[p.id] = p; });
    box.className = 'plist' + (view.products === 'grid' ? ' grid' : '');
    box.innerHTML = pList.length ? pList.map(p => {
      const st = p.hidden ? '<span class="pill out">Скрыт модератором</span>' : (p.photos || []).length < 2 ? '<span class="pill work">Добавьте фото</span>' : p.in_stock ? '<span class="pill in">В наличии</span>' : '<span class="pill out">Нет в наличии</span>';
      const price = '<span class="p-price">' + fmt(p.price) + ' с <small>/ ' + TYPE[p.pack_type].unit + '</small></span>';
      const img = zimg(prodPhoto(p), prodPhoto(p, '600x0'), nameVol(p));
      return view.products === 'grid'
        ? '<button type="button" class="pcard rise' + (p.in_stock ? '' : ' off') + '" data-pid="' + p.id + '">' + img + '<span class="grow"><span class="p-name">' + esc(p.name) + '</span><span class="p-vol">' + esc(volText(p)) + '</span></span><span class="p-foot">' + st + price + '</span></button>'
        : '<button type="button" class="pcard rise' + (p.in_stock ? '' : ' off') + '" data-pid="' + p.id + '">' + img + '<span class="grow" style="gap:4px"><span class="p-name">' + esc(p.name) + (volText(p) ? ' <span class="p-vol">, ' + esc(volText(p)) + '</span>' : '') + '</span><span>' + st + '</span></span>' + price + '</button>';
    }).join('') + moreBtn(pList.length, pTotal) : emptyBox(q ? 'i-search' : 'i-box', q ? 'Ничего не найдено' : 'Товаров пока нет. Нажмите «Добавить товар»');
  } catch (ex) { if (ex.status !== 401) box.innerHTML = errorBox(ex); }
}
R.tab_products = () => renderProducts();
R.view_products = () => renderProducts(true);
$('#p-search').addEventListener('input', (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => renderProducts(), 250); }; })());
$('#p-list').addEventListener('click', e => {
  if (e.target.closest('[data-more]')) { pPage++; renderProducts(true); return; }
  const b = e.target.closest('[data-pid]'); if (b) { openEditor(b.dataset.pid); push('s-editor'); }
});
document.addEventListener('click', e => {
  if (!e.target.closest('[data-fab]')) return;
  if (!working()) { toast('Товары можно добавлять после проверки компании'); return; }
  openEditor(null); push('s-editor');
});

// ---------- Карточка товара ----------
// photos: { name } — уже на сервере, { file, url } — новое
let edId = null, ed = null;
function openEditor(id) {
  edId = id; const p = id ? S.prod[id] : null;
  ed = p ? { photos: (p.photos || []).map(n => ({ name: n, url: photoURL(p, n, '200x200'), big: photoURL(p, n, '600x0') })), type: p.pack_type, ret: p.returnable, avail: p.in_stock, unit: p.volume_unit || 'l', cat: p.category }
    : { photos: [], type: 'box', ret: true, avail: true, unit: 'l', cat: '' };
  $('#ed-title').textContent = p ? 'Карточка товара' : 'Новый товар';
  $('#ed-del').hidden = !p;
  $('#ed-name').value = p ? p.name : ''; $('#ed-code').value = p ? p.barcode || '' : '';
  $('#ed-vol').value = p && p.volume ? String(p.volume).replace('.', ',') : '';
  $('#ed-desc').value = p ? p.description || '' : ''; $('#ed-desc-box').open = !!(p && p.description);
  $('#ed-pack').value = p && TYPE[p.pack_type].packL ? p.pack_qty || '' : ''; $('#ed-price').value = p ? p.price : '';
  $('#ed-old').value = p && p.old_price ? p.old_price : '';
  $('#ed-hidden').hidden = !(p && p.hidden);
  $('#ed-hidden').innerHTML = p && p.hidden ? '<svg class="ic"><use href="#i-lock"/></svg><span>Товар скрыт модератором Zakup.KG' + (p.hidden_reason ? ': ' + esc(p.hidden_reason) : '') + '. Исправьте карточку и напишите в поддержку.</span>' : '';
  $('#ed-err').hidden = true; $('#ed-save').textContent = p ? 'Сохранить изменения' : 'Сохранить товар';
  $('#ed-save').disabled = !working();
  renderEditor();
}
function renderEditor() {
  const n = ed.photos.length;
  $('#ed-photos').innerHTML = ed.photos.map((ph, i) => '<div class="ph"><img alt="" src="' + esc(ph.url) + '" data-zoom="' + esc(ph.big || ph.url) + '" data-zname="' + esc($('#ed-name').value) + '">' + (i === 0 ? '<span class="ph-main">Главное</span>' : '') +
    '<button type="button" class="ph-del" data-phdel="' + i + '" aria-label="Удалить фото">×</button></div>').join('') +
    (n < 5 ? '<label class="ph-add" for="ph-input"><svg class="ic"><use href="#i-camera"/></svg>' + (n ? 'Ещё фото' : 'Добавить') + '</label>' : '');
  const c = $('#ph-count'); c.textContent = n < 2 ? 'Нужно минимум 2 фото' : n + ' из 5'; c.className = 'ph-count ' + (n < 2 ? 'bad' : 'ok');
  $('#ed-cats').innerHTML = S.cats.map(k => '<button type="button" class="chip sm' + (k.id === ed.cat ? ' on' : '') + '" data-ecat="' + k.id + '">' + esc(k.name) + '</button>').join('');
  $$('#ed-type button').forEach(b => { const on = b.dataset.t === ed.type; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $$('#ed-unit button').forEach(b => b.classList.toggle('on', b.dataset.u === ed.unit));
  const T = TYPE[ed.type]; $('#ed-pack-f').hidden = !T.packL; if (T.packL) $('#ed-pack-l').textContent = T.packL; $('#ed-price-s').textContent = T.per;
  $('#ed-ret').setAttribute('aria-checked', ed.ret); $('#ed-avail').setAttribute('aria-checked', ed.avail);
  $('#ed-avail-h').hidden = false; $('#ed-avail-h').className = 'xs muted';
  $('#ed-avail-h').textContent = ed.avail ? 'Магазины видят товар и могут заказать' : 'Товар скрыт, магазины не могут заказать';
}
$('#ph-input').addEventListener('change', e => {
  const all = Array.from(e.target.files || []).filter(f => /^image\/(jpeg|png|webp)$/.test(f.type));
  const files = all.slice(0, 5 - ed.photos.length);
  files.forEach(f => ed.photos.push({ file: f, url: URL.createObjectURL(f) }));
  if ((e.target.files || []).length > files.length) toast('Максимум 5 фото, форматы JPG, PNG или WEBP');
  e.target.value = ''; renderEditor();
});
$('#ed-photos').addEventListener('click', e => { const d = e.target.closest('[data-phdel]'); if (d) { e.stopPropagation(); ed.photos.splice(+d.dataset.phdel, 1); renderEditor(); } });
$('#ed-cats').addEventListener('click', e => { const b = e.target.closest('[data-ecat]'); if (b) { ed.cat = b.dataset.ecat; renderEditor(); } });
$('#ed-type').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { ed.type = b.dataset.t; renderEditor(); } });
$('#ed-unit').addEventListener('click', e => { const b = e.target.closest('[data-u]'); if (b) { ed.unit = b.dataset.u; renderEditor(); } });
$('#ed-ret').addEventListener('click', () => { ed.ret = !ed.ret; renderEditor(); });
$('#ed-avail').addEventListener('click', () => { ed.avail = !ed.avail; renderEditor(); });
$$('#ed-price, #ed-pack, #ed-old').forEach(i => i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 7); }));
$('#ed-code').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 13); });
$('#ed-vol').addEventListener('input', e => { e.target.value = e.target.value.replace(/[^\d.,]/g, '').slice(0, 7); });
$('#ed-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#ed-name').value.trim(), code = $('#ed-code').value.trim();
  const volN = parseFloat($('#ed-vol').value.replace(',', '.')), price = parseInt($('#ed-price').value, 10), old = parseInt($('#ed-old').value, 10) || 0;
  const T = TYPE[ed.type], pack = T.packL ? parseInt($('#ed-pack').value, 10) : 1, errs = [];
  if (ed.photos.length < 2) errs.push('добавьте минимум 2 фото');
  if (!name) errs.push('укажите наименование');
  if (code && code.length !== 13) errs.push('штрихкод EAN-13 — 13 цифр');
  if (!ed.cat) errs.push('выберите категорию');
  if (T.packL && !(pack > 0)) errs.push('укажите кол-во в упаковке');
  if (!(volN > 0)) errs.push('укажите объём или вес');
  if (!(price > 0)) errs.push('укажите цену');
  if (old && old <= price) errs.push('старая цена должна быть больше новой');
  const er = $('#ed-err');
  if (errs.length) { er.textContent = 'Чтобы сохранить: ' + errs.join(', ') + '.'; er.hidden = false; er.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  er.hidden = true;
  const fd = new FormData();
  const data = { name, barcode: code, category: ed.cat, volume: volN, volume_unit: ed.unit, pack_type: ed.type, pack_qty: pack, price, old_price: old, in_stock: ed.avail, returnable: ed.ret, description: $('#ed-desc').value.trim() };
  Object.entries(data).forEach(([k, v]) => fd.append(k, v));
  const btn = $('#ed-save'); btn.disabled = true;
  const ok = await act(async () => {
    if (edId) {
      const p = S.prod[edId], keep = ed.photos.filter(x => x.name).map(x => x.name);
      (p.photos || []).filter(n => !keep.includes(n)).forEach(n => fd.append('photos-', n));
      ed.photos.filter(x => x.file).forEach(x => fd.append('photos+', x.file));
      S.prod[edId] = await pb.collection('products').update(edId, fd);
    } else {
      fd.append('supplier', S.co.id); fd.append('is_new', true);
      ed.photos.forEach(x => fd.append('photos', x.file));
      await pb.collection('products').create(fd);
    }
  }, edId ? 'Сохранено' : 'Товар добавлен');
  btn.disabled = false;
  if (!ok) return;
  if (edId) { renderProducts(true); back(); } else { $('#p-search').value = ''; openTab('products'); }
});
$('#ed-del').addEventListener('click', () => {
  confirmSheet('Удалить товар?', 'Товар пропадёт из каталога. В прошлых заказах он останется.', 'Удалить', 'danger', async () => {
    const ok = await act(() => pb.collection('products').update(edId, { archived: true, in_stock: false }), 'Товар удалён');
    if (ok) { renderProducts(true); back(); }
    return ok;
  });
});

// =====================================================================
//                     ДОСТАВЩИКИ (сотрудники поставщика)
// =====================================================================
const crSel = new Set();
let crMode = false, crBusy = {};
async function renderCouriers() {
  const box = $('#cr-list');
  try {
    await loadCouriers();
    crBusy = {};
    (await pb.collection('orders').getFullList({ filter: "status = 'in_work' && courier != ''", fields: 'courier' })).forEach(x => { crBusy[x.courier] = (crBusy[x.courier] || 0) + 1; });
  } catch (ex) { if (ex.status !== 401) box.innerHTML = errorBox(ex); return; }
  drawCouriers();
}
function drawCouriers() {
  const q = ($('#cr-search').value || '').trim().toLowerCase();
  const list = S.couriers.filter(c => !q || c.name.toLowerCase().includes(q) || ph9(c.phone).includes(q.replace(/\D/g, '') || '§'));
  $('#cr-list').innerHTML = list.length ? list.map(c => '<label class="cr-row' + (crSel.has(c.id) ? ' on' : '') + '" data-crid="' + c.id + '">' + (crMode ? '<input type="checkbox" data-crsel="' + c.id + '"' + (crSel.has(c.id) ? ' checked' : '') + ' aria-label="Выбрать ' + esc(c.name) + '">' : '') +
    '<span class="cr-av">' + esc(initials(c.name)) + '</span><span class="grow"><b>' + esc(c.name) + (c.blocked ? ' <span class="tag-blk">Заблокирован</span>' : '') + '</b><span class="small muted">' + fmtPhone(c.phone) + '</span>' +
    '<span class="xs ' + (crBusy[c.id] ? '' : 'muted') + '" style="' + (crBusy[c.id] ? 'color:var(--green);font-weight:700' : '') + '">' + (crBusy[c.id] ? 'В работе: ' + crBusy[c.id] : 'Нет заказов в работе') + '</span></span></label>').join('')
    : emptyBox('i-truck', q ? 'Никого не нашли' : 'Добавьте первого доставщика');
  $('#cr-selbar').hidden = !crMode;
  $('#cr-delmode').hidden = $('#cr-add').hidden = crMode;
  $('#cr-delmode').disabled = !S.couriers.length;
  $('#cr-selcount').textContent = crSel.size ? 'Выбрано: ' + crSel.size : 'Отметьте, кого удалить';
  $('#cr-del').disabled = !crSel.size;
}
R.tab_couriers = () => { crSel.clear(); crMode = false; renderCouriers(); };
$('#cr-search').addEventListener('input', drawCouriers);
$('#cr-list').addEventListener('change', e => { const c = e.target.closest('[data-crsel]'); if (!c) return; if (c.checked) crSel.add(c.dataset.crsel); else crSel.delete(c.dataset.crsel); drawCouriers(); });
$('#cr-selcancel').addEventListener('click', () => { crSel.clear(); crMode = false; drawCouriers(); });
$('#cr-delmode').addEventListener('click', () => { crMode = true; crSel.clear(); drawCouriers(); });
function delCouriers(ids, after) {
  const n = ids.length, active = ids.reduce((a, id) => a + (crBusy[id] || 0), 0);
  confirmSheet(n === 1 ? 'Удалить доставщика?' : 'Удалить ' + n + ' ' + plural(n, 'доставщика', 'доставщиков', 'доставщиков') + '?',
    (n === 1 ? '<b>' + esc((courierById(ids[0]) || {}).name || '') + '</b><br>' : '') + (active ? active + ' ' + plural(active, 'заказ', 'заказа', 'заказов') + ' в работе останутся без доставщика' : ''), 'Удалить', 'danger', async () => {
      for (const id of ids) { if (!(await act(() => pb.collection('users').delete(id)))) return false; }
      toast(n === 1 ? 'Доставщик удалён' : 'Доставщики удалены'); crSel.clear(); crMode = false; renderCouriers(); if (after) after();
    });
}
$('#cr-del').addEventListener('click', () => delCouriers(Array.from(crSel)));
$('#cr-add').addEventListener('click', () => {
  if (!working()) { toast('Доставщиков можно добавлять после проверки компании'); return; }
  courierForm(null);
});
// Новый доставщик или изменение данных (ФИО, телефон, пароль)
function courierForm(c) {
  sheet('<span class="h2">' + (c ? 'Данные доставщика' : 'Новый доставщик') + '</span><form class="sheet-form" id="cr-form" novalidate>' +
    '<div class="field"><span class="label">ФИО</span><label class="inp"><svg class="ic"><use href="#i-user"/></svg><input id="cr-name" autocomplete="off" placeholder="Например: Азамат Жумабеков"></label></div>' +
    '<div class="field"><span class="label">Телефон (логин)</span><label class="inp"><svg class="ic"><use href="#i-phone"/></svg><span class="cc">+996</span><input id="cr-phone" inputmode="numeric" placeholder="500 99 16 20" autocomplete="off"></label></div>' +
    '<div class="field"><span class="label">' + (c ? 'Новый пароль' : 'Пароль для входа') + '</span><label class="inp"><svg class="ic"><use href="#i-lock"/></svg><input id="cr-pw" type="text" autocomplete="off" placeholder="' + (c ? 'Без изменений' : 'Не меньше 8 символов') + '"></label></div>' +
    '<span class="sheet-err" id="cr-err" hidden></span>' +
    '<button type="submit" class="btn lg" id="cr-ok">' + (c ? 'Сохранить' : 'Добавить') + '</button><button type="button" class="btn lg ghost" data-close>Отмена</button></form>');
  const ph = $('#cr-phone');
  if (c) { $('#cr-name').value = c.name; ph.value = phoneMask(ph9(c.phone)); }
  ph.addEventListener('input', () => { ph.value = phoneMask(ph.value); });
  $('#cr-name').focus();
  $('#cr-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#cr-name').value.trim().replace(/\s+/g, ' '), d = ph.value.replace(/\D/g, ''), pw = $('#cr-pw').value;
    const err = !name || name.split(' ').length < 2 ? 'Укажите имя и фамилию' : d.length !== 9 ? 'Номер телефона: 9 цифр' : (!c || pw) && pw.length < 8 ? 'Пароль: не меньше 8 символов' : '';
    if (err) { $('#cr-err').textContent = err; $('#cr-err').hidden = false; return; }
    const data = { name, phone: fullPhone(d) };
    if (pw) { data.password = pw; data.passwordConfirm = pw; }
    if (!c) data.role = 'courier';
    $('#cr-ok').disabled = true;
    try {
      if (c) await pb.collection('users').update(c.id, data); else await pb.collection('users').create(data);
    } catch (ex) {
      $('#cr-ok').disabled = false;
      const taken = ex.response && ex.response.data && ex.response.data.phone;
      $('#cr-err').textContent = taken ? 'Этот номер уже занят другим аккаунтом' : errText(ex); $('#cr-err').hidden = false; return;
    }
    closeSheet(); $('#cr-search').value = '';
    toast(c ? (pw || data.phone !== c.phone ? 'Сохранено. Доставщик войдёт с новыми данными' : 'Сохранено') : shortName(name) + ' добавлен. Сообщите ему номер и пароль');
    await renderCouriers(); if (c && nav.cur === 's-courier') renderCourier();
  });
}

// Подробности доставщика: данные и история заказов
let cqId = null, cqF = 'work';
$('#cr-list').addEventListener('click', e => {
  if (crMode) return;
  const r = e.target.closest('[data-crid]'); if (!r) return;
  cqId = r.dataset.crid; cqF = 'work'; renderCourier(); push('s-courier');
});
async function renderCourier() {
  const c = courierById(cqId); if (!c) return;
  const F = [['work', 'В работе', "status = 'in_work'"], ['done', 'Доставлены', "status = 'delivered'"]];
  let list = [], counts = [0, 0];
  try {
    const base = pb.filter('courier = {:c}', { c: c.id });
    [counts, list] = await Promise.all([
      Promise.all(F.map(f => pb.collection('orders').getList(1, 1, { filter: base + ' && ' + f[2], fields: 'id' }).then(r => r.totalItems))),
      pb.collection('orders').getList(1, 50, { filter: base + ' && ' + F.find(f => f[0] === cqF)[2], sort: cqF === 'work' ? 'delivery_date' : '-delivered_at', expand: 'shop,order_items_via_order' }).then(r => r.items)
    ]);
  } catch (ex) { /* покажем без истории */ }
  $('#cq-body').innerHTML = '<div class="card rise" style="gap:14px"><div class="cq-head"><span class="cr-av">' + esc(initials(c.name)) + '</span><span class="grow"><span style="font-size:19px;font-weight:800">' + esc(c.name) + '</span><span class="small muted">Доставщик' + (c.blocked ? ', заблокирован Zakup.KG' : '') + '</span></span>' + callBtns(c.phone, c.name) + '</div>' +
    '<div class="kv"><span>Логин</span><span>' + fmtPhone(c.phone) + '</span></div><div class="kv"><span>Последний вход</span><span>' + (c.last_login ? ago(c.last_login) : '—') + '</span></div></div>' +
    '<span class="bold" style="font-size:17px;padding:4px 2px 0">История заказов</span>' +
    '<div class="chips" role="tablist">' + F.map(([k, t], i) => '<button type="button" class="chip' + (k === cqF ? ' on' : '') + '" data-cqf="' + k + '" role="tab" aria-selected="' + (k === cqF) + '">' + t + '<span class="cnt">' + counts[i] + '</span></button>').join('') + '</div>' +
    '<div class="olist">' + (list.length ? list.map(o => { const sh = shopOf(o);
      return '<button type="button" class="ocard" data-cqo="' + o.id + '"><span class="between"><span class="o-name">' + esc(sh.name || '') + '</span>' + pillOf(o) + '</span>' +
        '<span class="o-items"><span>' + esc(sh.address || '') + '</span></span>' +
        '<span class="between o-foot"><span class="xs muted">№ ' + orderNo(o.number) + (o.status === 'delivered' ? ', ' + dm(o.delivered_at) + ' в ' + hm(o.delivered_at) : '') + '</span><span class="o-sum">' + fmt(o.total) + ' с</span></span></button>'; }).join('')
      : emptyBox('i-truck', cqF === 'work' ? 'Нет заказов в работе' : 'Пока нет доставленных заказов')) + '</div>';
}
$('#cq-body').addEventListener('click', e => {
  const f = e.target.closest('[data-cqf]'); if (f) { cqF = f.dataset.cqf; renderCourier(); return; }
  const o = e.target.closest('[data-cqo]'); if (o) openOrder(o.dataset.cqo);
});
$('#cq-edit').addEventListener('click', () => { const c = courierById(cqId); if (c) courierForm(c); });
$('#cq-del').addEventListener('click', () => delCouriers([cqId], back));

// =====================================================================
//                               ОТЧЁТ
// =====================================================================
let rpPer = 7;
const RP = [[7, '7 дней'], [30, '30 дней'], [0, 'Всё время']];
let rpCache = null;
async function rpData() {
  const since = rpPer ? new Date(Date.now() - rpPer * 864e5) : null;
  const period = since ? ' && ' + pb.filter('created >= {:d}', { d: since }) : '';
  const [orders, debts] = await Promise.all([
    pb.collection('orders').getFullList({ filter: "status != 'new'" + period, sort: '-created', expand: 'shop,order_items_via_order' }),
    pb.collection('orders').getFullList({ filter: "status = 'delivered' && paid = false", fields: 'total' })
  ]);
  const done = orders.filter(o => o.status === 'delivered'), rej = orders.filter(o => o.status === 'rejected').length, work = orders.filter(o => o.status === 'in_work').length;
  const sum = done.reduce((a, o) => a + (+o.total || 0), 0), prods = {}, shops = {};
  done.forEach(o => {
    items(o).forEach(l => { const k = l.name + (l.volume_text ? ', ' + l.volume_text : ''), p = prods[k] = prods[k] || { q: 0, s: 0, u: l.unit }; p.q += +l.qty; p.s += l.price * l.qty; });
    const s = shopOf(o), sh = shops[s.id] = shops[s.id] || { name: s.name || '—', n: 0, s: 0 }; sh.n++; sh.s += +o.total || 0;
  });
  return rpCache = { done, sum, rej, work, avg: done.length ? Math.round(sum / done.length) : 0, debt: debts.reduce((a, o) => a + (+o.total || 0), 0),
    prods: Object.entries(prods).sort((a, b) => b[1].s - a[1].s), shops: Object.values(shops).sort((a, b) => b.s - a.s) };
}
async function renderReport() {
  $('#rp-per').innerHTML = RP.map(([k, t]) => '<button type="button" class="chip' + (k === rpPer ? ' on' : '') + '" data-rp="' + k + '" role="tab" aria-selected="' + (k === rpPer) + '">' + t + '</button>').join('');
  const box = $('#rp-body'); box.innerHTML = loadingBox();
  let r; try { r = await rpData(); } catch (ex) { box.innerHTML = errorBox(ex); return; }
  const top = (arr, f) => { const mx = arr.length ? f(arr[0]).s : 1; return arr.slice(0, 5).map((x, i) => { const v = f(x); return '<div class="rank"><i>' + (i + 1) + '</i><span class="grow" style="gap:5px"><span class="between small"><b>' + esc(v.k) + '</b><span class="bold">' + fmt(v.s) + ' с</span></span><span class="bar-mini"><i style="width:' + Math.max(4, v.s / mx * 100) + '%"></i></span></span></div>'; }).join('') || '<span class="small muted">Нет данных</span>'; };
  box.innerHTML = '<div class="kpis rise"><div class="kpi"><span class="small muted">Выручка</span><b>' + fmt(r.sum) + ' с</b></div><div class="kpi"><span class="small muted">Доставлено</span><b>' + r.done.length + '</b></div>' +
    '<div class="kpi"><span class="small muted">Средний чек</span><b>' + fmt(r.avg) + ' с</b></div><div class="kpi"><span class="small muted">В работе</span><b>' + r.work + '</b></div>' +
    '<div class="kpi"><span class="small muted">Долг магазинов</span><b style="color:var(--red)">' + fmt(r.debt) + ' с</b></div><div class="kpi"><span class="small muted">Отказов</span><b>' + r.rej + '</b></div></div>' +
    '<div class="card rise" style="gap:2px"><span class="bold" style="font-size:16px;padding-bottom:4px">Лучшие товары</span>' + top(r.prods, ([k, v]) => ({ k, s: v.s })) + '</div>' +
    '<div class="card rise" style="gap:2px"><span class="bold" style="font-size:16px;padding-bottom:4px">Лучшие магазины</span>' + top(r.shops, v => ({ k: v.name, s: v.s })) + '</div>' +
    '<span class="xs muted" style="text-align:center">Считаются заказы, созданные за период. Выручка — по доставленным.</span>';
}
R.renderReport = renderReport;
$('#rp-per').addEventListener('click', e => { const b = e.target.closest('[data-rp]'); if (b) { rpPer = +b.dataset.rp; renderReport(); } });
$('#rp-xls').addEventListener('click', async () => {
  try {
    await loadScript('vendor/xlsx.full.min.js');
    const r = rpCache || await rpData(), X = window.XLSX, wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Показатель', 'Значение'], ['Период', RP.find(p => p[0] === rpPer)[1]], ['Выручка, с', r.sum], ['Доставлено заказов', r.done.length], ['Средний чек, с', r.avg], ['В работе', r.work], ['Долг магазинов, с', r.debt], ['Отказов', r.rej]]), 'Итоги');
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['№', 'Магазин', 'Доставлен', 'Позиций', 'Сумма, с', 'Способ оплаты', 'Оплата', 'Доставщик']].concat(r.done.map(o => [orderNo(o.number), shopOf(o).name, dmy(o.delivered_at), items(o).length, o.total, o.payment === 'defer' ? 'в отсрочку' : 'сразу', o.paid ? 'оплачен' : 'долг', o.courier_name || '']))), 'Заказы');
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Товар', 'Количество', 'Ед.', 'Сумма, с']].concat(r.prods.map(([k, v]) => [k, v.q, v.u, v.s]))), 'Товары');
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Магазин', 'Заказов', 'Сумма, с']].concat(r.shops.map(v => [v.name, v.n, v.s]))), 'Магазины');
    X.writeFile(wb, 'Zakup-report-' + todayISO() + '.xlsx'); toast('Отчёт скачан');
  } catch (ex) { toast('Не удалось сделать Excel: ' + errText(ex), true); }
});

// Перерисовать открытые экраны поставщика (живые обновления)
R.supplierLive = (col) => {
  if (col === 'orders' || col === 'order_items') {
    if (nav.cur === 's-orders') renderOrders(true);
    else if (nav.cur === 's-order' && curOrder) openOrder(curOrder.id, true);
    else { pb.collection('orders').getList(1, 1, { filter: "status = 'new'", fields: 'id' }).then(r => { S.badges.newOrders = r.totalItems; renderNav(); }).catch(() => {}); }
  }
  if (col === 'products' && nav.cur === 's-products') renderProducts(true);
};
R.supplierBadges = async () => { try { S.badges.newOrders = (await pb.collection('orders').getList(1, 1, { filter: "status = 'new'", fields: 'id' })).totalItems; } catch (_) {} renderNav(); };
