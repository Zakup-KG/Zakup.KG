// Оформление и общие элементы экранов: цвета, уведомления внизу, окна снизу, карточки, строки заказа, оплата, накладная.
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:pocketbase/pocketbase.dart' show ClientException;
import 'package:url_launcher/url_launcher.dart';

import 'core.dart';
import 'i18n.dart';
import 'img_cache.dart';
import 'zicon.dart';

export 'zicon.dart';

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
  Color get greenHi => dark ? const Color(0xFF3DBD6C) : const Color(0xFF22A350);
  Color get greenDark => dark ? const Color(0xFF24884A) : const Color(0xFF0F6B31);
  Color get border => dark ? const Color(0xFF34413A) : const Color(0xFFD3DAD5);
  Color get urgent => dark ? const Color(0xFFF07468) : const Color(0xFFD8392C);

  /// Зелёная заливка кнопок, как в макете MVP (сверху светлее)
  LinearGradient get grad => LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [greenHi, green]);
  /// Мягкая тень карточек (--sh-1 в макете)
  List<BoxShadow> get sh1 => dark
      ? const [BoxShadow(color: Color(0x66000000), blurRadius: 2, offset: Offset(0, 1)), BoxShadow(color: Color(0x40000000), blurRadius: 8, offset: Offset(0, 2))]
      : const [BoxShadow(color: Color(0x0D14281C), blurRadius: 2, offset: Offset(0, 1)), BoxShadow(color: Color(0x0D14281C), blurRadius: 8, offset: Offset(0, 2))];
  /// Зелёная тень кнопок (--sh-green)
  List<BoxShadow> get shGreen => [BoxShadow(color: green.withValues(alpha: dark ? .25 : .30), blurRadius: 12, offset: const Offset(0, 4))];
}

Zk zk(BuildContext c) => Zk(Theme.of(c).brightness == Brightness.dark);

ThemeData zkTheme(Brightness b) {
  final z = Zk(b == Brightness.dark);
  final base = ThemeData(
    brightness: b,
    colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF16803C), brightness: b, primary: z.green, surface: z.card, onSurface: z.text, onSurfaceVariant: z.muted, outline: z.border, outlineVariant: z.line, secondaryContainer: z.greenBg, onSecondaryContainer: z.green, surfaceContainerHighest: z.soft, surfaceContainerLow: z.card, surfaceContainer: z.card, surfaceContainerHigh: z.card),
    scaffoldBackgroundColor: z.bg,
    useMaterial3: true,
    // Шрифт как в макете MVP; кыргызские Ң ң — из Roboto
    fontFamily: 'Manrope',
    fontFamilyFallback: const ['Roboto'],
  );
  final shape14 = RoundedRectangleBorder(borderRadius: BorderRadius.circular(14));
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: z.text, displayColor: z.text),
    // Шапка — белая плашка со скруглением снизу, как .top в макете
    appBarTheme: AppBarTheme(
      backgroundColor: z.card,
      surfaceTintColor: Colors.transparent,
      foregroundColor: z.text,
      elevation: 2,
      scrolledUnderElevation: 2,
      toolbarHeight: 64,
      shadowColor: z.dark ? Colors.black : const Color(0x5514281C),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(bottom: Radius.circular(22))),
      titleSpacing: 16,
      titleTextStyle: TextStyle(fontFamily: 'Manrope', fontFamilyFallback: const ['Roboto'], fontSize: 22, fontWeight: FontWeight.w800, color: z.text),
      actionsPadding: const EdgeInsets.only(right: 10),
    ),
    cardTheme: CardThemeData(color: z.card, elevation: 0, margin: EdgeInsets.zero, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(48, 50), backgroundColor: z.green, foregroundColor: Colors.white, elevation: 3, shadowColor: z.green.withValues(alpha: .45), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)), textStyle: const TextStyle(fontFamily: 'Manrope', fontSize: 16, fontWeight: FontWeight.w800))),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(minimumSize: const Size(48, 50), backgroundColor: z.card, foregroundColor: z.text, side: BorderSide(color: z.line, width: 1), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)), textStyle: const TextStyle(fontFamily: 'Manrope', fontSize: 16, fontWeight: FontWeight.w700))),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: z.green, textStyle: const TextStyle(fontFamily: 'Manrope', fontWeight: FontWeight.w700))),
    floatingActionButtonTheme: FloatingActionButtonThemeData(backgroundColor: z.green, foregroundColor: Colors.white, elevation: 4, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(17))),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: z.card,
      hintStyle: TextStyle(color: z.muted, fontWeight: FontWeight.w500),
      prefixIconColor: z.muted,
      suffixIconColor: z.muted,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: z.line)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: z.line)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: z.green, width: 1.6)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
    ),
    // Нижнее меню как в макете: выбранный раздел — зелёный на серой плашке
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: z.card,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      height: 70,
      indicatorColor: z.dark ? const Color(0x12FFFFFF) : const Color(0x0F000000),
      indicatorShape: shape14,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(fontFamily: 'Manrope', fontSize: 11, fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w600, color: s.contains(WidgetState.selected) ? z.green : z.muted)),
      iconTheme: WidgetStateProperty.resolveWith((s) => IconThemeData(size: 24, color: s.contains(WidgetState.selected) ? z.green : z.muted)),
    ),
    chipTheme: ChipThemeData(backgroundColor: z.card, selectedColor: z.green, side: BorderSide(color: z.line), labelStyle: TextStyle(color: z.text, fontWeight: FontWeight.w600), secondaryLabelStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700), checkmarkColor: Colors.white, showCheckmark: false),
    segmentedButtonTheme: SegmentedButtonThemeData(style: ButtonStyle(
      shape: WidgetStatePropertyAll(shape14),
      side: WidgetStatePropertyAll(BorderSide(color: z.line)),
      backgroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? z.green : z.card),
      foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : z.text),
      textStyle: const WidgetStatePropertyAll(TextStyle(fontFamily: 'Manrope', fontWeight: FontWeight.w700)),
    )),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : z.card),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? z.green : z.border),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
    ),
    checkboxTheme: CheckboxThemeData(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6))),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: z.card, surfaceTintColor: Colors.transparent),
    dialogTheme: DialogThemeData(backgroundColor: z.card, surfaceTintColor: Colors.transparent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22))),
    listTileTheme: ListTileThemeData(iconColor: z.text, titleTextStyle: TextStyle(fontFamily: 'Manrope', fontSize: 15, fontWeight: FontWeight.w700, color: z.text)),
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
  // Яркий текст и значок: на тёмном фоне сообщение раньше было почти не видно
  m.showSnackBar(SnackBar(
    content: Row(children: [
      Icon(bad ? Icons.error_outline : Icons.check_circle, color: bad ? Colors.white : const Color(0xFF4ADE80), size: 22),
      const SizedBox(width: 10),
      Expanded(child: Text(text, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 15))),
    ]),
    backgroundColor: bad ? const Color(0xFFB42318) : const Color(0xFF1B2A22),
    elevation: 6,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: bad ? Colors.transparent : const Color(0xFF2F4A3A))),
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
      decoration: BoxDecoration(
        color: color ?? z.card,
        borderRadius: BorderRadius.circular(18),
        border: border != null ? Border.all(color: border!, width: 2) : null,
        boxShadow: border != null ? [BoxShadow(color: border!.withValues(alpha: .16), blurRadius: 22, offset: const Offset(0, 8)), ...z.sh1] : z.sh1,
      ),
      child: child,
    );
    if (onTap == null && onLongPress == null) return box;
    return MergeSemantics(child: Material(color: Colors.transparent, child: InkWell(borderRadius: BorderRadius.circular(18), onTap: onTap, onLongPress: onLongPress, child: box)));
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
          ZIcon(icon, size: 40, color: zk(context).muted),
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
      child: Row(children: [ZIcon(icon, color: fg, size: 20), const SizedBox(width: 10), Expanded(child: Text(text, style: TextStyle(color: fg, fontWeight: FontWeight.w700)))]),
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
      'new' => (z.warn, z.warnBg),
      'work' || 'in' => (z.green, z.greenBg),
      'done' => (z.muted, z.soft),
      'urgent' => (Colors.white, z.urgent),
      'debt' || 'out' => (z.red, z.redBg),
      _ => (z.amber, z.amberBg),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: kind == 'urgent' ? null : bg,
        gradient: kind == 'urgent' ? const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFFE0483B), Color(0xFFC02E22)]) : null,
        borderRadius: BorderRadius.circular(99),
        boxShadow: kind == 'urgent' ? const [BoxShadow(color: Color(0x4DC02E22), blurRadius: 6, offset: Offset(0, 2))] : null,
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) ...[ZIcon(icon!, size: 14, color: fg), const SizedBox(width: 4)],
        Text(tr(text), style: TextStyle(color: fg, fontWeight: FontWeight.w700, fontSize: 12)),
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
      // Фото — на белом (товары снимают на светлом фоне), а пустое место без фото — в цвет темы, чтобы не слепило
      decoration: BoxDecoration(color: url.isEmpty ? z.soft : Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: z.line)),
      clipBehavior: Clip.antiAlias,
      padding: const EdgeInsets.all(4),
      child: url.isEmpty ? ZIcon(Icons.photo_camera_outlined, color: z.muted) : Image(image: cachedImage(url), fit: BoxFit.contain, errorBuilder: (_, _, _) => ZIcon(Icons.image_not_supported_outlined, color: z.muted)),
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
          Expanded(child: InteractiveViewer(child: Center(child: Image(image: cachedImage(url), fit: BoxFit.contain)))),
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
          child: Material(color: bg, shape: const CircleBorder(), child: IconButton(tooltip: label, icon: ZIcon(i, color: fg, size: 20), onPressed: () => launchUrl(u, mode: LaunchMode.externalApplication))),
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
  Widget build(BuildContext context) {
    final z = zk(context);
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 6),
      child: Row(children: [
        for (var i = 0; i < options.length; i++)
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: ZChip(
              label: tr(options[i].$2),
              on: options[i].$1 == value,
              count: counts != null && i < counts!.length ? counts![i] : null,
              onTap: () => onPick(options[i].$1),
              z: z,
            ),
          ),
      ]),
    );
  }
}

/// Чип-фильтр из макета MVP (.chip / .chip.on)
class ZChip extends StatelessWidget {
  final String label;
  final bool on;
  final int? count;
  final VoidCallback onTap;
  final Zk z;
  const ZChip({super.key, required this.label, required this.on, required this.onTap, required this.z, this.count});
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: on,
        child: GestureDetector(
          onTap: onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            height: 38,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            decoration: BoxDecoration(
              color: on ? null : z.card,
              gradient: on ? z.grad : null,
              borderRadius: BorderRadius.circular(99),
              border: Border.all(color: on ? Colors.transparent : z.line),
              boxShadow: on ? z.shGreen : null,
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Text(label, style: TextStyle(fontSize: 14, fontWeight: on ? FontWeight.w700 : FontWeight.w600, color: on ? Colors.white : z.text)),
              if (count != null) ...[
                const SizedBox(width: 6),
                Container(
                  constraints: const BoxConstraints(minWidth: 20),
                  height: 20,
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: on ? Colors.white.withValues(alpha: .25) : z.soft, borderRadius: BorderRadius.circular(99)),
                  child: Text('$count', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: on ? Colors.white : z.muted)),
                ),
              ],
            ]),
          ),
        ),
      );
}

// ---------- Загрузка данных экрана ----------
/// Грузит данные, показывает «Загружаем…» или ошибку, перечитывает при живых обновлениях и при «потянуть вниз».
class Loader<T> extends StatefulWidget {
  final Future<T> Function() load;
  final Widget Function(BuildContext, T, Future<void> Function() reload) build;
  final List<Listenable> listen;
  final Object? keyValue;
  /// Имя для памяти: экран, открытый снова, сразу показывает прошлые данные, а свежие подгружает в фоне.
  final String? cache;
  const Loader({super.key, required this.load, required this.build, this.listen = const [], this.keyValue, this.cache});
  @override
  State<Loader<T>> createState() => _LoaderState<T>();
}

class _LoaderState<T> extends State<Loader<T>> {
  T? data;
  Object? err;
  bool loading = true;
  int _gen = 0;

  String? get _key => widget.cache == null ? null : '${widget.cache}|${widget.keyValue}';
  T? get _cached {
    final k = _key, v = k == null ? null : screenCache[k];
    return v is T ? v : null;
  }

  @override
  void initState() {
    super.initState();
    for (final l in widget.listen) {
      l.addListener(_quiet);
    }
    final c = _cached;
    if (c != null) {
      data = c;
      loading = false;
    }
    reload();
  }

  @override
  void didUpdateWidget(covariant Loader<T> old) {
    super.didUpdateWidget(old);
    if (old.keyValue != widget.keyValue) {
      final c = _cached;
      if (c != null) data = c;
      reload();
    }
  }

  @override
  void dispose() {
    _retry?.cancel();
    for (final l in widget.listen) {
      l.removeListener(_quiet);
    }
    super.dispose();
  }

  void _quiet() => reload();

  // Нет связи с сервером: тихо пробуем ещё раз (через 1,5, 3, 6 с, затем раз в 15 с). Пока данных нет,
  // первые попытки идут под «Загружаем…», а ошибка с кнопкой «Обновить» показывается, если не вышло.
  int _fails = 0;
  Timer? _retry;
  static bool _offline(Object e) => e is ClientException && e.statusCode == 0;

  Future<void> reload() async {
    final g = ++_gen;
    _retry?.cancel();
    try {
      final d = await widget.load();
      if (!mounted || g != _gen) return;
      _fails = 0;
      final k = _key;
      if (k != null) screenCache[k] = d;
      setState(() {
        data = d;
        err = null;
        loading = false;
      });
    } catch (e) {
      if (!mounted || g != _gen) return;
      if (_offline(e)) {
        _fails++;
        _retry = Timer(Duration(milliseconds: _fails <= 3 ? 1500 * (1 << (_fails - 1)) : 15000), () {
          if (mounted) reload();
        });
        if (data == null && _fails <= 2) return; // остаёмся на «Загружаем…»
      }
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
      // Что поставщик убрал из заказа до принятия (записывает сервер)
      if ('${order['removed_items'] ?? ''}'.isNotEmpty)
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(top: 6),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(color: z.soft, borderRadius: BorderRadius.circular(12)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(tr('Нет в наличии'), style: TextStyle(color: z.red, fontWeight: FontWeight.w700, fontSize: 13)),
            Text('${order['removed_items']}', style: const TextStyle(fontSize: 13)),
          ]),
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
      if (o['payment'] == 'defer' && !paid) Padding(padding: const EdgeInsets.only(top: 4), child: Muted(tr(deferTerms(deferDays(o))), size: 12)),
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
          // Доставщику сервер не отдаёт ИНН магазина
          Text('${'${c['inn'] ?? ''}'.isEmpty ? '' : '${tr('ИНН')} ${c['inn']}\n'}${c['address'] ?? ''}', style: st(11, c: mut)),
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

/// Круглая кнопка в шапке (как .icon-btn в макете): белая, с тонкой обводкой и тенью
class TopBtn extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final bool dot;
  const TopBtn(this.icon, {super.key, required this.tooltip, this.onPressed, this.dot = false});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Padding(
      padding: const EdgeInsets.only(left: 8),
      child: Tooltip(
        message: tooltip,
        child: Material(
          color: z.card,
          shape: const CircleBorder(),
          elevation: 0,
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onPressed,
            child: Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: z.card, shape: BoxShape.circle, border: Border.all(color: z.line), boxShadow: z.sh1),
              child: Stack(alignment: Alignment.center, children: [
                ZIcon(icon, size: 22, color: z.text, semanticLabel: tooltip),
                if (dot) Positioned(top: 8, right: 9, child: Container(width: 9, height: 9, decoration: BoxDecoration(color: z.red, shape: BoxShape.circle, border: Border.all(color: z.card, width: 2)))),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// Поле поиска из макета (.search): серая плашка без рамки
InputDecoration searchDeco(BuildContext context, String hint) {
  final z = zk(context);
  final none = OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none);
  return InputDecoration(
    prefixIcon: const ZIcon(Icons.search),
    hintText: hint,
    isDense: true,
    filled: true,
    fillColor: z.soft,
    border: none,
    enabledBorder: none,
    focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: z.green, width: 1.4)),
    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
  );
}

/// Плашка-аватар компании в шапке ленты (как .mini-av): зелёный квадрат с буквой или логотип
class MiniAvatar extends StatelessWidget {
  final String name, url;
  const MiniAvatar(this.name, {super.key, this.url = ''});
  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Container(
      width: 44,
      height: 44,
      clipBehavior: Clip.antiAlias,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [z.greenHi, z.greenDark]),
        boxShadow: z.shGreen,
      ),
      child: url.isNotEmpty
          ? Image(image: cachedImage(url), fit: BoxFit.cover, width: 44, height: 44, errorBuilder: (_, _, _) => Text(initials(name), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 18)))
          : Text(initials(name).characters.take(1).toString(), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 18)),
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
      child: url.isNotEmpty ? Image(image: cachedImage(url), fit: BoxFit.cover, width: size, height: size) : Text(initials(name), style: TextStyle(color: z.green, fontWeight: FontWeight.w800, fontSize: size * .36)),
    );
  }
}

/// Полоса сверху: компания на проверке
Widget pendingBanner(BuildContext context, String role, J? co) {
  if (co?['status'] != 'pending') return const SizedBox.shrink();
  final t = role == 'shop'
      ? 'Компания на проверке Zakup.KG. Каталог и заказы откроются после проверки.'
      : role == 'supplier'
          ? 'Компания на проверке Zakup.KG. Товары и заказы откроются после проверки.'
          : 'Компания поставщика на проверке Zakup.KG.';
  return Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 10), child: InfoLine(Icons.help_outline, tr(t), kind: 'amber'));
}

Timer debounce(Timer? t, VoidCallback f, [int ms = 300]) {
  t?.cancel();
  return Timer(Duration(milliseconds: ms), f);
}

/// Сетка карточек, где высота ряда — по самой высокой карточке ряда, а не одна на всех (без пустого места внизу).
class EqualRows extends StatelessWidget {
  final List<Widget> children;
  final int columns;
  final double gap;
  const EqualRows({super.key, required this.children, this.columns = 2, this.gap = 10});
  @override
  Widget build(BuildContext context) => Column(children: [
        for (var i = 0; i < children.length; i += columns) ...[
          if (i > 0) SizedBox(height: gap),
          IntrinsicHeight(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (var j = i; j < i + columns; j++) ...[
                if (j > i) SizedBox(width: gap),
                Expanded(child: j < children.length ? children[j] : const SizedBox.shrink()),
              ],
            ]),
          ),
        ],
      ]);
}
