// Сайт Zakup.KG для магазина, поставщика и доставщика: запуск, живые обновления.
import { pb, S, R, $, $$, toast, nav, openTab, renderNav, syncViewSw } from './core.js';
import { afterLogin, runBoot, showLogin, logout } from './auth.js';
import { refreshUnread } from './common.js';
import './supplier.js';
import { loadCart } from './shop.js';
import './courier.js';
import { initLang } from './i18n.js';

R.openTab = openTab;

// Полоса «компания на проверке» сверху каждого раздела
$$('.screen[data-tab] .body').forEach(b => {
  const d = document.createElement('div');
  d.className = 'banner-off pend-banner'; d.dataset.pending = ''; d.hidden = true;
  d.innerHTML = '<svg class="ic"><use href="#i-help"/></svg><span></span>';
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

// Вернулись на вкладку после перерыва — освежить счётчики
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) R.refreshBadges(); });

// ---------- Старт ----------
syncViewSw(); initLang();
runBoot(async quiet => {
  if (pb.authStore.isValid && pb.authStore.record && pb.authStore.record.collectionName === 'users') {
    try {
      await pb.collection('users').authRefresh();
      if (await afterLogin(false)) return;
      if (nav.cur !== 'a-login') return;   // открыта форма «Завершите регистрацию»
    } catch (ex) { pb.authStore.clear(); }
  }
  showLogin(quiet);
});
export { logout };
