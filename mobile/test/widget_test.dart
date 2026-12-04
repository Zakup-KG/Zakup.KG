// Проверка форматов и перевода, общих для всех экранов.
import 'package:flutter_test/flutter_test.dart';
import 'package:zakup_kg/core.dart';
import 'package:zakup_kg/i18n.dart';

void main() {
  test('цены и телефоны', () {
    expect(fmt(1234567), '1 234 567');
    expect(ph9('+996 500 99 16 20'), '500991620');
    expect(fmtPhone('+996500991620'), '+996 500 99 16 20');
    expect(orderNo(7), '0007');
  });
  test('даты по Бишкеку', () {
    expect(isoOf('2026-12-01 20:00:00.000Z'), '2026-12-02');
    expect(addDays('2026-12-25', 15), '2027-01-09');
    expect(dm('2026-12-01 06:00:00.000Z'), '01.12');
  });
  test('отсрочка 15 дней', () {
    final o = {'payment': 'defer', 'status': 'delivered', 'paid': false, 'delivered_at': '2026-11-01 06:00:00.000Z'};
    expect(dueISO(o), '2026-11-16');
  });
  test('кыргызский язык', () {
    langN.value = 'ky';
    expect(tr('Корзина'), 'Себет');
    expect(tr('Русский'), 'Орусча');
    expect(tr('5 позиций'), '5 позиция');
    langN.value = 'ru';
    expect(tr('Корзина'), 'Корзина');
  });
}
