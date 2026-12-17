package com.example.alamia_application_1

import android.content.Context
import android.content.Intent
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val CHANNEL = "com.alalamia.express/security"

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "checkLocationIntegrity" -> {
                    result.success(checkLocationIntegrity())
                }
                "openDeveloperSettings" -> {
                    try {
                        val intent = Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(intent)
                        result.success(true)
                    } catch (_: Exception) {
                        try {
                            val fallback = Intent(Settings.ACTION_SETTINGS)
                            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(fallback)
                            result.success(true)
                        } catch (_: Exception) {
                            result.success(false)
                        }
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun isLocationMocked(loc: Location?): Boolean {
        if (loc == null) return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            loc.isMock
        } else {
            @Suppress("DEPRECATION")
            loc.isFromMockProvider
        }
    }

    private fun checkLocationIntegrity(): Map<String, Any> {
        var legacyMockSetting = false
        var lastKnownMocked = false

        // 1. Check legacy ALLOW_MOCK_LOCATION setting (Android < 6.0 / some custom ROMs)
        try {
            @Suppress("DEPRECATION")
            val allowMock = Settings.Secure.getString(contentResolver, Settings.Secure.ALLOW_MOCK_LOCATION)
            if (allowMock != null && allowMock != "0") {
                legacyMockSetting = true
            }
        } catch (_: Exception) {
        }

        // 2. Inspect active LocationManager providers directly for any mocked fix
        try {
            val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
            val providers = listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
            )
            for (provider in providers) {
                try {
                    val loc = lm.getLastKnownLocation(provider)
                    if (loc != null) {
                        // Only flag if the mocked fix is recent (within last 2 minutes) so turning Fake GPS off recovers cleanly
                        val ageMs = System.currentTimeMillis() - loc.time
                        if (ageMs < 120_000 && isLocationMocked(loc)) {
                            lastKnownMocked = true
                            break
                        }
                    }
                } catch (_: SecurityException) {
                }
            }
        } catch (_: Exception) {
        }

        return mapOf(
            "legacyMockSetting" to legacyMockSetting,
            "lastKnownMocked" to lastKnownMocked
        )
    }
}
