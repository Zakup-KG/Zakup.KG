// Главная: сводка за сегодня, заказы по дням, что ждёт проверки.
import { pb, esc, tag, goTab, count, and, f, fmtMoney, fmtAgo, waitText, toDate, todayStart, dayISO, orderTag, orderNo, CO_TYPE, emptyRow } from '../core.js';
import { openCompany } from './companies.js';
import { openOrder } from './orders.js';

async function load() {
  const since = todayStart(), late = new Date(Date.now() - 2 * 3600e3);
  const weekAgo = dayISO(new Date(Date.now() - 6 * 864e5));
  const [todayN, total, rejected, pending, lateN, sales, pend, fresh] = await Promise.all([
    count('orders', f('created >= {:d}', { d: since })),
    count('orders', ''),
    count('orders', "status = 'rejected'"),
    count('companies', "status = 'pending'"),
    count('orders', and("status = 'new'", f('created <= {:t}', { t: late }))),
    pb.collection('daily_sales').getFullList({ filter: f('day >= {:d}', { d: weekAgo }) }),
    pb.collection('companies').getList(1, 5, { filter: "status = 'pending'", sort: 'created' }),
    pb.collection('orders').getList(1, 10, { filter: "status = 'new'", sort: 'created', expand: 'shop,supplier' }),
  ]);
  // Заказы по дням: складываем всех поставщиков.
  const days = [];
  for (let i = 6; i >= 0; i--) days.push({ day: dayISO(new Date(Date.now() - i * 864e5)), n: 0, sum: 0 });
  for (const s of sales) { const d = days.find(x => x.day === String(s.day).slice(0, 10)); if (d) { d.n += s.orders_count; d.sum += s.sum; } }
  return { todayN, total, rejected, pending, lateN, days, pend: pend.items, pendTotal: pend.totalItems, fresh: fresh.items };
}

function view(d) {
  const rej = d.total ? Math.round(d.rejected / d.total * 100) : 0;
  const sum7 = d.days.reduce((a, x) => a + x.sum, 0);
  const max = Math.max(5, ...d.days.map(x => x.n));
  return '<div class="kpis">' +
    '<div class="kpi"><span>Заказов сегодня</span><b>' + d.todayN + '</b><i class="muted">по времени Бишкека</i></div>' +
    '<div class="kpi"><span>Всего заказов</span><b>' + fmtMoney(d.total) + '</b><i class="muted">за всё время</i></div>' +
    '<div class="kpi"><span>Сумма за 7 дней</span><b>' + fmtMoney(sum7) + '</b><i class="muted">сом, без отказов</i></div>' +
    '<button class="kpi" data-goto="companies:pending"><span>Новые компании</span><b>' + d.pending + '</b><i class="muted">ждут проверки</i></button>' +
    '<div class="kpi"><span>Доля отказов</span><b>' + rej + '%</b><i class="muted">по всем заказам</i></div>' +
    '<button class="kpi' + (d.lateN ? ' alert' : '') + '" data-goto="orders:late"><span>Без ответа больше 2 ч</span><b>' + d.lateN + '</b><i class="muted">новые заказы</i></button></div>' +
    '<div class="grid3"><div class="card"><div class="between"><h2>Заказы по дням</h2><span class="xs muted">последние 7 дней, без отказов</span></div><div class="bars">' +
    d.days.map((x, i) => '<div class="bar' + (i === 6 ? ' today' : '') + '" title="' + fmtMoney(x.sum) + ' сом"><b>' + x.n + '</b><i style="height:' + Math.max(4, Math.round(x.n / max * 130)) + 'px"></i><span>' + (i === 6 ? 'сегодня' : x.day.slice(8, 10) + '.' + x.day.slice(5, 7)) + '</span></div>').join('') + '</div></div>' +
    '<div class="card"><div class="between"><h2>Ждут проверки</h2><button class="linkbtn" data-goto="companies:pending">Все' + (d.pendTotal > 5 ? ' (' + d.pendTotal + ')' : '') + '</button></div>' +
    (d.pend.length ? '<div class="list">' + d.pend.map(c => '<div style="cursor:pointer" data-co="' + c.id + '"><span class="grow cell2"><b>' + esc(c.name) + '</b><span>' + CO_TYPE[c.type] + ', ' + esc(c.city || c.address) + '</span></span><span class="xs muted">' + fmtAgo(c.created) + '</span></div>').join('') + '</div>' : '<span class="small muted">Новых заявок нет</span>') + '</div></div>' +
    '<div class="card"><div class="between"><h2>Новые заказы</h2><span class="xs muted">ждут ответа поставщика, сначала самые старые</span></div><div class="tbl-wrap"><table><thead><tr><th>№</th><th>Магазин</th><th>Поставщик</th><th>Статус</th><th>Ждёт</th><th class="r">Сумма</th></tr></thead><tbody>' +
    (d.fresh.length ? d.fresh.map(o => {
      const w = Math.round((Date.now() - toDate(o.created)) / 60000);
      return '<tr data-order="' + o.id + '"><td class="bold">' + orderNo(o.number) + '</td><td>' + esc(o.expand?.shop?.name) + '</td><td>' + esc(o.expand?.supplier?.name) + '</td><td>' + orderTag(o) + '</td><td>' + (w >= 120 ? tag(waitText(w), 'red') : waitText(w)) + '</td><td class="r mono bold">' + fmtMoney(o.total) + ' с</td></tr>';
    }).join('') : emptyRow(6, 'Все заказы приняты поставщиками')) + '</tbody></table></div></div>';
}

export default {
  live: ['orders', 'companies'],
  async render(root, alive) {
    const d = await load();
    if (!alive()) return;
    root.innerHTML = view(d);
    root.onclick = e => {
      const g = e.target.closest('[data-goto]'); if (g) { const [p, t] = g.dataset.goto.split(':'); goTab(p, t); return; }
      const c = e.target.closest('[data-co]'); if (c) { openCompany(c.dataset.co); return; }
      const o = e.target.closest('[data-order]'); if (o) openOrder(o.dataset.order);
    };
  }
};
