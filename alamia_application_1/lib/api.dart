import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiException implements Exception {
  final String message;
  final int? status;
  ApiException(this.message, [this.status]);
  @override
  String toString() => message;
}

/// Single point of contact with the backend (REST). The restaurant site and
/// the admin dashboard talk to the very same server.
class Api {
  String baseUrl;
  String? token;
  Api(this.baseUrl, [this.token]);

  Uri _u(String p) => Uri.parse('$baseUrl$p');
  Map<String, String> get _h => {
        'Content-Type': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  String get wsUrl =>
      '${baseUrl.replaceFirst(RegExp('^http'), 'ws')}/ws?token=$token';

  Future<dynamic> _send(Future<http.Response> Function() call) async {
    try {
      final r = await call().timeout(const Duration(seconds: 12));
      final body = r.body.isEmpty ? null : jsonDecode(utf8.decode(r.bodyBytes));
      if (r.statusCode >= 400) {
        throw ApiException(
            (body is Map ? body['error'] : null)?.toString() ?? 'خطأ (${r.statusCode})',
            r.statusCode);
      }
      return body;
    } on ApiException {
      rethrow;
    } catch (_) {
      throw ApiException('تعذر الاتصال بالسيرفر، تأكد من الإنترنت والعنوان');
    }
  }

  Future<dynamic> get(String p) => _send(() => http.get(_u(p), headers: _h));
  Future<dynamic> post(String p, [Map<String, dynamic>? b]) =>
      _send(() => http.post(_u(p), headers: _h, body: jsonEncode(b ?? {})));

  Future<String> login(String u, String p) async {
    final r = await post('/auth/login', {'username': u, 'password': p});
    return r['token'] as String;
  }
}
