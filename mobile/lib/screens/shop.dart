// Магазин: лента, каталог, карточка товара, корзина, заказы.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../core.dart';
import '../i18n.dart';
import '../img_cache.dart';
import '../state.dart';
import '../ui.dart';
import 'common.dart' show pendingBanner;
import 'docs.dart';
import 'home.dart';

const NEW_DAYS = 14; // «Новинка» — товар добавлен за последние 14 дней
bool isNew(J p) => DateTime.now().difference(toDate(p['created']) ?? DateTime(2000)).inDays < NEW_DAYS;
String supName(J p) => '${ex(p, 'supplier')['name'] ?? ''}';
const VISIBLE = 'in_stock = true && hidden = false && archived = false';
const ORDER_MAX = 499; // товаров в одном заказе: пакет на сервере — до 500 запросов

/// Товары по номерам записей. Частями: длина условия в запросе ограничена, и большая корзина целиком не помещалась.
Future<List<J>> productsByIds(List<String> ids) async {
  final parts = [for (var i = 0; i < ids.length; i += 50) ids.sublist(i, i + 50 > ids.length ? ids.length : i + 50)];
  final r = await Future.wait(parts.map((x) => pb.collection('products').getFullList(filter: x.map((id) => pf('id = {:id}', {'id': id})).join(' || '), expand: 'supplier')));
  return [for (final list in r) for (final p in list) p.toJson()];
}

void remember(Iterable<J> list) { for (final p in list) { app.prod['${p['id']}'] = p; } }

// ---------- Карточка товара в списке ----------
class ShopCard extends StatelessWidget {
  final J p;
  final bool grid;
  const ShopCard(this.p, {super.key, this.grid = true});

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final inCart = app.inCart('${p['id']}');
    final price = Text.rich(TextSpan(children: [
      TextSpan(text: '${fmt(numOf(p['price']))} с', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
      TextSpan(text: ' / ${tr(perWord(p))}', style: TextStyle(color: z.muted, fontSize: 11)),
    ]));
    final Widget add = p['in_stock'] != true
        ? const Pill('Нет в наличии', 'out')
        : inCart != null
            ? Container(
                decoration: BoxDecoration(color: z.greenBg, borderRadius: BorderRadius.circular(99)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  _mini(Icons.remove, () { inCart.q--; if (inCart.q < 1) app.cart.remove(inCart); app.saveCart(); }, z),
                  Text('${inCart.q}', style: TextStyle(fontWeight: FontWeight.w900, color: z.green)),
                  _mini(Icons.add, () { inCart.q++; app.saveCart(); }, z),
                ]),
              )
            : AddBtn(onTap: () => app.addToCart('${p['id']}', 1, false));
    final flag = isNew(p) ? const Padding(padding: EdgeInsets.only(bottom: 4), child: Pill('Новинка', 'new')) : const SizedBox.shrink();
    final img = ProdImg(prodPhoto(p), big: prodPhoto(p, '600x0'), name: nameVol(p), size: grid ? 120 : 72);
    final open = () => Navigator.push(context, MaterialPageRoute(builder: (_) => ItemScreen('${p['id']}')));
    if (grid) {
      return ZCard(
        padding: const EdgeInsets.all(10),
        onTap: open,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Center(child: img),
          const Gap(8),
          flag,
          Text('${p['name']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          if (volText(p).isNotEmpty) Muted(volText(p), size: 12),
          Muted(supName(p), size: 11),
          const Spacer(),
          price,
          const Gap(4),
          Align(alignment: Alignment.centerRight, child: add),
        ]),
      );
    }
    return ZCard(
      padding: const EdgeInsets.all(12),
      onTap: open,
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        img,
        const Gap(12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          flag,
          Text(nameVol(p), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
          Muted(supName(p), size: 12),
          const Gap(6),
          Row(children: [Expanded(child: price), add]),
        ])),
      ]),
    );
  }

  Widget _mini(IconData i, VoidCallback f, Zk z) => InkWell(onTap: f, customBorder: const CircleBorder(), child: Padding(padding: const EdgeInsets.all(8), child: ZIcon(i, size: 18, color: z.green)));
}

Widget productGrid(BuildContext context, List<J> list, bool grid) {
  if (!grid) return Column(children: spaced([for (final p in list) ShopCard(p, grid: false)], 10));
  final w = MediaQuery.of(context).size.width;
  final cols = w > 900 ? 4 : w > 600 ? 3 : 2;
  // Высота ряда — по самой высокой карточке: с постоянной высотой кнопка «+» обрезалась на узком экране и с крупным шрифтом
  return EqualRows(columns: cols, children: [for (final p in list) ShopCard(p)]);
}

/// Вид списка: блоками (grid) или списком. По умолчанию как в макете MVP.
bool gridView(String key, [String def = 'grid']) => (prefs.getString('zk-v-$key') ?? def) == 'grid';

Widget viewBtn(String key, VoidCallback changed, {String def = 'grid'}) {
  final grid = gridView(key, def);
  return TopBtn(
    grid ? Icons.view_list_outlined : Icons.grid_view_outlined,
    tooltip: tr(grid ? 'Показать списком' : 'Показать блоками'),
    onPressed: () { prefs.setString('zk-v-$key', grid ? 'list' : 'grid'); changed(); },
  );
}

/// Зелёная кнопка «+» в карточке товара (как .add в макете)
class AddBtn extends StatelessWidget {
  final VoidCallback onTap;
  const AddBtn({super.key, required this.onTap});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Tooltip(
      message: tr('В корзину'),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(12),
          child: Ink(
            width: 38,
            height: 38,
            decoration: BoxDecoration(gradient: z.grad, borderRadius: BorderRadius.circular(12), boxShadow: z.shGreen),
            child: const Center(child: ZIcon(Icons.add, size: 22, color: Colors.white)),
          ),
        ),
      ),
    );
  }
}

// ---------- Лента и каталог ----------
class FeedScreen extends StatelessWidget {
  const FeedScreen({super.key});
  @override
  Widget build(BuildContext context) => const _Browse(feed: true);
}

class CatalogScreen extends StatelessWidget {
  const CatalogScreen({super.key});
  @override
  Widget build(BuildContext context) => const _Browse(feed: false);
}

class _Browse extends StatefulWidget {
  final bool feed;
  const _Browse({required this.feed});
  @override
  State<_Browse> createState() => _BrowseState();
}

class _BrowseState extends State<_Browse> {
  final search = TextEditingController();
  String filter = 'all', cat = '';
  int page = 1;
  Map<String, int> catCounts = {};
  Timer? _t;
  int _k = 0;

  String get key => widget.feed ? 'feed' : 'catalog';

  Future<({List<J> items, int total})> load() async {
    final q = search.text.trim(), f = [VISIBLE];
    if (widget.feed) {
      if (q.isNotEmpty) {
        f.add(searchFilter(q));
      } else if (filter == 'new') {
        f.add(pf('created >= {:d}', {'d': DateTime.now().subtract(const Duration(days: NEW_DAYS)).toUtc()}));
      }
    } else {
      if (cat.isNotEmpty) f.add(pf('category = {:c}', {'c': cat}));
      if (q.isNotEmpty) f.add(searchFilter(q));
      if (catCounts.isEmpty && app.working) {
        // Числа у категорий — одним запросом и не задерживая сам каталог
        pb.send<Map<String, dynamic>>('/api/zakup/catalog-counts').then((r) {
          if (!mounted) return;
          final m = r['counts'] as Map;
          setState(() => catCounts = {'': (r['total'] as num).toInt(), for (final c in app.cats) '${c['id']}': (m['${c['id']}'] as num? ?? 0).toInt()});
        }, onError: (_) {});
      }
    }
    final r = await pb.collection('products').getList(page: 1, perPage: page * 40, filter: f.join(' && '), sort: widget.feed ? '-created' : 'name,price', expand: 'supplier');
    final list = r.items.map((x) => x.toJson()).toList();
    remember(list);
    return (items: list, total: r.totalItems);
  }

  void again() => setState(() { _k++; });

  // Сканер штрихкода: найденный код подставляется в поиск
  Future<void> scan() async {
    final code = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen.barcode()));
    if (code == null || !mounted) return;
    search.text = code.trim();
    page = 1;
    again();
  }

  @override
  Widget build(BuildContext context) {
    final co = app.co ?? {};
    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 70,
        title: widget.feed
            ? Row(children: [MiniAvatar('${co['name']}', url: fileURL(co, '${co['logo'] ?? ''}', thumb: '100x100')), const Gap(12), Expanded(child: Text('${co['name'] ?? ''}', overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)))])
            : Text(tr('Каталог')),
        actions: [const BellButton(), viewBtn(key, again)],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(62),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
            child: Row(children: [
              Expanded(
                child: TextField(
                  controller: search,
                  onChanged: (_) => _t = debounce(_t, () { page = 1; again(); }),
                  decoration: searchDeco(context, tr(widget.feed ? 'Название или штрихкод' : 'Поиск в каталоге')),
                ),
              ),
              if (widget.feed) ...[
                const Gap(10),
                SizedBox(
                  width: 46,
                  height: 46,
                  child: IconButton(
                    tooltip: tr('Сканер штрихкодов'),
                    style: IconButton.styleFrom(backgroundColor: zk(context).card, foregroundColor: zk(context).text, side: BorderSide(color: zk(context).line), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                    icon: const ZIcon(Icons.document_scanner_outlined),
                    onPressed: scan,
                  ),
                ),
              ],
            ]),
          ),
        ),
      ),
      body: Column(children: [
        const Gap(12),
        ListenableBuilder(listenable: app, builder: (context, _) => pendingBanner(context, 'shop', app.co, top: 0)),
        if (widget.feed)
          Chips<String>(options: const [('all', 'Все'), ('new', 'Новинки')], value: filter, onPick: (v) { filter = v; search.clear(); page = 1; again(); })
        else
          Chips<String>(options: [('', 'Все'), ...app.cats.map((c) => ('${c['id']}', '${c['name']}'))], value: cat, counts: catCounts.isEmpty ? null : [catCounts[''] ?? 0, ...app.cats.map((c) => catCounts['${c['id']}'] ?? 0)], onPick: (v) { cat = v; page = 1; again(); }),
        const Gap(8),
        Expanded(
          child: ListenableBuilder(
            listenable: app,
            builder: (context, _) => Loader<({List<J> items, int total})>(
              cache: 'browse-${widget.feed}',
              keyValue: _k,
              load: load,
              listen: [tickOf(key), app.companyTick],
              build: (context, d, reload) {
                final q = search.text.trim();
                final title = widget.feed ? (q.isNotEmpty ? '${tr('Найдено')}: ${d.total}' : tr(filter == 'new' ? 'Новинки' : 'Свежие товары')) : null;
                return pullList(onRefresh: () async { catCounts = {}; await reload(); }, children: [
                  if (title != null) Padding(padding: const EdgeInsets.fromLTRB(2, 0, 2, 10), child: Text(title, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: zk(context).muted))),
                  if (d.items.isEmpty) app.working ? EmptyBox(Icons.search, tr('Ничего не найдено')) : EmptyBox(Icons.lock_outline, tr('Каталог откроется, когда Zakup.KG проверит вашу компанию')) else productGrid(context, d.items, (prefs.getString('zk-v-$key') ?? 'grid') == 'grid'),
                  if (d.total > d.items.length) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: () { page++; again(); }, child: Text('${tr('Показать ещё')} (${d.items.length} ${tr('из')} ${d.total})'))),
                ]);
              },
            ),
          ),
        ),
      ]),
    );
  }
}

// ---------- Подробнее о товаре ----------
class ItemScreen extends StatefulWidget {
  final String id;
  final CartItem? cartItem; // открыт из корзины: кнопка «Обновить в корзине»
  const ItemScreen(this.id, {super.key, this.cartItem});
  @override
  State<ItemScreen> createState() => _ItemScreenState();
}

class _ItemScreenState extends State<ItemScreen> {
  late int q = widget.cartItem?.q ?? 1;
  late bool urgent = widget.cartItem?.urgent ?? false;
  final qc = TextEditingController();

  @override
  Widget build(BuildContext context) {
    final p = app.prod[widget.id] ?? {};
    final z = zk(context), t = typeOf(p);
    if (!app.flag('urgent_orders')) urgent = false;
    // Текст поля меняем только когда число изменилось кнопками: иначе курсор прыгает в конец при каждом вводе
    if (int.tryParse(qc.text) != q) qc.text = '$q';
    final photos = strList(p['photos']);
    final catName = '${app.cats.firstWhere((c) => c['id'] == p['category'], orElse: () => {})['name'] ?? ''}';
    return Scaffold(
      appBar: AppBar(title: Text(tr('Карточка товара'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (photos.isNotEmpty)
          SizedBox(
            height: 260,
            child: PageView(children: [
              for (final ph in photos)
                GestureDetector(
                  onTap: () => zoom(context, fileURL(p, ph, thumb: '600x0'), nameVol(p)),
                  child: Container(decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)), clipBehavior: Clip.antiAlias, child: Image(image: cachedImage(fileURL(p, ph, thumb: '600x0')), fit: BoxFit.contain)),
                ),
            ]),
          ),
        if (photos.length > 1) Center(child: Padding(padding: const EdgeInsets.only(top: 6), child: Muted('${photos.length} ${tr('фото')}, ${tr('листайте')}', size: 12))),
        const Gap(14),
        Text(nameVol(p), style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w900)),
        Muted(supName(p), size: 14),
        const Gap(8),
        Text.rich(TextSpan(children: [
          TextSpan(text: '${fmt(numOf(p['price']))} с ', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900)),
          TextSpan(text: tr(t.per), style: TextStyle(color: z.muted)),
        ])),
        if (p['in_stock'] != true) const Padding(padding: EdgeInsets.only(top: 6), child: Align(alignment: Alignment.centerLeft, child: Pill('Нет в наличии', 'out'))),
        const Gap(12),
        ZCard(padding: EdgeInsets.zero, child: ExpansionTile(shape: const Border(), title: Text(tr('Описание'), style: const TextStyle(fontWeight: FontWeight.w800)), childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14), children: [Align(alignment: Alignment.centerLeft, child: Text('${p['description'] ?? ''}'.isEmpty ? tr('Поставщик пока не добавил описание.') : '${p['description']}'))])),
        const Gap(12),
        ZCard(child: Column(children: [
          KV(tr('Штрихкод'), '${p['barcode'] ?? ''}'.isEmpty ? '—' : '${p['barcode']}'),
          KV(tr('Категория'), catName.isEmpty ? '—' : tr(catName)),
          KV(tr('Тип фасовки'), tr(t.name)),
          KV(tr('Кол-во в упак.'), t.packL != null ? '${p['pack_qty'] ?? '—'} ${tr('шт')}' : '—'),
          KV(tr('Обмен и возврат'), tr(p['returnable'] == true ? 'Возможен' : 'Нет')),
        ])),
        const Gap(12),
        ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Bold(tr('Количество')), Muted('${tr('в')} ${tr(t.inU)}', size: 12)])),
            IconButton.outlined(onPressed: q > 1 ? () => setState(() => q--) : null, icon: const ZIcon(Icons.remove)),
            SizedBox(width: 64, child: TextField(controller: qc, textAlign: TextAlign.center, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly], onSubmitted: (v) => setState(() => q = (int.tryParse(v) ?? 1).clamp(1, 99999)), onChanged: (v) => q = (int.tryParse(v) ?? 1).clamp(1, 99999), decoration: const InputDecoration(isDense: true))),
            IconButton.outlined(onPressed: () => setState(() => q++), icon: const ZIcon(Icons.add)),
          ]),
          if (app.flag('urgent_orders')) ...[
            const Gap(8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: urgent,
              onChanged: (v) => setState(() => urgent = v),
              secondary: ZIcon(Icons.local_fire_department, color: z.warn),
              title: Text(tr('Срочно'), style: const TextStyle(fontWeight: FontWeight.w800)),
              subtitle: Text(tr('Срочно, привезти сегодня')),
            ),
          ],
          const Divider(height: 18),
          Row(children: [Expanded(child: Bold(tr('Итого'))), Bold('${fmt(numOf(p['price']) * q)} с', size: 20)]),
        ])),
      ]),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton(
            onPressed: p['in_stock'] != true ? null : () {
              if (widget.cartItem != null) {
                widget.cartItem!..q = q..urgent = urgent;
                app.saveCart();
              } else {
                app.addToCart(widget.id, q, urgent);
              }
              Navigator.pop(context);
            },
            child: Text(tr(widget.cartItem != null ? 'Обновить в корзине' : 'В корзину')),
          ),
        ),
      ),
    );
  }
}

// ---------- Корзина ----------
class CartScreen extends StatefulWidget {
  const CartScreen({super.key});
  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  bool sending = false;

  // Обновить цены и наличие: товар мог закончиться или подорожать
  Future<bool> load() async {
    if (!sending && app.sendingOrders.isNotEmpty && (await app.settleSent()).isNotEmpty) toast(tr('Заказ уже отправлен, он в разделе «Заказы»'));
    final need = app.cart.map((c) => c.pid).toList();
    if (need.isEmpty) return true;
    final fresh = await productsByIds(need);
    for (final id in need) {
      if (!fresh.any((p) => p['id'] == id)) app.prod[id] = {...(app.prod[id] ?? {'id': id, 'name': 'Товар', 'pack_type': 'piece', 'price': 0}), 'in_stock': false, 'gone': true};
    }
    remember(fresh);
    return true;
  }

  bool ok(CartItem c) { final p = app.prod[c.pid]; return p != null && p['in_stock'] == true && p['gone'] != true; }
  // Условия отсрочки в корзине: срок у каждого поставщика свой.
  String deferCartText() {
    final sups = <String, (String, int)>{};
    for (final c in app.cart.where(ok)) {
      final p = app.prod[c.pid]!, co = ex(p, 'supplier');
      sups['${p['supplier']}'] = ('${co['name'] ?? 'Поставщик'}', supDeferDays(co));
    }
    final days = sups.values.map((x) => x.$2).toSet();
    if (days.length <= 1) return deferTerms(days.isEmpty ? DEFER_DAYS : days.first);
    return 'Отсрочка с доставки: ${sups.values.map((x) => '${x.$1} — ${x.$2} дн.').join('; ')}. Долг можно погасить досрочно.';
  }

  Future<void> send() async {
    if (!app.flag('accept_orders')) return toast(tr('Приём заказов временно остановлен'));
    setState(() => sending = true);
    final made = await app.settleSent(), failed = <String>[];
    final groups = <String, List<CartItem>>{};
    for (final c in app.cart.where(ok)) {
      groups.putIfAbsent('${app.prod[c.pid]!['supplier']}', () => []).add(c);
    }
    for (final e in groups.entries) {
      final rows = e.value, urgent = app.flag('urgent_orders') && rows.any((c) => c.urgent);
      final before = app.sendingOrders[e.key], id = before is Map ? '${before['id']}' : newId();
      final sup = supName(app.prod[rows.first.pid]!), name = sup.isEmpty ? tr('поставщик') : sup;
      if (rows.length > ORDER_MAX) {
        failed.add('$name: ${tr('в одном заказе не больше 499 товаров, отправьте его частями')}');
        continue;
      }
      await app.setSending(e.key, {'id': id, 'q': {for (final c in rows) c.pid: c.q}});
      try {
        final b = pb.createBatch();
        b.collection('orders').create(body: {'id': id, 'shop': app.co!['id'], 'supplier': e.key, 'urgent': urgent, 'payment': app.payMode, 'wanted_date': urgent ? dateValue(todayISO()) : ''});
        for (final c in rows) {
          b.collection('order_items').create(body: {'order': id, 'product': c.pid, 'qty': c.q});
        }
        await b.send();
        made.add(id);
        app.cart.removeWhere(rows.contains);
        await app.setSending(e.key, null);
      } catch (ex) {
        final st = errStatus(ex);
        if (st == 401) return;
        // Ответа нет — даём связи секунду и спрашиваем, дошёл ли заказ
        if (st < 400) await Future<void>.delayed(const Duration(seconds: 1));
        final there = await app.arrived(e.key);
        if (there == true) {
          made.add(id);
          continue;
        }
        // Сервер отказал (цена, наличие): заказа нет, в следующий раз — новый номер
        if (there == false && st >= 400 && st < 500) await app.setSending(e.key, null);
        failed.add('$name: ${errText(ex)}');
      }
    }
    app.saveCart();
    if (failed.isNotEmpty) toast('${tr('Не отправлено')}: ${failed.join('; ')}', bad: true);
    if (made.isNotEmpty) {
      var nums = <String>[];
      try {
        nums = (await pb.collection('orders').getFullList(filter: made.map((id) => pf('id = {:id}', {'id': id})).join(' || '), fields: 'number')).map((o) => orderNo(o.data['number'])).toList();
      } catch (_) {}
      if (failed.isEmpty) toast(made.length == 1 ? '${tr('Заказ №')} ${nums.isEmpty ? '' : nums.first} ${tr('отправлен')}' : '${tr('Отправлено заказов:')} ${made.length} ${tr('(по поставщикам)')}');
      ShopOrders.filter = 'sent';
      tabN.value = '';
      tabN.value = 'sorders';
    }
    if (mounted) setState(() => sending = false);
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Корзина')), actions: [
        if (app.cart.isNotEmpty) TextButton(onPressed: () => confirmSheet(context, tr('Очистить корзину?'), '', tr('Очистить'), () async { app.cart.clear(); app.saveCart(); return true; }, danger: true), child: Text(tr('Очистить'))),
      ]),
      body: ListenableBuilder(
        listenable: app,
        builder: (context, _) => Loader<bool>(
          load: load,
          listen: [tickOf('cart')],
          build: (context, _, reload) {
            if (app.cart.isEmpty) {
              return Center(child: SingleChildScrollView(child: EmptyBox(Icons.shopping_cart_outlined, tr('Корзина пуста'), action: FilledButton(onPressed: () { tabN.value = ''; tabN.value = 'catalog'; }, child: Text(tr('Перейти в каталог'))))));
            }
            final warn = !app.flag('accept_orders') ? 'Zakup.KG временно остановил приём заказов. Корзина сохранится.' : !app.working ? 'Заказы можно отправлять после проверки компании. Корзина сохранится.' : '';
            return pullList(onRefresh: reload, children: [
              if (warn.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 10), child: InfoLine(Icons.help_outline, tr(warn), kind: 'amber')),
              ZCard(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6), child: Column(children: [
                for (var i = 0; i < app.cart.length; i++) ...[
                  if (i > 0) const Divider(height: 1),
                  _row(context, app.cart[i], z),
                ],
              ])),
              const Gap(12),
              ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Bold(tr('Оплата')),
                const Gap(8),
                SegmentedButton<String>(showSelectedIcon: false, segments: [ButtonSegment(value: 'now', label: Text(tr('Сразу'))), ButtonSegment(value: 'defer', label: Text(tr('В отсрочку')))], selected: {app.payMode}, onSelectionChanged: (s) => app.payMode = s.first),
                const Gap(6),
                Muted(tr(app.payMode == 'now' ? 'Оплата при получении заказа' : deferCartText()), size: 12),
              ])),
            ]);
          },
        ),
      ),
      bottomNavigationBar: ListenableBuilder(
        listenable: app,
        builder: (context, _) {
          if (app.cart.isEmpty) return const SizedBox.shrink();
          final live = app.cart.where(ok).toList();
          final total = live.fold<num>(0, (a, c) => a + numOf(app.prod[c.pid]!['price']) * c.q);
          final nSup = live.map((c) => app.prod[c.pid]!['supplier']).toSet().length;
          return SafeArea(
            child: Container(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
              decoration: BoxDecoration(color: z.card, border: Border(top: BorderSide(color: z.line))),
              child: Row(children: [
                Expanded(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [Muted(tr('Итого'), size: 12), Bold('${fmt(total)} с', size: 20)])),
                FilledButton(
                  onPressed: sending || !app.flag('accept_orders') || !app.working || live.isEmpty ? null : send,
                  child: Text(nSup > 1 ? '${tr('Оформить')} $nSup ${tr(plural(nSup, 'заказ', 'заказа', 'заказов'))}' : tr('Оформить заказ')),
                ),
              ]),
            ),
          );
        },
      ),
    );
  }

  Widget _row(BuildContext context, CartItem c, Zk z) {
    final p = app.prod[c.pid] ?? {'name': 'Товар', 'price': 0, 'pack_type': 'piece'};
    final off = !ok(c);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Column(children: [
        InkWell(
          onTap: off ? null : () => Navigator.push(context, MaterialPageRoute(builder: (_) => ItemScreen(c.pid, cartItem: c))),
          child: Row(children: [
            Opacity(opacity: off ? .5 : 1, child: ProdImg(prodPhoto(p), big: prodPhoto(p, '600x0'), name: nameVol(p), size: 54)),
            const Gap(10),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(nameVol(p), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
              Muted(supName(p), size: 12),
              off
                  ? Text(tr('Нет в наличии, не попадёт в заказ'), style: TextStyle(color: z.red, fontWeight: FontWeight.w700, fontSize: 13))
                  : Text('${fmt(numOf(p['price']))} с × ${c.q} ${tr(typeOf(p).unit)} = ${fmt(numOf(p['price']) * c.q)} с', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
            ])),
          ]),
        ),
        const Gap(6),
        Row(children: [
          if (app.flag('urgent_orders') && !off)
            FilterChip(
              selected: c.urgent,
              onSelected: (v) { c.urgent = v; app.saveCart(); },
              avatar: ZIcon(Icons.local_fire_department, size: 16, color: c.urgent ? z.onWarn : z.warn),
              label: Text(tr('СРОЧНО'), style: TextStyle(color: c.urgent ? z.onWarn : z.text, fontWeight: FontWeight.w700)),
              selectedColor: z.warn,
            ),
          const Spacer(),
          if (!off) ...[
            IconButton(onPressed: c.q > 1 ? () { c.q--; app.saveCart(); } : null, icon: const ZIcon(Icons.remove_circle_outline)),
            Bold('${c.q}'),
            IconButton(onPressed: () { c.q++; app.saveCart(); }, icon: const ZIcon(Icons.add_circle_outline)),
          ],
          IconButton(tooltip: tr('Удалить'), onPressed: () { app.cart.remove(c); app.saveCart(); }, icon: ZIcon(Icons.delete_outline, color: z.red)),
        ]),
      ]),
    );
  }
}

// ---------- Заказы магазина ----------
const SO_F = [('sent', 'Запросы', "status = 'new'"), ('acc', 'Принят / Отказ', "(status = 'in_work' || status = 'rejected')"), ('done', 'Доставлено', "status = 'delivered'")];

/// Путь заказа от отправки до доставки (или отказа)
class Lineup extends StatelessWidget {
  final J o;
  const Lineup(this.o, {super.key});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final rej = o['status'] == 'rejected';
    final steps = rej
        ? [('Отправлен', tr(ago(o['created'])), true, false), rejectText(o).shop ? ('Отменён', tr('вами'), true, true) : ('Отказ', rejectText(o).text, true, true)]
        : [
            ('Отправлен', tr(ago(o['created'])), true, false),
            ('Принят', o['status'] != 'new' ? tr('поставка ${dm(o['delivery_date'])}') : tr('ждём'), o['status'] != 'new', false),
            ('Доставлен', o['status'] == 'delivered' ? '${dm(o['delivered_at'])} ${hm(o['delivered_at'])}' : '', o['status'] == 'delivered', false),
          ];
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final s in steps)
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            CircleAvatar(radius: 10, backgroundColor: s.$4 ? z.red : s.$3 ? z.green : z.line, child: s.$3 ? ZIcon(s.$4 ? Icons.close : Icons.check, size: 13, color: Colors.white) : null),
            Expanded(child: Container(height: 2, color: s == steps.last ? Colors.transparent : (s.$3 ? z.green : z.line))),
          ]),
          const Gap(4),
          Text(tr(s.$1), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12, color: s.$4 ? z.red : null)),
          Text(s.$2, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: z.muted, fontSize: 11)),
        ])),
    ]);
  }
}

Widget soHead(BuildContext context, J o) {
  final s = supOf(o), z = zk(context);
  return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Bold('${s['name'] ?? ''}', size: 17),
        Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          Muted('${tr('Заказ №')} ${orderNo(o['number'])}', size: 12),
          Bold('${fmt(numOf(o['total']))} с', size: 14),
          if (o['urgent'] == true && o['status'] == 'new') Text(tr('СРОЧНО'), style: TextStyle(color: z.warn, fontWeight: FontWeight.w900, fontSize: 12)),
        ]),
      ])),
      CallButtons(s['phone']),
    ]),
    const Gap(12),
    Lineup(o),
  ]);
}

class ShopOrders extends StatefulWidget {
  static String filter = 'acc';
  const ShopOrders({super.key});
  @override
  State<ShopOrders> createState() => _ShopOrdersState();
}

class _ShopOrdersState extends State<ShopOrders> {
  int page = 1, _k = 0;

  Future<({List<int> counts, List<J> items, int total})> load() async {
    final (counts, r) = await both(Future.wait(SO_F.map((f) => app.count('orders', f.$3))), pb.collection('orders').getList(page: 1, perPage: page * 30, filter: SO_F.firstWhere((f) => f.$1 == ShopOrders.filter).$3, sort: '-created', expand: 'supplier,reject_reason'));
    return (counts: counts, items: r.items.map((x) => x.toJson()).toList(), total: r.totalItems);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Мои заказы')), actions: const [BellButton()]),
        body: Loader<({List<int> counts, List<J> items, int total})>(
          cache: 'shop-orders',
          keyValue: _k,
          load: load,
          listen: [tickOf('sorders'), app.ordersTick],
          build: (context, d, reload) => Column(children: [
            Chips<String>(options: [for (final f in SO_F) (f.$1, f.$2)], value: ShopOrders.filter, counts: d.counts, onPick: (v) => setState(() { ShopOrders.filter = v; page = 1; _k++; })),
            const Gap(8),
            Expanded(child: pullList(onRefresh: reload, children: [
              if (d.items.isEmpty) EmptyBox(Icons.receipt_long_outlined, tr({'sent': 'Нет отправленных запросов', 'acc': 'Нет принятых или отклонённых заказов', 'done': 'Пока нет доставленных заказов'}[ShopOrders.filter]!)),
              ...spaced([for (final o in d.items) ZCard(border: o['status'] == 'rejected' ? zk(context).red.withValues(alpha: .4) : null, onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ShopOrderScreen('${o['id']}'))), child: soHead(context, o))], 10),
              if (d.total > d.items.length) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: () => setState(() { page++; _k++; }), child: Text('${tr('Показать ещё')} (${d.items.length} ${tr('из')} ${d.total})'))),
            ])),
          ]),
        ),
      );
}

// Повторить заказ: все товары заказа падают в корзину, магазин сам убирает лишнее или меняет количество.
void reorder(BuildContext context, J o) {
  for (final l in items(o)) {
    final pid = '${l['product'] ?? ''}';
    if (pid.isEmpty) continue;
    final q = numOf(l['qty']).round();
    app.addToCart(pid, q < 1 ? 1 : q, false);
  }
  toast(tr('Товары заказа в корзине. Уберите лишнее или измените количество'));
  Navigator.popUntil(context, (r) => r.isFirst);
  tabN.value = '';
  tabN.value = 'cart';
}

// Отменить заказ можно, пока поставщик его не принял (проверяет сервер, pb_hooks/orders_cancel.pb.js).
void cancelOrder(BuildContext context, J o, Future<void> Function() reload) {
  final n = orderNo(o['number']);
  confirmSheet(context, '${tr('Отменить заказ')} № $n?', tr('Поставщик получит уведомление. Вернуть отменённый заказ нельзя, но его можно повторить.'), tr('Да, отменить'), () async {
    final ok = await act(() => pb.send<dynamic>('/api/zakup/orders/${o['id']}/cancel', method: 'POST'), '${tr('Заказ №')} $n ${tr('отменён')}');
    await reload(); // и при отказе: поставщик мог уже принять заказ
    return ok;
  }, danger: true);
}

class ShopOrderScreen extends StatelessWidget {
  final String id;
  const ShopOrderScreen(this.id, {super.key});
  @override
  Widget build(BuildContext context) => Loader<J>(
        cache: 'order:$id',
        load: () async => (await pb.collection('orders').getOne(id, expand: ORDER_EXPAND)).toJson(),
        listen: [app.ordersTick],
        build: (context, o, reload) {
          final r = rejectText(o);
          return Scaffold(
            appBar: AppBar(title: Text('${tr('Заказ №')} ${orderNo(o['number'])}')),
            body: pullList(onRefresh: reload, children: spaced([
              ZCard(child: soHead(context, o)),
              if (o['status'] == 'rejected') InfoLine(Icons.close, r.shop ? tr('Вы отменили этот заказ') : '${tr(r.admin ? 'Заказ отменён Zakup.KG:' : 'Поставщик отклонил заказ:')} ${r.text}', kind: 'red'),
              if (o['status'] == 'in_work' && '${o['courier_name'] ?? ''}'.isNotEmpty) InfoLine(Icons.local_shipping_outlined, '${tr('Доставит')} ${o['courier_name']}, ${tr('поставка')} ${dmy(o['delivery_date'])}'),
              OrderItemsCard(o),
              if (items(o).any((l) => '${l['product'] ?? ''}'.isNotEmpty))
                FilledButton.icon(onPressed: () => reorder(context, o), icon: const ZIcon(Icons.shopping_cart_outlined), label: Text(tr('Повторить заказ'))),
              // Пока поставщик не принял, магазин может передумать
              if (o['status'] == 'new')
                OutlinedButton(
                  style: OutlinedButton.styleFrom(foregroundColor: zk(context).red),
                  onPressed: () => cancelOrder(context, o, reload),
                  child: Text(tr('Отменить заказ')),
                ),
              if (o['status'] == 'in_work' && app.flag('qr_delivery')) DeliveryQr(o),
              if (hasInvoice(o)) ZCard(padding: EdgeInsets.zero, child: ExpansionTile(shape: const Border(), leading: const ZIcon(Icons.picture_as_pdf_outlined), title: Text(tr('Накладная'), style: const TextStyle(fontWeight: FontWeight.w800)), childrenPadding: const EdgeInsets.fromLTRB(8, 0, 8, 8), children: [InvoiceBlock(o)])),
            ])),
          );
        },
      );
}
