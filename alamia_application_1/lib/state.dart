import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import 'api.dart';
import 'notifications.dart';

typedef J = Map<String, dynamic>;

enum LocationIssue { none, serviceOff, denied, deniedForever, mock }

/// Holds the whole courier session: auth, server state, live location,
/// websocket (offers) and the mandatory-location gate.
class AppState extends ChangeNotifier {
  static const defaultServerUrl = 'https://elalamia-production.up.railway.app';
  Api api = Api(defaultServerUrl);
  SharedPreferences? _prefs;

  bool ready = false;
  bool get loggedIn => api.token != null;
  J? data; // last /courier/state response
  String? error;
  bool busy = false;

  // location
  LocationIssue locationIssue = LocationIssue.none;
  Position? position;
  StreamSubscription<Position>? _posSub;
  Timer? _gateTimer;
  DateTime _lastSent = DateTime.fromMillisecondsSinceEpoch(0);

  // realtime
  WebSocketChannel? _ws;
  Timer? _wsPing;
  Timer? _wsRetry;
  Timer? _alertTimer;
  Timer? _tick;
  bool _expiredRefresh = false;
  int serverOffsetMs = 0; // serverNow - localNow

  // notification deduplication
  String? _lastOfferNotifiedId;
  bool? _lastInZone;
  bool? _lastBlocked;
  bool _hadPendingSettlement = false;
  String? _lastLateOrderId;

  // ---------------------------------------------------------------- init
  Future<void> init() async {
    await AppNotifications.init();
    _prefs = await SharedPreferences.getInstance();
    var savedUrl = _prefs!.getString('baseUrl') ?? defaultServerUrl;
    if (savedUrl.contains('10.0.2.2') || savedUrl.contains('192.168.') || savedUrl.contains('10.10.') || savedUrl.endsWith(':3000')) {
      savedUrl = defaultServerUrl;
      await _prefs!.setString('baseUrl', savedUrl);
    }
    api = Api(savedUrl, _prefs!.getString('token'));
    if (loggedIn) {
      try {
        await refresh();
        _startSession();
      } on ApiException catch (e) {
        if (e.status == 401) {
          await logout(silent: true);
        } else {
          error = e.message;
        }
      }
    }
    ready = true;
    notifyListeners();
  }

  Future<void> retryConnection() async {
    busy = true;
    error = null;
    notifyListeners();
    try {
      await refresh();
      _startSession();
    } on ApiException catch (e) {
      error = e.message;
      if (e.status == 401) await logout(silent: true);
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> setBaseUrl(String url) async {
    url = url.trim().replaceAll(RegExp(r'/+$'), '');
    api.baseUrl = url;
    await _prefs?.setString('baseUrl', url);
    notifyListeners();
  }

  // ---------------------------------------------------------------- auth
  Future<bool> login(String u, String p) async {
    busy = true;
    error = null;
    notifyListeners();
    try {
      final t = await api.login(u, p);
      api.token = t;
      await _prefs?.setString('token', t);
      await refresh();
      _startSession();
      return true;
    } on ApiException catch (e) {
      error = e.message;
      api.token = null;
      return false;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> logout({bool silent = false}) async {
    if (!silent && (data?['courier']?['online'] ?? false) == true) {
      try {
        await api.post('/courier/status', {'online': false});
      } catch (_) {}
    }
    _stopSession();
    api.token = null;
    data = null;
    await _prefs?.remove('token');
    notifyListeners();
  }

  // ---------------------------------------------------------------- server state
  Future<void> refresh() async {
    final r = await api.get('/courier/state') as J;
    data = r;
    serverOffsetMs = (r['server_now'] as num).toInt() - DateTime.now().millisecondsSinceEpoch;
    _syncAlert();
    _checkSystemNotifications();
    notifyListeners();
  }

  void _checkSystemNotifications() {
    final o = offer;
    if (o != null) {
      final oid = o['id']?.toString();
      if (oid != null && oid != _lastOfferNotifiedId) {
        _lastOfferNotifiedId = oid;
        final ord = o['order'] as J?;
        final rest = (ord?['restaurant']?['name'] ?? 'مطعم').toString();
        final fee = (ord?['delivery_fee'] ?? 0).toString();
        AppNotifications.showOffer(restaurant: rest, fee: fee);
      }
    } else {
      if (_lastOfferNotifiedId != null) {
        _lastOfferNotifiedId = null;
        AppNotifications.cancelOffer();
      }
    }

    final c = courier;
    if (c != null && online) {
      final iz = c['in_zone'] == true;
      final zName = (c['zone_name'] ?? 'منطقتك').toString();
      if (_lastInZone != null && _lastInZone != iz) {
        AppNotifications.showZoneAlert(inZone: iz, zoneName: zName);
      }
      _lastInZone = iz;
    } else {
      _lastInZone = null;
    }

    final w = wallet;
    if (w != null) {
      final blk = w['blocked'] == true;
      if (_lastBlocked == false && blk) {
        AppNotifications.showAlert(
          id: 1003,
          title: 'وصلت للحد الأقصى للعهدة',
          body: 'اعمل تسوية للعهدة علشان تقدر تستقبل أوردرات جديدة',
        );
      }
      _lastBlocked = blk;

      final hasPending = w['pending_settlement'] != null;
      final due = ((w['due'] ?? 0) as num).toDouble();
      if (_hadPendingSettlement && !hasPending && due <= 0) {
        AppNotifications.showAlert(
          id: 1004,
          title: 'تم تأكيد تسوية العهدة',
          body: 'تم تصفير عهدتك بنجاح وتقدر تستقبل أوردرات جديدة الآن',
        );
      }
      _hadPendingSettlement = hasPending;
    }
  }

  Future<void> _safe(Future<void> Function() f) async {
    busy = true;
    error = null;
    notifyListeners();
    try {
      await f();
    } on ApiException catch (e) {
      error = e.message;
      if (e.status == 401) await logout(silent: true);
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<String?> action(Future<dynamic> Function() f) async {
    String? err;
    await _safe(() async {
      try {
        final r = await f();
        if (r is Map && r.containsKey('courier')) {
          data = Map<String, dynamic>.from(r);
          _syncAlert();
        } else {
          await refresh();
        }
      } on ApiException catch (e) {
        err = e.message;
        rethrow;
      }
    });
    if (err != null) {
      try {
        await refresh();
      } catch (_) {}
    }
    return err;
  }

  J? get courier => data?['courier'];
  J? get wallet => data?['wallet'];
  J? get activeOrder => data?['active_order'];
  J? get offer => data?['offer'];
  bool get online => courier?['online'] == true;
  bool get blocked => wallet?['blocked'] == true;
  List<List<double>> get zone => ((data?['zone'] ?? []) as List)
      .map<List<double>>((p) => [(p[0] as num).toDouble(), (p[1] as num).toDouble()])
      .toList();
  DateTime get serverNow => DateTime.now().add(Duration(milliseconds: serverOffsetMs));

  Future<String?> setOnline(bool v) => action(() => api.post('/courier/status', {'online': v}));
  Future<String?> accept(Object orderId) => action(() => api.post('/orders/$orderId/accept', _pos()));
  Future<String?> reject(Object orderId) => action(() => api.post('/orders/$orderId/reject', _pos()));
  Future<String?> step(Object orderId, String s, [String? reason]) =>
      action(() => api.post('/orders/$orderId/$s', {..._pos(), 'reason': ?reason}));
  Future<String?> requestSettlement() => action(() => api.post('/courier/settlements'));

  J _pos() => position == null ? {} : {'lat': position!.latitude, 'lng': position!.longitude};

  // ---------------------------------------------------------------- session lifecycle
  void _startSession() {
    _startLocation();
    _connectWs();
    _tick?.cancel();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (offer != null || activeOrder != null) notifyListeners();
      final o = offer;
      if (o != null && !_expiredRefresh &&
          serverNow.millisecondsSinceEpoch > (o['expires_at'] as num).toInt() + 1500) {
        _expiredRefresh = true; // expired locally: re-sync with the server (covers a dropped websocket)
        refresh().catchError((_) {}).whenComplete(() => _expiredRefresh = false);
      }
      final ao = activeOrder;
      if (ao != null && ao['status'] == 'picked_up' && ao['picked_up_at'] != null) {
        final endMs = (ao['picked_up_at'] as num).toInt() + (((ao['expected_minutes'] ?? 20) as num) * 60000).toInt();
        final aoId = ao['id']?.toString();
        if (serverNow.millisecondsSinceEpoch > endMs && aoId != null && _lastLateOrderId != aoId) {
          _lastLateOrderId = aoId;
          AppNotifications.showAlert(
            id: 1005,
            title: 'تنبيه تأخير في التوصيل',
            body: 'تأخرت عن الوقت المتوقع للطلب #${ao['code'] ?? ''} — يرجى سرعة التسليم',
          );
        }
      }
    });
  }

  void _stopSession() {
    _posSub?.cancel();
    _gateTimer?.cancel();
    _wsPing?.cancel();
    _wsRetry?.cancel();
    _alertTimer?.cancel();
    _tick?.cancel();
    _ws?.sink.close();
    _ws = null;
    locationIssue = LocationIssue.none;
  }

  // ---------------------------------------------------------------- websocket
  void _connectWs() {
    _wsRetry?.cancel();
    if (!loggedIn) return;
    try {
      _ws?.sink.close();
      _ws = WebSocketChannel.connect(Uri.parse(api.wsUrl));
      _ws!.stream.listen(_onWs, onDone: _scheduleReconnect, onError: (_) => _scheduleReconnect());
      _wsPing?.cancel();
      _wsPing = Timer.periodic(const Duration(seconds: 20), (_) => _ws?.sink.add('ping'));
    } catch (_) {
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    _wsRetry?.cancel();
    _wsRetry = Timer(const Duration(seconds: 3), () {
      if (loggedIn) {
        _connectWs();
        refresh().catchError((_) {});
      }
    });
  }

  void _onWs(dynamic raw) {
    final m = jsonDecode(raw as String) as J;
    switch (m['type']) {
      case 'offer':
      default:
        refresh().catchError((_) {});
    }
  }

  // ---------------------------------------------------------------- incoming offer alert (sound + vibration)
  void _syncAlert() {
    if (offer != null && _alertTimer == null) {
      _alertTimer = Timer.periodic(const Duration(milliseconds: 1200), (_) {
        HapticFeedback.heavyImpact();
        SystemSound.play(SystemSoundType.alert);
      });
      HapticFeedback.heavyImpact();
      SystemSound.play(SystemSoundType.alert);
    } else if (offer == null) {
      _alertTimer?.cancel();
      _alertTimer = null;
    }
  }

  // ---------------------------------------------------------------- mandatory location
  Future<void> _startLocation() async {
    _gateTimer?.cancel();
    _gateTimer = Timer.periodic(const Duration(seconds: 4), (_) => checkLocation());
    await checkLocation();
  }

  Future<void> requestLocationPermission() async {
    await Geolocator.requestPermission();
    await checkLocation();
  }

  Future<void> checkLocation() async {
    if (!loggedIn) return;
    var issue = LocationIssue.none;
    if (!await Geolocator.isLocationServiceEnabled()) {
      issue = LocationIssue.serviceOff;
    } else {
      final p = await Geolocator.checkPermission();
      alwaysGranted = p == LocationPermission.always;
      if (p == LocationPermission.deniedForever) {
        issue = LocationIssue.deniedForever;
      } else if (p == LocationPermission.denied) {
        issue = LocationIssue.denied;
      }
    }
    if (issue == LocationIssue.none) {
      _ensureStream();
    } else {
      _posSub?.cancel();
      _posSub = null;
    }
    if (position != null && issue == LocationIssue.none && _mocked) issue = LocationIssue.mock;
    if (issue != locationIssue) {
      locationIssue = issue;
      if (issue != LocationIssue.none) {
        api.post('/courier/location-event', {'issue': issue.name}).catchError((_) {});
        if (online) setOnline(false); // can't work without location
      }
      notifyListeners();
    }
  }

  bool _mocked = false;
  bool alwaysGranted = true; // "Allow all the time" location permission

  void _ensureStream() {
    if (_posSub != null) return;
    final settings = AndroidSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 0,
      intervalDuration: const Duration(seconds: 5),
      foregroundNotificationConfig: const ForegroundNotificationConfig(
        notificationTitle: 'العالمية اكسبريس',
        notificationText: 'تتبع الموقع شغال أثناء الشيفت',
        enableWakeLock: true,
        setOngoing: true,
      ),
    );
    _posSub = Geolocator.getPositionStream(locationSettings: settings).listen((p) {
      position = p;
      _mocked = p.isMocked;
      if (_mocked && locationIssue != LocationIssue.mock) checkLocation();
      if (!_mocked && locationIssue == LocationIssue.mock) checkLocation();
      _sendLocation(p);
      notifyListeners();
    }, onError: (_) {
      _posSub?.cancel();
      _posSub = null;
    });
  }

  void _sendLocation(Position p) {
    final gap = DateTime.now().difference(_lastSent).inSeconds;
    if (gap < 5 || !loggedIn) return;
    _lastSent = DateTime.now();
    api.post('/courier/location', {
      'lat': p.latitude,
      'lng': p.longitude,
      'accuracy': p.accuracy,
      'mocked': p.isMocked,
    }).then((r) {
      final inZone = (r as J)['in_zone'] == true;
      if (data != null && courier != null && courier!['in_zone'] != inZone) {
        courier!['in_zone'] = inZone;
        if (online) {
          _lastInZone = inZone;
          AppNotifications.showZoneAlert(inZone: inZone, zoneName: (courier!['zone_name'] ?? 'منطقتك').toString());
        }
        notifyListeners();
      }
    }).catchError((_) {});
  }

  // ---------------------------------------------------------------- dev tools
  Future<String?> devReset() async {
    try {
      await api.post('/dev/reset', {
        if (position != null) 'lat': position!.latitude,
        if (position != null) 'lng': position!.longitude,
      });
      await logout(silent: true);
      return null;
    } on ApiException catch (e) {
      return e.message;
    }
  }

  Future<String?> devSimulate({String? payment}) => action(() async {
        await api.post('/dev/simulate-order', {
          'courier_id': courier!['id'],
          'payment': ?payment,
          if (position != null) 'lat': position!.latitude,
          if (position != null) 'lng': position!.longitude,
        });
        return null;
      });

  Future<String?> devSettings(J s) => action(() => api.post('/dev/settings', s));
  Future<String?> devConfirmSettlement() =>
      action(() => api.post('/dev/confirm-settlement', {'courier_id': courier!['id']}));
  Future<String?> devSetLimit(double l) =>
      action(() => api.post('/dev/set-limit', {'courier_id': courier!['id'], 'limit': l}));

  @override
  void dispose() {
    _stopSession();
    super.dispose();
  }
}
