// Доставщик: только назначенные ему заказы и отметка «Доставлен».
import { pb, S, R, $, esc, fmt, toast, sheet, closeSheet, push, nav, renderNav, act, confirmSheet, errText,
  items, lineSum, qtyText, round3, REFUSE, orderNo, dm, dmy, hm, dayDiff, dayWord, shopOf, pillOf, ORDER_EXPAND, emptyBox, errorBox, posWord, callBtns } from './core.js';
import { itemRows, invoiceBlock, prepareInv, payBlock, deferTerms, deferDays, dueISO, dueText, scanQR, orderIdFromCode, secretFromCode } from './common.js';
import { flag } from './auth.js';

let coFilter = 'work', cOrder = null;
// Пока доставка не отмечена: secret — код из уже отсканированного QR, refused — от чего магазин отказался {id строки: { qty: принято, reason }}
let secret = '', refused = {};
// Заказ с учётом отмеченного, но ещё не отправленного отказа
function withRefused(o) {
  if (o.status !== 'in_work' || !Object.keys(refused).length) return o;
  const list = items(o).map(l => (refused[l.id] ? { ...l, ordered_qty: l.qty, qty: refused[l.id].qty, refuse_reason: refused[l.id].reason } : l));
  return { ...o, total: Math.round(list.reduce((s, l) => s + lineSum(l), 0) * 100) / 100, expand: { ...o.expand, order_items_via_order: list } };
}
// Долги — доставленные в отсрочку и ещё не погашенные: доставщик может отметить погашение, когда забирает деньги
const F = [['work', 'В работе', "status = 'in_work'"], ['debt', 'Долги', "status = 'delivered' && paid = false"], ['done', 'Завершено', "status = 'delivered'"]];
async function renderCOrders() {
  try {
    const [counts, r] = await Promise.all([
      Promise.all(F.map(f => pb.collection('orders').getList(1, 1, { filter: f[2], fields: 'id' }).then(x => x.totalItems))),
      pb.collection('orders').getList(1, 100, { filter: F.find(f => f[0] === coFilter)[2], sort: coFilter === 'work' ? 'delivery_date,created' : coFilter === 'debt' ? 'delivered_at' : '-delivered_at', expand: 'shop,order_items_via_order' })
    ]);
    S.badges.work = counts[0]; renderNav();
    // Кнопка сканера слева от колокольчика: отступ справа налево забирает первая видимая кнопка
    const qr = flag('qr_delivery'); $('#co-scan').hidden = !qr; $('#notif-dot-c').parentElement.style.marginLeft = qr ? '4px' : 'auto';
    $('#co-filter').innerHTML = F.map(([k, t], i) => '<button type="button" class="chip' + (k === coFilter ? ' on' : '') + '" data-cof="' + k + '" role="tab" aria-selected="' + (k === coFilter) + '">' + t + '<span class="cnt">' + counts[i] + '</span></button>').join('');
    $('#co-list').innerHTML = r.items.length ? r.items.map(o => { const sh = shopOf(o);
      return '<button type="button" class="ocard rise" data-cord="' + o.id + '"><span class="between"><span class="o-name">' + esc(sh.name || '') + '</span>' + pillOf(o) + '</span>' +
        '<span class="o-items"><span>' + esc(sh.address || '') + '</span></span>' +
        '<span class="between o-foot"><span class="xs muted">№ ' + orderNo(o.number) + ', ' + posWord(items(o).length) + (coFilter === 'debt' && dueISO(o) ? ', срок ' + dueText(o) : '') + '</span><span class="o-sum">' + fmt(o.total) + ' с</span></span></button>'; }).join('')
      : emptyBox(coFilter === 'debt' ? 'i-wallet' : 'i-truck', coFilter === 'work' ? 'Нет заказов в работе' : coFilter === 'debt' ? 'Долгов нет' : 'Пока нет доставленных заказов');
  } catch (ex) { if (ex.status !== 401) $('#co-list').innerHTML = errorBox(ex); }
}
R.tab_corders = renderCOrders;
$('#co-filter').addEventListener('click', e => { const b = e.target.closest('[data-cof]'); if (b) { coFilter = b.dataset.cof; renderCOrders(); } });
$('#co-list').addEventListener('click', e => { const b = e.target.closest('[data-cord]'); if (b) openCOrder(b.dataset.cord); });
async function openCOrder(id, noPush) {
  if (!cOrder || cOrder.id !== id) { secret = ''; refused = {}; }
  try { cOrder = await pb.collection('orders').getOne(id, { expand: ORDER_EXPAND }); } catch (ex) { toast(errText(ex), true); return; }
  renderCOrder();
  if (!noPush && nav.cur !== 'c-order') push('c-order');
}
R.openCourierOrder = openCOrder;
const refuseLabel = () => (Object.keys(refused).length ? 'Изменить отказ' : 'Магазин взял не всё');
function renderCOrder() {
  const o = withRefused(cOrder), sh = shopOf(o), bar = $('#cd-bar'), k = dayDiff(o.delivery_date);
  $('#cd-title').textContent = 'Заказ № ' + orderNo(o.number); $('#cd-pill').innerHTML = pillOf(o);
  let h = '<div class="card rise"><div class="between" style="align-items:flex-start;gap:10px"><div class="grow" style="gap:3px"><span style="font-size:18px;font-weight:800">' + esc(sh.name || '') + '</span><span class="small muted">' + esc(sh.address || '') + '</span></div>' + callBtns(sh.phone, sh.name) + '</div></div>';
  h += o.status === 'delivered' ? '<div class="info-line grey rise"><svg class="ic"><use href="#i-check"/></svg>Доставлено ' + dmy(o.delivered_at) + ' в ' + hm(o.delivered_at) + '</div>'
    : '<div class="info-line rise"><svg class="ic"><use href="#i-cal"/></svg>Поставка ' + (dayWord(k) ? dayWord(k) + ', ' : '') + dmy(o.delivery_date) + '</div>';
  h += '<div class="card rise" style="gap:10px"><div class="between"><span class="bold" style="font-size:16px">Товары</span><span class="xs muted">' + posWord(items(o).length) + '</span></div>' + itemRows(o) +
    '<div class="divider"></div><div class="total-row"><span class="bold" style="font-size:15px">Итого</span><span class="price">' + fmt(o.total) + ' с</span></div>' +
    payBlock(o) + '</div>' +
    (o.status === 'in_work' ? '<button type="button" class="btn lg ghost rise" data-refuse>' + refuseLabel() + '</button>' : '') + invoiceBlock(o);
  $('#cd-body').innerHTML = h;
  prepareInv($('#cd-body .inv'), o);
  // Заказ «сразу»: доставщик отмечает, что получил деньги, или, если магазин попросил, отдаёт в отсрочку.
  if (o.status === 'in_work' && flag('qr_delivery') && !secret) {
    // Доставка по QR: доставщик сканирует код в заказе магазина, затем отмечает оплату
    bar.innerHTML = '<button type="button" class="btn lg" data-qrscan><svg class="ic"><use href="#i-qr"/></svg>Подтвердить доставку по QR</button>';
    bar.hidden = false;
  }
  else if (o.status === 'in_work') {
    bar.innerHTML = o.payment === 'defer' ? '<button type="button" class="btn lg" data-done="defer"><svg class="ic"><use href="#i-check"/></svg>Доставлен, в отсрочку</button>'
      : '<div class="row" style="gap:8px;width:100%"><button type="button" class="btn lg ghost" style="flex:1" data-done="defer">В отсрочку</button><button type="button" class="btn lg" style="flex:1.4" data-done="paid"><svg class="ic"><use href="#i-check"/></svg>Доставлен, оплачено</button></div>';
    bar.hidden = false;
  }
  else if (o.status === 'delivered' && !o.paid && o.payment === 'defer') { bar.innerHTML = '<button type="button" class="btn lg" data-debtpaid><svg class="ic"><use href="#i-wallet"/></svg>Долг погашен</button>'; bar.hidden = false; }
  else { bar.hidden = true; bar.innerHTML = ''; }
}
$('#cd-bar').addEventListener('click', e => {
  if (e.target.closest('[data-debtpaid]')) {
    const o = cOrder;
    confirmSheet('Долг по заказу № ' + orderNo(o.number) + ' погашен?', esc(shopOf(o).name || '') + ', ' + fmt(o.total) + ' с. Деньги получены от магазина.', 'Да, погашен', '', async () => {
      const ok = await act(() => pb.collection('orders').update(o.id, { paid: true }), 'Долг по заказу № ' + orderNo(o.number) + ' погашен');
      if (ok) { openCOrder(o.id, true); renderCOrders(); }
      return ok;
    });
    return;
  }
  if (e.target.closest('[data-qrscan]')) { scanFor(cOrder); return; }
  const b = e.target.closest('[data-done]'); if (!b) return;
  markDone(withRefused(cOrder), b.dataset.done === 'defer');
});
// Отметить доставку: оплачено при получении или в отсрочку
function markDone(o, defer) {
  const ask = defer && o.payment !== 'defer';
  const text = esc(shopOf(o).name || '') + ', ' + fmt(o.total) + ' с. ' + (defer ? (ask ? 'Магазин просит отсрочку. ' : '') + deferTerms(deferDays(o)) : 'Деньги получены при доставке.');
  confirmSheet('Заказ № ' + orderNo(o.number) + (defer ? ' доставлен в отсрочку?' : ' доставлен и оплачен?'), text, defer ? 'Да, в отсрочку' : 'Да, оплачено', '', async () => {
    const data = defer ? { status: 'delivered', payment: 'defer' } : { status: 'delivered', paid: true };
    if (secret) data.delivery_code = secret;
    if (Object.keys(refused).length) data.refused = Object.entries(refused).map(([item, r]) => ({ item, qty: r.qty, reason: r.reason }));
    const ok = await act(() => pb.collection('orders').update(o.id, data), 'Заказ № ' + orderNo(o.number) + (defer ? ' доставлен в отсрочку' : ' доставлен и оплачен'));
    if (!ok) { secret = ''; renderCOrder(); } // код мог не подойти: дать отсканировать снова
    if (ok) { refused = {}; openCOrder(o.id, true); renderCOrders(); }
    return ok;
  });
}
// QR верный: заказ в отсрочку сразу отмечается, у заказа «сразу» доставщик выбирает оплату
function payChoice() {
  renderCOrder();
  const o = withRefused(cOrder);
  if (o.payment === 'defer') { markDone(o, true); return; }
  sheet('<span class="h2">QR подтверждён: заказ № ' + orderNo(o.number) + '</span><span class="small muted" style="text-align:center">' + esc(shopOf(o).name || '') + ', ' + fmt(o.total) + ' с</span>' +
    '<button type="button" class="btn lg" id="qp-paid"><svg class="ic"><use href="#i-check"/></svg>Доставлен, оплачено</button><button type="button" class="btn lg ghost" id="qp-defer">В отсрочку</button><button type="button" class="btn lg ghost" id="qp-ref">' + refuseLabel() + '</button>');
  $('#qp-ref').onclick = openRefuse;
  $('#qp-paid').onclick = () => markDone(o, false);
  $('#qp-defer').onclick = () => markDone(o, true);
}
// Магазин взял не всё: сколько принято по каждой строке и почему. Уходит на сервер вместе с «доставлен»
$('#cd-body').addEventListener('click', e => { if (e.target.closest('[data-refuse]')) openRefuse(); });
function openRefuse() {
  const list = items(cOrder), st = {};
  list.forEach(l => { const r = refused[l.id]; st[l.id] = { qty: r ? r.qty : +l.qty, reason: r ? r.reason : '' }; });
  sheet('<span class="h2">Магазин взял не всё</span><span class="small muted" style="text-align:center;line-height:1.45">Укажите, сколько магазин принял. Остальное вернётся поставщику, сумма пересчитается.</span>' +
    '<div class="rf-list">' + list.map(l => '<div class="rf" data-rf="' + l.id + '"><div class="between" style="gap:10px"><span class="grow"><span class="bold" style="font-size:14px">' + esc(l.name) + (l.volume_text ? ', ' + esc(l.volume_text) : '') + '</span><span class="xs muted">Заказано ' + esc(qtyText(l)) + ' × ' + fmt(l.price) + ' с</span></span>' +
      '<span class="stepper sm"><button type="button" data-rfd="-1" aria-label="Меньше">−</button><input class="qin" inputmode="' + (l.unit === 'кг' ? 'decimal' : 'numeric') + '" aria-label="Принято" value="' + String(st[l.id].qty).replace('.', ',') + '"><button type="button" data-rfd="1" aria-label="Больше">+</button></span></div><div class="rf-why" hidden></div></div>').join('') + '</div>' +
    '<div class="total-row"><span class="bold">Итого</span><span class="price" id="rf-sum"></span></div><button type="button" class="btn lg" id="rf-ok">Готово</button><button type="button" class="btn lg ghost" data-close>Отмена</button>');
  const draw = () => {
    list.forEach(l => {
      const el = $('#sheet-in [data-rf="' + l.id + '"]'), s = st[l.id], why = el.querySelector('.rf-why'), left = round3(l.qty - s.qty);
      el.querySelector('[data-rfd="-1"]').disabled = s.qty <= 0; el.querySelector('[data-rfd="1"]').disabled = left <= 0;
      why.hidden = left <= 0;
      why.innerHTML = left <= 0 ? '' : '<span class="xs bold" style="color:var(--red)">Не принято ' + esc(qtyText({ qty: left, unit: l.unit })) + '. Почему?</span><span class="rf-chips">' +
        Object.entries(REFUSE).map(([k, t]) => '<button type="button" class="chip' + (s.reason === k ? ' on' : '') + '" data-rfr="' + k + '" aria-pressed="' + (s.reason === k) + '">' + t + '</button>').join('') + '</span>';
    });
    $('#rf-sum').textContent = fmt(list.reduce((a, l) => a + l.price * st[l.id].qty, 0)) + ' с';
  };
  const box = $('#sheet-in .rf-list'), row = e => { const el = e.target.closest('[data-rf]'); return el && { el, l: list.find(x => x.id === el.dataset.rf), s: st[el.dataset.rf] }; };
  const put = (r, v, typed) => {
    r.s.qty = round3(Math.min(+r.l.qty, Math.max(0, v)));
    if (!typed || v > +r.l.qty) r.el.querySelector('.qin').value = String(r.s.qty).replace('.', ',');
    draw();
  };
  box.addEventListener('click', e => {
    const r = row(e); if (!r) return;
    const d = e.target.closest('[data-rfd]'), w = e.target.closest('[data-rfr]');
    if (d) put(r, r.s.qty + +d.dataset.rfd);
    if (w) { r.s.reason = w.dataset.rfr; draw(); }
  });
  box.addEventListener('input', e => { const r = row(e); if (!r || !e.target.matches('.qin')) return; const v = parseFloat(e.target.value.replace(',', '.')) || 0; put(r, r.l.unit === 'кг' ? v : Math.floor(v), true); });
  box.addEventListener('focusout', e => { const r = row(e); if (r && e.target.matches('.qin')) e.target.value = String(r.s.qty).replace('.', ','); });
  $('#rf-ok').onclick = () => {
    const res = {};
    for (const l of list) {
      const s = st[l.id];
      if (s.qty >= +l.qty) continue;
      if (!s.reason) { toast('Укажите причину: ' + l.name, true); return; }
      res[l.id] = { qty: s.qty, reason: s.reason };
    }
    if (list.every(l => st[l.id].qty <= 0)) { toast('Если магазин не берёт ничего, позвоните в поддержку Zakup.KG', true); return; }
    refused = res; closeSheet(); renderCOrder();
  };
  draw();
}
async function scanFor(o) {
  const code = await scanQR((shopOf(o).name || '') + ', заказ № ' + orderNo(o.number));
  if (code == null) return;
  const id = orderIdFromCode(code);
  if (id === o.id) { secret = secretFromCode(code); payChoice(); }
  else toast(id ? 'Это QR-код другого заказа' : 'Это не QR-код заказа Zakup.KG', true);
}
// Сканировать QR из списка: заказ находится по коду
$('#co-scan').addEventListener('click', async () => {
  const code = await scanQR();
  if (code == null) return;
  const id = orderIdFromCode(code);
  if (!id) { toast('Это не QR-код заказа Zakup.KG', true); return; }
  let o;
  try { o = await pb.collection('orders').getOne(id, { expand: ORDER_EXPAND }); } catch (_) { toast('Этого заказа нет среди ваших заказов', true); return; }
  if (o.status !== 'in_work') { toast('Заказ № ' + orderNo(o.number) + ': ' + (o.status === 'delivered' ? 'уже доставлен' : 'не в работе')); return; }
  await openCOrder(id);
  secret = secretFromCode(code);
  payChoice();
});
R.courierLive = col => {
  if (col !== 'orders') return;
  if (nav.cur === 'c-orders') renderCOrders();
  else if (nav.cur === 'c-order' && cOrder) openCOrder(cOrder.id, true);
  else pb.collection('orders').getList(1, 1, { filter: "status = 'in_work'", fields: 'id' }).then(r => { S.badges.work = r.totalItems; renderNav(); }).catch(() => {});
};
