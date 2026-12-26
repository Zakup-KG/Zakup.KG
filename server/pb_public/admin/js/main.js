// Админка Zakup.KG: вход, меню, разделы, живые обновления.
import { pb, $, ic, toast, debounce, count, and, setRerender, modalOpen, reopenDrawer, closeDrawer, closeModal, fmtPhone, errorCard } from './core.js';
import home from './pages/home.js';
import companies from './pages/companies.js';
import users from './pages/users.js';
import orders from './pages/orders.js';
import tickets from './pages/tickets.js';
import catalog from './pages/catalog.js';
import dicts from './pages/dicts.js';
import push from './pages/push.js';
import tech from './pages/tech.js';
import audit from './pages/audit.js';
import staff from './pages/staff.js';

// ---------- Меню ----------
const NAV = [
  ['Работа', [['home', 'i-home', 'Главная'], ['companies', 'i-building', 'Компании'], ['users', 'i-users', 'Пользователи'], ['orders', 'i-doc', 'Заказы'], ['tickets', 'i-chat', 'Обращения']]],
  ['Каталог и справочники', [['catalog', 'i-box', 'Каталог'], ['dicts', 'i-list', 'Справочники'], ['push', 'i-bell', 'Рассылки']]],
  ['Система', [['tech', 'i-cpu', 'Функции приложения'], ['audit', 'i-history', 'Журнал действий'], ['staff', 'i-key', 'Сотрудники']]]
];
// Каждый раздел: render(root) рисует страницу; live — коллекции, при изменении которых раздел обновляется сам.
const PAGES = { home, companies, users, orders, tickets, catalog, dicts, push, tech, audit, staff };
const TITLES = {}; NAV.forEach(([, items]) => items.forEach(([k, , t]) => { TITLES[k] = t; }));
const DEFAULT_PAGE = 'home';

let page = DEFAULT_PAGE;
let badges = {};

function renderNav() {
  $('#nav').innerHTML = NAV.map(([h, items]) => '<div class="nav-h">' + h + '</div>' + items.map(([k, i, t]) =>
    '<button class="nav-a' + (k === page ? ' on' : '') + '" data-page="' + k + '">' + ic(i) + t + (badges[k] ? '<span class="cnt">' + badges[k] + '</span>' : '') + '</button>').join('')).join('');
}

// Красные счётчики в меню: что ждёт действия команды.
async function updateBadges() {
  const late = new Date(Date.now() - 2 * 3600e3);
  try {
    const [coPending, coReq, pw, lateOrders, openTickets] = await Promise.all([
      count('companies', "status = 'pending'"),
      count('profile_change_requests', "status = 'new'"),
      count('support_tickets', "kind = 'password_reset' && status = 'open'"),
      count('orders', and("status = 'new'", pb.filter('created <= {:t}', { t: late }))),
      count('support_tickets', "kind = 'question' && status = 'open'"),
    ]);
    badges = { companies: coPending + coReq, users: pw, orders: lateOrders, tickets: openTickets };
    renderNav();
  } catch (ex) { /* счётчики не главное */ }
}

// Перерисовать раздел, сохранив поле, в котором человек печатает.
let renderSeq = 0;
async function render() {
  if (!TITLES[page]) page = DEFAULT_PAGE;
  $('#page-title').textContent = TITLES[page];
  renderNav();
  const root = $('#content');
  const a = document.activeElement, keepId = a && root.contains(a) && a.id ? a.id : null;
  const caret = keepId && 'selectionStart' in a ? a.selectionStart : null;
  root.onclick = null; root.onsubmit = null; root.oninput = null; root.onchange = null;
  const seq = ++renderSeq;
  try {
    await PAGES[page].render(root, () => seq === renderSeq);
  } catch (ex) {
    if (seq === renderSeq) root.innerHTML = errorCard(ex);
  }
  if (keepId && seq === renderSeq) {
    const el = document.getElementById(keepId);
    if (el) { el.focus(); try { if (caret != null) el.setSelectionRange(caret, caret); } catch (ex) {} }
  }
}
setRerender(render);

function go(p) {
  page = TITLES[p] ? p : DEFAULT_PAGE;
  if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
  $('#app').classList.remove('nav-open');
  closeDrawer();
  window.scrollTo(0, 0);
  render();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-page]'); if (b) { go(b.dataset.page); return; }
  const r = e.target.closest('[data-retry]'); if (r) render();
});
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== page && TITLES[h]) go(h); });

// ---------- Живые обновления ----------
// Новые заказы, обращения, компании появляются без обновления страницы.
const LIVE = ['orders', 'companies', 'profile_change_requests', 'support_tickets', 'ticket_messages', 'products', 'users'];
let changed = new Set();
const flush = debounce(() => {
  const cols = changed; changed = new Set();
  updateBadges();
  const live = PAGES[page].live || [];
  if (live.some(c => cols.has(c)) && !modalOpen()) { render(); reopenDrawer(); }
}, 700);
async function subscribe() {
  for (const c of LIVE) {
    try { await pb.collection(c).subscribe('*', () => { changed.add(c); flush(); }); } catch (ex) { /* без живых обновлений тоже работает */ }
  }
}
// Раз в минуту: «без ответа больше 2 ч» меняется со временем, а не от событий.
setInterval(() => { if (!$('#app').hidden) updateBadges(); }, 60000);

// ---------- Вход и выход ----------
const isAdmin = () => pb.authStore.isValid && pb.authStore.record && pb.authStore.record.collectionName === 'admins';

function showLogin(msg) {
  pb.realtime.unsubscribe().catch(() => {});
  $('#boot').hidden = true; $('#app').hidden = true; $('#login').hidden = false;
  closeModal(); closeDrawer();
  const err = $('#login-err'); err.hidden = !msg; err.textContent = msg || '';
  $('#l-pass').value = '';
  $('#l-phone').focus();
}

function showApp() {
  const m = pb.authStore.record;
  $('#boot').hidden = true; $('#login').hidden = true; $('#app').hidden = false;
  $('#me-av').textContent = (m.name || '?').trim().charAt(0).toUpperCase();
  $('#me-name').textContent = m.name || '';
  $('#me-phone').textContent = fmtPhone(m.phone);
  go(location.hash.slice(1));
  updateBadges();
  subscribe();
}

// Сервер отвечает 401 на просроченный или чужой токен: сразу возвращаем на экран входа.
pb.afterSend = (response, data) => {
  if (response.status === 401 && isAdmin()) {
    pb.authStore.clear();
    showLogin('Сеанс закончился, войдите снова');
  }
  return data;
};

$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const digits = $('#l-phone').value.replace(/\D/g, ''), pass = $('#l-pass').value;
  const err = $('#login-err');
  if (digits.length !== 9) { err.textContent = 'Введите номер: 9 цифр после +996'; err.hidden = false; return; }
  if (!pass) { err.textContent = 'Введите пароль'; err.hidden = false; return; }
  const btn = $('#login-btn'); btn.disabled = true; btn.textContent = 'Входим…'; err.hidden = true;
  try {
    await pb.collection('admins').authWithPassword('+996' + digits, pass);
    showApp();
    toast('Вход выполнен');
  } catch (ex) {
    err.textContent = ex.status === 0 ? 'Нет связи с сервером' : ex.status === 429 ? 'Слишком много попыток. Подождите минуту и попробуйте снова' : 'Неверный телефон или пароль, либо доступ отключён';
    err.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = 'Войти';
  }
});

$('#logout').onclick = () => { pb.authStore.clear(); showLogin(); };
$('#theme-btn').onclick = () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('zk-theme', next); } catch (ex) {}
};
$('#burger').onclick = () => $('#app').classList.toggle('nav-open');

// ---------- Запуск ----------
// Если вход сохранён, проверяем его на сервере: отключённого админа или старый токен не пускаем.
(async () => {
  if (!isAdmin()) { pb.authStore.clear(); showLogin(); return; }
  for (let attempt = 0; ; attempt++) {
    try {
      await pb.collection('admins').authRefresh();
      return showApp();
    } catch (ex) {
      if (ex.status === 401) return; // экран входа уже показан (см. pb.afterSend)
      // Сервер перезапускается или нет связи: вход не стираем, пробуем ещё раз, потом предлагаем повторить
      if (ex.status !== 0 && ex.status !== 429 && ex.status < 500) { pb.authStore.clear(); return showLogin(); }
      if (attempt >= 2) {
        $('#boot').innerHTML = '<div class="card" style="align-items:center;text-align:center"><b>Нет связи с сервером</b><span class="muted">Проверьте интернет и попробуйте ещё раз</span><button type="button" class="btn" id="boot-retry">Повторить</button></div>';
        $('#boot-retry').onclick = () => location.reload();
        return;
      }
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
  }
})();
