// Состояние сеанса: кто вошёл, его компания, справочники, корзина, счётчики, живые обновления.
import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart' show WidgetsBinding;
import 'package:pocketbase/pocketbase.dart';

import 'core.dart';
import 'i18n.dart';
import 'img_cache.dart';
import 'push.dart';

class CartItem {
  String pid;
  int q;
  bool urgent;
  CartItem(this.pid, this.q, this.urgent);
  J toJson() => {'pid': pid, 'q': q, 'urgent': urgent};
}

class AppState extends ChangeNotifier {
  J? me, co;
  String? role; // shop | supplier | courier
  List<J> cats = [], reasons = [];
  Map<String, bool> flags = {};
  final Map<String, J> prod = {}; // товары, которые уже видели (для корзины и карточки)
  List<CartItem> cart = [];
  int unread = 0, newOrders = 0, work = 0;
  bool needsCompany = false; // регистрация оборвалась после создания аккаунта

  bool flag(String k) => flags[k] != false;
  bool get working => co?['status'] == 'active';
  String get uid => '${me?['id'] ?? ''}';

  void refresh() => notifyListeners();

  // ---------- Вход ----------
  /// Сеанс открыт: загрузить компанию и справочники. false — нужно показать вход.
  Future<bool> afterLogin() async {
    final rec = pb.authStore.record;
    if (rec == null || rec.collectionName != 'users') {
      pb.authStore.clear();
      return false;
    }
    me = rec.toJson();
    role = '${me!['role']}';
    if ('${me!['company'] ?? ''}'.isEmpty && role != 'courier') {
      needsCompany = true;
      notifyListeners();
      return true;
    }
    needsCompany = false;
    final res = await Future.wait([
      pb.collection('companies').getOne('${me!['company']}'),
      pb.collection('categories').getFullList(filter: 'active = true', sort: 'sort_order,name'),
      pb.collection('reject_reasons').getFullList(filter: 'active = true', sort: 'sort_order,text'),
      pb.collection('settings').getFullList(),
    ]);
    final was = co?['status'];
    co = (res[0] as RecordModel).toJson();
    if (was != null && was != co!['status']) companyTick.value++;
    cats = (res[1] as List<RecordModel>).map((r) => r.toJson()).toList();
    reasons = (res[2] as List<RecordModel>).map((r) => r.toJson()).toList();
    flags = {for (final f in res[3] as List<RecordModel>) '${f.data['key']}': f.data['enabled'] == true};
    prefs.setString('zk-boot', jsonEncode({'uid': uid, 'co': co, 'cats': cats, 'reasons': reasons, 'flags': flags}));
    final l = '${me!['language'] ?? ''}';
    if ((l == 'ru' || l == 'ky') && l != lang) setLang(l, fromServer: true);
    loadCart();
    startLive();
    refreshBadges();
    _startPush();
    notifyListeners();
    return true;
  }

  /// Быстрый запуск: вход сохранён, компания и справочники — с прошлого запуска. Главный экран открывается сразу,
  /// а свежие данные (authRefresh + afterLogin) подгружаются в фоне. false — сохранённого нет, грузим как обычно.
  bool restoreSession() {
    final rec = pb.authStore.record;
    if (!pb.authStore.isValid || rec == null || rec.collectionName != 'users') return false;
    try {
      final b = jsonDecode(prefs.getString('zk-boot') ?? '') as Map<String, dynamic>;
      if (b['uid'] != rec.id || b['co'] == null) return false;
      me = rec.toJson();
      role = '${me!['role']}';
      needsCompany = false;
      co = Map<String, dynamic>.from(b['co'] as Map);
      cats = [for (final c in b['cats'] as List) Map<String, dynamic>.from(c as Map)];
      reasons = [for (final c in b['reasons'] as List) Map<String, dynamic>.from(c as Map)];
      flags = {for (final e in (b['flags'] as Map).entries) '${e.key}': e.value == true};
    } catch (_) {
      return false;
    }
    loadCart();
    notifyListeners();
    return true;
  }

  // Push-уведомления: при первом входе старые уведомления не всплывают, дальше приходят новые.
  Future<void> _startPush() async {
    try {
      if ((prefs.getString('zk-push-last') ?? '').isEmpty) {
        final r = await pb.collection('notifications').getList(page: 1, perPage: 1, sort: '-created', fields: 'created');
        await markPushSeen(prefs, r.items.isEmpty ? DateTime.now().toUtc().toIso8601String().replaceFirst('T', ' ') : '${r.items.first.data['created']}');
      }
      await enablePush();
      await connectFcm();
    } catch (_) {}
  }

  /// Сказать серверу, что push этого аккаунта слать на этот телефон. Вызывается после каждого входа
  /// и после смены пароля: сервер при ней забывает все телефоны аккаунта.
  Future<void> connectFcm() => enableFcm(prefs, (fid) async {
        final r = await pb.send<Map<String, dynamic>>('/api/zakup/push/register', method: 'POST', body: {'fid': fid, 'platform': 'android'});
        return r['enabled'] == true;
      });

  /// Проверить новые уведомления (на случай, если живое соединение прервалось) и показать их push.
  Future<void> checkPush() async {
    try {
      final last = prefs.getString('zk-push-last') ?? '';
      final f = last.isEmpty ? 'read = false' : pf('read = false && created > {:t}', {'t': last});
      final r = await pb.collection('notifications').getList(page: 1, perPage: 10, filter: f, sort: 'created', fields: 'id,text,created');
      for (final n in r.items) {
        await pushNotification(prefs, n.toJson(), front: appInFront);
      }
    } catch (_) {}
  }

  Future<void> login(String phone, String pw) async {
    await pb.collection('users').authWithPassword(phone, pw);
  }

  void logout() {
    screenCache.clear();
    prefs.remove('zk-boot');
    clearImageCache();
    stopLive();
    final fid = savedFid(prefs), token = pb.authStore.token;
    if (fid.isNotEmpty && token.isNotEmpty) {
      pb.send<dynamic>('/api/zakup/push/unregister', method: 'POST', body: {'fid': fid}, headers: {'Authorization': token}).ignore();
    }
    disablePush(prefs);
    pb.authStore.clear();
    me = null;
    co = null;
    role = null;
    prod.clear();
    cart = [];
    unread = newOrders = work = 0;
    needsCompany = false;
    notifyListeners();
  }

  // ---------- Язык ----------
  void setLang(String l, {bool fromServer = false}) {
    langN.value = l;
    prefs.setString('zk-lang', l);
    // Язык запоминается в аккаунте, чтобы приложение, сайт и уведомления были на нём же.
    if (!fromServer && me != null && me!['language'] != l) {
      pb.collection('users').update(uid, body: {'language': l}).then((u) { me = u.toJson(); }, onError: (_) {});
    }
    notifyListeners();
    // Перерисовать все экраны: тексты переводятся при отрисовке, а не все экраны слушают смену языка.
    WidgetsBinding.instance.reassembleApplication();
  }

  // ---------- Корзина (хранится на телефоне для каждого аккаунта) ----------
  String get _cartKey => 'zk-cart-$uid';
  void loadCart() {
    try {
      final raw = prefs.getString(_cartKey);
      cart = raw == null ? [] : (jsonDecode(raw) as List).map((x) => CartItem('${x['pid']}', (x['q'] as num).toInt(), x['urgent'] == true)).toList();
    } catch (_) {
      cart = [];
    }
  }

  void saveCart() {
    if (cart.isEmpty) {
      prefs.remove(_cartKey);
    } else {
      prefs.setString(_cartKey, jsonEncode(cart.map((c) => c.toJson()).toList()));
    }
    notifyListeners();
  }

  void addToCart(String pid, int q, bool urgent) {
    final i = cart.indexWhere((c) => c.pid == pid);
    if (i > -1) {
      cart[i].q += q;
      cart[i].urgent = cart[i].urgent || urgent;
    } else {
      cart.add(CartItem(pid, q, urgent));
    }
    saveCart();
  }

  // ---------- Отправка заказа без дублей ----------
  // Связь может оборваться, когда сервер заказ уже принял, а ответ не дошёл. Поэтому номер записи заказа и его товары
  // запоминаем до отправки: { <поставщик>: { id, q: { <товар>: <количество> } } }. Ещё одно нажатие отправляет заказ с тем же
  // номером, второй такой сервер не примет, а дошедший находим по номеру и убираем его товары из корзины. Так же — на сайте.
  String get _sendKey => 'zk-send-$uid';
  J get sendingOrders {
    try {
      return J.from(jsonDecode(prefs.getString(_sendKey) ?? '{}') as Map);
    } catch (_) {
      return {};
    }
  }

  Future<void> setSending(String supplier, J? v) async {
    final p = sendingOrders;
    if (v == null) {
      p.remove(supplier);
    } else {
      p[supplier] = v;
    }
    await (p.isEmpty ? prefs.remove(_sendKey) : prefs.setString(_sendKey, jsonEncode(p)));
  }

  /// Убрать из корзины товары, которые ушли в заказ (столько, сколько в нём было).
  void takeFromCart(Map q) {
    for (final c in cart) {
      c.q -= (q[c.pid] as num? ?? 0).toInt();
    }
    cart.removeWhere((c) => c.q <= 0);
    saveCart();
  }

  /// Дошёл ли заказ: true — он на сервере, false — его там нет, null — узнать не вышло.
  Future<bool?> arrived(String supplier) async {
    final s = sendingOrders[supplier];
    if (s is! Map) return false;
    try {
      await pb.collection('orders').getOne('${s['id']}', fields: 'id');
    } catch (e) {
      return errStatus(e) == 404 ? false : null;
    }
    await setSending(supplier, null);
    takeFromCart(s['q'] as Map? ?? {});
    return true;
  }

  /// Дошедшие заказы прошлых попыток: их номера записей.
  Future<List<String>> settleSent() async {
    final p = sendingOrders, ids = <String>[];
    for (final e in p.entries) {
      if (await arrived(e.key) == true) ids.add('${(e.value as Map)['id']}');
    }
    return ids;
  }

  CartItem? inCart(String pid) {
    for (final c in cart) {
      if (c.pid == pid) return c;
    }
    return null;
  }

  // Оплата заказа: now — сразу при получении, defer — в отсрочку. Последний выбор запоминается.
  String get payMode => prefs.getString('zk-pay-$uid') == 'defer' ? 'defer' : 'now';
  set payMode(String v) {
    prefs.setString('zk-pay-$uid', v);
    notifyListeners();
  }

  // ---------- Счётчики ----------
  Future<int> count(String col, String filter) async => (await pb.collection(col).getList(page: 1, perPage: 1, filter: filter, fields: 'id')).totalItems;

  Future<void> refreshBadges() async {
    try {
      unread = await count('notifications', 'read = false');
      if (role == 'supplier') newOrders = await count('orders', "status = 'new'");
      if (role == 'courier') work = await count('orders', "status = 'in_work'");
    } catch (_) {/* не главное */}
    notifyListeners();
  }

  // ---------- Живые обновления ----------
  // Экран подписывается на tick и перечитывает данные, когда что-то изменилось на сервере.
  final ValueNotifier<int> ordersTick = ValueNotifier(0);
  final ValueNotifier<int> notifTick = ValueNotifier(0);
  final ValueNotifier<int> companyTick = ValueNotifier(0); // компанию проверили или заблокировали: каталог открылся или закрылся
  final ValueNotifier<int> supportTick = ValueNotifier(0);
  final StreamController<String> toasts = StreamController.broadcast();
  final List<UnsubscribeFunc> _live = [];
  Timer? _poll;

  Future<void> startLive() async {
    stopLive();
    void on(String col, RecordSubscriptionEvent e) {
      final r = e.record?.toJson() ?? {};
      switch (col) {
        case 'notifications':
          if (e.action == 'create' && r['text'] != null) {
            if (appInFront) toasts.add('${r['text']}');
            pushNotification(prefs, r, front: appInFront);
          }
          notifTick.value++;
          refreshBadges();
        case 'ticket_messages':
          supportTick.value++;
          if (e.action == 'create' && fromSupport(r)) {
            if (appInFront) {
              toasts.add(tr('Новый ответ поддержки'));
            } else if (!fcmOn(prefs)) {
              pushSupport('${tr('Новый ответ поддержки')}: ${r['text'] ?? ''}');
            }
          }
        case 'companies':
          if (co != null && r['id'] == co!['id']) {
            final was = co!['status'];
            co = r;
            if (was != co!['status']) companyTick.value++;
            if (was != co!['status'] && co!['status'] == 'active') toasts.add(tr('Компания проверена, можно работать'));
            notifyListeners();
          }
        case 'settings':
          flags['${r['key']}'] = r['enabled'] == true;
          notifyListeners();
        default:
          ordersTick.value++;
          refreshBadges();
      }
    }

    // Веб-версия не всегда держит живое соединение, поэтому данные ещё и перечитываются раз в 20 секунд.
    _poll = Timer.periodic(Duration(seconds: kIsWeb ? 20 : 60), (_) {
      ordersTick.value++;
      notifTick.value++;
      refreshBadges();
      checkPush();
    });
    for (final c in ['notifications', 'orders', 'ticket_messages', 'companies', 'settings']) {
      try {
        _live.add(await pb.collection(c).subscribe('*', (e) => on(c, e)));
      } catch (_) {/* без живых обновлений тоже работает */}
    }
  }

  void stopLive() {
    _poll?.cancel();
    _poll = null;
    for (final u in _live) {
      try {
        u();
      } catch (_) {}
    }
    _live.clear();
  }
}

final app = AppState();
