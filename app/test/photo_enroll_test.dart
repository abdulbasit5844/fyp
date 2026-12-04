import 'dart:async';
import 'dart:convert';

import 'package:dms_app/api/api_client.dart';
import 'package:dms_app/api/token_store.dart';
import 'package:dms_app/models.dart';
import 'package:dms_app/screens/enroll_dialog.dart';
import 'package:dms_app/state/live_state.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:material_ui/material_ui.dart';

// A real 1×1 PNG, so Image.memory can show it.
final png =
    base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGM4MS0FAAPsAcMKNRFCAAAAAElFTkSuQmCC');

class FakePicker extends ImagePickerPlatform {
  int galleryCalls = 0, cameraCalls = 0;

  @override
  bool supportsImageSource(ImageSource source) => true;

  @override
  Future<List<XFile>> getMultiImageWithOptions(
      {MultiImagePickerOptions options = const MultiImagePickerOptions()}) async {
    galleryCalls++;
    return [XFile.fromData(png, name: 'a.png'), XFile.fromData(png, name: 'b.png')];
  }

  @override
  Future<XFile?> getImageFromSource(
      {required ImageSource source, ImagePickerOptions options = const ImagePickerOptions()}) async {
    if (source == ImageSource.camera) cameraCalls++;
    return XFile.fromData(png, name: 'c.png');
  }
}

class FakeApi extends ApiClient {
  FakeApi() : super(TokenStore());
  final posts = <(String, Object?)>[];

  @override
  Future<dynamic> post(String path, [Object? body]) async {
    posts.add((path, body));
    return {'message': 'ok'};
  }
}

class FakeLive extends LiveState {
  FakeLive(super.api);
  final results = StreamController<EnrollmentUpdate>.broadcast();

  @override
  Stream<EnrollmentUpdate> get enrollment => results.stream;
}

/// Lets futures and a few frames run without fast-forwarding to the 45 s watchdog
/// (pumpAndSettle would, while the progress spinner animates).
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 5; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  late FakePicker picker;
  late FakeApi api;
  late FakeLive live;
  final driver = DriverProfile.fromJson({'id': 'd1', 'displayName': 'Sara'});

  setUp(() {
    picker = FakePicker();
    ImagePickerPlatform.instance = picker;
    api = FakeApi();
    live = FakeLive(api);
  });

  Future<Future<bool>> open(WidgetTester tester) async {
    late Future<bool> result;
    await tester.pumpWidget(MaterialApp(
      home: Builder(
        builder: (context) => TextButton(
          onPressed: () => result = showEnrollDialog(context, api, live, driver),
          child: const Text('enroll'),
        ),
      ),
    ));
    await tester.tap(find.text('enroll'));
    await tester.pumpAndSettle();
    return result;
  }

  testWidgets('offers the vehicle camera, the phone camera and the gallery', (tester) async {
    final result = await open(tester);
    expect(find.text('Vehicle camera'), findsOneWidget);
    expect(find.text("This phone's camera"), findsOneWidget);
    expect(find.text('Photo gallery'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10)); // dismiss: nothing happens
    await tester.pumpAndSettle();
    expect(await result, isFalse);
    expect(api.posts, isEmpty);
  });

  testWidgets('gallery photos are sent to the unit and the result is shown', (tester) async {
    final result = await open(tester);
    await tester.tap(find.text('Photo gallery'));
    await tester.pumpAndSettle();

    expect(picker.galleryCalls, 1, reason: 'the gallery opens straight away');
    expect(find.byType(Image), findsNWidgets(2));

    // A third photo from the phone's camera.
    await tester.tap(find.text('Take another'));
    await tester.pumpAndSettle();
    expect(picker.cameraCalls, 1);
    expect(find.byType(Image), findsNWidgets(3));

    await tester.tap(find.text('Enroll'));
    await settle(tester);
    expect(api.posts.single.$1, '/drivers/d1/enroll-photos');
    final sent = (api.posts.single.$2 as Map)['photos'] as List;
    expect(sent, hasLength(3));
    expect(base64Decode(sent.first as String), png);
    expect(find.textContaining('reading the face'), findsOneWidget);

    live.results.add(EnrollmentUpdate.result({
      'driverId': 'd1',
      'ok': true,
      'used': 2,
      'rejected': [
        {'index': 1, 'reason': 'too blurry'}
      ],
    }));
    await settle(tester);
    expect(find.textContaining('registered from 2 of 3 photos'), findsOneWidget);
    expect(find.text('Photo 2 not used: too blurry'), findsOneWidget);

    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(await result, isTrue);
  });

  testWidgets('a failure shows why, marks the photos and allows another try', (tester) async {
    await open(tester);
    await tester.tap(find.text('Photo gallery'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Enroll'));
    await settle(tester);

    live.results.add(EnrollmentUpdate.result({
      'driverId': 'd1',
      'ok': false,
      'error': 'None of the photos could be used',
      'rejected': [
        {'index': 0, 'reason': 'no face found'},
        {'index': 1, 'reason': 'no face found'}
      ],
    }));
    await settle(tester);
    expect(find.text('None of the photos could be used'), findsOneWidget);
    expect(find.text('Photo 1: no face found'), findsOneWidget);
    expect(find.byIcon(Icons.block), findsNWidgets(2));

    // Results for another driver are ignored; removing a photo clears the marks.
    live.results.add(EnrollmentUpdate.result({'driverId': 'other', 'ok': true}));
    await tester.pumpAndSettle();
    expect(find.text('Try again'), findsOneWidget);
    await tester.tap(find.byTooltip('Remove').first);
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.block), findsNothing);
    expect(find.byType(Image), findsOneWidget);

    await tester.tap(find.text('Try again'));
    await settle(tester);
    expect(api.posts, hasLength(2));
    expect(((api.posts.last.$2 as Map)['photos'] as List), hasLength(1));
  });

  testWidgets('no answer from the unit ends in a clear message, not an endless spinner', (tester) async {
    await open(tester);
    await tester.tap(find.text('Photo gallery'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Enroll'));
    await settle(tester);
    expect(find.textContaining('reading the face'), findsOneWidget);
    await tester.pump(const Duration(seconds: 46));
    await tester.pump();
    expect(find.textContaining('No answer from the vehicle unit'), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
  });
}
