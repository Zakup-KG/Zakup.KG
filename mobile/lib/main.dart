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

  Future<void> boot() async {
    final r = pb.authStore.record;
    if (pb.authStore.isValid && r != null && r.collectionName == 'users') {
      try {
        await pb.collection('users').authRefresh();
        await app.afterLogin();
      } catch (e) {
        if (errStatus(e) == 0) {
          toast(tr('Нет связи с сервером'), bad: true);
        }
        pb.authStore.clear();
      }
    }
    if (mounted) setState(() => booting = false);
    if (!booting && serverURL().isEmpty && mounted) {
      WidgetsBinding.instance.addPostFrameCallback((_) => serverSheet(context, required: true));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (booting) return const Scaffold(body: Center(child: Logo(size: 96)));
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
