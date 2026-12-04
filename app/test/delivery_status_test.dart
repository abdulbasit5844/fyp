import 'package:dms_app/models.dart';
import 'package:flutter_test/flutter_test.dart';

AlertDelivery d(String status, [String? error]) => AlertDelivery.fromJson(
    {'channel': 'whatsapp', 'alertType': 'escalation', 'deliveryStatus': status, 'error': error});

void main() {
  test('a message waiting for the internet says it will still be sent', () {
    final waiting = d('pending', 'WhatsApp is offline (no internet on the vehicle unit?)');
    expect(waiting.waitingForInternet, isTrue);
    expect(waiting.statusText, contains('will be sent when the vehicle unit is back online'));
  });

  test('sent, in progress and failed read plainly', () {
    expect(d('sent').statusText, 'sent');
    expect(d('pending').waitingForInternet, isFalse);
    expect(d('pending').statusText, 'sending…');
    expect(d('failed', 'Email not configured').statusText, 'failed — Email not configured');
  });
}
