// Приложение Zakup.KG для магазина, поставщика и доставщика.
// Работает с тем же сервером PocketBase, что сайт и админка (папка server/ репозитория).
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'core.dart';
import 'i18n.dart';
import 'push.dart';
import 'screens/auth.dart';
import 'screens/home.dart';
import 'state.dart';
import 'ui.dart';

final ValueNotifier<String> themeN = ValueNotifier('auto');

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  prefs = await SharedPreferences.getInstance();
  langN.value = prefs.getString('zk-lang') == 'ky' ? 'ky' : 'ru';
  themeN.value = prefs.getString('zk-theme') ?? 'auto';
  initClient();
  unawaited(initPush()); // не задерживает запуск
  runApp(const ZakupApp());
}

class ZakupApp extends StatelessWidget {
  const ZakupApp({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: langN,
        builder: (_, _, _) => ValueListenableBuilder(
          valueListenable: themeN,
          builder: (_, t, _) => MaterialApp(
            title: 'Zakup.KG',
            debugShowCheckedModeBanner: false,
            navigatorKey: navKey,
            scaffoldMessengerKey: messengerKey,
            theme: zkTheme(Brightness.light),
            darkTheme: zkTheme(Brightness.dark),
            themeMode: t == 'light' ? ThemeMode.light : t == 'dark' ? ThemeMode.dark : ThemeMode.system,
            home: const Root(),
          ),
        ),
      );
}

/// Что показать: вход, завершение регистрации или разделы по роли.
class Root extends StatefulWidget {
  const Root({super.key});
  @override
  State<Root> createState() => _RootState();
}

class _RootState extends State<Root> {
  bool booting = true;
  StreamSubscription<String>? _toasts;

  @override
  void initState() {
    super.initState();
    _toasts = app.toasts.stream.listen((t) => toast(t));
    onUnauthorized = () {
      if (app.me == null) return;
      app.logout();
      navKey.currentState?.popUntil((r) => r.isFirst);
      toast(tr('Сеанс закончился, войдите снова'), bad: true);
    };
    boot();
  }

  @override
  void dispose() {
    _toasts?.cancel();
    super.dispose();
  }

  // Нет связи при запуске: показываем «Нет связи» с повтором, а вход не стираем (раньше приложение выходило из аккаунта).
  bool offline = false;

  Future<void> boot() async {
    final started = DateTime.now();
    if (offline) setState(() => offline = false);
    // Вход и данные компании сохранены с прошлого раза: открываем сразу, проверяем в фоне.
    if (app.restoreSession()) {
      await Future<void>.delayed(const Duration(milliseconds: 600)); // заставка не мелькает
      if (mounted) setState(() => booting = false);
      _refreshSession();
      return;
    }
    final r = pb.authStore.record;
    if (pb.authStore.isValid && r != null && r.collectionName == 'users') {
      for (var attempt = 0;; attempt++) {
        try {
          await pb.collection('users').authRefresh();
          await app.afterLogin();
          break;
        } catch (e) {
          if (errStatus(e) == 0) {
            if (attempt < 2) {
              await Future<void>.delayed(Duration(milliseconds: 800 * (attempt + 1)));
              continue;
            }
            if (mounted) setState(() => offline = true);
            return;
          }
          pb.authStore.clear();
          break;
        }
      }
    }
    // Заставку показываем хотя бы 0,6 с, чтобы анимация не мелькала
    final left = const Duration(milliseconds: 600) - DateTime.now().difference(started);
    if (left > Duration.zero) await Future<void>.delayed(left);
    if (mounted) setState(() => booting = false);
    if (!booting && serverURL().isEmpty && mounted) {
      WidgetsBinding.instance.addPostFrameCallback((_) => serverSheet(context, required: true));
    }
  }

  // Фоновая проверка входа после быстрого запуска. Нет связи — пробуем снова (5, 10, 20 с, затем раз в минуту),
  // приложение тем временем работает с сохранённым входом. Вход больше не действует — экран входа.
  Future<void> _refreshSession([int attempt = 0]) async {
    try {
      await pb.collection('users').authRefresh();
      await app.afterLogin();
    } catch (e) {
      if (app.me == null) return;
      if (errStatus(e) == 0) {
        final wait = Duration(seconds: attempt < 3 ? 5 << attempt : 60);
        Future<void>.delayed(wait, () { if (mounted && app.me != null) _refreshSession(attempt + 1); });
        return;
      }
      // 401 уже обработан (onUnauthorized); остальные ответы (аккаунт заблокирован) — тоже на вход
      if (app.me != null) onUnauthorized?.call();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (booting) return SplashScreen(offline: offline, onRetry: boot);
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        if (app.me == null) return const LoginScreen();
        if (app.needsCompany) return const RegisterScreen(complete: true);
        if (app.role == null || app.co == null && app.role != 'courier') return const LoginScreen();
        return HomeShell(key: ValueKey('${app.uid}-${app.role}'));
      },
    );
  }
}

/// Заставка при запуске: логотип плавно появляется и «дышит», под ним название. Если нет связи — сообщение и повтор.
class SplashScreen extends StatefulWidget {
  final bool offline;
  final VoidCallback onRetry;
  const SplashScreen({super.key, required this.offline, required this.onRetry});
  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> with TickerProviderStateMixin {
  late final AnimationController intro = AnimationController(vsync: this, duration: const Duration(milliseconds: 700))..forward();
  late final AnimationController pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400))..repeat(reverse: true);

  @override
  void dispose() {
    intro.dispose();
    pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final fade = CurvedAnimation(parent: intro, curve: Curves.easeOut);
    return Scaffold(
      backgroundColor: const Color(0xFF0E1411),
      body: Center(
        child: FadeTransition(
          opacity: fade,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            ScaleTransition(
              scale: Tween(begin: .96, end: 1.04).animate(CurvedAnimation(parent: pulse, curve: Curves.easeInOut)),
              child: ScaleTransition(scale: Tween(begin: .7, end: 1.0).animate(CurvedAnimation(parent: intro, curve: Curves.easeOutBack)), child: const Logo(size: 104)),
            ),
            const SizedBox(height: 22),
            const Text('Zakup.KG', style: TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: .3)),
            const SizedBox(height: 6),
            Text(tr('B2B Экосистема Поставок'), style: const TextStyle(color: Color(0xFF9DB0A4), fontSize: 15)),
            const SizedBox(height: 34),
            if (!widget.offline)
              const SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 2.6, color: Color(0xFF2FA65C)))
            else ...[
              Text(tr('Нет связи с сервером'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 16)),
              const SizedBox(height: 6),
              Text(tr('Проверьте интернет и попробуйте ещё раз'), style: const TextStyle(color: Color(0xFF9DB0A4))),
              const SizedBox(height: 16),
              FilledButton(onPressed: widget.onRetry, child: Text(tr('Повторить'))),
            ],
          ]),
        ),
      ),
    );
  }
}
