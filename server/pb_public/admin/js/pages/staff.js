// Сотрудники Zakup.KG (коллекция admins): добавить, сбросить пароль, отключить доступ.
import { pb, $, esc, tag, muted, ic, act, toast, rerender, me, fmtAgo, fmtDate, fmtPhone, genPassword, phoneInput, modal, modalButtons, modalError, confirmModal, passwordModal } from '../core.js';

function addModal() {
  modal('<h3>Добавить сотрудника</h3><div class="field"><label for="m-name">Имя</label><input class="inp" id="m-name" maxlength="100" placeholder="Например: Айбек Н."></div>' +
    '<div class="field"><label for="m-phone">Номер телефона</label>' + phoneInput('m-phone') + '</div>' +
    '<div class="field"><label for="m-pw">Временный пароль</label><input class="inp mono" id="m-pw" value="' + genPassword() + '" autocomplete="off"></div>' +
    '<span class="xs muted">Сотрудник входит по этому номеру и паролю. Сообщите пароль лично или по телефону.</span><span class="err" id="m-err" hidden></span>' + modalButtons('Добавить'),
    async () => {
      const name = $('#m-name').value.trim(), digits = $('#m-phone').value.replace(/\D/g, ''), pw = $('#m-pw').value.trim();
      if (!name) return modalError('Укажите имя');
      if (digits.length !== 9) return modalError('Номер: 9 цифр после +996');
      if (pw.length < 8) return modalError('Пароль: минимум 8 символов');
      try {
        await pb.collection('admins').create({ name, phone: '+996' + digits, password: pw, passwordConfirm: pw, active: true });
      } catch (ex) {
        return modalError(ex.response?.data?.phone ? 'Сотрудник с таким номером уже есть' : 'Не удалось добавить: ' + (ex.response?.message || ex.message));
      }
      rerender();
      toast('Сотрудник добавлен. Сообщите ему временный пароль');
    });
}

export default {
  live: [],
  async render(root, alive) {
    const list = await pb.collection('admins').getFullList({ sort: '-active,name' });
    if (!alive()) return;
    const myId = me().id;
    root.innerHTML = '<div class="card"><div class="between"><h2>Сотрудники Zakup.KG</h2><button class="btn sm" id="add-staff">' + ic('i-plus') + 'Добавить</button></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>Имя</th><th>Телефон</th><th>Доступ</th><th>Последний вход</th><th>Добавлен</th><th class="r"></th></tr></thead><tbody>' +
      list.map(a => '<tr style="cursor:default"><td class="bold">' + esc(a.name) + (a.id === myId ? ' ' + tag('это вы', 'blue') : '') + '</td><td class="mono">' + esc(fmtPhone(a.phone)) + '</td><td>' + (a.active ? tag('Есть', 'green') : tag('Отключён', 'red')) + '</td><td>' + (a.last_login ? fmtAgo(a.last_login) : muted('не входил')) + '</td><td>' + fmtDate(a.created) + '</td>' +
        '<td class="r"><span class="row" style="justify-content:flex-end"><button class="btn ghost sm" data-pw="' + a.id + '">Сбросить пароль</button>' +
        (a.id === myId ? '' : a.active ? '<button class="btn red ghost sm" data-off="' + a.id + '">Отключить</button>' : '<button class="btn ghost sm" data-on="' + a.id + '">Включить</button>') + '</span></td></tr>').join('') +
      '</tbody></table></div><span class="xs muted">Удалить сотрудника нельзя, чтобы его действия остались в журнале. Отключённый сотрудник не может войти.</span></div>';
    root.onclick = e => {
      if (e.target.closest('#add-staff')) { addModal(); return; }
      const find = id => list.find(x => x.id === id);
      const pw = e.target.closest('[data-pw]'); if (pw) {
        const a = find(pw.dataset.pw);
        passwordModal(a.name + ', ' + fmtPhone(a.phone), async v => { const r = await act(() => pb.collection('admins').update(a.id, { password: v, passwordConfirm: v }), a.id === myId ? 'Пароль изменён, войдите снова' : 'Пароль сохранён. Сообщите его сотруднику'); if (r) rerender(); return r; });
        return;
      }
      const off = e.target.closest('[data-off]'); if (off) {
        const a = find(off.dataset.off);
        confirmModal('Отключить доступ: ' + a.name + '?', 'Сотрудник сразу выйдет из админки и не сможет войти. Включить доступ можно в любой момент.', 'Отключить', 'red', async () => { const r = await act(() => pb.collection('admins').update(a.id, { active: false }), 'Доступ отключён'); if (r) rerender(); return r; });
        return;
      }
      const on = e.target.closest('[data-on]'); if (on) { act(() => pb.collection('admins').update(on.dataset.on, { active: true }), 'Доступ включён').then(r => r && rerender()); }
    };
  }
};
