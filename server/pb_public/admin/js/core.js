// Общие помощники админки: связь с PocketBase, вывод на экран, окна, уведомления.
import PocketBase from '../vendor/pocketbase.es.mjs';

// Админка лежит на том же сервере, что и PocketBase (папка pb_public/admin).
export const pb = new PocketBase(window.ZK_API || location.origin);
pb.autoCancellation(false);

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const ic = (id, extra) => '<svg class="ic"' + (extra || '') + '><use href="#' + id + '"/></svg>';
export const tag = (t, c, i) => '<span class="tag ' + (c || '') + '">' + (i ? ic(i) : '') + esc(t) + '</span>';

// Даты PocketBase приходят в UTC ("2026-12-01 10:00:00.000Z"). Показываем по времени Бишкека.
const TZ = 'Asia/Bishkek';
export const fmtDate = s => s ? new Date(s.replace(' ', 'T')).toLocaleDateString('ru-RU', { timeZone: TZ }) : '';
export const todayISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ }); // ГГГГ-ММ-ДД

export const fmtSize = b => b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' КБ' : (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';

// Понятный текст ошибки сервера.
export function errText(err) {
  if (!err) return 'Ошибка';
  if (err.status === 0) return 'Нет связи с сервером';
  if (err.status === 401) return 'Сеанс закончился, войдите снова';
  if (err.status === 403) return 'Нет доступа';
  const data = err.response && err.response.data;
  if (data && typeof data === 'object') {
    const first = Object.values(data)[0];
    if (first && first.message) return first.message;
  }
  return (err.response && err.response.message) || err.message || 'Ошибка';
}

let toastT;
export function toast(t, bad) {
  $('#toast-t').textContent = t;
  $('#toast').classList.toggle('bad', !!bad);
  $('#toast').classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => $('#toast').classList.remove('show'), 2800);
}

// Модальное окно. onOk может быть асинхронным; вернёт false — окно остаётся открытым.
export function modal(html, onOk) {
  $('#modal-root').innerHTML = '<div class="modal-bg" data-mclose><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
  const inp = $('#modal-root input:not([type=file]), #modal-root select, #modal-root textarea'); if (inp) inp.focus();
  const ok = $('#m-ok');
  if (ok) ok.onclick = async () => {
    ok.disabled = true;
    try { if ((await onOk()) !== false) closeModal(); }
    finally { ok.disabled = false; }
  };
}
export const closeModal = () => { $('#modal-root').innerHTML = ''; };
$('#modal-root').addEventListener('click', e => {
  if (e.target.matches('[data-mclose]') || e.target.closest('button[data-mclose]')) closeModal();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#modal-root').innerHTML) closeModal(); });
