// Чтение прайса из Excel в отдельном потоке. Файл мог прислать кто угодно: если он сделан со злым умыслом, он не
// доберётся до страницы с открытым аккаунтом, а слишком тяжёлый не подвесит сайт (supplier.js остановит поток).
/* global importScripts, XLSX */
importScripts('../vendor/xlsx.full.min.js');
onmessage = e => {
  try {
    const wb = XLSX.read(e.data, { type: 'array' });
    postMessage({ rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }) });
  } catch (ex) { postMessage({ error: String(ex && ex.message || ex) }); }
};
