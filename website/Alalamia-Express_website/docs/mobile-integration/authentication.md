# Authentication and recovery

An account administrator uses POST /api/admin/rider-enrollment/{riderId} with a staff bearer token. The returned code lasts 15 minutes and is usable once. Reissuing it for a verified rider clears the previous password and revokes all device sessions.

Send POST /api/v1/rider/auth/enroll with this JSON shape.

    {"riderId":"R-101","deviceId":"pilot-device-1","enrollmentCode":"<staff-issued>","password":"<rider-chosen-password>"}

Use a password of 12–256 characters. Login uses POST /api/v1/rider/auth/login with the same fields except enrollmentCode. Keep the device ID stable for that installation. The server returns accessToken, refreshToken, riderId, expiresAt, and refreshExpiresAt. Times use Unix epoch milliseconds.

Store credentials in Keychain or Android Keystore-backed storage. Send Authorization: Bearer <accessToken>. Access lasts 15 minutes. Refresh lasts 30 days. Serialize requests to POST /auth/refresh with a refreshToken field. Each success rotates both tokens. Replace the pair together. If a refresh response is lost and the token is rejected, sign in again.

POST /auth/logout with the access token revokes that installation’s tokens and removes its push registration. Clear local tokens after success. Rider deactivation also revokes its sessions. Passwords use salted scrypt, and session and enrollment tokens are stored as hashes.

Staff accounts use a separate credential store and use the management authentication routes described in the [deployment guide](../deployment.md). Mobile v1 accepts only rider session tokens. Earlier simulator and static rider credentials remain scoped to the legacy API.
