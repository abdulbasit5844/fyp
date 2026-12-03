import 'package:material_ui/material_ui.dart';

import 'models.dart';

/// The app's look: a calm neutral base, one muted navy accent, flat surfaces
/// with hairline borders, and the platform's own typeface. Material 3 (UI-1);
/// no text smaller than 14sp (UI-2).

const _navy = Color(0xFF1F3A5A);

/// Brand colour, also the app icon's background.
const brandColor = _navy;

class _Palette {
  const _Palette({
    required this.background,
    required this.surface,
    required this.surfaceMuted,
    required this.border,
    required this.text,
    required this.textMuted,
    required this.primary,
    required this.onPrimary,
    required this.primarySoft,
  });

  final Color background, surface, surfaceMuted, border, text, textMuted, primary, onPrimary, primarySoft;

  static const light = _Palette(
    background: Color(0xFFF5F6F8),
    surface: Color(0xFFFFFFFF),
    surfaceMuted: Color(0xFFEEF0F3),
    border: Color(0xFFE2E5EA),
    text: Color(0xFF15191F),
    textMuted: Color(0xFF5D6673),
    primary: _navy,
    onPrimary: Color(0xFFFFFFFF),
    primarySoft: Color(0xFFE3EAF2),
  );

  static const dark = _Palette(
    background: Color(0xFF0E1115),
    surface: Color(0xFF171B21),
    surfaceMuted: Color(0xFF1F242B),
    border: Color(0xFF2A3038),
    text: Color(0xFFE8EBEF),
    textMuted: Color(0xFF9AA3AE),
    primary: Color(0xFF9DBBDB),
    onPrimary: Color(0xFF0E1A28),
    primarySoft: Color(0xFF223246),
  );
}

const radius = 14.0;
final _shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius));

ThemeData buildTheme(Brightness brightness) {
  final dark = brightness == Brightness.dark;
  final p = dark ? _Palette.dark : _Palette.light;

  final scheme = ColorScheme.fromSeed(seedColor: _navy, brightness: brightness).copyWith(
    primary: p.primary,
    onPrimary: p.onPrimary,
    primaryContainer: p.primarySoft,
    onPrimaryContainer: p.text,
    secondaryContainer: p.primarySoft,
    onSecondaryContainer: p.text,
    surface: p.surface,
    onSurface: p.text,
    onSurfaceVariant: p.textMuted,
    surfaceContainerLowest: p.surface,
    surfaceContainerLow: p.surface,
    surfaceContainer: p.surface,
    surfaceContainerHigh: p.surface,
    surfaceContainerHighest: p.surfaceMuted,
    outline: p.border,
    outlineVariant: p.border,
    error: dark ? const Color(0xFFF2A49E) : criticalColor,
    surfaceTint: Colors.transparent,
  );

  final base = ThemeData(useMaterial3: true, colorScheme: scheme, brightness: brightness);
  final t = base.textTheme.apply(bodyColor: p.text, displayColor: p.text);
  final textTheme = t.copyWith(
    headlineMedium: t.headlineMedium?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.5),
    headlineSmall: t.headlineSmall?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.3),
    titleLarge: t.titleLarge?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.2),
    titleMedium: t.titleMedium?.copyWith(fontWeight: FontWeight.w600),
    titleSmall: t.titleSmall?.copyWith(fontWeight: FontWeight.w600),
    bodyLarge: t.bodyLarge?.copyWith(height: 1.4),
    bodyMedium: t.bodyMedium?.copyWith(fontSize: 15, height: 1.4),
    bodySmall: t.bodySmall?.copyWith(fontSize: 14, color: p.textMuted, height: 1.35),
    labelLarge: t.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w600),
    labelMedium: t.labelMedium?.copyWith(fontSize: 14),
    labelSmall: t.labelSmall?.copyWith(fontSize: 14),
  );

  const buttonPadding = EdgeInsets.symmetric(horizontal: 20, vertical: 14);
  final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));

  return base.copyWith(
    scaffoldBackgroundColor: p.background,
    textTheme: textTheme,
    dividerColor: p.border,
    splashFactory: InkSparkle.splashFactory,
    appBarTheme: AppBarTheme(
      backgroundColor: p.background,
      foregroundColor: p.text,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: textTheme.titleLarge,
    ),
    cardTheme: CardThemeData(
      color: p.surface,
      elevation: 0,
      margin: const EdgeInsets.symmetric(vertical: 6),
      shape: _shape.copyWith(side: BorderSide(color: p.border)),
    ),
    listTileTheme: ListTileThemeData(
      iconColor: p.textMuted,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16),
      subtitleTextStyle: textTheme.bodySmall,
      titleTextStyle: textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.w500),
    ),
    dividerTheme: DividerThemeData(color: p.border, thickness: 1, space: 1),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(padding: buttonPadding, shape: buttonShape, textStyle: textTheme.labelLarge),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        padding: buttonPadding,
        shape: buttonShape,
        side: BorderSide(color: p.border),
        foregroundColor: p.text,
        textStyle: textTheme.labelLarge,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(shape: buttonShape, textStyle: textTheme.labelLarge),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: p.primary,
      foregroundColor: p.onPrimary,
      elevation: 0,
      focusElevation: 0,
      hoverElevation: 0,
      highlightElevation: 0,
      extendedTextStyle: textTheme.labelLarge,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.surfaceMuted,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
      focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: p.primary, width: 1.5)),
      errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: scheme.error, width: 1)),
      focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: scheme.error, width: 1.5)),
      prefixIconColor: p.textMuted,
      suffixIconColor: p.textMuted,
      labelStyle: TextStyle(color: p.textMuted),
      helperStyle: textTheme.bodySmall,
      helperMaxLines: 3,
      errorMaxLines: 3,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: p.surface,
      selectedColor: p.primarySoft,
      side: BorderSide(color: p.border),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      labelStyle: textTheme.labelMedium?.copyWith(color: p.text),
      showCheckmark: false,
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: p.surface,
      elevation: 2,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      titleTextStyle: textTheme.titleLarge,
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: p.surface,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: p.surface,
      elevation: 3,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: p.border)),
      textStyle: textTheme.bodyLarge,
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      backgroundColor: dark ? p.surfaceMuted : p.text,
      contentTextStyle: textTheme.bodyMedium?.copyWith(color: dark ? p.text : p.surface),
    ),
    switchTheme: SwitchThemeData(
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? p.onPrimary : p.surface),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? p.primary : p.border),
    ),
    sliderTheme: SliderThemeData(
      activeTrackColor: p.primary,
      inactiveTrackColor: p.border,
      thumbColor: p.primary,
      trackHeight: 4,
      thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 10, elevation: 0, pressedElevation: 0),
      trackShape: const RoundedRectSliderTrackShape(),
      tickMarkShape: SliderTickMarkShape.noTickMark,
      overlayShape: SliderComponentShape.noOverlay,
      showValueIndicator: ShowValueIndicator.never,
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        selectedBackgroundColor: p.primarySoft,
        side: BorderSide(color: p.border),
        shape: buttonShape,
      ),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: p.primary, linearTrackColor: p.border),
  );
}

/// Severity colours (USE-2): red for critical, amber for warning, green for safe.
/// Slightly muted so they read as serious rather than loud.
const criticalColor = Color(0xFFB3261E);
const warningColor = Color(0xFFC27C0E);
const safeColor = Color(0xFF2E7D5B);

Color stateColor(DriverState s) => switch (s) {
      DriverState.safe => safeColor,
      DriverState.warning => warningColor,
      DriverState.critical => criticalColor,
    };

Color severityColor(String severity) => severity == 'critical' ? criticalColor : warningColor;

/// The same colour, lightened in dark mode so text and icons stay readable.
Color readable(BuildContext context, Color c) =>
    Theme.of(context).brightness == Brightness.dark ? Color.lerp(c, Colors.white, 0.35)! : c;

/// A soft background for a status colour (badges, banners).
Color tint(BuildContext context, Color c) =>
    c.withValues(alpha: Theme.of(context).brightness == Brightness.dark ? 0.18 : 0.10);

/// Icon for each event type (UI-4: text + icon on every alert).
IconData eventIcon(String type) => switch (type) {
      'drowsiness' => Icons.bedtime_outlined,
      'yawning' => Icons.airline_seat_recline_extra,
      'fatigue' => Icons.battery_alert_outlined,
      'inattention' => Icons.visibility_off_outlined,
      'looking_down' => Icons.phone_android,
      'emotional_distress' => Icons.sentiment_dissatisfied_outlined,
      'unverified_driver' => Icons.person_off_outlined,
      'unauthorized_occupant' => Icons.no_accounts_outlined,
      'key_left_inside' => Icons.key_outlined,
      _ => Icons.warning_amber_rounded,
    };
