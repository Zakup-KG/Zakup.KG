// Пользователи приложения: поиск, блокировка, сброс пароля, заявки «Забыли пароль».
import {
  pb, $, esc, tag, muted, ic, count, and, or, byCompany, bySearch, f, act, rerender, debounce, fmtAgo, fmtDate, fmtPhone, maskPhone,
  tabs, searchBox, moreRow, emptyRow, drawer, drawerLoading, drawerWants, reasonModal, confirmModal, passwordModal, modal, modalButtons, modalError, ROLE, errText
} from '../core.js';
import { openCompany } from './companies.js';
import { KINDS } from './documents.js';

const FILTERS = [
  ['all', 'Все', ''],
  ['shop', 'Магазины', "role = 'shop'"],
  ['supplier', 'Поставщики', "role = 'supplier'"],
  ['courier', 'Доставщики', "role = 'courier'"],
  ['blocked', 'Заблокированы', 'blocked = true'],
];
const st = { tab: 'all', q: '', limit: 50 };
const shown = new Set(); // кому показан полный номер (до перезагрузки страницы)
const phones = {};

async function load() {
  const digits = st.q.replace(/\D/g, '');
  const search = st.q ? or(bySearch(st.q), digits.length >= 3 && f('phone ~ {:d}', { d: digits }), await byCompany(st.q, 'company')) : '';
  const cur = FILTERS.find(x => x[0] === st.tab)[2];
  const [counts, list, resets] = await Promise.all([
    Promise.all(FILTERS.map(x => count('users', and(x[2], search)))),
    pb.collection('users').getList(1, st.limit, { filter: and(cur, search), sort: '-created', expand: 'company' }),
    pb.collection('support_tickets').getFullList({ filter: "kind = 'password_reset' && status = 'open'", sort: 'created' }),
  ]);
  return { counts: Object.fromEntries(FILTERS.map((x, i) => [x[0], counts[i]])), list, resets };
}

const statusTag = u => u.blocked ? tag('Заблокирован', 'red') : u.expand?.company?.status === 'blocked' ? tag('Компания заблокирована', 'red') : u.expand?.company?.status === 'rejected' ? tag('Заявка отклонена', 'red') : tag('Активен', 'green');
const phoneCell = u => shown.has(u.id) ? esc(fmtPhone(phones[u.id] || u.phone)) : esc(maskPhone(u.phone));

function view(d) {
  const items = d.list.items;
  return (d.resets.length ? '<div class="card"><div class="between"><h2>Заявки на сброс пароля</h2><span class="xs muted">позвоните, проверьте, что это владелец номера, и выдайте временный пароль</span></div><div class="list">' +
    d.resets.map(r => '<div><span class="grow cell2"><b class="mono">' + esc(fmtPhone(r.phone)) + '</b><span>' + fmtAgo(r.created) + '</span></span><button class="btn ghost sm" data-pwclose="' + r.id + '">Закрыть</button><button class="btn sm" data-pwreq="' + r.id + '">Выдать пароль</button></div>').join('') + '</div></div>' : '') +
    '<div class="card"><div class="toolbar">' + tabs(FILTERS, st.tab, d.counts) + '<span class="grow"></span>' + searchBox(st.q, 'Имя, телефон, компания') + '</div>' +
    '<span class="xs muted">Телефоны скрыты. Полный номер открывается в карточке и записывается в журнал.</span>' +
    '<div class="tbl-wrap"><table><thead><tr><th>Имя</th><th>Компания</th><th>Роль</th><th>Телефон</th><th>Последний вход</th><th>Статус</th></tr></thead><tbody>' +
    (items.length ? items.map(u => '<tr data-user="' + u.id + '"><td class="bold">' + esc(u.name) + '</td><td>' + (u.expand?.company ? esc(u.expand.company.name) : muted('нет компании')) + '</td><td>' + ROLE[u.role] + '</td><td class="mono">' + phoneCell(u) + '</td><td>' + (u.last_login ? fmtAgo(u.last_login) : muted('не входил')) + '</td><td>' + statusTag(u) + '</td></tr>').join('') : emptyRow(6)) +
    moreRow(items.length, d.list.totalItems, 6) + '</tbody></table></div></div>';
}

// Заявка «Забыли пароль»: найти аккаунт по номеру, выдать пароль, закрыть заявку.
async function handleReset(ticketId) {
  let t, user;
  try {
    t = await pb.collection('support_tickets').getOne(ticketId);
    const digits = String(t.phone || '').replace(/\D/g, '').slice(-9);
    user = digits.length === 9 ? (await pb.collection('users').getList(1, 1, { filter: f('phone = {:a} || phone = {:b}', { a: '+996' + digits, b: '996' + digits }) })).items[0] : null;
  } catch (ex) { return act(() => Promise.reject(ex)); }
  if (!user) {
    return confirmModal('Аккаунт не найден', 'Номера ' + esc(fmtPhone(t.phone)) + ' нет среди пользователей. Закрыть заявку?', 'Закрыть заявку', '', async () => {
      const r = await act(() => pb.collection('support_tickets').update(ticketId, { status: 'closed' }), 'Заявка закрыта'); if (r) rerender(); return r;
    });
  }
  passwordModal(user.name + ', ' + fmtPhone(user.phone), async pw => {
    const r = await act(async () => {
      await pb.collection('users').update(user.id, { password: pw, passwordConfirm: pw });
      await pb.collection('support_tickets').update(ticketId, { status: 'closed' });
    }, 'Пароль сохранён. Сообщите его по телефону');
    if (r) rerender(); return r;
  });
}

export default {
  live: ['users', 'support_tickets'],
  async render(root, alive) {
    const d = await load();
    if (!alive()) return;
    root.innerHTML = view(d);
    root.onclick = e => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; st.limit = 50; rerender(); return; }
      if (e.target.closest('[data-more]')) { st.limit += 50; rerender(); return; }
      const pr = e.target.closest('[data-pwreq]'); if (pr) { handleReset(pr.dataset.pwreq); return; }
      const pc = e.target.closest('[data-pwclose]'); if (pc) {
        confirmModal('Закрыть заявку без нового пароля?', 'Например, если не удалось дозвониться или это не владелец номера.', 'Закрыть', '', async () => { const r = await act(() => pb.collection('support_tickets').update(pc.dataset.pwclose, { status: 'closed' }), 'Заявка закрыта'); if (r) rerender(); return r; });
        return;
      }
      const u = e.target.closest('[data-user]'); if (u) openUser(u.dataset.user);
    };
    root.oninput = debounce(e => { if (e.target.id === 'q') { st.q = e.target.value.trim(); st.limit = 50; rerender(); } }, 350);
  }
};

// ---------- Карточка пользователя ----------
export async function openUser(id) {
  drawerLoading('user:' + id, () => openUser(id));
  let u, docs, accepted;
  try {
    [u, docs, accepted] = await Promise.all([
      pb.collection('users').getOne(id, { expand: 'company' }),
      pb.collection('legal_documents').getFullList({ sort: '-published_at', fields: 'id,kind,version,published_at' }),
      pb.collection('document_acceptances').getFullList({ filter: f('user = {:id}', { id }), expand: 'document' }),
    ]);
  } catch (ex) { drawer('<h3>Пользователь</h3>', '<div class="empty">' + esc(errText(ex)) + '</div>', ''); return; }
  if (!drawerWants('user:' + id)) return;
  const now = new Date();
  // Действующая версия каждого документа и что принял пользователь.
  const docRows = KINDS.map(([kind, name]) => {
    const cur = docs.find(d => d.kind === kind && new Date(d.published_at.replace(' ', 'T')) <= now);
    if (!cur) return '';
    const mine = accepted.filter(a => a.expand?.document?.kind === kind).sort((a, b) => a.created < b.created ? 1 : -1)[0];
    const ok = accepted.some(a => a.document === cur.id);
    return '<div><span class="grow">' + name + '</span>' + (ok ? tag(cur.version, 'green') : tag(mine ? 'принял ' + mine.expand.document.version + ', нужна ' + cur.version : 'не принял ' + cur.version, 'amber')) + '</div>';
  }).join('');
  const co = u.expand?.company;
  const head = '<h3>' + esc(u.name) + '</h3><div class="row" style="margin-top:6px">' + statusTag(u) + tag(ROLE[u.role], 'blue') + '</div>';
  const body = '<div class="sec"><h4>Профиль</h4><div class="kv"><span>Компания</span><span>' + (co ? '<button class="linkbtn" data-co2="' + co.id + '">' + esc(co.name) + '</button>' : muted('нет')) + '</span><span>Роль</span><span>' + ROLE[u.role] + '</span>' +
    '<span>Телефон</span><span class="row"><span class="mono">' + phoneCell(u) + '</span>' + (shown.has(u.id) ? '' : '<button class="linkbtn" id="u-show">Показать</button>') + '</span>' +
    '<span>Последний вход</span><span>' + (u.last_login ? fmtAgo(u.last_login) : muted('не входил')) + '</span><span>Регистрация</span><span>' + fmtDate(u.created) + '</span>' +
    (u.blocked ? '<span>Причина блокировки</span><span>' + esc(u.block_reason || '—') + '</span>' : '') + '</div></div>' +
    '<div class="sec"><h4>Принятые документы</h4>' + (docRows ? '<div class="list">' + docRows + '</div>' : '<span class="small muted">Документов пока нет</span>') + '</div>';
  const foot = '<button class="btn ghost" id="u-reset">Сбросить пароль</button><button class="btn ghost" id="u-sess">Завершить сеансы</button>' +
    (u.blocked ? '<button class="btn ghost" id="u-unblock">Разблокировать</button>' : '<button class="btn red ghost" id="u-block">Заблокировать</button>');
  drawer(head, body, foot);

  const again = () => { rerender(); openUser(id); };
  const on = (sel, fn) => { const b = $(sel); if (b) b.onclick = fn; };
  on('[data-co2]', () => openCompany(co.id));
  on('#u-show', async () => {
    const r = await act(() => pb.send('/api/zakup/users/' + id + '/phone', { method: 'POST' }));
    if (r && r.phone) { phones[id] = r.phone; shown.add(id); again(); }
  });
  on('#u-reset', () => passwordModal(u.name, async pw => {
    const r = await act(() => pb.collection('users').update(id, { password: pw, passwordConfirm: pw }), 'Пароль сохранён, сеансы завершены. Сообщите пароль по телефону');
    if (r) again(); return r;
  }));
  on('#u-sess', () => confirmModal('Завершить все сеансы?', 'Приложение на всех устройствах этого пользователя покажет экран входа.', 'Завершить', '', () =>
    act(() => pb.send('/api/zakup/users/' + id + '/logout', { method: 'POST' }), 'Сеансы завершены')));
  on('#u-block', () => reasonModal('Заблокировать пользователя?', 'Заблокировать', 'red', 'Пользователь не сможет войти в приложение', async v => {
    const r = await act(() => pb.collection('users').update(id, { blocked: true, block_reason: v }), 'Пользователь заблокирован, вход закрыт');
    if (r) again(); return r;
  }));
  on('#u-unblock', () => confirmModal('Разблокировать пользователя?', '', 'Разблокировать', '', async () => {
    const r = await act(() => pb.collection('users').update(id, { blocked: false, block_reason: '' }), 'Пользователь разблокирован');
    if (r) again(); return r;
  }));
}
