// Общие экраны для всех ролей: строки заказа и накладная, уведомления, профиль, долги, поддержка, настройки, документы.
import {
  pb, S, R, $, $$, esc, fmt, toast, sheet, closeSheet, go, push, back, nav, renderNav, store, errText, act,
  items, lineSum, qtyText, orderNo, toDate, isoOf, addDays, dayDiff, dm, dmy, hm, ago, shopOf, supOf, prodPhoto, zimg, emptyBox, loadingBox, errorBox,
  fmtPhone, ph9, phoneMask, fullPhone, initials, photoURL, loadScript, download, posWord, plural, ORDER_EXPAND, lineName
} from './core.js';
import { loadDocs, docHTML, DOC_KINDS } from './auth.js';

export const SUPPORT_PHONE = '+996500991620';

// ---------- Строки заказа ----------
// edit — поставщик в новом заказе отмечает позиции, которых нет (out — набор id строк)
export function itemRows(o, edit, out) {
  out = out || new Set();
  return items(o).map(l => {
    const off = out.has(l.id), p = l.expand && l.expand.product;
    return '<div class="item' + (off ? ' out' : '') + '">' + zimg(prodPhoto(p), prodPhoto(p, '600x0'), l.name, 'sm') + '<span class="grow"><span class="bold" style="font-size:14px">' + esc(lineName(l)) + '</span><span class="xs muted">' +
      (off ? 'Нет в наличии' : qtyText(l) + ' × ' + fmt(l.price) + ' с') + '</span></span>' +
      (edit ? '<button type="button" class="out-btn' + (off ? ' on' : '') + '" data-out="' + l.id + '" aria-pressed="' + off + '">' + (off ? 'Вернуть' : 'Нет') + '</button>' : '<span class="i-sum">' + fmt(lineSum(l)) + ' с</span>') + '</div>';
  }).join('');
}
export const liveItems = (o, out) => items(o).filter(l => !(out && out.has(l.id)));
export const liveSum = (o, out) => liveItems(o, out).reduce((s, l) => s + lineSum(l), 0);
// Способ оплаты: now — сразу при получении, defer — в отсрочку.
// Срок отсрочки у каждого поставщика свой (companies.payment_defer_days). Заказ запоминает срок при оформлении
// (orders.defer_days), считается с доставки, долг можно погасить раньше. Пени за просрочку пока нет.
// Кто что отмечает: заказ «сразу» доставщик при доставке отмечает оплаченным или, если магазин попросил, переводит в отсрочку.
// Заказ в отсрочку после доставки сам становится долгом; погашение долга отмечает поставщик в разделе «Долги».
export const DEFER_DAYS = 15; // если у поставщика или заказа срока нет
export const supDeferDays = co => (co && co.payment_defer_days) || DEFER_DAYS;
export const deferDays = o => (o && o.defer_days) || DEFER_DAYS;
export const deferTerms = n => 'Отсрочка ' + n + ' дн. с доставки. Долг можно погасить досрочно.';
export const payWay = o => o.payment === 'defer' ? 'В отсрочку на ' + deferDays(o) + ' дн.' : 'Сразу при получении';
// Срок оплаты (ГГГГ-ММ-ДД) — дата доставки плюс срок отсрочки заказа
export const dueISO = o => o.payment === 'defer' && o.delivered_at ? addDays(isoOf(o.delivered_at), deferDays(o)) : '';
export const payDue = o => { const d = dueISO(o); return d ? dm(d) : ''; };
// Дней просрочки (0, если срок не прошёл или долг погашен)
export function overdueDays(o) {
  const d = dueISO(o); if (!d || o.paid || o.status !== 'delivered') return 0;
  return Math.max(0, -dayDiff(d));
}
// Срок оплаты долга: «до 27.11, осталось 3 дн.» или «до 27.11, просрочен на 5 дн.»
export function dueText(o) {
  const d = dueISO(o); if (!d) return '';
  const k = dayDiff(d);
  return 'до ' + dm(d) + (k > 0 ? ', осталось ' + k + ' дн.' : k === 0 ? ', сегодня' : ', просрочен на ' + -k + ' дн.');
}
export function payBlock(o) {
  if (o.status !== 'delivered') return '<div class="between small"><span class="muted">Оплата</span><span class="bold">' + payWay(o) + '</span></div>';
  const paid = o.paid, debt = o.status === 'delivered' && !paid, late = overdueDays(o);
  return '<div class="pay-row"><span class="grow"><span class="small muted">Оплата: ' + payWay(o).toLowerCase() + '</span><span class="bold">' +
    (paid ? (o.payment === 'defer' ? 'Долг погашен' : 'Оплачен') + (o.paid_at ? ', ' + dm(o.paid_at) : '') : debt ? 'В долг' : payWay(o)) + '</span></span>' +
    (paid ? '<span class="pill in">Оплачен</span>' : debt ? '<span class="pill debt">' + (late ? 'Просрочен' : 'Долг') + '</span>' : '') + '</div>' +
    (debt && dueISO(o) ? '<div class="kv"><span>Срок оплаты</span><span' + (late ? ' style="color:var(--red)"' : '') + '>' + dueText(o) + '</span></div>' : '') +
    (o.payment === 'defer' && !paid ? '<span class="xs muted">' + deferTerms(deferDays(o)) + '</span>' : '');
}

// ---------- QR при доставке ----------
// В коде — id заказа и секретный код доставки: ZAKUP-DELIVERY:<id>.<код>. Секретный код видит только магазин
// (коллекция order_secrets); сервер принимает «доставлен» от доставщика только с этим кодом.
const QR_PREFIX = 'ZAKUP-DELIVERY:';
export const deliveryCode = (o, secret) => QR_PREFIX + o.id + (secret ? '.' + secret : '');
function parseQR(code) {
  const c = String(code || '').trim();
  if (!c.startsWith(QR_PREFIX)) return null;
  const m = /^([a-z0-9]{15})(?:\.([a-z0-9]{4,20}))?$/.exec(c.slice(QR_PREFIX.length));
  return m ? { id: m[1], secret: m[2] || '' } : null;
}
export const orderIdFromCode = code => { const p = parseQR(code); return p ? p.id : null; };
export const secretFromCode = code => { const p = parseQR(code); return p ? p.secret : ''; };
// Секретный код доставки заказа (только для магазина этого заказа)
export const loadSecret = async o => { try { return (await pb.collection('order_secrets').getOne(o.id)).code || ''; } catch (_) { return ''; } };
// Карточка с QR у магазина: доставщик сканирует код, когда привёз заказ. Сам код рисуется после вставки (fillQR).
export const qrCard = (o, secret) => '<div class="card rise" style="gap:12px;align-items:center"><div class="row" style="gap:8px;align-self:stretch"><svg class="ic" style="color:var(--green)"><use href="#i-qr"/></svg><span class="bold" style="font-size:16px">QR-подтверждение доставки</span></div>' +
  '<div class="qr-box" data-qr="' + esc(deliveryCode(o, secret)) + '" role="img" aria-label="QR-код заказа" style="background:#fff;padding:12px;border-radius:16px;border:1px solid var(--line);width:234px;height:234px;display:flex;align-items:center;justify-content:center"></div>' +
  '<span class="small muted" style="text-align:center">Покажите код доставщику</span></div>';
export async function fillQR(root) {
  const boxes = [...root.querySelectorAll('[data-qr]')]; if (!boxes.length) return;
  try { await loadScript('vendor/qrcode.js'); } catch (_) { boxes.forEach(b => { b.textContent = 'Не удалось показать QR-код'; }); return; }
  boxes.forEach(b => { const q = window.qrcode(0, 'M'); q.addData(b.dataset.qr); q.make(); b.innerHTML = q.createSvgTag({ cellSize: 5, margin: 0, scalable: true }); const sv = b.querySelector('svg'); if (sv) { sv.style.width = '210px'; sv.style.height = '210px'; } });
}
// Сканер QR: камера телефона (нужен https). Возвращает текст кода или null, если окно закрыли.
// Читает код встроенным BarcodeDetector, где он есть (Chrome на Android), иначе библиотекой jsQR.
export function scanQR(hint) {
  return new Promise(async done => {
    sheet('<span class="h2">Доставка по QR</span><span class="small muted" style="text-align:center">' + esc(hint || 'Наведите камеру на QR-код магазина') + '</span>' +
      '<div style="position:relative;width:100%;max-width:340px;aspect-ratio:1;align-self:center;border-radius:18px;overflow:hidden;background:#000"><video id="qr-video" playsinline muted style="width:100%;height:100%;object-fit:cover"></video>' +
      '<span style="position:absolute;inset:18%;border:3px solid rgba(255,255,255,.85);border-radius:14px"></span></div>' +
      '<span class="err" id="qr-err" hidden style="color:var(--red);font-weight:700;font-size:13px;text-align:center"></span>' +
      '<button type="button" class="btn lg ghost" data-close>Отмена</button>');
    const video = $('#qr-video'), fail = t => { const e = $('#qr-err'); if (e) { e.textContent = t; e.hidden = false; } };
    let stream = null, finished = false;
    const finish = v => { if (finished) return; finished = true; if (stream) stream.getTracks().forEach(t => t.stop()); done(v); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail('Камера недоступна в этом браузере. Откройте сайт на телефоне по адресу https://'); watchClose(); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (ex) { fail(ex && ex.name === 'NotAllowedError' ? 'Нет доступа к камере. Разрешите камеру для этого сайта в настройках браузера.' : 'Не удалось включить камеру'); watchClose(); return; }
    if (!video.isConnected) { finish(null); return; }
    video.srcObject = stream; try { await video.play(); } catch (_) {}
    let detect = null;
    try { if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) { const bd = new window.BarcodeDetector({ formats: ['qr_code'] }); detect = async () => { const r = await bd.detect(video); return r[0] ? r[0].rawValue : null; }; } } catch (_) {}
    if (!detect) {
      try { await loadScript('vendor/jsQR.js'); } catch (_) { fail('Не удалось загрузить сканер'); watchClose(); return; }
      const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      detect = async () => {
        const w = video.videoWidth, h = video.videoHeight; if (!w || !h) return null;
        const k = Math.min(1, 640 / Math.max(w, h)); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        cx.drawImage(video, 0, 0, cv.width, cv.height);
        const r = window.jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
        return r ? r.data : null;
      };
    }
    const tick = async () => {
      if (finished) return;
      if (!video.isConnected) { finish(null); return; }
      let code = null; try { code = await detect(); } catch (_) {}
      if (code) { if (navigator.vibrate) navigator.vibrate(60); closeSheet(); finish(code); return; }
      setTimeout(tick, 200);
    };
    tick();
    function watchClose() { const t = setInterval(() => { if (!video.isConnected) { clearInterval(t); finish(null); } }, 300); }
  });
}

// ---------- Накладная ----------
export const hasInvoice = o => o.status === 'in_work' || o.status === 'delivered';
export function invoiceCard(o) {
  const s = shopOf(o), sup = supOf(o), list = items(o), sum = list.reduce((a, l) => a + lineSum(l), 0);
  return '<div class="inv"><span class="inv-glow" aria-hidden="true"></span>' +
    '<div class="between"><span class="inv-logo">' + esc(sup.name || '') + '</span><span class="xs muted">№ ' + orderNo(o.number) + '</span></div>' +
    '<div class="between" style="align-items:flex-end"><span class="inv-party"><span class="xs muted">' + dmy(o.accepted_at || o.created) + (o.delivery_date ? ', поставка ' + dm(o.delivery_date) : '') + '</span><span class="inv-h">Товарная накладная</span></span><span class="inv-sum">' + fmt(sum) + ' <small>сом</small></span></div>' +
    '<div class="divider" style="background:#E4E9E5"></div>' +
    '<div class="inv-parties"><div class="inv-party"><span class="xs muted bold">Поставщик</span><span class="bold">' + esc(sup.name || '') + '</span><span class="xs muted">ИНН ' + esc(sup.inn || '') + '<br>' + esc(sup.address || '') + '</span></div>' +
    '<div class="inv-party"><span class="xs muted bold">Получатель</span><span class="bold">' + esc(s.name || '') + '</span><span class="xs muted">ИНН ' + esc(s.inn || '') + '<br>' + esc(s.address || '') + '</span></div></div>' +
    '<table class="inv-t"><thead><tr><th>№</th><th>Наименование</th><th class="r">Кол-во</th><th class="r">Цена</th><th class="r">Сумма</th></tr></thead><tbody>' +
    list.map((l, k) => '<tr><td>' + (k + 1) + '</td><td>' + esc(lineName(l)) + '</td><td class="r">' + qtyText(l) + '</td><td class="r">' + fmt(l.price) + '</td><td class="r">' + fmt(lineSum(l)) + '</td></tr>').join('') +
    '<tr class="tot"><td></td><td>Итого</td><td></td><td></td><td class="r">' + fmt(sum) + '</td></tr></tbody></table>' +
    '<div class="inv-sign"><div><span class="xs muted">' + (o.status === 'delivered' ? 'Доставил' : 'Доставщик') + '</span><span class="small bold">' + esc(o.courier_name || '—') + '</span><span class="line"></span></div><div><span class="xs muted">Принял</span><span class="small bold">Магазин</span><span class="line"></span></div></div></div>';
}
export const invButtons = () => '<div class="inv-actions"><button type="button" class="btn ghost lg" data-inv="save">Скачать фото</button><button type="button" class="btn lg" data-inv="send">Скачать PDF</button></div>';
export function invoiceBlock(o) {
  return '<div class="between rise" style="padding:4px 2px 0"><span class="bold" style="font-size:16px">Накладная</span></div>' +
    invoiceCard(o).replace('<div class="inv">', '<div class="inv rise">') + invButtons();
}
// PDF и картинка накладной делаются в браузере (vendor/html2pdf)
let invCard = null, invOrder = null;
export function prepareInv(card, o) { invCard = card; invOrder = o; }
async function makeFile(card, o, png) {
  await loadScript('vendor/html2pdf.bundle.min.js');
  const base = 'Zakup-nakladnaya-' + orderNo(o.number), w = Math.max(340, Math.min(480, card.offsetWidth || 360));
  card.classList.remove('rise');
  const canvas = await window.html2pdf().set({ margin: 0, jsPDF: { unit: 'px', format: [w, w * 2], orientation: 'portrait', hotfixes: ['px_scaling'] },
    html2canvas: { scale: 2.5, backgroundColor: '#ffffff', imageTimeout: 5000, logging: false, ignoreElements: el => el.id === 'app' } }).from(card).toCanvas().get('canvas');
  if (png) return new File([await new Promise(ok => canvas.toBlob(ok, 'image/png'))], base + '.png', { type: 'image/png' });
  const pdf = await window.html2pdf().set({ margin: 8, image: { type: 'jpeg', quality: 0.96 }, jsPDF: { unit: 'mm', format: 'a5', orientation: 'portrait' } }).from(canvas, 'canvas').outputPdf('blob');
  return new File([pdf], base + '.pdf', { type: 'application/pdf' });
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-inv]'); if (!b) return;
  const card = b.closest('.screen').querySelector('.inv');
  if (!card || !invOrder) { toast('Нет накладной'); return; }
  const label = b.textContent; b.disabled = true; b.textContent = 'Готовим…';
  try { download(await makeFile(card, invOrder, b.dataset.inv === 'save')); toast(b.dataset.inv === 'save' ? 'Фото накладной сохранено' : 'PDF накладной скачан'); }
  catch (err) { toast('Не удалось сделать накладную: ' + (err && err.message || err), true); }
  b.disabled = false; b.textContent = label;
});

// Список накладных: заказы в работе и доставленные
async function renderInvoices() {
  const box = $('#inv-list'); box.innerHTML = loadingBox();
  try {
    const list = (await pb.collection('orders').getList(1, 100, { filter: "status = 'in_work' || status = 'delivered'", sort: '-number', expand: 'shop,supplier' })).items;
    $('#inv-count').textContent = list.length || '';
    box.innerHTML = list.length ? list.map(o => '<button type="button" class="pcard" data-invopen="' + o.id + '"><span class="pimg" style="background:var(--green-bg);border:none;color:var(--green);cursor:pointer;display:grid;place-items:center"><svg class="ic"><use href="#i-pdf"/></svg></span>' +
      '<span class="grow"><span class="p-name">№ ' + orderNo(o.number) + ', ' + esc(S.role === 'shop' ? supOf(o).name : shopOf(o).name) + '</span><span class="small muted">' + dmy(o.accepted_at || o.created) + ', ' + (o.status === 'delivered' ? 'доставлен' : 'в работе') + '</span></span>' +
      '<span class="p-price">' + fmt(o.total) + ' с</span></button>').join('') : emptyBox('i-pdf', 'Накладных пока нет');
  } catch (ex) { box.innerHTML = errorBox(ex); }
}
$('#inv-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-invopen]'); if (!b) return;
  try {
    const o = await pb.collection('orders').getOne(b.dataset.invopen, { expand: ORDER_EXPAND });
    $('#iv-title').textContent = 'Накладная № ' + orderNo(o.number); $('#iv-stage').innerHTML = invoiceCard(o);
    prepareInv($('#iv-stage .inv'), o); push('s-invoice');
  } catch (ex) { toast(errText(ex), true); }
});

// ---------- Уведомления ----------
const N_IC = { new_order: 'i-doc', accepted: 'i-check', rejected: 'i-x', delivered: 'i-truck', assigned: 'i-truck', payment: 'i-wallet', new_product: 'i-spark', broadcast: 'i-bell' };
let notifs = [];
export async function refreshUnread() {
  try { S.unread = (await pb.collection('notifications').getList(1, 1, { filter: 'read = false', fields: 'id' })).totalItems; } catch (ex) { /* не главное */ }
  renderNav();
}
async function renderNotifs() {
  const box = $('#notif-list');
  if (!notifs.length) box.innerHTML = loadingBox();
  try {
    notifs = (await pb.collection('notifications').getList(1, 60, { sort: '-created', expand: 'from_company' })).items;
    const unread = notifs.filter(n => !n.read).length;
    box.innerHTML = notifs.length ? notifs.map(n => '<div class="card row notif-c' + (n.read ? '' : ' unread') + '" role="button" tabindex="0" data-ntf="' + n.id + '" style="flex-direction:row;padding:14px;gap:12px"><span class="notif-i" style="background:' + (n.read ? 'var(--soft);color:var(--muted)' : 'var(--green-bg);color:var(--green)') + '"><svg class="ic"><use href="#' + (N_IC[n.kind] || 'i-bell') + '"/></svg></span>' +
      '<span class="grow"><span class="' + (n.read ? '' : 'bold') + '" style="font-size:14px">' + esc(n.text) + '</span><span class="xs muted">' + esc(n.expand && n.expand.from_company ? n.expand.from_company.name + ', ' : n.kind === 'broadcast' ? 'Zakup.KG, ' : '') + ago(n.created) + '</span></span>' + (n.read ? '' : '<span class="n-dot"></span>') + '</div>').join('')
      : emptyBox('i-bell', 'Уведомлений пока нет');
    $('#read-all').disabled = !unread;
  } catch (ex) { box.innerHTML = errorBox(ex); }
  refreshUnread();
}
R.renderNotifs = renderNotifs;
$('#read-all').addEventListener('click', async () => {
  const list = notifs.filter(n => !n.read);
  for (let i = 0; i < list.length; i += 50) {
    const batch = pb.createBatch();
    list.slice(i, i + 50).forEach(n => batch.collection('notifications').update(n.id, { read: true }));
    if (!(await act(() => batch.send()))) break;
  }
  toast('Все уведомления прочитаны'); renderNotifs();
});
$('#notif-list').addEventListener('click', async e => {
  const c = e.target.closest('[data-ntf]'); if (!c) return;
  const n = notifs.find(x => x.id === c.dataset.ntf); if (!n) return;
  if (!n.read) { await act(() => pb.collection('notifications').update(n.id, { read: true })); }
  if (n.order && R.openOrderById) R.openOrderById(n.order); else renderNotifs();
});

// ---------- Профиль ----------
const ROLE = { shop: 'Магазин', supplier: 'Поставщик', courier: 'Доставщик' };
let lastReq = null;
export async function renderProfile() {
  const co = S.co || {}, me = S.me || {}, courier = S.role === 'courier';
  $('#pr-name').textContent = courier ? me.name : co.name;
  $('#pr-sub').textContent = ROLE[S.role] + (courier ? ', ' + (co.name || '') : co.city ? ', ' + co.city : '');
  $('#pr-inn').textContent = co.inn || '';
  $('#pr-addr-l').textContent = courier ? 'Поставщик' : S.role === 'shop' ? 'Адрес магазина' : 'Адрес склада';
  $('#pr-addr').textContent = courier ? co.name || '' : co.address || '';
  $('#pr-phone').textContent = fmtPhone(courier ? me.phone : co.phone || me.phone);
  const av = courier ? (me.avatar ? photoURL(me, me.avatar, '100x100') : '') : (co.logo ? photoURL(co, co.logo, '100x100') : '');
  $('#avatar').innerHTML = av ? '<img alt="" src="' + esc(av) + '">' : esc(initials(courier ? me.name : co.name));
  syncHeader();
  $('#pr-inn').parentElement.hidden = courier;
  $('#pr-phone-row').hidden = false;
  $('#pr-edit').hidden = courier;
  $('#pr-debts').hidden = courier; $('#pr-report').hidden = S.role !== 'supplier';
  $('#pr-defer').hidden = S.role !== 'supplier'; $('#pr-defer-v').textContent = supDeferDays(co) + ' дн.';
  $$('[data-side-dup]').forEach(b => b.classList.toggle('side-dup', S.role === 'supplier'));
  $('#pr-req-h').textContent = courier ? 'Данные' : 'Реквизиты';
  renderNav();
  // Счётчики и статус запроса на изменение — после отрисовки
  try {
    const tasks = [pb.collection('orders').getList(1, 1, { filter: "status = 'in_work' || status = 'delivered'", fields: 'id' })];
    if (!courier) {
      tasks.push(pb.collection('orders').getFullList({ filter: "status = 'delivered' && paid = false", fields: 'total' }));
      tasks.push(pb.collection('profile_change_requests').getList(1, 1, { sort: '-created' }));
    }
    const [inv, debts, req] = await Promise.all(tasks);
    $('#inv-count').textContent = inv.totalItems || '';
    if (!courier) {
      const ds = debts.reduce((a, o) => a + (+o.total || 0), 0);
      $('#debt-sum').textContent = ds ? fmt(ds) + ' с' : '';
      lastReq = req.items[0] || null;
      $('#pr-edit-st').innerHTML = lastReq && lastReq.status === 'new' ? '<span class="pill" style="color:var(--amber);background:var(--amber-bg)">На проверке</span>'
        : lastReq && lastReq.status === 'rejected' && Date.now() - new Date(lastReq.updated.replace(' ', 'T')) < 7 * 864e5 ? '<span class="pill out">Изменения отклонены</span>' : '';
    }
  } catch (ex) { /* не главное */ }
}
R.tab_profile = renderProfile;

// Шапка ленты магазина: логотип и название
export function syncHeader() {
  const co = S.co || {}, av = co.logo ? photoURL(co, co.logo, '100x100') : '';
  $('#feed-av').innerHTML = av ? '<img alt="" src="' + esc(av) + '">' : esc(initials(co.name));
  $('#feed-name').textContent = co.name || '';
}
R.syncHeader = syncHeader;

// Изменение данных компании: заявка, одобряет Zakup.KG. Если заявку новой компании отклонили — та же форма с причиной,
// и компания снова уходит на проверку. Менять что-то не обязательно: например, по прошлой заявке не дозвонились.
const EDIT_F = [['name', 'Название'], ['inn', 'ИНН'], ['address', 'Адрес'], ['phone', 'Телефон']];
function openEditData() {
  const co = S.co, r = lastReq, again = co.status === 'rejected';
  if (!again && r && r.status === 'new') {
    const ch = r.changes || {};
    sheet('<span class="h2">Изменения на проверке</span><div class="card" style="padding:2px 14px;text-align:left">' +
      Object.keys(ch).map(k => '<div class="chg"><span class="xs muted">' + esc((EDIT_F.find(f => f[0] === k) || [k, k])[1]) + '</span><s class="small">' + esc(k === 'phone' ? fmtPhone(ch[k].old) : ch[k].old) + '</s><b>' + esc(k === 'phone' ? fmtPhone(ch[k].new) : ch[k].new) + '</b></div>').join('') + '</div>' +
      '<span class="small muted" style="text-align:center">Zakup.KG проверит изменения и обновит данные.</span><button type="button" class="btn lg ghost" data-close>Закрыть</button>');
    return;
  }
  const cur = { name: co.name, inn: co.inn, address: co.address, phone: co.phone || S.me.phone };
  const why = again ? co.block_reason : r && r.status === 'rejected' ? r.reject_reason : '';
  const rej = why ? '<div class="banner-off"><svg class="ic"><use href="#i-x"/></svg><span>' + (again ? 'Причина:' : 'Прошлый запрос отклонён:') + ' <span class="msg-why">' + esc(why) + '</span></span></div>' : '';
  sheet('<span class="h2">' + (again ? 'Исправить заявку' : 'Редактировать данные') + '</span>' + rej + '<form id="er-form" novalidate style="display:flex;flex-direction:column;gap:10px;width:100%">' +
    '<label class="inp"><svg class="ic"><use href="#i-store"/></svg><input type="text" id="er-name" placeholder="Название"></label>' +
    '<label class="inp"><svg class="ic"><use href="#i-doc"/></svg><input type="text" inputmode="numeric" id="er-inn" placeholder="ИНН / ПИН (14 цифр)"></label>' +
    '<label class="inp"><svg class="ic"><use href="#i-pin"/></svg><input type="text" id="er-addr" placeholder="' + esc($('#pr-addr-l').textContent) + '"></label>' +
    '<label class="inp"><svg class="ic"><use href="#i-phone"/></svg><span class="cc">+996</span><input type="text" inputmode="numeric" id="er-phone" placeholder="Номер телефона"></label>' +
    '<span class="err" id="er-err" hidden style="color:var(--red);font-weight:700;font-size:13px"></span>' +
    '<button type="submit" class="btn lg" id="er-ok"' + (again ? '>Отправить снова' : ' disabled>Отправить на проверку') + '</button><button type="button" class="btn lg ghost" data-close>Отмена</button></form>');
  $('#er-name').value = cur.name; $('#er-inn').value = cur.inn; $('#er-addr').value = cur.address; $('#er-phone').value = phoneMask(ph9(cur.phone));
  const vals = () => ({ name: $('#er-name').value.trim(), inn: $('#er-inn').value.replace(/\D/g, ''), address: $('#er-addr').value.trim(), phone: fullPhone($('#er-phone').value.replace(/\D/g, '')) });
  const diff = () => { const v = vals(), c = {}; EDIT_F.forEach(([k]) => { if (v[k] !== (k === 'phone' ? fullPhone(ph9(cur[k])) : cur[k])) c[k] = { old: cur[k] || '', new: v[k] }; }); return c; };
  $('#er-form').addEventListener('input', e => {
    if (e.target.id === 'er-phone') e.target.value = phoneMask(e.target.value);
    if (e.target.id === 'er-inn') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 14);
    $('#er-ok').disabled = !again && !Object.keys(diff()).length; $('#er-err').hidden = true;
  });
  $('#er-form').addEventListener('submit', async e => {
    e.preventDefault();
    const v = vals(), bad = [];
    if (v.name.length < 2) bad.push('название'); if (v.inn.length !== 14) bad.push('ИНН из 14 цифр'); if (v.address.length < 5) bad.push('адрес'); if (ph9(v.phone).length !== 9) bad.push('номер из 9 цифр');
    if (bad.length) { $('#er-err').textContent = 'Проверьте: ' + bad.join(', '); $('#er-err').hidden = false; return; }
    const ch = diff(); if (!again && !Object.keys(ch).length) return;
    $('#er-ok').disabled = true;
    const ok = again ? await reapply(v) : await act(() => pb.collection('profile_change_requests').create({ company: S.co.id, requested_by: S.me.id, changes: ch }), 'Изменения отправлены на проверку');
    if (ok) { closeSheet(); renderProfile(); } else $('#er-ok').disabled = false;
  });
}
async function reapply(v) {
  const ok = await act(() => pb.send('/api/zakup/company/reapply', { method: 'POST', body: v }), 'Заявка отправлена. Zakup.KG проверит компанию');
  // Ответ мог не дойти, или Zakup.KG уже решил иначе: показываем то, что на сервере
  try { S.co = await pb.collection('companies').getOne(S.co.id); renderNav(); } catch (_) { return ok; }
  return S.co.status !== 'rejected';
}
$('#pr-edit').addEventListener('click', openEditData);
document.addEventListener('click', e => { if (e.target.closest('[data-reapply]')) openEditData(); });
// Срок отсрочки поставщика: меняет сам, действует для новых заказов
$('#pr-defer').addEventListener('click', () => {
  sheet('<span class="h2">Срок отсрочки</span><form id="df-form" novalidate style="display:flex;flex-direction:column;gap:10px;width:100%">' +
    '<span class="small muted" style="text-align:center">Сколько дней магазин может не платить после доставки. Новый срок действует для новых заказов.</span>' +
    '<label class="inp"><svg class="ic"><use href="#i-cal"/></svg><input type="number" inputmode="numeric" min="1" max="90" id="df-days" aria-label="Дней"><span class="cc">дн.</span></label>' +
    '<span class="err" id="df-err" hidden style="color:var(--red);font-weight:700;font-size:13px">От 1 до 90 дней</span>' +
    '<button type="submit" class="btn lg">Сохранить</button><button type="button" class="btn lg ghost" data-close>Отмена</button></form>');
  $('#df-days').value = supDeferDays(S.co);
  $('#df-form').addEventListener('submit', async e => {
    e.preventDefault();
    const n = parseInt($('#df-days').value, 10);
    if (!(n >= 1 && n <= 90)) { $('#df-err').hidden = false; return; }
    const c = await act(() => pb.collection('companies').update(S.co.id, { payment_defer_days: n }), 'Сохранено');
    if (c) { S.co = c; closeSheet(); renderProfile(); }
  });
});
$('#avatar-input').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
  const fd = new FormData();
  if (S.role === 'courier') { fd.append('avatar', f); const u = await act(() => pb.collection('users').update(S.me.id, fd), 'Фото обновлено'); if (u) S.me = u; }
  else { fd.append('logo', f); const c = await act(() => pb.collection('companies').update(S.co.id, fd), 'Логотип обновлён'); if (c) S.co = c; }
  renderProfile();
});

// ---------- Переходы по data-go ----------
const GO = { 's-invoices': renderInvoices, 's-debts': () => R.renderDebts(), 's-report': () => R.renderReport && R.renderReport(), 's-docs': renderDocVers, 'm-notifs': renderNotifs };
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tabgo],[data-go],[data-back]');
  if (!t) return;
  if (t.dataset.tabgo) R.openTab(t.dataset.tabgo);
  else if (t.dataset.go) { if (GO[t.dataset.go]) GO[t.dataset.go](); push(t.dataset.go); }
  else back();
});

// ---------- Долги ----------
async function renderDebts() {
  const box = $('#db-body'); box.innerHTML = loadingBox();
  try {
    const list = await pb.collection('orders').getFullList({ filter: "status = 'delivered' && paid = false", sort: 'delivered_at', expand: 'shop,supplier' });
    const g = {};
    list.forEach(o => { const c = S.role === 'shop' ? supOf(o) : shopOf(o), k = c.id || '?'; (g[k] = g[k] || { name: c.name || '—', list: [], sum: 0 }); g[k].list.push(o); g[k].sum += +o.total || 0; });
    const gs = Object.values(g).sort((a, b) => b.sum - a.sum), total = gs.reduce((a, x) => a + x.sum, 0);
    box.innerHTML = '<div class="kpi rise"><span class="small muted">' + (S.role === 'shop' ? 'Вы должны' : 'Вам должны') + '</span><b>' + fmt(total) + ' с</b></div>' +
      (gs.length ? gs.map(x => '<div class="card rise" style="gap:4px"><div class="between"><span class="bold" style="font-size:16px">' + esc(x.name) + '</span><span class="bold" style="color:var(--red)">' + fmt(x.sum) + ' с</span></div>' +
        x.list.map(o => '<div class="pay-row" style="padding:8px 0;border-top:1px solid var(--line)"><span class="grow"><span class="bold small">№ ' + orderNo(o.number) + '</span><span class="xs muted">доставлен ' + dmy(o.delivered_at) + (dueISO(o) ? '' : ', не оплачен') + '</span>' +
          (dueISO(o) ? '<span class="xs' + (overdueDays(o) ? ' bold" style="color:var(--red)' : ' muted') + '">Срок оплаты ' + dueText(o) + '</span>' : '') + '</span><span class="small bold">' + fmt(o.total) + ' с</span>' +
          (S.role === 'supplier' ? '<button type="button" class="linkbtn" data-dpay="' + o.id + '">Долг погашен</button>' : '') + '</div>').join('') + '</div>').join('')
        : emptyBox('i-wallet', 'Долгов нет'));
  } catch (ex) { box.innerHTML = errorBox(ex); }
}
R.renderDebts = renderDebts;
R.tab_debts = renderDebts;
R.tab_invoices = () => renderInvoices();
R.tab_report = () => R.renderReport && R.renderReport();
$('#db-body').addEventListener('click', async e => {
  const b = e.target.closest('[data-dpay]'); if (!b) return;
  b.disabled = true;
  if (await act(() => pb.collection('orders').update(b.dataset.dpay, { paid: true }), 'Долг погашен')) renderDebts(); else b.disabled = false;
});

// ---------- Поддержка ----------
// WhatsApp и звонок: в окне поддержки и на входе, если вход закрыт
R.supportLinks = () => {
  const d = ph9(SUPPORT_PHONE);
  return '<a class="btn lg ghost" href="https://wa.me/996' + d + '?text=' + encodeURIComponent('Здравствуйте! Вопрос по Zakup.KG') + '" target="_blank" rel="noopener" style="text-decoration:none"><svg viewBox="0 0 24 24" style="width:22px;height:22px"><use href="#i-wa"/></svg>Написать в WhatsApp</a>' +
    '<a class="btn lg ghost" href="tel:+996' + d + '" style="text-decoration:none"><svg class="ic"><use href="#i-call"/></svg>Позвонить ' + fmtPhone(SUPPORT_PHONE) + '</a>';
};
document.addEventListener('click', e => {
  if (!e.target.closest('[data-support]')) return;
  sheet('<span class="h2">Служба поддержки</span><span class="small muted" style="text-align:center">Ежедневно с 9:00 до 21:00</span>' +
    '<button type="button" class="btn lg" id="sp-open"><svg class="ic"><use href="#i-help"/></svg>Написать в чат поддержки</button>' +
    R.supportLinks() +
    '<button type="button" class="btn lg ghost" data-close>Закрыть</button>');
  $('#sp-open').onclick = () => { closeSheet(); renderSupport(); push('s-support'); };
});
let tickets = [];
async function renderSupport() {
  const box = $('#sp-body');
  try {
    const [ts, msgs] = await Promise.all([
      pb.collection('support_tickets').getFullList({ filter: "kind = 'question'", sort: 'created' }),
      pb.collection('ticket_messages').getFullList({ sort: 'created' })
    ]);
    tickets = ts;
    let h = '<div class="msgs">';
    if (!ts.length) h += '<span class="sp-note">Ежедневно с 9:00 до 21:00. Опишите вопрос, мы ответим здесь.</span>';
    ts.forEach((t, i) => {
      h += '<span class="sp-note">Обращение № ' + (i + 1) + ': ' + esc(t.subject) + '</span>' + msgs.filter(m => m.ticket === t.id).map(m => '<div class="msg' + (m.admin ? '' : ' me') + '">' + esc(m.text) + '<small>' + (m.admin ? 'Поддержка, ' : '') + (ago(m.created)) + '</small></div>').join('');
      if (t.status === 'closed') h += '<span class="sp-note">Обращение закрыто</span>';
    });
    box.innerHTML = h + '</div>';
    box.scrollTop = box.scrollHeight;
    $('#sp-text').placeholder = ts.some(t => t.status === 'open') ? 'Сообщение' : 'Опишите вопрос';
    const unread = msgs.filter(m => m.admin && !m.read);
    if (unread.length) { const b = pb.createBatch(); unread.forEach(m => b.collection('ticket_messages').update(m.id, { read: true })); b.send().catch(() => {}); }
  } catch (ex) { box.innerHTML = errorBox(ex); }
}
R.renderSupport = renderSupport;
$('#sp-form').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#sp-text').value.trim(); if (!text) return;
  const btn = $('#sp-form [type=submit]'); btn.disabled = true;
  const ok = await act(async () => {
    let t = tickets.find(x => x.status === 'open');
    if (!t) t = await pb.collection('support_tickets').create({ kind: 'question', user: S.me.id, subject: text.length > 60 ? text.slice(0, 58) + '…' : text });
    await pb.collection('ticket_messages').create({ ticket: t.id, user: S.me.id, text });
  });
  btn.disabled = false;
  if (ok) { $('#sp-text').value = ''; renderSupport(); }
});

// ---------- Настройки ----------
function applyTheme(t) {
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  store.set('zk-theme', t === 'auto' ? null : t);
  $$('#set-theme button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name="theme-color"]').content = dark ? '#0E1411' : '#FFFFFF';
}
applyTheme(store.get('zk-theme', 'auto'));
$('#set-theme').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) applyTheme(b.dataset.t); });
$('#pw-form').addEventListener('submit', async e => {
  e.preventDefault();
  const a = $('#pw-old').value, b = $('#pw-new').value, c = $('#pw-new2').value, er = $('#pw-err');
  const msg = !a ? 'Введите текущий пароль' : b.length < 8 ? 'Новый пароль — не меньше 8 символов' : b !== c ? 'Пароли не совпадают' : '';
  if (msg) { er.textContent = msg; er.hidden = false; return; }
  er.hidden = true;
  const phone = S.me.phone;
  try {
    await pb.collection('users').update(S.me.id, { oldPassword: a, password: b, passwordConfirm: c });
  } catch (ex) {
    const bad = ex.response && ex.response.data && ex.response.data.oldPassword;
    er.textContent = bad ? 'Неверный текущий пароль' : errText(ex); er.hidden = false; return;
  }
  // После смены пароля старый вход перестаёт действовать: входим заново с новым паролем.
  try { await pb.collection('users').authWithPassword(phone, b); S.me = pb.authStore.record; } catch (ex) { /* выйдет на экран входа */ }
  e.target.reset(); toast('Пароль изменён'); back();
});

// ---------- Документы ----------
async function renderDocVers() {
  try {
    const d = await loadDocs(true);
    $$('#s-docs .li[data-doc]').forEach(b => {
      const x = d[b.dataset.doc];
      let v = b.querySelector('.doc-ver'); if (!v) { v = document.createElement('span'); v.className = 'small muted doc-ver'; b.insertBefore(v, b.querySelector('.chev')); }
      v.textContent = x ? 'версия ' + x.version : 'нет';
    });
  } catch (ex) { toast(errText(ex), true); }
}
R.openDocs = () => { renderDocVers(); push('s-docs'); };
document.addEventListener('click', async e => {
  const b = e.target.closest('.li[data-doc]'); if (!b) return;
  $('#doc-title').textContent = (DOC_KINDS.find(x => x[0] === b.dataset.doc) || [, ''])[1];
  $('#doc-body').innerHTML = '<p class="muted">Загружаем…</p>';
  push('s-doc');
  try { const d = await loadDocs(); $('#doc-body').innerHTML = docHTML(d[b.dataset.doc]); } catch (ex) { $('#doc-body').textContent = errText(ex); }
});
