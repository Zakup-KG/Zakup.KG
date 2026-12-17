// Уведомления на телефоне (в шторке) и в браузере.
//
// Без Firebase: приложение само проверяет сервер Zakup.KG и показывает новые уведомления системным push.
// - Приложение открыто или свёрнуто: уведомление приходит сразу (живое соединение с сервером).
// - Приложение закрыто (Android): телефон сам проверяет сервер примерно раз в 15 минут.
// Показываем только то, что лежит в колокольчике: новые заказы, принятие, отказ, доставка, оплата, рассылки,
// а также ответы поддержки.
import 'dart:convert';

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
);
const _details = NotificationDetails(android: _channel, iOS: DarwinNotificationDetails(), web: WebNotificationDetails());
const _bgTask = 'zakup-check-notifications';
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
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        iOS: DarwinInitializationSettings(requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false),
        web: WebInitializationSettings(),
      ),
    );
    _ready = true;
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

/// Выход из аккаунта: фоновая проверка больше не нужна.
Future<void> disablePush() async {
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
  if (front) return false;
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
