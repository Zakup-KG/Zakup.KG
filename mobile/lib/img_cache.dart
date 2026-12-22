// Фото товаров, логотипы и аватары с сохранением в телефоне: открытое один раз фото при следующем запуске
// берётся с диска, а не скачивается заново. В браузере — обычная загрузка (кэширует сам браузер).
import 'package:material_ui/material_ui.dart';

import 'img_cache_web.dart' if (dart.library.io) 'img_cache_io.dart' as impl;

/// Картинка по адресу файла сервера, с сохранением в телефоне.
ImageProvider cachedImage(String url) => impl.cachedImage(url);

/// Стереть сохранённые картинки (при выходе из аккаунта).
Future<void> clearImageCache() => impl.clearImageCache();
