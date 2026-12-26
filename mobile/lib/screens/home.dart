// Разделы по роли: меню снизу, как на сайте в телефоне.
import 'package:material_ui/material_ui.dart';

import '../i18n.dart';
import '../state.dart';
import '../ui.dart';
import 'auth.dart';
import 'common.dart';
import 'courier.dart';
import 'shop.dart';
import 'supplier.dart';

/// Открыть раздел по имени (например, после заказа — «Заказы»).
final ValueNotifier<String> tabN = ValueNotifier('');
/// Счётчик выбора раздела: экран раздела перечитывает данные, когда его открывают снова.
final Map<String, ValueNotifier<int>> tabTick = {};
ValueNotifier<int> tickOf(String k) => tabTick.putIfAbsent(k, () => ValueNotifier(0));

class _Tab {
  final String key, label;
  final IconData icon;
  final Widget Function() page;
  final int Function()? badge;
  // Кнопка в нижнем меню, которая не открывает раздел, а выполняет действие (сканер QR у доставщика)
  final void Function(BuildContext)? action;
  const _Tab(this.key, this.label, this.icon, this.page, [this.badge, this.action]);
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  // Разделы считаются заново при каждой отрисовке: сканер QR у доставщика есть, только пока включена «Доставка по QR»
  List<_Tab> get tabs => switch (app.role) {
    'supplier' => [
        _Tab('orders', 'Заказы', Icons.receipt_long_outlined, () => const SupplierOrders(), () => app.newOrders),
        _Tab('products', 'Товары', Icons.inventory_2_outlined, () => const SupplierProducts()),
        _Tab('couriers', 'Доставщики', Icons.local_shipping_outlined, () => const CouriersScreen()),
        _Tab('profile', 'Профиль', Icons.person_outline, () => const ProfileScreen()),
      ],
    'courier' => [
        _Tab('corders', 'Заказы', Icons.receipt_long_outlined, () => const CourierOrders(), () => app.work),
        if (app.flag('qr_delivery')) _Tab('scan', 'Сканер', Icons.qr_code_scanner, () => const SizedBox.shrink(), null, scanAny),
        _Tab('profile', 'Профиль', Icons.person_outline, () => const ProfileScreen()),
      ],
    _ => [
        _Tab('feed', 'Лента', Icons.dynamic_feed_outlined, () => const FeedScreen()),
        _Tab('catalog', 'Каталог', Icons.grid_view_outlined, () => const CatalogScreen()),
        _Tab('cart', 'Корзина', Icons.shopping_cart_outlined, () => const CartScreen(), () => app.cart.length),
        _Tab('sorders', 'Заказы', Icons.receipt_long_outlined, () => const ShopOrders()),
        _Tab('profile', 'Профиль', Icons.person_outline, () => const ProfileScreen()),
      ],
  };
  String cur = '';
  final Set<String> built = {};

  @override
  void initState() {
    super.initState();
    tabN.value = '';
    tabN.addListener(_onTab);
    WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) checkDocs(context); });
  }

  @override
  void dispose() {
    tabN.removeListener(_onTab);
    super.dispose();
  }

  void _onTab() {
    final i = tabs.indexWhere((t) => t.key == tabN.value);
    if (i > -1) pick(i);
  }

  void pick(int i) {
    final t = tabs[i];
    if (t.action != null) return t.action!(context);
    setState(() {
      cur = t.key;
      built.add(t.key);
    });
    tickOf(t.key).value++;
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: app,
        builder: (context, _) {
          final ts = tabs;
          if (cur.isEmpty || !ts.any((t) => t.key == cur && t.action == null)) cur = ts.first.key;
          built.add(cur);
          final idx = ts.indexWhere((t) => t.key == cur);
          return Scaffold(
            body: IndexedStack(index: idx, children: [for (final t in ts) built.contains(t.key) && t.action == null ? t.page() : const SizedBox.shrink()]),
            bottomNavigationBar: NavigationBar(
              selectedIndex: idx,
              onDestinationSelected: pick,
              // Кыргызские названия длиннее («Буйрутмалар»): на узком экране чуть мельче, чтобы слово не переносилось
              labelTextStyle: lang == 'ky' && MediaQuery.of(context).size.width / ts.length < 80
                  ? WidgetStateProperty.resolveWith((st) => NavigationBarTheme.of(context).labelTextStyle!.resolve(st)!.copyWith(fontSize: 10, letterSpacing: -.35))
                  : null,
              destinations: [
                for (final t in ts)
                  NavigationDestination(
                    icon: t.action != null
                        // Сканер — заметная круглая кнопка по центру
                        ? Container(padding: const EdgeInsets.all(10), decoration: BoxDecoration(color: zk(context).green, shape: BoxShape.circle), child: ZIcon(t.icon, color: Colors.white))
                        : Badge(isLabelVisible: (t.badge?.call() ?? 0) > 0, label: Text('${t.badge?.call() ?? 0}'), backgroundColor: t.key == 'cart' ? zk(context).green : zk(context).red, child: ZIcon(t.icon)),
                    label: tr(t.label),
                  ),
              ],
            ),
          );
        },
      );
}

/// Колокольчик уведомлений в шапке раздела
class BellButton extends StatelessWidget {
  const BellButton({super.key});
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: app,
        builder: (c, _) => TopBtn(
          Icons.notifications_none,
          tooltip: tr('Уведомления'),
          dot: app.unread > 0,
          onPressed: () => Navigator.push(c, MaterialPageRoute(builder: (_) => const NotificationsScreen())),
        ),
      );
}
