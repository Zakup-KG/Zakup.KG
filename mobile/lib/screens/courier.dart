// Доставщик: только назначенные ему заказы, отметка доставки и оплаты, погашение долга.
import 'package:material_ui/material_ui.dart';

import '../core.dart';
import '../i18n.dart';
import '../state.dart';
import '../ui.dart';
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
    final counts = await Future.wait(CF.map((x) => app.count('orders', x.$3)));
    app.work = counts[0];
    final list = (await pb.collection('orders').getList(page: 1, perPage: 100, filter: CF.firstWhere((x) => x.$1 == f).$3, sort: f == 'work' ? 'delivery_date,created' : f == 'debt' ? 'delivered_at' : '-delivered_at', expand: 'shop,order_items_via_order')).items.map((r) => r.toJson()).toList();
    return (counts, list);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Заказы')), actions: const [BellButton()]),
        body: Column(children: [
          pendingBanner(context, 'courier', app.co),
          Expanded(child: Loader<(List<int>, List<J>)>(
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

class CourierOrderScreen extends StatelessWidget {
  final String id;
  const CourierOrderScreen(this.id, {super.key});

  void done(BuildContext context, J o, bool defer, Future<void> Function() reload) {
    final ask = defer && o['payment'] != 'defer';
    final text = '${shopOf(o)['name'] ?? ''}, ${fmt(numOf(o['total']))} с. ${defer ? '${ask ? tr('Магазин просит отсрочку.') : ''} ${tr(DEFER_TERMS)}' : tr('Деньги получены при доставке.')}';
    confirmSheet(context, '${tr('Заказ №')} ${orderNo(o['number'])} ${tr(defer ? 'доставлен в отсрочку?' : 'доставлен и оплачен?')}', text, tr(defer ? 'Да, в отсрочку' : 'Да, оплачено'), () async {
      final data = defer ? {'status': 'delivered', 'payment': 'defer'} : {'status': 'delivered', 'paid': true};
      final ok = await act(() => pb.collection('orders').update('${o['id']}', body: data), '${tr('Заказ №')} ${orderNo(o['number'])} ${tr(defer ? 'доставлен в отсрочку' : 'доставлен и оплачен')}');
      if (ok) {
        reload();
        app.refreshBadges();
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
        load: () async => (await pb.collection('orders').getOne(id, expand: ORDER_EXPAND)).toJson(),
        listen: [app.ordersTick],
        build: (context, o, reload) {
          final sh = shopOf(o), k = dayDiff(o['delivery_date']);
          Widget? bar;
          // Заказ «сразу»: доставщик отмечает, что получил деньги, или, если магазин попросил, отдаёт в отсрочку.
          if (o['status'] == 'in_work') {
            bar = o['payment'] == 'defer'
                ? FilledButton.icon(onPressed: () => done(context, o, true, reload), icon: const Icon(Icons.check), label: Text(tr('Доставлен, в отсрочку')))
                : Row(children: [
                    Expanded(child: OutlinedButton(onPressed: () => done(context, o, true, reload), child: Text(tr('В отсрочку')))),
                    const Gap(8),
                    Expanded(flex: 3, child: FilledButton.icon(onPressed: () => done(context, o, false, reload), icon: const Icon(Icons.check), label: Text(tr('Доставлен, оплачено')))),
                  ]);
          } else if (o['status'] == 'delivered' && o['paid'] != true && o['payment'] == 'defer') {
            bar = FilledButton.icon(onPressed: () => debtPaid(context, o, reload), icon: const Icon(Icons.account_balance_wallet_outlined), label: Text(tr('Долг погашен')));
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
              Bold(tr('Накладная'), size: 16),
              InvoiceCard(o),
            ])),
            bottomNavigationBar: bar == null ? null : SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 12), child: bar)),
          );
        },
      );
}
