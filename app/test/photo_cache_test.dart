import 'dart:convert';

import 'package:dms_app/photo_cache.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('decodes once and returns the same bytes from the cache', () {
    final data = base64Encode([1, 2, 3, 4]);
    final first = PhotoCache.decode(data);
    expect(first, [1, 2, 3, 4]);
    expect(identical(PhotoCache.decode(data), first), isTrue, reason: 'cached, not decoded again');
  });

  test('invalid or missing data gives null instead of throwing', () {
    expect(PhotoCache.decode('not base64!!'), isNull);
    expect(PhotoCache.decode(null), isNull);
    expect(PhotoCache.decode(''), isNull);
    expect(PhotoCache.tryDecode('%%%'), isNull);
  });

  test('data URLs (the WhatsApp QR code) are decoded after the comma', () {
    expect(PhotoCache.decode('data:image/png;base64,${base64Encode([9, 8])}'), [9, 8]);
  });
}
