// Общее для приложения Zakup.KG: связь с PocketBase, состояние, форматы дат, цен и телефонов.
// Логика повторяет сайт (server/pb_public/app/js/core.js), чтобы приложение и сайт вели себя одинаково.
import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'i18n.dart';

typedef J = Map<String, dynamic>;

late SharedPreferences prefs;
late PocketBase pb;

// Последние данные экранов (Loader с cache:), только в памяти до закрытия приложения. Чистится при выходе из аккаунта.
final Map<String, Object?> screenCache = {};

// ---------- Адрес сервера ----------
// Веб-версия лежит на том же сервере, что и PocketBase (pb_public/mobile), поэтому адрес берётся из страницы.
// В приложении на телефоне адрес вводится один раз на экране входа, например http://192.168.1.10:8090.
// Если при сборке задан адрес (--dart-define=ZAKUP_SERVER=https://...), он подставляется сам и вводить ничего не нужно.
const String _builtInServer = String.fromEnvironment('ZAKUP_SERVER');
// Адрес зашит при сборке: пользователям его не показываем и сменить не даём.
const bool serverBuiltIn = _builtInServer != '';
String serverURL() {
  if (serverBuiltIn && !kIsWeb) return normServer(_builtInServer);
  final saved = prefs.getString('zk-server') ?? '';
  if (saved.isNotEmpty) return saved;
  if (kIsWeb) return Uri.base.origin;
  return '';
}

String normServer(String s) {
  var v = s.trim();
  if (v.isEmpty) return '';
  if (!v.startsWith('http://') && !v.startsWith('https://')) v = 'http://$v';
  final u = Uri.tryParse(v);
  if (u == null || u.host.isEmpty) return '';
  // Порт PocketBase по умолчанию, если не указан
  final port = u.hasPort ? u.port : (u.scheme == 'http' ? 8090 : 443);
  return Uri(scheme: u.scheme, host: u.host, port: port).toString();
}

// Сервер ответил 401: сеанс закончился или аккаунт заблокирован — показать вход.
void Function()? onUnauthorized;

class _Watch extends http.BaseClient {
  http.Client inner = http.Client();

  // Повтор чтения при обрыве связи. Пока приложение лежит в фоне, телефон закрывает соединения, и первый запрос
  // после этого падает («Нет связи с сервером»), хотя сервер работает. Запросы на чтение (GET) повторяем до 2 раз
  // с новым соединением; изменения (POST, PATCH, DELETE) не повторяем, чтобы не сделать их дважды.
  Future<http.StreamedResponse> _sendWithRetry(http.BaseRequest request) async {
    if (request.method != 'GET' || request is! http.Request) return inner.send(request);
    for (var attempt = 0;; attempt++) {
      final copy = http.Request(request.method, request.url)..headers.addAll(request.headers)..followRedirects = request.followRedirects;
      try {
        return await inner.send(attempt == 0 ? request : copy);
      } on Exception catch (_) {
        if (attempt >= 2) rethrow;
        // Новый клиент — новые соединения. Старый не закрываем: им могут пользоваться другие запросы.
        inner = http.Client();
        await Future<void>.delayed(Duration(milliseconds: 300 * (attempt + 1)));
      }
    }
  }

  // Соединение живёт, пока запросы идут подряд. После 10 с тишины (приложение в фоне, экран выключен) телефон или сеть
  // могли его оборвать, и первая отправка (POST) упала бы: открываем новое заранее.
  DateTime _last = DateTime.now();
  int _busy = 0;

  @override
  void close() => inner.close();

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final now = DateTime.now();
    if (now.difference(_last) > const Duration(seconds: 10)) {
      final old = inner;
      inner = http.Client();
      if (_busy == 0) old.close();
    }
    _last = now;
    _busy++;
    final http.StreamedResponse r;
    try {
      r = await _sendWithRetry(request);
    } finally {
      _busy--;
    }
    if (r.statusCode == 401 && request.headers['Authorization']?.isNotEmpty == true && !request.url.path.endsWith('auth-with-password')) {
      scheduleMicrotask(() => onUnauthorized?.call());
    }
    return r;
  }
}

void initClient() {
  final store = AsyncAuthStore(
    save: (String data) async => prefs.setString('zk_app_auth', data),
    initial: prefs.getString('zk_app_auth'),
    clear: () async => prefs.remove('zk_app_auth'),
  );
  // Одно соединение на все запросы (reuseHTTPClient). Без этого PocketBase открывает новое https-соединение на каждый
  // запрос: через Tailscale Funnel это ~0,8 с только на установку соединения, экраны из 3–4 запросов грузились секундами.
  try {
    pb.close(); // при смене адреса сервера (сборка для разработки) закрыть старое соединение
  } catch (_) {}
  pb = PocketBase(serverURL(), authStore: store, httpClientFactory: _Watch.new, reuseHTTPClient: true);
}

String pf(String expr, Map<String, dynamic> params) => pb.filter(expr, params);

// Несколько запросов одновременно. В отличие от (a, b).wait, ошибка приходит как есть (например, «нет связи»),
// а не обёрнутой в ParallelWaitError: на неё смотрят errText и тихий повтор загрузки.
Future<(A, B)> both<A, B>(Future<A> a, Future<B> b) async {
  final r = await Future.wait<Object?>([a, b]);
  return (r[0] as A, r[1] as B);
}

Future<(A, B, C)> all3<A, B, C>(Future<A> a, Future<B> b, Future<C> c) async {
  final r = await Future.wait<Object?>([a, b, c]);
  return (r[0] as A, r[1] as B, r[2] as C);
}

// ---------- Ошибки ----------
const _notUnique = {'inn': 'Такой ИНН уже зарегистрирован', 'phone': 'Этот номер уже зарегистрирован', 'barcode': 'Такой штрихкод уже есть'};
const _field = {'phone': 'Телефон', 'inn': 'ИНН', 'name': 'Название', 'password': 'Пароль', 'address': 'Адрес', 'photos': 'Фото', 'price': 'Цена', 'barcode': 'Штрихкод'};

final _ru = RegExp('[а-яё]', caseSensitive: false);

String errText(Object? err) {
  if (err == null) return tr('Ошибка');
  if (err is ClientException) {
    if (err.statusCode == 0) return tr('Нет связи с сервером');
    if (err.statusCode == 401) return tr('Сеанс закончился, войдите снова');
    if (err.statusCode == 403) return tr('Нет доступа');
    if (err.statusCode == 404) return tr('Запись не найдена');
    if (err.statusCode == 429) return tr('Слишком много попыток. Подождите минуту и попробуйте снова');
    final data = err.response['data'];
    if (data is Map) {
      for (final e in data.entries) {
        final v = e.value, k = e.key.toString();
        if (v is Map) {
          if (v['code'] == 'validation_not_unique') return tr(_notUnique[k] ?? '${_field[k] ?? k}: уже занято');
          if (k == 'inn' && '${v['code']}'.startsWith('validation_')) return tr('ИНН: нужно 14 цифр');
          if (v['code'] == 'validation_required') return '${tr(_field[k] ?? k)}: ${tr('заполните поле')}';
          // Пакетный запрос: ответ первого неудачного запроса лежит внутри
          final inner = k == 'requests' && v.values.isNotEmpty ? v.values.first : null;
          if (inner is Map && inner['response'] is Map) {
            return errText(ClientException(statusCode: tooOften(err) ? 429 : err.statusCode, response: Map<String, dynamic>.from(inner['response'] as Map)));
          }
          if (v['message'] != null) {
            // Свои сообщения PocketBase пишет по-английски — вместо них общий текст
            if (!_ru.hasMatch('${v['message']}')) return _field[k] != null ? '${tr(_field[k]!)}: ${tr('проверьте значение')}' : tr('Не получилось, попробуйте ещё раз');
            return '${_field[k] != null ? '${tr(_field[k]!)}: ' : ''}${tr('${v['message']}')}';
          }
        }
      }
    }
    final m = '${err.response['message'] ?? ''}';
    if (m.startsWith('Failed to create record') || m.startsWith('Failed to update record') || m.startsWith('Failed to delete record')) return tr('Нет прав на это действие');
    if (m.startsWith("The requested resource wasn't found")) return tr('Запись не найдена');
    if (m.startsWith('Something went wrong')) return tr('Ошибка на сервере, попробуйте ещё раз');
    if (m.startsWith('Failed to authenticate')) return tr('Неверный номер или пароль');
    return m.isEmpty ? tr('Ошибка') : _ru.hasMatch(m) ? tr(m) : tr('Не получилось, попробуйте ещё раз');
  }
  final s = err.toString();
  return s.startsWith('Exception: ') ? s.substring(11) : s;
}

int errStatus(Object? e) => e is ClientException ? e.statusCode : -1;

/// Ответ «слишком часто» (429) на сам запрос или на один из запросов внутри пакета.
bool tooOften(Object? e) {
  if (errStatus(e) == 429) return true;
  final data = e is ClientException ? e.response['data'] : null, inner = data is Map ? data['requests'] : null;
  return inner is Map && inner.values.any((x) => x is Map && x['response'] is Map && (x['response'] as Map)['status'] == 429);
}

/// Сервер сейчас не может ответить: нет связи (0), перегрузка (429) или сервер перезапускается — Funnel отвечает
/// 502/503/504. Вход при этом не стираем, а пробуем позже. Выход — только на 400/401/403/404 (вход недействителен).
bool serverBusy(Object? e) {
  final s = errStatus(e);
  return s == 0 || s == 429 || s >= 500;
}

// ---------- Числа ----------
String fmt(num? n) {
  final v = (n ?? 0).round();
  final s = v.abs().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(' ');
    b.write(s[i]);
  }
  return (v < 0 ? '-' : '') + b.toString();
}

num numOf(dynamic v) => v is num ? v : num.tryParse('$v') ?? 0;

String plural(int n, String a, String b, String c) =>
    n % 10 == 1 && n % 100 != 11 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? b : c;
String posWord(int n) => '$n ${plural(n, 'позиция', 'позиции', 'позиций')}';

// ---------- Даты (время Бишкека, UTC+6 без перехода на летнее время) ----------
DateTime? toDate(dynamic s) {
  final t = '${s ?? ''}';
  if (t.isEmpty) return null;
  return DateTime.tryParse(t.replaceFirst(' ', 'T'));
}

DateTime _bk(DateTime d) => d.toUtc().add(const Duration(hours: 6));
String _p2(int n) => n.toString().padLeft(2, '0');
String dayISO(DateTime d) { final b = _bk(d); return '${b.year}-${_p2(b.month)}-${_p2(b.day)}'; }
String todayISO() => dayISO(DateTime.now());
String addDays(String iso, int n) {
  final d = DateTime.parse('${iso}T06:00:00Z').add(Duration(days: n));
  return '${d.year}-${_p2(d.month)}-${_p2(d.day)}';
}
// Дата без времени хранится как полдень по Бишкеку, чтобы день не съезжал.
String dateValue(String iso) => '$iso 06:00:00.000Z';
String isoOf(dynamic s) { final d = toDate(s); return d == null ? '' : dayISO(d); }
String dm(dynamic s) { final i = s is String && RegExp(r'^\d{4}-\d\d-\d\d$').hasMatch(s) ? s : isoOf(s); return i.isEmpty ? '' : '${i.substring(8, 10)}.${i.substring(5, 7)}'; }
String dmy(dynamic s) { final i = isoOf(s); return i.isEmpty ? '' : '${i.substring(8, 10)}.${i.substring(5, 7)}.${i.substring(0, 4)}'; }
String hm(dynamic s) { final d = toDate(s); if (d == null) return ''; final b = _bk(d); return '${_p2(b.hour)}:${_p2(b.minute)}'; }
const _mon = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
String dLong(String iso) => '${int.parse(iso.substring(8, 10))} ${_mon[int.parse(iso.substring(5, 7)) - 1]}';
int? dayDiff(dynamic s) {
  final i = s is String && RegExp(r'^\d{4}-\d\d-\d\d$').hasMatch(s) ? s : isoOf(s);
  if (i.isEmpty) return null;
  return DateTime.parse('${i}T06:00:00Z').difference(DateTime.parse('${todayISO()}T06:00:00Z')).inHours ~/ 24;
}
String dayWord(int? k) => k == 0 ? 'сегодня' : k == 1 ? 'завтра' : k == 2 ? 'послезавтра' : '';
String ago(dynamic s) {
  final d = toDate(s);
  if (d == null) return '';
  final min = DateTime.now().difference(d).inMinutes;
  if (min < 1) return 'только что';
  if (min < 60) return '$min мин назад';
  if (min < 60 * 6) return '${min ~/ 60} ч назад';
  final k = dayDiff(s);
  if (k == 0) return 'сегодня, ${hm(s)}';
  if (k == -1) return 'вчера, ${hm(s)}';
  return dmy(s);
}

// ---------- Телефоны ----------
String ph9(dynamic p) {
  var d = '${p ?? ''}'.replaceAll(RegExp(r'\D'), '');
  if (d.length == 12 && d.startsWith('996')) d = d.substring(3);
  return d.length > 9 ? d.substring(d.length - 9) : d;
}
String fullPhone(String d9) => '+996$d9';
String fmtPhone(dynamic p) {
  final d = ph9(p);
  return d.length == 9 ? '+996 ${d.substring(0, 3)} ${d.substring(3, 5)} ${d.substring(5, 7)} ${d.substring(7)}' : '${p ?? ''}';
}
String initials(dynamic n) {
  // Кавычки и знаки не считаем: у «ОсОО «Ак-Сүт»» буквы ОА
  final w = RegExp(r'[\p{L}\p{N}]\S*', unicode: true).allMatches('${n ?? ''}').take(2).map((m) => m[0]![0]).join().toUpperCase();
  return w.isEmpty ? '?' : w;
}
String shortName(dynamic n) {
  final p = '${n ?? ''}'.split(' ');
  return p.length > 1 && p[1].isNotEmpty ? '${p[0]} ${p[1][0]}.' : p[0];
}

// ---------- Товары ----------
class PackType {
  final String name, unit, per, inU;
  final String? packL;
  const PackType(this.name, this.unit, this.per, this.packL, this.inU);
}
const TYPE = {
  'box': PackType('Коробка', 'кор', 'за коробку', 'Кол-во в коробке, шт', 'коробках'),
  'block': PackType('Блок', 'бл', 'за блок', 'Кол-во в блоке, шт', 'блоках'),
  'kg': PackType('Весовой', 'кг', 'за кг', null, 'килограммах'),
  'piece': PackType('Штучный', 'шт', 'за шт', null, 'штуках'),
};
PackType typeOf(J p) => TYPE[p['pack_type']] ?? TYPE['piece']!;
/// «90 с / шт», «900 с / коробка»: у штучных и весовых — единица, а не слово «штучный».
String perWord(J p) { final t = typeOf(p); return t.packL != null ? t.name.toLowerCase() : t.unit; }
const VOL_U = {'ml': 'мл', 'l': 'л', 'g': 'г', 'kg': 'кг', 'pcs': 'шт'};
String volText(J? p) {
  if (p == null || p['volume'] == null || numOf(p['volume']) == 0) return '';
  final v = numOf(p['volume']);
  final s = v == v.roundToDouble() ? v.round().toString() : v.toString().replaceAll('.', ',');
  return '$s ${VOL_U[p['volume_unit']] ?? ''}'.trim();
}
String nameVol(J p) => '${p['name'] ?? ''}${volText(p).isNotEmpty ? ', ${volText(p)}' : ''}';
/// Строка заказа: объём сервер записал с точкой («0.5 л»), показываем как в каталоге — «0,5 л».
String lineName(J l) => '${l['name']}${'${l['volume_text'] ?? ''}'.isNotEmpty ? ', ${'${l['volume_text']}'.replaceFirst('.', ',')}' : ''}';

/// Текст для поиска — как его готовит сервер (pb_hooks/lib/search.js): база различает большие и маленькие русские буквы.
String plain(String s) => s.toLowerCase().replaceAll('ё', 'е').replaceAll('ү', 'у').replaceAll('ө', 'о').replaceAll('ң', 'н')
    .replaceAll(RegExp('[«»"“”„]'), '').replaceAll(RegExp(r'\s+'), ' ').trim();
/// Каждое слово ищем отдельно, дефис — как пробел: «ак сут» и «сут молоко» находят «Молоко Ак-Сүт».
String searchFilter(String q) {
  final words = plain(q).split(RegExp(r'[\s\-‐‑–—%\\]+')).where((w) => w.isNotEmpty).take(6);
  return words.isEmpty ? "id = ''" : words.map((w) => pf('search ~ {:w}', {'w': w})).join(' && ');
}

String fileURL(J? rec, String? file, {String? thumb}) {
  if (rec == null || file == null || file.isEmpty) return '';
  final col = '${rec['collectionId'] ?? rec['collectionName'] ?? ''}';
  return pb.buildURL('/api/files/${Uri.encodeComponent(col)}/${Uri.encodeComponent('${rec['id']}')}/${Uri.encodeComponent(file)}', thumb == null ? {} : {'thumb': thumb}).toString();
}
List<String> strList(dynamic v) => v is List ? v.map((e) => '$e').toList() : (v is String && v.isNotEmpty ? [v] : []);
String prodPhoto(J? p, [String thumb = '200x200']) {
  final ph = strList(p?['photos']);
  return ph.isEmpty ? '' : fileURL(p, ph.first, thumb: thumb);
}

// ---------- Заказы ----------
const ORDER_EXPAND = 'shop,supplier,reject_reason,order_items_via_order.product';
String orderNo(dynamic n) => '${n ?? ''}'.padLeft(4, '0');
J ex(J o, String k) { final e = o['expand']; if (e is Map && e[k] is Map) return J.from(e[k]); return {}; }
/// Сообщение в поддержке от сотрудника Zakup.KG (в поле admin — id сотрудника, а не true/false).
bool fromSupport(J m) => '${m['admin'] ?? ''}'.isNotEmpty;
List<J> exList(J o, String k) { final e = o['expand']; if (e is Map && e[k] is List) return (e[k] as List).map((x) => J.from(x as Map)).toList(); return []; }
List<J> items(J o) => exList(o, 'order_items_via_order');
num lineSum(J l) => numOf(l['price']) * numOf(l['qty']);
String qtyText(J l) { final q = numOf(l['qty']); return '${q == q.roundToDouble() ? q.round() : q.toString().replaceAll('.', ',')} ${l['unit'] ?? ''}'; }
J shopOf(J o) => ex(o, 'shop');
J supOf(J o) => ex(o, 'supplier');

// Причина отказа: от поставщика (из справочника и комментарий) или отмена Zakup.KG (только комментарий)
/// shop — отменил сам магазин, пока поставщик не принял; admin — Zakup.KG; иначе — поставщик.
({bool admin, bool shop, String text}) rejectText(J o) {
  if (o['shop_cancelled'] == true) return (admin: false, shop: true, text: '');
  final r = ex(o, 'reject_reason');
  final c = '${o['reject_comment'] ?? ''}';
  if ('${o['reject_reason'] ?? ''}'.isEmpty && c.isNotEmpty) return (admin: true, shop: false, text: c);
  final t = '${r['text'] ?? ''}';
  if (c.isNotEmpty && t != c) return (admin: false, shop: false, text: t == 'Другое' || t.isEmpty ? c : '$t: $c');
  return (admin: false, shop: false, text: t);
}

// Оплата: now — сразу при получении, defer — в отсрочку с доставки, без пени.
// Срок отсрочки у каждого поставщика свой (companies.payment_defer_days), заказ запоминает его при оформлении (orders.defer_days).
const DEFER_DAYS = 15; // если у поставщика или заказа срока нет
int supDeferDays(J? co) { final n = numOf(co?['payment_defer_days']).round(); return n > 0 ? n : DEFER_DAYS; }
int deferDays(J o) { final n = numOf(o['defer_days']).round(); return n > 0 ? n : DEFER_DAYS; }
String deferTerms(int n) => 'Отсрочка $n дн. с доставки. Долг можно погасить досрочно.';
String payWay(J o) => o['payment'] == 'defer' ? 'В отсрочку на ${deferDays(o)} дн.' : 'Сразу при получении';
String dueISO(J o) => o['payment'] == 'defer' && '${o['delivered_at'] ?? ''}'.isNotEmpty ? addDays(isoOf(o['delivered_at']), deferDays(o)) : '';
int overdueDays(J o) {
  final d = dueISO(o);
  if (d.isEmpty || o['paid'] == true || o['status'] != 'delivered') return 0;
  final k = dayDiff(d) ?? 0;
  return k < 0 ? -k : 0;
}
String dueText(J o) {
  final d = dueISO(o);
  if (d.isEmpty) return '';
  final k = dayDiff(d) ?? 0;
  return '${tr('до')} ${dm(d)}${k > 0 ? ', ${tr('осталось')} $k ${tr('дн.')}' : k == 0 ? ', ${tr('сегодня')}' : ', ${tr('просрочен на')} ${-k} ${tr('дн.')}'}';
}
bool hasInvoice(J o) => o['status'] == 'in_work' || o['status'] == 'delivered';

// Случайный id записи PocketBase (15 символов a-z0-9) для пакетного заказа
String newId() {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  final r = Random.secure();
  return List.generate(15, (_) => a[r.nextInt(36)]).join();
}

String jsonStr(Object v) => jsonEncode(v);
