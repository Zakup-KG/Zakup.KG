import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:zakup_kg/img_cache_io.dart';

// Фото скачивается один раз, дальше берётся из папки кэша, даже если сервер недоступен.
void main() {
  test('фото сохраняется в телефоне и второй раз берётся с диска', () async {
    final png = File('assets/icon.png').readAsBytesSync();
    var hits = 0;
    final server = await HttpServer.bind('127.0.0.1', 0);
    server.listen((r) {
      hits++;
      r.response.add(png);
      r.response.close();
    });
    final tmp = await Directory.systemTemp.createTemp('zk_img_test');
    imgCacheDirOverride = tmp;
    final url = 'http://127.0.0.1:${server.port}/api/files/products/abc/photo_x1y2.jpg?thumb=200x200';

    final a = await cachedBytes(url);
    expect(hits, 1);
    expect(a, png);
    expect(Directory('${tmp.path}/zk_img').listSync().length, 1);

    // Картинка с диска расшифровывается и рисуется
    final info = await _decode(DiskCachedImage(url));
    expect(info.image.width, greaterThan(0));

    await server.close(force: true); // сервер «пропал»
    final b = await cachedBytes(url);
    expect(b, png);
    expect(hits, 1);

    // Выход из аккаунта стирает сохранённые картинки
    await clearImageCache();
    expect(Directory('${tmp.path}/zk_img').existsSync(), false);

    await tmp.delete(recursive: true);
  });
}

Future<ImageInfo> _decode(ImageProvider p) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  final done = Completer<ImageInfo>();
  p.resolve(ImageConfiguration.empty).addListener(ImageStreamListener((i, _) => done.complete(i), onError: (e, _) => done.completeError(e)));
  return done.future;
}
