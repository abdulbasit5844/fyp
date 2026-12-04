import 'package:dms_app/api/api_client.dart';
import 'package:dms_app/api/token_store.dart';
import 'package:dms_app/models.dart';
import 'package:dms_app/screens/phone_notifications_screen.dart';
import 'package:dms_app/state/auth_state.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

class FakeApi extends ApiClient {
  FakeApi() : super(TokenStore());
  final posts = <String>[];
  String topic = 'dms-abc123';

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async => {'phoneTopic': topic, 'phoneServer': 'https://ntfy.sh'};

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    posts.add(path);
    if (path == '/config/phone-topic') topic = 'dms-new456';
    return {'phoneTopic': topic, 'phoneServer': 'https://ntfy.sh', 'message': 'Sent'};
  }
}

void main() {
  testWidgets('shows the private topic, sends a test and makes a new topic', (tester) async {
    final api = FakeApi();
    final auth = AuthState(api, TokenStore())..user = User('u1', 'Owner', 'o@x.com', 'owner');
    await tester.pumpWidget(MultiProvider(
      providers: [Provider<ApiClient>.value(value: api), ChangeNotifierProvider.value(value: auth)],
      child: const MaterialApp(home: PhoneNotificationsScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('dms-abc123'), findsOneWidget);
    expect(find.textContaining('Install "ntfy"'), findsOneWidget);

    await tester.ensureVisible(find.text('Send test notification'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Send test notification'));
    await tester.pumpAndSettle();
    expect(api.posts, ['/config/phone-test']);
    expect(find.textContaining('Test sent'), findsOneWidget);

    await tester.ensureVisible(find.text('Make a new topic'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Make a new topic'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New topic'));
    await tester.pumpAndSettle();
    expect(find.text('dms-new456'), findsOneWidget);
  });
}
