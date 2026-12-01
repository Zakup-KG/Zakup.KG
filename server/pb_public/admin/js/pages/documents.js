// Справочники → Документы: версии оферты, соглашения и политики, загрузка файла новой версии.
import { pb, $, esc, ic, tag, fmtDate, todayISO, fmtSize, errText, toast, modal } from '../core.js';

export const KINDS = [
  ['offer', 'Публичная оферта'],
  ['agreement', 'Пользовательское соглашение'],
  ['privacy', 'Политика конфиденциальности'],
];
const KIND_NAME = Object.fromEntries(KINDS);
const MAX_SIZE = 10 * 1024 * 1024; // как в базе (поле file)
const EXT_OK = /\.(pdf|docx?)$/i;

let docs = [];
let usersTotal = 0;
let accepted = {}; // id версии → сколько пользователей приняли

const isPast = d => new Date(d.published_at.replace(' ', 'T')) <= new Date();

// Действующая версия каждого документа: самая поздняя из уже вступивших.
function currentIds() {
  const cur = {};
  for (const d of docs) if (isPast(d) && !cur[d.kind]) cur[d.kind] = d.id; // docs отсортированы по дате, новые сверху
  return cur;
}

// Следующий номер версии: v1.2 → v1.3, 3 → 4. Без версий — v1.0.
function nextVersion(kind) {
  const last = docs.find(d => d.kind === kind);
  if (!last) return 'v1.0';
  const m = last.version.match(/^(.*?)(\d+)(\D*)$/);
  return m ? m[1] + (+m[2] + 1) + m[3] : last.version + '.1';
}

async function load() {
  docs = await pb.collection('legal_documents').getFullList({ sort: '-published_at,-created', fields: 'id,collectionId,collectionName,kind,version,published_at,file,body' });
  usersTotal = (await pb.collection('users').getList(1, 1, { fields: 'id' })).totalItems;
  const counts = await Promise.all(docs.map(d =>
    pb.collection('document_acceptances').getList(1, 1, { filter: pb.filter('document = {:d}', { d: d.id }), fields: 'id' }).then(r => r.totalItems)));
  accepted = {}; docs.forEach((d, i) => { accepted[d.id] = counts[i]; });
}

function view() {
  const cur = currentIds();
  const rows = KINDS.map(([kind, name]) => {
    const list = docs.filter(d => d.kind === kind);
    if (!list.length) {
      return '<tr style="cursor:default"><td class="bold">' + name + '</td><td colspan="4" class="muted">Ещё нет версий</td><td class="r"><button class="btn sm" data-newver="' + kind + '">' + ic('i-upload') + 'Загрузить</button></td></tr>';
    }
    return list.map((d, i) => {
      const state = d.id === cur[kind] ? tag('Действует', 'green') : !isPast(d) ? tag('С ' + fmtDate(d.published_at), 'amber', 'i-clock') : tag('Архив', '');
      const file = d.file
        ? '<a class="linkbtn" href="' + esc(pb.files.getURL(d, d.file, { download: 1 })) + '">' + ic('i-download') + 'Скачать</a>'
        : '<span class="muted small">' + (d.body ? 'только текст' : 'нет файла') + '</span>';
      return '<tr style="cursor:default"><td>' + (i === 0 ? '<b>' + name + '</b>' : '') + '</td>' +
        '<td class="bold">' + esc(d.version) + ' ' + state + '</td>' +
        '<td>' + fmtDate(d.published_at) + '</td>' +
        '<td>' + file + '</td>' +
        '<td>' + accepted[d.id] + ' из ' + usersTotal + '</td>' +
        '<td class="r">' + (i === 0 ? '<button class="btn ghost sm" data-newver="' + kind + '">' + ic('i-plus') + 'Новая версия</button>' : '') + '</td></tr>';
    }).join('');
  }).join('');
  return '<div class="card"><div class="between"><h2>Документы</h2><span class="xs muted">новая версия просит пользователей принять её заново</span></div>' +
    '<div class="tbl-wrap"><table><thead><tr><th>Документ</th><th>Версия</th><th>Вступает в силу</th><th>Файл</th><th>Приняли</th><th class="r"></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
    '<div class="card soon-card"><h2>Категории и причины отказа</h2><span class="muted small">Подключим к базе следующим шагом.</span></div>';
}

export async function documentsPage(root) {
  root.innerHTML = '<div class="card"><div class="mt-load">Загружаем документы…</div></div>';
  try {
    await load();
  } catch (ex) {
    root.innerHTML = '<div class="card"><div class="empty">Не удалось загрузить документы: ' + esc(errText(ex)) + '</div><button class="btn ghost sm" data-page="dicts">Повторить</button></div>';
    return;
  }
  root.innerHTML = view();
  root.onclick = e => { const b = e.target.closest('[data-newver]'); if (b) newVersion(b.dataset.newver, root); };
}

// ---------- Окно «Новая версия» ----------
function newVersion(kind, root) {
  let file = null;
  modal(
    '<h3>Новая версия документа</h3>' +
    '<div class="field"><label for="d-kind">Документ</label><select class="inp" id="d-kind">' + KINDS.map(([k, n]) => '<option value="' + k + '"' + (k === kind ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
    '<div class="grid2"><div class="field"><label for="d-ver">Номер версии</label><input class="inp" id="d-ver" maxlength="20" value="' + esc(nextVersion(kind)) + '"></div>' +
    '<div class="field"><label for="d-date">Вступает в силу</label><input class="inp" id="d-date" type="date" value="' + todayISO() + '" min="' + todayISO() + '"></div></div>' +
    '<div class="field"><label>Файл документа</label><label class="file-pick" for="d-file">' + ic('i-upload') +
      '<span class="grow"><b id="d-fname">Выбрать файл</b><span class="xs muted" id="d-fhint">PDF или Word, до 10 МБ</span></span>' +
      '<input id="d-file" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label></div>' +
    '<span class="xs muted">После публикации пользователи приложения и сайта увидят новую версию и примут её заново.</span>' +
    '<span class="err" id="d-err" hidden></span>' +
    '<div class="row" style="justify-content:flex-end"><button class="btn ghost" data-mclose>Отмена</button><button class="btn" id="m-ok">' + ic('i-upload') + 'Опубликовать</button></div>',
    async () => {
      const err = $('#d-err');
      const fail = t => { err.textContent = t; err.hidden = false; return false; };
      const k = $('#d-kind').value, ver = $('#d-ver').value.trim(), date = $('#d-date').value;
      if (!ver) return fail('Укажите номер версии');
      if (docs.some(d => d.kind === k && d.version.toLowerCase() === ver.toLowerCase())) return fail('Версия ' + ver + ' уже есть');
      if (!date) return fail('Укажите дату');
      if (date < todayISO()) return fail('Дата не может быть в прошлом');
      if (!file) return fail('Выберите файл документа');
      // Сегодня — вступает сразу; другая дата — с начала того дня по времени Бишкека.
      const published = date === todayISO() ? new Date() : new Date(date + 'T00:00:00+06:00');
      const ok = $('#m-ok'); ok.lastChild.textContent = 'Загружаем…';
      try {
        await pb.collection('legal_documents').create({ kind: k, version: ver, published_at: published.toISOString(), file });
      } catch (ex) {
        ok.lastChild.textContent = 'Опубликовать';
        return fail('Не удалось сохранить: ' + errText(ex));
      }
      toast(KIND_NAME[k] + ' ' + ver + ' опубликован');
      documentsPage(root);
    });

  $('#d-kind').onchange = e => { $('#d-ver').value = nextVersion(e.target.value); };
  $('#d-file').onchange = e => {
    const f = e.target.files[0]; file = null;
    $('#d-err').hidden = true;
    if (!f) { $('#d-fname').textContent = 'Выбрать файл'; $('#d-fhint').textContent = 'PDF или Word, до 10 МБ'; return; }
    $('#d-fname').textContent = f.name;
    if (!EXT_OK.test(f.name)) { $('#d-fhint').textContent = 'Нужен PDF или Word (.pdf, .doc, .docx)'; return; }
    if (f.size > MAX_SIZE) { $('#d-fhint').textContent = 'Файл ' + fmtSize(f.size) + ', можно до 10 МБ'; return; }
    $('#d-fhint').textContent = fmtSize(f.size);
    file = f;
  };
}
