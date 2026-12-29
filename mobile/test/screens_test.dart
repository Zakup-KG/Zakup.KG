// Накладная на много товаров, поиск, подписи товаров, карточки на узком экране.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pocketbase/pocketbase.dart' show ClientException, PocketBase;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:zakup_kg/core.dart';
import 'package:zakup_kg/screens/common.dart' show pendingBanner;
import 'package:zakup_kg/screens/docs.dart';
import 'package:zakup_kg/screens/shop.dart';
import 'package:zakup_kg/state.dart';
import 'package:zakup_kg/ui.dart';

/// Число страниц и весь текст накладной. Шрифт в файле — номера глифов, поэтому текст ищем по таблице соответствия (ToUnicode).
int pages(List<int> pdf) => RegExp(r'/Type\s*/Page[^s]').allMatches(latin1.decode(pdf)).length;

Map<String, dynamic> order(int n) => {
      'number': 7, 'status': 'in_work', 'created': '2026-12-26 10:00:00.000Z', 'payment': 'now', 'total': n * 10,
      'expand': {'order_items_via_order': [for (var i = 1; i <= n; i++) {'name': 'Товар $i', 'volume_text': '0.5 л', 'price': 10, 'qty': 1, 'pack_qty': 1, 'unit': 'шт'}]},
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    // Настоящий шрифт: у тестового каждая буква квадратная, и подписи не помещались бы нигде
    final font = FontLoader('Manrope');
    for (final w in ['Regular', 'Bold', 'ExtraBold']) {
      font.addFont(rootBundle.load('assets/fonts/Manrope-$w.ttf'));
    }
    await font.load();
  });

  test('накладная: длинный заказ занимает несколько страниц', () async {
    final out = Platform.environment['ZK_PDF_DIR'];
    final n = <int, int>{};
    for (final k in [3, 16, 17, 60, 499]) {
      final pdf = await invoicePdf(order(k));
      n[k] = pages(pdf);
      if (out != null) File('$out/inv$k.pdf').writeAsBytesSync(pdf);
    }
    expect(n[3], 1);
    expect(n[60], greaterThan(1));
    expect(n[499], greaterThan(8));
  });

  test('поиск: маленькими буквами, без кавычек, кыргызские буквы как русские', () {
    expect(plain('  МОЛОКО «Ак-Сүт»  Ёлка '), 'молоко ак-сут елка');
    expect(plain('Көк өң'), 'кок он');
    pb = PocketBase('http://127.0.0.1');
    expect(searchFilter('Ак сүт'), 'search ~ "ак" && search ~ "сут"');
    expect(searchFilter(' сүт-молоко 2,5% '), 'search ~ "сут" && search ~ "молоко" && search ~ "2,5"');
    expect(searchFilter('-'), "id = ''");
  });

  test('подписи: объём с запятой, цена за штуку, буквы в кружке', () {
    expect(lineName({'name': 'Молоко', 'volume_text': '0.5 л'}), 'Молоко, 0,5 л');
    expect(perWord({'pack_type': 'piece'}), 'шт');
    expect(perWord({'pack_type': 'box'}), 'коробка');
    expect(initials('ОсОО «Ак-Сүт»'), 'ОА');
    expect(initials(''), '?');
  });

  test('ответ «слишком часто» внутри пакета', () {
    final e = ClientException(statusCode: 400, response: {'data': {'requests': {'30': {'code': 'batch_request_failed', 'response': {'data': {}, 'message': 'Too Many Requests.', 'status': 429}}}}});
    expect(tooOften(e), true);
    expect(errText(e), contains('Слишком много попыток'));
    expect(tooOften(ClientException(statusCode: 400)), false);
  });

  testWidgets('карточки товаров помещаются на узком экране и с крупным шрифтом', (t) async {
    SharedPreferences.setMockInitialValues({});
    prefs = await SharedPreferences.getInstance();
    initClient();
    t.view.physicalSize = const Size(360, 1400);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final now = DateTime.now().toUtc().toIso8601String();
    final list = [
      for (var i = 0; i < 4; i++)
        {'id': 'p$i', 'name': i.isEven ? 'Молоко ультрапастеризованное Ак-Сүт отборное' : 'Соль', 'price': 90, 'pack_type': 'piece', 'volume': .5, 'volume_unit': 'l', 'in_stock': true, 'created': now, 'expand': {'supplier': {'name': 'ОсОО «Очень длинное название поставщика»'}}},
    ];
    for (final scale in [1.0, 1.6]) {
      await t.pumpWidget(MaterialApp(
        theme: zkTheme(Brightness.light),
        home: MediaQuery(
          data: MediaQueryData(size: const Size(360, 1400), textScaler: TextScaler.linear(scale)),
          child: Scaffold(body: SingleChildScrollView(child: Padding(padding: const EdgeInsets.all(16), child: Builder(builder: (c) => productGrid(c, list, true))))),
        ),
      ));
      expect(t.takeException(), null, reason: 'шрифт ×$scale');
      expect(find.byType(AddBtn), findsNWidgets(4));
      final card = t.getRect(find.byType(ShopCard).first), add = t.getRect(find.byType(AddBtn).first);
      expect(add.bottom, lessThanOrEqualTo(card.bottom - 4), reason: 'кнопка «+» внутри карточки, шрифт ×$scale');
    }
  });

  testWidgets('отклонённая заявка: причина, кнопка и форма с прежними данными', (t) async {
    SharedPreferences.setMockInitialValues({});
    prefs = await SharedPreferences.getInstance();
    initClient();
    t.view.physicalSize = const Size(360, 900);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    Future<void> show(String role, Map<String, dynamic> co, [double scale = 1]) => t.pumpWidget(MaterialApp(
          theme: zkTheme(Brightness.light),
          home: MediaQuery(
            data: MediaQueryData(size: const Size(360, 900), textScaler: TextScaler.linear(scale)),
            child: Scaffold(body: SingleChildScrollView(child: Builder(builder: (c) => pendingBanner(c, role, co)))),
          ),
        ));
    final co = {'id': 'c1', 'name': 'Магазин Ак-Жол', 'inn': '12345678901234', 'address': 'Чуй 1', 'phone': '+996700123456', 'status': 'rejected', 'block_reason': 'ИНН не найден. ' * 20};
    app.co = co;
    addTearDown(() => app.co = null);
    await show('shop', {...co, 'status': 'active'});
    expect(find.byType(Text), findsNothing);
    await show('shop', {...co, 'status': 'pending'});
    expect(find.textContaining('на проверке'), findsOneWidget);
    expect(find.text('Исправить и отправить снова'), findsNothing);
    await show('courier', co);
    expect(find.text('Исправить и отправить снова'), findsNothing);
    await show('shop', co, 1.6);
    expect(t.takeException(), null);
    await show('shop', co);
    expect(find.text('Заявка отклонена'), findsOneWidget);
    await t.tap(find.text('Исправить и отправить снова'));
    await t.pumpAndSettle();
    expect(find.text('Исправить заявку'), findsOneWidget);
    expect(find.text('12345678901234'), findsOneWidget);
    // Менять ничего не нужно: кнопка активна сразу
    expect(t.widget<FilledButton>(find.widgetWithText(FilledButton, 'Отправить снова')).onPressed, isNotNull);
  });
}
