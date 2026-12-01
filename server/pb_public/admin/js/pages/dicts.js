// Справочники: категории товаров, причины отказа, документы.
import { pb, $, esc, ic, tag, act, rerender, modal, modalButtons, modalError } from '../core.js';
import { loadDocs, docsView, newVersion } from './documents.js';

const OTHER = 'Другое'; // причина «Другое» всегда последняя

async function load() {
  const [cats, reasons] = await Promise.all([
    pb.collection('categories').getFullList({ sort: 'sort_order,name' }),
    pb.collection('reject_reasons').getFullList({ sort: 'sort_order,text' }),
    loadDocs(),
  ]);
  return { cats, reasons };
}

const row = (id, text, active, kind) => '<div' + (active ? '' : ' class="off"') + '><span class="grow">' + esc(text) + (active ? '' : ' ' + tag('убрана', '')) + '</span>' +
  '<button class="linkbtn" data-rename="' + kind + ':' + id + '">Переименовать</button>' +
  '<button class="linkbtn" style="' + (active ? 'color:var(--red)' : '') + '" data-toggle="' + kind + ':' + id + '">' + (active ? 'Убрать' : 'Вернуть') + '</button></div>';

function view(d) {
  return '<div class="grid2"><div class="card"><div class="between"><h2>Категории</h2><button class="btn ghost sm" data-add="categories">' + ic('i-plus') + 'Добавить</button></div><span class="xs muted">Видны в каталоге магазина и в карточке товара поставщика. Убранная категория не видна в приложении, товары в ней остаются.</span>' +
    '<div class="list">' + (d.cats.map(c => row(c.id, c.name, c.active, 'categories')).join('') || '<div class="muted">Категорий нет</div>') + '</div></div>' +
    '<div class="card"><div class="between"><h2>Причины отказа</h2><button class="btn ghost sm" data-add="reject_reasons">' + ic('i-plus') + 'Добавить</button></div><span class="xs muted">Поставщик выбирает их, когда отклоняет заказ</span>' +
    '<div class="list">' + (d.reasons.map(r => row(r.id, r.text, r.active, 'reject_reasons')).join('') || '<div class="muted">Причин нет</div>') + '</div></div></div>' +
    docsView();
}

const FIELD = { categories: 'name', reject_reasons: 'text' };
const WHAT = { categories: ['Новая категория', 'Например: Заморозка', 'Категория'], reject_reasons: ['Новая причина отказа', 'Например: Нет транспорта', 'Причина'] };

function nameModal(title, value, ph, cb) {
  modal('<h3>' + esc(title) + '</h3><input class="inp" id="m-in" maxlength="100" value="' + esc(value || '') + '" placeholder="' + esc(ph) + '"><span class="err" id="m-err" hidden></span>' + modalButtons('Сохранить'), async () => {
    const v = $('#m-in').value.trim(); if (!v) return modalError('Введите название');
    return cb(v);
  });
}

async function add(col, d) {
  const list = col === 'categories' ? d.cats : d.reasons;
  nameModal(WHAT[col][0], '', WHAT[col][1], async v => {
    if (list.some(x => x[FIELD[col]].toLowerCase() === v.toLowerCase())) return modalError('Такая уже есть');
    let order = list.reduce((m, x) => Math.max(m, x.sort_order || 0), 0) + 1;
    const other = col === 'reject_reasons' && list.find(x => x.text === OTHER);
    const r = await act(async () => {
      // Новая причина встаёт перед «Другое».
      if (other) { order = other.sort_order || order; await pb.collection('reject_reasons').update(other.id, { sort_order: order + 1 }); }
      await pb.collection(col).create({ [FIELD[col]]: v, sort_order: order, active: true });
    }, WHAT[col][2] + ' добавлена, в приложении она уже есть');
    if (r) rerender(); return r;
  });
}

export default {
  live: [],
  async render(root, alive) {
    const d = await load();
    if (!alive()) return;
    root.innerHTML = view(d);
    root.onclick = async e => {
      const nv = e.target.closest('[data-newver]'); if (nv) { newVersion(nv.dataset.newver, rerender); return; }
      const a = e.target.closest('[data-add]'); if (a) { add(a.dataset.add, d); return; }
      const rn = e.target.closest('[data-rename]'); if (rn) {
        const [col, id] = rn.dataset.rename.split(':'), item = (col === 'categories' ? d.cats : d.reasons).find(x => x.id === id);
        nameModal('Переименовать', item[FIELD[col]], '', async v => { const r = await act(() => pb.collection(col).update(id, { [FIELD[col]]: v }), 'Сохранено'); if (r) rerender(); return r; });
        return;
      }
      const tg = e.target.closest('[data-toggle]'); if (tg) {
        const [col, id] = tg.dataset.toggle.split(':'), item = (col === 'categories' ? d.cats : d.reasons).find(x => x.id === id);
        if (await act(() => pb.collection(col).update(id, { active: !item.active }), item.active ? 'Убрано из приложения' : 'Снова в приложении')) rerender();
      }
    };
  }
};
