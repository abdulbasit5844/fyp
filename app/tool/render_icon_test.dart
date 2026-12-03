// Renders every launcher icon from AppMarkPainter (lib/widgets.dart), straight into
// ios/, android/ and web/. Run from app/:
//   flutter test tool/render_icon_test.dart && python3 tool/rgba_to_png.py
// Opaque icons are written as raw RGBA (build/icon/*.rgba) and converted to RGB PNGs by
// the Python script: the App Store rejects icons with an alpha channel.
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:dms_app/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

Future<ui.Image> draw(int px, AppMarkPainter painter) {
  final recorder = ui.PictureRecorder();
  painter.paint(ui.Canvas(recorder), ui.Size(px.toDouble(), px.toDouble()));
  return recorder.endRecording().toImage(px, px);
}

/// Opaque icon: raw pixels + a job line for rgba_to_png.py.
Future<void> opaque(String dest, int px, [AppMarkPainter painter = const AppMarkPainter()]) async {
  final bytes = await (await draw(px, painter)).toByteData(format: ui.ImageByteFormat.rawRgba);
  final raw = 'build/icon/${dest.replaceAll('/', '_')}.rgba';
  File(raw)
    ..createSync(recursive: true)
    ..writeAsBytesSync(bytes!.buffer.asUint8List());
  jobs.add('$raw $px $dest');
}

/// Icon with transparency (Android's adaptive foreground), written as PNG directly.
Future<void> transparent(String dest, int px, AppMarkPainter painter) async {
  final png = await (await draw(px, painter)).toByteData(format: ui.ImageByteFormat.png);
  File(dest).writeAsBytesSync(png!.buffer.asUint8List());
}

final jobs = <String>[];

void main() {
  test('render launcher icons', () async {
    // iOS: every size listed in the asset catalogue.
    const ios = 'ios/Runner/Assets.xcassets/AppIcon.appiconset';
    final images = (jsonDecode(File('$ios/Contents.json').readAsStringSync())['images'] as List).cast<Map>();
    for (final i in images) {
      final pt = double.parse((i['size'] as String).split('x').first);
      final scale = int.parse((i['scale'] as String).replaceAll('x', ''));
      await opaque('$ios/${i['filename']}', (pt * scale).round());
    }

    // Android: legacy square icons, and adaptive icon layers (108 dp, symbol in the 66 dp safe zone).
    const res = 'android/app/src/main/res';
    const densities = {'mdpi': 1.0, 'hdpi': 1.5, 'xhdpi': 2.0, 'xxhdpi': 3.0, 'xxxhdpi': 4.0};
    for (final MapEntry(key: d, value: f) in densities.entries) {
      await opaque('$res/mipmap-$d/ic_launcher.png', (48 * f).round());
      await opaque('$res/mipmap-$d/ic_launcher_background.png', (108 * f).round(), const AppMarkPainter(symbolScale: 0));
      await transparent('$res/mipmap-$d/ic_launcher_foreground.png', (108 * f).round(),
          const AppMarkPainter(background: null, symbolScale: 0.66));
    }

    // Web: regular and "maskable" (symbol inside the central 80 %) icons, and the favicon.
    await opaque('web/icons/Icon-192.png', 192);
    await opaque('web/icons/Icon-512.png', 512);
    await opaque('web/icons/Icon-maskable-192.png', 192, const AppMarkPainter(symbolScale: 0.8));
    await opaque('web/icons/Icon-maskable-512.png', 512, const AppMarkPainter(symbolScale: 0.8));
    await opaque('web/favicon.png', 32);

    File('build/icon/jobs.txt').writeAsStringSync(jobs.join('\n'));
  });
}
