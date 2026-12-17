import 'dart:async';
import 'dart:convert';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart' hide Path;
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../state.dart';
import '../theme.dart';

Future<void> openNav(double lat, double lng) async {
  final nav = Uri.parse('google.navigation:q=$lat,$lng');
  if (!await launchUrl(nav)) {
    await launchUrl(Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$lat,$lng'),
        mode: LaunchMode.externalApplication);
  }
}

Future<void> callPhone(String? phone) async {
  if (phone == null || phone.isEmpty) return;
  await launchUrl(Uri.parse('tel:$phone'));
}

String money(dynamic v) {
  final n = (v as num).toDouble();
  return n.toStringAsFixed(n % 1 == 0 ? 0 : 1);
}

class HomeTab extends StatelessWidget {
  final VoidCallback goWallet;
  final VoidCallback onLogout;
  const HomeTab({super.key, required this.goWallet, required this.onLogout});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final order = s.activeOrder;
    if (order != null) {
      return _ActiveOrderView(order: order);
    }
    return _IdleHomeView(goWallet: goWallet, onLogout: onLogout);
  }
}

// =========================================================================
// SCREEN 1 — IDLE HOME (Uber/Talabat-style Split: Header + Full Map + Bottom Sheet)
// Zero vertical scroll clash with the map!
// =========================================================================
class _IdleHomeView extends StatelessWidget {
  final VoidCallback goWallet;
  final VoidCallback onLogout;
  const _IdleHomeView({required this.goWallet, required this.onLogout});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final c = s.courier;
    final w = s.wallet;
    if (c == null || w == null) return const SizedBox.shrink();
    final st = (s.data?['stats'] ?? {}) as J;
    final inZone = c['in_zone'] == true;
    final zoneName = (c['zone_name'] ?? 'منطقة العمل').toString();
    final firstName = (c['name'] as String).trim().split(RegExp(r'\s+')).first;
    final accountLabel = s.blocked ? 'موقوف' : (s.online ? 'متاح' : 'أوفلاين');
    final accountColor = s.blocked ? Brand.red : (s.online ? Brand.green : Brand.mute);

    return Column(children: [
      // Sleek Compact Navy Top Bar
      Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            colors: [Brand.navy, Brand.navyLight],
            begin: Alignment.topRight,
            end: Alignment.bottomLeft,
          ),
        ),
        child: SafeArea(
          bottom: false,
          child: Row(children: [
            Container(
              padding: const EdgeInsets.all(4),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(11)),
              child: Image.asset('logo.png', height: 30, width: 30, fit: BoxFit.contain),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('أهلاً، $firstName',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w900)),
                Text(
                  s.online ? 'الشيفت شغال — بانتظار الطلبات' : 'جاهز لبدء الشيفت؟',
                  style: TextStyle(color: Colors.white.withValues(alpha: .78), fontSize: 12),
                ),
              ]),
            ),
            IconButton(
              icon: const Icon(Icons.refresh_rounded, color: Colors.white),
              onPressed: () => s.refresh().catchError((_) {}),
              tooltip: 'تحديث',
            ),
            IconButton(
              icon: const Icon(Icons.logout_rounded, color: Colors.white),
              onPressed: onLogout,
              tooltip: 'تسجيل الخروج',
            ),
          ]),
        ),
      ),

      // Dedicated Full-Width Map Area (NEVER fights with page scrolling!)
      Expanded(
        child: Stack(children: [
          const _MapView(order: null, lockDrag: false),
          Positioned(
            top: 12,
            right: 12,
            left: 12,
            child: Align(
              alignment: Alignment.topRight,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: .95),
                  borderRadius: BorderRadius.circular(99),
                  border: Border.all(color: inZone ? Brand.green.withValues(alpha: .4) : Brand.red.withValues(alpha: .4)),
                  boxShadow: const [BoxShadow(color: Colors.black12, blurRadius: 10, offset: Offset(0, 3))],
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.location_on_rounded, size: 17, color: inZone ? Brand.green : Brand.red),
                  const SizedBox(width: 5),
                  Flexible(
                    child: Text(
                      inZone ? 'داخل منطقة العمل · $zoneName' : 'خارج منطقة العمل · $zoneName',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: inZone ? Brand.green : Brand.red,
                        fontWeight: FontWeight.w800,
                        fontSize: 12.5,
                      ),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ]),
      ),

      // Sleek Rounded Bottom Control Sheet
      Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
          boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .10), blurRadius: 18, offset: const Offset(0, -4))],
        ),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            width: 40,
            height: 4,
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(color: Brand.line, borderRadius: BorderRadius.circular(99)),
          ),
          // Shift Toggle Row
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: s.online ? const Color(0xFFECFDF5) : Brand.bg,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: s.online ? const Color(0xFFA7F3D0) : Brand.line),
            ),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(s.online ? 'الشيفت شغال الآن' : 'بدء الشيفت',
                      style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: s.online ? Brand.green : Brand.navy)),
                  Text(
                    s.online ? 'اسحب أو اضغط لإيقاف استقبال الطلبات' : 'شغّل الزر لتستقبل أوردرات منطقتك',
                    style: const TextStyle(fontSize: 12, color: Brand.mute),
                  ),
                ]),
              ),
              _BigShiftSwitch(
                value: s.online,
                busy: s.busy,
                onChanged: (v) async {
                  final err = await s.setOnline(v);
                  if (err != null && context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
                  }
                },
              ),
            ]),
          ),

          if (!s.alwaysGranted) ...[
            const SizedBox(height: 8),
            GestureDetector(
              onTap: Geolocator.openAppSettings,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFFDE68A)),
                ),
                child: const Row(children: [
                  Icon(Icons.my_location_rounded, color: Brand.amber, size: 18),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text('للتتبع والشاشة مقفولة: اضغط هنا واختار «السماح طوال الوقت».',
                        style: TextStyle(fontWeight: FontWeight.w700, fontSize: 11.5, color: Brand.navy)),
                  ),
                ]),
              ),
            ),
          ],

          if (s.blocked) ...[
            const SizedBox(height: 8),
            GestureDetector(
              onTap: goWallet,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFFECACA)),
                ),
                child: const Row(children: [
                  Icon(Icons.warning_amber_rounded, color: Brand.red, size: 19),
                  SizedBox(width: 8),
                  Expanded(
                    child: Text('وصلت للحد الأقصى للعهدة — اضغط هنا لطلب تسوية',
                        style: TextStyle(color: Brand.red, fontWeight: FontWeight.w800, fontSize: 12.5)),
                  ),
                ]),
              ),
            ),
          ],

          const SizedBox(height: 12),

          // Clean 4-Card Metric Row (includes live KM driven today!)
          Row(children: [
            _miniKpi('طلبات اليوم', '${st['delivered_today'] ?? 0}', Icons.assignment_turned_in_rounded, Brand.navy, null),
            const SizedBox(width: 6),
            _miniKpi('كم اليوم', '${st['km_today'] ?? 0}', Icons.route_rounded, Brand.blue, null),
            const SizedBox(width: 6),
            _miniKpi('الحالة', accountLabel, Icons.verified_user_rounded, accountColor, null),
            const SizedBox(width: 6),
            _miniKpi('العهدة', '${money(w['due'])} ج', Icons.account_balance_wallet_rounded, Brand.amber, goWallet),
          ]),
        ]),
      ),
    ]);
  }

  Widget _miniKpi(String title, String val, IconData icon, Color color, VoidCallback? onTap) => Expanded(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 6),
            decoration: BoxDecoration(
              color: Brand.bg,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: Brand.line),
            ),
            child: Column(children: [
              Icon(icon, color: color, size: 20),
              const SizedBox(height: 4),
              Text(val,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: color == Brand.amber ? Brand.navy : color)),
              Text(title, style: const TextStyle(fontSize: 11, color: Brand.mute, fontWeight: FontWeight.w600)),
            ]),
          ),
        ),
      );
}

class _BigShiftSwitch extends StatelessWidget {
  final bool value;
  final bool busy;
  final ValueChanged<bool> onChanged;
  const _BigShiftSwitch({required this.value, required this.busy, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: busy ? null : () => onChanged(!value),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 220),
        width: 66,
        height: 36,
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          color: value ? Brand.green : const Color(0xFFCBD5E1),
          borderRadius: BorderRadius.circular(99),
          boxShadow: value
              ? [BoxShadow(color: Brand.green.withValues(alpha: .35), blurRadius: 10, offset: const Offset(0, 3))]
              : null,
        ),
        child: AnimatedAlign(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
          // RTL: OFF sits on the right, slides LEFT when turned ON
          alignment: value ? Alignment.centerLeft : Alignment.centerRight,
          child: Container(
            width: 28,
            height: 28,
            decoration: const BoxDecoration(
              color: Colors.white,
              shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: Colors.black26, blurRadius: 4, offset: Offset(0, 1))],
            ),
            child: busy
                ? const Padding(
                    padding: EdgeInsets.all(6),
                    child: CircularProgressIndicator(strokeWidth: 2, color: Brand.navy),
                  )
                : null,
          ),
        ),
      ),
    );
  }
}

// =========================================================================
// SCREEN 3 — ACTIVE ORDER DETAILS (4-Step Circular Stepper + Route Map)
// =========================================================================
class _ActiveOrderView extends StatelessWidget {
  final J order;
  const _ActiveOrderView({required this.order});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final st = order['status'] as String;
    final rest = order['restaurant'] as J;
    final id = order['id'].toString();
    final stepIdx = st == 'accepted' ? 1 : (st == 'arrived_restaurant' ? 2 : 3);

    Future<void> run(Future<String?> f) async {
      final err = await f;
      if (err != null && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
      }
    }

    return Column(children: [
      // Deep Navy Header
      Container(
        width: double.infinity,
        color: Brand.navy,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
        child: SafeArea(
          bottom: false,
          child: Row(children: [
            const Expanded(
              child: Text('تفاصيل الطلب',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800)),
            ),
            if (st == 'picked_up') _Countdown(order: order),
          ]),
        ),
      ),

      // 4-Step Circular Icon Stepper
      Container(
        color: Colors.white,
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
        child: Row(children: [
          _circleStep(Icons.check_rounded, 'تم قبول\nالطلب', done: true, active: false),
          _stepLine(active: stepIdx >= 1),
          _circleStep(Icons.two_wheeler_rounded, 'في الطريق\nللمطعم', done: stepIdx > 1, active: stepIdx == 1),
          _stepLine(active: stepIdx >= 2),
          _circleStep(Icons.restaurant_rounded, 'تم\nالاستلام', done: stepIdx > 2, active: stepIdx == 2),
          _stepLine(active: stepIdx >= 3),
          _circleStep(Icons.flag_rounded, 'تم\nالتسليم', done: false, active: stepIdx == 3),
        ]),
      ),
      const Divider(height: 1, color: Brand.line),

      // Scrollable Body
      Expanded(
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 14, 16, 14), children: [
          // Restaurant or Customer Info Card
          Container(
            padding: const EdgeInsets.all(15),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: Brand.line),
              boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .04), blurRadius: 10, offset: const Offset(0, 4))],
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (st != 'picked_up') ...[
                Row(children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: const Color(0xFFFFF1F2), borderRadius: BorderRadius.circular(12)),
                    child: const Icon(Icons.storefront_rounded, color: Brand.red, size: 24),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(rest['name'], style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: Brand.navy)),
                      const SizedBox(height: 2),
                      Row(children: [
                        const Icon(Icons.location_on_outlined, size: 15, color: Brand.mute),
                        const SizedBox(width: 3),
                        Expanded(
                          child: Text(rest['address'] ?? '', maxLines: 2, overflow: TextOverflow.ellipsis,
                              style: const TextStyle(color: Brand.mute, fontSize: 13)),
                        ),
                      ]),
                    ]),
                  ),
                ]),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: order['pickup_verified'] == true ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: order['pickup_verified'] == true ? const Color(0xFF86EFAC) : const Color(0xFFFDE68A),
                    ),
                  ),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      const Text('كود الاستلام (قوله للمطعم):', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      const Spacer(),
                      Text(order['code'].toString(), style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900, letterSpacing: 4, color: Brand.navy)),
                    ]),
                    const SizedBox(height: 6),
                    Row(children: [
                      Icon(
                        order['pickup_verified'] == true ? Icons.verified_rounded : Icons.lock_clock_rounded,
                        size: 16,
                        color: order['pickup_verified'] == true ? Brand.green : const Color(0xFFB45309),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          order['pickup_verified'] == true
                              ? 'المطعم أكّد الكود ✓ — اضغط «تم الاستلام» لبدء التوصيل'
                              : 'اعطِ الكود للمطعم أولاً ليؤكده عنده لتفعيل زر «تم الاستلام»',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: order['pickup_verified'] == true ? Brand.green : const Color(0xFF92400E),
                          ),
                        ),
                      ),
                    ]),
                  ]),
                ),
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(child: _small(Icons.navigation_rounded, 'توجيه للمطعم', () => openNav((rest['lat'] as num).toDouble(), (rest['lng'] as num).toDouble()))),
                  if ((rest['phone'] ?? '').toString().isNotEmpty) ...[
                    const SizedBox(width: 10),
                    Expanded(child: _small(Icons.call_rounded, 'اتصال بالمطعم', () => callPhone(rest['phone']))),
                  ],
                ]),
              ] else ...[
                Row(children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: const Color(0xFFECFDF5), borderRadius: BorderRadius.circular(12)),
                    child: const Icon(Icons.person_rounded, color: Brand.green, size: 24),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(order['customer_name'] ?? 'عميل العالمية',
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: Brand.navy)),
                      const SizedBox(height: 2),
                      Row(children: [
                        const Icon(Icons.location_on_outlined, size: 15, color: Brand.mute),
                        const SizedBox(width: 3),
                        Expanded(child: Text(order['customer_address'] ?? '', style: const TextStyle(color: Brand.mute, fontSize: 13))),
                      ]),
                    ]),
                  ),
                ]),
                if ((order['notes'] ?? '').toString().isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('ملاحظات: ${order['notes']}', style: const TextStyle(color: Brand.mute, fontSize: 13)),
                ],
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(
                    child: _small(Icons.navigation_rounded, 'توجيه للعميل', () {
                      final link = (order['maps_link'] ?? '').toString().trim();
                      if (link.isNotEmpty && link.startsWith('http')) {
                        launchUrl(Uri.parse(link), mode: LaunchMode.externalApplication);
                      } else if (order['customer_lat'] != null && order['customer_lng'] != null) {
                        openNav((order['customer_lat'] as num).toDouble(), (order['customer_lng'] as num).toDouble());
                      } else if ((order['customer_address'] ?? '').toString().isNotEmpty) {
                        final q = Uri.encodeComponent(order['customer_address'].toString());
                        launchUrl(Uri.parse('https://www.google.com/maps/search/?api=1&query=$q'),
                            mode: LaunchMode.externalApplication);
                      }
                    }),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: _small(Icons.call_rounded, 'اتصال بالعميل', () => callPhone(order['customer_phone']))),
                ]),
              ],
            ]),
          ),

          const SizedBox(height: 12),

          // Rounded Live Route Map Card
          Container(
            height: 205,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: Brand.line),
              boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .05), blurRadius: 12, offset: const Offset(0, 4))],
            ),
            clipBehavior: Clip.antiAlias,
            child: _MapView(order: order, lockDrag: true),
          ),

          const SizedBox(height: 12),

          // Soft Blue Info Pill (matching mockup!)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            decoration: BoxDecoration(
              color: const Color(0xFFEEF4FF),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(children: [
              const Icon(Icons.access_time_rounded, color: Brand.navy, size: 19),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  st == 'picked_up'
                      ? 'مشيت ${order['actual_km'] ?? 0} كم${order['planned_km'] != null ? ' / المخطط ${order['planned_km']} كم' : ''}'
                      : 'مشيت ${order['actual_km'] ?? 0} كم · وقت الاستلام تلقائي',
                  style: const TextStyle(color: Brand.navy, fontWeight: FontWeight.w700, fontSize: 12.5),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(color: const Color(0xFFECFDF5), borderRadius: BorderRadius.circular(99)),
                child: Text('التوصيل ${money(order['delivery_fee'])} ج',
                    style: const TextStyle(color: Brand.green, fontWeight: FontWeight.w900, fontSize: 13)),
              ),
            ]),
          ),

          const SizedBox(height: 12),
          _items(order),

          if (st == 'picked_up') ...[
            const SizedBox(height: 6),
            Center(
              child: TextButton.icon(
                onPressed: () async {
                  final r = await showDialog<String>(
                    context: context,
                    builder: (c) => SimpleDialog(
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                      title: const Text('سبب فشل التسليم'),
                      children: [
                        for (final x in ['العميل لا يرد', 'العميل رفض الاستلام', 'العنوان غير صحيح'])
                          SimpleDialogOption(onPressed: () => Navigator.pop(c, x), child: Text(x, style: const TextStyle(fontSize: 16))),
                      ],
                    ),
                  );
                  if (r != null) run(s.step(id, 'failed', r));
                },
                icon: const Icon(Icons.report_gmailerrorred_rounded, color: Brand.red, size: 19),
                label: const Text('تعذر التسليم', style: TextStyle(color: Brand.red, fontWeight: FontWeight.w700)),
              ),
            ),
          ],
        ]),
      ),

      // Bottom Action Dock (Deep Navy Primary Button!)
      Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
        decoration: BoxDecoration(
          color: Colors.white,
          border: const Border(top: BorderSide(color: Brand.line)),
          boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .06), blurRadius: 12, offset: const Offset(0, -3))],
        ),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (st == 'accepted')
            BigButton(
              label: 'وصلت المطعم',
              icon: Icons.storefront_rounded,
              color: Brand.navy,
              foreground: Colors.white,
              busy: s.busy,
              onPressed: () => run(s.step(id, 'arrived')),
            )
          else if (st == 'arrived_restaurant')
            BigButton(
              label: order['pickup_verified'] == true ? 'تم الاستلام' : 'بانتظار تأكيد المطعم للكود',
              icon: order['pickup_verified'] == true ? Icons.check_rounded : Icons.lock_outline_rounded,
              color: order['pickup_verified'] == true ? Brand.navy : const Color(0xFF94A3B8),
              foreground: Colors.white,
              busy: s.busy,
              onPressed: () => run(s.step(id, 'picked-up')),
            )
          else
            BigButton(
              label: 'تم التسليم',
              icon: Icons.flag_rounded,
              color: Brand.green,
              foreground: Colors.white,
              busy: s.busy,
              onPressed: () => run(s.step(id, 'delivered')),
            ),
        ]),
      ),
    ]);
  }

  Widget _circleStep(IconData icon, String label, {required bool done, required bool active}) {
    final bg = active ? Brand.blue : (done ? Brand.navy : const Color(0xFFE2E8F0));
    final fg = (active || done) ? Colors.white : Brand.mute;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        width: 34,
        height: 34,
        decoration: BoxDecoration(
          color: bg,
          shape: BoxShape.circle,
          boxShadow: active ? [BoxShadow(color: Brand.blue.withValues(alpha: .35), blurRadius: 8)] : null,
        ),
        child: Icon(icon, color: fg, size: 18),
      ),
      const SizedBox(height: 5),
      Text(
        label,
        textAlign: TextAlign.center,
        style: TextStyle(
          fontSize: 10.5,
          height: 1.2,
          fontWeight: active ? FontWeight.w900 : FontWeight.w700,
          color: active ? Brand.navy : Brand.mute,
        ),
      ),
    ]);
  }

  Widget _stepLine({required bool active}) => Expanded(
        child: Container(
          height: 2.5,
          margin: const EdgeInsets.only(bottom: 24, left: 2, right: 2),
          color: active ? Brand.blue : const Color(0xFFE2E8F0),
        ),
      );

  Widget _small(IconData i, String t, VoidCallback f) => FilledButton.tonalIcon(
        onPressed: f,
        icon: Icon(i, size: 18),
        label: Text(t, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
        style: FilledButton.styleFrom(
          minimumSize: const Size.fromHeight(44),
          backgroundColor: Brand.blue.withValues(alpha: .1),
          foregroundColor: Brand.blue,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      );

  Widget _items(J o) {
    final items = (o['items'] as List).cast<Map>();
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: Brand.line),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('تفاصيل الأوردر', style: TextStyle(fontWeight: FontWeight.w800, color: Brand.navy, fontSize: 14)),
        const SizedBox(height: 6),
        for (final i in items)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Row(children: [
              Text('${i['qty']} ×', style: const TextStyle(fontWeight: FontWeight.w700, color: Brand.blue)),
              const SizedBox(width: 6),
              Expanded(child: Text(i['name'].toString(), style: const TextStyle(fontWeight: FontWeight.w600))),
              if (((i['price'] ?? 0) as num) > 0) Text('${money(i['price'] * i['qty'])} ج', style: const TextStyle(fontWeight: FontWeight.w700)),
            ]),
          ),
      ]),
    );
  }
}

class _Countdown extends StatefulWidget {
  final J order;
  const _Countdown({required this.order});
  @override
  State<_Countdown> createState() => _CountdownState();
}

class _CountdownState extends State<_Countdown> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.read<AppState>();
    final order = widget.order;
    if (order['picked_up_at'] == null) return const SizedBox.shrink();
    final mins = ((order['expected_minutes'] ?? 15) as num).toInt().clamp(1, 300);
    final end = DateTime.fromMillisecondsSinceEpoch((order['picked_up_at'] as num).toInt() + mins * 60000);
    final d = end.difference(s.serverNow);
    final late = d.isNegative;
    final a = d.abs();
    final t = '${late ? '-' : ''}${a.inMinutes.toString().padLeft(2, '0')}:${(a.inSeconds % 60).toString().padLeft(2, '0')}';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: late ? Brand.red : Brand.green,
        borderRadius: BorderRadius.circular(99),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        const Icon(Icons.timer_rounded, size: 15, color: Colors.white),
        const SizedBox(width: 4),
        Text(t, style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white, fontSize: 13)),
      ]),
    );
  }
}

// =========================================================================
// LIVE ESRI STREET MAP + OSRM REAL ROAD ROUTE + SCOOTER/DESTINATION PINS
// =========================================================================
class _MapView extends StatefulWidget {
  final J? order;
  final bool lockDrag;
  const _MapView({this.order, this.lockDrag = false});
  @override
  State<_MapView> createState() => _MapViewState();
}

class _MapViewState extends State<_MapView> {
  final MapController _c = MapController();
  bool _centered = false;
  List<LatLng> _routePoints = [];
  double? _routeKm;
  int? _routeMin;
  String? _routeKey;
  DateTime _lastRouteFetch = DateTime.fromMillisecondsSinceEpoch(0);

  void _maybeFetchRoute(LatLng from, LatLng to, String key) {
    final stale = DateTime.now().difference(_lastRouteFetch).inSeconds >= 12;
    if (_routeKey == key && !stale) return;
    _routeKey = key;
    _lastRouteFetch = DateTime.now();
    _fetchRoute(from, to, key);
  }

  Future<void> _fetchRoute(LatLng from, LatLng to, String key) async {
    try {
      final url = Uri.parse(
        'https://router.project-osrm.org/route/v1/driving/'
        '${from.longitude},${from.latitude};${to.longitude},${to.latitude}'
        '?overview=full&geometries=geojson',
      );
      final res = await http.get(url).timeout(const Duration(seconds: 5));
      if (res.statusCode == 200 && mounted && _routeKey == key) {
        final body = jsonDecode(res.body) as Map<String, dynamic>;
        final routes = body['routes'] as List?;
        if (routes != null && routes.isNotEmpty) {
          final r0 = routes[0] as Map<String, dynamic>;
          final coords = (r0['geometry']['coordinates'] as List)
              .map<LatLng>((c) => LatLng((c[1] as num).toDouble(), (c[0] as num).toDouble()))
              .toList();
          final distKm = ((r0['distance'] as num).toDouble()) / 1000.0;
          final durMin = (((r0['duration'] as num).toDouble()) / 60.0).ceil().clamp(1, 180);
          setState(() {
            _routePoints = coords;
            _routeKm = distKm;
            _routeMin = durMin;
          });
          return;
        }
      }
    } catch (_) {}
    if (!mounted || _routeKey != key) return;
    final meters = const Distance().as(LengthUnit.Meter, from, to);
    final km = meters / 1000.0;
    setState(() {
      _routePoints = [from, to];
      _routeKm = km;
      _routeMin = ((km / 25.0) * 60 + 2).ceil().clamp(1, 180);
    });
  }

  Widget _pinBadge({required IconData icon, required Color color, required String label}) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Container(
        padding: const EdgeInsets.all(6),
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          border: Border.all(color: Colors.white, width: 2.5),
          boxShadow: const [BoxShadow(color: Colors.black26, blurRadius: 6, offset: Offset(0, 2))],
        ),
        child: Icon(icon, color: Colors.white, size: 18),
      ),
      const SizedBox(height: 2),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
          color: Brand.navy.withValues(alpha: .9),
          borderRadius: BorderRadius.circular(99),
        ),
        child: Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w700),
        ),
      ),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final zone = s.zone;
    final p = s.position;
    final o = widget.order;
    final markers = <Marker>[];

    LatLng? courierPt;
    if (p != null) {
      courierPt = LatLng(p.latitude, p.longitude);
      markers.add(Marker(
        point: courierPt,
        width: o != null ? 36 : 28,
        height: o != null ? 36 : 28,
        child: o != null
            ? Container(
                decoration: BoxDecoration(
                  color: Brand.blue,
                  shape: BoxShape.circle,
                  border: Border.all(color: Colors.white, width: 2.5),
                  boxShadow: [BoxShadow(color: Brand.blue.withValues(alpha: .4), blurRadius: 8)],
                ),
                child: const Icon(Icons.two_wheeler_rounded, color: Colors.white, size: 20),
              )
            : Container(
                decoration: BoxDecoration(
                  color: Brand.blue,
                  shape: BoxShape.circle,
                  border: Border.all(color: Colors.white, width: 3),
                  boxShadow: [BoxShadow(color: Brand.blue.withValues(alpha: .45), blurRadius: 10, spreadRadius: 3)],
                ),
              ),
      ));
    }

    LatLng? routeTarget;
    String? targetLabel;
    Color routeColor = Brand.blue;

    if (o != null) {
      final r = o['restaurant'] as J;
      final restPt = LatLng((r['lat'] as num).toDouble(), (r['lng'] as num).toDouble());
      markers.add(Marker(
        point: restPt,
        width: 110,
        height: 60,
        alignment: Alignment.topCenter,
        child: _pinBadge(icon: Icons.storefront_rounded, color: Brand.red, label: (r['name'] ?? 'المطعم').toString()),
      ));

      if (o['status'] == 'picked_up') {
        if (o['customer_lat'] != null && o['customer_lng'] != null) {
          final custPt = LatLng((o['customer_lat'] as num).toDouble(), (o['customer_lng'] as num).toDouble());
          markers.add(Marker(
            point: custPt,
            width: 100,
            height: 60,
            alignment: Alignment.topCenter,
            child: _pinBadge(icon: Icons.person_rounded, color: Brand.green, label: (o['customer_name'] ?? 'العميل').toString()),
          ));
          routeTarget = custPt;
          targetLabel = 'إلى العميل';
          routeColor = Brand.green;
        }
      } else {
        routeTarget = restPt;
        targetLabel = 'إلى المطعم';
        routeColor = Brand.blue;
      }
    }

    if (courierPt != null && routeTarget != null) {
      final k = '${o!['id']}_${o['status']}_${routeTarget.latitude.toStringAsFixed(4)}_${routeTarget.longitude.toStringAsFixed(4)}';
      WidgetsBinding.instance.addPostFrameCallback((_) => _maybeFetchRoute(courierPt!, routeTarget!, k));
    } else if (_routePoints.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) setState(() { _routePoints = []; _routeKm = null; _routeMin = null; _routeKey = null; });
      });
    }

    final start = courierPt ??
        (zone.isNotEmpty ? LatLng(zone[0][0], zone[0][1]) : const LatLng(30.0444, 31.2357));

    if (courierPt != null && !_centered) {
      _centered = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        try {
          _c.move(courierPt!, 15);
        } catch (_) {}
      });
    }

    return Stack(children: [
      FlutterMap(
        mapController: _c,
        options: MapOptions(
          initialCenter: start,
          initialZoom: 14,
          interactionOptions: InteractionOptions(
            flags: widget.lockDrag
                ? (InteractiveFlag.pinchZoom | InteractiveFlag.doubleTapZoom)
                : InteractiveFlag.all,
          ),
        ),
        children: [
          TileLayer(
            urlTemplate: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
            userAgentPackageName: 'com.alalamia.express',
          ),
          if (zone.length >= 3)
            PolygonLayer(polygons: [
              Polygon(
                points: zone.map((e) => LatLng(e[0], e[1])).toList(),
                borderColor: Brand.blue.withValues(alpha: .75),
                borderStrokeWidth: 2,
                color: Brand.blue.withValues(alpha: .10),
              ),
            ]),
          if (_routePoints.length >= 2)
            PolylineLayer(polylines: [
              Polyline(
                points: _routePoints,
                color: routeColor,
                strokeWidth: 5,
                borderColor: Colors.white,
                borderStrokeWidth: 1.5,
              ),
            ]),
          MarkerLayer(markers: markers),
        ],
      ),
      if (targetLabel != null && _routeKm != null && _routeMin != null)
        Positioned(
          top: 8,
          right: 8,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
            decoration: BoxDecoration(
              color: Brand.navy.withValues(alpha: .92),
              borderRadius: BorderRadius.circular(99),
              boxShadow: const [BoxShadow(color: Colors.black26, blurRadius: 8)],
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.directions_rounded, color: Brand.amber, size: 16),
              const SizedBox(width: 5),
              Text(
                '$targetLabel · ${_routeKm!.toStringAsFixed(1)} كم · ~$_routeMin د',
                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12),
              ),
            ]),
          ),
        ),
      if (courierPt != null)
        Positioned(
          bottom: 10,
          left: 10,
          child: Material(
            color: Colors.white,
            shape: const CircleBorder(),
            elevation: 3,
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: () => _c.move(courierPt!, 15.5),
              child: const Padding(
                padding: EdgeInsets.all(9),
                child: Icon(Icons.my_location_rounded, size: 20, color: Brand.navy),
              ),
            ),
          ),
        ),
    ]);
  }
}
