import 'package:dms_app/api/api_client.dart';
import 'package:dms_app/api/token_store.dart';
import 'package:dms_app/screens/power_controls.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

class FakeApi extends ApiClient {
  FakeApi() : super(TokenStore());
  final posts = <(String, Object?)>[];

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    posts.add((path, body));
    return {'message': 'Shutting down. Wait about 20 seconds, then unplug it.'};
  }
}

Widget wrap(FakeApi api, PowerControls w) => Provider<ApiClient>.value(
      value: api,
      child: MaterialApp(home: Scaffold(body: SingleChildScrollView(child: w))),
    );

void main() {
  testWidgets('turn off asks first, warns about a driver in the seat, then tells the unit', (tester) async {
    final api = FakeApi();
    await tester.pumpWidget(wrap(api, const PowerControls(online: true, driverInSeat: true)));

    await tester.tap(find.text('Turn off'));
    await tester.pumpAndSettle();
    expect(find.text('Turn off the vehicle unit?'), findsOneWidget);
    expect(find.textContaining("Someone is in the driver's seat"), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(api.posts, isEmpty, reason: 'cancel does nothing');

    await tester.tap(find.text('Turn off'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Turn off'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$1, '/system/power');
    expect(api.posts.single.$2, {'action': 'poweroff'});
    expect(find.textContaining('then unplug it'), findsOneWidget);
  });

  testWidgets('restart sends reboot; no driver warning when the seat is empty', (tester) async {
    final api = FakeApi();
    await tester.pumpWidget(wrap(api, const PowerControls(online: true, driverInSeat: false)));
    await tester.tap(find.text('Restart'));
    await tester.pumpAndSettle();
    expect(find.textContaining("driver's seat"), findsNothing);
    await tester.tap(find.widgetWithText(FilledButton, 'Restart'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$2, {'action': 'reboot'});
  });

  testWidgets('offline unit: buttons are disabled', (tester) async {
    final api = FakeApi();
    await tester.pumpWidget(wrap(api, const PowerControls(online: false, driverInSeat: false)));
    expect(find.text('The unit is offline.'), findsOneWidget);
    await tester.tap(find.text('Turn off'), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(find.text('Turn off the vehicle unit?'), findsNothing);
  });
}
