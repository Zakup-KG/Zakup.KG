// Обращения в поддержку: переписка с пользователем, закрытие обращения.
import { pb, $, esc, tag, muted, f, act, rerender, me, fmtAgo, fmtDateTime, fmtPhone, tabs, errText, CO_TYPE } from '../core.js';

const FILTERS = [['open', 'Открытые', "status = 'open'"], ['closed', 'Закрытые', "status = 'closed'"], ['all', 'Все', '']];
const st = { tab: 'open', cur: null, limit: 100 };

async function load() {
  const cond = FILTERS.find(x => x[0] === st.tab)[2];
  const [list, unread] = await Promise.all([
    pb.collection('support_tickets').getList(1, st.limit, { filter: ["kind = 'question'", cond].filter(Boolean).join(' && '), sort: '-updated', expand: 'user,company' }),
    pb.collection('ticket_messages').getFullList({ filter: "read = false && user != ''", fields: 'ticket' }),
  ]);
  const unreadSet = new Set(unread.map(m => m.ticket));
  // Сначала обращения с новыми сообщениями.
  list.items.sort((a, b) => unreadSet.has(b.id) - unreadSet.has(a.id));
  if (!list.items.some(t => t.id === st.cur)) st.cur = list.items[0]?.id || null;
  let msgs = [];
  if (st.cur) {
    msgs = await pb.collection('ticket_messages').getFullList({ filter: f('ticket = {:t}', { t: st.cur }), sort: 'created', expand: 'admin,user' });
    // Открыли обращение — сообщения пользователя прочитаны.
    const fresh = msgs.filter(m => m.user && !m.read);
    if (fresh.length) {
      await Promise.all(fresh.map(m => pb.collection('ticket_messages').update(m.id, { read: true }).catch(() => {})));
      unreadSet.delete(st.cur);
    }
  }
  return { list, unreadSet, msgs };
}

function view(d) {
  const items = d.list.items, cur = items.find(t => t.id === st.cur);
  const who = t => esc([t.expand?.user?.name, t.expand?.company?.name].filter(Boolean).join(', ') || fmtPhone(t.phone));
  const left = '<div class="t-list"><div class="t-filter">' + tabs(FILTERS, st.tab) + '</div>' + (items.length ? items.map(t =>
    '<div class="t-item' + (t.id === st.cur ? ' on' : '') + '" data-ticket="' + t.id + '"><div class="between"><b>' + esc(t.subject) + '</b><span class="xs muted">' + fmtAgo(t.updated) + '</span></div><span class="xs muted">' + who(t) + '</span>' +
    (t.status === 'open' ? tag(d.unreadSet.has(t.id) ? 'Новое сообщение' : 'Открыто', d.unreadSet.has(t.id) ? 'red' : 'amber') : tag('Закрыто', '')) + '</div>').join('') : '<div class="empty">Обращений нет</div>') + '</div>';
  if (!cur) return '<div class="card chat">' + left + '<div class="t-pane"><div class="empty">Выберите обращение</div></div></div>';
  const u = cur.expand?.user, co = cur.expand?.company;
  const pane = '<div class="t-pane"><div class="t-head between"><div class="cell2"><b>' + esc(cur.subject) + '</b><span>' + esc([u?.name, co ? co.name + ' (' + CO_TYPE[co.type] + ')' : '', fmtPhone(cur.phone || u?.phone)].filter(Boolean).join(', ')) + ', создано ' + fmtDateTime(cur.created) + '</span></div>' +
    (cur.status === 'open' ? '<button class="btn ghost sm" id="t-close">Закрыть</button>' : '<button class="btn ghost sm" id="t-open">Открыть снова</button>') + '</div>' +
    '<div class="msgs" id="msgs">' + (d.msgs.length ? d.msgs.map(m => '<div class="msg' + (m.admin ? ' me' : '') + '">' + esc(m.text).replace(/\n/g, '<br>') + '<small>' + (m.admin ? esc(m.expand?.admin?.name || 'Поддержка') + ', ' : '') + fmtDateTime(m.created) + '</small></div>').join('') : '<div class="empty">Сообщений пока нет</div>') + '</div>' +
    (cur.status === 'open' ? '<form class="reply" id="t-reply"><input class="inp" id="t-text" maxlength="4000" placeholder="Ответ пользователю" autocomplete="off"><button class="btn" type="submit">Отправить</button></form>' : '<div class="reply"><span class="small muted">Обращение закрыто. Пользователь может создать новое.</span></div>') + '</div>';
  return '<div class="card chat">' + left + pane + '</div>';
}

export default {
  live: ['support_tickets', 'ticket_messages'],
  async render(root, alive) {
    const d = await load();
    if (!alive()) return;
    const draft = $('#t-text') ? $('#t-text').value : '';
    root.innerHTML = view(d);
    if ($('#t-text') && draft) $('#t-text').value = draft;
    const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight;
    root.onclick = async e => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; st.cur = null; rerender(); return; }
      const it = e.target.closest('[data-ticket]'); if (it) { st.cur = it.dataset.ticket; rerender(); return; }
      if (e.target.closest('#t-close')) { if (await act(() => pb.collection('support_tickets').update(st.cur, { status: 'closed' }), 'Обращение закрыто')) rerender(); return; }
      if (e.target.closest('#t-open')) { if (await act(() => pb.collection('support_tickets').update(st.cur, { status: 'open' }), 'Обращение снова открыто')) { st.tab = 'open'; rerender(); } }
    };
    root.onsubmit = async e => {
      e.preventDefault();
      if (e.target.id !== 't-reply') return;
      const inp = $('#t-text'), v = inp.value.trim(); if (!v) return;
      inp.disabled = true;
      const r = await act(() => pb.collection('ticket_messages').create({ ticket: st.cur, admin: me().id, text: v }), 'Ответ отправлен');
      inp.disabled = false;
      if (r) { inp.value = ''; rerender(); }
    };
  }
};
