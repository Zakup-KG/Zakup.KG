// Сайт Zakup.KG для магазина, поставщика и доставщика: запуск, живые обновления.
import { pb, S, R, $, $$, toast, nav, openTab, renderNav, syncViewSw, serverBusy } from './core.js';
import { afterLogin, runBoot, showLogin, logout } from './auth.js';
import { refreshUnread } from './common.js';
import './supplier.js';
import { loadCart } from './shop.js';
import './courier.js';
import { initLang } from './i18n.js';

R.openTab = openTab;

// Полоса «компания на проверке» или «заявка отклонена» сверху каждого раздела
$$('.screen[data-tab] .body').forEach(b => {
  const d = document.createElement('div');
  d.className = 'banner-off pend-banner'; d.dataset.pending = ''; d.hidden = true;
  d.innerHTML = '<svg class="ic"><use href="#i-help"/></svg><div class="pend-in"><span class="pend-t"></span><span class="msg-why" hidden></span>' +
    '<button type="button" class="btn sm-add ghost" data-reapply hidden>Исправить и отправить снова</button></div>';
  b.prepend(d);
});

// Открыть заказ из уведомления — по роли
R.openOrderById = id => {
  if (S.role === 'supplier') R.openSupplierOrder(id);
  else if (S.role === 'shop') R.openShopOrder(id);
  else R.openCourierOrder(id);
};

R.refreshBadges = () => {
  refreshUnread();
  if (S.role === 'shop') { loadCart(); renderNav(); }
  if (S.role === 'supplier') R.supplierBadges();
  if (S.role === 'courier') R.courierLive('orders');
};

// ---------- Живые обновления ----------
// Сервер присылает изменения только тех записей, которые этому аккаунту видно.
let live = [];
const onChange = col => e => {
  if (col === 'notifications') {
    if (e.action === 'create') toast(e.record.text);
    refreshUnread();
    if (nav.cur === 'm-notifs') R.renderNotifs();
    return;
  }
  if (col === 'ticket_messages') {
    if (nav.cur === 's-support') R.renderSupport();
    else if (e.action === 'create' && e.record.admin) toast('Новый ответ поддержки');
    return;
  }
  if (col === 'companies' && S.co && e.record.id === S.co.id) {
    const was = S.co.status; S.co = e.record; renderNav();
    if (was !== S.co.status && S.co.status === 'active') toast('Компания проверена, можно работать');
    if (nav.cur === 's-profile') R.tab_profile();
    if (was !== S.co.status && (nav.cur === 'm-feed' || nav.cur === 'm-catalog')) R['tab_' + nav.cur.slice(2)](); // каталог открылся
    return;
  }
  if (col === 'settings') { S.flags[e.record.key] = e.record.enabled; return; }
  if (S.role === 'supplier') R.supplierLive(col);
  if (S.role === 'shop') R.shopLive(col);
  if (S.role === 'courier') R.courierLive(col);
};
R.startLive = async () => {
  R.stopLive();
  const cols = ['notifications', 'orders', 'ticket_messages', 'companies', 'settings'];
  for (const c of cols) {
    try { live.push(await pb.collection(c).subscribe('*', onChange(c))); } catch (ex) { /* без живых обновлений тоже работает */ }
  }
};
R.stopLive = () => { live.forEach(u => { try { u(); } catch (_) {} }); live = []; };

// Вход общий для всех вкладок этого браузера. Если в другой вкладке вошли другим аккаунтом или вышли,
// эта вкладка перезагружается под тем, кто вошёл: иначе она показывала бы один кабинет, а действовала от другого.
window.addEventListener('storage', e => {
  if (e.key !== 'zk_app_auth' && e.key !== null) return;
  let id = '';
  try { const v = JSON.parse(e.newValue || 'null'); id = v && v.record ? v.record.id : ''; } catch (_) {}
  if (id !== (S.me ? S.me.id : '')) location.reload();
});
// То же при возврате на вкладку: событие могло прийти, пока страница ещё загружалась.
const sameUser = () => { const r = pb.authStore.isValid ? pb.authStore.record : null; return (r ? r.id : '') === (S.me ? S.me.id : ''); };
const checkUser = () => { if (booted && !sameUser() && !document.querySelector('#a-register:not([hidden])')) location.reload(); };
let booted = false;
window.addEventListener('focus', checkUser);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUser(); });

// Вернулись на вкладку после перерыва — освежить счётчики
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) R.refreshBadges(); });

// ---------- Старт ----------
syncViewSw(); initLang();
// Сервер перезапускается или пропал интернет: вход не стираем, пробуем ещё раз, потом показываем «Нет связи» с повтором.
// Раньше обновление страницы в этот момент выкидывало из аккаунта.
const hasLogin = () => pb.authStore.isValid && pb.authStore.record && pb.authStore.record.collectionName === 'users';
async function start(quiet) {
  $('#offline').hidden = true;
  for (let attempt = 0; hasLogin(); attempt++) {
    try {
      await pb.collection('users').authRefresh();
      if (await afterLogin(false)) return;
      if (nav.cur !== 'a-login') return;   // открыта форма «Завершите регистрацию»
      if (!hasLogin()) break;
    } catch (ex) {
      if (!serverBusy(ex)) { pb.authStore.clear(); break; }
    }
    if (attempt >= 2) { $('#offline').hidden = false; return; }
    await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
  }
  showLogin(quiet);
}
$('#offline-retry').addEventListener('click', () => start());
runBoot(start);
setTimeout(() => { booted = true; }, 4000);
export { logout };
