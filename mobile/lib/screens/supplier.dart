// Поставщик: заказы, товары, доставщики, отчёт.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pocketbase/pocketbase.dart';

import '../core.dart';
import '../i18n.dart';
import '../state.dart';
import '../ui.dart';
import 'auth.dart';
import 'common.dart' show pendingBanner;
import 'docs.dart';
import 'home.dart';
import 'price_import_screen.dart';
import 'shop.dart' show viewBtn, gridView;

// =====================================================================
//                               ЗАКАЗЫ
// =====================================================================
const FILTERS = [('new', 'Новые', "status = 'new'"), ('work', 'В работе', "status = 'in_work'"), ('done', 'Завершённые', "(status = 'delivered' || status = 'rejected')")];
const SORT = {'new': '-urgent,created', 'work': 'delivery_date,created', 'done': '-updated'};

Future<List<J>> loadCouriers() async => (await pb.collection('users').getFullList(filter: "role = 'courier'", sort: 'name')).map((r) => r.toJson()).toList();
Future<Map<String, int>> busyCouriers() async {
  final m = <String, int>{};
  for (final x in await pb.collection('orders').getFullList(filter: "status = 'in_work' && courier != ''", fields: 'courier')) {
    final c = '${x.data['courier']}';
    m[c] = (m[c] ?? 0) + 1;
  }
  return m;
}

class SupplierOrders extends StatefulWidget {
  const SupplierOrders({super.key});
  @override
  State<SupplierOrders> createState() => _SupplierOrdersState();
}

class _SupplierOrdersState extends State<SupplierOrders> {
  String f = 'new';
  int page = 1, _k = 0;

  Future<({List<int> counts, List<J> items, int total})> load() async {
    final (counts, r) = await both(Future.wait(FILTERS.map((x) => app.count('orders', x.$3))), pb.collection('orders').getList(page: 1, perPage: page * 30, filter: FILTERS.firstWhere((x) => x.$1 == f).$3, sort: SORT[f], expand: 'shop,order_items_via_order'));
    app.newOrders = counts[0];
    return (counts: counts, items: r.items.map((x) => x.toJson()).toList(), total: r.totalItems);
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Заказы')), actions: [const BellButton(), viewBtn('orders', () => setState(() {}), def: 'list')]),
      body: Column(children: [
        ListenableBuilder(listenable: app, builder: (context, _) => pendingBanner(context, 'supplier', app.co)),
        Expanded(child: Loader<({List<int> counts, List<J> items, int total})>(
          cache: 'supplier-orders',
          keyValue: _k,
          load: load,
          listen: [tickOf('orders'), app.ordersTick],
          build: (context, d, reload) => Column(children: [
            Chips<String>(options: [for (final x in FILTERS) (x.$1, x.$2)], value: f, counts: d.counts, onPick: (v) => setState(() { f = v; page = 1; _k++; })),
            const Gap(8),
            Expanded(child: pullList(onRefresh: reload, children: [
              if (d.items.isEmpty) EmptyBox(Icons.receipt_long_outlined, tr(f == 'new' ? 'Новых заказов нет' : f == 'work' ? 'Нет заказов в работе' : 'Пока нет завершённых заказов')),
              if (gridView('orders', 'list'))
                twoCols([for (final o in d.items) oCard(context, o, z, true)])
              else
                ...spaced([for (final o in d.items) oCard(context, o, z, false)], 10),
              if (d.total > d.items.length) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: () => setState(() { page++; _k++; }), child: Text('${tr('Показать ещё')} (${d.items.length} ${tr('из')} ${d.total})'))),
            ])),
          ]),
        )),
      ]),
    );
  }
}

/// Карточка заказа в списке поставщика. grid — компактная плитка для вида «блоками».
Widget oCard(BuildContext context, J o, Zk z, bool grid) => ZCard(
      padding: EdgeInsets.all(grid ? 12 : 14),
      border: o['status'] == 'new' ? (o['urgent'] == true ? z.urgent : z.green) : null,
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => SupplierOrderScreen('${o['id']}'))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (grid) ...[Muted('№ ${orderNo(o['number'])}', size: 13), const Gap(4), Align(alignment: Alignment.centerLeft, child: orderPill(o))] else Row(children: [Expanded(child: Muted('№ ${orderNo(o['number'])}', size: 13)), orderPill(o)]),
        const Gap(4),
        Bold('${shopOf(o)['name'] ?? ''}', size: grid ? 15 : 16, maxLines: grid ? 2 : null),
        const Gap(4),
        if (grid) ...[
          Muted('${tr(posWord(items(o).length))}, ${tr(ago(o['created']))}${o['payment'] == 'defer' ? ', ${tr('в отсрочку')}' : ''}', size: 12),
          const Gap(2),
          Bold('${fmt(numOf(o['total']))} с'),
        ] else
          Row(children: [
            Expanded(child: Muted('${tr(posWord(items(o).length))}, ${tr(ago(o['created']))}${o['payment'] == 'defer' ? ', ${tr('в отсрочку')}' : ''}', size: 12)),
            Bold('${fmt(numOf(o['total']))} с'),
          ]),
        if (o['status'] == 'in_work') ...[
          const Gap(6),
          Row(children: [
            ZIcon(Icons.local_shipping_outlined, size: 16, color: '${o['courier'] ?? ''}'.isEmpty ? z.red : z.green),
            const Gap(6),
            Flexible(child: Text('${o['courier'] ?? ''}'.isEmpty ? tr('Доставщик не назначен') : shortName(o['courier_name']), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: '${o['courier'] ?? ''}'.isEmpty ? z.red : z.green))),
          ]),
        ],
      ]),
    );

/// Две колонки плиток, как в макете MVP (плитки разной высоты не оставляют дыр)
Widget twoCols(List<Widget> cards) {
  final l = <Widget>[], r = <Widget>[];
  for (var i = 0; i < cards.length; i++) {
    (i.isEven ? l : r).add(Padding(padding: const EdgeInsets.only(bottom: 10), child: cards[i]));
  }
  return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: Column(children: l)), const SizedBox(width: 10), Expanded(child: Column(children: r))]);
}

// ---------- Заказ поставщика ----------
class SupplierOrderScreen extends StatefulWidget {
  final String id;
  const SupplierOrderScreen(this.id, {super.key});
  @override
  State<SupplierOrderScreen> createState() => _SupplierOrderScreenState();
}

class _SupplierOrderScreenState extends State<SupplierOrderScreen> {
  J? o;
  List<J> couriers = [];
  final Set<String> out = {}; // строки, которых нет в наличии (уберутся при принятии)
  int? pickDay;
  String? pickCourier;
  bool busy = false, first = true;

  Future<J> load() async {
    // Заказ и доставщики грузятся одновременно
    final cF = couriers.isEmpty ? loadCouriers().catchError((_) => <J>[]) : Future.value(couriers);
    final (rec, cs) = await both(pb.collection('orders').getOne(widget.id, expand: ORDER_EXPAND), cF);
    final r = rec.toJson();
    couriers = cs;
    if (first) {
      first = false;
      pickDay = r['status'] == 'new' && r['urgent'] == true ? 0 : null;
      pickCourier = '${r['courier'] ?? ''}'.isEmpty ? null : '${r['courier']}';
    }
    o = r;
    return r;
  }

  J? courierById(String? id) { for (final c in couriers) { if (c['id'] == id) return c; } return null; }
  num liveSum(J o) => items(o).where((l) => !out.contains(l['id'])).fold<num>(0, (a, l) => a + lineSum(l));
  int liveCount(J o) => items(o).where((l) => !out.contains(l['id'])).length;

  Future<void> assign(J o, Future<void> Function() reload) async {
    try { couriers = await loadCouriers(); } catch (e) { return toast(errText(e), bad: true); }
    if (couriers.isEmpty) return toast(tr('Сначала добавьте доставщика во вкладке «Доставщики»'));
    final busyMap = await busyCouriers().catchError((_) => <String, int>{});
    final curId = o['status'] == 'new' ? pickCourier : '${o['courier'] ?? ''}';
    if (!mounted) return;
    sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle('${tr('Кто доставит заказ №')} ${orderNo(o['number'])}?'),
          for (final cr in couriers.where((x) => x['blocked'] != true))
            ListTile(
              leading: Avatar('${cr['name']}', size: 40),
              title: Text('${cr['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text((busyMap[cr['id']] ?? 0) > 0 ? '${tr('В работе')}: ${busyMap[cr['id']]}' : tr('Свободен')),
              trailing: curId == cr['id'] ? ZIcon(Icons.check_circle, color: zk(c).green) : null,
              onTap: () async {
                if (o['status'] == 'new') {
                  setState(() => pickCourier = '${cr['id']}');
                  Navigator.pop(c);
                  toast('${tr('Доставщик')}: ${shortName(cr['name'])}');
                  return;
                }
                if (await act(() => pb.collection('orders').update('${o['id']}', body: {'courier': cr['id']}), '${tr('Заказ №')} ${orderNo(o['number'])} ${tr('доставит')} ${shortName(cr['name'])}')) {
                  if (c.mounted) Navigator.pop(c);
                  reload();
                }
              },
            ),
          const Gap(8),
          OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Отмена'))),
        ]));
  }

  void reject(J o, Future<void> Function() reload) {
    final reasons = app.reasons;
    String? pick = reasons.isEmpty ? null : '${reasons.first['id']}';
    final text = TextEditingController();
    bool other(String? id) { final r = reasons.where((x) => x['id'] == id); return r.isEmpty || r.first['text'] == 'Другое'; }
    sheet(context, (c) {
      var sending = false;
      return StatefulBuilder(builder: (c, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            SheetTitle('${tr('Отклонить заказ №')} ${orderNo(o['number'])}?'),
            RadioGroup<String>(
              groupValue: pick,
              onChanged: (v) => set(() => pick = v),
              child: Column(children: [for (final r in reasons) RadioListTile<String>(value: '${r['id']}', title: Text(tr('${r['text']}')), contentPadding: EdgeInsets.zero)]),
            ),
            TextField(controller: text, maxLength: 500, maxLines: 3, minLines: 2, decoration: InputDecoration(hintText: tr(other(pick) ? 'Напишите причину' : 'Комментарий для магазина (не обязательно)'))),
            const Gap(8),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: zk(c).red),
              onPressed: sending ? null : () async {
                final t = text.text.trim();
                if (pick == null) return toast(tr('Причины отказа не настроены, напишите в поддержку'));
                if (other(pick) && t.isEmpty) return toast(tr('Напишите причину отказа'));
                set(() => sending = true);
                final ok = await act(() => pb.collection('orders').update('${o['id']}', body: {'status': 'rejected', 'reject_reason': pick, 'reject_comment': t}), '${tr('Заказ №')} ${orderNo(o['number'])} ${tr('отклонён')}');
                if (ok && c.mounted) { Navigator.pop(c); reload(); } else { set(() => sending = false); }
              },
              child: Text(tr('Отклонить заказ')),
            ),
            const Gap(8),
            OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Отмена'))),
          ]));
    });
  }

  Future<void> accept(J o, Future<void> Function() reload) async {
    setState(() => busy = true);
    // Одним пакетом: убрать строки, которых нет, и принять заказ.
    final ok = await act(() async {
      final b = pb.createBatch();
      for (final id in out) {
        b.collection('order_items').delete(id);
      }
      b.collection('orders').update('${o['id']}', body: {'status': 'in_work', 'delivery_date': dateValue(addDays(todayISO(), pickDay!)), 'courier': pickCourier});
      await b.send();
    }, '${tr('Заказ №')} ${orderNo(o['number'])} ${tr('принят')}');
    if (ok) out.clear();
    if (mounted) setState(() => busy = false);
    if (ok) reload();
  }

  Widget courierBlock(J o, String title, bool edit, Future<void> Function() reload) {
    final id = o['status'] == 'new' ? pickCourier : '${o['courier'] ?? ''}';
    final c = courierById(id);
    final name = c != null ? '${c['name']}' : ('${id ?? ''}'.isNotEmpty ? '${o['courier_name'] ?? ''}' : '');
    return ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Bold(tr(title), size: 16),
      const Gap(8),
      if (name.isNotEmpty)
        Row(children: [
          Avatar(name, size: 40),
          const Gap(10),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Bold(name), if (c != null) Muted(fmtPhone(c['phone']))])),
          if (edit) TextButton(onPressed: () => assign(o, reload), child: Text(tr('Изменить'))),
        ])
      else if (edit)
        OutlinedButton.icon(onPressed: () => assign(o, reload), icon: const ZIcon(Icons.local_shipping_outlined), label: Text(tr('Выбрать доставщика')))
      else
        Muted(tr('Не указан')),
    ]));
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Loader<J>(
      cache: 'supplier-order:${widget.id}',
      load: load,
      listen: [app.ordersTick],
      build: (context, o, reload) {
        final s = shopOf(o), st = o['status'];
        final kids = <Widget>[];
        if (st == 'new' && o['urgent'] == true) {
          kids.add(Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: z.warn, borderRadius: BorderRadius.circular(14)),
            child: Row(children: [
              const ZIcon(Icons.local_fire_department, color: Colors.white),
              const Gap(10),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tr('СРОЧНО'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900)),
                Text('${tr('Магазин просит привезти')} ${'${o['wanted_date'] ?? ''}'.isNotEmpty ? '${tr(dayWord(dayDiff(o['wanted_date'])))} ${dmy(o['wanted_date'])}' : tr('сегодня')}', style: const TextStyle(color: Colors.white)),
              ])),
            ]),
          ));
        }
        if (st == 'new' && s['status'] == 'blocked') kids.add(InfoLine(Icons.lock_outline, tr('Магазин заблокирован Zakup.KG, принять заказ нельзя'), kind: 'red'));
        kids.add(ZCard(child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Bold('${s['name'] ?? ''}', size: 18), Muted('${s['address'] ?? ''}', size: 13), Muted(tr(ago(o['created'])), size: 12)])),
          CallButtons(s['phone']),
        ])));
        kids.add(OrderItemsCard(o, out: st == 'new' ? out : null, onToggle: st == 'new' ? (id) => setState(() { if (!out.remove(id)) out.add(id); if (liveCount(o) == 0) toast(tr('Если нет ничего, отклоните заказ')); }) : null, total: st == 'new' ? liveSum(o) : null));
        Widget? bar;
        if (st == 'new') {
          if (o['urgent'] == true) {
            final k = '${o['wanted_date'] ?? ''}'.isNotEmpty ? (dayDiff(o['wanted_date']) ?? 0).clamp(0, 99) : 0;
            pickDay = k;
            kids.add(ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Bold(tr('Дата поставки'), size: 16),
              const Gap(8),
              _dayBtn(k < 3 ? ['Сегодня', 'Завтра', 'Послезавтра'][k] : dmy(o['wanted_date']), dLong(addDays(todayISO(), k)), true, null, z, urgent: true),
            ])));
          } else {
            kids.add(ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Bold(tr('Дата поставки'), size: 16),
              const Gap(8),
              Row(children: [
                for (final (t, k) in [('Сегодня', 0), ('Завтра', 1), ('Послезавтра', 2)]) ...[
                  if (k > 0) const Gap(8),
                  Expanded(child: _dayBtn(t, dLong(addDays(todayISO(), k)), pickDay == k, () => setState(() => pickDay = k), z)),
                ],
              ]),
            ])));
          }
          kids.add(courierBlock(o, 'Доставщик', true, reload));
          final ready = app.working && pickDay != null && pickCourier != null && liveCount(o) > 0 && !busy;
          bar = Row(children: [
            Expanded(flex: 2, child: OutlinedButton(onPressed: app.working ? () => reject(o, reload) : null, child: FittedBox(fit: BoxFit.scaleDown, child: Text(tr('Отклонить'))))),
            const Gap(10),
            Expanded(flex: 3, child: FilledButton(onPressed: ready ? () => accept(o, reload) : null, child: Text(pickDay == null ? tr('Принять заказ') : tr('Принять на ${dm(addDays(todayISO(), pickDay!))}')))),
          ]);
        } else if (st == 'in_work') {
          final k = dayDiff(o['delivery_date']);
          kids.add(InfoLine(Icons.event_outlined, '${tr('Поставка')} ${dayWord(k).isNotEmpty ? '${tr(dayWord(k))}, ' : ''}${dmy(o['delivery_date'])}'));
          kids.add(courierBlock(o, 'Доставщик', true, reload));
          kids.add(Bold(tr('Накладная'), size: 16));
          kids.add(InvoiceBlock(o));
          if ('${o['courier'] ?? ''}'.isEmpty) bar = FilledButton.icon(onPressed: () => assign(o, reload), icon: const ZIcon(Icons.local_shipping_outlined), label: Text(tr('Назначить доставщика')));
        } else if (st == 'rejected') {
          final r = rejectText(o);
          kids.add(InfoLine(Icons.close, r.shop ? tr('Магазин отменил заказ') : '${tr(r.admin ? 'Отменён Zakup.KG:' : 'Отклонён:')} ${r.text}', kind: 'red'));
        } else {
          kids.add(InfoLine(Icons.check, '${tr('Доставлено')} ${dmy(o['delivered_at'])} ${tr('в')} ${hm(o['delivered_at'])}', kind: 'grey'));
          kids.add(courierBlock(o, 'Доставил', false, reload));
          kids.add(Bold(tr('Накладная'), size: 16));
          kids.add(InvoiceBlock(o));
        }
        return Scaffold(
          appBar: AppBar(title: Text('${tr('Заказ №')} ${orderNo(o['number'])}'), actions: [Padding(padding: const EdgeInsets.only(right: 12), child: Center(child: orderPill(o)))]),
          body: pullList(onRefresh: reload, children: spaced(kids)),
          bottomNavigationBar: bar == null ? null : SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: bar)),
        );
      },
    );
  }

  Widget _dayBtn(String t, String sub, bool on, VoidCallback? onTap, Zk z, {bool urgent = false}) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
          decoration: BoxDecoration(color: on ? (urgent ? z.warn : z.green) : z.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: on ? Colors.transparent : z.line, width: 1.5)),
          child: Column(children: [
            FittedBox(fit: BoxFit.scaleDown, child: Text(tr(t), maxLines: 1, style: TextStyle(fontWeight: FontWeight.w800, color: on ? Colors.white : z.text))),
            Text(tr(sub), style: TextStyle(fontSize: 12, color: on ? Colors.white70 : z.muted)),
          ]),
        ),
      );
}

// =====================================================================
//                               ТОВАРЫ
// =====================================================================
class SupplierProducts extends StatefulWidget {
  const SupplierProducts({super.key});
  @override
  State<SupplierProducts> createState() => _SupplierProductsState();
}

class _SupplierProductsState extends State<SupplierProducts> {
  final search = TextEditingController();
  int page = 1, _k = 0;
  Timer? _t;

  Future<({List<J> items, int total})> load() async {
    final q = search.text.trim();
    final f = ['archived = false', pf('supplier = {:s}', {'s': app.co!['id']})];
    if (q.isNotEmpty) f.add(searchFilter(q));
    final r = await pb.collection('products').getList(page: 1, perPage: page * 40, filter: f.join(' && '), sort: '-created');
    final list = r.items.map((x) => x.toJson()).toList();
    for (final p in list) {
      app.prod['${p['id']}'] = p;
    }
    return (items: list, total: r.totalItems);
  }

  void add() {
    if (!app.working) return toast(tr('Товары можно добавлять после проверки компании'));
    Navigator.push(context, MaterialPageRoute(builder: (_) => const ProductEditor(null))).then((_) => setState(() => _k++));
  }

  @override
  Widget build(BuildContext context) {
    // Тот же вид по умолчанию, что у кнопки «списком / блоками» (раньше кнопка и экран расходились)
    final grid = gridView('products');
    return Scaffold(
      appBar: AppBar(title: Text(tr('Товары')), actions: [TopBtn(Icons.table_view_outlined, tooltip: tr('Загрузить прайс из Excel'), onPressed: () => priceImportSheet(context)), viewBtn('products', () => setState(() {})), const BellButton()]),
      floatingActionButton: FloatingActionButton.extended(onPressed: add, icon: const ZIcon(Icons.add), label: Text(tr('Добавить товар'))),
      body: Column(children: [
        ListenableBuilder(listenable: app, builder: (context, _) => pendingBanner(context, 'supplier', app.co)),
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 10), child: TextField(controller: search, onChanged: (_) => _t = debounce(_t, () => setState(() { page = 1; _k++; })), decoration: searchDeco(context, tr('Название или штрихкод')))),
        Expanded(child: Loader<({List<J> items, int total})>(
          cache: 'products',
          keyValue: _k,
          load: load,
          listen: [tickOf('products')],
          build: (context, d, reload) {
            final cards = [for (final p in d.items) _card(context, p, grid)];
            return pullList(onRefresh: reload, padding: const EdgeInsets.fromLTRB(16, 0, 16, 90), children: [
              if (d.items.isEmpty) EmptyBox(search.text.isEmpty ? Icons.inventory_2_outlined : Icons.search, tr(search.text.isEmpty ? 'Товаров пока нет. Нажмите «Добавить товар»' : 'Ничего не найдено')),
              if (grid) EqualRows(columns: MediaQuery.of(context).size.width > 600 ? 3 : 2, children: cards) else ...spaced(cards, 10),
              if (d.total > d.items.length) Padding(padding: const EdgeInsets.only(top: 12), child: OutlinedButton(onPressed: () => setState(() { page++; _k++; }), child: Text('${tr('Показать ещё')} (${d.items.length} ${tr('из')} ${d.total})'))),
            ]);
          },
        )),
      ]),
    );
  }

  Widget _card(BuildContext context, J p, bool grid) {
    final st = p['hidden'] == true
        ? const Pill('Скрыт модератором', 'out')
        : strList(p['photos']).isEmpty
            ? const Pill('Добавьте фото', 'work')
            : p['in_stock'] == true
                ? const Pill('В наличии', 'in')
                : const Pill('Нет в наличии', 'out');
    final price = Bold('${fmt(numOf(p['price']))} с / ${tr(typeOf(p).unit)}', size: 14);
    final img = ProdImg(prodPhoto(p), big: prodPhoto(p, '600x0'), name: nameVol(p), size: grid ? 110 : 64);
    final open = () => Navigator.push(context, MaterialPageRoute(builder: (_) => ProductEditor('${p['id']}'))).then((_) => setState(() => _k++));
    return Opacity(
      opacity: p['in_stock'] == true ? 1 : .7,
      child: ZCard(
        padding: const EdgeInsets.all(12),
        onTap: open,
        child: grid
            ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Center(child: img), const Gap(8), Text(nameVol(p), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800)), const Spacer(), st, const Gap(6), price])
            : Row(children: [
                img,
                const Gap(12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(nameVol(p), style: const TextStyle(fontWeight: FontWeight.w800)), const Gap(4), st])),
                price,
              ]),
      ),
    );
  }
}

// ---------- Карточка товара ----------
class _Photo {
  final String? name; // уже на сервере
  final XFile? file; // новое
  final String url;
  _Photo({this.name, this.file, required this.url});
}

class ProductEditor extends StatefulWidget {
  final String? id;
  const ProductEditor(this.id, {super.key});
  @override
  State<ProductEditor> createState() => _ProductEditorState();
}

class _ProductEditorState extends State<ProductEditor> {
  late final J? p = widget.id == null ? null : app.prod[widget.id];
  late List<_Photo> photos = [for (final n in strList(p?['photos'])) _Photo(name: n, url: fileURL(p, n, thumb: '200x200'))];
  late String type = '${p?['pack_type'] ?? 'box'}', unit = '${p?['volume_unit'] ?? 'l'}', cat = '${p?['category'] ?? ''}';
  late bool ret = p?['returnable'] ?? true, avail = p?['in_stock'] ?? true;
  late final name = TextEditingController(text: '${p?['name'] ?? ''}'), code = TextEditingController(text: '${p?['barcode'] ?? ''}'),
      vol = TextEditingController(text: p != null && numOf(p!['volume']) > 0 ? volText(p).split(' ').first : ''),
      desc = TextEditingController(text: '${p?['description'] ?? ''}'),
      pack = TextEditingController(text: p != null && typeOf(p!).packL != null ? '${p!['pack_qty'] ?? ''}' : ''),
      price = TextEditingController(text: p == null ? '' : '${numOf(p!['price']).round()}');
  String? err;
  bool busy = false;
  final Map<String, List<int>> _bytes = {};

  Future<void> addPhotos() async {
    final files = await ImagePicker().pickMultiImage(maxWidth: 1600, imageQuality: 85);
    if (files.isEmpty) return;
    final room = 5 - photos.length;
    for (final f in files.take(room)) {
      final b = await f.readAsBytes();
      _bytes[f.path] = b;
      photos.add(_Photo(file: f, url: f.path));
    }
    if (files.length > room) toast(tr('Максимум 5 фото, форматы JPG, PNG или WEBP'));
    setState(() {});
  }

  Future<void> save() async {
    final t = TYPE[type]!;
    final volN = double.tryParse(vol.text.replaceAll(',', '.')) ?? 0, pr = int.tryParse(price.text) ?? 0;
    final pq = t.packL != null ? (int.tryParse(pack.text) ?? 0) : 1;
    final errs = <String>[];
    if (photos.isEmpty) errs.add('добавьте минимум 1 фото');
    if (name.text.trim().isEmpty) errs.add('укажите наименование');
    if (code.text.isNotEmpty && (code.text.length < 8 || code.text.length > 14)) errs.add('штрихкод — от 8 до 14 цифр');
    if (cat.isEmpty) errs.add('выберите категорию');
    if (t.packL != null && pq <= 0) errs.add('укажите кол-во в упаковке');
    if (volN <= 0) errs.add('укажите объём или вес');
    if (pr <= 0) errs.add('укажите цену');
    if (errs.isNotEmpty) return setState(() => err = '${tr('Чтобы сохранить')}: ${errs.map(tr).join(', ')}.');
    setState(() { err = null; busy = true; });
    final body = <String, dynamic>{'name': name.text.trim(), 'barcode': code.text, 'category': cat, 'volume': volN, 'volume_unit': unit, 'pack_type': type, 'pack_qty': pq, 'price': pr, 'in_stock': avail, 'returnable': ret, 'description': desc.text.trim()};
    final newFiles = [for (final ph in photos.where((x) => x.file != null)) http.MultipartFile.fromBytes(widget.id == null ? 'photos' : 'photos+', _bytes[ph.file!.path]!, filename: ph.file!.name)];
    final ok = await act(() async {
      if (widget.id != null) {
        final keep = photos.where((x) => x.name != null).map((x) => x.name).toSet();
        final drop = strList(p!['photos']).where((n) => !keep.contains(n)).toList();
        if (drop.isNotEmpty) body['photos-'] = drop;
        app.prod[widget.id!] = (await pb.collection('products').update(widget.id!, body: body, files: newFiles)).toJson();
      } else {
        body['supplier'] = app.co!['id'];
        body['is_new'] = true;
        await pb.collection('products').create(body: body, files: newFiles);
      }
    }, tr(widget.id != null ? 'Сохранено' : 'Товар добавлен'));
    if (!mounted) return;
    setState(() => busy = false);
    if (ok) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context), t = TYPE[type]!;
    Widget label(String s, [String? hint]) => Padding(padding: const EdgeInsets.only(top: 14, bottom: 6), child: Row(children: [Bold(tr(s), size: 14), if (hint != null) ...[const Gap(6), Muted(tr(hint), size: 12)]]));
    final digitsOnly = [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(7)];
    return Scaffold(
      appBar: AppBar(title: Text(tr(p == null ? 'Новый товар' : 'Карточка товара')), actions: [
        if (p != null)
          IconButton(
            tooltip: tr('Удалить'),
            icon: ZIcon(Icons.delete_outline, color: z.red),
            onPressed: () => confirmSheet(context, tr('Удалить товар?'), tr('Товар пропадёт из каталога. В прошлых заказах он останется.'), tr('Удалить'), () async {
              final ok = await act(() => pb.collection('products').update(widget.id!, body: {'archived': true, 'in_stock': false}), tr('Товар удалён'));
              if (ok && context.mounted) Navigator.pop(context);
              return ok;
            }, danger: true),
          ),
      ]),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
        if (p?['hidden'] == true) InfoLine(Icons.lock_outline, '${tr('Товар скрыт модератором Zakup.KG')}${'${p!['hidden_reason'] ?? ''}'.isNotEmpty ? ': ${p!['hidden_reason']}' : ''}. ${tr('Исправьте карточку и напишите в поддержку.')}', kind: 'red'),
        label('Фото', photos.isEmpty ? 'Нужно минимум 1 фото' : '${photos.length} ${tr('из')} 5'),
        SizedBox(
          height: 96,
          child: ListView(scrollDirection: Axis.horizontal, children: [
            for (var i = 0; i < photos.length; i++)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: Stack(children: [
                  Container(
                    width: 96, height: 96,
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: i == 0 ? z.green : z.line, width: i == 0 ? 2 : 1)),
                    clipBehavior: Clip.antiAlias,
                    child: photos[i].file != null ? Image.memory(Uint8List.fromList(_bytes[photos[i].file!.path]!), fit: BoxFit.cover) : Image.network(photos[i].url, fit: BoxFit.cover),
                  ),
                  if (i == 0) Positioned(left: 4, bottom: 4, child: Pill('Главное', 'in')),
                  Positioned(right: 0, top: 0, child: IconButton(visualDensity: VisualDensity.compact, style: IconButton.styleFrom(backgroundColor: Colors.black54), icon: const ZIcon(Icons.close, size: 16, color: Colors.white), onPressed: () => setState(() => photos.removeAt(i)))),
                ]),
              ),
            if (photos.length < 5)
              InkWell(
                onTap: addPhotos,
                borderRadius: BorderRadius.circular(12),
                child: Container(width: 96, height: 96, decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: z.green, width: 1.5)), child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [ZIcon(Icons.photo_camera_outlined, color: z.green), Text(tr(photos.isEmpty ? 'Добавить' : 'Ещё фото'), style: TextStyle(color: z.green, fontWeight: FontWeight.w700, fontSize: 12))])),
              ),
          ]),
        ),
        label('Наименование'),
        TextField(controller: name, decoration: InputDecoration(hintText: tr('Например: Молоко Ак-Сүт 2,5%'))),
        label('Штрихкод', 'Не обязательно'),
        TextField(
          controller: code,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(14)],
          decoration: InputDecoration(
            hintText: tr('Например, 4870001154691'),
            suffixIcon: IconButton(
              tooltip: tr('Сканировать штрихкод'),
              icon: const ZIcon(Icons.document_scanner_outlined),
              onPressed: () async {
                final v = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen.barcode(hint: 'Наведите камеру на штрихкод товара')));
                if (v == null || !mounted) return;
                final d = v.replaceAll(RegExp(r'\D'), '');
                setState(() => code.text = d.length > 14 ? d.substring(0, 14) : d);
              },
            ),
          ),
        ),
        label('Категория'),
        CategoryField(value: cat, onChanged: (v) => setState(() => cat = v)),
        label('Объём или вес'),
        TextField(controller: vol, keyboardType: const TextInputType.numberWithOptions(decimal: true), inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.,]')), LengthLimitingTextInputFormatter(7)], decoration: const InputDecoration(hintText: '1')),
        const Gap(8),
        SegmentedButton<String>(showSelectedIcon: false, segments: [for (final u in VOL_U.entries) ButtonSegment(value: u.key, label: Text(tr(u.value)))], selected: {unit}, onSelectionChanged: (s) => setState(() => unit = s.first)),
        label('Тип фасовки'),
        SegmentedButton<String>(showSelectedIcon: false, segments: [for (final e in TYPE.entries) ButtonSegment(value: e.key, label: Text(tr(e.value.name)))], selected: {type}, onSelectionChanged: (s) => setState(() => type = s.first)),
        if (t.packL != null) ...[label(t.packL!), TextField(controller: pack, keyboardType: TextInputType.number, inputFormatters: digitsOnly)],
        label('Цена, с', t.per),
        TextField(controller: price, keyboardType: TextInputType.number, inputFormatters: digitsOnly),
        label('Описание', 'Не обязательно'),
        TextField(controller: desc, maxLines: 4, minLines: 2),
        const Gap(10),
        ZCard(padding: EdgeInsets.zero, child: Column(children: [
          SwitchListTile(value: ret, onChanged: (v) => setState(() => ret = v), title: Text(tr('Обмен и возврат'), style: const TextStyle(fontWeight: FontWeight.w700))),
          const Divider(),
          SwitchListTile(value: avail, onChanged: (v) => setState(() => avail = v), title: Text(tr('В наличии'), style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text(tr(avail ? 'Магазины видят товар и могут заказать' : 'Товар скрыт, магазины не могут заказать'))),
        ])),
        if (err != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(err!, style: TextStyle(color: z.red, fontWeight: FontWeight.w700))),
        const Gap(16),
        FilledButton(onPressed: busy || !app.working ? null : save, child: Text(tr(busy ? 'Подождите…' : p == null ? 'Сохранить товар' : 'Сохранить изменения'))),
      ]),
    );
  }
}

// =====================================================================
//                     ДОСТАВЩИКИ (сотрудники поставщика)
// =====================================================================
class CouriersScreen extends StatefulWidget {
  const CouriersScreen({super.key});
  @override
  State<CouriersScreen> createState() => _CouriersScreenState();
}

class _CouriersScreenState extends State<CouriersScreen> {
  final search = TextEditingController();
  int _k = 0;
  // Режим удаления: долгое нажатие на доставщика показывает галочки
  bool selMode = false;
  final Set<String> sel = {};
  Map<String, int> busy = {};
  List<J> all = [];

  Future<(List<J>, Map<String, int>)> load() async {
    final r = await both(loadCouriers(), busyCouriers());
    all = r.$1;
    busy = r.$2;
    sel.removeWhere((id) => !all.any((c) => c['id'] == id));
    return r;
  }

  void startSel(String id) => setState(() { selMode = true; sel.add(id); });
  void stopSel() => setState(() { selMode = false; sel.clear(); });
  void toggle(String id) => setState(() { if (!sel.remove(id)) sel.add(id); });

  void deleteSelected() {
    final n = sel.length;
    if (n == 0) return;
    final active = sel.fold<int>(0, (a, id) => a + (busy[id] ?? 0));
    final names = all.where((c) => sel.contains(c['id'])).map((c) => shortName(c['name'])).join(', ');
    final note = active > 0 ? '$names. ${tr('Заказы в работе')} ($active) ${tr('останутся без доставщика, их нужно будет назначить заново.')}' : names;
    confirmSheet(context, tr(n == 1 ? 'Удалить доставщика?' : 'Удалить доставщиков?') + (n > 1 ? ' ($n)' : ''), note, tr('Удалить'), () async {
      final ids = sel.toList();
      final ok = await act(() async {
        for (final id in ids) {
          await pb.collection('users').delete(id);
        }
      }, tr(n == 1 ? 'Доставщик удалён' : 'Доставщики удалены'));
      if (mounted) setState(() { selMode = false; sel.clear(); _k++; });
      return ok;
    }, danger: true);
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return PopScope(
      canPop: !selMode,
      onPopInvokedWithResult: (didPop, _) { if (!didPop && selMode) stopSel(); },
      child: Scaffold(
      appBar: selMode
          ? AppBar(
              leading: IconButton(tooltip: tr('Отмена'), icon: const ZIcon(Icons.close), onPressed: stopSel),
              title: Text(sel.isEmpty ? tr('Отметьте, кого удалить') : '${tr('Выбрано')}: ${sel.length}'),
              actions: [IconButton(tooltip: tr('Удалить'), icon: ZIcon(Icons.delete_outline, color: sel.isEmpty ? null : z.red), onPressed: sel.isEmpty ? null : deleteSelected)],
            )
          : AppBar(title: Text(tr('Доставщики')), actions: const [BellButton()]),
      floatingActionButton: selMode ? null : FloatingActionButton.extended(
        onPressed: () { if (!app.working) return toast(tr('Доставщиков можно добавлять после проверки компании')); courierForm(context, null, () => setState(() => _k++)); },
        icon: const ZIcon(Icons.person_add_alt_1),
        label: Text(tr('Добавить')),
      ),
      body: Column(children: [
        ListenableBuilder(listenable: app, builder: (context, _) => pendingBanner(context, 'supplier', app.co)),
        Padding(padding: const EdgeInsets.fromLTRB(16, 12, 16, 10), child: TextField(controller: search, onChanged: (_) => setState(() {}), decoration: searchDeco(context, tr('Поиск')))),
        Expanded(child: Loader<(List<J>, Map<String, int>)>(
          cache: 'couriers',
          keyValue: _k,
          load: load,
          listen: [tickOf('couriers'), app.ordersTick],
          build: (context, d, reload) {
            final q = search.text.trim().toLowerCase(), qd = q.replaceAll(RegExp(r'\D'), '');
            final list = d.$1.where((c) => q.isEmpty || '${c['name']}'.toLowerCase().contains(q) || (qd.isNotEmpty && ph9(c['phone']).contains(qd))).toList();
            return pullList(onRefresh: reload, padding: const EdgeInsets.fromLTRB(16, 0, 16, 90), children: [
              if (list.isEmpty) EmptyBox(Icons.local_shipping_outlined, tr(q.isNotEmpty ? 'Никого не нашли' : 'Добавьте первого доставщика')),
              if (list.isNotEmpty && !selMode) Padding(padding: const EdgeInsets.only(bottom: 8), child: Muted(tr('Чтобы удалить доставщиков, зажмите любого из них'), size: 12, align: TextAlign.center)),
              ...spaced([
                for (final c in list)
                  ZCard(
                    padding: const EdgeInsets.all(12),
                    border: sel.contains(c['id']) ? z.red : null,
                    color: sel.contains(c['id']) ? z.redBg : null,
                    onTap: selMode ? () => toggle('${c['id']}') : () => Navigator.push(context, MaterialPageRoute(builder: (_) => CourierDetail(c))).then((_) => setState(() => _k++)),
                    onLongPress: selMode ? () => toggle('${c['id']}') : () => startSel('${c['id']}'),
                    child: Row(children: [
                      if (selMode) Padding(padding: const EdgeInsets.only(right: 4), child: Checkbox(value: sel.contains(c['id']), activeColor: z.red, onChanged: (_) => toggle('${c['id']}'))),
                      Avatar('${c['name']}', url: fileURL(c, '${c['avatar'] ?? ''}', thumb: '100x100')),
                      const Gap(12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [Flexible(child: Bold('${c['name']}')), if (c['blocked'] == true) ...[const Gap(6), const Pill('Заблокирован', 'out')]]),
                        Muted(fmtPhone(c['phone'])),
                        Text((d.$2[c['id']] ?? 0) > 0 ? '${tr('В работе')}: ${d.$2[c['id']]}' : tr('Нет заказов в работе'), style: TextStyle(fontSize: 12, color: (d.$2[c['id']] ?? 0) > 0 ? z.green : z.muted, fontWeight: (d.$2[c['id']] ?? 0) > 0 ? FontWeight.w700 : FontWeight.w500)),
                      ])),
                      if (!selMode) const ZIcon(Icons.chevron_right),
                    ]),
                  ),
              ], 10),
            ]);
          },
        )),
      ]),
      ),
    );
  }
}

// Новый доставщик или изменение данных (ФИО, телефон, пароль)
void courierForm(BuildContext context, J? c, VoidCallback done) {
  final name = TextEditingController(text: '${c?['name'] ?? ''}'), phone = TextEditingController(text: c == null ? '' : maskPhone(ph9(c['phone']))), pw = TextEditingController();
  sheet(context, (s) {
    String? err;
    var busy = false;
    return StatefulBuilder(builder: (s, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(tr(c != null ? 'Данные доставщика' : 'Новый доставщик')),
          TextField(controller: name, decoration: InputDecoration(prefixIcon: const ZIcon(Icons.person_outline), labelText: tr('ФИО'), hintText: tr('Например: Азамат Жумабеков'))),
          const Gap(10),
          phoneField(phone, hint: 'Телефон (логин)'),
          const Gap(10),
          TextField(controller: pw, decoration: InputDecoration(prefixIcon: const ZIcon(Icons.lock_outline), labelText: tr(c != null ? 'Новый пароль' : 'Пароль для входа'), hintText: tr(c != null ? 'Без изменений' : 'Не меньше 8 символов'))),
          if (err != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err!, style: TextStyle(color: zk(s).red, fontWeight: FontWeight.w700))),
          const Gap(12),
          FilledButton(
            onPressed: busy ? null : () async {
              final n = name.text.trim().replaceAll(RegExp(r'\s+'), ' '), d = digits(phone), p = pw.text;
              final e = n.isEmpty || n.split(' ').length < 2 ? 'Укажите имя и фамилию' : d.length != 9 ? 'Номер телефона: 9 цифр' : (c == null || p.isNotEmpty) && p.length < 8 ? 'Пароль: не меньше 8 символов' : '';
              if (e.isNotEmpty) return set(() => err = tr(e));
              final data = <String, dynamic>{'name': n, 'phone': fullPhone(d)};
              if (p.isNotEmpty) { data['password'] = p; data['passwordConfirm'] = p; }
              if (c == null) data['role'] = 'courier';
              set(() => busy = true);
              try {
                if (c != null) {
                  await pb.collection('users').update('${c['id']}', body: data);
                } else {
                  await pb.collection('users').create(body: data);
                }
              } catch (ex) {
                final taken = ex is ClientException && ex.response['data'] is Map && (ex.response['data'] as Map)['phone'] != null;
                set(() { busy = false; err = taken ? tr('Этот номер уже занят другим аккаунтом') : errText(ex); });
                return;
              }
              if (s.mounted) Navigator.pop(s);
              toast(c != null ? tr(p.isNotEmpty || data['phone'] != c['phone'] ? 'Сохранено. Доставщик войдёт с новыми данными' : 'Сохранено') : '${shortName(n)} ${tr('добавлен. Сообщите ему номер и пароль')}');
              done();
            },
            child: Text(tr(c != null ? 'Сохранить' : 'Добавить')),
          ),
          const Gap(8),
          OutlinedButton(onPressed: () => Navigator.pop(s), child: Text(tr('Отмена'))),
        ]));
  });
}

// Подробности доставщика: данные и история заказов
class CourierDetail extends StatefulWidget {
  final J c;
  const CourierDetail(this.c, {super.key});
  @override
  State<CourierDetail> createState() => _CourierDetailState();
}

class _CourierDetailState extends State<CourierDetail> {
  late J c = widget.c;
  String f = 'work';
  int _k = 0;
  static const F = [('work', 'В работе', "status = 'in_work'"), ('done', 'Доставлены', "status = 'delivered'")];

  Future<(List<int>, List<J>)> load() async {
    final base = pf('courier = {:c}', {'c': c['id']});
    final (counts, lr) = await both(Future.wait(F.map((x) => app.count('orders', '$base && ${x.$3}'))), pb.collection('orders').getList(page: 1, perPage: 50, filter: '$base && ${F.firstWhere((x) => x.$1 == f).$3}', sort: f == 'work' ? 'delivery_date' : '-delivered_at', expand: 'shop,order_items_via_order'));
    final list = lr.items.map((r) => r.toJson()).toList();
    return (counts, list);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Доставщик')), actions: [
          IconButton(tooltip: tr('Изменить'), icon: const ZIcon(Icons.edit_outlined), onPressed: () => courierForm(context, c, () async { final r = await pb.collection('users').getOne('${c['id']}'); setState(() { c = r.toJson(); _k++; }); })),
          IconButton(
            tooltip: tr('Удалить'),
            icon: ZIcon(Icons.delete_outline, color: zk(context).red),
            onPressed: () => confirmSheet(context, tr('Удалить доставщика?'), '${c['name']}', tr('Удалить'), () async {
              final ok = await act(() => pb.collection('users').delete('${c['id']}'), tr('Доставщик удалён'));
              if (ok && context.mounted) Navigator.pop(context);
              return ok;
            }, danger: true),
          ),
        ]),
        body: Loader<(List<int>, List<J>)>(
          cache: 'courier:${widget.c['id']}',
          keyValue: _k,
          load: load,
          build: (context, d, reload) => pullList(onRefresh: reload, children: [
            ZCard(child: Column(children: [
              Row(children: [
                Avatar('${c['name']}', url: fileURL(c, '${c['avatar'] ?? ''}', thumb: '100x100'), size: 54),
                const Gap(12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Bold('${c['name']}', size: 19), Muted(tr('Доставщик') + (c['blocked'] == true ? ', ${tr('заблокирован Zakup.KG')}' : ''))])),
                CallButtons(c['phone']),
              ]),
              const Gap(8),
              KV(tr('Логин'), fmtPhone(c['phone'])),
              KV(tr('Последний вход'), '${c['last_login'] ?? ''}'.isEmpty ? '—' : tr(ago(c['last_login']))),
            ])),
            const Gap(16),
            Bold(tr('История заказов'), size: 17),
            const Gap(8),
            Chips<String>(options: [for (final x in F) (x.$1, x.$2)], value: f, counts: d.$1, onPick: (v) => setState(() { f = v; _k++; })),
            const Gap(10),
            if (d.$2.isEmpty) EmptyBox(Icons.local_shipping_outlined, tr(f == 'work' ? 'Нет заказов в работе' : 'Пока нет доставленных заказов')),
            ...spaced([
              for (final o in d.$2)
                ZCard(
                  padding: const EdgeInsets.all(14),
                  onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => SupplierOrderScreen('${o['id']}'))),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(children: [Expanded(child: Bold('${shopOf(o)['name'] ?? ''}')), orderPill(o)]),
                    Muted('${shopOf(o)['address'] ?? ''}', size: 12),
                    Row(children: [Expanded(child: Muted('№ ${orderNo(o['number'])}${o['status'] == 'delivered' ? ', ${dm(o['delivered_at'])} ${tr('в')} ${hm(o['delivered_at'])}' : ''}', size: 12)), Bold('${fmt(numOf(o['total']))} с', size: 14)]),
                  ]),
                ),
            ], 10),
          ]),
        ),
      );
}

// =====================================================================
//                               ОТЧЁТ
// =====================================================================
class ReportScreen extends StatefulWidget {
  const ReportScreen({super.key});
  @override
  State<ReportScreen> createState() => _ReportScreenState();
}

class _ReportScreenState extends State<ReportScreen> {
  int per = 7, _k = 0;
  static const RP = [(7, '7 дней'), (30, '30 дней'), (0, 'Всё время')];

  Future<J> load() async {
    final period = per > 0 ? ' && ${pf('created >= {:d}', {'d': DateTime.now().subtract(Duration(days: per)).toUtc()})}' : '';
    final (or0, debts) = await both(pb.collection('orders').getFullList(filter: "status != 'new'$period", sort: '-created', expand: 'shop,order_items_via_order'), pb.collection('orders').getFullList(filter: "status = 'delivered' && paid = false", fields: 'total'));
    final orders = or0.map((r) => r.toJson()).toList();
    final done = orders.where((o) => o['status'] == 'delivered').toList();
    final sum = done.fold<num>(0, (a, o) => a + numOf(o['total']));
    final prods = <String, num>{}, qty = <String, num>{}, unit = <String, String>{}, shops = <String, ({String name, int n, num s})>{};
    for (final o in done) {
      for (final l in items(o)) {
        final k = lineName(l);
        prods[k] = (prods[k] ?? 0) + lineSum(l);
        qty[k] = (qty[k] ?? 0) + numOf(l['qty']);
        unit[k] = '${l['unit'] ?? ''}';
      }
      final s = shopOf(o), id = '${s['id']}';
      shops[id] = (name: '${s['name'] ?? '—'}', n: (shops[id]?.n ?? 0) + 1, s: (shops[id]?.s ?? 0) + numOf(o['total']));
    }
    final prodSorted = prods.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
    final shopSorted = shops.values.toList()..sort((a, b) => b.s.compareTo(a.s));
    return {
      'sum': sum, 'done': done.length, 'avg': done.isEmpty ? 0 : (sum / done.length).round(),
      'work': orders.where((o) => o['status'] == 'in_work').length, 'rej': orders.where((o) => o['status'] == 'rejected' && o['shop_cancelled'] != true).length,
      'debt': debts.fold<num>(0, (a, o) => a + numOf(o.data['total'])),
      'prods': prodSorted.map((e) => (e.key, e.value)).toList(),
      'shops': shopSorted.map((e) => (e.name, e.s)).toList(),
      'doneList': done,
      'prodRows': prodSorted.map((e) => (e.key, qty[e.key]!, unit[e.key]!, e.value)).toList(),
      'shopRows': shopSorted.map((e) => (e.name, e.n, e.s)).toList(),
    };
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    Widget kpi(String t, String v, [Color? c]) => ZCard(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Muted(tr(t)), Bold(v, size: 19, color: c)]));
    Widget top(String title, List<(String, num)> arr) {
      final mx = arr.isEmpty ? 1 : arr.first.$2;
      return ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Bold(tr(title), size: 16),
        const Gap(6),
        if (arr.isEmpty) Muted(tr('Нет данных')),
        for (var i = 0; i < arr.length && i < 5; i++)
          Padding(padding: const EdgeInsets.symmetric(vertical: 5), child: Row(children: [
            SizedBox(width: 22, child: Muted('${i + 1}')),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [Expanded(child: Text(arr[i].$1, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13))), Bold('${fmt(arr[i].$2)} с', size: 13)]),
              const Gap(4),
              ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: (arr[i].$2 / (mx == 0 ? 1 : mx)).clamp(.04, 1).toDouble(), minHeight: 6, color: z.green, backgroundColor: z.soft)),
            ])),
          ])),
      ]));
    }
    return Scaffold(
      appBar: AppBar(title: Text(tr('Отчёт'))),
      body: Column(children: [
        Chips<int>(options: RP, value: per, onPick: (v) => setState(() { per = v; _k++; })),
        const Gap(8),
        Expanded(child: Loader<J>(
          cache: 'report',
          keyValue: _k,
          load: load,
          build: (context, r, reload) => pullList(onRefresh: reload, children: [
            GridView.count(crossAxisCount: 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 2.1, children: [
              kpi('Выручка', '${fmt(r['sum'])} с'), kpi('Доставлено', '${r['done']}'),
              kpi('Средний чек', '${fmt(r['avg'])} с'), kpi('В работе', '${r['work']}'),
              kpi('Долг магазинов', '${fmt(r['debt'])} с', z.red), kpi('Отказов', '${r['rej']}'),
            ]),
            const Gap(12),
            top('Лучшие товары', r['prods'] as List<(String, num)>),
            const Gap(12),
            top('Лучшие магазины', r['shops'] as List<(String, num)>),
            const Gap(10),
            Muted(tr('Считаются заказы, созданные за период. Выручка — по доставленным.'), align: TextAlign.center, size: 12),
            const Gap(6),
            const Gap(6),
            OutlinedButton.icon(
              onPressed: () async {
                try {
                  await shareReportXlsx(r, RP.firstWhere((p) => p.$1 == per).$2);
                } catch (e) {
                  toast('${tr('Не удалось сделать Excel')}: ${errText(e)}', bad: true);
                }
              },
              icon: const ZIcon(Icons.table_view_outlined),
              label: Text(tr('Скачать Excel')),
            ),
          ]),
        )),
      ]),
    );
  }
}

/// Категория товара: поле с подсказками. Вводите буквы — в списке остаются подходящие категории
/// (сначала те, что начинаются с введённого). Выбранная категория — та, что выбрана из списка.
class CategoryField extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;
  const CategoryField({super.key, required this.value, required this.onChanged});

  static String _n(String s) => s.toLowerCase().replaceAll('ё', 'е').trim();
  static String _name(J c) => tr('${c['name']}');

  @override
  Widget build(BuildContext context) {
    final cur = app.cats.firstWhere((c) => c['id'] == value, orElse: () => {});
    return Autocomplete<J>(
      initialValue: TextEditingValue(text: cur.isEmpty ? '' : _name(cur)),
      displayStringForOption: _name,
      optionsBuilder: (v) {
        final q = _n(v.text);
        if (q.isEmpty) return app.cats;
        final starts = app.cats.where((c) => _n(_name(c)).startsWith(q) || _n('${c['name']}').startsWith(q));
        final has = app.cats.where((c) => !starts.contains(c) && (_n(_name(c)).contains(q) || _n('${c['name']}').contains(q)));
        return [...starts, ...has];
      },
      onSelected: (c) {
        FocusManager.instance.primaryFocus?.unfocus();
        onChanged('${c['id']}');
      },
      fieldViewBuilder: (context, ctrl, focus, submit) => TextField(
        controller: ctrl,
        focusNode: focus,
        onChanged: (t) {
          // Текст изменили — категория не выбрана, пока не выберут из списка (или текст точно совпал с названием)
          final exact = app.cats.where((c) => _n(_name(c)) == _n(t) || _n('${c['name']}') == _n(t));
          onChanged(exact.length == 1 ? '${exact.first['id']}' : '');
        },
        onSubmitted: (_) => submit(),
        decoration: InputDecoration(
          hintText: tr('Начните вводить, например «мол»'),
          prefixIcon: const ZIcon(Icons.category_outlined),
          suffixIcon: value.isNotEmpty ? Icon(Icons.check_circle, color: zk(context).green) : null,
        ),
      ),
      optionsViewBuilder: (context, select, options) => Align(
        alignment: Alignment.topLeft,
        child: Material(
          elevation: 6,
          borderRadius: BorderRadius.circular(14),
          color: Theme.of(context).colorScheme.surfaceContainerHigh,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: 280, maxWidth: MediaQuery.of(context).size.width - 32),
            child: ListView(padding: const EdgeInsets.symmetric(vertical: 6), shrinkWrap: true, children: [
              for (final c in options) ListTile(dense: true, title: Text(_name(c), style: const TextStyle(fontWeight: FontWeight.w600)), onTap: () => select(c)),
            ]),
          ),
        ),
      ),
    );
  }
}
