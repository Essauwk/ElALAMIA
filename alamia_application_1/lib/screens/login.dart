import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';
import '../state.dart';
import '../theme.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _u = TextEditingController();
  final _p = TextEditingController();
  late final TextEditingController _url;
  bool _hide = true;

  @override
  void initState() {
    super.initState();
    _url = TextEditingController(text: context.read<AppState>().api.baseUrl);
  }

  @override
  Widget build(BuildContext context) {
    final s = context.watch<AppState>();
    return Scaffold(
      backgroundColor: Brand.bg,
      body: SingleChildScrollView(
        child: Column(children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.fromLTRB(24, 56, 24, 34),
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                colors: [Brand.navy, Brand.navyLight],
                begin: Alignment.topRight,
                end: Alignment.bottomLeft,
              ),
              borderRadius: BorderRadius.vertical(bottom: Radius.circular(32)),
            ),
            child: SafeArea(
              bottom: false,
              child: Column(children: [
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(22),
                    boxShadow: const [BoxShadow(color: Colors.black26, blurRadius: 18, offset: Offset(0, 6))],
                  ),
                  child: Image.asset('logo.png', width: 92, height: 92, fit: BoxFit.contain),
                ),
                const SizedBox(height: 16),
                const Text('العالمية اكسبريس',
                    style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: Colors.white)),
                const SizedBox(height: 4),
                Text('تطبيق المندوبين — تسجيل الدخول',
                    style: TextStyle(fontSize: 14, color: Colors.white.withValues(alpha: .8))),
              ]),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 22, 20, 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(children: [
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: Brand.line),
                    boxShadow: [BoxShadow(color: Brand.navy.withValues(alpha: .06), blurRadius: 20, offset: const Offset(0, 8))],
                  ),
                  child: Column(children: [
                    TextField(
                      controller: _u,
                      autocorrect: false,
                      textDirection: TextDirection.ltr,
                      decoration: const InputDecoration(
                        labelText: 'اسم المستخدم',
                        prefixIcon: Icon(Icons.person_outline, color: Brand.blue),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _p,
                      obscureText: _hide,
                      textDirection: TextDirection.ltr,
                      decoration: InputDecoration(
                        labelText: 'كلمة المرور',
                        prefixIcon: const Icon(Icons.lock_outline, color: Brand.blue),
                        suffixIcon: IconButton(
                          icon: Icon(_hide ? Icons.visibility_outlined : Icons.visibility_off_outlined, color: Brand.mute),
                          onPressed: () => setState(() => _hide = !_hide),
                        ),
                      ),
                    ),
                    if (s.error != null) ...[
                      const SizedBox(height: 14),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFFECACA)),
                        ),
                        child: Row(children: [
                          const Icon(Icons.error_outline, color: Brand.red, size: 20),
                          const SizedBox(width: 8),
                          Expanded(child: Text(s.error!, style: const TextStyle(color: Brand.red, fontWeight: FontWeight.w700, fontSize: 13))),
                        ]),
                      ),
                    ],
                    const SizedBox(height: 20),
                    BigButton(
                      label: 'تسجيل الدخول',
                      icon: Icons.login_rounded,
                      color: Brand.blue,
                      foreground: Colors.white,
                      busy: s.busy,
                      onPressed: () async {
                        await s.setBaseUrl(_url.text);
                        s.login(_u.text, _p.text);
                      },
                    ),
                  ]),
                ),
                const SizedBox(height: 14),
                Card(
                  child: ExpansionTile(
                    shape: const Border(),
                    leading: const Icon(Icons.dns_outlined, color: Brand.mute, size: 20),
                    title: const Text('إعدادات السيرفر', style: TextStyle(color: Brand.text, fontWeight: FontWeight.w700, fontSize: 14)),
                    childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                    children: [
                      TextField(
                        controller: _url,
                        textDirection: TextDirection.ltr,
                        decoration: const InputDecoration(
                          labelText: 'عنوان السيرفر',
                          helperText: 'المحاكي: http://10.0.2.2:4170 — موبايل حقيقي: http://IP-الجهاز:4170',
                          helperMaxLines: 2,
                        ),
                      ),
                    ],
                  ),
                ),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}
