import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../state.dart';
import '../theme.dart';

class _OfferWaveClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size size) {
    final p = Path()..lineTo(0, size.height - 28);
    p.quadraticBezierTo(size.width * 0.5, size.height + 12, size.width, size.height - 28);
    p.lineTo(size.width, 0);
    p.close();
    return p;
  }

  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}

class OfferScreen extends StatelessWidget {
  const OfferScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final offer = s.offer;
    if (offer == null) return const SizedBox.shrink();
    final o = offer['order'] as J;
    final rest = o['restaurant'] as J;
    final expires = DateTime.fromMillisecondsSinceEpoch((offer['expires_at'] as num).toInt());
    final left = expires.difference(s.serverNow).inSeconds.clamp(0, 30);
    final formattedTime = '00:${left.toString().padLeft(2, '0')}';

    return Material(
      color: Brand.bg,
      child: Column(children: [
        // Curved Deep Navy Top Hero with Delivery Bag Badge + Amber "طلب جديد" Pill
        Stack(alignment: Alignment.bottomCenter, clipBehavior: Clip.none, children: [
          ClipPath(
            clipper: _OfferWaveClipper(),
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(20, 14, 20, 52),
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  colors: [Brand.navy, Brand.navyLight],
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                ),
              ),
              child: SafeArea(
                bottom: false,
                child: Column(children: [
                  Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Container(
                      padding: const EdgeInsets.all(5),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(10)),
                      child: Image.asset('logo.png', height: 26, width: 26, fit: BoxFit.contain),
                    ),
                    const SizedBox(width: 8),
                    const Text('العالمية إكسبرس',
                        style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w900)),
                  ]),
                  const SizedBox(height: 18),
                  Container(
                    width: 86,
                    height: 86,
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFFFBBF24), Color(0xFFD97706)],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(24),
                      boxShadow: [BoxShadow(color: Brand.amber.withValues(alpha: .45), blurRadius: 20, offset: const Offset(0, 8))],
                    ),
                    child: const Icon(Icons.shopping_bag_rounded, color: Brand.navy, size: 46),
                  ),
                ]),
              ),
            ),
          ),
          Positioned(
            bottom: -16,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 38, vertical: 10),
              decoration: BoxDecoration(
                color: Brand.amber,
                borderRadius: BorderRadius.circular(99),
                boxShadow: [BoxShadow(color: Brand.amber.withValues(alpha: .4), blurRadius: 14, offset: const Offset(0, 5))],
              ),
              child: const Text('طلب جديد',
                  style: TextStyle(color: Brand.navy, fontSize: 20, fontWeight: FontWeight.w900)),
            ),
          ),
        ]),

        const SizedBox(height: 28),

        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20),
            child: Column(children: [
              // Clean White Elevated Order Details Card
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: Brand.line),
                  boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .06), blurRadius: 16, offset: const Offset(0, 6))],
                ),
                child: Column(children: [
                  Row(children: [
                    Container(
                      padding: const EdgeInsets.all(9),
                      decoration: BoxDecoration(color: const Color(0xFFFFF1F2), borderRadius: BorderRadius.circular(12)),
                      child: const Icon(Icons.storefront_rounded, color: Brand.red, size: 24),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(rest['name'],
                          style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w900, color: Brand.navy)),
                    ),
                  ]),
                  const Divider(height: 24, color: Brand.line),
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Icon(Icons.location_on_rounded, color: Brand.navy, size: 20),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        const Text('عنوان الاستلام', style: TextStyle(color: Brand.mute, fontSize: 12, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 2),
                        Text(rest['address'] ?? '—',
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Brand.text)),
                      ]),
                    ),
                  ]),
                  const Divider(height: 24, color: Brand.line),
                  Row(children: [
                    Expanded(
                      child: Row(children: [
                        const Icon(Icons.route_rounded, color: Brand.navy, size: 20),
                        const SizedBox(width: 8),
                        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Text('المسافة', style: TextStyle(color: Brand.mute, fontSize: 12, fontWeight: FontWeight.w600)),
                          Text(offer['pickup_km'] == null ? '—' : '${offer['pickup_km']} كم',
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: Brand.navy)),
                        ]),
                      ]),
                    ),
                    Container(width: 1, height: 34, color: Brand.line),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Row(children: [
                        const Icon(Icons.delivery_dining_rounded, color: Brand.green, size: 22),
                        const SizedBox(width: 8),
                        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Text('سعر التوصيل', style: TextStyle(color: Brand.mute, fontSize: 12, fontWeight: FontWeight.w600)),
                          Text('${_n(o['delivery_fee'])} ج',
                              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: Brand.green)),
                        ]),
                      ]),
                    ),
                  ]),
                ]),
              ),

              const SizedBox(height: 22),

              // Big Digital Countdown Timer (00:25)
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(Icons.timer_outlined, size: 36, color: left <= 8 ? Brand.red : Brand.navy),
                const SizedBox(width: 8),
                Text(
                  formattedTime,
                  textDirection: TextDirection.ltr,
                  style: TextStyle(
                    fontSize: 40,
                    fontWeight: FontWeight.w900,
                    color: left <= 8 ? Brand.red : Brand.navy,
                    letterSpacing: 1.5,
                  ),
                ),
              ]),
              const SizedBox(height: 2),
              const Text('الوقت المتبقي للرد', style: TextStyle(color: Brand.mute, fontSize: 14, fontWeight: FontWeight.w600)),

              if (s.error != null) ...[
                const SizedBox(height: 10),
                Text(s.error!, textAlign: TextAlign.center, style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w700)),
              ],
            ]),
          ),
        ),

        // Bottom Accept (Deep Navy) + Reject (Clean Outlined) Buttons
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 18),
            child: Column(children: [
              BigButton(
                label: left == 0 ? 'انتهى الوقت' : 'قبول الطلب',
                color: Brand.navy,
                foreground: Colors.white,
                busy: s.busy,
                onPressed: left == 0
                    ? null
                    : () async {
                        final err = await s.accept(o['id'].toString());
                        if (err != null && context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
                        }
                      },
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                height: 50,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Brand.navy,
                    side: const BorderSide(color: Brand.navy, width: 1.4),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(15)),
                    textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  onPressed: s.busy
                      ? null
                      : () async {
                          final err = await s.reject(o['id'].toString());
                          if (err != null && context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
                          }
                        },
                  child: const Text('رفض'),
                ),
              ),
            ]),
          ),
        ),
      ]),
    );
  }

  static String _n(dynamic v) {
    final n = v as num;
    return n.toStringAsFixed(n % 1 == 0 ? 0 : 1);
  }
}
