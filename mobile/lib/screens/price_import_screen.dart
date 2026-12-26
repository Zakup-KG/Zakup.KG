// Прайс из Excel в приложении: шаблон, выбор файла, проверка изменений и сохранение. Как на сайте.
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';

import '../core.dart';
import '../i18n.dart';
import '../price_import.dart';
import '../state.dart';
import '../ui.dart';
import 'home.dart';

Future<List<J>> _myProducts() async =>
    (await pb.collection('products').getFullList(batch: 500, filter: pf('supplier = {:s} && archived = false', {'s': app.co!['id']}), sort: 'name')).map((r) => r.toJson()).toList();

String _catName(Object? id) => '${app.cats.firstWhere((c) => c['id'] == id, orElse: () => {})['name'] ?? ''}';

/// Окно «Прайс из Excel»: скачать шаблон или выбрать файл.
void priceImportSheet(BuildContext context) {
  if (!app.working) return toast(tr('Товары можно загружать после проверки компании'));
  sheet(context, (c) {
    var busy = false;
    return StatefulBuilder(builder: (c, set) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SheetTitle(tr('Прайс из Excel')),
          Muted(tr('Скачайте шаблон: в нём ваши товары. Поменяйте цены, допишите новые товары и загрузите файл обратно. Перед сохранением покажем, что изменится.'), align: TextAlign.center),
          const Gap(14),
          OutlinedButton.icon(
            onPressed: busy ? null : () async {
              set(() => busy = true);
              try {
                final bytes = priceTemplate(await _myProducts(), _catName);
                final name = 'Zakup-price-${todayISO()}.xlsx';
                await SharePlus.instance.share(ShareParams(
                  files: [XFile.fromData(Uint8List.fromList(bytes), name: name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')],
                  fileNameOverrides: [name],
                ));
              } catch (e) {
                toast('${tr('Не удалось сделать шаблон')}: ${errText(e)}', bad: true);
              }
              if (c.mounted) set(() => busy = false);
            },
            icon: const ZIcon(Icons.download_outlined),
            label: Text(tr('Скачать шаблон')),
          ),
          const Gap(8),
          FilledButton.icon(
            onPressed: busy ? null : () async {
              final files = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: ['xlsx', 'csv']);
              if (files.isEmpty) return;
              set(() => busy = true);
              List<List<Object?>> rows;
              try {
                rows = readPriceFile(await files.first.readAsBytes(), files.first.name);
              } catch (_) {
                toast(tr('Не удалось прочитать файл. Сохраните его в Excel как .xlsx и попробуйте ещё раз'), bad: true);
                if (c.mounted) set(() => busy = false);
                return;
              }
              ImpResult? r;
              try {
                r = parsePriceRows(rows, await _myProducts(), app.cats);
              } catch (e) {
                toast(errText(e), bad: true);
                if (c.mounted) set(() => busy = false);
                return;
              }
              if (r == null) {
                toast(tr('В файле нет колонок «Название» и «Цена». Скачайте шаблон и заполните его'), bad: true);
                if (c.mounted) set(() => busy = false);
                return;
              }
              if (!c.mounted) return;
              Navigator.pop(c);
              if (context.mounted) Navigator.push(context, MaterialPageRoute(builder: (_) => PriceImportScreen(r!)));
            },
            icon: const ZIcon(Icons.table_view_outlined),
            label: Text(tr(busy ? 'Читаем файл…' : 'Выбрать файл')),
          ),
          const Gap(8),
          OutlinedButton(onPressed: () => Navigator.pop(c), child: Text(tr('Отмена'))),
        ]));
  });
}

/// Проверка прайса перед сохранением: что изменится, что добавится, что не загрузится.
class PriceImportScreen extends StatefulWidget {
  final ImpResult r;
  const PriceImportScreen(this.r, {super.key});
  @override
  State<PriceImportScreen> createState() => _PriceImportScreenState();
}

class _PriceImportScreenState extends State<PriceImportScreen> {
  final off = <String>{};
  String cat = '';
  bool saving = false;

  ImpResult get r => widget.r;
  bool on(String k) => !off.contains(k);
  String pr(num n) => '${fmt(n)} с';

  Future<void> save(bool needCat) async {
    if (needCat && cat.isEmpty) return toast(tr('Выберите категорию для новых товаров без категории'), bad: true);
    final ops = <void Function(dynamic)>[];
    for (var i = 0; i < r.upd.length; i++) {
      if (!on('u$i')) continue;
      final u = r.upd[i];
      ops.add((b) => b.collection('products').update('${u.p['id']}', body: {'price': u.price, 'in_stock': u.avail}));
    }
    for (var i = 0; i < r.add.length; i++) {
      if (!on('a$i')) continue;
      final a = r.add[i];
      ops.add((b) => b.collection('products').create(body: {
            'supplier': app.co!['id'], 'name': a.name, 'barcode': a.code, 'category': a.cat.isNotEmpty ? a.cat : cat, 'volume': a.vol, 'volume_unit': a.unit,
            'pack_type': a.type, 'pack_qty': a.pack, 'price': a.price, 'in_stock': false, 'returnable': true, 'is_new': true, 'description': '',
          }));
    }
    setState(() => saving = true);
    var done = 0;
    for (var i = 0; i < ops.length; i += 50) {
      final b = pb.createBatch();
      for (final f in ops.skip(i).take(50)) {
        f(b);
      }
      try {
        // Сервер просит подождать (слишком частые запросы) — та же часть ещё раз через 3 секунды
        for (var n = 0;; n++) {
          try {
            await b.send();
            break;
          } catch (e) {
            if (n >= 4 || !tooOften(e)) rethrow;
            await Future<void>.delayed(const Duration(seconds: 3));
          }
        }
        done += (ops.length - i) < 50 ? ops.length - i : 50;
      } catch (e) {
        toast('${done > 0 ? '${tr('Сохранено')} $done ${tr('из')} ${ops.length}. ' : ''}${tr('Остальное не сохранилось')}: ${errText(e)}', bad: true);
        tickOf('products').value++;
        if (mounted) Navigator.pop(context);
        return;
      }
    }
    tickOf('products').value++;
    toast('${tr('Прайс загружен')}: $done ${tr(plural(done, 'товар', 'товара', 'товаров'))}');
    if (mounted) Navigator.pop(context);
  }

  Widget _row(String k, Widget body, Widget trail) => CheckboxListTile(
        value: on(k),
        onChanged: saving ? null : (v) => setState(() => v == true ? off.remove(k) : off.add(k)),
        controlAffinity: ListTileControlAffinity.leading,
        contentPadding: EdgeInsets.zero,
        dense: true,
        title: Row(children: [Expanded(child: body), const Gap(8), trail]),
      );

  Widget _head(String t) => Padding(padding: const EdgeInsets.only(top: 14, bottom: 4), child: Bold(t, size: 15));

  @override
  Widget build(BuildContext context) {
    final z = zk(context);
    var nU = 0, nA = 0;
    for (var i = 0; i < r.upd.length; i++) {
      if (on('u$i')) nU++;
    }
    var needCat = false;
    for (var i = 0; i < r.add.length; i++) {
      if (on('a$i')) {
        nA++;
        if (r.add[i].cat.isEmpty) needCat = true;
      }
    }
    final n = nU + nA;
    return Scaffold(
      appBar: AppBar(title: Text(tr('Проверьте прайс'))),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton(
            onPressed: n == 0 || saving ? null : () => save(needCat),
            child: Text(saving ? tr('Сохраняем…') : n == 0 ? tr('Сохранить') : '${tr('Сохранить')}: $n ${tr(plural(n, 'товар', 'товара', 'товаров'))}'),
          ),
        ),
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
        if (r.upd.isEmpty && r.add.isEmpty && r.bad.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 24), child: Muted(tr('Изменений нет'), align: TextAlign.center)),
        if (r.upd.isNotEmpty) ...[
          _head('${tr('Изменятся')}: ${r.upd.length}'),
          for (var i = 0; i < r.upd.length; i++)
            _row(
              'u$i',
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(nameVol(r.upd[i].p), style: const TextStyle(fontWeight: FontWeight.w700)),
                if (r.upd[i].avail != (r.upd[i].p['in_stock'] == true)) Muted(tr(r.upd[i].avail ? 'будет в наличии' : 'не будет в наличии'), size: 12),
              ]),
              r.upd[i].price != numOf(r.upd[i].p['price'])
                  ? Text.rich(TextSpan(children: [TextSpan(text: '${pr(numOf(r.upd[i].p['price']))} → ', style: TextStyle(color: z.muted)), TextSpan(text: pr(r.upd[i].price), style: const TextStyle(fontWeight: FontWeight.w800))]))
                  : Bold(pr(r.upd[i].price)),
            ),
        ],
        if (r.add.isNotEmpty) ...[
          _head('${tr('Новые товары')}: ${r.add.length}'),
          for (var i = 0; i < r.add.length; i++)
            _row(
              'a$i',
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${r.add[i].name}${r.add[i].vol > 0 ? ', ${_vol(r.add[i].vol)} ${VOL_U[r.add[i].unit] ?? ''}' : ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                Muted(r.add[i].cat.isNotEmpty ? tr(_catName(r.add[i].cat)) : r.add[i].catText.isNotEmpty ? '${tr('нет категории')} «${r.add[i].catText}»' : tr('без категории'), size: 12),
              ]),
              Row(mainAxisSize: MainAxisSize.min, children: [const Pill('новый', 'work'), const Gap(6), Bold(pr(r.add[i].price))]),
            ),
        ],
        if (r.bad.isNotEmpty) ...[
          _head('${tr('Не загрузятся')}: ${r.bad.length}'),
          for (final b in r.bad)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Text.rich(TextSpan(children: [
                TextSpan(text: '${tr('Строка')} ${b.line}: ', style: const TextStyle(fontWeight: FontWeight.w800)),
                TextSpan(text: b.name),
                TextSpan(text: ' — ${tr(b.why)}', style: TextStyle(color: z.red)),
              ])),
            ),
        ],
        if (r.same > 0) Padding(padding: const EdgeInsets.only(top: 14), child: Muted('${tr('Без изменений')}: ${tr(posWord(r.same))}', align: TextAlign.center, size: 12)),
        if (needCat) ...[
          _head(tr('Категория для товаров без категории')),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final k in app.cats) ChoiceChip(label: Text(tr('${k['name']}')), selected: k['id'] == cat, onSelected: saving ? null : (_) => setState(() => cat = '${k['id']}')),
          ]),
        ],
        if (nA > 0) Padding(padding: const EdgeInsets.only(top: 14), child: Muted(tr('Новые товары магазины увидят, когда вы добавите к ним фото и включите «В наличии».'), align: TextAlign.center, size: 12)),
      ]),
    );
  }

  String _vol(double v) => v == v.roundToDouble() ? v.round().toString() : v.toString().replaceAll('.', ',');
}
