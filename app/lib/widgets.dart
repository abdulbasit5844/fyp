import 'package:material_ui/material_ui.dart';

import 'theme.dart';

/// The app's mark: an open eye on navy, for vision-based driver monitoring.
/// The same drawing makes the launcher icon (see tool/render_icon_test.dart).
class AppMark extends StatelessWidget {
  const AppMark({super.key, this.size = 56});
  final double size;

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(size * 0.225),
        child: CustomPaint(size: Size.square(size), painter: const AppMarkPainter()),
      );
}

class AppMarkPainter extends CustomPainter {
  const AppMarkPainter({this.background = brandColor, this.symbolScale = 1});

  /// Null draws the symbol alone, on a transparent background (Android's adaptive foreground).
  final Color? background;

  /// Symbol size relative to the full-bleed icon (Android's adaptive icons need it smaller).
  final double symbolScale;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    if (background != null) canvas.drawRect(Offset.zero & size, Paint()..color = background!);

    if (symbolScale == 0) return; // background only
    canvas.save();
    canvas.translate(s / 2, s / 2);
    canvas.scale(symbolScale);
    canvas.translate(-s / 2, -s / 2);

    final c = Offset(s / 2, s / 2);
    final w = s * 0.64, h = s * 0.175; // the eye's width and half-height
    final stroke = s * 0.046;
    const white = Color(0xFFF4F6F9);

    // Almond outline: two arcs meeting in points at the corners.
    final left = Offset(c.dx - w / 2, c.dy), right = Offset(c.dx + w / 2, c.dy);
    final eye = Path()
      ..moveTo(left.dx, left.dy)
      ..cubicTo(c.dx - w * 0.30, c.dy - h * 1.33, c.dx + w * 0.30, c.dy - h * 1.33, right.dx, right.dy)
      ..cubicTo(c.dx + w * 0.30, c.dy + h * 1.33, c.dx - w * 0.30, c.dy + h * 1.33, left.dx, left.dy)
      ..close();
    canvas.drawPath(
      eye,
      Paint()
        ..color = white
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..strokeJoin = StrokeJoin.round,
    );

    // Iris (white), pupil (background colour) and a catch-light inside the pupil.
    final iris = s * 0.128;
    final pupil = iris * 0.46;
    canvas.drawCircle(c, iris, Paint()..color = white);
    canvas.drawCircle(c, pupil, Paint()..color = background ?? brandColor);
    canvas.drawCircle(c.translate(pupil * 0.38, -pupil * 0.38), pupil * 0.26, Paint()..color = white);
    canvas.restore();
  }

  @override
  bool shouldRepaint(AppMarkPainter old) => old.background != background || old.symbolScale != symbolScale;
}

/// Small grey heading above a group of rows ("MONITORING", "SETUP").
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key, this.padding = const EdgeInsets.fromLTRB(4, 20, 4, 8)});
  final String text;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Padding(
        padding: padding,
        child: Text(
          text.toUpperCase(),
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
                letterSpacing: 0.8,
                fontWeight: FontWeight.w600,
              ),
        ),
      );
}

/// Rows in one bordered card, separated by hairlines (an inset grouped list).
class Group extends StatelessWidget {
  const Group({super.key, required this.children, this.dividerIndent = 68});
  final List<Widget> children;

  /// Where the hairline between rows starts: under the text, not the leading icon.
  final double dividerIndent;

  @override
  Widget build(BuildContext context) {
    final rows = children;
    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: Column(children: [
        for (var i = 0; i < rows.length; i++) ...[
          if (i > 0) Divider(indent: dividerIndent),
          rows[i],
        ],
      ]),
    );
  }
}

/// One navigation row: icon in a soft square, title, optional detail, chevron.
class NavRow extends StatelessWidget {
  const NavRow({super.key, required this.icon, required this.title, this.subtitle, required this.onTap});
  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ListTile(
      onTap: onTap,
      minVerticalPadding: 12,
      leading: Container(
        width: 36,
        height: 36,
        decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(10)),
        child: Icon(icon, size: 20, color: scheme.primary),
      ),
      title: Text(title),
      subtitle: subtitle == null ? null : Text(subtitle!),
      trailing: Icon(Icons.chevron_right, color: scheme.onSurfaceVariant),
    );
  }
}

/// A coloured dot and label on a soft background: "Online", "Critical".
class StatusBadge extends StatelessWidget {
  const StatusBadge({super.key, required this.label, required this.color});
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final fg = readable(context, color);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: tint(context, color), borderRadius: BorderRadius.circular(20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 7, height: 7, decoration: BoxDecoration(color: fg, shape: BoxShape.circle)),
        const SizedBox(width: 6),
        Text(label, style: Theme.of(context).textTheme.labelMedium?.copyWith(color: fg, fontWeight: FontWeight.w600)),
      ]),
    );
  }
}

/// Icon in a tinted circle: the leading visual for events and alerts.
class IconDisc extends StatelessWidget {
  const IconDisc({super.key, required this.icon, required this.color, this.size = 40});
  final IconData icon;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: tint(context, color), shape: BoxShape.circle),
        child: Icon(icon, size: size * 0.5, color: readable(context, color)),
      );
}

/// Centered message for empty lists and errors.
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message});
  final IconData icon;
  final String title;
  final String? message;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 64),
      child: Column(children: [
        Container(
          width: 64,
          height: 64,
          decoration: BoxDecoration(color: scheme.surfaceContainerHighest, shape: BoxShape.circle),
          child: Icon(icon, size: 28, color: scheme.onSurfaceVariant),
        ),
        const SizedBox(height: 16),
        Text(title, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
        if (message != null) ...[
          const SizedBox(height: 6),
          Text(message!, textAlign: TextAlign.center, style: Theme.of(context).textTheme.bodySmall),
        ],
      ]),
    );
  }
}

/// Round avatar: a photo when there is one, else the person's initials.
class Avatar extends StatelessWidget {
  const Avatar({super.key, required this.name, this.photo, this.size = 40});
  final String name;
  final ImageProvider? photo;
  final double size;

  String get _initials {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    return (parts.first[0] + (parts.length > 1 ? parts.last[0] : '')).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: scheme.primaryContainer,
      foregroundImage: photo,
      child: Text(_initials,
          style: TextStyle(color: scheme.primary, fontWeight: FontWeight.w600, fontSize: size * 0.36)),
    );
  }
}

/// A row that adds something ("Add driver", "Pair a unit"), shown as the last row of a group.
class AddRow extends StatelessWidget {
  const AddRow({super.key, required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final primary = Theme.of(context).colorScheme.primary;
    return ListTile(
      onTap: onTap,
      leading: SizedBox(width: 40, child: Icon(icon, color: primary)),
      title: Text(label, style: TextStyle(color: primary, fontWeight: FontWeight.w600)),
    );
  }
}
