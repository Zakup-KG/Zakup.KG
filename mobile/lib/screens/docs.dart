// QR при доставке, накладная в PDF и отчёт в Excel.
import 'package:excel/excel.dart' as xl;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';

import '../core.dart';
import '../i18n.dart';
import '../ui.dart';

// =====================================================================
//                         QR ПРИ ДОСТАВКЕ
// =====================================================================
// В коде — id заказа и секретный код доставки: ZAKUP-DELIVERY:<id>.<код>. Секретный код видит только магазин
// (коллекция order_secrets); сервер принимает «доставлен» от доставщика только с этим кодом.
const _qrPrefix = 'ZAKUP-DELIVERY:';
String deliveryCode(J o, [String secret = '']) => '$_qrPrefix${o['id']}${secret.isNotEmpty ? '.$secret' : ''}';
RegExpMatch? _parseQR(String code) {
  final c = code.trim();
  if (!c.startsWith(_qrPrefix)) return null;
  return RegExp(r'^([a-z0-9]{15})(?:\.([a-z0-9]{4,20}))?$').firstMatch(c.substring(_qrPrefix.length));
}
String? orderIdFromCode(String code) => _parseQR(code)?.group(1);
String secretFromCode(String code) => _parseQR(code)?.group(2) ?? '';

/// Код у магазина: доставщик сканирует его, когда привёз заказ. В коде — секрет доставки, его грузим с сервера.
class DeliveryQr extends StatefulWidget {
  final J o;
  const DeliveryQr(this.o, {super.key});
  @override
  State<DeliveryQr> createState() => _DeliveryQrState();
}

class _DeliveryQrState extends State<DeliveryQr> {
  String? secret;

  @override
  void initState() {
    super.initState();
    pb.collection('order_secrets').getOne('${widget.o['id']}').then((r) {
      if (mounted) setState(() => secret = r.data['code']?.toString() ?? '');
    }, onError: (_) {
      if (mounted) setState(() => secret = '');
    });
  }

  @override
  Widget build(BuildContext context) => ZCard(
        child: Column(children: [
          Row(children: [ZIcon(Icons.qr_code_2, color: zk(context).green), const Gap(8), Expanded(child: Bold(tr('QR-подтверждение доставки'), size: 16))]),
          const Gap(12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16), border: Border.all(color: zk(context).line)),
            child: secret == null
                ? const SizedBox(width: 210, height: 210, child: Center(child: CircularProgressIndicator()))
                : QrImageView(data: deliveryCode(widget.o, secret!), size: 210, backgroundColor: Colors.white, semanticsLabel: tr('QR-код заказа')),
          ),
          const Gap(10),
          Muted(tr('Покажите код доставщику'), align: TextAlign.center, size: 14),
        ]),
      );
}

/// Сканер QR или штрихкода (barcode: true). Возвращает текст кода или null, если закрыли.
class ScanScreen extends StatefulWidget {
  final String title, hint;
  final bool barcode;
  const ScanScreen({super.key, this.title = 'Доставка по QR', this.hint = 'Наведите камеру на QR-код магазина', this.barcode = false});
  const ScanScreen.barcode({super.key, this.title = 'Сканер штрихкодов', this.hint = 'Штрихкод на упаковке (EAN-13)'}) : barcode = true;
  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  late final controller = MobileScannerController(formats: widget.barcode ? const [BarcodeFormat.ean13, BarcodeFormat.ean8, BarcodeFormat.upcA, BarcodeFormat.upcE, BarcodeFormat.code128] : const [BarcodeFormat.qrCode]);
  bool done = false;

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black,
        appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white, title: Text(tr(widget.title), style: const TextStyle(color: Colors.white)), actions: [
          IconButton(tooltip: tr('Фонарик'), icon: const ZIcon(Icons.flashlight_on_outlined), onPressed: () => controller.toggleTorch()),
        ]),
        body: Stack(children: [
          MobileScanner(
            controller: controller,
            onDetect: (c) {
              final v = c.barcodes.map((b) => b.rawValue).whereType<String>().firstOrNull;
              if (v == null || done) return;
              done = true;
              HapticFeedback.mediumImpact();
              Navigator.pop(context, v);
            },
            errorBuilder: (c, e) => Center(child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text('${tr('Камера недоступна')}: ${e.errorDetails?.message ?? e.errorCode.name}. ${tr('Разрешите доступ к камере в настройках телефона.')}', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white)),
            )),
          ),
          Center(child: Container(width: widget.barcode ? 290 : 250, height: widget.barcode ? 150 : 250, decoration: BoxDecoration(border: Border.all(color: const Color(0xFF03F48D), width: 3), borderRadius: BorderRadius.circular(22)))),
          Positioned(left: 24, right: 24, bottom: 48, child: Text(tr(widget.hint), textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700))),
        ]),
      );
}

// =====================================================================
//                         НАКЛАДНАЯ В PDF
// =====================================================================
pw.ThemeData? _theme;
Future<pw.ThemeData> _pdfTheme() async {
  if (_theme != null) return _theme!;
  final reg = pw.Font.ttf(await rootBundle.load('assets/fonts/Roboto-Regular.ttf'));
  final bold = pw.Font.ttf(await rootBundle.load('assets/fonts/Roboto-Medium.ttf'));
  return _theme = pw.ThemeData.withFont(base: reg, bold: bold);
}

Future<Uint8List> invoicePdf(J o) async {
  final theme = await _pdfTheme();
  const ink = PdfColor.fromInt(0xFF14201A), mut = PdfColor.fromInt(0xFF58645D), ln = PdfColor.fromInt(0xFFE4E9E5), gr = PdfColor.fromInt(0xFF16803C);
  final s = shopOf(o), sup = supOf(o), list = items(o);
  final sum = list.fold<num>(0, (a, l) => a + lineSum(l));
  pw.TextStyle st(double sz, {bool b = false, PdfColor c = ink}) => pw.TextStyle(fontSize: sz, fontWeight: b ? pw.FontWeight.bold : pw.FontWeight.normal, color: c);
  pw.Widget party(String h, J c) => pw.Expanded(child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
        pw.Text(tr(h), style: st(8, b: true, c: mut)),
        pw.Text('${c['name'] ?? ''}', style: st(10, b: true)),
        pw.Text('${tr('ИНН')} ${c['inn'] ?? ''}', style: st(8, c: mut)),
        pw.Text('${c['address'] ?? ''}', style: st(8, c: mut)),
      ]));
  pw.Widget sign(String h, String v) => pw.Expanded(child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
        pw.Text(tr(h), style: st(8, c: mut)),
        pw.Text(v, style: st(10, b: true)),
        pw.SizedBox(height: 18),
        pw.Container(height: .7, color: ln),
      ]));
  final doc = pw.Document(title: '${tr('Накладная №')} ${orderNo(o['number'])}', author: 'Zakup.KG', theme: theme);
  final when = '${o['accepted_at'] ?? ''}'.isNotEmpty ? o['accepted_at'] : o['created'];
  // Много товаров — несколько страниц: на одной странице длинная таблица раньше пропадала целиком, вместе с «Итого»
  doc.addPage(pw.MultiPage(
    pageFormat: PdfPageFormat.a5,
    margin: const pw.EdgeInsets.all(24),
    maxPages: 200,
    crossAxisAlignment: pw.CrossAxisAlignment.stretch,
    footer: (c) => pw.Row(mainAxisAlignment: pw.MainAxisAlignment.spaceBetween, children: [
      pw.Text(c.pagesCount > 1 ? '${c.pageNumber} / ${c.pagesCount}' : '', style: st(7, c: mut)),
      pw.Text('Zakup.KG', style: st(7, c: mut)),
    ]),
    build: (_) => [
      pw.Row(children: [pw.Expanded(child: pw.Text('${sup['name'] ?? ''}', style: st(13, b: true, c: gr))), pw.Text('№ ${orderNo(o['number'])}', style: st(9, c: mut))]),
      pw.SizedBox(height: 6),
      pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.end, children: [
        pw.Expanded(child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
          pw.Text('${dmy(when)}${'${o['delivery_date'] ?? ''}'.isNotEmpty ? ', ${tr('поставка')} ${dm(o['delivery_date'])}' : ''}', style: st(8, c: mut)),
          pw.Text(tr('Товарная накладная'), style: st(15, b: true)),
        ])),
        pw.Text('${fmt(sum)} ${tr('сом')}', style: st(15, b: true)),
      ]),
      pw.Divider(color: ln, height: 16),
      pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [party('Поставщик', sup), pw.SizedBox(width: 12), party('Получатель', s)]),
      pw.SizedBox(height: 10),
      pw.TableHelper.fromTextArray(
        border: null,
        headerStyle: st(8, b: true, c: mut),
        cellStyle: st(9),
        headerDecoration: const pw.BoxDecoration(border: pw.Border(bottom: pw.BorderSide(color: ln))),
        rowDecoration: const pw.BoxDecoration(border: pw.Border(bottom: pw.BorderSide(color: ln, width: .5))),
        cellAlignments: {0: pw.Alignment.centerLeft, 1: pw.Alignment.centerLeft, 2: pw.Alignment.centerRight, 3: pw.Alignment.centerRight, 4: pw.Alignment.centerRight},
        columnWidths: {0: const pw.FixedColumnWidth(26), 1: const pw.FlexColumnWidth(3), 2: const pw.FlexColumnWidth(1.2), 3: const pw.FlexColumnWidth(1.1), 4: const pw.FlexColumnWidth(1.3)},
        headers: ['№', tr('Наименование'), tr('Кол-во'), tr('Цена'), tr('Сумма')],
        data: [
          for (var k = 0; k < list.length; k++)
            ['${k + 1}', lineName(list[k]), tr(qtyText(list[k])), fmt(numOf(list[k]['price'])), fmt(lineSum(list[k]))],
        ],
      ),
      // Итог, оплата и подписи — одним куском, чтобы не разрывались между страницами
      pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: [
        pw.SizedBox(height: 6),
        pw.Row(children: [pw.Expanded(child: pw.Text(tr('Итого'), style: st(10, b: true))), pw.Text(fmt(sum), style: st(10, b: true))]),
        pw.SizedBox(height: 4),
        pw.Text('${tr('Оплата')}: ${tr(payWay(o)).toLowerCase()}', style: st(8, c: mut)),
        pw.SizedBox(height: 18),
        pw.Row(children: [sign(o['status'] == 'delivered' ? 'Доставил' : 'Доставщик', '${o['courier_name'] ?? ''}'.isEmpty ? '—' : '${o['courier_name']}'), pw.SizedBox(width: 16), sign('Принял', tr('Магазин'))]),
      ]),
    ],
  ));
  return doc.save();
}

/// Кнопка «Скачать PDF»: на телефоне открывает «Поделиться» (WhatsApp, Telegram, сохранить), в браузере скачивает файл.
class InvoicePdfButton extends StatefulWidget {
  final J o;
  const InvoicePdfButton(this.o, {super.key});
  @override
  State<InvoicePdfButton> createState() => _InvoicePdfButtonState();
}

class _InvoicePdfButtonState extends State<InvoicePdfButton> {
  bool busy = false;
  @override
  Widget build(BuildContext context) => FilledButton.icon(
        onPressed: busy ? null : () async {
          setState(() => busy = true);
          try {
            await Printing.sharePdf(bytes: await invoicePdf(widget.o), filename: 'Zakup-nakladnaya-${orderNo(widget.o['number'])}.pdf');
          } catch (e) {
            toast('${tr('Не удалось сделать накладную')}: ${errText(e)}', bad: true);
          }
          if (mounted) setState(() => busy = false);
        },
        icon: const ZIcon(Icons.picture_as_pdf_outlined),
        label: Text(tr(busy ? 'Готовим…' : 'Скачать PDF')),
      );
}

/// Накладная и кнопка PDF под ней
class InvoiceBlock extends StatelessWidget {
  final J o;
  const InvoiceBlock(this.o, {super.key});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [InvoiceCard(o), const Gap(10), InvoicePdfButton(o)]);
}

// =====================================================================
//                          ОТЧЁТ В EXCEL
// =====================================================================
/// r — данные отчёта поставщика (см. ReportScreen.load), period — подпись периода
Future<void> shareReportXlsx(J r, String period) async {
  final x = xl.Excel.createExcel();
  final first = x.getDefaultSheet() ?? 'Sheet1';
  xl.CellValue t(Object? v) => v is int ? xl.IntCellValue(v) : v is num ? xl.DoubleCellValue(v.toDouble()) : xl.TextCellValue('${v ?? ''}');
  void sheet(String name, List<List<Object?>> rows) {
    final s = x[name];
    for (final row in rows) {
      s.appendRow(row.map(t).toList());
    }
  }

  num n(Object? v) => numOf(v) == numOf(v).roundToDouble() ? numOf(v).round() : numOf(v);
  sheet('Итоги', [
    ['Показатель', 'Значение'],
    ['Период', period],
    ['Выручка, с', n(r['sum'])],
    ['Доставлено заказов', r['done']],
    ['Средний чек, с', n(r['avg'])],
    ['В работе', r['work']],
    ['Долг магазинов, с', n(r['debt'])],
    ['Отказов', r['rej']],
  ]);
  sheet('Заказы', [
    ['№', 'Магазин', 'Доставлен', 'Позиций', 'Сумма, с', 'Способ оплаты', 'Оплата', 'Доставщик'],
    for (final o in (r['doneList'] as List<J>))
      [orderNo(o['number']), '${shopOf(o)['name'] ?? ''}', dmy(o['delivered_at']), items(o).length, n(o['total']), o['payment'] == 'defer' ? 'в отсрочку' : 'сразу', o['paid'] == true ? 'оплачен' : 'долг', '${o['courier_name'] ?? ''}'],
  ]);
  sheet('Товары', [
    ['Товар', 'Количество', 'Ед.', 'Сумма, с'],
    for (final p in (r['prodRows'] as List<(String, num, String, num)>)) [p.$1, n(p.$2), p.$3, n(p.$4)],
  ]);
  sheet('Магазины', [
    ['Магазин', 'Заказов', 'Сумма, с'],
    for (final s in (r['shopRows'] as List<(String, int, num)>)) [s.$1, s.$2, n(s.$3)],
  ]);
  if (first != 'Итоги') x.delete(first);
  x.setDefaultSheet('Итоги');
  final bytes = x.encode();
  if (bytes == null) throw Exception(tr('Не удалось сделать Excel'));
  final name = 'Zakup-report-${todayISO()}.xlsx';
  await SharePlus.instance.share(ShareParams(
    files: [XFile.fromData(Uint8List.fromList(bytes), name: name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')],
    fileNameOverrides: [name],
  ));
}
