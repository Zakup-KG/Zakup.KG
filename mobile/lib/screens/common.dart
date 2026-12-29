// Общие экраны для всех ролей: профиль, уведомления, долги, накладные, поддержка, настройки.
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core.dart';
import '../i18n.dart';
import '../main.dart' show themeN;
import '../state.dart';
import '../ui.dart';
import 'auth.dart';
import 'courier.dart';
import 'docs.dart';
import 'home.dart';
import 'shop.dart';
import 'supplier.dart';

const SUPPORT_PHONE = '+996500991620';

void openOrderById(BuildContext context, String id) {
  final Widget page = switch (app.role) { 'supplier' => SupplierOrderScreen(id), 'shop' => ShopOrderScreen(id), _ => CourierOrderScreen(id) };
  Navigator.push(context, MaterialPageRoute(builder: (_) => page));
}

void push(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute(builder: (_) => page));

// ---------- Профиль ----------
const ROLE = {'shop': 'Магазин', 'supplier': 'Поставщик', 'courier': 'Доставщик'};

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  Future<({int inv, num debt, J? req})> load() async {
    final courier = app.role == 'courier';
    // Запросы идут одновременно: через интернет каждый занимает около секунды
    final invF = app.count('orders', "status = 'in_work' || status = 'delivered'");
    if (courier) return (inv: await invF, debt: 0, req: null);
    final (inv, debts, req) = await all3(
      invF,
      pb.collection('orders').getFullList(filter: "status = 'delivered' && paid = false", fields: 'total'),
      pb.collection('profile_change_requests').getList(page: 1, perPage: 1, sort: '-created'),
    );
    return (inv: inv, debt: debts.fold<num>(0, (a, o) => a + numOf(o.data['total'])), req: req.items.isEmpty ? null : req.items.first.toJson());
  }

  Future<void> pickAvatar(BuildContext context) async {
    final f = await ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 800, imageQuality: 85);
    if (f == null) return;
    final bytes = await f.readAsBytes();
    if (app.role == 'courier') {
      await act(() async { app.me = (await pb.collection('users').update(app.uid, files: [http.MultipartFile.fromBytes('avatar', bytes, filename: f.name)])).toJson(); }, tr('Фото обновлено'));
    } else {
      await act(() async { app.co = (await pb.collection('companies').update('${app.co!['id']}', files: [http.MultipartFile.fromBytes('logo', bytes, filename: f.name)])).toJson(); }, tr('Логотип обновлён'));
    }
    app.refresh();
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Профиль')), actions: const [BellButton()]),
      body: ListenableBuilder(
        listenable: app,
        builder: (context, _) {
          final courier = app.role == 'courier', co = app.co ?? {}, me = app.me ?? {};
          final av = courier ? fileURL(me, '${me['avatar'] ?? ''}', thumb: '100x100') : fileURL(co, '${co['logo'] ?? ''}', thumb: '100x100');
          return Loader<({int inv, num debt, J? req})>(
            cache: 'profile',
            load: load,
            listen: [tickOf('profile'), app.ordersTick],
            build: (context, d, reload) => pullList(onRefresh: reload, children: [
              pendingBanner(context, app.role!, app.co, top: 0, side: 0),
              Row(children: [
                GestureDetector(onTap: () => pickAvatar(context).then((_) => reload()), child: Stack(children: [
                  Avatar('${courier ? me['name'] : co['name']}', url: av, size: 64),
                  Positioned(right: 0, bottom: 0, child: CircleAvatar(radius: 11, backgroundColor: z.green, child: const ZIcon(Icons.edit, size: 13, color: Colors.white))),
                ])),
                const Gap(14),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Bold('${courier ? me['name'] : co['name']}', size: 20),
                  Muted(tr(ROLE[app.role] ?? '') + (courier ? ', ${co['name'] ?? ''}' : '${co['city'] ?? ''}'.isNotEmpty ? ', ${co['city']}' : ''), size: 14),
                ])),
              ]),
              const Gap(16),
              ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [
                  Expanded(child: Bold(tr(courier ? 'Данные' : 'Реквизиты'), size: 16)),
                  if (d.req?['status'] == 'new') const Pill('На проверке', 'amber'),
                  if (d.req?['status'] == 'rejected' && DateTime.now().difference(toDate(d.req!['updated']) ?? DateTime(2000)).inDays < 7) const Pill('Изменения отклонены', 'out'),
                  if (!courier) IconButton(tooltip: tr('Редактировать данные'), icon: const ZIcon(Icons.edit_outlined, size: 20), onPressed: () => editData(context, d.req, reload)),
                ]),
                if (!courier) KV(tr('ИНН'), '${co['inn'] ?? ''}'),
                KV(tr(courier ? 'Поставщик' : app.role == 'shop' ? 'Адрес магазина' : 'Адрес склада'), '${courier ? co['name'] ?? '' : co['address'] ?? ''}'),
                KV(tr('Телефон'), fmtPhone(courier || '${co['phone'] ?? ''}'.isEmpty ? me['phone'] : co['phone'])),
              ])),
              const Gap(14),
              ZCard(padding: EdgeInsets.zero, child: Column(children: [
                _li(context, Icons.support_agent, 'Поддержка', () => supportSheet(context)),
                if (!courier) _li(context, Icons.account_balance_wallet_outlined, 'Долги', () => push(context, const DebtsScreen()), trail: d.debt > 0 ? '${fmt(d.debt)} с' : null),
                if (app.role == 'supplier') _li(context, Icons.event_outlined, 'Срок отсрочки', () => editDeferDays(context, reload), trail: '${supDeferDays(co)} ${tr('дн.')}'),
                if (app.role == 'supplier') _li(context, Icons.bar_chart, 'Отчёт', () => push(context, const ReportScreen())),
                _li(context, Icons.picture_as_pdf_outlined, 'Накладные', () => push(context, const InvoicesScreen()), trail: d.inv > 0 ? '${d.inv}' : null),
                _li(context, Icons.settings_outlined, 'Настройки', () => push(context, const SettingsScreen())),
                _li(context, Icons.description_outlined, 'Документы', () => push(context, const DocsScreen())),
              ])),
              const Gap(14),
              ZCard(padding: EdgeInsets.zero, child: ListTile(
                leading: ZIcon(Icons.logout, color: z.red),
                title: Text(tr('Выйти'), style: TextStyle(color: z.red, fontWeight: FontWeight.w700)),
                onTap: () => confirmSheet(context, tr('Выйти из аккаунта?'), '', tr('Выйти'), () async { app.logout(); return true; }, danger: true),
              )),
            ]),
          );
        },
      ),
    );
  }

  Widget _li(BuildContext c, IconData i, String t, VoidCallback onTap, {String? trail}) => ListTile(
        leading: ZIcon(i, color: zk(c).green),
        title: Text(tr(t), style: const TextStyle(fontWeight: FontWeight.w700)),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [if (trail != null) Muted(trail, size: 14), const ZIcon(Icons.chevron_right)]),
        onTap: onTap,
      );
}

// Изменение данных компании: заявка, её одобряет Zakup.KG. Если заявку новой компании отклонили — та же форма с причиной,
// и компания снова уходит на проверку. Менять что-то не обязательно: например, по прошлой заявке не дозвонились.
const EDIT_F = [('name', 'Название'), ('inn', 'ИНН'), ('address', 'Адрес'), ('phone', 'Телефон')];
// Срок отсрочки поставщика: меняет сам, действует для новых заказов.
void editDeferDays(BuildContext context, VoidCallback done) {
  final days = TextEditingController(text: '${supDeferDays(app.co)}');
  sheet(context, (c) {
    String? err;
    var busy = false;
    return StatefulBuilder(builder: (c, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(tr('Срок отсрочки')),
          Muted(tr('Сколько дней магазин может не платить после доставки. Новый срок действует для новых заказов.'), align: TextAlign.center),
          const Gap(12),
          TextField(controller: days, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(2)], decoration: InputDecoration(prefixIcon: const ZIcon(Icons.event_outlined), suffixText: tr('дн.'), hintText: tr('Дней'))),
          if (err != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err!, style: TextStyle(color: zk(c).red, fontWeight: FontWeight.w700))),
          const Gap(12),
          FilledButton(
            onPressed: busy ? null : () async {
              final n = int.tryParse(days.text) ?? 0;
              if (n < 1 || n > 90) return set(() => err = tr('От 1 до 90 дней'));
              set(() => busy = true);
              final ok = await act(() async { app.co = (await pb.collection('companies').update('${app.co!['id']}', body: {'payment_defer_days': n})).toJson(); }, tr('Сохранено'));
              if (ok && c.mounted) { Navigator.pop(c); done(); } else { set(() => busy = false); }
            },
            child: Text(tr('Сохранить')),
          ),
          const Gap(8),
          OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Отмена'))),
        ]));
  });
}

/// Полоса сверху: компания на проверке или заявка отклонена (тогда — причина и кнопка «Исправить и отправить снова»).
Widget pendingBanner(BuildContext context, String role, J? co, {double top = 12, double side = 16}) {
  final z = zk(context);
  if (co?['status'] == 'rejected') {
    final why = '${co!['block_reason'] ?? ''}';
    return Padding(
      padding: EdgeInsets.fromLTRB(side, top, side, 10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(color: z.redBg, borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(tr('Заявка отклонена'), style: TextStyle(color: z.red, fontWeight: FontWeight.w800)),
          if (why.isNotEmpty) ...[const Gap(4), Text(why, maxLines: 4, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600))],
          if (role != 'courier') ...[const Gap(10), OutlinedButton(onPressed: () => editData(context, null, () {}), child: Text(tr('Исправить и отправить снова')))],
        ]),
      ),
    );
  }
  if (co?['status'] != 'pending') return const SizedBox.shrink();
  final t = role == 'shop'
      ? 'Компания на проверке Zakup.KG. Каталог и заказы откроются после проверки.'
      : role == 'supplier'
          ? 'Компания на проверке Zakup.KG. Товары и заказы откроются после проверки.'
          : 'Компания поставщика на проверке Zakup.KG.';
  return Padding(padding: EdgeInsets.fromLTRB(side, top, side, 10), child: InfoLine(Icons.help_outline, tr(t), kind: 'amber'));
}

/// Повторная заявка после отказа. Ответ мог не дойти, или Zakup.KG уже решил иначе: показываем то, что на сервере.
Future<bool> _reapply(Map<String, String> v) async {
  final ok = await act(() => pb.send<dynamic>('/api/zakup/company/reapply', method: 'POST', body: v), tr('Заявка отправлена. Zakup.KG проверит компанию'));
  try {
    app.co = (await pb.collection('companies').getOne('${app.co!['id']}')).toJson();
    app.refresh();
    return app.co!['status'] != 'rejected';
  } catch (_) {
    return ok;
  }
}

void editData(BuildContext context, J? r, VoidCallback done) {
  final co = app.co!, again = co['status'] == 'rejected';
  if (!again && r != null && r['status'] == 'new') {
    final ch = (r['changes'] as Map?) ?? {};
    sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(tr('Изменения на проверке')),
          for (final k in ch.keys)
            Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Muted(tr(EDIT_F.firstWhere((f) => f.$1 == k, orElse: () => (k, k)).$2), size: 12),
              Text(k == 'phone' ? fmtPhone(ch[k]['old']) : '${ch[k]['old']}', style: const TextStyle(decoration: TextDecoration.lineThrough)),
              Bold(k == 'phone' ? fmtPhone(ch[k]['new']) : '${ch[k]['new']}'),
            ])),
          const Gap(8),
          Muted(tr('Zakup.KG проверит изменения и обновит данные.'), align: TextAlign.center),
          const Gap(12),
          OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Закрыть'))),
        ]));
    return;
  }
  final cur = {'name': '${co['name'] ?? ''}', 'inn': '${co['inn'] ?? ''}', 'address': '${co['address'] ?? ''}', 'phone': fullPhone(ph9('${co['phone'] ?? ''}'.isEmpty ? app.me!['phone'] : co['phone']))};
  final name = TextEditingController(text: cur['name']), inn = TextEditingController(text: cur['inn']), addr = TextEditingController(text: cur['address']), phone = TextEditingController(text: maskPhone(ph9(cur['phone'])));
  final why = '${again ? co['block_reason'] ?? '' : r != null && r['status'] == 'rejected' ? r['reject_reason'] ?? '' : ''}';
  sheet(context, (c) {
    String? err;
    var busy = false;
    return StatefulBuilder(builder: (c, set) {
      Map<String, String> vals() => {'name': name.text.trim(), 'inn': digits(inn), 'address': addr.text.trim(), 'phone': fullPhone(digits(phone))};
      Map<String, Map<String, String>> diff() {
        final v = vals();
        return {for (final f in EDIT_F) if (v[f.$1] != cur[f.$1]) f.$1: {'old': cur[f.$1]!, 'new': v[f.$1]!}};
      }
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SheetTitle(tr(again ? 'Исправить заявку' : 'Редактировать данные')),
        if (why.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 10), child: InfoLine(Icons.close, '${again ? tr('Причина:') : '${tr('Прошлый запрос отклонён')}:'} $why', kind: 'red')),
        TextField(controller: name, onChanged: (_) => set(() {}), decoration: InputDecoration(prefixIcon: const ZIcon(Icons.storefront_outlined), hintText: tr('Название'))),
        const Gap(10),
        TextField(controller: inn, onChanged: (_) => set(() {}), keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(14)], decoration: InputDecoration(prefixIcon: const ZIcon(Icons.badge_outlined), hintText: tr('ИНН / ПИН (14 цифр)'))),
        const Gap(10),
        TextField(controller: addr, onChanged: (_) => set(() {}), decoration: InputDecoration(prefixIcon: const ZIcon(Icons.place_outlined), hintText: tr('Адрес'))),
        const Gap(10),
        TextField(controller: phone, onChanged: (_) => set(() {}), keyboardType: TextInputType.phone, inputFormatters: [PhoneMask()], decoration: InputDecoration(prefixIcon: const ZIcon(Icons.phone_outlined), prefixText: '+996 ', hintText: tr('Номер телефона'))),
        if (err != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err!, style: TextStyle(color: zk(c).red, fontWeight: FontWeight.w700))),
        const Gap(12),
        FilledButton(
          onPressed: busy || (!again && diff().isEmpty) ? null : () async {
            final v = vals(), bad = <String>[];
            if (v['name']!.length < 2) bad.add('название');
            if (v['inn']!.length != 14) bad.add('ИНН из 14 цифр');
            if (v['address']!.length < 5) bad.add('адрес');
            if (ph9(v['phone']).length != 9) bad.add('номер из 9 цифр');
            if (bad.isNotEmpty) return set(() => err = '${tr('Проверьте')}: ${bad.map(tr).join(', ')}');
            set(() => busy = true);
            final ok = again ? await _reapply(v) : await act(() => pb.collection('profile_change_requests').create(body: {'company': co['id'], 'requested_by': app.uid, 'changes': diff()}), tr('Изменения отправлены на проверку'));
            if (ok && c.mounted) { Navigator.pop(c); done(); } else { set(() => busy = false); }
          },
          child: Text(tr(again ? 'Отправить снова' : 'Отправить на проверку')),
        ),
        const Gap(8),
        OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Отмена'))),
      ]);
    });
  });
}

// ---------- Поддержка ----------
/// WhatsApp и звонок: в окне поддержки и на входе, если вход закрыт.
List<Widget> supportLinks() {
  final d = ph9(SUPPORT_PHONE);
  return [
    OutlinedButton.icon(onPressed: () => launchUrl(Uri.parse('https://wa.me/996$d?text=${Uri.encodeComponent('Здравствуйте! Вопрос по Zakup.KG')}'), mode: LaunchMode.externalApplication), icon: const ZIcon(Icons.chat), label: Text(tr('Написать в WhatsApp'))),
    const Gap(8),
    OutlinedButton.icon(onPressed: () => launchUrl(Uri.parse('tel:+996$d')), icon: const ZIcon(Icons.call), label: Text('${tr('Позвонить')} ${fmtPhone(SUPPORT_PHONE)}')),
  ];
}

void supportSheet(BuildContext context) {
  sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SheetTitle(tr('Служба поддержки')),
        Muted(tr('Ежедневно с 9:00 до 21:00'), align: TextAlign.center),
        const Gap(14),
        FilledButton.icon(onPressed: () { Navigator.pop(c); push(context, const SupportScreen()); }, icon: const ZIcon(Icons.chat_bubble_outline), label: Text(tr('Написать в чат поддержки'))),
        const Gap(8),
        ...supportLinks(),
        const Gap(8),
        OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Закрыть'))),
      ]));
}

class SupportScreen extends StatefulWidget {
  const SupportScreen({super.key});
  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  final text = TextEditingController();
  List<J> tickets = [];
  bool busy = false;

  Future<(List<J>, List<J>)> load() async {
    final (tr0, mr0) = await both(pb.collection('support_tickets').getFullList(filter: "kind = 'question'", sort: 'created'), pb.collection('ticket_messages').getFullList(sort: 'created'));
    final ts = tr0.map((r) => r.toJson()).toList();
    final ms = mr0.map((r) => r.toJson()).toList();
    tickets = ts;
    final unread = ms.where((m) => fromSupport(m) && m['read'] != true).toList();
    if (unread.isNotEmpty) {
      final b = pb.createBatch();
      for (final m in unread) {
        b.collection('ticket_messages').update('${m['id']}', body: {'read': true});
      }
      b.send().then((_) {}, onError: (_) {});
    }
    return (ts, ms);
  }

  Future<void> send(Future<void> Function() reload) async {
    final t = text.text.trim();
    if (t.isEmpty) return;
    setState(() => busy = true);
    final ok = await act(() async {
      J? open;
      for (final x in tickets) {
        if (x['status'] == 'open') open = x;
      }
      final tid = open?['id'] ?? (await pb.collection('support_tickets').create(body: {'kind': 'question', 'user': app.uid, 'subject': t.length > 60 ? '${t.substring(0, 58)}…' : t})).id;
      await pb.collection('ticket_messages').create(body: {'ticket': tid, 'user': app.uid, 'text': t});
    });
    setState(() => busy = false);
    if (ok) {
      text.clear();
      reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Поддержка'))),
      body: Loader<(List<J>, List<J>)>(
        cache: 'support',
        load: load,
        listen: [app.supportTick],
        build: (context, d, reload) {
          final (ts, ms) = d;
          final children = <Widget>[];
          if (ts.isEmpty) children.add(Center(child: Muted(tr('Ежедневно с 9:00 до 21:00. Опишите вопрос, мы ответим здесь.'), align: TextAlign.center)));
          for (var i = 0; i < ts.length; i++) {
            final t = ts[i];
            children.add(Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Center(child: Muted('${tr('Обращение №')} ${i + 1}: ${t['subject']}', size: 12))));
            for (final m in ms.where((m) => m['ticket'] == t['id'])) {
              final mine = !fromSupport(m);
              children.add(Align(
                alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  margin: const EdgeInsets.symmetric(vertical: 3),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  constraints: const BoxConstraints(maxWidth: 300),
                  decoration: BoxDecoration(color: mine ? z.green : z.card, borderRadius: BorderRadius.circular(14), border: mine ? null : Border.all(color: z.line)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${m['text']}', style: TextStyle(color: mine ? Colors.white : z.text)),
                    Text('${mine ? '' : '${tr('Поддержка')}, '}${tr(ago(m['created']))}', style: TextStyle(fontSize: 11, color: mine ? Colors.white70 : z.muted)),
                  ]),
                ),
              ));
            }
            if (t['status'] == 'closed') children.add(Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Center(child: Muted(tr('Обращение закрыто'), size: 12))));
          }
          return Column(children: [
            Expanded(child: ListView(reverse: true, padding: const EdgeInsets.all(16), children: [Column(children: children)])),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
                child: Row(children: [
                  Expanded(child: TextField(controller: text, minLines: 1, maxLines: 4, decoration: InputDecoration(hintText: tr(ts.any((t) => t['status'] == 'open') ? 'Сообщение' : 'Опишите вопрос')))),
                  const SizedBox(width: 8),
                  IconButton.filled(onPressed: busy ? null : () => send(reload), icon: const ZIcon(Icons.send)),
                ]),
              ),
            ),
          ]);
        },
      ),
    );
  }
}

// ---------- Уведомления ----------
const N_IC = {'new_order': Icons.receipt_long_outlined, 'accepted': Icons.check, 'rejected': Icons.close, 'delivered': Icons.local_shipping_outlined, 'assigned': Icons.local_shipping_outlined, 'payment': Icons.account_balance_wallet_outlined, 'new_product': Icons.auto_awesome_outlined, 'broadcast': Icons.notifications_none};

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Loader<List<J>>(
      cache: 'notifications',
      load: () async => (await pb.collection('notifications').getList(page: 1, perPage: 60, sort: '-created', expand: 'from_company')).items.map((r) => r.toJson()).toList(),
      listen: [app.notifTick],
      build: (context, list, reload) => Scaffold(
        appBar: AppBar(title: Text(tr('Уведомления')), actions: [
          TextButton(
            onPressed: list.any((n) => n['read'] != true) ? () async {
              final unread = list.where((n) => n['read'] != true).toList();
              for (var i = 0; i < unread.length; i += 50) {
                final b = pb.createBatch();
                for (final n in unread.skip(i).take(50)) {
                  b.collection('notifications').update('${n['id']}', body: {'read': true});
                }
                if (!await act(() => b.send())) break;
              }
              toast(tr('Все уведомления прочитаны'));
              reload();
              app.refreshBadges();
            } : null,
            child: Text(tr('Прочитать все')),
          ),
        ]),
        body: list.isEmpty
            ? EmptyBox(Icons.notifications_none, tr('Уведомлений пока нет'))
            : pullList(onRefresh: reload, children: spaced([
                for (final n in list)
                  ZCard(
                    padding: const EdgeInsets.all(14),
                    border: n['read'] == true ? null : z.green.withValues(alpha: .4),
                    onTap: () async {
                      if (n['read'] != true) await act(() => pb.collection('notifications').update('${n['id']}', body: {'read': true}));
                      app.refreshBadges();
                      if (!context.mounted) return;
                      if ('${n['order'] ?? ''}'.isNotEmpty) {
                        openOrderById(context, '${n['order']}');
                      } else {
                        reload();
                      }
                    },
                    child: Row(children: [
                      CircleAvatar(backgroundColor: n['read'] == true ? z.soft : z.greenBg, child: ZIcon(N_IC[n['kind']] ?? Icons.notifications_none, color: n['read'] == true ? z.muted : z.green, size: 20)),
                      const Gap(12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${n['text']}', style: TextStyle(fontWeight: n['read'] == true ? FontWeight.w500 : FontWeight.w800, fontSize: 14)),
                        Muted('${ex(n, 'from_company')['name'] != null ? '${ex(n, 'from_company')['name']}, ' : n['kind'] == 'broadcast' ? 'Zakup.KG, ' : ''}${tr(ago(n['created']))}', size: 12),
                      ])),
                      if (n['read'] != true) CircleAvatar(radius: 4, backgroundColor: z.green),
                    ]),
                  ),
              ], 10)),
      ),
    );
  }
}

// ---------- Долги ----------
class DebtsScreen extends StatelessWidget {
  const DebtsScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final z = zk(context), shop = app.role == 'shop';
    return Scaffold(
      appBar: AppBar(title: Text(tr('Долги'))),
      body: Loader<List<J>>(
        cache: 'debts',
        load: () async => (await pb.collection('orders').getFullList(filter: "status = 'delivered' && paid = false", sort: 'delivered_at', expand: 'shop,supplier')).map((r) => r.toJson()).toList(),
        listen: [app.ordersTick],
        build: (context, list, reload) {
          final g = <String, ({String name, List<J> list})>{};
          for (final o in list) {
            final c = shop ? supOf(o) : shopOf(o);
            g.putIfAbsent('${c['id'] ?? '?'}', () => (name: '${c['name'] ?? '—'}', list: [])).list.add(o);
          }
          num sumOf(List<J> l) => l.fold<num>(0, (a, o) => a + numOf(o['total']));
          final gs = g.values.toList()..sort((a, b) => sumOf(b.list).compareTo(sumOf(a.list)));
          return pullList(onRefresh: reload, children: [
            ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Muted(tr(shop ? 'Вы должны' : 'Вам должны'), size: 14), Bold('${fmt(sumOf(list))} с', size: 26)])),
            const Gap(12),
            if (gs.isEmpty) EmptyBox(Icons.account_balance_wallet_outlined, tr('Долгов нет')),
            for (final x in gs) ...[
              ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [Expanded(child: Bold(x.name, size: 16)), Bold('${fmt(sumOf(x.list))} с', color: z.red)]),
                for (final o in x.list) ...[
                  const Divider(height: 18),
                  InkWell(
                    onTap: () => openOrderById(context, '${o['id']}'),
                    child: Row(children: [
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Bold('№ ${orderNo(o['number'])}', size: 14),
                        Muted('${tr('доставлен')} ${dmy(o['delivered_at'])}${dueISO(o).isEmpty ? ', ${tr('не оплачен')}' : ''}', size: 12),
                        if (dueISO(o).isNotEmpty) Text('${tr('Срок оплаты')} ${dueText(o)}', style: TextStyle(fontSize: 12, color: overdueDays(o) > 0 ? z.red : z.muted, fontWeight: overdueDays(o) > 0 ? FontWeight.w800 : FontWeight.w500)),
                      ])),
                      Bold('${fmt(numOf(o['total']))} с', size: 14),
                      if (app.role == 'supplier')
                        TextButton(
                          onPressed: () => confirmSheet(context, '${tr('Долг по заказу №')} ${orderNo(o['number'])} ${tr('погашен?')}', '${x.name}, ${fmt(numOf(o['total']))} с', tr('Да, погашен'), () async {
                            final ok = await act(() => pb.collection('orders').update('${o['id']}', body: {'paid': true}), tr('Долг погашен'));
                            if (ok) reload();
                            return ok;
                          }),
                          child: Text(tr('Долг погашен')),
                        ),
                    ]),
                  ),
                ],
              ])),
              const Gap(12),
            ],
          ]);
        },
      ),
    );
  }
}

// ---------- Накладные ----------
class InvoicesScreen extends StatelessWidget {
  const InvoicesScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Scaffold(
      appBar: AppBar(title: Text(tr('Накладные'))),
      body: Loader<List<J>>(
        cache: 'invoices',
        load: () async => (await pb.collection('orders').getList(page: 1, perPage: 100, filter: "status = 'in_work' || status = 'delivered'", sort: '-number', expand: 'shop,supplier')).items.map((r) => r.toJson()).toList(),
        listen: [app.ordersTick],
        build: (context, list, reload) => list.isEmpty
            ? EmptyBox(Icons.picture_as_pdf_outlined, tr('Накладных пока нет'))
            : pullList(onRefresh: reload, children: spaced([
                for (final o in list)
                  ZCard(
                    padding: const EdgeInsets.all(12),
                    onTap: () => push(context, InvoiceScreen('${o['id']}')),
                    child: Row(children: [
                      Container(width: 46, height: 46, decoration: BoxDecoration(color: z.greenBg, borderRadius: BorderRadius.circular(12)), child: ZIcon(Icons.picture_as_pdf_outlined, color: z.green)),
                      const Gap(12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Bold('№ ${orderNo(o['number'])}, ${app.role == 'shop' ? supOf(o)['name'] : shopOf(o)['name']}', size: 14, maxLines: 1),
                        Muted('${dmy('${o['accepted_at'] ?? ''}'.isNotEmpty ? o['accepted_at'] : o['created'])}, ${tr(o['status'] == 'delivered' ? 'доставлен' : 'в работе')}', size: 12),
                      ])),
                      Bold('${fmt(numOf(o['total']))} с', size: 14),
                    ]),
                  ),
              ], 10)),
      ),
    );
  }
}

class InvoiceScreen extends StatelessWidget {
  final String id;
  const InvoiceScreen(this.id, {super.key});
  @override
  Widget build(BuildContext context) => Loader<J>(
        cache: 'order:$id',
        load: () async => (await pb.collection('orders').getOne(id, expand: ORDER_EXPAND)).toJson(),
        build: (context, o, reload) => Scaffold(
          appBar: AppBar(title: Text('${tr('Накладная №')} ${orderNo(o['number'])}')),
          body: ListView(padding: const EdgeInsets.all(16), children: [InvoiceBlock(o)]),
        ),
      );
}

// ---------- Настройки ----------
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final a = TextEditingController(), b = TextEditingController(), c = TextEditingController();
  String? err;
  bool busy = false;

  Future<void> changePw() async {
    final msg = a.text.isEmpty ? 'Введите текущий пароль' : b.text.length < 8 ? 'Новый пароль — не меньше 8 символов' : b.text != c.text ? 'Пароли не совпадают' : '';
    if (msg.isNotEmpty) return setState(() => err = tr(msg));
    setState(() { err = null; busy = true; });
    final phone = '${app.me!['phone']}';
    try {
      await pb.collection('users').update(app.uid, body: {'oldPassword': a.text, 'password': b.text, 'passwordConfirm': c.text});
    } catch (e) {
      final bad = e is ClientException && e.response['data'] is Map && (e.response['data'] as Map)['oldPassword'] != null;
      setState(() { busy = false; err = bad ? tr('Неверный текущий пароль') : errText(e); });
      return;
    }
    // После смены пароля старый вход перестаёт действовать: входим заново с новым паролем.
    try {
      await pb.collection('users').authWithPassword(phone, b.text);
      app.me = pb.authStore.record!.toJson();
      app.connectFcm().ignore();
    } catch (_) {}
    a.clear(); b.clear(); c.clear();
    setState(() => busy = false);
    toast(tr('Пароль изменён'));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Настройки'))),
        body: ListenableBuilder(
          listenable: Listenable.merge([langN, themeN]),
          builder: (context, _) => ListView(padding: const EdgeInsets.all(16), children: [
            ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Bold(tr('Язык')),
              const Gap(8),
              const LangSwitch(short: false),
              const Gap(16),
              Bold(tr('Тема оформления')),
              const Gap(8),
              SegmentedButton<String>(
                showSelectedIcon: false,
                segments: [ButtonSegment(value: 'auto', label: Text(tr('Авто'))), ButtonSegment(value: 'light', label: Text(tr('Светлая'))), ButtonSegment(value: 'dark', label: Text(tr('Тёмная')))],
                selected: {themeN.value},
                onSelectionChanged: (s) { themeN.value = s.first; SharedPreferences.getInstance().then((p) => s.first == 'auto' ? p.remove('zk-theme') : p.setString('zk-theme', s.first)); },
              ),
            ])),
            const Gap(14),
            ZCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Bold(tr('Сменить пароль')),
              const Gap(10),
              PasswordField(a, hint: 'Текущий пароль'),
              const Gap(8),
              PasswordField(b, hint: 'Новый пароль'),
              const Gap(8),
              PasswordField(c, hint: 'Повторите пароль'),
              if (err != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err!, style: TextStyle(color: zk(context).red, fontWeight: FontWeight.w700))),
              const Gap(10),
              FilledButton(onPressed: busy ? null : changePw, child: Text(tr('Сохранить'))),
            ])),
            if (!serverBuiltIn) const Gap(14),
            if (!serverBuiltIn) ZCard(padding: EdgeInsets.zero, child: ListTile(
              leading: const ZIcon(Icons.dns_outlined),
              title: Text(tr('Сервер'), style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(serverURL()),
              trailing: TextButton(onPressed: () => serverSheet(context), child: Text(tr('Сменить сервер'))),
            )),
          ]),
        ),
      );
}
