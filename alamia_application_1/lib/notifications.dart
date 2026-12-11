import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class AppNotifications {
  static final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
  static bool _initialized = false;

  static Future<void> init() async {
    if (_initialized) return;
    _initialized = true;
    try {
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      const settings = InitializationSettings(android: androidInit);
      await _plugin.initialize(settings);
      final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      await android?.requestNotificationsPermission();
    } catch (_) {}
  }

  static Future<void> showOffer({required String restaurant, required String fee}) async {
    try {
      const details = NotificationDetails(
        android: AndroidNotificationDetails(
          'alalamia_offers_v1',
          'أوردرات جديدة',
          channelDescription: 'تنبيهات فورية عند وصول أوردر جديد',
          importance: Importance.max,
          priority: Priority.max,
          fullScreenIntent: true,
          category: AndroidNotificationCategory.call,
          playSound: true,
          enableVibration: true,
          visibility: NotificationVisibility.public,
        ),
      );
      await _plugin.show(
        1001,
        'أوردر جديد! — $restaurant',
        'سعر التوصيل $fee ج · اضغط الآن لفتح التطبيق والقبول',
        details,
      );
    } catch (_) {}
  }

  static Future<void> cancelOffer() async {
    try {
      await _plugin.cancel(1001);
    } catch (_) {}
  }

  static Future<void> showZoneAlert({required bool inZone, required String zoneName}) async {
    try {
      const details = NotificationDetails(
        android: AndroidNotificationDetails(
          'alalamia_zone_v1',
          'تنبيهات الزون',
          channelDescription: 'تنبيه عند الخروج من حدود المنطقة أو العودة إليها',
          importance: Importance.high,
          priority: Priority.high,
          playSound: true,
          enableVibration: true,
        ),
      );
      await _plugin.show(
        1002,
        inZone ? 'رجعت جوه الزون' : 'تنبيه: خرجت برا الزون!',
        inZone
            ? 'أنت الآن متاح لاستقبال أوردرات $zoneName'
            : 'ارجع جوه حدود $zoneName علشان يوصلك أوردرات جديدة',
        details,
      );
    } catch (_) {}
  }

  static Future<void> showAlert({required int id, required String title, required String body}) async {
    try {
      const details = NotificationDetails(
        android: AndroidNotificationDetails(
          'alalamia_alerts_v1',
          'تنبيهات التشغيل والعهدة',
          channelDescription: 'تنبيهات التأخير وحد العهدة وتسوية الحسابات',
          importance: Importance.high,
          priority: Priority.high,
          playSound: true,
          enableVibration: true,
        ),
      );
      await _plugin.show(id, title, body, details);
    } catch (_) {}
  }
}
