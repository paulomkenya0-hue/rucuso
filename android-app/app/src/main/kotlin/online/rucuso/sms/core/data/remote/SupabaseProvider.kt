package online.rucuso.sms.core.data.remote

import io.github.jan.tennert.supabase.SupabaseClient
import io.github.jan.tennert.supabase.createSupabaseClient
import io.github.jan.tennert.supabase.functions.Functions
import io.github.jan.tennert.supabase.postgrest.Postgrest
import io.github.jan.tennert.supabase.auth.Auth
import io.ktor.client.HttpClient
import io.ktor.client.engine.android.Android
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import online.rucuso.sms.BuildConfig
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Provides the single [SupabaseClient] instance used throughout the app.
 *
 * Security notes:
 * - Only the anon (publishable) key is embedded here, read from BuildConfig
 *   which reads it from local.properties (never committed to git).
 * - The service-role key NEVER appears in Android code — it lives in
 *   Supabase secrets and is used only by Edge Functions server-side.
 * - Every request carries the user's JWT as Bearer, so RLS applies.
 * - TLS 1.2+ is enforced by network_security_config.xml.
 */
@Singleton
class SupabaseProvider @Inject constructor() {

    val client: SupabaseClient by lazy {
        createSupabaseClient(
            supabaseUrl = BuildConfig.SUPABASE_URL,
            supabaseKey = BuildConfig.SUPABASE_ANON_KEY,
        ) {
            install(Auth) {
                // Session tokens are stored by the Supabase SDK in the app's
                // private storage, NOT in SharedPreferences in cleartext.
                // We additionally wrap the refresh token with EncryptedSharedPreferences
                // in SessionManager for defence-in-depth.
            }
            install(Postgrest)
            install(Functions)
        }
    }
}
