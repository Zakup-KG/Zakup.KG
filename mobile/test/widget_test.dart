// Проверка форматов и перевода, общих для всех экранов.
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart' show ClientException;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:zakup_kg/core.dart';
import 'package:zakup_kg/i18n.dart';
import 'package:zakup_kg/screens/docs.dart';
import 'package:zakup_kg/state.dart';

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
  test('кыргызский: служебные слова и товар, которого нет', () {
    langN.value = 'ky';
    expect(tr('из'), '/');
    expect(tr('Товара «Айран» сейчас нет в каталоге.'), '«Айран» товары азыр каталогдо жок.');
    expect(tr('Нет в наличии, не попадёт в заказ'), 'Жок, буйрутмага кирбейт');
    langN.value = 'ru';
    expect(tr('из'), 'из');
  });
  test('ошибки сервера понятным текстом', () {
    String t(int status, Map<String, dynamic> r) => errText(ClientException(statusCode: status, response: r));
    expect(t(429, {'message': 'Too Many Requests.'}), 'Слишком много попыток. Подождите минуту и попробуйте снова');
    expect(t(400, {'message': 'Invalid batch request data.', 'data': {'requests': {'code': 'validation_length_too_long', 'message': 'The length must be no more than 100.'}}}), 'Не получилось, попробуйте ещё раз');
    expect(t(400, {'message': 'Batch transaction failed.', 'data': {'requests': {'1': {'code': 'batch_request_failed', 'message': 'Batch request failed.', 'response': {'status': 400, 'message': 'Товара «Айран» сейчас нет в каталоге.', 'data': {}}}}}}), 'Товара «Айран» сейчас нет в каталоге.');
    expect(t(400, {'message': 'Failed to update record.', 'data': {'price': {'code': 'validation_max', 'message': 'Must be no greater than 10000000.'}}}), 'Цена: проверьте значение');
  });
  test('отправка заказа: номер помним, дошедшие товары уходят из корзины', () async {
    SharedPreferences.setMockInitialValues({});
    prefs = await SharedPreferences.getInstance();
    app.me = {'id': 'shop1'};
    app.cart = [CartItem('milk', 5, false), CartItem('salt', 2, false)];
    await app.setSending('sup1', {'id': 'order1', 'q': {'milk': 3, 'salt': 2}});
    expect((app.sendingOrders['sup1'] as Map)['id'], 'order1');
    app.takeFromCart((app.sendingOrders['sup1'] as Map)['q'] as Map);
    expect({for (final c in app.cart) c.pid: c.q}, {'milk': 2});
    await app.setSending('sup1', null);
    expect(app.sendingOrders, isEmpty);
    app.me = null;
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
}
