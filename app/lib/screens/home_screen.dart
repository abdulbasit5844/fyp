import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../models.dart';
import '../state/auth_state.dart';
import '../state/live_state.dart';
import '../state/theme_state.dart';
import '../theme.dart';
import '../widgets.dart';
import 'alert_screen.dart';
import 'contacts_screen.dart';
import 'devices_screen.dart';
import 'events_screen.dart';
import 'change_password_dialog.dart';
import 'live_screen.dart';
import 'members_screen.dart';
import 'power_controls.dart';
import 'settings_screen.dart';

/// Home dashboard: live driver status, active alert banner, last event and
/// navigation to logs, contacts and settings.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final live = context.watch<LiveState>();
    final auth = context.read<AuthState>();
    final theme = context.watch<ThemeState>();
    final dark = Theme.of(context).brightness == Brightness.dark;

    final role = auth.user?.role ?? 'guest';

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: const Row(children: [
          AppMark(size: 30),
          SizedBox(width: 12),
          Text('Driver Safety'),
        ]),
        actions: [
          Tooltip(
            message: live.connected ? 'Connected to the vehicle unit' : 'Reconnecting…',
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Icon(live.connected ? Icons.cloud_done_outlined : Icons.cloud_off_outlined,
                  size: 22, color: live.connected ? readable(context, safeColor) : Theme.of(context).colorScheme.error),
            ),
          ),
          IconButton(
            tooltip: dark ? 'Switch to light mode' : 'Switch to dark mode',
            icon: Icon(dark ? Icons.light_mode_outlined : Icons.dark_mode_outlined),
            onPressed: () => theme.toggle(Theme.of(context).brightness),
          ),
          PopupMenuButton<String>(
            icon: const Icon(Icons.more_horiz),
            onSelected: (v) {
              if (v == 'logout') auth.logout();
              if (v == 'password') showChangePasswordDialog(context, auth);
              final mode = ThemeMode.values.where((m) => 'theme:${m.name}' == v);
              if (mode.isNotEmpty) theme.set(mode.first);
            },
            itemBuilder: (_) => [
              PopupMenuItem(
                enabled: false,
                child: ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(auth.user?.name ?? ''),
                  subtitle: Text(switch (role) { 'owner' => 'Owner', 'family' => 'Family member', _ => 'Guest' }),
                ),
              ),
              const PopupMenuDivider(),
              for (final (m, label) in [
                (ThemeMode.system, 'Match system'),
                (ThemeMode.light, 'Light'),
                (ThemeMode.dark, 'Dark'),
              ])
                CheckedPopupMenuItem(value: 'theme:${m.name}', checked: theme.mode == m, child: Text(label)),
              const PopupMenuDivider(),
              const PopupMenuItem(value: 'password', child: Text('Change password')),
              const PopupMenuItem(value: 'logout', child: Text('Sign out')),
            ],
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: live.refresh,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            for (final a in live.activeAlerts) _AlertBanner(event: a),
            _StatusCard(live: live),
            const SectionLabel('Recent'),
            _LastEventCard(event: live.lastEvent),
            _Navigation(role: role),
            if (role == 'owner')
              PowerControls(
                online: live.device?.online ?? false,
                driverInSeat: (live.device?.online ?? false) && (live.device?.driverPresent ?? false),
              ),
          ],
        ),
      ),
    );
  }
}

class _StatusCard extends StatefulWidget {
  const _StatusCard({required this.live});
  final LiveState live;

  @override
  State<_StatusCard> createState() => _StatusCardState();
}

class _StatusCardState extends State<_StatusCard> {
  bool _busy = false;

  Future<void> _toggle(bool start) async {
    setState(() => _busy = true);
    try {
      await widget.live.setDetection(start);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final live = widget.live;
    final device = live.device;
    // Guests can only look: Start/Stop and the live camera are for the owner and family.
    final canControl = context.read<AuthState>().user?.role != 'guest';
    final stopped = device != null && !device.detectionEnabled;
    final state = live.state;
    final active = !stopped && device != null && device.online;
    final noDriver = active && !device.driverPresent;
    final unknown = active && !noDriver && device.unknownDriver;

    final neutral = Theme.of(context).colorScheme.onSurfaceVariant;
    final color = stopped || noDriver || device == null || !device.online
        ? neutral
        : (unknown ? criticalColor : stateColor(state));
    final label = device == null
        ? 'Not set up'
        : !device.online
            ? 'Offline'
            : stopped
                ? 'Stopped'
                : noDriver
                    ? 'No driver'
                    : unknown
                        ? 'Unknown driver'
                        : switch (state) {
                            DriverState.safe => 'Safe',
                            DriverState.warning => 'Warning',
                            DriverState.critical => 'Critical',
                          };
    final icon = device == null
        ? Icons.link_off
        : !device.online
            ? Icons.power_settings_new
            : stopped
                ? Icons.pause
                : noDriver
                    ? Icons.event_seat_outlined
                    : unknown
                        ? Icons.person_off_outlined
                        : switch (state) {
                            DriverState.safe => Icons.check,
                            DriverState.warning => Icons.priority_high,
                            DriverState.critical => Icons.warning_amber_rounded,
                          };

    String subtitle;
    if (device == null) {
      subtitle = 'No vehicle unit paired yet. Open Devices & drivers to pair your Raspberry Pi.';
    } else if (!device.online) {
      final seen = device.lastSeenAt == null ? 'never' : DateFormat('d MMM, HH:mm').format(device.lastSeenAt!);
      subtitle = 'Last seen $seen. Check that the unit has power.';
    } else if (stopped) {
      subtitle = 'Detection is off. Start it when the driver is ready.';
    } else if (noDriver) {
      subtitle = "Nobody in the camera. Sit in the driver's seat facing it.";
    } else if (unknown) {
      subtitle = 'Someone who is not a registered driver is in the seat. '
          'Monitoring is paused until a registered driver is recognised.';
    } else if (!device.monitoring) {
      subtitle = "Checking the driver's face…";
    } else if (device.identity == 'none') {
      subtitle = 'Monitoring. No drivers are enrolled, so the driver is not identified.';
    } else {
      subtitle = 'Monitoring ${device.activeDriverName ?? 'the driver'}.';
    }

    final textTheme = Theme.of(context).textTheme;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(children: [
              Expanded(
                child: Text(device?.name ?? 'Vehicle',
                    style: textTheme.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              if (device != null)
                StatusBadge(
                  label: device.online ? (stopped ? 'Idle' : 'Live') : 'Offline',
                  color: device.online ? (stopped ? neutral : safeColor) : neutral,
                ),
            ]),
            const SizedBox(height: 16),
            Row(children: [
              IconDisc(icon: icon, color: color, size: 52),
              const SizedBox(width: 16),
              Expanded(
                child: Text(label,
                    style: textTheme.headlineMedium?.copyWith(
                        color: color == neutral ? null : readable(context, color))),
              ),
            ]),
            const SizedBox(height: 12),
            Text(subtitle, style: textTheme.bodyMedium?.copyWith(color: neutral)),
            if (unknown && canControl) ...[
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const LiveScreen())),
                icon: const Icon(Icons.videocam_outlined),
                label: const Text('Watch live camera'),
              ),
            ],
            if (device != null && canControl) ...[
              const SizedBox(height: 20),
              stopped
                  ? FilledButton.icon(
                      onPressed: _busy || !device.online ? null : () => _toggle(true),
                      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                      icon: _busy ? _spinner(Theme.of(context).colorScheme.onPrimary) : const Icon(Icons.play_arrow),
                      label: const Text('Start detecting'),
                    )
                  : OutlinedButton.icon(
                      onPressed: _busy ? null : () => _toggle(false),
                      style: OutlinedButton.styleFrom(
                          minimumSize: const Size.fromHeight(52), foregroundColor: readable(context, criticalColor)),
                      icon: _busy ? _spinner(readable(context, criticalColor)) : const Icon(Icons.stop),
                      label: const Text('Stop detecting'),
                    ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _spinner(Color color) =>
      SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: color));
}

class _AlertBanner extends StatelessWidget {
  const _AlertBanner({required this.event});
  final SafetyEvent event;

  @override
  Widget build(BuildContext context) {
    final color = severityColor(event.severity);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: tint(context, color),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radius),
          side: BorderSide(color: color.withValues(alpha: 0.35)),
        ),
        clipBehavior: Clip.antiAlias,
        child: ListTile(
          contentPadding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
          leading: Icon(eventIcon(event.type), color: readable(context, color), size: 28),
          title: Text(event.title,
              style: TextStyle(color: readable(context, color), fontWeight: FontWeight.w600)),
          subtitle: Text('${event.isCritical ? 'Critical' : 'Warning'} · ${DateFormat.Hms().format(event.detectedAt)} · '
              'tap to respond'),
          trailing: Icon(Icons.chevron_right, color: readable(context, color)),
          onTap: () => showAlertPopup(context, event),
        ),
      ),
    );
  }
}

class _LastEventCard extends StatelessWidget {
  const _LastEventCard({this.event});
  final SafetyEvent? event;

  @override
  Widget build(BuildContext context) {
    final e = event;
    return Group(children: [
      ListTile(
        minVerticalPadding: 12,
        leading: e == null
            ? IconDisc(icon: Icons.event_available_outlined, color: safeColor)
            : IconDisc(icon: eventIcon(e.type), color: severityColor(e.severity)),
        title: Text(e == null ? 'No safety events yet' : e.title),
        subtitle: Text(e == null
            ? 'Alerts will appear here as they happen.'
            : '${DateFormat('d MMM, HH:mm').format(e.detectedAt)} · ${e.actionTaken}'),
        trailing: Icon(Icons.chevron_right, color: Theme.of(context).colorScheme.onSurfaceVariant),
        onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const EventsScreen())),
      ),
    ]);
  }
}

/// Screens follow the role (FR5.4). Settings, contacts and devices are read-only
/// for non-owners; guests cannot open the live camera (the backend refuses it).
class _Navigation extends StatelessWidget {
  const _Navigation({required this.role});
  final String role;

  @override
  Widget build(BuildContext context) {
    void open(Widget Function() page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page()));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionLabel('Monitoring'),
      Group(children: [
        if (role != 'guest')
          NavRow(icon: Icons.videocam_outlined, title: 'Live view', onTap: () => open(() => const LiveScreen())),
        NavRow(icon: Icons.history, title: 'Event log', onTap: () => open(() => const EventsScreen())),
      ]),
      const SectionLabel('Setup'),
      Group(children: [
        NavRow(icon: Icons.memory, title: 'Devices & drivers', onTap: () => open(() => const DevicesScreen())),
        NavRow(
            icon: Icons.contact_emergency_outlined,
            title: 'Emergency contacts',
            onTap: () => open(() => const ContactsScreen())),
        NavRow(icon: Icons.tune, title: 'Settings', onTap: () => open(() => const SettingsScreen())),
        if (role == 'owner')
          NavRow(
              icon: Icons.group_outlined,
              title: 'Family & guests',
              onTap: () => open(() => const MembersScreen())),
      ]),
    ]);
  }
}
