// Заказы: все заказы приложения, долги, отмена заказа командой Zakup.KG.
import {
  pb, $, esc, tag, muted, count, and, f, act, rerender, takeTab, debounce, fmtAgo, fmtDate, fmtDateTime, fmtMoney, fmtPhone, toDate, waitText,
  tabs, searchBox, moreRow, emptyRow, drawer, drawerLoading, drawerWants, reasonModal, orderTag, payTag, orderNo, errText
} from '../core.js';
import { openCompany } from './companies.js';

const lateTime = () => new Date(Date.now() - 2 * 3600e3);
const FILTERS = [
  ['all', 'Все', () => ''],
  ['new', 'Новые', () => "status = 'new'"],
  ['late', 'Без ответа больше 2 ч', () => and("status = 'new'", f('created <= {:t}', { t: lateTime() }))],
  ['in_work', 'В работе', () => "status = 'in_work'"],
  ['delivered', 'Доставлены', () => "status = 'delivered'"],
  ['debt', 'Долги', () => "status = 'delivered' && paid = false"],
  ['rejected', 'Отказы', () => "status = 'rejected'"],
];
// Почему магазин не принял товар при доставке (order_items.refuse_reason)
const REFUSE = { damaged: 'брак или повреждён', expiry: 'срок годности', wrong: 'привезли не то', missing: 'не привезли', unwanted: 'магазин передумал' };
const st = { tab: 'all', q: '', limit: 50 };

function searchFilter() {
  if (!st.q) return '';
  const n = st.q.replace(/^№\s*/, '');
  if (/^\d+$/.test(n)) return f('number = {:n}', { n: +n });
  return f('shop.name ~ {:q} || supplier.name ~ {:q} || courier_name ~ {:q}', { q: st.q });
}

async function load() {
  const search = searchFilter();
  const cur = FILTERS.find(x => x[0] === st.tab)[2]();
  const [counts, list] = await Promise.all([
    Promise.all(FILTERS.map(x => count('orders', and(x[2](), search)))),
    pb.collection('orders').getList(1, st.limit, { filter: and(cur, search), sort: st.tab === 'new' || st.tab === 'late' ? 'created' : '-created', expand: 'shop,supplier' }),
  ]);
  return { counts: Object.fromEntries(FILTERS.map((x, i) => [x[0], counts[i]])), list };
}

function view(d) {
  const items = d.list.items;
  return '<div class="card"><div class="toolbar">' + tabs(FILTERS, st.tab, d.counts) + '<span class="grow"></span>' + searchBox(st.q, '№ заказа, магазин, поставщик') + '</div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>№</th><th>Магазин</th><th>Поставщик</th><th>Статус</th><th>Создан</th><th>Доставщик</th><th>Поставка</th><th>Оплата</th><th class="r">Сумма</th></tr></thead><tbody>' +
    (items.length ? items.map(o => {
      const w = o.status === 'new' ? Math.round((Date.now() - toDate(o.created)) / 60000) : 0;
      return '<tr data-order="' + o.id + '"><td class="bold">' + orderNo(o.number) + '</td><td>' + esc(o.expand?.shop?.name) + '</td><td>' + esc(o.expand?.supplier?.name) + '</td><td>' + orderTag(o) + '</td><td>' + (w >= 120 ? tag('ждёт ' + waitText(w), 'red') : fmtAgo(o.created)) + '</td><td>' + (o.courier_name ? esc(o.courier_name) : muted('—')) + '</td><td>' + (o.delivery_date ? fmtDate(o.delivery_date) : muted('не назначена')) + '</td><td>' + payTag(o) + '</td><td class="r mono bold">' + fmtMoney(o.total) + ' с</td></tr>';
    }).join('') : emptyRow(9)) +
    moreRow(items.length, d.list.totalItems, 9) + '</tbody></table></div></div>';
}

export default {
  live: ['orders'],
  async render(root, alive) {
    const preset = takeTab('orders'); if (preset) { st.tab = preset; st.limit = 50; }
    const d = await load();
    if (!alive()) return;
    root.innerHTML = view(d);
    root.onclick = e => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; st.limit = 50; rerender(); return; }
      if (e.target.closest('[data-more]')) { st.limit += 50; rerender(); return; }
      const o = e.target.closest('[data-order]'); if (o) openOrder(o.dataset.order);
    };
    root.oninput = debounce(e => { if (e.target.id === 'q') { st.q = e.target.value.trim(); st.limit = 50; rerender(); } }, 350);
  }
};

// ---------- Карточка заказа ----------
export async function openOrder(id) {
  drawerLoading('order:' + id, () => openOrder(id));
  let o, items;
  try {
    [o, items] = await Promise.all([
      pb.collection('orders').getOne(id, { expand: 'shop,supplier,reject_reason' }),
      pb.collection('order_items').getFullList({ filter: f('order = {:id}', { id }), sort: 'created' }),
    ]);
  } catch (ex) { drawer('<h3>Заказ</h3>', '<div class="empty">' + esc(errText(ex)) + '</div>', ''); return; }
  if (!drawerWants('order:' + id)) return;
  const shop = o.expand?.shop || {}, sup = o.expand?.supplier || {};
  const hist = [['Заказ создан', fmtDateTime(o.created), '']];
  if (o.accepted_at) hist.push(['Поставщик принял', fmtDateTime(o.accepted_at), '']);
  if (o.delivered_at) hist.push(['Доставлен' + (o.courier_name ? ', ' + o.courier_name : ''), fmtDateTime(o.delivered_at), '']);
  if (o.paid_at) hist.push(['Оплата отмечена', fmtDateTime(o.paid_at), '']);
  if (o.status === 'rejected') hist.push([o.reject_reason ? 'Поставщик отклонил: ' + (o.expand?.reject_reason?.text || '') : 'Отменён Zakup.KG', [o.reject_comment, fmtDateTime(o.updated)].filter(Boolean).join(', '), 'red']);
  const head = '<h3>Заказ № ' + orderNo(o.number) + '</h3><div class="row" style="margin-top:6px">' + orderTag(o) + payTag(o).replace('<span class="muted">—</span>', '') + '</div>';
  const body = '<div class="sec"><h4>Стороны</h4><div class="kv"><span>Магазин</span><span><button class="linkbtn" data-co2="' + shop.id + '">' + esc(shop.name) + '</button></span><span>Поставщик</span><span><button class="linkbtn" data-co2="' + sup.id + '">' + esc(sup.name) + '</button></span>' +
    '<span>Оплата</span><span>' + (o.payment === 'defer' ? 'В отсрочку на ' + (o.defer_days || 15) + ' дн.' : 'Сразу при получении') + '</span>' +
    '<span>Желаемая дата</span><span>' + (o.wanted_date ? fmtDate(o.wanted_date) : muted('—')) + '</span><span>Поставка</span><span>' + (o.delivery_date ? fmtDate(o.delivery_date) : muted('не назначена')) + '</span>' +
    (o.courier_name ? '<span>' + (o.status === 'delivered' ? 'Доставил' : 'Доставщик') + '</span><span>' + esc(o.courier_name) + '</span>' : '') + '</div></div>' +
    '<div class="sec"><h4>Товары</h4><div class="list">' + items.map(it => '<div><span class="grow cell2"><b>' + esc(it.name) + '</b><span>' + esc([it.volume_text, it.qty + ' ' + it.unit + ' × ' + fmtMoney(it.price) + ' с'].filter(Boolean).join(', ')) + '</span>' +
      (it.ordered_qty > it.qty ? '<span style="color:var(--red)">Заказано ' + it.ordered_qty + ', не принято ' + Math.round((it.ordered_qty - it.qty) * 1000) / 1000 + ' ' + esc(it.unit) + ': ' + (REFUSE[it.refuse_reason] || 'другое') + '</span>' : '') + '</span><span class="mono bold">' + fmtMoney(it.qty * it.price) + ' с</span></div>').join('') +
    '<div><span class="grow bold">Итого</span><span class="mono bold">' + fmtMoney(o.total) + ' с</span></div></div></div>' +
    '<div class="sec"><h4>История</h4><div class="timeline">' + hist.map(([t, w, k]) => '<div class="tl"><span class="dot' + (k ? ' ' + k : '') + '"></span><div class="cell2"><b>' + esc(t) + '</b><span>' + esc(w) + '</span></div></div>').join('') +
    (o.status === 'new' ? '<div class="tl"><span class="dot grey"></span><div class="cell2"><b>Ждём ответа поставщика</b><span>' + fmtAgo(o.created) + '</span></div></div>' : '') + '</div></div>';
  let foot = sup.phone ? '<a class="btn ghost" href="tel:' + esc(sup.phone) + '">Позвонить поставщику: ' + esc(fmtPhone(sup.phone)) + '</a>' : '';
  if (o.status === 'new' || o.status === 'in_work') foot += '<button class="btn red ghost" id="d-cancel">Отменить заказ</button>';
  drawer(head, body, foot);

  document.querySelectorAll('#drawer-root [data-co2]').forEach(b => { b.onclick = () => openCompany(b.dataset.co2); });
  const c = $('#d-cancel');
  if (c) c.onclick = () => reasonModal('Отменить заказ № ' + orderNo(o.number) + '?', 'Отменить заказ', 'red', 'Причину увидят магазин и поставщик', async v => {
    const r = await act(() => pb.collection('orders').update(id, { status: 'rejected', reject_comment: v }), 'Заказ отменён, магазин и поставщик получили уведомление');
    if (r) { rerender(); openOrder(id); } return r;
  });
}
