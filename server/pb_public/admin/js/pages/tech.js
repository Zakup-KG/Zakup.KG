// Функции приложения: переключатели из коллекции settings.
import { pb, esc, act, rerender, confirmModal, tag } from '../core.js';

const TITLES = {
  accept_orders: ['Приём заказов', 'Выключено — магазины не могут отправить новый заказ'],
  urgent_orders: ['Срочные заказы', 'Выключено — нельзя отметить заказ срочным'],
  qr_delivery: ['Доставка по QR', 'Подтверждение доставки по QR-коду'],
};

export default {
  live: [],
  async render(root, alive) {
    const [settings, health] = await Promise.all([
      pb.collection('settings').getFullList({ sort: 'key' }),
      pb.health.check().then(() => true).catch(() => false),
    ]);
    if (!alive()) return;
    root.innerHTML = '<div class="svc"><div><span class="row bold"><span class="sdot' + (health ? '' : ' bad') + '"></span>Сервер</span><span class="xs muted">' + (health ? 'работает' : 'не отвечает') + '</span></div>' +
      '<div><span class="row bold"><span class="sdot"></span>Админка</span><span class="xs muted">' + esc(location.host) + '</span></div></div>' +
      '<div class="card"><div class="between"><h2>Функции приложения</h2><span class="xs muted">меняются в приложении сразу</span></div><div class="list">' +
      settings.map(s => { const t = TITLES[s.key] || [s.key, '']; return '<div><span class="grow cell2"><b>' + esc(t[0]) + '</b><span>' + esc(t[1]) + '</span></span>' + (s.enabled ? '' : tag('Выключено', 'red') + ' ') + '<button class="switch" role="switch" data-flag="' + s.id + '" aria-checked="' + !!s.enabled + '" aria-label="' + esc(t[0]) + '"></button></div>'; }).join('') +
      '</div></div>';
    root.onclick = e => {
      const b = e.target.closest('[data-flag]'); if (!b) return;
      const s = settings.find(x => x.id === b.dataset.flag), t = TITLES[s.key] || [s.key];
      const go = async () => { const r = await act(() => pb.collection('settings').update(s.id, { enabled: !s.enabled }), t[0] + (s.enabled ? ': выключено' : ': включено')); if (r) rerender(); return r; };
      if (s.enabled) confirmModal('Выключить «' + t[0] + '»?', 'Изменение сразу заработает у всех пользователей приложения.', 'Выключить', 'red', go);
      else go();
    };
  }
};
