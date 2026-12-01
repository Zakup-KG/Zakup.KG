// Доставщик: только назначенные ему заказы и отметка «Доставлен».
import { pb, S, R, $, esc, fmt, toast, push, nav, renderNav, act, confirmSheet, errText,
  items, orderNo, dm, dmy, hm, dayDiff, dayWord, shopOf, pillOf, ORDER_EXPAND, emptyBox, errorBox, posWord, callBtns } from './core.js';
import { itemRows, invoiceBlock, prepareInv } from './common.js';

let coFilter = 'work', cOrder = null;
const F = [['work', 'В работе', "status = 'in_work'"], ['done', 'Завершено', "status = 'delivered'"]];
async function renderCOrders() {
  try {
    const [counts, r] = await Promise.all([
      Promise.all(F.map(f => pb.collection('orders').getList(1, 1, { filter: f[2], fields: 'id' }).then(x => x.totalItems))),
      pb.collection('orders').getList(1, 100, { filter: F.find(f => f[0] === coFilter)[2], sort: coFilter === 'work' ? 'delivery_date,created' : '-delivered_at', expand: 'shop,order_items_via_order' })
    ]);
    S.badges.work = counts[0]; renderNav();
    $('#co-filter').innerHTML = F.map(([k, t], i) => '<button type="button" class="chip' + (k === coFilter ? ' on' : '') + '" data-cof="' + k + '" role="tab" aria-selected="' + (k === coFilter) + '">' + t + '<span class="cnt">' + counts[i] + '</span></button>').join('');
    $('#co-list').innerHTML = r.items.length ? r.items.map(o => { const sh = shopOf(o);
      return '<button type="button" class="ocard rise" data-cord="' + o.id + '"><span class="between"><span class="o-name">' + esc(sh.name || '') + '</span>' + pillOf(o) + '</span>' +
        '<span class="o-items"><span>' + esc(sh.address || '') + '</span></span>' +
        '<span class="between o-foot"><span class="xs muted">№ ' + orderNo(o.number) + ', ' + posWord(items(o).length) + '</span><span class="o-sum">' + fmt(o.total) + ' с</span></span></button>'; }).join('')
      : emptyBox('i-truck', coFilter === 'work' ? 'Нет заказов в работе' : 'Пока нет доставленных заказов');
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
    '<div class="between small"><span class="muted">Оплата</span><span class="bold">' + (o.paid ? 'Оплачен' : 'При получении') + '</span></div></div>' + invoiceBlock(o);
  $('#cd-body').innerHTML = h;
  prepareInv($('#cd-body .inv'), o);
  if (o.status === 'in_work') { bar.innerHTML = '<button type="button" class="btn lg" id="cd-done"><svg class="ic"><use href="#i-check"/></svg>Отметить доставленным</button>'; bar.hidden = false; }
  else { bar.hidden = true; bar.innerHTML = ''; }
}
$('#cd-bar').addEventListener('click', e => {
  if (!e.target.closest('#cd-done')) return;
  const o = cOrder;
  confirmSheet('Заказ № ' + orderNo(o.number) + ' доставлен?', esc(shopOf(o).name || '') + ', ' + fmt(o.total) + ' с', 'Да, доставлен', '', async () => {
    const ok = await act(() => pb.collection('orders').update(o.id, { status: 'delivered' }), 'Заказ № ' + orderNo(o.number) + ' доставлен');
    if (ok) { openCOrder(o.id, true); renderCOrders(); }
    return ok;
  });
});
R.courierLive = col => {
  if (col !== 'orders') return;
  if (nav.cur === 'c-orders') renderCOrders();
  else if (nav.cur === 'c-order' && cOrder) openCOrder(cOrder.id, true);
  else pb.collection('orders').getList(1, 1, { filter: "status = 'in_work'", fields: 'id' }).then(r => { S.badges.work = r.totalItems; renderNav(); }).catch(() => {});
};
