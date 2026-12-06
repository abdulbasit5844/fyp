import 'package:dms_app/api/token_store.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a Tailscale address saved earlier goes back to the same-network default', () {
    expect(TokenStore.usableServer('http://100.123.108.74:3000'), TokenStore.defaultServer);
    expect(TokenStore.usableServer(null), TokenStore.defaultServer);
    expect(TokenStore.usableServer('http://10.204.129.249:3000'), 'http://10.204.129.249:3000');
    expect(TokenStore.usableServer('http://raspberrypi.local:3000'), 'http://raspberrypi.local:3000');
    expect(TokenStore.usableServer('http://100.20.1.1:3000'), 'http://100.20.1.1:3000'); // not Tailscale's range
  });
}
