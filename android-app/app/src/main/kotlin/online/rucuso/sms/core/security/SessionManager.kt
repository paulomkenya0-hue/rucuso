package online.rucuso.sms.core.security

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Encrypted storage for the administrator's session state.
 *
 * Uses [EncryptedSharedPreferences] backed by the Android Keystore system.
 * The encryption key is hardware-backed on devices that support it and is
 * never exported. Cloud backup is disabled via data_extraction_rules.xml.
 *
 * What is stored:
 *   - admin_id: UUID of the authenticated profile row.
 *   - admin_name: Display name (non-sensitive, cached for UI only).
 *   - admin_role: Role string cached from the last backend verification.
 *   - biometric_enabled: Whether the user has opted in to biometric login.
 *
 * What is NOT stored here:
 *   - The Supabase access token or refresh token. The Supabase Auth SDK manages
 *     those in its own storage. This class only holds the app-layer state that
 *     would otherwise require a network round-trip just to show a username.
 *   - Passwords, SMS provider keys, or service-role keys.
 */
@Singleton
class SessionManager @Inject constructor(
    @ApplicationContext private val context: Context,
) {
    private val prefs by lazy {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var adminId: String?
        get() = prefs.getString(KEY_ADMIN_ID, null)
        set(v) = prefs.edit().putString(KEY_ADMIN_ID, v).apply()

    var adminName: String?
        get() = prefs.getString(KEY_ADMIN_NAME, null)
        set(v) = prefs.edit().putString(KEY_ADMIN_NAME, v).apply()

    var adminRole: String?
        get() = prefs.getString(KEY_ADMIN_ROLE, null)
        set(v) = prefs.edit().putString(KEY_ADMIN_ROLE, v).apply()

    var biometricEnabled: Boolean
        get() = prefs.getBoolean(KEY_BIOMETRIC_ENABLED, false)
        set(v) = prefs.edit().putBoolean(KEY_BIOMETRIC_ENABLED, v).apply()

    fun hasSession(): Boolean = adminId != null

    fun clear() {
        prefs.edit()
            .remove(KEY_ADMIN_ID)
            .remove(KEY_ADMIN_NAME)
            .remove(KEY_ADMIN_ROLE)
            .apply()
        // biometricEnabled is preserved across sign-outs intentionally,
        // so the user does not have to re-enable it after each session.
    }

    companion object {
        private const val PREFS_NAME = "rucuso_sms_session"
        private const val KEY_ADMIN_ID = "admin_id"
        private const val KEY_ADMIN_NAME = "admin_name"
        private const val KEY_ADMIN_ROLE = "admin_role"
        private const val KEY_BIOMETRIC_ENABLED = "biometric_enabled"
    }
}
