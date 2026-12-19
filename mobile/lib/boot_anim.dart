// Анимация запуска, как на сайте (/app/, «Boot Animation» из макета mockups/mvp.html):
// скобки логотипа съезжаются с краёв, в центре вспыхивает мятная точка, проводится линия со свечением,
// затем поднимается знак и появляются «Zakup.KG» и подпись. Тайминги и кривые — из app.css (.b-left … .boot-sub).
import 'package:material_ui/material_ui.dart';

import 'i18n.dart';

/// Полная длина анимации на сайте, с.
const double bootFullSeconds = 2.6;

const _mint = Color(0xFF03F48D);
const _ease = Cubic(.16, 1, .3, 1); // cubic-bezier(.16,1,.3,1) из app.css

/// [t] — секунды по шкале сайта (0…3.3). Значение анимации на отрезке [start, start+dur] с кривой [curve].
double _seg(double t, double start, double dur, [Curve curve = _ease]) => curve.transform(((t - start) / dur).clamp(0.0, 1.0));

/// Ключевые кадры: список (доля, значение), линейно между ними.
double _keys(double p, List<(double, double)> k) {
  if (p <= k.first.$1) return k.first.$2;
  for (var i = 1; i < k.length; i++) {
    if (p <= k[i].$1) {
      final a = k[i - 1], b = k[i];
      return a.$2 + (b.$2 - a.$2) * ((p - a.$1) / (b.$1 - a.$1));
    }
  }
  return k.last.$2;
}

class BootAnimation extends StatelessWidget {
  final double t; // секунды по шкале сайта
  final Color fg; // цвет скобок и названия
  const BootAnimation({super.key, required this.t, this.fg = Colors.white});

  @override
  Widget build(BuildContext context) {
    final lift = -14 * _seg(t, 2.2, .6); // bootLift
    final title = _seg(t, 2.2, .5); // upIn
    final subP = ((t - 2.35) / .95).clamp(0.0, 1.0); // subInOut
    final subO = _keys(subP, [(0, 0), (.35, 1), (.7, 1), (1, 0)]);
    final subY = _keys(subP, [(0, 8), (.35, 0), (1, 0)]);
    return Transform.translate(
      offset: Offset(0, lift),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        SizedBox(width: 150, height: 110, child: CustomPaint(painter: _MarkPainter(t, fg))),
        const SizedBox(height: 14),
        Opacity(
          opacity: title,
          child: Transform.translate(
            offset: Offset(0, 14 * (1 - title)),
            child: Text.rich(TextSpan(children: [TextSpan(text: 'Zakup'), TextSpan(text: '.KG', style: TextStyle(color: _mint))]),
                style: TextStyle(color: fg, fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: -1.2)),
          ),
        ),
        const SizedBox(height: 14),
        Opacity(
          opacity: subO,
          child: Transform.translate(
            offset: Offset(0, subY),
            child: Text(tr('B2B Экосистема Поставок'), style: TextStyle(color: fg.withValues(alpha: .6), fontSize: 14, fontWeight: FontWeight.w600, letterSpacing: .3)),
          ),
        ),
      ]),
    );
  }
}

class _MarkPainter extends CustomPainter {
  final double t;
  final Color fg;
  _MarkPainter(this.t, this.fg);

  // Логотип в координатах SVG сайта: viewBox="100 212 824 600"
  static final Path _left = Path()
    ..moveTo(127.008, 239.197)
    ..lineTo(339.349, 239.197)
    ..lineTo(339.349, 308.386)
    ..lineTo(198.45, 308.386)
    ..lineTo(198.45, 715.614)
    ..lineTo(339.349, 715.614)
    ..lineTo(339.349, 784.803)
    ..lineTo(127.008, 784.803)
    ..close();
  static final Path _right = Path()
    ..moveTo(896.992, 784.803)
    ..lineTo(684.651, 784.803)
    ..lineTo(684.651, 715.614)
    ..lineTo(825.55, 715.614)
    ..lineTo(825.55, 308.386)
    ..lineTo(684.651, 308.386)
    ..lineTo(684.651, 239.197)
    ..lineTo(896.992, 239.197)
    ..close();
  static const _line = Rect.fromLTWH(261.953, 478.395, 500.093, 69.1892);

  @override
  void paint(Canvas canvas, Size size) {
    // Как SVG по умолчанию (xMidYMid meet): вписать 824×600 в размер виджета по центру
    final s = (size.width / 824).clamp(0.0, size.height / 600);
    canvas.translate((size.width - 824 * s) / 2, (size.height - 600 * s) / 2);
    canvas.scale(s);
    canvas.translate(-100, -212);

    // Скобки: съезжаются с краёв (bLeft/bRight, .2 с + .8 с)
    final b = _seg(t, .2, .8);
    for (final (path, dir) in [(_left, 1.0), (_right, -1.0)]) {
      canvas.save();
      canvas.translate(dir * 255 * (1 - b), 0);
      canvas.drawPath(path, Paint()..color = fg.withValues(alpha: b));
      canvas.restore();
    }

    // Точка: вспышка (bDot, 1 с + .5 с)
    final dp = ((t - 1.0) / .5).clamp(0.0, 1.0);
    if (dp > 0 && dp < 1) {
      final o = _keys(dp, [(0, 0), (.25, 1), (.45, .25), (.65, 1), (1, 0)]);
      final sc = _keys(dp, [(0, .2), (.25, 1.4), (.65, 1.2), (1, 1)]);
      canvas.drawCircle(const Offset(512, 513), 26 * sc, Paint()..color = _mint.withValues(alpha: o));
    }

    // Свечение под линией (bGlow, 1,6 с + .6 с)
    final gp = ((t - 1.6) / .6).clamp(0.0, 1.0);
    if (gp > 0) {
      final o = _keys(gp, [(0, 0), (.45, 1), (1, .55)]);
      final sx = _keys(gp, [(0, .3), (.45, 1.05), (1, 1)]);
      final r = Rect.fromCenter(center: _line.center, width: _line.width * sx, height: _line.height);
      canvas.drawRRect(RRect.fromRectAndRadius(r.inflate(6), const Radius.circular(8)),
          Paint()
            ..color = _mint.withValues(alpha: o * .9)
            ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 28));
    }

    // Линия: проводится из центра (bLine, 1,4 с + .5 с)
    final l = _seg(t, 1.4, .5);
    if (l > 0) {
      final r = Rect.fromCenter(center: _line.center, width: _line.width * l, height: _line.height);
      canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(2)), Paint()..color = _mint);
    }
  }

  @override
  bool shouldRepaint(_MarkPainter old) => old.t != t || old.fg != fg;
}

