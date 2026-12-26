// Уведомления на телефоне (в шторке) и в браузере.
//
// Android с сервисами Google: push шлёт сервер через Firebase — приходит сразу, даже если приложение закрыто.
// Push показывает сам Android, поэтому приложение их не дублирует (fcmOn).
//
// Без Firebase (не настроен в сборке или на сервере, телефон без сервисов Google, iPhone, браузер) — как раньше:
// - приложение открыто или свёрнуто: уведомление приходит сразу (живое соединение с сервером);
// - приложение закрыто (Android): телефон сам проверяет сервер примерно раз в 15 минут.
// Показываем только то, что лежит в колокольчике: новые заказы, принятие, отказ, доставка, оплата, рассылки,
// а также ответы поддержки.
import 'dart:async';
import 'dart:convert';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';

const _channel = AndroidNotificationDetails(
  'zakup_main',
  'Заказы и сообщения',
  channelDescription: 'Новые заказы, их статус, оплата и ответы поддержки',
  importance: Importance.high,
  priority: Priority.high,
  color: Color(0xFF16803C),
);
const _details = NotificationDetails(android: _channel, iOS: DarwinNotificationDetails(), web: WebNotificationDetails());
const _bgTask = 'zakup-check-notifications';
const _fcmKey = 'zk-fcm'; // push на этот телефон шлёт сервер
const _fidKey = 'zk-fid'; // номер установки Firebase, под которым телефон известен серверу
const _lastKey = 'zk-push-last'; // время последнего показанного уведомления (как на сервере)

final _plugin = FlutterLocalNotificationsPlugin();
bool _ready = false;

bool get _android => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
bool get _ios => !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

/// Приложение сейчас на экране: тогда вместо push показываем обычную подсказку внизу.
bool get appInFront => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;

Future<void> _init() async {
  if (_ready) return;
  try {
    await _plugin.initialize(
      settings: const InitializationSettings(
        android: AndroidInitializationSettings('ic_stat_zakup'),
        iOS: DarwinInitializationSettings(requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false),
        web: WebInitializationSettings(),
      ),
    );
    _ready = true;
    // Канал создаём заранее: push от сервера показывает сам Android, и канал к этому времени должен быть
    await _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.createNotificationChannel(
          const AndroidNotificationChannel('zakup_main', 'Заказы и сообщения', description: 'Новые заказы, их статус, оплата и ответы поддержки', importance: Importance.high),
        );
  } catch (_) {/* браузер без уведомлений или старый телефон */}
}

/// Запуск приложения: подготовить уведомления и фоновую проверку (Android). Повторные вызовы ждут первый.
Future<void>? _initF;
Future<void> initPush() => _initF ??= _initAll();
Future<void> _initAll() async {
  await _init();
  if (_android) {
    try {
      await Workmanager().initialize(pushBackground);
    } catch (_) {}
  }
}

/// После входа: спросить разрешение на уведомления и включить проверку в фоне.
Future<void> enablePush() async {
  await initPush();
  if (!_ready) return;
  try {
    if (_android) {
      await _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.requestNotificationsPermission();
      await Workmanager().registerPeriodicTask(
        _bgTask,
        _bgTask,
        frequency: const Duration(minutes: 15),
        existingWorkPolicy: ExistingPeriodicWorkPolicy.keep,
        constraints: Constraints(networkType: NetworkType.connected),
      );
    } else if (_ios) {
      await _plugin.resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>()?.requestPermissions(alert: true, badge: true, sound: true);
    } else if (kIsWeb) {
      await _plugin.resolvePlatformSpecificImplementation<WebFlutterLocalNotificationsPlugin>()?.requestNotificationsPermission();
    }
  } catch (_) {}
}

// ---------- Firebase ----------
bool _fcmStarted = false;
Future<void>? _leaving; // отключение прошлого аккаунта: новый вход ждёт его конца
Future<bool> Function(String fid)? _sendFid; // сказать серверу «шлите push на этот телефон»; true — сервер их шлёт

/// Нажали на push: открыть заказ (ставит main.dart).
void Function(String orderId)? onPushTap;

/// Push на этот телефон шлёт сервер — своих уведомлений не показываем, иначе каждое придёт дважды.
bool fcmOn(SharedPreferences prefs) => prefs.getBool(_fcmKey) == true;

/// После входа: подключить push через Firebase. [send] передаёт номер установки серверу.
/// Не вышло (нет настроек Firebase, сервисов Google или связи) — остаётся проверка раз в 15 минут.
Future<void> enableFcm(SharedPreferences prefs, Future<bool> Function(String fid) send) async {
  if (!_android) return;
  await _leaving;
  _sendFid = send;
  try {
    await Firebase.initializeApp(); // настройки Firebase вшиты в APK (android/app/build.gradle.kts)
  } catch (_) {
    await prefs.setBool(_fcmKey, false); // сборка без Firebase
    return;
  }
  try {
    final m = FirebaseMessaging.instance;
    if (!_fcmStarted) {
      _fcmStarted = true;
      m.onRegistered.listen((fid) => _onFid(prefs, fid));
      void tap(RemoteMessage? msg) {
        final order = '${msg?.data['order'] ?? ''}';
        if (order.isNotEmpty) onPushTap?.call(order);
      }

      FirebaseMessaging.onMessageOpenedApp.listen(tap);
      unawaited(m.getInitialMessage().then(tap, onError: (_) {}));
    }
    // Номер уже известен — сообщаем сразу: после смены пароля сервер забывает телефон, а Firebase номер не меняет
    if (savedFid(prefs).isNotEmpty) await _onFid(prefs, savedFid(prefs));
    await m.register(); // ответ придёт в onRegistered
  } catch (_) {/* нет сервисов Google или связи: если push уже работали, они продолжат приходить */}
}

Future<void> _onFid(SharedPreferences prefs, String fid) async {
  final send = _sendFid;
  if (send == null) return; // уже вышли из аккаунта
  try {
    await prefs.setString(_fidKey, fid);
    final on = await send(fid);
    if (_sendFid != send) return;
    await prefs.setBool(_fcmKey, on);
    if (on) await Workmanager().cancelByUniqueName(_bgTask);
  } catch (_) {/* нет связи: повторим при следующем запуске, до этого всё как было */}
}

Future<void> _unregisterFcm() async {
  try {
    await Firebase.initializeApp();
    await FirebaseMessaging.instance.unregister().timeout(const Duration(seconds: 10));
  } catch (_) {}
}

/// Номер установки, который знает сервер (для отключения при выходе).
String savedFid(SharedPreferences prefs) => prefs.getString(_fidKey) ?? '';

/// Выход из аккаунта: push и фоновая проверка больше не нужны.
Future<void> disablePush(SharedPreferences prefs) async {
  _sendFid = null;
  final had = savedFid(prefs).isNotEmpty;
  await prefs.remove(_fcmKey);
  await prefs.remove(_fidKey);
  // Даже если сервер не узнал о выходе (нет связи), на этот телефон push больше не придут
  if (_android && (had || _fcmStarted)) _leaving = _unregisterFcm();
  if (_android) {
    try {
      await Workmanager().cancelByUniqueName(_bgTask);
    } catch (_) {}
  }
}

Future<void> _show(int id, String title, String body) async {
  await _init();
  if (!_ready) return;
  try {
    await _plugin.show(id: id & 0x7fffffff, title: title, body: body, notificationDetails: _details);
  } catch (_) {}
}

/// Показать уведомление из колокольчика (запись notifications), если оно ещё не показывалось.
/// Возвращает true, если показали push (приложение не на экране).
Future<bool> pushNotification(SharedPreferences prefs, Map<String, dynamic> n, {bool front = false}) async {
  final created = '${n['created'] ?? ''}';
  final last = prefs.getString(_lastKey) ?? '';
  if (created.isNotEmpty && created.compareTo(last) <= 0) return false;
  if (created.isNotEmpty) await prefs.setString(_lastKey, created);
  if (front || fcmOn(prefs)) return false;
  await _show('${n['id']}'.hashCode, 'Zakup.KG', '${n['text'] ?? ''}');
  return true;
}

/// Ответ поддержки, когда приложение не на экране.
Future<void> pushSupport(String text) => _show('support'.hashCode ^ DateTime.now().millisecondsSinceEpoch, 'Zakup.KG', text);

/// Запомнить, что всё до этого момента уже видели (после входа старые уведомления не всплывают).
Future<void> markPushSeen(SharedPreferences prefs, String created) async {
  final last = prefs.getString(_lastKey) ?? '';
  if (created.compareTo(last) > 0) await prefs.setString(_lastKey, created);
}

/// Фоновая проверка на Android (приложение закрыто). Работает в отдельном процессе,
/// поэтому берёт адрес сервера и вход прямо из настроек телефона.
@pragma('vm:entry-point')
void pushBackground() {
  Workmanager().executeTask((task, _) async {
    try {
      WidgetsFlutterBinding.ensureInitialized();
      final prefs = await SharedPreferences.getInstance();
      // Адрес, зашитый при сборке, главнее сохранённого (как в serverURL() в core.dart).
      const builtIn = String.fromEnvironment('ZAKUP_SERVER');
      final server = (builtIn.isNotEmpty ? builtIn : prefs.getString('zk-server') ?? '').replaceFirst(RegExp(r'/+$'), '');
      final auth = prefs.getString('zk_app_auth') ?? '';
      if (server.isEmpty || auth.isEmpty) return true;
      final token = '${(jsonDecode(auth) as Map)['token'] ?? ''}';
      if (token.isEmpty) return true;
      final last = prefs.getString(_lastKey) ?? '';
      final filter = last.isEmpty ? 'read = false' : "read = false && created > '${last.replaceAll("'", '')}'";
      final uri = Uri.parse('$server/api/collections/notifications/records').replace(queryParameters: {'filter': filter, 'sort': 'created', 'perPage': '10', 'fields': 'id,text,created'});
      final r = await http.get(uri, headers: {'Authorization': token}).timeout(const Duration(seconds: 20));
      if (r.statusCode != 200) return true;
      final items = ((jsonDecode(r.body) as Map)['items'] as List? ?? []).cast<Map>();
      for (final n in items) {
        await pushNotification(prefs, Map<String, dynamic>.from(n));
      }
    } catch (_) {/* нет связи — попробуем в следующий раз */}
    return true;
  });
}
