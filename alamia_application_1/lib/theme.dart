import 'package:material_ui/material_ui.dart';

/// Brand colors and modern design tokens for Alalamia Express.
class Brand {
  static const navy = Color(0xFF0D2047);
  static const navyLight = Color(0xFF173672);
  static const blue = Color(0xFF1D64E8);
  static const amber = Color(0xFFF59E0B);
  static const bg = Color(0xFFF3F6FC);
  static const surface = Colors.white;
  static const line = Color(0xFFE2E9F5);
  static const text = Color(0xFF111C33);
  static const mute = Color(0xFF64748B);
  static const red = Color(0xFFDC2626);
  static const green = Color(0xFF0F9D6B);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.blue,
    primary: Brand.blue,
    secondary: Brand.amber,
    error: Brand.red,
    surface: Brand.surface,
  );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.bg,
    useMaterial3: true,
    appBarTheme: const AppBarTheme(
      backgroundColor: Brand.navy,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Colors.white),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Brand.line),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: const Color(0xFFF8FAFE),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Brand.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Brand.line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: Brand.blue, width: 1.8),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 68,
      elevation: 8,
      surfaceTintColor: Colors.white,
      indicatorColor: Brand.blue.withValues(alpha: .14),
      backgroundColor: Colors.white,
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontSize: 12,
          fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
          color: selected ? Brand.navy : Brand.mute,
        );
      }),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return IconThemeData(color: selected ? Brand.blue : Brand.mute, size: 24);
      }),
    ),
  );
}

/// Modern elevated primary action button with crisp tactile feel.
class BigButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final Color color;
  final Color foreground;
  final bool busy;
  const BigButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.color = Brand.amber,
    this.foreground = const Color(0xFF1F1400),
    this.busy = false,
  });

  @override
  Widget build(BuildContext context) {
    final disabled = busy || onPressed == null;
    return Container(
      width: double.infinity,
      height: 54,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(15),
        boxShadow: disabled
            ? null
            : [
                BoxShadow(
                  color: color.withValues(alpha: .32),
                  blurRadius: 12,
                  offset: const Offset(0, 5),
                ),
              ],
      ),
      child: FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: color,
          foregroundColor: foreground,
          disabledBackgroundColor: Brand.line,
          disabledForegroundColor: Brand.mute,
          elevation: 0,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(15)),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
        ),
        onPressed: busy ? null : onPressed,
        child: busy
            ? SizedBox(
                width: 22,
                height: 22,
                child: CircularProgressIndicator(strokeWidth: 2.8, color: foreground),
              )
            : Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                if (icon != null) ...[Icon(icon, size: 21), const SizedBox(width: 8)],
                Text(label),
              ]),
      ),
    );
  }
}
