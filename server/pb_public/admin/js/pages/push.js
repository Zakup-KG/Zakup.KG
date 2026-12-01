// Рассылки: служебное сообщение в колокольчик приложения.
import { pb, $, esc, act, rerender, count, fmtDateTime, confirmModal, emptyRow } from '../core.js';

const AUD = [['all', 'Все компании', ''], ['suppliers', 'Поставщики', " && type = 'supplier'"], ['shops', 'Магазины', " && type = 'shop'"]];
const st = { draft: '', aud: 'all' };

export default {
  live: [],
  async render(root, alive) {
    const hist = await pb.collection('broadcasts').getList(1, 50, { sort: '-created', expand: 'sent_by' });
    if (!alive()) return;
    root.innerHTML = '<div class="grid2"><form class="card" id="push-form"><h2>Новая рассылка</h2><span class="small muted">Придёт в колокольчик приложения всем работающим компаниям выбранного типа. Только служебные сообщения, без рекламы.</span>' +
      '<div class="field"><label for="p-to">Кому</label><select class="inp" id="p-to">' + AUD.map(([k, t]) => '<option value="' + k + '"' + (k === st.aud ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="p-text">Текст</label><textarea class="inp" id="p-text" maxlength="500" placeholder="Например: плановые работы 25.11 с 02:00 до 03:00">' + esc(st.draft) + '</textarea><span class="xs muted" id="p-left">' + (500 - st.draft.length) + ' символов осталось</span></div>' +
      '<button class="btn" type="submit">Отправить</button></form>' +
      '<div class="card"><h2>История</h2><div class="tbl-wrap"><table><thead><tr><th>Текст</th><th>Кому</th><th>Когда</th></tr></thead><tbody>' +
      (hist.items.length ? hist.items.map(b => '<tr style="cursor:default"><td>' + esc(b.text) + '</td><td>' + AUD.find(a => a[0] === b.audience)[1] + '</td><td><span class="cell2"><span>' + fmtDateTime(b.created) + '</span><span>' + esc(b.expand?.sent_by?.name || '') + '</span></span></td></tr>').join('') : emptyRow(3, 'Рассылок ещё не было')) +
      '</tbody></table></div></div></div>';
    root.oninput = e => { if (e.target.id === 'p-text') { st.draft = e.target.value; $('#p-left').textContent = (500 - st.draft.length) + ' символов осталось'; } };
    root.onchange = e => { if (e.target.id === 'p-to') st.aud = e.target.value; };
    root.onsubmit = async e => {
      e.preventDefault();
      const text = $('#p-text').value.trim(), aud = AUD.find(a => a[0] === $('#p-to').value);
      if (!text) { $('#p-text').focus(); return; }
      const n = await count('companies', "status = 'active'" + aud[2]);
      confirmModal('Отправить рассылку?', 'Получат компаний: <b>' + n + '</b> (' + aud[1].toLowerCase() + '). Отменить рассылку после отправки нельзя.', 'Отправить', '', async () => {
        const r = await act(() => pb.collection('broadcasts').create({ text, audience: aud[0], sent_by: pb.authStore.record.id }), 'Рассылка отправлена, она уже в колокольчике приложения');
        if (r) { st.draft = ''; rerender(); } return r;
      });
    };
  }
};
