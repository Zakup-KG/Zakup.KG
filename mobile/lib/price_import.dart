// Прайс из Excel: разбор файла и шаблон. Логика та же, что на сайте (pb_public/app/js/supplier.js, «Прайс из Excel»).
// Товар из файла ищем по штрихкоду, затем по названию с объёмом, затем по одному названию.
// Найденным меняем цену и наличие; ненайденные добавляем. Старую цену ставит сервер при смене цены.
// Новые товары сохраняются скрытыми (не в наличии): магазины увидят их, когда поставщик добавит фото и включит «В наличии».
// Товару меньше чем с 2 фото наличие из файла не включаем: без фото товар магазинам не показывается.
import 'dart:convert';

import 'package:archive/archive.dart';
import 'package:excel/excel.dart' as xl;
import 'package:xml/xml.dart';

import 'core.dart';

const impCols = ['Название', 'Штрихкод', 'Объём', 'Ед. объёма', 'Фасовка', 'Кол-во в упаковке', 'Цена', 'Категория', 'В наличии'];
const _impHead = {
  'name': ['название', 'наименование', 'наименование товара', 'товар', 'номенклатура'],
  'code': ['штрихкод', 'штрих-код', 'штрих код', 'barcode', 'ean'],
  'vol': ['объем', 'вес', 'объем/вес'],
  'unit': ['ед. объема', 'ед объема', 'ед.', 'ед', 'ед. изм.', 'единица'],
  'type': ['фасовка', 'тип упаковки'],
  'pack': ['кол-во в упаковке', 'кол-во в коробке', 'кол-во в блоке', 'в упаковке'],
  'price': ['цена', 'цена за единицу', 'price'],
  'cat': ['категория', 'группа'],
  'avail': ['в наличии', 'наличие'],
};
const _unitIn = {'мл': 'ml', 'л': 'l', 'г': 'g', 'гр': 'g', 'кг': 'kg', 'шт': 'pcs'};
const _packIn = {'коробка': 'box', 'кор': 'box', 'блок': 'block', 'бл': 'block', 'весовой': 'kg', 'кг': 'kg', 'штучный': 'piece', 'шт': 'piece', 'штука': 'piece'};

String _cellText(Object? v) {
  if (v == null) return '';
  if (v is num) return v == v.roundToDouble() && v.abs() < 1e15 ? v.round().toString() : v.toString();
  return '$v';
}

String impNorm(Object? v) => _cellText(v).toLowerCase().replaceAll('ё', 'е').replaceAll(RegExp(r'\s+'), ' ').trim();
String _impHeadNorm(Object? v) => impNorm(v).replaceAll(RegExp(r'\(.*?\)'), '').replaceAll(RegExp(r',.*$'), '').trim();
double? impNum(Object? v) {
  if (v is num) return v.toDouble();
  final s = _cellText(v).replaceAll(RegExp(r'[\s\u00a0]'), '').replaceAll(RegExp(r'[^\d.,-]'), '').replaceFirst(',', '.');
  return double.tryParse(s);
}

String _numKey(Object? v) {
  final n = numOf(v);
  return n == n.roundToDouble() ? n.round().toString() : n.toString();
}

String _impKey(Object? name, Object? vol, String? unit) => '${impNorm(name)}|${_numKey(vol)}${unit ?? ''}';

class ImpUpdate {
  final J p;
  final int price;
  final bool avail;
  ImpUpdate(this.p, this.price, this.avail);
}

class ImpAdd {
  final String name, code, type, unit, cat, catText;
  final int price, pack;
  final double vol;
  ImpAdd({required this.name, required this.code, required this.price, required this.type, required this.pack, required this.vol, required this.unit, required this.cat, required this.catText});
}

class ImpBad {
  final int line;
  final String name, why;
  ImpBad(this.line, this.name, this.why);
}

class ImpResult {
  final List<ImpUpdate> upd;
  final List<ImpAdd> add;
  final List<ImpBad> bad;
  final int same;
  ImpResult(this.upd, this.add, this.bad, this.same);
}

/// Разбор строк файла. null — в файле нет колонок «Название» и «Цена».
ImpResult? parsePriceRows(List<List<Object?>> rows, List<J> products, List<J> cats) {
  // Строка заголовков: первая из 15 верхних, где есть «Название» и «Цена»
  var hi = -1;
  var col = <String, int>{};
  for (var i = 0; i < rows.length && i < 15 && hi < 0; i++) {
    final h = rows[i].map(_impHeadNorm).toList();
    final c = <String, int>{};
    _impHead.forEach((k, names) {
      final j = h.indexWhere(names.contains);
      if (j >= 0) c[k] = j;
    });
    if (c['price'] == null) {
      final j = h.indexWhere((x) => x.startsWith('цена') && !x.startsWith('цена стар'));
      if (j >= 0) c['price'] = j;
    }
    if (c['name'] != null && c['price'] != null) {
      hi = i;
      col = c;
    }
  }
  if (hi < 0) return null;

  final byCode = <String, J>{}, byKey = <String, J>{}, byName = <String, List<J>>{};
  for (final p in products) {
    final code = '${p['barcode'] ?? ''}';
    if (code.isNotEmpty) byCode[code] = p;
    byKey[_impKey(p['name'], p['volume'], '${p['volume_unit'] ?? ''}')] = p;
    byName.putIfAbsent(impNorm(p['name']), () => []).add(p);
  }
  String catOf(Object? v) {
    final n = impNorm(v);
    if (n.isEmpty) return '';
    for (final c in cats) {
      if (impNorm(c['name']) == n) return '${c['id']}';
    }
    return '';
  }

  final upd = <ImpUpdate>[], add = <ImpAdd>[], bad = <ImpBad>[];
  final seen = <String, int>{}, seenNew = <String, int>{};
  var same = 0;
  final end = (hi + 1 + 5000) < rows.length ? hi + 1 + 5000 : rows.length;
  for (var i = hi + 1; i < end; i++) {
    final r = rows[i], line = i + 1;
    Object? g(String k) {
      final j = col[k];
      return j == null || j >= r.length ? '' : r[j];
    }

    var name = _cellText(g('name')).replaceAll(RegExp(r'\s+'), ' ').trim();
    if (name.isEmpty) continue;
    if (name.length > 200) name = name.substring(0, 200);
    final pr = impNum(g('price'));
    final price = pr == null || pr.isNaN ? 0 : pr.round();
    if (price <= 0) {
      bad.add(ImpBad(line, name, 'нет цены'));
      continue;
    }
    final code = _cellText(g('code')).replaceAll(RegExp(r'\.0+$'), '').replaceAll(RegExp(r'\D'), '');
    final av = impNorm(g('avail'));
    final avNum = impNum(g('avail'));
    final bool? avail = col['avail'] == null || av.isEmpty ? null : !RegExp(r'^(нет|no|false|0|-|н)$').hasMatch(av) && !(avNum != null && avNum <= 0);
    final unit = _unitIn[impNorm(g('unit')).replaceAll(RegExp(r'\.$'), '')] ?? '';
    final vn = impNum(g('vol'));
    final vol = vn != null && vn > 0 ? vn : 0.0;
    final nm = byName[impNorm(name)] ?? const <J>[];
    final p = (code.isNotEmpty ? byCode[code] : null) ?? (vol > 0 ? byKey[_impKey(name, vol, unit.isEmpty ? 'l' : unit)] : null) ?? (nm.length == 1 ? nm.first : null);
    if (p != null) {
      final id = '${p['id']}';
      if (seen[id] != null) {
        bad.add(ImpBad(line, name, 'повтор строки ${seen[id]}'));
        continue;
      }
      seen[id] = line;
      final inStock = p['in_stock'] == true;
      final a = avail == null || (avail && strList(p['photos']).isEmpty) ? inStock : avail;
      if (price != numOf(p['price']) || a != inStock) {
        upd.add(ImpUpdate(p, price, a));
      } else {
        same++;
      }
      continue;
    }
    if (nm.length > 1) {
      bad.add(ImpBad(line, name, 'таких товаров несколько, укажите штрихкод или объём'));
      continue;
    }
    final k = _impKey(name, vol, unit);
    if (seenNew[k] != null) {
      bad.add(ImpBad(line, name, 'повтор строки ${seenNew[k]}'));
      continue;
    }
    final type = _packIn[impNorm(g('type')).replaceAll(RegExp(r'\.$'), '')] ?? 'piece';
    final pk = impNum(g('pack'));
    final pack = pk == null || pk.isNaN ? 0 : pk.round();
    final packL = TYPE[type]!.packL != null;
    if (packL && pack <= 0) {
      bad.add(ImpBad(line, name, 'укажите кол-во в упаковке'));
      continue;
    }
    seenNew[k] = line;
    add.add(ImpAdd(
      name: name,
      code: code.length >= 8 && code.length <= 14 ? code : '',
      price: price,
      type: type,
      pack: packL ? pack : 1,
      vol: vol,
      unit: unit.isNotEmpty ? unit : (vol > 0 ? 'l' : ''),
      cat: catOf(g('cat')),
      catText: _cellText(g('cat')).trim(),
    ));
  }
  return ImpResult(upd, add, bad, same);
}

/// Строки первого листа .xlsx. Для .csv — разбор текста (разделитель «;» или «,»).
/// .xlsx читаем сами (zip + xml), только значения ячеек: библиотека excel падает на файлах с нестандартными
/// форматами чисел (например, из 1С или с сайта Zakup.KG), а оформление нам не нужно.
List<List<Object?>> readPriceFile(List<int> bytes, String fileName) {
  if (fileName.toLowerCase().endsWith('.csv')) return parseCsv(decodeCsvText(bytes));
  return readXlsxRows(bytes);
}

List<List<Object?>> readXlsxRows(List<int> bytes) {
  final zip = ZipDecoder().decodeBytes(bytes);
  XmlDocument? doc(String path) {
    final f = zip.findFile(path);
    return f == null ? null : XmlDocument.parse(utf8.decode(f.content as List<int>));
  }

  // Первый лист: workbook.xml → id связи → путь в workbook.xml.rels
  var sheetPath = 'xl/worksheets/sheet1.xml';
  final wb = doc('xl/workbook.xml'), rels = doc('xl/_rels/workbook.xml.rels');
  final firstSheet = wb?.findAllElements('sheet').firstOrNull;
  final rid = firstSheet?.getAttribute('r:id') ?? firstSheet?.attributes.where((a) => a.name.local == 'id').firstOrNull?.value;
  if (rid != null && rels != null) {
    for (final r in rels.findAllElements('Relationship')) {
      if (r.getAttribute('Id') == rid) {
        final t = r.getAttribute('Target') ?? '';
        sheetPath = t.startsWith('/') ? t.substring(1) : 'xl/${t.replaceFirst(RegExp(r'^\./'), '')}';
      }
    }
  }
  String textOf(XmlElement e) => e.findAllElements('t').map((t) => t.innerText).join();
  final shared = [for (final si in doc('xl/sharedStrings.xml')?.findAllElements('si') ?? const <XmlElement>[]) textOf(si)];
  final sheet = doc(sheetPath);
  if (sheet == null) return [];
  int colOf(String ref) {
    var n = 0;
    for (final ch in ref.codeUnits) {
      if (ch < 65 || ch > 90) break;
      n = n * 26 + (ch - 64);
    }
    return n - 1;
  }

  final rows = <List<Object?>>[];
  for (final row in sheet.findAllElements('row')) {
    final rn = int.tryParse(row.getAttribute('r') ?? '') ?? rows.length + 1;
    while (rows.length < rn - 1) {
      rows.add(<Object?>[]);
    }
    final cells = <Object?>[];
    for (final c in row.findElements('c')) {
      final ref = c.getAttribute('r');
      final i = ref == null ? cells.length : colOf(ref);
      if (i < 0) continue;
      while (cells.length < i) {
        cells.add('');
      }
      final t = c.getAttribute('t') ?? 'n';
      final v = c.getElement('v')?.innerText ?? '';
      Object? val;
      if (t == 's') {
        final k = int.tryParse(v);
        val = k != null && k >= 0 && k < shared.length ? shared[k] : '';
      } else if (t == 'inlineStr') {
        final is_ = c.getElement('is');
        val = is_ == null ? '' : textOf(is_);
      } else if (t == 'b') {
        val = v == '1' ? 'да' : 'нет';
      } else if (t == 'str' || t == 'e') {
        val = v;
      } else {
        val = v.isEmpty ? '' : (num.tryParse(v) ?? v);
      }
      if (i < cells.length) {
        cells[i] = val;
      } else {
        cells.add(val);
      }
    }
    rows.add(cells);
  }
  return rows;
}

/// Текст CSV: UTF-8, а если байты не UTF-8 — Windows-1251 (так сохраняет русский Excel под Windows).
String decodeCsvText(List<int> bytes) {
  try {
    return utf8.decode(bytes);
  } on FormatException {
    final sb = StringBuffer();
    for (final b in bytes) {
      if (b < 0x80) {
        sb.writeCharCode(b);
      } else if (b >= 0xC0) {
        sb.writeCharCode(0x410 + b - 0xC0);
      } else {
        sb.write(switch (b) { 0xA8 => 'Ё', 0xB8 => 'ё', 0xB9 => '№', 0xA0 => ' ', 0xAB => '«', 0xBB => '»', 0x96 => '–', 0x97 => '—', _ => '?' });
      }
    }
    return sb.toString();
  }
}

List<List<Object?>> parseCsv(String text) {
  var t = text;
  if (t.startsWith('\uFEFF')) t = t.substring(1);
  final firstLine = t.split('\n').first;
  final sep = ';'.allMatches(firstLine).length >= ','.allMatches(firstLine).length ? ';' : ',';
  final rows = <List<Object?>>[];
  var row = <Object?>[], cell = StringBuffer(), q = false;
  for (var i = 0; i < t.length; i++) {
    final ch = t[i];
    if (q) {
      if (ch == '"') {
        if (i + 1 < t.length && t[i + 1] == '"') {
          cell.write('"');
          i++;
        } else {
          q = false;
        }
      } else {
        cell.write(ch);
      }
    } else if (ch == '"') {
      q = true;
    } else if (ch == sep) {
      row.add(cell.toString());
      cell = StringBuffer();
    } else if (ch == '\n') {
      row.add(cell.toString().replaceAll('\r', ''));
      rows.add(row);
      row = <Object?>[];
      cell = StringBuffer();
    } else {
      cell.write(ch);
    }
  }
  if (cell.isNotEmpty || row.isNotEmpty) {
    row.add(cell.toString().replaceAll('\r', ''));
    rows.add(row);
  }
  return rows;
}

/// Шаблон .xlsx: текущий прайс поставщика.
List<int> priceTemplate(List<J> products, String Function(Object?) catName) {
  final x = xl.Excel.createExcel();
  final first = x.getDefaultSheet() ?? 'Sheet1';
  final s = x['Прайс'];
  xl.CellValue t(Object? v) => v is int ? xl.IntCellValue(v) : v is num ? xl.DoubleCellValue(v.toDouble()) : xl.TextCellValue('${v ?? ''}');
  s.appendRow(impCols.map(t).toList());
  for (final p in products) {
    final ty = typeOf(p);
    final vol = numOf(p['volume']);
    s.appendRow([
      '${p['name'] ?? ''}',
      '${p['barcode'] ?? ''}',
      vol == 0 ? '' : (vol == vol.roundToDouble() ? vol.round() : vol),
      VOL_U[p['volume_unit']] ?? '',
      ty.name.toLowerCase(),
      ty.packL != null && numOf(p['pack_qty']) > 0 ? numOf(p['pack_qty']).round() : '',
      numOf(p['price']).round(),
      catName(p['category']),
      p['in_stock'] == true ? 'да' : 'нет',
    ].map(t).toList());
  }
  const widths = [40.0, 16.0, 8.0, 10.0, 10.0, 10.0, 10.0, 18.0, 10.0];
  for (var i = 0; i < widths.length; i++) {
    s.setColumnWidth(i, widths[i]);
  }
  if (first != 'Прайс') x.delete(first);
  x.setDefaultSheet('Прайс');
  final bytes = x.encode();
  if (bytes == null) throw Exception('Не удалось сделать шаблон');
  return bytes;
}
