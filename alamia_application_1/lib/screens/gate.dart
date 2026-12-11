import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../state.dart';
import '../theme.dart';

/// Blocks the whole app until location is on - the courier must be trackable at all times.
class LocationGate extends StatelessWidget {
  const LocationGate({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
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
        title = 'تم اكتشاف موقع مزيف';
        body = 'اقفل أي تطبيق بيغير الموقع (Mock Location) علشان تكمل. تم تسجيل المحاولة.';
        button = 'تحقق مرة تانية';
        action = s.checkLocation;
      case LocationIssue.none:
        title = body = button = '';
        action = () {};
    }
    return Scaffold(
      backgroundColor: Brand.navy,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.location_off, size: 96, color: Brand.amber),
            const SizedBox(height: 20),
            Text(title,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800)),
            const SizedBox(height: 12),
            Text(body,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Color(0xFFC9D6F2), fontSize: 16, height: 1.7)),
            const SizedBox(height: 28),
            BigButton(label: button, icon: Icons.settings, onPressed: action),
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
