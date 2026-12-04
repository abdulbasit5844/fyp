import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../state/auth_state.dart';
import '../widgets.dart';

/// Alerts that ring the phone with the screen off, through the free ntfy app:
/// the vehicle unit posts each alert and escalation to a private topic that
/// this phone subscribes to.
class PhoneNotificationsScreen extends StatefulWidget {
  const PhoneNotificationsScreen({super.key});

  @override
  State<PhoneNotificationsScreen> createState() => _PhoneNotificationsScreenState();
}

class _PhoneNotificationsScreenState extends State<PhoneNotificationsScreen> {
  String? _topic, _server, _error;
  bool _busy = false;

  ApiClient get _api => context.read<ApiClient>();

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _apply(dynamic json) => setState(() {
        _topic = json['phoneTopic'] as String?;
        _server = json['phoneServer'] as String? ?? 'https://ntfy.sh';
        _error = null;
      });

  Future<void> _load() async {
    try {
      _apply(await _api.get('/config'));
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  void _snack(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
    } catch (e) {
      if (mounted) _snack(e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _copy() async {
    await Clipboard.setData(ClipboardData(text: _topic!));
    if (mounted) _snack('Topic copied');
  }

  Future<void> _test() => _run(() async {
        await _api.post('/config/phone-test');
        if (mounted) _snack('Test sent: your phone should ring in a few seconds');
      });

  Future<void> _newTopic() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Make a new topic?'),
        content: const Text('Phones subscribed to the current topic stop getting notifications. '
            'Every phone must subscribe to the new one.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('New topic')),
        ],
      ),
    );
    if (ok == true) await _run(() async => _apply(await _api.post('/config/phone-topic')));
  }

  @override
  Widget build(BuildContext context) {
    final owner = context.read<AuthState>().user?.isOwner ?? false;
    final text = Theme.of(context).textTheme;
    final custom = _server != null && _server != 'https://ntfy.sh';

    return Scaffold(
      appBar: AppBar(title: const Text('Phone notifications')),
      body: _topic == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.only(bottom: 32),
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  child: Text(
                    'Alerts and escalations ring this phone even when the screen is off or this app is closed. '
                    'They come through the free ntfy app.',
                    style: text.bodyMedium,
                  ),
                ),
                const SectionLabel('Set up this phone'),
                Group(dividerIndent: 16, children: [
                  const _Step(1, 'Install "ntfy" from the App Store (free).'),
                  const _Step(2, 'Open ntfy, allow notifications, then tap + to add a subscription.'),
                  _Step(
                      3,
                      custom
                          ? 'Paste the topic below, switch on "Use another server" and enter $_server.'
                          : 'Paste the topic below and tap Subscribe.'),
                  const _Step(4, 'Come back here and send a test notification.'),
                ]),
                const SectionLabel('Your private topic'),
                Group(dividerIndent: 16, children: [
                  ListTile(
                    title: SelectableText(_topic!, style: text.titleMedium?.copyWith(fontFamily: 'Menlo')),
                    subtitle: const Text('Keep it private: anyone with this topic can read your alerts.'),
                    trailing: IconButton(tooltip: 'Copy', icon: const Icon(Icons.copy), onPressed: _copy),
                  ),
                ]),
                const SizedBox(height: 16),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _test,
                    icon: const Icon(Icons.notifications_active_outlined),
                    label: const Text('Send test notification'),
                  ),
                ),
                if (owner)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                    child: TextButton(
                      onPressed: _busy ? null : _newTopic,
                      child: const Text('Make a new topic'),
                    ),
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                  child: Text(
                    'Which notifications are sent is set in Settings → Notifications. '
                    'Family members subscribe to the same topic on their phones.',
                    style: text.bodySmall,
                  ),
                ),
              ],
            ),
    );
  }
}

class _Step extends StatelessWidget {
  const _Step(this.n, this.text);
  final int n;
  final String text;

  @override
  Widget build(BuildContext context) => ListTile(
        leading: CircleAvatar(radius: 14, child: Text('$n')),
        title: Text(text),
      );
}
