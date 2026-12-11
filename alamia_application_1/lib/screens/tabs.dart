import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../state.dart';
import '../theme.dart';
import 'home.dart' show money;

void _snack(BuildContext c, String? m) {
  if (m != null) ScaffoldMessenger.of(c).showSnackBar(SnackBar(content: Text(m)));
}

// ------------------------------------------------------------------ history
class HistoryTab extends StatefulWidget {
  const HistoryTab({super.key});
  @override
  State<HistoryTab> createState() => _HistoryTabState();
}

class _HistoryTabState extends State<HistoryTab> {
  Future<List>? _f;
  Object? _last;

  Future<List> _load() async => (await context.read<AppState>().api.get('/courier/history')) as List;

  @override
  void initState() {
    super.initState();
    _f = _load();
  }

  @override
  Widget build(BuildContext context) {
    final n = context.select<AppState, Object?>((s) => s.data?['stats']?['delivered_today']);
    if (n != _last) {
      _last = n;
      _f = _load();
    }
    return RefreshIndicator(
      onRefresh: () async => setState(() => _f = _load()),
      child: FutureBuilder<List>(
        future: _f,
        builder: (c, snap) {
          if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
          final rows = snap.data ?? [];
          if (rows.isEmpty) {
            return ListView(children: const [
              SizedBox(height: 110),
              Icon(Icons.receipt_long_rounded, size: 54, color: Brand.line),
              SizedBox(height: 10),
              Center(child: Text('مفيش أوردرات مكتملة لسه', style: TextStyle(color: Brand.mute, fontWeight: FontWeight.w600))),
            ]);
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: rows.length,
            separatorBuilder: (_, _) => const SizedBox(height: 10),
            itemBuilder: (c, i) {
              final o = rows[i] as Map;
              final ok = o['status'] == 'delivered';
              final delay = (o['delay_minutes'] as num?)?.toDouble();
              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(15),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: (ok ? Brand.green : Brand.red).withValues(alpha: .12),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(ok ? Icons.check_circle_rounded : Icons.cancel_rounded, color: ok ? Brand.green : Brand.red, size: 22),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(o['restaurant']['name'], style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: Brand.navy)),
                          Text(
                            DateFormat('yyyy/MM/dd  HH:mm').format(DateTime.fromMillisecondsSinceEpoch((o['created_at'] as num).toInt())),
                            style: const TextStyle(color: Brand.mute, fontSize: 12),
                          ),
                        ]),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(color: Brand.bg, borderRadius: BorderRadius.circular(99)),
                        child: Text('#${o['code']}', style: const TextStyle(color: Brand.navy, fontWeight: FontWeight.w800, fontSize: 12)),
                      ),
                    ]),
                    const Divider(height: 20, color: Brand.line),
                    Row(children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(color: const Color(0xFFECFDF5), borderRadius: BorderRadius.circular(8)),
                        child: Text('توصيل ${money(o['delivery_fee'])} ج',
                            style: const TextStyle(color: Brand.green, fontWeight: FontWeight.w800, fontSize: 13)),
                      ),
                      const Spacer(),
                      if (ok && delay != null)
                        Text(delay > 0 ? 'متأخر ${delay.toStringAsFixed(0)} د' : 'في الموعد',
                            style: TextStyle(color: delay > 0 ? Brand.red : Brand.green, fontWeight: FontWeight.w700, fontSize: 13)),
                      if (!ok) Text(o['fail_reason'] ?? 'تعذر التسليم', style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w700, fontSize: 13)),
                    ]),
                  ]),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

// ------------------------------------------------------------------ wallet / delivery fee settlement
class WalletTab extends StatefulWidget {
  const WalletTab({super.key});
  @override
  State<WalletTab> createState() => _WalletTabState();
}

class _WalletTabState extends State<WalletTab> {
  Future<List>? _settlements;
  Object? _lastPending;

  Future<List> _loadSettlements() async => (await context.read<AppState>().api.get('/courier/settlements')) as List;

  @override
  void initState() {
    super.initState();
    _settlements = _loadSettlements();
  }

  String _statusAr(String? st) {
    switch (st) {
      case 'pending':
        return 'قيد المراجعة';
      case 'approved':
        return 'تمت الموافقة';
      case 'posted':
      case 'confirmed':
        return 'تم التسوية';
      case 'rejected':
        return 'مرفوض';
      case 'reversed':
        return 'تم العكس';
      default:
        return st ?? '';
    }
  }

  Color _statusColor(String? st) {
    switch (st) {
      case 'posted':
      case 'confirmed':
        return Brand.green;
      case 'rejected':
      case 'reversed':
        return Brand.red;
      default:
        return Brand.amber;
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    final w = s.wallet;
    if (w == null) return const Center(child: CircularProgressIndicator());
    final due = (w['due'] as num).toDouble();
    final earnings = ((w['earnings'] ?? 0) as num).toDouble();
    final limit = (w['limit'] as num).toDouble();
    final remaining = ((w['remaining'] ?? (limit - due).clamp(0, limit)) as num).toDouble();
    final pending = w['pending_settlement'] as Map?;
    final ratio = limit > 0 ? (due / limit).clamp(0.0, 1.0) : 0.0;
    final blocked = s.blocked;
    final key = '${pending?['id']}_${pending?['status']}_$due';
    if (key != _lastPending) {
      _lastPending = key;
      _settlements = _loadSettlements();
    }
    return RefreshIndicator(
      onRefresh: () async {
        await s.refresh();
        setState(() => _settlements = _loadSettlements());
      },
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: blocked ? [const Color(0xFF991B1B), Brand.red] : [Brand.navy, Brand.navyLight],
              begin: Alignment.topRight,
              end: Alignment.bottomLeft,
            ),
            borderRadius: BorderRadius.circular(22),
            boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .22), blurRadius: 16, offset: const Offset(0, 8))],
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              const Text('عهدة التوصيل الحالية', style: TextStyle(color: Colors.white70, fontSize: 14, fontWeight: FontWeight.w600)),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: .15), borderRadius: BorderRadius.circular(99)),
                child: Text(blocked ? 'متوقف للتسوية' : 'نشط', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
              ),
            ]),
            const SizedBox(height: 8),
            Text('${money(due)} ج', style: const TextStyle(fontSize: 40, fontWeight: FontWeight.w900, color: Colors.white)),
            const SizedBox(height: 14),
            ClipRRect(
              borderRadius: BorderRadius.circular(99),
              child: LinearProgressIndicator(
                value: ratio,
                minHeight: 10,
                color: ratio >= 1 ? const Color(0xFFFCA5A5) : (ratio > .7 ? Brand.amber : const Color(0xFF34D399)),
                backgroundColor: Colors.white24,
              ),
            ),
            const SizedBox(height: 10),
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Text('الحد الأقصى: ${money(limit)} ج', style: const TextStyle(color: Colors.white70, fontSize: 13)),
              Text('المتبقي: ${money(remaining)} ج', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13)),
            ]),
          ]),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            child: Row(children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: const Color(0xFFECFDF5), borderRadius: BorderRadius.circular(14)),
                child: const Icon(Icons.savings_rounded, color: Brand.green, size: 24),
              ),
              const SizedBox(width: 12),
              const Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('أرباحك المستحقة', style: TextStyle(fontWeight: FontWeight.w800, color: Brand.navy, fontSize: 15)),
                  Text('تُضاف تلقائياً بعد كل تسليم', style: TextStyle(color: Brand.mute, fontSize: 12)),
                ]),
              ),
              Text('${money(earnings)} ج', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: Brand.green)),
            ]),
          ),
        ),
        const SizedBox(height: 12),
        if (blocked) ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFFECACA)),
            ),
            child: const Row(children: [
              Icon(Icons.warning_amber_rounded, color: Brand.red),
              SizedBox(width: 10),
              Expanded(
                child: Text('وصلت للحد الأقصى للعهدة. مش هيوصلك أوردرات جديدة غير بعد ما تسلّم المبلغ وتتأكد التسوية من الإدارة.',
                    style: TextStyle(color: Brand.red, fontWeight: FontWeight.w700, fontSize: 13, height: 1.5)),
              ),
            ]),
          ),
          const SizedBox(height: 12),
        ],
        if (pending != null)
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBEB),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFFDE68A)),
            ),
            child: Row(children: [
              const Icon(Icons.hourglass_top_rounded, color: Brand.amber),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  pending['status'] == 'approved'
                      ? 'تمت الموافقة على تسوية ${money(pending['amount'])} ج — جاري الترحيل من الإدارة'
                      : 'طلب تسوية بمبلغ ${money(pending['amount'])} ج بانتظار تأكيد الإدارة',
                  style: const TextStyle(fontWeight: FontWeight.w700, color: Brand.navy),
                ),
              ),
            ]),
          )
        else
          BigButton(
            label: 'تم تسليم العهدة — طلب تسوية',
            icon: Icons.send_rounded,
            color: Brand.blue,
            foreground: Colors.white,
            busy: s.busy,
            onPressed: due <= 0
                ? null
                : () async {
                    final ok = await showDialog<bool>(
                      context: context,
                      builder: (c) => AlertDialog(
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                        title: const Text('تأكيد التسوية'),
                        content: Text('هتبلّغ الإدارة إنك سلّمت عهدة التوصيل بمبلغ ${money(due)} ج.'),
                        actions: [
                          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('إلغاء')),
                          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('تأكيد')),
                        ],
                      ),
                    );
                    if (ok == true) {
                      final err = await s.requestSettlement();
                      if (context.mounted) _snack(context, err ?? 'تم إرسال طلب التسوية للإدارة');
                    }
                  },
          ),
        const SizedBox(height: 20),
        const Text('سجل التسويات', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: Brand.navy)),
        const SizedBox(height: 10),
        FutureBuilder<List>(
          future: _settlements,
          builder: (c, snap) {
            final rows = snap.data ?? [];
            if (rows.isEmpty) {
              return const Padding(
                padding: EdgeInsets.symmetric(vertical: 18),
                child: Center(child: Text('مفيش تسويات سابقة', style: TextStyle(color: Brand.mute))),
              );
            }
            return Column(children: [
              for (final r in rows.cast<Map>())
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: _statusColor(r['status']?.toString()).withValues(alpha: .12),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Icon(Icons.receipt_long_rounded, color: _statusColor(r['status']?.toString()), size: 20),
                    ),
                    title: Text('${money(r['amount'])} ج', style: const TextStyle(fontWeight: FontWeight.w800, color: Brand.navy)),
                    subtitle: Text(
                      DateFormat('yyyy/MM/dd  HH:mm').format(DateTime.fromMillisecondsSinceEpoch((r['created_at'] as num).toInt())),
                      style: const TextStyle(fontSize: 12, color: Brand.mute),
                    ),
                    trailing: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(
                        color: _statusColor(r['status']?.toString()).withValues(alpha: .12),
                        borderRadius: BorderRadius.circular(99),
                      ),
                      child: Text(
                        _statusAr(r['status']?.toString()),
                        style: TextStyle(color: _statusColor(r['status']?.toString()), fontWeight: FontWeight.w800, fontSize: 12),
                      ),
                    ),
                  ),
                ),
            ]);
          },
        ),
      ]),
    );
  }
}
