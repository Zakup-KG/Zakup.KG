// Журнал действий сотрудников. Записи пишет сервер, изменить или удалить их нельзя.
import { pb, esc, f, rerender, debounce, fmtDateTime, searchBox, moreRow, emptyRow } from '../core.js';

const st = { q: '', limit: 50 };

export default {
  live: [],
  async render(root, alive) {
    const search = st.q ? f('action ~ {:q} || target ~ {:q} || reason ~ {:q} || admin.name ~ {:q}', { q: st.q }) : '';
    const list = await pb.collection('audit_log').getList(1, st.limit, { filter: search, sort: '-created', expand: 'admin' });
    if (!alive()) return;
    root.innerHTML = '<div class="card"><div class="between"><h2>Журнал действий сотрудников</h2><span class="xs muted">записи нельзя изменить или удалить</span></div><div class="toolbar"><span class="grow"></span>' + searchBox(st.q, 'Действие, объект, сотрудник') + '</div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>Время</th><th>Сотрудник</th><th>Действие</th><th>Объект</th><th>Причина</th></tr></thead><tbody>' +
      (list.items.length ? list.items.map(a => '<tr style="cursor:default"><td class="mono">' + fmtDateTime(a.created) + '</td><td class="bold">' + esc(a.expand?.admin?.name || '—') + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.target) + '</td><td class="muted">' + esc(a.reason || '') + '</td></tr>').join('') : emptyRow(5, st.q ? 'Ничего не найдено' : 'Записей пока нет')) +
      moreRow(list.items.length, list.totalItems, 5) + '</tbody></table></div></div>';
    root.onclick = e => { if (e.target.closest('[data-more]')) { st.limit += 50; rerender(); } };
    root.oninput = debounce(e => { if (e.target.id === 'q') { st.q = e.target.value.trim(); st.limit = 50; rerender(); } }, 350);
  }
};
