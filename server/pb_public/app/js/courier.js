// Доставщик: только назначенные ему заказы и отметка «Доставлен».
import { pb, S, R, $, esc, fmt, toast, sheet, push, nav, renderNav, act, confirmSheet, errText,
  items, orderNo, dm, dmy, hm, dayDiff, dayWord, shopOf, pillOf, ORDER_EXPAND, emptyBox, errorBox, posWord, callBtns } from './core.js';
import { itemRows, invoiceBlock, prepareInv, payBlock, deferTerms, deferDays, dueISO, dueText, scanQR, orderIdFromCode, secretFromCode } from './common.js';
import { flag } from './auth.js';

let coFilter = 'work', cOrder = null;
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
  try { cOrder = await pb.collection('orders').getOne(id, { expand: ORDER_EXPAND }); } catch (ex) { toast(errText(ex), true); return; }
  renderCOrder();
  if (!noPush && nav.cur !== 'c-order') push('c-order');
}
R.openCourierOrder = openCOrder;
function renderCOrder() {
  const o = cOrder, sh = shopOf(o), bar = $('#cd-bar'), k = dayDiff(o.delivery_date);
  $('#cd-title').textContent = 'Заказ № ' + orderNo(o.number); $('#cd-pill').innerHTML = pillOf(o);
  let h = '<div class="card rise"><div class="between" style="align-items:flex-start;gap:10px"><div class="grow" style="gap:3px"><span style="font-size:18px;font-weight:800">' + esc(sh.name || '') + '</span><span class="small muted">' + esc(sh.address || '') + '</span></div>' + callBtns(sh.phone, sh.name) + '</div></div>';
  h += o.status === 'delivered' ? '<div class="info-line grey rise"><svg class="ic"><use href="#i-check"/></svg>Доставлено ' + dmy(o.delivered_at) + ' в ' + hm(o.delivered_at) + '</div>'
    : '<div class="info-line rise"><svg class="ic"><use href="#i-cal"/></svg>Поставка ' + (dayWord(k) ? dayWord(k) + ', ' : '') + dmy(o.delivery_date) + '</div>';
  h += '<div class="card rise" style="gap:10px"><div class="between"><span class="bold" style="font-size:16px">Товары</span><span class="xs muted">' + posWord(items(o).length) + '</span></div>' + itemRows(o) +
    '<div class="divider"></div><div class="total-row"><span class="bold" style="font-size:15px">Итого</span><span class="price">' + fmt(o.total) + ' с</span></div>' +
    payBlock(o) + '</div>' + invoiceBlock(o);
  $('#cd-body').innerHTML = h;
  prepareInv($('#cd-body .inv'), o);
  // Заказ «сразу»: доставщик отмечает, что получил деньги, или, если магазин попросил, отдаёт в отсрочку.
  if (o.status === 'in_work' && flag('qr_delivery')) {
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
  markDone(cOrder, b.dataset.done === 'defer', '');
});
// Отметить доставку: оплачено при получении или в отсрочку
// secret — код доставки из QR магазина (нужен серверу, если включена «Доставка по QR»)
function markDone(o, defer, secret) {
  const ask = defer && o.payment !== 'defer';
  const text = esc(shopOf(o).name || '') + ', ' + fmt(o.total) + ' с. ' + (defer ? (ask ? 'Магазин просит отсрочку. ' : '') + deferTerms(deferDays(o)) : 'Деньги получены при доставке.');
  confirmSheet('Заказ № ' + orderNo(o.number) + (defer ? ' доставлен в отсрочку?' : ' доставлен и оплачен?'), text, defer ? 'Да, в отсрочку' : 'Да, оплачено', '', async () => {
    const data = defer ? { status: 'delivered', payment: 'defer' } : { status: 'delivered', paid: true };
    if (secret) data.delivery_code = secret;
    const ok = await act(() => pb.collection('orders').update(o.id, data), 'Заказ № ' + orderNo(o.number) + (defer ? ' доставлен в отсрочку' : ' доставлен и оплачен'));
    if (ok) { openCOrder(o.id, true); renderCOrders(); }
    return ok;
  });
}
// QR верный: заказ в отсрочку сразу отмечается, у заказа «сразу» доставщик выбирает оплату
function payChoice(o, secret) {
  if (o.payment === 'defer') { markDone(o, true, secret); return; }
  sheet('<span class="h2">QR подтверждён: заказ № ' + orderNo(o.number) + '</span><span class="small muted" style="text-align:center">' + esc(shopOf(o).name || '') + ', ' + fmt(o.total) + ' с</span>' +
    '<button type="button" class="btn lg" id="qp-paid"><svg class="ic"><use href="#i-check"/></svg>Доставлен, оплачено</button><button type="button" class="btn lg ghost" id="qp-defer">В отсрочку</button>');
  $('#qp-paid').onclick = () => markDone(o, false, secret);
  $('#qp-defer').onclick = () => markDone(o, true, secret);
}
async function scanFor(o) {
  const code = await scanQR((shopOf(o).name || '') + ', заказ № ' + orderNo(o.number));
  if (code == null) return;
  const id = orderIdFromCode(code);
  if (id === o.id) payChoice(o, secretFromCode(code));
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
  payChoice(cOrder, secretFromCode(code));
});
R.courierLive = col => {
  if (col !== 'orders') return;
  if (nav.cur === 'c-orders') renderCOrders();
  else if (nav.cur === 'c-order' && cOrder) openCOrder(cOrder.id, true);
  else pb.collection('orders').getList(1, 1, { filter: "status = 'in_work'", fields: 'id' }).then(r => { S.badges.work = r.totalItems; renderNav(); }).catch(() => {});
};
