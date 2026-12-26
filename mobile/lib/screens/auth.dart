// Вход, регистрация (аккаунт, затем компания), «Забыли пароль», адрес сервера, документы и согласие с ними.
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pocketbase/pocketbase.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core.dart';
import '../i18n.dart';
import '../state.dart';
import '../ui.dart';
import 'common.dart' show supportLinks;

// ---------- Поле телефона: +996 и маска «500 99 16 20» ----------
class PhoneMask extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue o, TextEditingValue n) {
    var d = n.text.replaceAll(RegExp(r'\D'), '');
    if (d.length > 9 && d.startsWith('996')) d = d.substring(3);
    if (d.length > 9) d = d.substring(0, 9);
    final parts = <String>[];
    if (d.isNotEmpty) parts.add(d.substring(0, d.length.clamp(0, 3)));
    if (d.length > 3) parts.add(d.substring(3, d.length.clamp(3, 5)));
    if (d.length > 5) parts.add(d.substring(5, d.length.clamp(5, 7)));
    if (d.length > 7) parts.add(d.substring(7));
    final t = parts.join(' ');
    return TextEditingValue(text: t, selection: TextSelection.collapsed(offset: t.length));
  }
}

String maskPhone(String d9) => PhoneMask().formatEditUpdate(TextEditingValue.empty, TextEditingValue(text: d9)).text;
String digits(TextEditingController c) => c.text.replaceAll(RegExp(r'\D'), '');

Widget phoneField(TextEditingController c, {String hint = 'Номер телефона', TextInputAction? action}) => TextField(
      controller: c,
      keyboardType: TextInputType.phone,
      textInputAction: action,
      inputFormatters: [PhoneMask()],
      // «+996» видно всегда, как на сайте: раньше в пустом поле на его месте была дыра, и подсказка съезжала к центру
      decoration: InputDecoration(
        prefixIcon: const Padding(padding: EdgeInsets.only(left: 12, right: 6), child: Row(mainAxisSize: MainAxisSize.min, children: [ZIcon(Icons.phone_outlined), Gap(12), Text('+996', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16))])),
        hintText: tr(hint),
      ),
    );

class PasswordField extends StatefulWidget {
  final TextEditingController c;
  final String hint;
  final VoidCallback? onSubmit;
  const PasswordField(this.c, {super.key, this.hint = 'Пароль', this.onSubmit});
  @override
  State<PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<PasswordField> {
  bool show = false;
  @override
  Widget build(BuildContext context) => TextField(
        controller: widget.c,
        obscureText: !show,
        onSubmitted: (_) => widget.onSubmit?.call(),
        decoration: InputDecoration(
          prefixIcon: const ZIcon(Icons.lock_outline),
          hintText: tr(widget.hint),
          suffixIcon: IconButton(tooltip: tr(show ? 'Скрыть пароль' : 'Показать пароль'), icon: ZIcon(show ? Icons.visibility_off_outlined : Icons.visibility_outlined), onPressed: () => setState(() => show = !show)),
        ),
      );
}

class Logo extends StatelessWidget {
  final double size;
  const Logo({super.key, this.size = 84});
  @override
  Widget build(BuildContext context) => ClipRRect(borderRadius: BorderRadius.circular(size * .24), child: Image.asset('assets/icon.png', width: size, height: size));
}

class LangSwitch extends StatelessWidget {
  final bool short;
  const LangSwitch({super.key, this.short = true});
  @override
  // Перерисовывается при смене языка: иначе подсветка оставалась на старом языке и обратно не переключалось.
  Widget build(BuildContext context) => ValueListenableBuilder<String>(
        valueListenable: langN,
        builder: (context, l, _) => SegmentedButton<String>(
          showSelectedIcon: false,
          segments: [
            ButtonSegment(value: 'ru', label: Text(short ? 'Рус' : tr('Русский'))),
            ButtonSegment(value: 'ky', label: Text(short ? 'Кыр' : 'Кыргызча')),
          ],
          selected: {l},
          onSelectionChanged: (s) => app.setLang(s.first),
        ),
      );
}

// ---------- Адрес сервера ----------
Future<void> serverSheet(BuildContext context, {bool required = false}) {
  final c = TextEditingController(text: serverURL().replaceFirst('http://', ''));
  return sheet(context, (s) {
    var busy = false;
    String? err;
    return StatefulBuilder(builder: (s, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(tr('Адрес сервера')),
          Muted(tr('Компьютер с сервером и телефон должны быть в одной сети Wi‑Fi. Запустите сервер файлом start-phone.bat, он покажет адрес.'), align: TextAlign.center),
          const Gap(12),
          TextField(controller: c, keyboardType: TextInputType.url, autocorrect: false, decoration: InputDecoration(prefixIcon: const ZIcon(Icons.dns_outlined), hintText: tr('Например: 192.168.1.10:8090'))),
          if (err != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err!, style: TextStyle(color: zk(s).red, fontWeight: FontWeight.w700))),
          const Gap(12),
          FilledButton(
            onPressed: busy ? null : () async {
              final url = normServer(c.text);
              if (url.isEmpty) return set(() => err = tr('Укажите адрес сервера'));
              set(() { busy = true; err = null; });
              try {
                await PocketBase(url).health.check().timeout(const Duration(seconds: 6));
              } catch (_) {
                set(() { busy = false; err = tr('Сервер не отвечает. Проверьте адрес и что компьютер с сервером включён'); });
                return;
              }
              await prefs.setString('zk-server', url);
              initClient();
              app.logout();
              if (s.mounted) Navigator.pop(s);
              toast(tr('Сервер найден'));
            },
            child: Text(tr(busy ? 'Подождите…' : 'Проверить и сохранить')),
          ),
          if (!required) ...[const Gap(8), OutlinedButton(onPressed: () => Navigator.pop(s), child: Text(tr('Отмена')))],
        ]));
  });
}

// ---------- Вход ----------
/// Вход закрыт администратором: причина приходит с сервера, рядом — связь с поддержкой.
void closedSheet(BuildContext context, Object e) {
  final why = RegExp(r'Причина: ([\s\S]+)').firstMatch(e is ClientException ? '${e.response['message'] ?? ''}' : '')?[1];
  sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SheetTitle(tr('Вход закрыт')),
        if (why != null) ...[
          Text.rich(TextSpan(children: [
            TextSpan(text: '${tr('Причина:')} ', style: TextStyle(color: zk(c).muted)),
            TextSpan(text: why, style: const TextStyle(fontWeight: FontWeight.w800)),
          ]), textAlign: TextAlign.center),
          const Gap(8),
        ],
        Muted(tr('Если это ошибка или данные нужно исправить, напишите в поддержку Zakup.KG.'), align: TextAlign.center),
        const Gap(14),
        ...supportLinks(),
        const Gap(8),
        OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Закрыть'))),
      ]));
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final phone = TextEditingController(), pw = TextEditingController();
  bool busy = false;

  Future<void> submit() async {
    final d = digits(phone);
    if (d.length != 9 || pw.text.isEmpty) return toast(tr('Введите номер (9 цифр) и пароль'));
    if (serverURL().isEmpty) return serverSheet(context, required: true);
    setState(() => busy = true);
    try {
      await app.login(fullPhone(d), pw.text);
    } catch (e) {
      setState(() => busy = false);
      if (errStatus(e) == 400 && mounted) {
        sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              SheetTitle(tr('Вход недоступен')),
              Muted(tr('Неверный номер или пароль. Проверьте и попробуйте ещё раз.'), align: TextAlign.center),
              const Gap(14),
              OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Понятно'))),
            ]));
      } else if (errStatus(e) == 403 && mounted) {
        closedSheet(context, e);
      } else {
        toast(errText(e), bad: true);
      }
      return;
    }
    pw.clear();
    try {
      final ok = await app.afterLogin();
      if (ok) {
        toast(tr('Добро пожаловать!'));
      }
    } catch (e) {
      toast(errText(e), bad: true);
      app.logout();
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(22),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                const Align(alignment: Alignment.centerRight, child: LangSwitch()),
                const Gap(10),
                const Center(child: Logo()),
                const Gap(14),
                const Center(child: Text('Zakup.KG', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900))),
                Center(child: Muted(tr('B2B Экосистема Поставок'), size: 14)),
                const Gap(28),
                phoneField(phone, action: TextInputAction.next),
                const Gap(10),
                PasswordField(pw, onSubmit: submit),
                const Gap(16),
                FilledButton(onPressed: busy ? null : submit, child: Text(tr(busy ? 'Входим…' : 'Войти'))),
                const Gap(6),
                TextButton(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const ForgotScreen())), child: Text(tr('Забыли пароль?'))),
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  Muted(tr('Нет аккаунта?'), size: 14),
                  TextButton(onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const RegisterScreen())), child: Text(tr('Зарегистрироваться'))),
                ]),
                const Gap(18),
                if (!serverBuiltIn && (!kIsWeb || prefs.getString('zk-server') != null))
                  Center(
                    child: TextButton.icon(
                      onPressed: () async { await serverSheet(context); if (mounted) setState(() {}); },
                      icon: ZIcon(Icons.dns_outlined, size: 18, color: z.muted),
                      label: Text('${tr('Сервер')}: ${serverURL().isEmpty ? '—' : serverURL()}', style: TextStyle(color: z.muted)),
                    ),
                  ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------- Забыли пароль: заявка администратору ----------
class ForgotScreen extends StatefulWidget {
  const ForgotScreen({super.key});
  @override
  State<ForgotScreen> createState() => _ForgotScreenState();
}

class _ForgotScreenState extends State<ForgotScreen> {
  final phone = TextEditingController();
  bool busy = false;
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Восстановление пароля'))),
        body: ListView(padding: const EdgeInsets.all(20), children: [
          Muted(tr('Новый пароль выдаст администратор Zakup.KG'), size: 14),
          const Gap(14),
          phoneField(phone),
          const Gap(14),
          FilledButton(
            onPressed: busy ? null : () async {
              final d = digits(phone);
              if (d.length != 9) return toast(tr('Введите номер телефона: 9 цифр'));
              setState(() => busy = true);
              final ok = await act(() => pb.collection('support_tickets').create(body: {'kind': 'password_reset', 'phone': fullPhone(d), 'subject': 'Сброс пароля'}, headers: {'Authorization': ''}), tr('Заявка отправлена, администратор свяжется с вами'));
              if (!mounted) return;
              setState(() => busy = false);
              if (ok) Navigator.pop(context);
            },
            child: Text(tr('Отправить заявку')),
          ),
        ]),
      );
}

// ---------- Документы ----------
const DOC_KINDS = [('agreement', 'Пользовательское соглашение', 'Соглашение'), ('offer', 'Публичная оферта', 'Оферта'), ('privacy', 'Политика конфиденциальности', 'Политика')];

// Действующая версия: самая поздняя запись вида с датой публикации не позже сегодня.
Future<Map<String, J>> loadDocs() async {
  final list = await pb.collection('legal_documents').getFullList(sort: '-published_at,-created', filter: pf('published_at <= {:now}', {'now': DateTime.now().toUtc()}));
  final d = <String, J>{};
  for (final x in list) {
    d.putIfAbsent('${x.data['kind']}', () => x.toJson());
  }
  return d;
}

String plainText(String html) => html
    .replaceAll(RegExp(r'<(br|/p|/div|/li|/h\d)[^>]*>', caseSensitive: false), '\n')
    .replaceAll(RegExp(r'<li[^>]*>', caseSensitive: false), '• ')
    .replaceAll(RegExp(r'<[^>]*>'), '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll(RegExp(r'\n{3,}'), '\n\n')
    .trim();

class DocView extends StatelessWidget {
  final J? d;
  const DocView(this.d, {super.key});
  @override
  Widget build(BuildContext context) {
    if (d == null) return Muted(tr('Документ пока не опубликован.'));
    final body = plainText('${d!['body'] ?? ''}');
    final file = '${d!['file'] ?? ''}';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Muted('${tr('Версия')} ${d!['version']} ${tr('от')} ${dmy(d!['published_at'])}'),
      if (file.isNotEmpty) ...[
        const Gap(10),
        OutlinedButton.icon(onPressed: () => launchUrl(Uri.parse(fileURL(d, file)), mode: LaunchMode.externalApplication), icon: const ZIcon(Icons.picture_as_pdf_outlined), label: Text(tr('Открыть файл документа'))),
      ],
      if (body.isNotEmpty) ...[const Gap(12), SelectableText(body, style: const TextStyle(height: 1.45))],
    ]);
  }
}

Future<void> agreeSheet(BuildContext context, String first, VoidCallback onAccept) {
  var k = first;
  final docs = loadDocs();
  return sheet(context, (c) => StatefulBuilder(builder: (c, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SheetTitle(tr('Условия, оферта и политика')),
        SegmentedButton<String>(showSelectedIcon: false, segments: [for (final x in DOC_KINDS) ButtonSegment(value: x.$1, label: Text(tr(x.$3)))], selected: {k}, onSelectionChanged: (s) => set(() => k = s.first)),
        const Gap(12),
        ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(c).size.height * .45),
          child: SingleChildScrollView(child: FutureBuilder(future: docs, builder: (c, s) => s.hasError ? Muted('${tr('Не удалось загрузить')}: ${errText(s.error)}') : !s.hasData ? Muted(tr('Загружаем…')) : DocView(s.data![k]))),
        ),
        const Gap(12),
        FilledButton(onPressed: () { onAccept(); Navigator.pop(c); }, child: Text(tr('Принять и продолжить'))),
      ])));
}

Future<void> acceptDocs(Iterable<J> list) async {
  for (final d in list) {
    try {
      await pb.collection('document_acceptances').create(body: {'user': app.uid, 'document': d['id']});
    } catch (e) {
      if (errStatus(e) != 400) rethrow;
    }
  }
}

/// После входа: есть ли новые версии документов, с которыми человек ещё не согласился.
Future<void> checkDocs(BuildContext context) async {
  try {
    final d = await loadDocs();
    if (d.isEmpty) return;
    final acc = await pb.collection('document_acceptances').getFullList(filter: pf('user = {:u}', {'u': app.uid}), fields: 'document');
    final have = acc.map((a) => '${a.data['document']}').toSet();
    final fresh = d.values.where((x) => !have.contains(x['id'])).toList();
    if (fresh.isEmpty || !context.mounted) return;
    String name(String k) => DOC_KINDS.firstWhere((x) => x.$1 == k, orElse: () => (k, k, k)).$2;
    await sheet(context, (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(tr(acc.isEmpty ? 'Примите правила' : 'Обновлены правила')),
          Muted(fresh.map((x) => '${tr(name('${x['kind']}'))}, ${tr('версия')} ${x['version']}').join('\n'), align: TextAlign.center),
          const Gap(14),
          OutlinedButton(onPressed: () { Navigator.pop(c); Navigator.push(context, MaterialPageRoute(builder: (_) => const DocsScreen())); }, child: Text(tr('Прочитать'))),
          const Gap(8),
          FilledButton(onPressed: () async { if (await act(() => acceptDocs(fresh), tr('Спасибо, правила приняты')) && c.mounted) Navigator.pop(c); }, child: Text(tr('Принимаю'))),
        ]));
  } catch (_) {/* не мешаем работе, спросим при следующем входе */}
}

class DocsScreen extends StatelessWidget {
  const DocsScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('Документы'))),
        body: Loader<Map<String, J>>(
          load: loadDocs,
          build: (c, d, reload) => ListView(padding: const EdgeInsets.all(16), children: [
            ZCard(
              padding: EdgeInsets.zero,
              child: Column(children: [
                for (final x in DOC_KINDS)
                  ListTile(
                    title: Text(tr(x.$2), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text(d[x.$1] == null ? tr('нет') : '${tr('версия')} ${d[x.$1]!['version']}'),
                    trailing: const ZIcon(Icons.chevron_right),
                    onTap: () => Navigator.push(c, MaterialPageRoute(builder: (_) => Scaffold(appBar: AppBar(title: Text(tr(x.$2))), body: ListView(padding: const EdgeInsets.all(16), children: [DocView(d[x.$1])])))),
                  ),
              ]),
            ),
          ]),
        ),
      );
}

// ---------- Регистрация ----------
class RegisterScreen extends StatefulWidget {
  /// complete — аккаунт уже создан, осталось указать данные компании
  final bool complete;
  const RegisterScreen({super.key, this.complete = false});
  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  late String role = widget.complete ? (app.role ?? 'shop') : 'shop';
  late bool complete = widget.complete;
  final name = TextEditingController(), inn = TextEditingController(), addr = TextEditingController(), phone = TextEditingController(), pw = TextEditingController();
  bool agree = false, busy = false;
  String? err;

  Future<void> submit() async {
    final errs = <String>[];
    final n = name.text.trim(), i = digits(inn), a = addr.text.trim(), d = digits(phone);
    if (n.isEmpty) errs.add('название');
    if (i.length != 14) errs.add('ИНН/ПИН из 14 цифр');
    if (a.isEmpty) errs.add('адрес');
    if (!complete) {
      if (d.length != 9) errs.add('номер телефона');
      if (pw.text.length < 8) errs.add('пароль от 8 символов');
      if (!agree) errs.add('согласие с условиями');
    }
    if (errs.isNotEmpty) return setState(() => err = '${tr('Заполните:')} ${errs.map(tr).join(', ')}.');
    if (serverURL().isEmpty) return serverSheet(context, required: true);
    setState(() { err = null; busy = true; });
    try {
      if (!complete) {
        final p = fullPhone(d);
        // Новая регистрация всегда начинается без входа.
        pb.authStore.clear();
        try {
          await pb.collection('users').create(body: {'phone': p, 'name': n, 'role': role, 'password': pw.text, 'passwordConfirm': pw.text, 'language': lang});
        } catch (e) {
          // Номер уже есть: возможно, это прошлая незавершённая регистрация с тем же паролем.
          final taken = e is ClientException && e.response['data'] is Map && (e.response['data'] as Map)['phone'] != null;
          if (!taken) rethrow;
          try {
            await pb.collection('users').authWithPassword(p, pw.text);
          } catch (_) {
            throw Exception(tr('Этот номер уже зарегистрирован. Войдите или восстановите пароль.'));
          }
          if ('${pb.authStore.record?.data['company'] ?? ''}'.isNotEmpty) {
            pb.authStore.clear();
            throw Exception(tr('Этот номер уже зарегистрирован. Войдите или восстановите пароль.'));
          }
        }
        if (!pb.authStore.isValid) await pb.collection('users').authWithPassword(p, pw.text);
        app.me = pb.authStore.record!.toJson();
        app.role = '${app.me!['role']}';
        try {
          await acceptDocs((await loadDocs()).values);
        } catch (_) {}
        // Аккаунт уже есть. Если компания не сохранится, человек исправит данные и нажмёт ещё раз.
        setState(() => complete = true);
      }
      await pb.collection('companies').create(body: {'name': n, 'inn': i, 'address': a, 'phone': app.me!['phone']});
      await pb.collection('users').authRefresh();
      toast(tr('Заявка отправлена. Zakup.KG проверит компанию'));
      await app.afterLogin();
      if (mounted && Navigator.canPop(context)) Navigator.popUntil(context, (r) => r.isFirst);
    } catch (e) {
      setState(() {
        busy = false;
        err = errText(e) + (complete && app.me != null ? '. ${tr('Аккаунт уже создан: исправьте данные компании и нажмите ещё раз.')}' : '');
      });
      return;
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final shop = role == 'shop';
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('Регистрация')),
        leading: complete && widget.complete ? IconButton(icon: const ZIcon(Icons.arrow_back), onPressed: () => app.logout()) : null,
      ),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Text(tr(complete ? 'Осталось указать данные компании' : 'Добро пожаловать в B2B платформу!'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        const Gap(14),
        if (!complete) ...[
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [ButtonSegment(value: 'shop', label: Text(tr('Магазин'))), ButtonSegment(value: 'supplier', label: Text(tr('Поставщик')))],
            selected: {role},
            onSelectionChanged: (s) => setState(() => role = s.first),
          ),
          const Gap(14),
        ],
        TextField(controller: name, decoration: InputDecoration(prefixIcon: const ZIcon(Icons.storefront_outlined), hintText: tr(shop ? 'Название магазина' : 'Название поставщика'))),
        const Gap(10),
        TextField(controller: inn, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(14)], decoration: InputDecoration(prefixIcon: const ZIcon(Icons.badge_outlined), hintText: tr('ИНН / ПИН (14 цифр)'))),
        const Gap(10),
        TextField(controller: addr, decoration: InputDecoration(prefixIcon: const ZIcon(Icons.place_outlined), hintText: tr(shop ? 'Адрес магазина / доставки' : 'Адрес склада'))),
        if (!complete) ...[
          const Gap(10),
          phoneField(phone),
          const Gap(10),
          PasswordField(pw, hint: 'Придумайте пароль'),
          const Gap(6),
          Row(children: [
            Checkbox(value: agree, onChanged: (v) => v == true ? agreeSheet(context, 'agreement', () => setState(() => agree = true)) : setState(() => agree = false)),
            Expanded(child: GestureDetector(onTap: () => agreeSheet(context, 'agreement', () => setState(() => agree = true)), child: Text('${tr('Согласен с')} ${tr('условиями использования, публичной офертой и политикой конфиденциальности')}', style: TextStyle(color: zk(context).green, fontWeight: FontWeight.w600)))),
          ]),
        ],
        if (err != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(err!, style: TextStyle(color: zk(context).red, fontWeight: FontWeight.w700))),
        const Gap(16),
        FilledButton(onPressed: busy ? null : submit, child: Text(tr(busy ? 'Подождите…' : 'Зарегистрироваться'))),
      ]),
    );
  }
}
