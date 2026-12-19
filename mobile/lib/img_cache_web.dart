import 'package:material_ui/material_ui.dart';

ImageProvider cachedImage(String url) => NetworkImage(url);

Future<void> clearImageCache() async {}
