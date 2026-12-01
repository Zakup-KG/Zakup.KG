// Оформление и общие элементы экранов: цвета, уведомления внизу, окна снизу, карточки, строки заказа, оплата, накладная.
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'core.dart';
import 'i18n.dart';

// ---------- Цвета (как на сайте) ----------
class Zk {
  final bool dark;
  const Zk(this.dark);
  Color get green => dark ? const Color(0xFF2FA65C) : const Color(0xFF16803C);
  Color get greenBg => dark ? const Color(0xFF16301F) : const Color(0xFFE6F4EA);
  Color get bg => dark ? const Color(0xFF0E1411) : const Color(0xFFEEF2EF);
  Color get card => dark ? const Color(0xFF171F1A) : Colors.white;
  Color get soft => dark ? const Color(0xFF1F2923) : const Color(0xFFF2F5F2);
  Color get line => dark ? const Color(0xFF26312A) : const Color(0xFFE4E9E5);
  Color get text => dark ? const Color(0xFFE7EEE9) : const Color(0xFF14201A);
  Color get muted => dark ? const Color(0xFF97A59C) : const Color(0xFF58645D);
  Color get warn => dark ? const Color(0xFFF2945A) : const Color(0xFFB4410C);
  Color get warnBg => dark ? const Color(0xFF3A2316) : const Color(0xFFFFEBDD);
  Color get amber => dark ? const Color(0xFFE2B661) : const Color(0xFF8A5A12);
  Color get amberBg => dark ? const Color(0xFF36291A) : const Color(0xFFFBEFD9);
  Color get red => dark ? const Color(0xFFF07468) : const Color(0xFFB42318);
  Color get redBg => dark ? const Color(0xFF3B1C19) : const Color(0xFFFDE8E6);
  Color get blue => dark ? const Color(0xFF7FB3F0) : const Color(0xFF1D5FA8);
  Color get blueBg => dark ? const Color(0xFF182A3F) : const Color(0xFFE6EFFA);
}

Zk zk(BuildContext c) => Zk(Theme.of(c).brightness == Brightness.dark);

ThemeData zkTheme(Brightness b) {
  final z = Zk(b == Brightness.dark);
  final base = ThemeData(
    brightness: b,
    colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF16803C), brightness: b, primary: z.green, surface: z.card),
    scaffoldBackgroundColor: z.bg,
    useMaterial3: true,
  );
  return base.copyWith(
    appBarTheme: AppBarTheme(backgroundColor: z.bg, surfaceTintColor: Colors.transparent, foregroundColor: z.text, elevation: 0, titleTextStyle: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: z.text)),
    cardTheme: CardThemeData(color: z.card, elevation: 0, margin: EdgeInsets.zero, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: z.line))),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(48, 50), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 50), foregroundColor: z.text, side: BorderSide(color: z.line, width: 1.5), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
    inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: z.card, border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: z.line)), enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: z.line)), contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14)),
    navigationBarTheme: NavigationBarThemeData(backgroundColor: z.card, indicatorColor: z.greenBg, labelTextStyle: WidgetStatePropertyAll(TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: z.text))),
    chipTheme: ChipThemeData(backgroundColor: z.card, selectedColor: z.green, side: BorderSide(color: z.line), labelStyle: TextStyle(color: z.text, fontWeight: FontWeight.w600), secondaryLabelStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700), checkmarkColor: Colors.white, showCheckmark: false),
    dividerTheme: DividerThemeData(color: z.line, space: 1),
  );
}

// ---------- Уведомление внизу экрана ----------
final messengerKey = GlobalKey<ScaffoldMessengerState>();
final navKey = GlobalKey<NavigatorState>();

void toast(String text, {bool bad = false}) {
  final m = messengerKey.currentState;
  if (m == null) return;
  m.hideCurrentSnackBar();
  m.showSnackBar(SnackBar(
    content: Text(text, style: const TextStyle(fontWeight: FontWeight.w600)),
    backgroundColor: bad ? const Color(0xFFB42318) : const Color(0xFF14201A),
    behavior: SnackBarBehavior.floating,
    duration: Duration(milliseconds: bad ? 4200 : 2600),
  ));
}

/// Выполнить действие на сервере: при ошибке показать её текстом. true — получилось.
Future<bool> act(Future<void> Function() fn, [String? okText]) async {
  try {
    await fn();
    if (okText != null) toast(okText);
    return true;
  } catch (e) {
    if (errStatus(e) != 401) toast(errText(e), bad: true);
    return false;
  }
}

// ---------- Окно снизу ----------
Future<T?> sheet<T>(BuildContext context, Widget Function(BuildContext) build) => showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: zk(context).card,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (c) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(c).viewInsets.bottom),
        child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(18, 10, 18, 18), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(child: Container(width: 40, height: 5, margin: const EdgeInsets.only(bottom: 14), decoration: BoxDecoration(color: zk(c).line, borderRadius: BorderRadius.circular(3)))),
          build(c),
        ])),
      ),
    );

class SheetTitle extends StatelessWidget {
  final String text;
  const SheetTitle(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800)));
}

/// Окно «Вы уверены?». onOk возвращает true, если всё получилось (окно закроется).
Future<void> confirmSheet(BuildContext context, String title, String text, String okText, Future<bool> Function() onOk, {bool danger = false}) {
  return sheet(context, (c) {
    var busy = false;
    return StatefulBuilder(builder: (c, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(title),
          if (text.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 14), child: Text(text, textAlign: TextAlign.center, style: TextStyle(color: zk(c).muted, height: 1.4))),
          FilledButton(
            style: danger ? FilledButton.styleFrom(backgroundColor: zk(c).red) : null,
            onPressed: busy ? null : () async {
              set(() => busy = true);
              final ok = await onOk();
              if (!c.mounted) return;
              if (ok) {
                Navigator.pop(c);
              } else {
                set(() => busy = false);
              }
            },
            child: Text(okText),
          ),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Отмена'))),
        ]));
  });
}

// ---------- Простые блоки ----------
class ZCard extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final VoidCallback? onTap, onLongPress;
  final Color? color, border;
  const ZCard({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.onTap, this.onLongPress, this.color, this.border});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final box = Container(
      padding: padding,
      decoration: BoxDecoration(color: color ?? z.card, borderRadius: BorderRadius.circular(16), border: Border.all(color: border ?? z.line)),
      child: child,
    );
    if (onTap == null && onLongPress == null) return box;
    return MergeSemantics(child: Material(color: Colors.transparent, child: InkWell(borderRadius: BorderRadius.circular(16), onTap: onTap, onLongPress: onLongPress, child: box)));
  }
}

class Gap extends StatelessWidget {
  final double h;
  const Gap([this.h = 12, Key? key]) : super(key: key);
  @override
  Widget build(BuildContext context) => SizedBox(height: h, width: h);
}

class Muted extends StatelessWidget {
  final String text;
  final double size;
  final TextAlign? align;
  const Muted(this.text, {super.key, this.size = 13, this.align});
  @override
  Widget build(BuildContext context) => Text(text, textAlign: align, style: TextStyle(color: zk(context).muted, fontSize: size));
}

class Bold extends StatelessWidget {
  final String text;
  final double size;
  final Color? color;
  final int? maxLines;
  const Bold(this.text, {super.key, this.size = 15, this.color, this.maxLines});
  @override
  Widget build(BuildContext context) => Text(text, maxLines: maxLines, overflow: maxLines == null ? null : TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w800, fontSize: size, color: color));
}

class KV extends StatelessWidget {
  final String k, v;
  final Color? color;
  const KV(this.k, this.v, {super.key, this.color});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(k, style: TextStyle(color: zk(context).muted, fontSize: 14))),
          const SizedBox(width: 12),
          Flexible(child: Text(v, textAlign: TextAlign.right, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: color))),
        ]),
      );
}

class EmptyBox extends StatelessWidget {
  final IconData icon;
  final String text;
  final Widget? action;
  const EmptyBox(this.icon, this.text, {super.key, this.action});
  @override
  Widget build(BuildContext context) => Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 20),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 40, color: zk(context).muted),
          const Gap(10),
          Text(text, textAlign: TextAlign.center, style: TextStyle(color: zk(context).muted, fontWeight: FontWeight.w600)),
          if (action != null) ...[const Gap(12), action!],
        ]),
      );
}

class InfoLine extends StatelessWidget {
  final IconData icon;
  final String text;
  final String kind; // green | red | grey | amber
  const InfoLine(this.icon, this.text, {super.key, this.kind = 'green'});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final (fg, bg) = switch (kind) { 'red' => (z.red, z.redBg), 'grey' => (z.muted, z.soft), 'amber' => (z.amber, z.amberBg), _ => (z.green, z.greenBg) };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(14)),
      child: Row(children: [Icon(icon, color: fg, size: 20), const SizedBox(width: 10), Expanded(child: Text(text, style: TextStyle(color: fg, fontWeight: FontWeight.w700)))]),
    );
  }
}

// ---------- Метки статуса ----------
class Pill extends StatelessWidget {
  final String text;
  final String kind; // new | work | done | out | urgent | in | debt | amber
  final IconData? icon;
  const Pill(this.text, this.kind, {super.key, this.icon});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final (fg, bg) = switch (kind) {
      'new' => (z.blue, z.blueBg),
      'work' => (z.amber, z.amberBg),
      'done' || 'in' => (z.green, z.greenBg),
      'urgent' => (Colors.white, z.warn),
      'debt' || 'out' => (z.red, z.redBg),
      _ => (z.amber, z.amberBg),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(99)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) ...[Icon(icon, size: 13, color: fg), const SizedBox(width: 3)],
        Text(tr(text), style: TextStyle(color: fg, fontWeight: FontWeight.w800, fontSize: 12)),
      ]),
    );
  }
}

Widget orderPill(J o, {bool forShop = false}) {
  final s = o['status'];
  if (s == 'rejected') return const Pill('Отклонён', 'out');
  if (s == 'new' && o['urgent'] == true) return const Pill('Срочно', 'urgent', icon: Icons.local_fire_department);
  if (s == 'new') return Pill(forShop ? 'Отправлен' : 'Новый', 'new');
  if (s == 'in_work') return Pill('${tr('Поставка')} ${dm(o['delivery_date'])}', 'work');
  return const Pill('Доставлен', 'done');
}

// ---------- Фото товара ----------
class ProdImg extends StatelessWidget {
  final String url, big, name;
  final double size;
  const ProdImg(this.url, {super.key, this.big = '', this.name = '', this.size = 64});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final box = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: z.line)),
      clipBehavior: Clip.antiAlias,
      child: url.isEmpty ? Icon(Icons.photo_camera_outlined, color: z.muted) : Image.network(url, fit: BoxFit.contain, errorBuilder: (_, _, _) => Icon(Icons.image_not_supported_outlined, color: z.muted)),
    );
    if (url.isEmpty) return box;
    return GestureDetector(onTap: () => zoom(context, big.isEmpty ? url : big, name), child: box);
  }
}

void zoom(BuildContext context, String url, String name) {
  showDialog(
    context: context,
    builder: (c) => GestureDetector(
      onTap: () => Navigator.pop(c),
      child: Material(
        color: Colors.black87,
        child: SafeArea(child: Column(children: [
          Expanded(child: InteractiveViewer(child: Center(child: Image.network(url, fit: BoxFit.contain)))),
          if (name.isNotEmpty) Padding(padding: const EdgeInsets.all(16), child: Text(name, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))),
        ])),
      ),
    ),
  );
}

// ---------- Звонок и WhatsApp ----------
class CallButtons extends StatelessWidget {
  final dynamic phone;
  const CallButtons(this.phone, {super.key});
  @override
  Widget build(BuildContext context) {
    final d = ph9(phone);
    if (d.length != 9) return const SizedBox.shrink();
    final z = zk(context);
    Widget b(IconData i, Color fg, Color bg, Uri u, String label) => Padding(
          padding: const EdgeInsets.only(left: 6),
          child: Material(color: bg, shape: const CircleBorder(), child: IconButton(tooltip: label, icon: Icon(i, color: fg, size: 20), onPressed: () => launchUrl(u, mode: LaunchMode.externalApplication))),
        );
    return Row(mainAxisSize: MainAxisSize.min, children: [
      b(Icons.call, z.green, z.greenBg, Uri.parse('tel:+996$d'), tr('Позвонить')),
      b(Icons.chat, Colors.white, const Color(0xFF25D366), Uri.parse('https://wa.me/996$d?text=${Uri.encodeComponent('Здравствуйте! Пишу по заказу в Zakup.KG')}'), 'WhatsApp'),
    ]);
  }
}

// ---------- Фильтры-чипы ----------
class Chips<T> extends StatelessWidget {
  final List<(T, String)> options;
  final T value;
  final List<int>? counts;
  final ValueChanged<T> onPick;
  const Chips({super.key, required this.options, required this.value, required this.onPick, this.counts});
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Row(children: [
          for (var i = 0; i < options.length; i++)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                selected: options[i].$1 == value,
                onSelected: (_) => onPick(options[i].$1),
                label: Text(tr(options[i].$2) + (counts != null && i < counts!.length ? '  ${counts![i]}' : '')),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(99)),
              ),
            ),
        ]),
      );
}

// ---------- Загрузка данных экрана ----------
/// Грузит данные, показывает «Загружаем…» или ошибку, перечитывает при живых обновлениях и при «потянуть вниз».
class Loader<T> extends StatefulWidget {
  final Future<T> Function() load;
  final Widget Function(BuildContext, T, Future<void> Function() reload) build;
  final List<Listenable> listen;
  final Object? keyValue;
  const Loader({super.key, required this.load, required this.build, this.listen = const [], this.keyValue});
  @override
  State<Loader<T>> createState() => _LoaderState<T>();
}

class _LoaderState<T> extends State<Loader<T>> {
  T? data;
  Object? err;
  bool loading = true;
  int _gen = 0;

  @override
  void initState() {
    super.initState();
    for (final l in widget.listen) {
      l.addListener(_quiet);
    }
    reload();
  }

  @override
  void didUpdateWidget(covariant Loader<T> old) {
    super.didUpdateWidget(old);
    if (old.keyValue != widget.keyValue) {
      reload();
    }
  }

  @override
  void dispose() {
    for (final l in widget.listen) {
      l.removeListener(_quiet);
    }
    super.dispose();
  }

  void _quiet() => reload();

  Future<void> reload() async {
    final g = ++_gen;
    try {
      final d = await widget.load();
      if (!mounted || g != _gen) return;
      setState(() {
        data = d;
        err = null;
        loading = false;
      });
    } catch (e) {
      if (!mounted || g != _gen) return;
      setState(() {
        err = e;
        loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (data == null && loading) return Padding(padding: const EdgeInsets.all(40), child: Center(child: Muted(tr('Загружаем…'))));
    if (data == null && err != null) {
      return Center(child: SingleChildScrollView(child: EmptyBox(Icons.help_outline, '${tr('Не удалось загрузить')}: ${errText(err)}', action: OutlinedButton(onPressed: reload, child: Text(tr('Обновить'))))));
    }
    return widget.build(context, data as T, reload);
  }
}

/// Список с «потянуть вниз, чтобы обновить».
Widget pullList({required Future<void> Function() onRefresh, required List<Widget> children, EdgeInsets padding = const EdgeInsets.fromLTRB(16, 8, 16, 24)}) => RefreshIndicator(
      onRefresh: onRefresh,
      child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: padding, children: children),
    );

List<Widget> spaced(List<Widget> w, [double g = 12]) {
  final r = <Widget>[];
  for (var i = 0; i < w.length; i++) {
    if (i > 0) r.add(SizedBox(height: g));
    r.add(w[i]);
  }
  return r;
}

// ---------- Строки заказа, оплата, накладная ----------
class ItemRows extends StatelessWidget {
  final J order;
  final Set<String>? out; // поставщик в новом заказе отмечает позиции, которых нет
  final ValueChanged<String>? onToggle;
  const ItemRows(this.order, {super.key, this.out, this.onToggle});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    final list = items(order);
    return Column(children: [
      for (final l in list)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Opacity(
            opacity: out?.contains(l['id']) == true ? .45 : 1,
            child: Row(children: [
              ProdImg(prodPhoto(ex(l, 'product')), big: prodPhoto(ex(l, 'product'), '600x0'), name: '${l['name']}', size: 46),
              const SizedBox(width: 10),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${l['name']}${'${l['volume_text'] ?? ''}'.isNotEmpty ? ', ${l['volume_text']}' : ''}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                Text(out?.contains(l['id']) == true ? tr('Нет в наличии') : '${tr(qtyText(l))} × ${fmt(numOf(l['price']))} с', style: TextStyle(color: z.muted, fontSize: 12)),
              ])),
              if (onToggle != null)
                TextButton(
                  onPressed: () => onToggle!('${l['id']}'),
                  style: TextButton.styleFrom(foregroundColor: out!.contains(l['id']) ? z.green : z.red),
                  child: Text(tr(out!.contains(l['id']) ? 'Вернуть' : 'Нет')),
                )
              else
                Text('${fmt(lineSum(l))} с', style: const TextStyle(fontWeight: FontWeight.w800)),
            ]),
          ),
        ),
    ]);
  }
}

class PayBlock extends StatelessWidget {
  final J o;
  const PayBlock(this.o, {super.key});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    if (o['status'] != 'delivered') {
      return Row(children: [Expanded(child: Muted(tr('Оплата'), size: 14)), Bold(tr(payWay(o)), size: 14)]);
    }
    final paid = o['paid'] == true, late = overdueDays(o) > 0;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Muted('${tr('Оплата')}: ${tr(payWay(o)).toLowerCase()}'),
          Bold(paid ? '${tr(o['payment'] == 'defer' ? 'Долг погашен' : 'Оплачен')}${'${o['paid_at'] ?? ''}'.isNotEmpty ? ', ${dm(o['paid_at'])}' : ''}' : tr('В долг'), size: 14),
        ])),
        if (paid) const Pill('Оплачен', 'in') else Pill(late ? 'Просрочен' : 'Долг', 'debt'),
      ]),
      if (!paid && dueISO(o).isNotEmpty) KV(tr('Срок оплаты'), dueText(o), color: late ? z.red : null),
      if (o['payment'] == 'defer' && !paid) Padding(padding: const EdgeInsets.only(top: 4), child: Muted(tr(DEFER_TERMS), size: 12)),
    ]);
  }
}

class OrderItemsCard extends StatelessWidget {
  final J o;
  final Set<String>? out;
  final ValueChanged<String>? onToggle;
  final num? total;
  const OrderItemsCard(this.o, {super.key, this.out, this.onToggle, this.total});
  @override
  Widget build(BuildContext context) {
    final n = items(o).where((l) => !(out?.contains(l['id']) ?? false)).length;
    return ZCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [Expanded(child: Bold(tr('Товары'), size: 16)), Muted(tr(posWord(n)))]),
        const Gap(6),
        ItemRows(o, out: out, onToggle: onToggle),
        const Divider(height: 20),
        Row(children: [Expanded(child: Bold(tr('Итого'))), Bold('${fmt(total ?? numOf(o['total']))} с', size: 18)]),
        const Gap(8),
        PayBlock(o),
      ]),
    );
  }
}

/// Товарная накладная (как на сайте). Её можно показать магазину на экране.
class InvoiceCard extends StatelessWidget {
  final J o;
  const InvoiceCard(this.o, {super.key});
  @override
  Widget build(BuildContext context) {
    const ink = Color(0xFF14201A), mut = Color(0xFF58645D), ln = Color(0xFFE4E9E5), gr = Color(0xFF16803C);
    final s = shopOf(o), sup = supOf(o), list = items(o);
    final sum = list.fold<num>(0, (a, l) => a + lineSum(l));
    TextStyle st(double sz, {FontWeight w = FontWeight.w500, Color c = ink}) => TextStyle(fontSize: sz, fontWeight: w, color: c);
    Widget party(String h, J c) => Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(tr(h), style: st(11, w: FontWeight.w700, c: mut)),
          Text('${c['name'] ?? ''}', style: st(13, w: FontWeight.w800)),
          Text('${tr('ИНН')} ${c['inn'] ?? ''}\n${c['address'] ?? ''}', style: st(11, c: mut)),
        ]));
    TableRow row(List<String> c, {bool head = false, bool tot = false}) => TableRow(
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: tot ? Colors.transparent : ln))),
          children: [
            for (var i = 0; i < c.length; i++)
              Padding(padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2), child: Text(c[i], textAlign: i >= 2 ? TextAlign.right : TextAlign.left, style: st(head ? 11 : 12, w: head || tot ? FontWeight.w800 : FontWeight.w500, c: head ? mut : ink))),
          ],
        );
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: ln)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [Expanded(child: Text('${sup['name'] ?? ''}', style: st(15, w: FontWeight.w900, c: gr))), Text('№ ${orderNo(o['number'])}', style: st(12, c: mut))]),
        const SizedBox(height: 8),
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${dmy('${o['accepted_at'] ?? ''}'.isNotEmpty ? o['accepted_at'] : o['created'])}${'${o['delivery_date'] ?? ''}'.isNotEmpty ? ', ${tr('поставка')} ${dm(o['delivery_date'])}' : ''}', style: st(11, c: mut)),
            Text(tr('Товарная накладная'), style: st(17, w: FontWeight.w900)),
          ])),
          Text('${fmt(sum)} ${tr('сом')}', style: st(18, w: FontWeight.w900)),
        ]),
        const Divider(color: ln, height: 20),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [party('Поставщик', sup), const SizedBox(width: 12), party('Получатель', s)]),
        const SizedBox(height: 10),
        Table(
          columnWidths: const {0: FixedColumnWidth(22), 1: FlexColumnWidth(3), 2: FlexColumnWidth(1.3), 3: FlexColumnWidth(1.2), 4: FlexColumnWidth(1.4)},
          children: [
            row(['№', tr('Наименование'), tr('Кол-во'), tr('Цена'), tr('Сумма')], head: true),
            for (var k = 0; k < list.length; k++)
              row(['${k + 1}', '${list[k]['name']}${'${list[k]['volume_text'] ?? ''}'.isNotEmpty ? ', ${list[k]['volume_text']}' : ''}', tr(qtyText(list[k])), fmt(numOf(list[k]['price'])), fmt(lineSum(list[k]))]),
            row(['', tr('Итого'), '', '', fmt(sum)], tot: true),
          ],
        ),
        const SizedBox(height: 14),
        Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(tr(o['status'] == 'delivered' ? 'Доставил' : 'Доставщик'), style: st(11, c: mut)), Text('${'${o['courier_name'] ?? ''}'.isEmpty ? '—' : o['courier_name']}', style: st(13, w: FontWeight.w800)), Container(height: 1, color: ln, margin: const EdgeInsets.only(top: 14))])),
          const SizedBox(width: 16),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(tr('Принял'), style: st(11, c: mut)), Text(tr('Магазин'), style: st(13, w: FontWeight.w800)), Container(height: 1, color: ln, margin: const EdgeInsets.only(top: 14))])),
        ]),
      ]),
    );
  }
}

class Avatar extends StatelessWidget {
  final String name, url;
  final double size;
  const Avatar(this.name, {super.key, this.url = '', this.size = 44});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: z.greenBg, shape: BoxShape.circle),
      clipBehavior: Clip.antiAlias,
      alignment: Alignment.center,
      child: url.isNotEmpty ? Image.network(url, fit: BoxFit.cover, width: size, height: size) : Text(initials(name), style: TextStyle(color: z.green, fontWeight: FontWeight.w800, fontSize: size * .36)),
    );
  }
}

/// Полоса сверху: компания на проверке
Widget pendingBanner(BuildContext context, String role, J? co) {
  if (co?['status'] != 'pending') return const SizedBox.shrink();
  final t = role == 'shop'
      ? 'Компания на проверке Zakup.KG. Каталог открыт, заказы можно будет отправлять после проверки.'
      : role == 'supplier'
          ? 'Компания на проверке Zakup.KG. Товары и заказы откроются после проверки.'
          : 'Компания поставщика на проверке Zakup.KG.';
  return Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 10), child: InfoLine(Icons.help_outline, tr(t), kind: 'amber'));
}

Timer debounce(Timer? t, VoidCallback f, [int ms = 300]) {
  t?.cancel();
  return Timer(Duration(milliseconds: ms), f);
}
