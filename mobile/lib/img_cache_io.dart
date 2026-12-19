// Хранилище картинок в папке кэша приложения. Имя файла на сервере меняется при каждой загрузке нового фото
// (PocketBase добавляет к имени случайный хвост), поэтому файл по одному адресу никогда не меняется:
// сохранённую копию можно брать без проверки на сервере. Папка не растёт бесконечно: больше 150 МБ —
// удаляем давно не открытые, пока не останется 100 МБ. Телефон тоже может очистить кэш сам, это не страшно.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

ImageProvider cachedImage(String url) => DiskCachedImage(url);

/// Папка для тестов; в приложении — папка кэша приложения.
@visibleForTesting
Directory? imgCacheDirOverride;

final http.Client _client = http.Client();
Future<Directory>? _dirF;

Future<Directory> _dir() => _dirF ??= () async {
      final base = imgCacheDirOverride ?? await getApplicationCacheDirectory();
      final d = Directory('${base.path}/zk_img');
      await d.create(recursive: true);
      _prune(d); // не ждём: чистка идёт в фоне
      return d;
    }();

Future<void> clearImageCache() async {
  try {
    final d = await _dir();
    _dirF = null; // папка создастся заново при следующей картинке
    await d.delete(recursive: true);
  } catch (_) {}
  PaintingBinding.instance.imageCache.clear(); // и из памяти
}

// Имя файла — FNV-1a 64 от адреса (адреса длинные, и в них есть символы, недопустимые в имени файла).
String _name(String url) {
  var h = 0xcbf29ce484222325;
  for (final c in url.codeUnits) {
    h ^= c;
    h *= 0x100000001b3; // 64-битное переполнение — так и задумано
  }
  return '${h.toUnsigned(64).toRadixString(16)}.img';
}

/// Байты картинки: с диска, если уже скачана, иначе с сервера (и сохранить).
@visibleForTesting
Future<Uint8List> cachedBytes(String url) async {
  final d = await _dir();
  final f = File('${d.path}/${_name(url)}');
  try {
    if (await f.exists()) {
      final b = await f.readAsBytes();
      if (b.isNotEmpty) {
        f.setLastModified(DateTime.now()).ignore(); // для чистки: недавно открытые остаются
        return b;
      }
    }
  } catch (_) {/* файл повреждён или недоступен — скачаем заново */}
  final r = await _client.get(Uri.parse(url));
  if (r.statusCode != 200 || r.bodyBytes.isEmpty) throw Exception('Картинка не загрузилась (${r.statusCode})');
  try {
    // Сначала во временный файл, потом переименовать: оборванная запись не оставит половину картинки
    final tmp = File('${f.path}.${DateTime.now().microsecondsSinceEpoch}.part');
    await tmp.writeAsBytes(r.bodyBytes, flush: true);
    await tmp.rename(f.path);
  } catch (_) {/* не сохранилось (нет места) — покажем без сохранения */}
  return r.bodyBytes;
}

Future<void> _prune(Directory d) async {
  try {
    final files = <File, FileStat>{};
    var total = 0;
    await for (final e in d.list()) {
      if (e is! File) continue;
      final s = await e.stat();
      files[e] = s;
      total += s.size;
    }
    if (total < 150 << 20) return;
    final old = files.entries.toList()..sort((a, b) => a.value.modified.compareTo(b.value.modified));
    for (final e in old) {
      if (total < 100 << 20) break;
      total -= e.value.size;
      await e.key.delete().catchError((_) => e.key);
    }
  } catch (_) {}
}

class DiskCachedImage extends ImageProvider<DiskCachedImage> {
  final String url;
  const DiskCachedImage(this.url);

  @override
  Future<DiskCachedImage> obtainKey(ImageConfiguration configuration) => SynchronousFuture(this);

  @override
  ImageStreamCompleter loadImage(DiskCachedImage key, ImageDecoderCallback decode) =>
      MultiFrameImageStreamCompleter(codec: _load(decode), scale: 1.0, debugLabel: url);

  Future<ui.Codec> _load(ImageDecoderCallback decode) async {
    final bytes = await cachedBytes(url);
    try {
      return await decode(await ui.ImmutableBuffer.fromUint8List(bytes));
    } catch (e) {
      // Сохранённый файл не картинка (повреждён) — удалить, в следующий раз скачается заново
      try {
        await File('${(await _dir()).path}/${_name(url)}').delete();
      } catch (_) {}
      rethrow;
    }
  }

  @override
  bool operator ==(Object other) => other is DiskCachedImage && other.url == url;
  @override
  int get hashCode => url.hashCode;
}
