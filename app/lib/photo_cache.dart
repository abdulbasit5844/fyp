import 'dart:convert';
import 'dart:typed_data';

/// Decodes the base64 JPEGs the backend sends (driver photos, unknown-person
/// photos, the WhatsApp QR code) once and remembers the bytes, so widgets that
/// rebuild on every live update do not decode the same image again. Invalid
/// data gives null instead of throwing inside build().
class PhotoCache {
  PhotoCache._();

  static const _maxEntries = 32;
  static final _cache = <String, Uint8List?>{}; // insertion order = age

  /// For data that changes on every message (enrollment camera frames): no caching.
  static Uint8List? tryDecode(String? base64Data) {
    if (base64Data == null || base64Data.isEmpty) return null;
    try {
      return base64Decode(base64Data);
    } on FormatException {
      return null;
    }
  }

  static Uint8List? decode(String? base64Data) {
    if (base64Data == null || base64Data.isEmpty) return null;
    // Data URLs ("data:image/png;base64,....") carry the bytes after the comma.
    final data = base64Data.startsWith('data:') ? base64Data.substring(base64Data.indexOf(',') + 1) : base64Data;
    if (_cache.containsKey(data)) {
      final bytes = _cache.remove(data);
      return _cache[data] = bytes; // move to the newest end
    }
    Uint8List? bytes;
    try {
      bytes = base64Decode(data);
    } on FormatException {
      bytes = null;
    }
    if (_cache.length >= _maxEntries) _cache.remove(_cache.keys.first);
    return _cache[data] = bytes;
  }
}
