// Админка Zakup.KG: вход, меню, разделы.
import { pb, $, ic, toast } from './core.js';
import { documentsPage } from './pages/documents.js';

// ---------- Меню ----------
// Разделы без страницы пока показывают заглушку: их переводим на живые данные по очереди.
const NAV = [
  ['Работа', [['home', 'i-home', 'Главная'], ['companies', 'i-building', 'Компании'], ['users', 'i-users', 'Пользователи'], ['orders', 'i-doc', 'Заказы'], ['tickets', 'i-chat', 'Обращения']]],
  ['После пилота', [['catalog', 'i-box', 'Каталог'], ['dicts', 'i-list', 'Справочники'], ['push', 'i-bell', 'Рассылки']]],
  ['Система', [['tech', 'i-cpu', 'Функции приложения'], ['audit', 'i-history', 'Журнал действий'], ['staff', 'i-key', 'Сотрудники']]]
];
const PAGES = { dicts: documentsPage };
const TITLES = {}; NAV.forEach(([, items]) => items.forEach(([k, , t]) => { TITLES[k] = t; }));
const DEFAULT_PAGE = 'dicts';

let page = DEFAULT_PAGE;

function renderNav() {
  $('#nav').innerHTML = NAV.map(([h, items]) => '<div class="nav-h">' + h + '</div>' + items.map(([k, i, t]) =>
    '<button class="nav-a' + (k === page ? ' on' : '') + '" data-page="' + k + '">' + ic(i) + t + (PAGES[k] ? '' : '<span class="soon">скоро</span>') + '</button>').join('')).join('');
}

function soonPage() {
  return '<div class="card soon-card"><h2>Раздел подключаем к базе</h2><span class="muted">Этот раздел переводим на живые данные следующим шагом. Сейчас работает раздел «Справочники»: документы и их версии.</span><button class="btn ghost sm" data-page="dicts">Открыть справочники</button></div>';
}

async function render() {
  if (!TITLES[page]) page = DEFAULT_PAGE;
  $('#page-title').textContent = TITLES[page];
  renderNav();
  const content = $('#content');
  const p = PAGES[page];
  if (!p) { content.innerHTML = soonPage(); return; }
  await p(content);
}

function go(p) {
  page = p;
  if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
  $('#app').classList.remove('nav-open');
  render();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-page]'); if (b) go(b.dataset.page); });

// ---------- Вход и выход ----------
const isAdmin = () => pb.authStore.isValid && pb.authStore.record && pb.authStore.record.collectionName === 'admins';

function showLogin(msg) {
  $('#boot').hidden = true; $('#app').hidden = true; $('#login').hidden = false;
  $('#modal-root').innerHTML = '';
  const err = $('#login-err'); err.hidden = !msg; err.textContent = msg || '';
  $('#l-pass').value = '';
  $('#l-phone').focus();
}

function showApp() {
  const me = pb.authStore.record;
  $('#boot').hidden = true; $('#login').hidden = true; $('#app').hidden = false;
  $('#me-av').textContent = (me.name || '?').trim().charAt(0).toUpperCase();
  $('#me-name').textContent = me.name || '';
  $('#me-phone').textContent = (me.phone || '').replace(/^\+?996(\d{3})(\d{2})(\d{2})(\d{2})$/, '+996 $1 $2 $3 $4');
  const h = location.hash.slice(1);
  go(TITLES[h] ? h : DEFAULT_PAGE);
}

// Сервер отвечает 401 на просроченный или чужой токен: сразу возвращаем на экран входа.
pb.afterSend = (response, data) => {
  if (response.status === 401 && isAdmin()) {
    pb.authStore.clear();
    showLogin('Сеанс закончился, войдите снова');
  }
  return data;
};

// Телефон: вводят 9 цифр после +996, показываем группами «500 99 16 20».
$('#l-phone').addEventListener('input', e => {
  const d = e.target.value.replace(/\D/g, '').replace(/^996(?=\d{9})/, '').slice(0, 9);
  e.target.value = d.replace(/^(\d{3})(\d{0,2})(\d{0,2})(\d{0,2}).*/, (m, a, b, c, x) => [a, b, c, x].filter(Boolean).join(' '));
});
document.addEventListener('click', e => { const w = e.target.closest && e.target.closest('.phone-inp'); if (w && e.target === w) w.querySelector('input').focus(); });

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
    err.textContent = ex.status === 0 ? 'Нет связи с сервером' : 'Неверный телефон или пароль, либо доступ отключён';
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
  try {
    await pb.collection('admins').authRefresh();
    showApp();
  } catch (ex) {
    if (ex.status === 401) return; // экран входа уже показан (см. pb.afterSend)
    pb.authStore.clear();
    showLogin(ex.status === 0 ? 'Нет связи с сервером' : '');
  }
})();
