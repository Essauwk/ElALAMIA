import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../state.dart';
import '../theme.dart';
import 'home.dart';
import 'offer.dart';
import 'tabs.dart';

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _i = 0;

  Future<void> _confirmLogout(BuildContext context, AppState s) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: const Text('تسجيل الخروج؟'),
        content: const Text('هتتحول لأوفلاين ومش هيوصلك أوردرات جديدة.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('إلغاء')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Brand.red),
            onPressed: () => Navigator.pop(c, true),
            child: const Text('خروج'),
          ),
        ],
      ),
    );
    if (ok == true) s.logout();
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    if (s.data == null || s.courier == null || s.wallet == null) {
      return Scaffold(
        appBar: AppBar(
          title: Row(children: [
            Container(
              padding: const EdgeInsets.all(4),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(10)),
              child: Image.asset('logo.png', height: 28, width: 28, fit: BoxFit.contain),
            ),
            const SizedBox(width: 10),
            const Text('العالمية إكسبرس'),
          ]),
        ),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: Brand.line),
              ),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: const BoxDecoration(color: Color(0xFFFEF2F2), shape: BoxShape.circle),
                  child: const Icon(Icons.cloud_off_rounded, size: 42, color: Brand.red),
                ),
                const SizedBox(height: 16),
                Text(
                  s.error ?? 'تعذر الاتصال بالسيرفر',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Brand.navy),
                ),
                const SizedBox(height: 6),
                Text(
                  s.api.baseUrl,
                  textDirection: TextDirection.ltr,
                  style: const TextStyle(color: Brand.mute, fontSize: 13),
                ),
                const SizedBox(height: 22),
                BigButton(
                  label: 'إعادة المحاولة',
                  icon: Icons.refresh_rounded,
                  color: Brand.navy,
                  foreground: Colors.white,
                  busy: s.busy,
                  onPressed: () => s.retryConnection(),
                ),
                const SizedBox(height: 10),
                OutlinedButton.icon(
                  onPressed: () => s.logout(silent: true),
                  icon: const Icon(Icons.settings_outlined),
                  label: const Text('تغيير السيرفر / تسجيل الدخول'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
              ]),
            ),
          ),
        ),
      );
    }

    final pages = [
      HomeTab(
        goWallet: () => setState(() => _i = 2),
        onLogout: () => _confirmLogout(context, s),
      ),
      const HistoryTab(),
      const WalletTab(),
    ];

    return Stack(children: [
      Scaffold(
        appBar: _i == 0
            ? null
            : AppBar(
                title: Text(_i == 1 ? 'سجل الطلبات' : 'عهدة التوصيل والحساب'),
                centerTitle: true,
                actions: [
                  IconButton(
                    tooltip: 'تحديث',
                    icon: const Icon(Icons.refresh_rounded),
                    onPressed: () => s.refresh().catchError((_) {}),
                  ),
                ],
              ),
        body: IndexedStack(index: _i, children: pages),
        bottomNavigationBar: Container(
          decoration: BoxDecoration(
            color: Colors.white,
            border: const Border(top: BorderSide(color: Brand.line)),
            boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .06), blurRadius: 14, offset: const Offset(0, -3))],
          ),
          child: NavigationBar(
            selectedIndex: _i,
            onDestinationSelected: (v) => setState(() => _i = v),
            destinations: [
              const NavigationDestination(
                icon: Icon(Icons.home_outlined),
                selectedIcon: Icon(Icons.home_rounded),
                label: 'الرئيسية',
              ),
              const NavigationDestination(
                icon: Icon(Icons.assignment_outlined),
                selectedIcon: Icon(Icons.assignment_rounded),
                label: 'طلباتي',
              ),
              NavigationDestination(
                icon: Badge(
                  isLabelVisible: s.blocked,
                  label: const Text('!'),
                  child: const Icon(Icons.account_balance_wallet_outlined),
                ),
                selectedIcon: const Icon(Icons.account_balance_wallet_rounded),
                label: 'العهدة',
              ),
            ],
          ),
        ),
      ),
      if (s.offer != null) const Positioned.fill(child: OfferScreen()),
    ]);
  }
}
