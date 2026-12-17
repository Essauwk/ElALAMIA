import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../state.dart';
import '../theme.dart';

/// Blocks the whole app until genuine GPS location is on - no Fake GPS allowed.
class LocationGate extends StatelessWidget {
  const LocationGate({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final isMock = s.locationIssue == LocationIssue.mock;
    late String title, body, button;
    late VoidCallback action;
    switch (s.locationIssue) {
      case LocationIssue.serviceOff:
        title = 'الموقع (GPS) مقفول';
        body = 'لازم تفتح الموقع طول ما التطبيق شغال علشان نقدر نوصلك الأوردرات.';
        button = 'فتح إعدادات الموقع';
        action = Geolocator.openLocationSettings;
      case LocationIssue.denied:
        title = 'صلاحية الموقع مطلوبة';
        body = 'التطبيق محتاج صلاحية الموقع علشان يشتغل.';
        button = 'السماح بالموقع';
        action = s.requestLocationPermission;
      case LocationIssue.deniedForever:
        title = 'صلاحية الموقع مرفوضة';
        body = 'افتح إعدادات التطبيق واختار الموقع ← «السماح طوال الوقت».';
        button = 'فتح إعدادات التطبيق';
        action = Geolocator.openAppSettings;
      case LocationIssue.mock:
        title = 'تم اكتشاف موقع مزيف (Fake GPS)';
        body = s.mockReason ??
            'اقفل أي تطبيق لتغيير الموقع (Fake GPS / Mock Location) تماماً، وبعدها اضغط «تحقق مرة تانية» وهيتفتح التطبيق فوراً.';
        button = s.checkingLocation ? 'جاري التحقق من الـ GPS…' : 'تحقق مرة تانية';
        action = s.verifyMockCleared;
      case LocationIssue.none:
        title = body = button = '';
        action = () {};
    }
    return Scaffold(
      backgroundColor: isMock ? const Color(0xFF450A0A) : Brand.navy,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(
              isMock ? Icons.gpp_bad_rounded : Icons.location_off,
              size: 96,
              color: isMock ? const Color(0xFFFCA5A5) : Brand.amber,
            ),
            const SizedBox(height: 20),
            Text(title,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w900)),
            const SizedBox(height: 12),
            Text(body,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 15.5, height: 1.7)),
            if (isMock) ...[
              const SizedBox(height: 14),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Colors.black26,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white24),
                ),
                child: const Text(
                  'خطوات إلغاء الحظر فوراً:\n'
                  '١. اقفل تطبيق Fake GPS من الخلفية.\n'
                  '٢. افتح «خيارات المطور» ← «تطبيق الموقع الزائف» ← اختار «بلا».\n'
                  '٣. اضغط «تحقق مرة تانية» تحت.',
                  style: TextStyle(color: Colors.white, fontSize: 13.5, height: 1.7, fontWeight: FontWeight.w600),
                ),
              ),
            ],
            const SizedBox(height: 24),
            BigButton(
              label: button,
              icon: isMock ? Icons.verified_user_rounded : Icons.settings,
              color: isMock ? Brand.green : Brand.blue,
              foreground: Colors.white,
              busy: s.checkingLocation,
              onPressed: action,
            ),
            if (isMock) ...[
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: s.openDeveloperSettings,
                icon: const Icon(Icons.developer_mode_rounded, color: Colors.white),
                label: const Text('فتح خيارات المطور', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  side: const BorderSide(color: Colors.white38),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
              ),
            ],
            const SizedBox(height: 12),
            TextButton(
                onPressed: s.logout,
                child: const Text('تسجيل الخروج', style: TextStyle(color: Colors.white70))),
          ]),
        ),
      ),
    );
  }
}
