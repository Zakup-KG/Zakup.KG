// Каталог: товары всех поставщиков, проверка фото, скрытие товара от магазинов.
import {
  pb, $, esc, tag, muted, count, and, or, byCompany, f, act, rerender, debounce, fmtMoney, fmtDate,
  tabs, searchBox, moreRow, emptyRow, drawer, drawerLoading, drawerWants, reasonModal, confirmModal, errText
} from '../core.js';
import { openCompany } from './companies.js';

const FILTERS = [
  ['all', 'Все', 'archived = false'],
  ['hidden', 'Скрытые', 'hidden = true && archived = false'],
  ['few', 'Мало фото', 'photos:length < 2 && archived = false'],
  ['out', 'Нет в наличии', 'in_stock = false && archived = false'],
  ['archived', 'Архив', 'archived = true'],
];
const PACK = { piece: 'шт', box: 'кор', block: 'бл', kg: 'кг' };
const VOL = { ml: 'мл', l: 'л', g: 'г', kg: 'кг', pcs: 'шт' };
const st = { tab: 'all', q: '', limit: 50 };

async function load() {
  const search = st.q ? or(f('name ~ {:q} || barcode ~ {:q} || category.name ~ {:q}', { q: st.q }), await byCompany(st.q, 'supplier')) : '';
  const cur = FILTERS.find(x => x[0] === st.tab)[2];
  const [counts, list] = await Promise.all([
    Promise.all(FILTERS.map(x => count('products', and(x[2], search)))),
    pb.collection('products').getList(1, st.limit, { filter: and(cur, search), sort: '-created', expand: 'supplier,category' }),
  ]);
  return { counts: Object.fromEntries(FILTERS.map((x, i) => [x[0], counts[i]])), list };
}

const volume = p => p.volume ? p.volume + ' ' + (VOL[p.volume_unit] || '') : '';
const pack = p => PACK[p.pack_type] + (p.pack_qty ? ' по ' + p.pack_qty : '');
const thumb = (p, size) => p.photos?.length ? '<img class="thumb" loading="lazy" alt="" src="' + esc(pb.files.getURL(p, p.photos[0], { thumb: size || '200x200' })) + '">' : '<span class="thumb"></span>';
function checks(p) {
  const t = [];
  if (p.archived) t.push(tag('Архив', ''));
  if (!p.in_stock) t.push(tag('Нет в наличии', ''));
  t.push((p.photos?.length || 0) < 2 ? tag('Мало фото', 'amber') : tag('Ок', 'green'));
  return t.join(' ');
}

function view(d) {
  const items = d.list.items;
  return '<div class="card"><div class="between"><h2>Товары поставщиков</h2><span class="xs muted">скрытый товар магазины не видят</span></div><div class="toolbar">' + tabs(FILTERS, st.tab, d.counts) + '<span class="grow"></span>' + searchBox(st.q, 'Товар, штрихкод, поставщик') + '</div>' +
    '<div class="tbl-wrap"><table><thead><tr><th></th><th>Товар</th><th>Поставщик</th><th class="r">Цена</th><th>Фото</th><th>Проверка</th><th>Показ</th></tr></thead><tbody>' +
    (items.length ? items.map(p => '<tr data-product="' + p.id + '"><td style="width:56px">' + thumb(p) + '</td><td><span class="cell2"><b>' + esc(p.name) + '</b><span>' + esc([p.expand?.category?.name, volume(p), pack(p)].filter(Boolean).join(', ')) + '</span></span></td><td>' + esc(p.expand?.supplier?.name) + '</td><td class="r mono">' + fmtMoney(p.price) + ' с</td><td>' + (p.photos?.length || 0) + ' из 5</td><td>' + checks(p) + '</td>' +
      '<td><button class="switch" role="switch" data-hide="' + p.id + '" aria-checked="' + !p.hidden + '" aria-label="Показывать магазинам"' + (p.archived ? ' disabled' : '') + '></button></td></tr>').join('') : emptyRow(7)) +
    moreRow(items.length, d.list.totalItems, 7) + '</tbody></table></div></div>';
}

// Скрыть товар (с причиной) или вернуть в каталог.
export function toggleHidden(p, after) {
  if (!p.hidden) {
    return reasonModal('Скрыть товар «' + p.name + '»?', 'Скрыть', 'red', 'Поставщик увидит причину, например: фото не соответствует товару', async v => {
      const r = await act(() => pb.collection('products').update(p.id, { hidden: true, hidden_reason: v }), 'Товар скрыт от магазинов');
      if (r) after(); return r;
    });
  }
  confirmModal('Вернуть товар в каталог?', 'Магазины снова увидят «' + esc(p.name) + '».', 'Вернуть', '', async () => {
    const r = await act(() => pb.collection('products').update(p.id, { hidden: false, hidden_reason: '' }), 'Товар снова виден магазинам');
    if (r) after(); return r;
  });
}

export default {
  live: ['products'],
  async render(root, alive) {
    const d = await load();
    if (!alive()) return;
    root.innerHTML = view(d);
    root.onclick = e => {
      const t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; st.limit = 50; rerender(); return; }
      if (e.target.closest('[data-more]')) { st.limit += 50; rerender(); return; }
      const h = e.target.closest('[data-hide]'); if (h) { if (!h.disabled) toggleHidden(d.list.items.find(x => x.id === h.dataset.hide), rerender); return; }
      const p = e.target.closest('[data-product]'); if (p) openProduct(p.dataset.product);
    };
    root.oninput = debounce(e => { if (e.target.id === 'q') { st.q = e.target.value.trim(); st.limit = 50; rerender(); } }, 350);
  }
};

// ---------- Карточка товара ----------
export async function openProduct(id) {
  drawerLoading('product:' + id, () => openProduct(id));
  let p;
  try { p = await pb.collection('products').getOne(id, { expand: 'supplier,category' }); }
  catch (ex) { drawer('<h3>Товар</h3>', '<div class="empty">' + esc(errText(ex)) + '</div>', ''); return; }
  if (!drawerWants('product:' + id)) return;
  const head = '<h3>' + esc(p.name) + '</h3><div class="row" style="margin-top:6px">' + (p.hidden ? tag('Скрыт', 'red') : tag('Виден магазинам', 'green')) + checks(p) + (p.is_new ? tag('Новинка', 'blue') : '') + '</div>';
  const body = '<div class="sec"><h4>Фото</h4>' + (p.photos?.length ? '<div class="photos">' + p.photos.map(ph => '<a href="' + esc(pb.files.getURL(p, ph)) + '" target="_blank" rel="noopener"><img alt="" src="' + esc(pb.files.getURL(p, ph, { thumb: '200x200' })) + '"></a>').join('') + '</div>' : '<span class="small muted">Фото нет</span>') + '</div>' +
    '<div class="sec"><h4>Данные</h4><div class="kv"><span>Поставщик</span><span><button class="linkbtn" data-co2="' + p.supplier + '">' + esc(p.expand?.supplier?.name) + '</button></span><span>Категория</span><span>' + esc(p.expand?.category?.name || '—') + '</span>' +
    '<span>Цена</span><span class="mono">' + fmtMoney(p.price) + ' с' + (p.old_price ? ' <s class="muted">' + fmtMoney(p.old_price) + ' с</s>' : '') + '</span><span>Фасовка</span><span>' + esc([volume(p), pack(p)].filter(Boolean).join(', ')) + '</span>' +
    '<span>Штрихкод</span><span class="mono">' + esc(p.barcode || '—') + '</span><span>Возвратный</span><span>' + (p.returnable ? 'да' : 'нет') + '</span><span>Добавлен</span><span>' + fmtDate(p.created) + '</span>' +
    (p.hidden ? '<span>Причина скрытия</span><span>' + esc(p.hidden_reason || '—') + '</span>' : '') + '</div></div>' +
    (p.description ? '<div class="sec"><h4>Описание</h4><span class="small">' + esc(p.description).replace(/\n/g, '<br>') + '</span></div>' : '');
  const foot = p.archived ? muted('Товар в архиве у поставщика') : p.hidden ? '<button class="btn ghost" id="p-toggle">Вернуть в каталог</button>' : '<button class="btn red ghost" id="p-toggle">Скрыть от магазинов</button>';
  drawer(head, body, foot);
  const b = $('#drawer-root [data-co2]'); if (b) b.onclick = () => openCompany(p.supplier);
  const tg = $('#p-toggle'); if (tg) tg.onclick = () => toggleHidden(p, () => { rerender(); openProduct(id); });
}
