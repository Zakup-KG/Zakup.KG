// Проверка форматов и перевода, общих для всех экранов.
import 'package:flutter_test/flutter_test.dart';
import 'package:zakup_kg/core.dart';
import 'package:zakup_kg/i18n.dart';
import 'package:zakup_kg/screens/docs.dart';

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
  test('QR доставки: id заказа и секретный код', () {
    final o = {'id': 'abc123def456ghi'};
    expect(deliveryCode(o, 'k7m2p9xq'), 'ZAKUP-DELIVERY:abc123def456ghi.k7m2p9xq');
    expect(orderIdFromCode('ZAKUP-DELIVERY:abc123def456ghi.k7m2p9xq'), 'abc123def456ghi');
    expect(secretFromCode('ZAKUP-DELIVERY:abc123def456ghi.k7m2p9xq'), 'k7m2p9xq');
    // старый формат без кода: заказ узнаём, кода нет (сервер такую доставку не примет)
    expect(orderIdFromCode('ZAKUP-DELIVERY:abc123def456ghi'), 'abc123def456ghi');
    expect(secretFromCode('ZAKUP-DELIVERY:abc123def456ghi'), '');
    expect(orderIdFromCode('https://example.com'), isNull);
    expect(orderIdFromCode('ZAKUP-DELIVERY:abc'), isNull);
  });
  test('отказ от части товара: сумма, накладная, повтор заказа', () {
    final o = <String, dynamic>{'total': 950, 'expand': {'order_items_via_order': [
      {'id': 'a', 'qty': 5, 'price': 100, 'unit': 'шт'},
      {'id': 'b', 'qty': 2.5, 'price': 180, 'unit': 'кг'},
    ]}};
    final r = withRefused(o, {'a': (3, 'damaged'), 'b': (0, 'unwanted')});
    expect(r['total'], 300);
    expect(refusedQty(items(r)[0]), 2);
    expect(refusedQty(items(r)[1]), 2.5);
    expect(takenItems(r).length, 1);
    expect(orderedQty(items(r)[0]), 5);
    expect(items(o)[0]['qty'], 5); // сам заказ не меняется
    expect(refusedQty({'qty': 5, 'ordered_qty': 0}), 0);
    expect(identical(withRefused(o, {}), o), true);
  });
}
