// Компании: проверка новых, блокировка, запросы на изменение данных.
import {
  pb, $, esc, tag, muted, ic, count, and, or, bySearch, like, f, act, toast, rerender, takeTab, debounce, fmtDate, fmtAgo, fmtMoney, fmtPhone,
  tabs, searchBox, moreRow, emptyRow, drawer, drawerLoading, drawerWants, closeDrawer, reasonModal, confirmModal, coTag, CO_TYPE, ROLE, errText
} from '../core.js';

const FILTERS = [
  ['all', 'Все', ''],
  ['pending', 'На проверке', "status = 'pending'"],
  ['supplier', 'Поставщики', "type = 'supplier'"],
  ['shop', 'Магазины', "type = 'shop'"],
  ['rejected', 'Отклонены', "status = 'rejected'"],
  ['blocked', 'Заблокированы', "status = 'blocked'"],
];
const FIELD = { name: 'Название', inn: 'ИНН', address: 'Адрес', city: 'Город', phone: 'Телефон' };
const st = { tab: 'all', q: '', limit: 50 };
// После отказа компания исправила данные и отправила заявку снова: прошлая причина хранится до нового решения
const isAgain = c => c.status === 'pending' && !!c.block_reason;

// В запросе на изменение поле хранится как {old, new} или просто новым значением.
const oldNew = v => v !== null && typeof v === 'object' && 'new' in v ? [v.old, v.new] : [null, v];
const diffRow = (k, v) => { const [o, n] = oldNew(v); return '<span class="small" style="color:var(--text)">' + (FIELD[k] || esc(k)) + ': <s class="muted">' + esc(o || '—') + '</s> → <b>' + esc(n) + '</b></span>'; };

async function load() {
  const search = st.q ? or(bySearch(st.q), f('inn ~ {:q} || phone ~ {:q}', { q: st.q }), like(st.q, 'address')) : '';
  const cur = FILTERS.find(x => x[0] === st.tab)[2];
  const [counts, list, reqs] = await Promise.all([
    Promise.all(FILTERS.map(x => count('companies', and(x[2], search)))),
    pb.collection('companies').getList(1, st.limit, { filter: and(cur, search), sort: '-created', expand: 'users_via_company' }),
    pb.collection('profile_change_requests').getFullList({ filter: "status = 'new'", sort: 'created', expand: 'company,requested_by' }),
  ]);
  return { counts: Object.fromEntries(FILTERS.map((x, i) => [x[0], counts[i]])), list, reqs };
}

function reqView(reqs) {
  if (!reqs.length) return '';
  return '<div class="card"><div class="between"><h2>Изменение данных</h2><span class="xs muted">компания просит поменять реквизиты; после одобрения они меняются в приложении</span></div><div class="list">' +
    reqs.map(r => '<div style="align-items:flex-start;flex-wrap:wrap"><span class="grow cell2"><b>' + esc(r.expand?.company?.name) + '</b><span>' + esc((r.expand?.requested_by?.name || '') + ', ' + fmtAgo(r.created)) + '</span>' +
      Object.entries(r.changes || {}).map(([k, v]) => diffRow(k, v)).join('') +
      '</span><span class="row"><button class="btn ghost sm" data-reqno="' + r.id + '">Отклонить</button><button class="btn sm" data-reqok="' + r.id + '">Одобрить</button></span></div>').join('') + '</div></div>';
}

function view(d) {
  const items = d.list.items;
  return reqView(d.reqs) +
    '<div class="card"><div class="toolbar">' + tabs(FILTERS, st.tab, d.counts) + '<span class="grow"></span>' + searchBox(st.q, 'Название, ИНН, адрес') + '</div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>Компания</th><th>Тип</th><th>ИНН</th><th>Статус</th><th>Аккаунты</th><th>Регистрация</th></tr></thead><tbody>' +
    (items.length ? items.map(c => '<tr data-co="' + c.id + '"><td><span class="cell2"><b>' + esc(c.name) + '</b><span>' + esc([c.city, c.address].filter(Boolean).join(', ')) + '</span></span></td><td>' + CO_TYPE[c.type] + '</td><td class="mono">' + esc(c.inn) + '</td><td>' + coTag(c.status) + (isAgain(c) ? ' ' + tag('Повторная', 'blue') : '') + '</td><td>' + (c.expand?.users_via_company?.length || 0) + '</td><td>' + fmtDate(c.created) + '</td></tr>').join('') : emptyRow(6)) +
    moreRow(items.length, d.list.totalItems, 6) + '</tbody></table></div></div>';
}

async function decide(id, ok) {
  if (ok) return act(() => pb.collection('profile_change_requests').update(id, { status: 'approved' }), 'Данные компании обновлены').then(rerender);
  reasonModal('Отклонить изменения?', 'Отклонить', 'red', 'Компания увидит эту причину в приложении', async v => {
    const r = await act(() => pb.collection('profile_change_requests').update(id, { status: 'rejected', reject_reason: v }), 'Изменения отклонены');
    if (r) rerender(); return r;
  });
}

export default {
  live: ['companies', 'profile_change_requests', 'users'],
  async render(root, alive) {
    const preset = takeTab('companies'); if (preset) { st.tab = preset; st.limit = 50; }
    const d = await load();
    if (!alive()) return;
    root.innerHTML = view(d);
    root.onclick = e => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; st.limit = 50; rerender(); return; }
      if (e.target.closest('[data-more]')) { st.limit += 50; rerender(); return; }
      const ok = e.target.closest('[data-reqok]'); if (ok) { decide(ok.dataset.reqok, true); return; }
      const no = e.target.closest('[data-reqno]'); if (no) { decide(no.dataset.reqno, false); return; }
      const c = e.target.closest('[data-co]'); if (c) openCompany(c.dataset.co);
    };
    root.oninput = debounce(e => { if (e.target.id === 'q') { st.q = e.target.value.trim(); st.limit = 50; rerender(); } }, 350);
  }
};

// ---------- Карточка компании ----------
export async function openCompany(id) {
  drawerLoading('co:' + id, () => openCompany(id));
  let c, staff, ordersN, debts, fixes = null;
  try {
    [c, staff, ordersN, debts] = await Promise.all([
      pb.collection('companies').getOne(id),
      pb.collection('users').getFullList({ filter: f('company = {:id}', { id }), sort: 'role,name' }),
      count('orders', f('shop = {:id} || supplier = {:id}', { id })),
      pb.collection('debts').getFullList({ filter: f('shop = {:id} || supplier = {:id}', { id }) }),
    ]);
    // Что компания исправила в повторной заявке: сервер записывает «было → стало» (pb_hooks/reapply.pb.js)
    if (isAgain(c)) {
      const last = await pb.collection('profile_change_requests').getList(1, 1, { filter: f("company = {:id} && status = 'approved' && decided_by = ''", { id }), sort: '-created', skipTotal: true });
      if (last.items.length) fixes = Object.entries(last.items[0].changes || {}).filter(([, v]) => { const [o, n] = oldNew(v); return o !== n; });
    }
  } catch (ex) { drawer('<h3>Компания</h3>', '<div class="empty">' + esc(errText(ex)) + '</div>', ''); return; }
  if (!drawerWants('co:' + id)) return;
  const debt = debts.reduce((a, x) => a + x.sum, 0);
  const head = '<h3>' + esc(c.name) + '</h3><div class="row" style="margin-top:6px">' + coTag(c.status) + tag(CO_TYPE[c.type], 'blue') + '</div>';
  let body = '<div class="sec"><h4>Реквизиты</h4><div class="kv"><span>ИНН</span><span class="mono">' + esc(c.inn) + '</span><span>Адрес</span><span>' + esc([c.city, c.address].filter(Boolean).join(', ')) + '</span><span>Телефон</span><span class="mono">' + (c.phone ? '<a class="linkbtn" href="tel:' + esc(c.phone) + '">' + esc(fmtPhone(c.phone)) + '</a>' : muted('—')) + '</span><span>Регистрация</span><span>' + fmtDate(c.created) + '</span>' +
    (c.type === 'supplier' ? '<span>Срок доставки</span><span>' + (c.delivery_days || 0) + ' дн.</span>' : '') + '</div></div>' +
    '<div class="sec"><h4>Работа</h4><div class="kv"><span>Заказов</span><span>' + ordersN + '</span><span>' + (c.type === 'supplier' ? 'Долг магазинов' : 'Долг поставщикам') + '</span><span>' + (debt ? '<b>' + fmtMoney(debt) + ' с</b>' : '0') + '</span></div></div>';
  if (c.status === 'blocked' && c.block_reason) body += '<div class="lock" style="background:var(--red-bg);color:var(--red)">' + ic('i-lock') + 'Заблокирована: ' + esc(c.block_reason) + '</div>';
  body += '<div class="sec"><h4>Аккаунты</h4>' + (staff.length ? '<div class="list">' + staff.map(u => '<div><span class="grow cell2"><b>' + esc(u.name) + '</b><span>' + ROLE[u.role] + ', ' + (u.last_login ? 'вход ' + fmtAgo(u.last_login) : 'ещё не входил') + '</span></span>' + (u.blocked ? tag('Заблокирован', 'red') : '') + '</div>').join('') + '</div>' : '<span class="muted small">Нет аккаунтов</span>') + '</div>';
  if (isAgain(c)) body += '<div class="lock"><span>Повторная заявка. В прошлый раз отклонена: <b>' + esc(c.block_reason) + '</b></span></div>' +
    (fixes ? '<div class="sec"><h4>Что исправила компания</h4>' + (fixes.length ? '<span class="cell2">' + fixes.map(([k, v]) => diffRow(k, v)).join('') + '</span>' : '<span class="muted small">Данные не изменились</span>') + '</div>' : '');
  if (c.status === 'rejected') body += '<div class="lock" style="background:var(--red-bg);color:var(--red)">' + ic('i-x') + '<span>Заявка отклонена' + (c.block_reason ? ': <b>' + esc(c.block_reason) + '</b>' : '') + '<br>Компания видит причину и может отправить заявку снова</span></div>';
  if (c.status === 'pending') body += '<div class="sec"><h4>Проверка</h4><div class="list"><div>' + ic('i-check', ' style="color:var(--green)"') + '<span class="grow">ИНН из 14 цифр: проверьте в базе налоговой</span></div><div>' + ic('i-check', ' style="color:var(--green)"') + '<span class="grow">Позвоните по телефону, подтвердите заявку и адрес</span></div></div></div>';
  let foot = '';
  if (c.status === 'pending') foot = '<button class="btn" id="d-ok">' + ic('i-check') + 'Подтвердить</button><button class="btn red ghost" id="d-no">Отклонить</button>';
  if (c.status === 'rejected') foot = '<button class="btn" id="d-ok">' + ic('i-check') + 'Подтвердить</button><button class="btn red ghost" id="d-block">Заблокировать</button>';
  if (c.status === 'active') foot = '<button class="btn red ghost" id="d-block">Заблокировать</button>';
  if (c.status === 'blocked') foot = '<button class="btn ghost" id="d-unblock">Разблокировать</button>';
  drawer(head, body, foot);

  const set = (data, okText) => act(() => pb.collection('companies').update(id, data), okText).then(r => { if (r) { rerender(); openCompany(id); } return r; });
  // Решение по заявке — по данным из этой карточки. Компания успела их изменить: сервер не примет, показываем карточку заново.
  const seen = { name: c.name, inn: c.inn, city: c.city, address: c.address, phone: c.phone };
  const decideCo = async (data, okText) => {
    try { await pb.collection('companies').update(id, { ...data, seen }); toast(okText); }
    catch (ex) { toast(errText(ex), true); if (ex.status !== 400) return false; }
    rerender(); openCompany(id); return true;
  };
  const on = (sel, fn) => { const b = $(sel); if (b) b.onclick = fn; };
  on('#d-ok', () => confirmModal('Подтвердить компанию?', 'Компания сможет работать в приложении: ' + (c.type === 'supplier' ? 'выкладывать товары и принимать заказы.' : 'делать заказы.'), 'Подтвердить', '', () => decideCo({ status: 'active', block_reason: '' }, 'Компания подтверждена')));
  on('#d-no', () => reasonModal('Отклонить заявку?', 'Отклонить', 'red', 'Компания увидит причину, исправит данные и отправит заявку снова', v => decideCo({ status: 'rejected', block_reason: v }, 'Заявка отклонена')));
  on('#d-block', () => reasonModal('Заблокировать компанию?', 'Заблокировать', 'red', 'Все аккаунты компании потеряют доступ', v => set({ status: 'blocked', block_reason: v }, 'Компания заблокирована, вход в приложение закрыт')));
  on('#d-unblock', () => confirmModal('Разблокировать компанию?', 'Аккаунты компании снова смогут войти.', 'Разблокировать', '', () => set({ status: 'active', block_reason: '' }, 'Компания разблокирована')));
}
