// Разбор прайса из Excel: те же правила, что на сайте.
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:zakup_kg/core.dart' show J;
import 'package:zakup_kg/price_import.dart';

void main() {
  final cats = [
    {'id': 'cat_milk', 'name': 'Молочка'},
    {'id': 'cat_bread', 'name': 'Хлеб'},
  ];
  final products = [
    {'id': 'p_milk', 'name': 'Молоко 3,2%', 'barcode': '4870001112223', 'volume': 1, 'volume_unit': 'l', 'pack_type': 'box', 'pack_qty': 12, 'price': 960, 'in_stock': true, 'photos': ['a.jpg', 'b.jpg'], 'category': 'cat_milk'},
    {'id': 'p_kefir', 'name': 'Кефир', 'barcode': '', 'volume': 0, 'volume_unit': '', 'pack_type': 'piece', 'pack_qty': 1, 'price': 85, 'in_stock': true, 'photos': <String>[], 'category': 'cat_milk'},
    {'id': 'p_bread', 'name': 'Хлеб', 'barcode': '', 'volume': 0.5, 'volume_unit': 'kg', 'pack_type': 'piece', 'pack_qty': 1, 'price': 30, 'in_stock': false, 'photos': ['a.jpg', 'b.jpg'], 'category': 'cat_bread'},
  ];
  final head = ['Название', 'Штрихкод', 'Объём', 'Ед. объёма', 'Фасовка', 'Кол-во в упаковке', 'Цена', 'Категория', 'В наличии'];

  test('нет колонок «Название» и «Цена» — null', () {
    expect(parsePriceRows([['Товар без цены']], products, cats), isNull);
  });

  test('шаблон, прочитанный обратно, ничего не меняет', () {
    final rows = readPriceFile(priceTemplate(products, (id) => cats.firstWhere((c) => c['id'] == id, orElse: () => {})['name'] ?? ''), 'p.xlsx');
    expect(rows.first, head);
    final r = parsePriceRows(rows, products, cats)!;
    expect(r.upd, isEmpty);
    expect(r.add, isEmpty);
    expect(r.bad, isEmpty);
    expect(r.same, 3);
  });

  test('цена и наличие, поиск по штрихкоду, названию с объёмом и названию', () {
    final r = parsePriceRows([
      ['Прайс поставщика'],
      head,
      ['Молоко (новая упаковка)', 4870001112223.0, '', '', '', '', '1 000', '', 'да'],
      ['Кефир', '', '', '', '', '', 90, '', 'нет'],
      ['Хлеб', '', 0.5, 'кг', '', '', '30,4', '', 'да'],
    ], products, cats)!;
    expect(r.bad, isEmpty);
    expect(r.upd.length, 3);
    final milk = r.upd.firstWhere((u) => u.p['id'] == 'p_milk');
    expect(milk.price, 1000);
    final kefir = r.upd.firstWhere((u) => u.p['id'] == 'p_kefir');
    expect(kefir.price, 90);
    expect(kefir.avail, isFalse, reason: 'снять с продажи можно и товар без фото');
    final bread = r.upd.firstWhere((u) => u.p['id'] == 'p_bread');
    expect(bread.price, 30);
    expect(bread.avail, isTrue);
  });

  test('наличие из файла: одно фото — действует, без фото товар не включается', () {
    J one(String id, List<String> photos, bool inStock) => {...products.first, 'id': id, 'name': id, 'barcode': '', 'volume': 0, 'photos': photos, 'in_stock': inStock, 'price': 10};
    final r = parsePriceRows([
      ['Название', 'Цена', 'В наличии'],
      ['сахар', 10, 'нет'],
      ['соль', 10, 'да'],
      ['мука', 10, 'да'],
    ], [one('сахар', ['a.jpg'], true), one('соль', ['a.jpg'], false), one('мука', [], false)], cats)!;
    expect({for (final u in r.upd) u.p['id']: u.avail}, {'сахар': false, 'соль': true});
    expect(r.same, 1);
  });

  test('новые товары, категории и ошибки', () {
    final r = parsePriceRows([
      head,
      ['Сметана 20%', '4870009998887', '400', 'г', 'коробка', '20', 150, 'молочка', ''],
      ['Йогурт', '', '', '', 'коробка', '', 70, '', ''],
      ['Творог', '', '', '', '', '', '', '', ''],
      ['Масло', '', '', '', '', '', 200, 'Сладости', ''],
      ['Масло', '', '', '', '', '', 210, '', ''],
      ['Кефир', '', '', '', '', '', 85, '', ''],
      ['Кефир', '', '', '', '', '', 86, '', ''],
    ], products, cats)!;
    expect(r.add.length, 2);
    final sm = r.add.first;
    expect(sm.name, 'Сметана 20%');
    expect(sm.code, '4870009998887');
    expect(sm.vol, 400);
    expect(sm.unit, 'g');
    expect(sm.type, 'box');
    expect(sm.pack, 20);
    expect(sm.cat, 'cat_milk');
    final butter = r.add[1];
    expect(butter.cat, '');
    expect(butter.catText, 'Сладости');
    expect(r.bad.map((b) => '${b.line}: ${b.why}').toList(), [
      '3: укажите кол-во в упаковке',
      '4: нет цены',
      '6: повтор строки 5',
      '8: повтор строки 7',
    ]);
    expect(r.same, 1);
  });

  test('файл, сделанный сайтом (SheetJS), читается', () {
    // Библиотека excel падала на таком файле («custom numFmtId starts at 164»): читаем xlsx сами.
    final rows = readPriceFile(File('test/fixtures/site_price.xlsx').readAsBytesSync(), 'site_price.xlsx');
    expect(rows.first, head);
    final r = parsePriceRows(rows, products, cats)!;
    expect(r.bad, isEmpty);
    expect(r.upd.single.p['id'], 'p_milk');
    expect(r.upd.single.price, 999);
    expect(r.add.single.name, 'Сыр');
    expect(r.add.single.vol, 0.3);
    expect(r.add.single.unit, 'kg');
    expect(r.add.single.cat, 'cat_milk');
  });

  test('CSV в Windows-1251', () {
    // «Название;Цена\nКефир;85» в кодировке Windows-1251
    final bytes = [0xCD, 0xE0, 0xE7, 0xE2, 0xE0, 0xED, 0xE8, 0xE5, 0x3B, 0xD6, 0xE5, 0xED, 0xE0, 0x0A, 0xCA, 0xE5, 0xF4, 0xE8, 0xF0, 0x3B, 0x38, 0x35];
    expect(readPriceFile(bytes, 'price.csv'), [
      ['Название', 'Цена'],
      ['Кефир', '85'],
    ]);
  });

  test('CSV через точку с запятой и кавычки', () {
    final rows = parseCsv('\uFEFFНазвание;Цена\r\n"Хлеб ""Бородинский""";45\r\nКефир;85\r\n');
    expect(rows, [
      ['Название', 'Цена'],
      ['Хлеб "Бородинский"', '45'],
      ['Кефир', '85'],
    ]);
    final r = parsePriceRows(rows, products, cats)!;
    expect(r.add.single.name, 'Хлеб "Бородинский"');
    expect(r.same, 1);
  });
}
