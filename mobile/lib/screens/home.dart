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
  const _Tab(this.key, this.label, this.icon, this.page, [this.badge]);
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  late final List<_Tab> tabs = switch (app.role) {
    'supplier' => [
        _Tab('orders', 'Заказы', Icons.receipt_long_outlined, () => const SupplierOrders(), () => app.newOrders),
        _Tab('products', 'Товары', Icons.inventory_2_outlined, () => const SupplierProducts()),
        _Tab('couriers', 'Доставщики', Icons.local_shipping_outlined, () => const CouriersScreen()),
        _Tab('profile', 'Профиль', Icons.person_outline, () => const ProfileScreen()),
      ],
    'courier' => [
        _Tab('corders', 'Заказы', Icons.receipt_long_outlined, () => const CourierOrders(), () => app.work),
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
  int idx = 0;
  final Set<int> built = {0};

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
    setState(() {
      idx = i;
      built.add(i);
    });
    tickOf(tabs[i].key).value++;
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: app,
        builder: (context, _) => Scaffold(
          body: IndexedStack(index: idx, children: [for (var i = 0; i < tabs.length; i++) built.contains(i) ? tabs[i].page() : const SizedBox.shrink()]),
          bottomNavigationBar: NavigationBar(
            selectedIndex: idx,
            onDestinationSelected: pick,
            destinations: [
              for (final t in tabs)
                NavigationDestination(
                  icon: Badge(isLabelVisible: (t.badge?.call() ?? 0) > 0, label: Text('${t.badge?.call() ?? 0}'), backgroundColor: t.key == 'cart' ? zk(context).green : null, child: Icon(t.icon)),
                  label: tr(t.label),
                ),
            ],
          ),
        ),
      );
}

/// Колокольчик уведомлений в шапке раздела
class BellButton extends StatelessWidget {
  const BellButton({super.key});
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: app,
        builder: (c, _) => IconButton(
          tooltip: tr('Уведомления'),
          onPressed: () => Navigator.push(c, MaterialPageRoute(builder: (_) => const NotificationsScreen())),
          icon: Badge(isLabelVisible: app.unread > 0, smallSize: 9, child: const Icon(Icons.notifications_none)),
        ),
      );
}
