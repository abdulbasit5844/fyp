import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../theme.dart';
import '../widgets.dart';

/// Turn off or restart the vehicle unit safely (owner only), instead of
/// pulling the plug while it writes to its disk.
class PowerControls extends StatefulWidget {
  const PowerControls({super.key, required this.online, required this.driverInSeat});

  /// The unit is reachable; nothing to turn off otherwise.
  final bool online;

  /// Someone is in the driver's seat: turning off stops monitoring them.
  final bool driverInSeat;

  @override
  State<PowerControls> createState() => _PowerControlsState();
}

class _PowerControlsState extends State<PowerControls> {
  bool _busy = false;

  Future<void> _confirm(String action) async {
    final off = action == 'poweroff';
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        icon: Icon(off ? Icons.power_settings_new : Icons.restart_alt),
        title: Text(off ? 'Turn off the vehicle unit?' : 'Restart the vehicle unit?'),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (widget.driverInSeat) ...[
            Text('Someone is in the driver\'s seat. They will not be monitored '
                '${off ? 'until the unit is switched on again' : 'for about a minute'}.',
                style: TextStyle(color: readable(c, criticalColor), fontWeight: FontWeight.w600)),
            const SizedBox(height: 12),
          ],
          Text(off
              ? 'Monitoring stops. To switch it on again, unplug the unit and plug it back in: '
                  'it cannot be turned on from the app.'
              : 'Monitoring stops for about a minute while the unit restarts.'),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(
            style: off ? FilledButton.styleFrom(backgroundColor: criticalColor) : null,
            onPressed: () => Navigator.pop(c, true),
            child: Text(off ? 'Turn off' : 'Restart'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = true);
    try {
      final r = await context.read<ApiClient>().post('/system/power', {'action': action});
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(off ? 'Shutting down' : 'Restarting'),
          content: Text((r is Map ? r['message'] : null) ?? ''),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
        ),
      );
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final enabled = widget.online && !_busy;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionLabel('Vehicle unit'),
      Row(children: [
        Expanded(
          child: OutlinedButton.icon(
            onPressed: enabled ? () => _confirm('reboot') : null,
            icon: const Icon(Icons.restart_alt),
            label: const Text('Restart'),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: readable(context, criticalColor)),
            onPressed: enabled ? () => _confirm('poweroff') : null,
            icon: const Icon(Icons.power_settings_new),
            label: const Text('Turn off'),
          ),
        ),
      ]),
      Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Text(
          widget.online
              ? 'Turn the unit off here before unplugging it, so its files are not damaged.'
              : 'The unit is offline.',
          style: Theme.of(context).textTheme.bodySmall,
        ),
      ),
    ]);
  }
}
