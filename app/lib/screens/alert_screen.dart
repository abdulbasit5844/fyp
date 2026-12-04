import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models.dart';
import '../state/auth_state.dart';
import '../state/live_state.dart';
import '../theme.dart';
import '../photo_cache.dart';
import 'live_screen.dart';

/// Shows an alert as a small popup (M5/M6): red for critical, amber for
/// warnings, a countdown to escalation and an Acknowledge button. When the
/// driver recovers, the popup turns green ("Back to safe") and closes itself.
Future<void> showAlertPopup(BuildContext context, SafetyEvent event) => showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (_) => event.type == 'unverified_driver' ? UnknownPersonPopup(event: event) : AlertPopup(event: event),
    );

/// Someone the vehicle unit does not recognise is in the driver's seat: their
/// photo, whether the owner's WhatsApp alert went out, and the live camera.
class UnknownPersonPopup extends StatelessWidget {
  const UnknownPersonPopup({super.key, required this.event});
  final SafetyEvent event;

  @override
  Widget build(BuildContext context) {
    final live = context.watch<LiveState>();
    final whatsapp = live.deliveries[event.id]?.where((n) => n.channel == 'whatsapp').firstOrNull;
    final (IconData icon, Color color, String text) = switch (whatsapp?.status) {
      'sent' => (Icons.check_circle, safeColor, 'Owner alerted on WhatsApp with this photo'),
      'failed' => (Icons.error, criticalColor, 'WhatsApp not sent: ${whatsapp!.error ?? 'unknown error'}'),
      _ when whatsapp?.waitingForInternet ?? false =>
        (Icons.wifi_off, warningColor, 'No internet on the vehicle unit: the WhatsApp alert will be sent when it is back'),
      _ => (Icons.schedule, warningColor, 'Alerting the owner on WhatsApp…'),
    };
    final photo = PhotoCache.decode(event.photo); // null if missing or not valid base64

    final textTheme = Theme.of(context).textTheme;
    return Dialog(
      clipBehavior: Clip.antiAlias,
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 400),
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _PopupHeader(
              icon: Icons.person_off_outlined,
              color: criticalColor,
              title: 'Unknown person detected',
              subtitle: DateFormat('HH:mm:ss · d MMM').format(event.detectedAt),
              onClose: () => Navigator.of(context).pop(),
            ),
            if (photo != null) Image.memory(photo, height: 240, fit: BoxFit.cover, gaplessPlayback: true),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text(event.description ?? "Someone who is not a registered driver is in the driver's seat.",
                    style: textTheme.bodyLarge),
                const SizedBox(height: 16),
                Row(children: [
                  Icon(icon, color: readable(context, color), size: 20),
                  const SizedBox(width: 10),
                  Expanded(child: Text(text)),
                ]),
                const SizedBox(height: 10),
                Text('Driver monitoring is paused until a registered driver is recognised.', style: textTheme.bodySmall),
                const SizedBox(height: 20),
                if (context.read<AuthState>().user?.role != 'guest') ...[
                  FilledButton.icon(
                    onPressed: () {
                      final nav = Navigator.of(context);
                      nav.pop();
                      nav.push(MaterialPageRoute(builder: (_) => const LiveScreen()));
                    },
                    style: FilledButton.styleFrom(
                        backgroundColor: criticalColor, foregroundColor: Colors.white, minimumSize: const Size.fromHeight(50)),
                    icon: const Icon(Icons.videocam_outlined),
                    label: const Text('Watch live camera'),
                  ),
                  const SizedBox(height: 8),
                ],
                OutlinedButton(
                  onPressed: () => Navigator.of(context).pop(),
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                  child: const Text('Close'),
                ),
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

class AlertPopup extends StatefulWidget {
  const AlertPopup({super.key, required this.event});
  final SafetyEvent event;

  @override
  State<AlertPopup> createState() => _AlertPopupState();
}

class _AlertPopupState extends State<AlertPopup> {
  late Timer _tick;
  Timer? _autoClose;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(milliseconds: 250), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _tick.cancel();
    _autoClose?.cancel();
    super.dispose();
  }

  void _close() {
    if (mounted && Navigator.of(context).canPop()) Navigator.of(context).pop();
  }

  Future<void> _acknowledge() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final e = await context.read<LiveState>().acknowledge(widget.event.id);
      if (!mounted) return;
      if (e.status == 'escalated') {
        setState(() => _error = 'Too late: emergency contacts were already notified.');
      } else {
        _close();
      }
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final live = context.watch<LiveState>();
    final event = widget.event;
    final stillActive = live.activeAlerts.any((a) => a.id == event.id);
    final escalated = event.status == 'escalated' || live.escalatedIds.contains(event.id);
    final backToSafe = !stillActive && !escalated;

    if (backToSafe) _autoClose ??= Timer(const Duration(seconds: 3), _close);

    final color = backToSafe ? safeColor : (escalated ? criticalColor : severityColor(event.severity));

    // detectedAt is the Pi's time: compare with the Pi's clock, not the phone's.
    final deadline = event.detectedAt.add(Duration(seconds: live.ackWindowSec));
    final remaining = deadline.difference(live.serverNow);
    final secondsLeft = remaining.isNegative ? 0 : remaining.inMilliseconds / 1000;

    final title = backToSafe ? 'Back to safe' : (escalated ? 'Emergency contacts notified' : event.title);
    final detail = backToSafe
        ? 'The driver is back to normal.'
        : event.description ?? (event.isCritical ? 'Critical safety alert' : 'Safety warning');
    final textTheme = Theme.of(context).textTheme;

    return Dialog(
      clipBehavior: Clip.antiAlias,
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 400),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _PopupHeader(
            icon: backToSafe ? Icons.check : (escalated ? Icons.sos : eventIcon(event.type)),
            color: color,
            title: title,
            subtitle: '${event.isCritical ? 'Critical' : 'Warning'} · ${DateFormat('HH:mm:ss').format(event.detectedAt)}',
            onClose: _close,
            closeTooltip: stillActive ? 'Hide (the alert stays active)' : 'Close',
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(detail, style: textTheme.bodyLarge),
              if (event.lat != null && !backToSafe)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    style: TextButton.styleFrom(padding: EdgeInsets.zero),
                    onPressed: () => launchUrl(Uri.parse('https://maps.google.com/?q=${event.lat},${event.lng}')),
                    icon: const Icon(Icons.place_outlined, size: 18),
                    label: Text('${event.lat!.toStringAsFixed(5)}, ${event.lng!.toStringAsFixed(5)}'),
                  ),
                ),
              if (event.isCritical && stillActive) ...[
                const SizedBox(height: 20),
                Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Expanded(
                    child: Text(secondsLeft > 0 ? 'Emergency contacts will be alerted in' : 'Alerting emergency contacts…',
                        style: textTheme.bodyMedium?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)),
                  ),
                  if (secondsLeft > 0)
                    Text('${secondsLeft.ceil()} s',
                        style: textTheme.headlineSmall?.copyWith(
                            color: readable(context, criticalColor),
                            fontFeatures: const [FontFeature.tabularFigures()])),
                ]),
                const SizedBox(height: 10),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(
                    value: (secondsLeft / live.ackWindowSec).clamp(0, 1).toDouble(),
                    color: criticalColor,
                    minHeight: 6,
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(_error!, style: TextStyle(color: readable(context, criticalColor), fontWeight: FontWeight.w600)),
              ],
              const SizedBox(height: 20),
              if (stillActive)
                FilledButton.icon(
                  onPressed: _busy ? null : _acknowledge,
                  style: FilledButton.styleFrom(
                      backgroundColor: color,
                      foregroundColor: event.isCritical ? Colors.white : Colors.black,
                      minimumSize: const Size.fromHeight(52)),
                  icon: const Icon(Icons.check),
                  label: Text(_busy ? 'Sending…' : "I'm OK — acknowledge"),
                )
              else
                OutlinedButton(
                  onPressed: _close,
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                  child: const Text('Close'),
                ),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// Popup header: a soft tint of the alert colour, a solid icon disc, the title
/// and a close button.
class _PopupHeader extends StatelessWidget {
  const _PopupHeader({required this.icon, required this.color, required this.title, this.subtitle, this.onClose,
      this.closeTooltip = 'Close'});
  final IconData icon;
  final Color color;
  final String title;
  final String? subtitle;
  final VoidCallback? onClose;
  final String closeTooltip;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      color: tint(context, color),
      padding: const EdgeInsets.fromLTRB(20, 20, 8, 20),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          child: Icon(icon, color: Colors.white, size: 24),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: text.titleLarge?.copyWith(color: readable(context, color))),
              if (subtitle != null) ...[
                const SizedBox(height: 2),
                Text(subtitle!, style: text.bodySmall),
              ],
            ]),
          ),
        ),
        IconButton(icon: const Icon(Icons.close), tooltip: closeTooltip, onPressed: onClose),
      ]),
    );
  }
}
