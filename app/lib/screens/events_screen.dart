
import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api/api_client.dart';
import '../models.dart';
import '../theme.dart';
import '../photo_cache.dart';
import '../widgets.dart';
import 'video_screen.dart';

/// Paginated event log, newest first (FR7.1), with type/severity filters and
/// tap-to-expand details including the recorded clip.
class EventsScreen extends StatefulWidget {
  const EventsScreen({super.key});

  @override
  State<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends State<EventsScreen> {
  final _items = <SafetyEvent>[];
  final _scroll = ScrollController();
  int _page = 0, _pages = 1, _total = 0;
  bool _loading = false;
  String? _error, _type, _severity;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 300) _loadMore();
    });
    _reload();
  }

  Future<void> _reload() async {
    _items.clear();
    _page = 0;
    _pages = 1;
    await _loadMore();
  }

  Future<void> _loadMore() async {
    if (_loading || _page >= _pages) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await context.read<ApiClient>().get('/events', query: {
        'page': _page + 1,
        'limit': 20,
        if (_type != null) 'type': _type,
        if (_severity != null) 'severity': _severity,
      });
      setState(() {
        _items.addAll((res['items'] as List).map((j) => SafetyEvent.fromJson(j)));
        _page = res['page'];
        _pages = res['pages'];
        _total = res['total'];
      });
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Event log')),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: Row(children: [
              for (final s in ['critical', 'warning'])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    label: Text(s[0].toUpperCase() + s.substring(1)),
                    selected: _severity == s,
                    onSelected: (v) {
                      _severity = v ? s : null;
                      _reload();
                    },
                  ),
                ),
              for (final t in eventTitles.keys.take(4))
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    label: Text(eventTitles[t]!),
                    selected: _type == t,
                    onSelected: (v) {
                      _type = v ? t : null;
                      _reload();
                    },
                  ),
                ),
            ]),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _reload,
              child: _items.isEmpty && !_loading
                  ? ListView(children: [
                      EmptyState(
                        icon: _error == null ? Icons.event_available_outlined : Icons.error_outline,
                        title: _error == null ? 'No events' : 'Could not load events',
                        message: _error ??
                            (_type != null || _severity != null
                                ? 'Nothing matches these filters.'
                                : 'Safety events will be listed here as they happen.'),
                      ),
                    ])
                  : ListView(
                      controller: _scroll,
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
                      children: [
                        if (_total > 0)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
                            child: Text('$_total ${_total == 1 ? 'event' : 'events'}',
                                style: Theme.of(context).textTheme.bodySmall),
                          ),
                        for (final (day, events) in _byDay()) ...[
                          SectionLabel(day),
                          Group(dividerIndent: 72, children: [for (final e in events) _EventTile(event: e)]),
                        ],
                        if (_page < _pages)
                          const Padding(
                            padding: EdgeInsets.all(24),
                            child: Center(child: CircularProgressIndicator()),
                          ),
                      ],
                    ),
            ),
          ),
        ],
      ),
    );
  }

  /// Events grouped under "Today", "Yesterday" or the date, newest first.
  List<(String, List<SafetyEvent>)> _byDay() {
    final today = DateUtils.dateOnly(DateTime.now());
    final groups = <(String, List<SafetyEvent>)>[];
    for (final e in _items) {
      final day = DateUtils.dateOnly(e.detectedAt.toLocal());
      final label = day == today
          ? 'Today'
          : day == today.subtract(const Duration(days: 1))
              ? 'Yesterday'
              : DateFormat(day.year == today.year ? 'EEEE, d MMMM' : 'd MMMM yyyy').format(day);
      if (groups.isEmpty || groups.last.$1 != label) groups.add((label, []));
      groups.last.$2.add(e);
    }
    return groups;
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }
}

class _EventTile extends StatelessWidget {
  const _EventTile({required this.event});
  final SafetyEvent event;

  @override
  Widget build(BuildContext context) {
    final color = severityColor(event.severity);
    final e = event;
    final text = Theme.of(context).textTheme;
    String? sig(String key, String Function(num v) f) => e.signals[key] is num ? f(e.signals[key] as num) : null;
    final details = <(String, String)>[
      ('Status', e.status[0].toUpperCase() + e.status.substring(1)),
      if (e.driverName != null) ('Driver', e.driverName!),
      if (sig('sustainedMs', (v) => '${(v / 1000).toStringAsFixed(1)} s') case final v?) ('Held for', v),
      if (sig('ear', (v) => '$v') case final v?) ('Eye openness (EAR)', v),
      if (sig('perclos', (v) => '${(v * 100).round()} % of the last minute') case final v?) ('Eyes closed', v),
      if (sig('blinkRate', (v) => '$v / min') case final v?) ('Blinks', v),
      if (sig('blinkMs', (v) => '$v ms') case final v?) ('Blink length', v),
      if (sig('yawns', (v) => '$v in 5 min') case final v? when (e.signals['yawns'] as num) > 0) ('Yawns', v),
      if (sig('yaw', (v) => '${v.round()}°') case final v?) ('Head turn', v),
      if (sig('pitch', (v) => '${v.round()}° (+ = down)') case final v?) ('Head tilt', v),
      if (e.signals['emotion'] != null) ('Emotion', '${e.signals['emotion']}'),
      if (e.acknowledgedAt != null)
        ('Acknowledged',
            '${DateFormat.Hms().format(e.acknowledgedAt!)} · ${e.acknowledgedVia == 'edge_button' ? 'vehicle button' : 'app'}'),
      if (e.escalatedAt != null) ('Escalated', DateFormat.Hms().format(e.escalatedAt!)),
    ];

    return Theme(
      data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
      child: ExpansionTile(
        shape: const Border(),
        collapsedShape: const Border(),
        tilePadding: const EdgeInsets.fromLTRB(16, 4, 12, 4),
        leading: IconDisc(icon: eventIcon(e.type), color: color),
        title: Text(e.title, style: text.bodyLarge?.copyWith(fontWeight: FontWeight.w500)),
        subtitle: Text('${DateFormat.Hm().format(e.detectedAt)} · ${e.actionTaken}', style: text.bodySmall),
        trailing: StatusBadge(label: e.isCritical ? 'Critical' : 'Warning', color: color),
        childrenPadding: const EdgeInsets.fromLTRB(72, 0, 16, 16),
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (e.description != null) ...[
            Text(e.description!, style: text.bodyMedium),
            const SizedBox(height: 12),
          ],
          for (final (k, v) in details)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SizedBox(width: 130, child: Text(k, style: text.bodySmall)),
                Expanded(child: Text(v, style: text.bodyMedium)),
              ]),
            ),
          const SizedBox(height: 12),
          Wrap(spacing: 8, runSpacing: 8, children: [
            if (e.clip?.available == true)
              FilledButton.tonalIcon(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => VideoScreen(clipId: e.clip!.id, title: e.title),
                )),
                icon: const Icon(Icons.play_arrow),
                label: Text('Play clip · ${e.clip!.durationSec.round()} s'),
              )
            else if (e.clip != null)
              Text(e.clip!.status == 'deleted' ? 'Clip removed to free space' : 'Clip is being saved…',
                  style: text.bodySmall),
            if (e.type == 'unverified_driver')
              OutlinedButton.icon(
                onPressed: () => _showPhoto(context, e.id),
                icon: const Icon(Icons.photo_outlined),
                label: const Text('Photo'),
              ),
            if (e.lat != null)
              OutlinedButton.icon(
                onPressed: () => launchUrl(Uri.parse('https://maps.google.com/?q=${e.lat},${e.lng}')),
                icon: const Icon(Icons.place_outlined),
                label: const Text('Location'),
              ),
            if (e.escalatedAt != null)
              OutlinedButton.icon(
                onPressed: () => _showDeliveries(context, e.id),
                icon: const Icon(Icons.contact_phone_outlined),
                label: const Text('Who was notified'),
              ),
          ]),
        ],
      ),
    );
  }

  Future<void> _showPhoto(BuildContext context, String id) async {
    final detail = SafetyEvent.fromJson(await context.read<ApiClient>().get('/events/$id'));
    if (!context.mounted) return;
    showDialog<void>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Person in the driver\'s seat'),
        content: switch (PhotoCache.decode(detail.photo)) {
          final bytes? => Image.memory(bytes, fit: BoxFit.contain),
          null => const Text('No photo was taken for this event.'),
        },
        actions: [TextButton(onPressed: () => Navigator.pop(d), child: const Text('Close'))],
      ),
    );
  }

  Future<void> _showDeliveries(BuildContext context, String id) async {
    final api = context.read<ApiClient>();
    final detail = SafetyEvent.fromJson(await api.get('/events/$id'));
    if (!context.mounted) return;
    final rows = detail.notifications.where((n) => n.alertType == 'escalation').toList();
    showModalBottomSheet(
      context: context,
      builder: (_) => ListView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          Text('Emergency notifications', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          for (final n in rows)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: IconDisc(
                  icon: n.status == 'sent' ? Icons.check : Icons.close,
                  color: n.status == 'sent' ? safeColor : criticalColor,
                  size: 36),
              title: Text(n.contactName ?? 'You'),
              subtitle: Text('${n.channel == 'sms' ? 'SMS' : n.channel[0].toUpperCase() + n.channel.substring(1)} · '
                  '${n.status}${n.error != null ? ' — ${n.error}' : ''}'),
            ),
        ],
      ),
    );
  }
}
