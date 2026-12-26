// Вход, регистрация, «Забыли пароль», документы и согласие с ними, выход.
import { pb, S, R, $, $$, esc, toast, sheet, closeSheet, go, openTab, HOME_TAB, errText, fullPhone, phoneMask, safeHTML, store, syncViewSw, renderNav } from './core.js';

const digits = id => $(id).value.replace(/\D/g, '');

// ---------- Поля: телефон и «глаз» пароля ----------
$$('[data-phone]').forEach(i => i.addEventListener('input', () => { i.value = phoneMask(i.value); }));
$$('[data-eye]').forEach(b => b.addEventListener('click', () => {
  const show = b.getAttribute('aria-pressed') !== 'true';
  $$('[data-pw]', b.closest('form')).forEach(i => { i.type = show ? 'text' : 'password'; });
  b.setAttribute('aria-pressed', show); b.classList.toggle('on', show); b.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
}));
$$('[data-auth]').forEach(b => b.addEventListener('click', () => {
  // Ушли из незавершённой регистрации: выйти из аккаунта без компании, чтобы он не мешал новой попытке.
  if (b.dataset.auth === 'a-login' && regComplete) { pb.authStore.clear(); S.me = null; S.role = null; }
  if (b.dataset.auth === 'a-register') setRegMode(false);
  go(b.dataset.auth, b.dataset.auth === 'a-login' ? 'fade' : 'push'); }));

function busy(btn, on, text) { if (!btn) return; if (on) { btn.dataset.t = btn.textContent; btn.textContent = text || 'Подождите…'; btn.disabled = true; } else { btn.textContent = btn.dataset.t || btn.textContent; btn.disabled = false; } }

// ---------- Документы ----------
export const DOC_KINDS = [['agreement', 'Пользовательское соглашение', 'Соглашение'], ['offer', 'Публичная оферта', 'Оферта'], ['privacy', 'Политика конфиденциальности', 'Политика']];
let docsP = null;
// Действующая версия: самая поздняя запись вида с датой публикации не позже сегодня.
export function loadDocs(force) {
  if (docsP && !force) return docsP;
  docsP = pb.collection('legal_documents').getFullList({ sort: '-published_at,-created', filter: pb.filter('published_at <= {:now}', { now: new Date() }) })
    .then(list => { const d = {}; list.forEach(x => { if (!d[x.kind]) d[x.kind] = x; }); S.docs = d; return d; })
    .catch(ex => { docsP = null; throw ex; });
  return docsP;
}
export function docHTML(d) {
  if (!d) return '<p class="muted">Документ пока не опубликован.</p>';
  const ver = '<p class="small muted">Версия ' + esc(d.version) + ' от ' + new Date(String(d.published_at).replace(' ', 'T')).toLocaleDateString('ru-RU') + '</p>';
  const file = d.file ? '<p><a class="btn ghost" href="' + esc(pb.files.getURL(d, d.file)) + '" target="_blank" rel="noopener"><svg class="ic"><use href="#i-pdf"/></svg>Открыть файл документа</a></p>' : '';
  const body = String(d.body || '').replace(/<[^>]*>/g, '').trim() ? safeHTML(d.body) : '';
  return ver + file + body;
}
function openAgree(k) {
  sheet('<button type="button" class="linkbtn top" id="agree-quick">Я уже ознакомился</button>' +
    '<span class="h2">Условия, оферта и политика</span><div class="agree-tabs">' +
    DOC_KINDS.map(([id, , t]) => '<button type="button" data-agr="' + id + '"' + (id === k ? ' class="on"' : '') + '>' + t + '</button>').join('') + '</div>' +
    '<div class="agree-doc doc" id="agree-doc"><p class="muted">Загружаем…</p></div><button type="button" class="btn lg" id="agree-yes">Принять и продолжить</button>');
  loadDocs().then(d => { const box = $('#agree-doc'); if (box) box.innerHTML = docHTML(d[k]); }).catch(ex => { const box = $('#agree-doc'); if (box) box.textContent = 'Не удалось загрузить: ' + errText(ex); });
  const accept = () => { $('#reg-agree').checked = true; closeSheet(); };
  $('#agree-yes').onclick = accept; $('#agree-quick').onclick = accept;
  $$('#sheet-in [data-agr]').forEach(b => { b.onclick = () => openAgree(b.dataset.agr); });
}
$('#agree-open').addEventListener('click', () => openAgree('agreement'));
$('#reg-agree').addEventListener('click', e => { if ($('#reg-agree').checked) { e.preventDefault(); openAgree('agreement'); } });

// Отметить согласие с действующими версиями документов
async function acceptDocs(list) {
  for (const d of list) {
    try { await pb.collection('document_acceptances').create({ user: S.me.id, document: d.id }); } catch (ex) { if (ex.status !== 400) throw ex; }
  }
}
// После входа: есть ли новые версии, с которыми человек ещё не согласился
export async function checkDocs() {
  try {
    const d = await loadDocs(true), cur = Object.values(d);
    if (!cur.length) return;
    const acc = await pb.collection('document_acceptances').getFullList({ filter: pb.filter('user = {:u}', { u: S.me.id }), fields: 'document' });
    const have = new Set(acc.map(a => a.document)), fresh = cur.filter(x => !have.has(x.id));
    if (!fresh.length) return;
    const name = k => (DOC_KINDS.find(x => x[0] === k) || [])[1] || k;
    sheet('<span class="h2">' + (acc.length ? 'Обновлены правила' : 'Примите правила') + '</span><span class="small muted" style="text-align:center;line-height:1.45">' +
      fresh.map(x => esc(name(x.kind)) + ', версия ' + esc(x.version)).join('<br>') + '</span>' +
      '<button type="button" class="btn lg ghost" id="docs-read">Прочитать</button><button type="button" class="btn lg" id="docs-ok">Принимаю</button>');
    $('#docs-read').onclick = () => { closeSheet(); R.openDocs(); };
    $('#docs-ok').onclick = async () => {
      try { await acceptDocs(fresh); closeSheet(); toast('Спасибо, правила приняты'); } catch (ex) { toast(errText(ex), true); }
    };
  } catch (ex) { /* не мешаем работе, спросим при следующем входе */ }
}

// ---------- Вход ----------
const wrongSheet = () => sheet('<span class="h2">Вход недоступен</span><span class="small muted" style="text-align:center;line-height:1.45">Неверный номер или пароль. Проверьте и попробуйте ещё раз.</span>' +
  '<button type="button" class="btn lg ghost" data-close>Понятно</button>');
// Вход закрыт администратором: причина приходит с сервера, рядом — связь с поддержкой.
function closedSheet(ex) {
  const why = (/Причина: ([\s\S]+)/.exec((ex.response && ex.response.message) || '') || [])[1];
  sheet('<span class="h2">Вход закрыт</span>' + (why ? '<span style="text-align:center;line-height:1.45"><span class="muted">Причина:</span> <b class="msg-why">' + esc(why) + '</b></span>' : '') +
    '<span class="small muted" style="text-align:center;line-height:1.45">Если это ошибка или данные нужно исправить, напишите в поддержку Zakup.KG.</span>' +
    R.supportLinks() + '<button type="button" class="btn lg ghost" data-close>Закрыть</button>');
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const d = digits('#login-phone'), pw = $('#login-pw').value;
  if (d.length !== 9 || !pw) { toast('Введите номер (9 цифр) и пароль'); return; }
  const btn = $('#login-form [type=submit]'); busy(btn, true, 'Входим…');
  try {
    await pb.collection('users').authWithPassword(fullPhone(d), pw);
  } catch (ex) {
    busy(btn, false);
    if (ex.status === 400) wrongSheet();
    else if (ex.status === 403) closedSheet(ex);
    else toast(errText(ex), true);
    return;
  }
  busy(btn, false);
  $('#login-pw').value = '';
  await afterLogin(true);
});

// Сеанс открыт: загрузить компанию и справочники, показать нужный раздел.
export async function afterLogin(fresh) {
  const u = pb.authStore.record;
  if (!u || pb.authStore.record.collectionName !== 'users') { pb.authStore.clear(); go('a-login', 'fade'); return false; }
  S.me = u; S.role = u.role;
  // Регистрация оборвалась после создания аккаунта: компанию ещё нужно создать.
  if (!u.company && u.role !== 'courier') { setRegMode(true); go('a-register', 'fade'); toast('Завершите регистрацию: укажите данные компании'); return false; }
  try {
    const [co, cats, reasons, flags] = await Promise.all([
      pb.collection('companies').getOne(u.company),
      pb.collection('categories').getFullList({ filter: 'active = true', sort: 'sort_order,name' }),
      pb.collection('reject_reasons').getFullList({ filter: 'active = true', sort: 'sort_order,text' }),
      pb.collection('settings').getFullList()
    ]);
    S.co = co; S.cats = cats; S.reasons = reasons;
    S.flags = {}; flags.forEach(f => { S.flags[f.key] = f.enabled; });
  } catch (ex) {
    if (ex.status !== 401) toast(errText(ex), true);
    if (ex.status === 401 || ex.status === 404) { logout(true); return false; }
    return false;
  }
  if (u.language && u.language !== store.get('zk-lang', 'ru') && R.setLang) R.setLang(u.language, true);
  syncViewSw(); R.syncHeader && R.syncHeader();
  R.startLive && R.startLive();
  R.refreshBadges && R.refreshBadges();
  openTab(HOME_TAB[S.role]);
  if (fresh) toast('Добро пожаловать!');
  setTimeout(checkDocs, 700);
  return true;
}
export const flag = k => S.flags[k] !== false;

// ---------- Выход ----------
export function logout(expired) {
  R.stopLive && R.stopLive();
  pb.authStore.clear();
  Object.assign(S, { me: null, co: null, role: null, couriers: [], prod: {}, unread: 0, badges: {} });
  closeSheet(); renderNav();
  go('a-login', 'fade');
  if (expired) setTimeout(() => toast('Сеанс закончился, войдите снова', true), 300);
}
// Сервер ответил 401 (сеанс закончился, аккаунт заблокирован): сразу экран входа.
pb.afterSend = (response, data) => { if (response.status === 401 && S.me) setTimeout(() => logout(true), 0); return data; };
document.addEventListener('click', e => {
  if (!e.target.closest('[data-logout]')) return;
  sheet('<span class="h2">Выйти из аккаунта?</span><button type="button" class="btn lg danger" id="logout-yes">Выйти</button><button type="button" class="btn lg ghost" data-close>Отмена</button>');
  $('#logout-yes').onclick = () => logout(false);
});

// ---------- Забыли пароль: заявка администратору ----------
$('#forgot-form').addEventListener('submit', async e => {
  e.preventDefault();
  const d = digits('#forgot-phone');
  if (d.length !== 9) { toast('Введите номер телефона: 9 цифр'); return; }
  const btn = $('#forgot-form [type=submit]'); busy(btn, true);
  try {
    await pb.collection('support_tickets').create({ kind: 'password_reset', phone: fullPhone(d), subject: 'Сброс пароля' }, { headers: { Authorization: '' } });
    $('#forgot-phone').value = ''; go('a-login', 'fade'); toast('Заявка отправлена, администратор свяжется с вами');
  } catch (ex) { toast(errText(ex), true); }
  busy(btn, false);
});

// ---------- Регистрация ----------
let regRole = 'shop', regComplete = false;
function setRegMode(complete) {
  regComplete = complete;
  $('#reg-phone').closest('label').hidden = complete; $('#reg-pw').closest('label').hidden = complete;
  $('#reg-agree').closest('label').hidden = complete;
  $('#reg-role').hidden = complete;
  if (complete && S.me) { regRole = S.me.role; }
  $('#reg-name').placeholder = regRole === 'shop' ? 'Название магазина' : 'Название поставщика';
  $('#reg-addr').placeholder = regRole === 'shop' ? 'Адрес магазина / доставки' : 'Адрес склада';
  $('#reg-form .auth-h').textContent = complete ? 'Осталось указать данные компании' : 'Добро пожаловать в B2B платформу!';
}
$('#reg-role').addEventListener('click', e => {
  const b = e.target.closest('[data-r]'); if (!b) return;
  regRole = b.dataset.r === 'dist' ? 'supplier' : 'shop';
  $$('#reg-role button').forEach(x => x.classList.toggle('on', x === b));
  setRegMode(regComplete);
});
$('#reg-inn').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 14); });
$('#reg-form').addEventListener('submit', async e => {
  e.preventDefault();
  const errs = [], name = $('#reg-name').value.trim(), inn = digits('#reg-inn'), addr = $('#reg-addr').value.trim(), d = digits('#reg-phone'), pw = $('#reg-pw').value;
  if (!name) errs.push('название');
  if (inn.length !== 14) errs.push('ИНН/ПИН из 14 цифр');
  if (!addr) errs.push('адрес');
  if (!regComplete) {
    if (d.length !== 9) errs.push('номер телефона');
    if (pw.length < 8) errs.push('пароль от 8 символов');
    if (!$('#reg-agree').checked) errs.push('согласие с условиями');
  }
  const er = $('#reg-err');
  if (errs.length) { er.textContent = 'Заполните: ' + errs.join(', ') + '.'; er.hidden = false; return; }
  er.hidden = true;
  const btn = $('#reg-form [type=submit]'); busy(btn, true);
  try {
    if (!regComplete) {
      const phone = fullPhone(d);
      // Новая регистрация всегда начинается без входа: старый вход (например, прошлая попытка) мешает создать аккаунт.
      pb.authStore.clear();
      try {
        await pb.collection('users').create({ phone, name, role: regRole, password: pw, passwordConfirm: pw, language: store.get('zk-lang', 'ru') === 'ky' ? 'ky' : 'ru' });
      } catch (ex) {
        // Номер уже есть: возможно, это прошлая незавершённая регистрация с тем же паролем.
        const taken = ex.response && ex.response.data && ex.response.data.phone;
        if (!taken) throw ex;
        try { await pb.collection('users').authWithPassword(phone, pw); } catch (_) { throw new Error('Этот номер уже зарегистрирован. Войдите или восстановите пароль.'); }
        if (pb.authStore.record.company) { pb.authStore.clear(); throw new Error('Этот номер уже зарегистрирован. Войдите или восстановите пароль.'); }
      }
      if (!pb.authStore.isValid) await pb.collection('users').authWithPassword(phone, pw);
      S.me = pb.authStore.record; S.role = S.me.role;
      try { await acceptDocs(Object.values(await loadDocs(true))); } catch (_) {}
      // Аккаунт уже есть. Если компания не сохранится (например, такой ИНН уже есть), человек исправит данные
      // и нажмёт ещё раз: создастся только компания, второй аккаунт не нужен.
      setRegMode(true);
    }
    await pb.collection('companies').create({ name, inn, address: addr, phone: S.me.phone });
    await pb.collection('users').authRefresh();
    S.me = pb.authStore.record;
    ['#reg-name', '#reg-inn', '#reg-addr', '#reg-phone', '#reg-pw'].forEach(k => { $(k).value = ''; }); $('#reg-agree').checked = false;
    busy(btn, false);
    toast('Заявка отправлена. Zakup.KG проверит компанию');
    setRegMode(false);
    await afterLogin(false);
  } catch (ex) {
    busy(btn, false);
    er.textContent = ex instanceof Error && !ex.status ? ex.message : errText(ex); er.hidden = false;
    if (regComplete && S.me) er.textContent += '. Аккаунт уже создан: исправьте данные компании и нажмите ещё раз.';
  }
});

// ---------- Заставка ----------
export function runBoot(then) {
  const boot = $('#boot');
  if (!boot) { then(); return; }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || pb.authStore.isValid) { boot.remove(); then(); return; }
  setTimeout(() => {
    then(true);
    const mark = $('#boot-mark'), target = $('#login-logo');
    const a = mark.getBoundingClientRect(), b = target.getBoundingClientRect();
    boot.classList.add('fly'); void mark.offsetWidth;
    const s = (b.width * .76) / a.width;
    mark.style.transform = 'translate(' + ((b.left + b.width / 2) - (a.left + a.width / 2)) + 'px,' + ((b.top + b.height / 2) - (a.top + a.height / 2)) + 'px) scale(' + s + ')';
    setTimeout(() => { boot.classList.add('gone'); }, 430);
    setTimeout(() => { boot.remove(); }, 720);
  }, 2600);
}
export function showLogin(quiet) {
  $$('.screen').forEach(s => { if (s.id !== 'a-login') s.hidden = true; });
  const el = $('#a-login'); el.hidden = false;
  if (!quiet) { el.classList.remove('fade-in'); void el.offsetWidth; el.classList.add('fade-in'); }
  $('#app').classList.add('in-auth');
}
