// Доставщик: только назначенные ему заказы, отметка доставки и оплаты, погашение долга.
import 'package:material_ui/material_ui.dart';

import '../core.dart';
import '../i18n.dart';
import '../state.dart';
import '../ui.dart';
import 'docs.dart';
import 'home.dart';

// Долги — доставленные в отсрочку и ещё не погашенные: доставщик может отметить погашение, когда забирает деньги
const CF = [('work', 'В работе', "status = 'in_work'"), ('debt', 'Долги', "status = 'delivered' && paid = false"), ('done', 'Завершено', "status = 'delivered'")];

class CourierOrders extends StatefulWidget {
  const CourierOrders({super.key});
  @override
  State<CourierOrders> createState() => _CourierOrdersState();
}

class _CourierOrdersState extends State<CourierOrders> {
  String f = 'work';
  int _k = 0;

  Future<(List<int>, List<J>)> load() async {
    final (counts, lr) = await both(Future.wait(CF.map((x) => app.count('orders', x.$3))), pb.collection('orders').getList(page: 1, perPage: 100, filter: CF.firstWhere((x) => x.$1 == f).$3, sort: f == 'work' ? 'delivery_date,created' : f == 'debt' ? 'delivered_at' : '-delivered_at', expand: 'shop,order_items_via_order'));
    app.work = counts[0];
    final list = lr.items.map((r) => r.toJson()).toList();
    return (counts, list);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Заказы')), actions: [
          const BellButton(),
        ]),
        body: Column(children: [
          pendingBanner(context, 'courier', app.co),
          Expanded(child: Loader<(List<int>, List<J>)>(
            cache: 'courier-orders',
            keyValue: _k,
            load: load,
            listen: [tickOf('corders'), app.ordersTick],
            build: (context, d, reload) => Column(children: [
              Chips<String>(options: [for (final x in CF) (x.$1, x.$2)], value: f, counts: d.$1, onPick: (v) => setState(() { f = v; _k++; })),
              const Gap(8),
              Expanded(child: pullList(onRefresh: reload, children: [
                if (d.$2.isEmpty) EmptyBox(f == 'debt' ? Icons.account_balance_wallet_outlined : Icons.local_shipping_outlined, tr(f == 'work' ? 'Нет заказов в работе' : f == 'debt' ? 'Долгов нет' : 'Пока нет доставленных заказов')),
                ...spaced([
                  for (final o in d.$2)
                    ZCard(
                      padding: const EdgeInsets.all(14),
                      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => CourierOrderScreen('${o['id']}'))),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Row(children: [Expanded(child: Bold('${shopOf(o)['name'] ?? ''}', size: 16)), orderPill(o)]),
                        const Gap(2),
                        Muted('${shopOf(o)['address'] ?? ''}', size: 13),
                        const Gap(6),
                        Row(children: [
                          Expanded(child: Muted('№ ${orderNo(o['number'])}, ${tr(posWord(items(o).length))}${f == 'debt' && dueISO(o).isNotEmpty ? ', ${tr('срок')} ${dueText(o)}' : ''}', size: 12)),
                          Bold('${fmt(numOf(o['total']))} с'),
                        ]),
                      ]),
                    ),
                ], 10),
              ])),
            ]),
          )),
        ]),
      );
}

/// Сканировать QR магазина из списка: заказ находится по коду.
Future<void> scanAny(BuildContext context) async {
  final code = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => const ScanScreen()));
  if (code == null || !context.mounted) return;
  final id = orderIdFromCode(code);
  if (id == null) return toast(tr('Это не QR-код заказа Zakup.KG'), bad: true);
  try {
    final o = (await pb.collection('orders').getOne(id)).toJson();
    if (o['status'] != 'in_work') return toast('${tr('Заказ №')} ${orderNo(o['number'])}: ${tr(o['status'] == 'delivered' ? 'уже доставлен' : 'не в работе')}');
  } catch (e) {
    return toast(tr('Этого заказа нет среди ваших заказов'), bad: true);
  }
  if (context.mounted) Navigator.push(context, MaterialPageRoute(builder: (_) => CourierOrderScreen(id, scanned: true, secret: secretFromCode(code))));
}

class CourierOrderScreen extends StatefulWidget {
  final String id;
  final bool scanned; // открыт после сканирования QR: сразу спросить про оплату
  final String secret; // код доставки из QR магазина — сервер требует его при «Доставке по QR»
  const CourierOrderScreen(this.id, {super.key, this.scanned = false, this.secret = ''});
  @override
  State<CourierOrderScreen> createState() => _CourierOrderScreenState();
}

class _CourierOrderScreenState extends State<CourierOrderScreen> {
  String get id => widget.id;
  late bool askPay = widget.scanned;
  late String secret = widget.secret; // QR уже отсканирован: второй раз сканировать не нужно
  Map<String, (num, String)> refused = {}; // от чего магазин отказался: {id строки: (принято, причина)}

  /// Магазин взял не всё: отметить, сколько принято и почему
  Future<void> editRefused(BuildContext context, J o) async {
    final r = await Navigator.push<Map<String, (num, String)>>(context, MaterialPageRoute(builder: (_) => RefuseScreen(o, refused)));
    if (r != null && mounted) setState(() => refused = r);
  }

  /// QR верный: отметить доставку и оплату
  void payChoice(BuildContext context, J o, J order, Future<void> Function() reload) {
    if (o['payment'] == 'defer') return done(context, o, true, reload);
    sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle('${tr('QR подтверждён')}: ${tr('заказ №')} ${orderNo(o['number'])}'),
          Muted('${shopOf(o)['name'] ?? ''}, ${fmt(numOf(o['total']))} с', align: TextAlign.center),
          const Gap(14),
          FilledButton.icon(onPressed: () { Navigator.pop(c); done(context, o, false, reload); }, icon: const ZIcon(Icons.check), label: Text(tr('Доставлен, оплачено'))),
          const Gap(8),
          OutlinedButton(onPressed: () { Navigator.pop(c); done(context, o, true, reload); }, child: Text(tr('В отсрочку'))),
          const Gap(8),
          TextButton(onPressed: () { Navigator.pop(c); editRefused(context, order); }, child: Text(tr(refused.isEmpty ? 'Магазин взял не всё' : 'Изменить отказ'))),
        ]));
  }

  Future<void> scan(BuildContext context, J o, J order, Future<void> Function() reload) async {
    final code = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => ScanScreen(hint: '${shopOf(o)['name'] ?? ''}, ${tr('заказ №')} ${orderNo(o['number'])}')));
    if (code == null || !context.mounted) return;
    if (orderIdFromCode(code) == o['id']) {
      setState(() => secret = secretFromCode(code));
      return payChoice(context, o, order, reload);
    }
    toast(tr(orderIdFromCode(code) == null ? 'Это не QR-код заказа Zakup.KG' : 'Это QR-код другого заказа'), bad: true);
  }

  void done(BuildContext context, J o, bool defer, Future<void> Function() reload) {
    final ask = defer && o['payment'] != 'defer';
    final text = '${shopOf(o)['name'] ?? ''}, ${fmt(numOf(o['total']))} с. ${defer ? '${ask ? tr('Магазин просит отсрочку.') : ''} ${tr(deferTerms(deferDays(o)))}' : tr('Деньги получены при доставке.')}';
    confirmSheet(context, '${tr('Заказ №')} ${orderNo(o['number'])} ${tr(defer ? 'доставлен в отсрочку?' : 'доставлен и оплачен?')}', text, tr(defer ? 'Да, в отсрочку' : 'Да, оплачено'), () async {
      final data = <String, dynamic>{...(defer ? {'status': 'delivered', 'payment': 'defer'} : {'status': 'delivered', 'paid': true}), if (secret.isNotEmpty) 'delivery_code': secret,
        if (refused.isNotEmpty) 'refused': [for (final e in refused.entries) {'item': e.key, 'qty': e.value.$1, 'reason': e.value.$2}],
      };
      final ok = await act(() => pb.collection('orders').update('${o['id']}', body: data), '${tr('Заказ №')} ${orderNo(o['number'])} ${tr(defer ? 'доставлен в отсрочку' : 'доставлен и оплачен')}');
      if (ok) {
        refused = {}; // теперь это записано в самом заказе
        reload();
        app.refreshBadges();
      } else if (mounted) {
        setState(() => secret = ''); // код мог не подойти: дать отсканировать снова
      }
      return ok;
    });
  }

  void debtPaid(BuildContext context, J o, Future<void> Function() reload) {
    confirmSheet(context, '${tr('Долг по заказу №')} ${orderNo(o['number'])} ${tr('погашен?')}', '${shopOf(o)['name'] ?? ''}, ${fmt(numOf(o['total']))} с. ${tr('Деньги получены от магазина.')}', tr('Да, погашен'), () async {
      final ok = await act(() => pb.collection('orders').update('${o['id']}', body: {'paid': true}), '${tr('Долг по заказу №')} ${orderNo(o['number'])} ${tr('погашен')}');
      if (ok) reload();
      return ok;
    });
  }

  @override
  Widget build(BuildContext context) => Loader<J>(
        cache: 'order:${widget.id}',
        load: () async => (await pb.collection('orders').getOne(id, expand: ORDER_EXPAND)).toJson(),
        listen: [app.ordersTick],
        build: (context, order, reload) {
          final o = order['status'] == 'in_work' ? withRefused(order, refused) : order;
          final sh = shopOf(o), k = dayDiff(o['delivery_date']);
          Widget? bar;
          // Заказ «сразу»: доставщик отмечает, что получил деньги, или, если магазин попросил, отдаёт в отсрочку.
          if (o['status'] == 'in_work' && askPay) {
            askPay = false;
            WidgetsBinding.instance.addPostFrameCallback((_) { if (context.mounted) payChoice(context, o, order, reload); });
          }
          if (o['status'] == 'in_work' && app.flag('qr_delivery') && secret.isEmpty) {
            // Доставка по QR: доставщик сканирует код в приложении магазина, затем отмечает оплату.
            bar = FilledButton.icon(onPressed: () => scan(context, o, order, reload), icon: const ZIcon(Icons.qr_code_scanner), label: Text(tr('Подтвердить доставку по QR')));
          } else if (o['status'] == 'in_work') {
            bar = o['payment'] == 'defer'
                ? FilledButton.icon(onPressed: () => done(context, o, true, reload), icon: const ZIcon(Icons.check), label: Text(tr('Доставлен, в отсрочку')))
                : Row(children: [
                    OutlinedButton(onPressed: () => done(context, o, true, reload), child: Text(tr('В отсрочку'))),
                    const Gap(8),
                    Expanded(child: FilledButton.icon(onPressed: () => done(context, o, false, reload), icon: const ZIcon(Icons.check), label: FittedBox(child: Text(tr('Доставлен, оплачено'))))),
                  ]);
          } else if (o['status'] == 'delivered' && o['paid'] != true && o['payment'] == 'defer') {
            bar = FilledButton.icon(onPressed: () => debtPaid(context, o, reload), icon: const ZIcon(Icons.account_balance_wallet_outlined), label: Text(tr('Долг погашен')));
          }
          return Scaffold(
            appBar: AppBar(title: Text('${tr('Заказ №')} ${orderNo(o['number'])}'), actions: [Padding(padding: const EdgeInsets.only(right: 12), child: Center(child: orderPill(o)))]),
            body: pullList(onRefresh: reload, children: spaced([
              ZCard(child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Bold('${sh['name'] ?? ''}', size: 18), Muted('${sh['address'] ?? ''}', size: 13)])),
                CallButtons(sh['phone']),
              ])),
              o['status'] == 'delivered'
                  ? InfoLine(Icons.check, '${tr('Доставлено')} ${dmy(o['delivered_at'])} ${tr('в')} ${hm(o['delivered_at'])}', kind: 'grey')
                  : InfoLine(Icons.event_outlined, '${tr('Поставка')} ${dayWord(k).isNotEmpty ? '${tr(dayWord(k))}, ' : ''}${dmy(o['delivery_date'])}'),
              OrderItemsCard(o),
              if (o['status'] == 'in_work')
                OutlinedButton.icon(onPressed: () => editRefused(context, order), icon: const ZIcon(Icons.remove_shopping_cart_outlined), label: Text(tr(refused.isEmpty ? 'Магазин взял не всё' : 'Изменить отказ'))),
              Bold(tr('Накладная'), size: 16),
              InvoiceBlock(o),
            ])),
            bottomNavigationBar: bar == null ? null : SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: bar)),
          );
        },
      );
}

/// Магазин взял не всё: сколько принято по каждой строке и почему не взяли остальное. Ничего не отправляет —
/// возвращает отметки, они уйдут на сервер вместе с «доставлен».
class RefuseScreen extends StatefulWidget {
  final J order;
  final Map<String, (num, String)> refused;
  const RefuseScreen(this.order, this.refused, {super.key});
  @override
  State<RefuseScreen> createState() => _RefuseScreenState();
}

class _RefuseScreenState extends State<RefuseScreen> {
  late final list = items(widget.order);
  late final qty = {for (final l in list) '${l['id']}': widget.refused['${l['id']}']?.$1 ?? numOf(l['qty'])};
  late final reason = {for (final e in widget.refused.entries) e.key: e.value.$2};
  late final text = {for (final l in list) '${l['id']}': TextEditingController(text: _s(qty['${l['id']}']!))};

  static String _s(num n) => n == n.roundToDouble() ? '${n.round()}' : '$n'.replaceAll('.', ',');

  @override
  void dispose() {
    for (final c in text.values) {
      c.dispose();
    }
    super.dispose();
  }

  void put(String id, num max, num v, {bool typed = false}) => setState(() {
        qty[id] = round3(v.clamp(0, max));
        if (!typed || v > max) text[id]!.text = _s(qty[id]!);
      });

  void save() {
    final r = <String, (num, String)>{};
    for (final l in list) {
      final id = '${l['id']}';
      if (qty[id]! >= numOf(l['qty'])) continue;
      final why = reason[id];
      if (why == null) return toast('${tr('Укажите причину')}: ${l['name']}', bad: true);
      r[id] = (qty[id]!, why);
    }
    if (qty.values.every((q) => q <= 0)) return toast(tr('Если магазин не берёт ничего, позвоните в поддержку Zakup.KG'), bad: true);
    Navigator.pop(context, r);
  }

  Widget line(BuildContext context, J l) {
    final z = zk(context), id = '${l['id']}', max = numOf(l['qty']), q = qty[id]!, kg = l['unit'] == 'кг';
    return ZCard(
      padding: const EdgeInsets.all(14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Bold('${l['name']}${'${l['volume_text'] ?? ''}'.isNotEmpty ? ', ${l['volume_text']}' : ''}', size: 15),
        Muted('${tr('Заказано')} ${tr(qtyText(l))} × ${fmt(numOf(l['price']))} с', size: 12),
        const Gap(8),
        Row(children: [
          Expanded(child: Text(tr('Принято'), style: const TextStyle(fontWeight: FontWeight.w700))),
          IconButton.outlined(tooltip: tr('Меньше'), onPressed: q > 0 ? () => put(id, max, q - 1) : null, icon: const ZIcon(Icons.remove)),
          SizedBox(
            width: 84,
            child: TextField(
              controller: text[id],
              textAlign: TextAlign.center,
              keyboardType: TextInputType.numberWithOptions(decimal: kg),
              decoration: InputDecoration(isDense: true, suffixText: tr('${l['unit'] ?? ''}')),
              onChanged: (s) {
                final v = num.tryParse(s.trim().replaceAll(',', '.')) ?? 0;
                put(id, max, kg ? v : v.floor(), typed: true);
              },
              onEditingComplete: () { put(id, max, qty[id]!); FocusScope.of(context).unfocus(); },
            ),
          ),
          IconButton.outlined(tooltip: tr('Больше'), onPressed: q < max ? () => put(id, max, q + 1) : null, icon: const ZIcon(Icons.add)),
        ]),
        if (q < max) ...[
          const Gap(8),
          Text('${tr('Не принято')} ${tr(qtyText({...l, 'qty': round3(max - q)}))}. ${tr('Почему?')}', style: TextStyle(color: z.red, fontWeight: FontWeight.w700, fontSize: 13)),
          const Gap(6),
          Wrap(spacing: 8, runSpacing: 4, children: [
            for (final r in REFUSE.entries) ChoiceChip(label: Text(tr(r.value)), selected: reason[id] == r.key, onSelected: (_) => setState(() => reason[id] = r.key)),
          ]),
        ],
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final sum = list.fold<num>(0, (a, l) => a + numOf(l['price']) * qty['${l['id']}']!);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Магазин взял не всё'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: spaced([
        Muted(tr('Укажите, сколько магазин принял. Остальное вернётся поставщику, сумма пересчитается.'), size: 13),
        for (final l in list) line(context, l),
      ])),
      bottomNavigationBar: SafeArea(child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [Expanded(child: Bold(tr('Итого'))), Bold('${fmt(sum)} с', size: 18)]),
          const Gap(8),
          FilledButton(onPressed: save, child: Text(tr('Готово'))),
        ]),
      )),
    );
  }
}
