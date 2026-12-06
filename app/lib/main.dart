import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:media_kit/media_kit.dart';
import 'package:provider/provider.dart';

import 'api/api_client.dart';
import 'api/token_store.dart';
import 'models.dart';
import 'screens/alert_screen.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'state/auth_state.dart';
import 'state/live_state.dart';
import 'state/theme_state.dart';
import 'theme.dart';

final navigatorKey = GlobalKey<NavigatorState>();

/// Alert pop-ups appear only over the home screen. This observer tells the
/// root when another screen (settings, events, live view …) closes, so alerts
/// that arrived meanwhile are shown once the user is back home.
class HomeRouteWatcher extends NavigatorObserver {
  final onHome = <void Function()>[];

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (previousRoute?.isFirst == true) {
      for (final f in List.of(onHome)) {
        f();
      }
    }
  }

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) => didPop(route, previousRoute);
}

final homeRouteWatcher = HomeRouteWatcher();

/// True when nothing is open on top of the home screen.
bool get onHomeScreen => !(navigatorKey.currentState?.canPop() ?? false);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  MediaKit.ensureInitialized();

  final tokens = TokenStore();
  final api = ApiClient(tokens);
  final auth = AuthState(api, tokens)..init();

  runApp(MultiProvider(
    providers: [
      Provider.value(value: api),
      ChangeNotifierProvider.value(value: auth),
      ChangeNotifierProvider(create: (_) => LiveState(api)),
      ChangeNotifierProvider(create: (_) => ThemeState()..load()),
    ],
    child: const DmsApp(),
  ));
}

class DmsApp extends StatelessWidget {
  const DmsApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Driver Safety',
      navigatorKey: navigatorKey,
      navigatorObservers: [homeRouteWatcher],
      debugShowCheckedModeBanner: false,
      theme: buildTheme(Brightness.light),
      darkTheme: buildTheme(Brightness.dark),
      themeMode: context.watch<ThemeState>().mode,
      home: const _Root(),
    );
  }
}

/// Switches between sign-in and the app, and pops up the full-screen alert
/// whenever a new alert arrives.
class _Root extends StatefulWidget {
  const _Root();

  @override
  State<_Root> createState() => _RootState();
}

class _RootState extends State<_Root> {
  StreamSubscription<SafetyEvent>? _alerts;
  // One alert popup at a time: later alerts wait here instead of stacking.
  final _queue = <SafetyEvent>[];
  String? _showing;

  @override
  void initState() {
    super.initState();
    homeRouteWatcher.onHome.add(_showNext);
    final live = context.read<LiveState>();
    _alerts = live.newAlerts.listen((event) {
      // The open popup follows its own event (escalation, back to safe) by itself.
      if (_showing == event.id) return;
      _queue
        ..removeWhere((q) => q.id == event.id)
        ..add(event);
      _showNext();
    });
  }

  Future<void> _showNext() async {
    if (_showing != null) return;
    final live = context.read<LiveState>();
    // Another screen is open: keep the alerts until the user is back home.
    while (_queue.isNotEmpty && mounted && onHomeScreen) {
      final event = _queue.removeAt(0);
      // Skip alerts that cleared while they waited (the driver recovered or acknowledged).
      final stillRelevant = live.activeAlerts.any((a) => a.id == event.id) ||
          live.escalatedIds.contains(event.id) ||
          event.type == 'unverified_driver';
      final ctx = navigatorKey.currentContext;
      if (!stillRelevant || ctx == null || !ctx.mounted) continue;
      _showing = event.id;
      try {
        await showAlertPopup(ctx, event);
      } finally {
        _showing = null;
      }
    }
  }

  @override
  void dispose() {
    homeRouteWatcher.onHome.remove(_showNext);
    _alerts?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthState>();
    final live = context.read<LiveState>();
    switch (auth.status) {
      case AuthStatus.loading:
        return const Scaffold(body: Center(child: CircularProgressIndicator()));
      case AuthStatus.signedOut:
        live.stop();
        _queue.clear();
        return const LoginScreen();
      case AuthStatus.signedIn:
        live.start();
        return const HomeScreen();
    }
  }
}
