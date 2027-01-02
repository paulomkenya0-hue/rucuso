package online.rucuso.sms.core.data.repository

import io.github.jan.tennert.supabase.auth.auth
import io.github.jan.tennert.supabase.auth.providers.builtin.Email
import io.github.jan.tennert.supabase.postgrest.postgrest
import io.github.jan.tennert.supabase.postgrest.rpc
import kotlinx.serialization.json.buildJsonObject
import online.rucuso.sms.core.data.model.RemoteProfile
import online.rucuso.sms.core.data.remote.SupabaseProvider
import online.rucuso.sms.core.domain.model.AdminProfile
import online.rucuso.sms.core.domain.repository.AuthRepository
import online.rucuso.sms.core.security.SessionManager
import online.rucuso.sms.core.util.Result
import online.rucuso.sms.core.util.runCatching
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Concrete [AuthRepository] backed by the Supabase Auth SDK.
 *
 * Authorization flow:
 *   1. Sign in with email + password via Supabase Auth.
 *   2. Fetch the `profiles` row for the signed-in user.
 *   3. Call `is_super_admin()` RPC — a security-definer function that checks
 *      active = true, must_change_password = false, role = 'super_admin'.
 *   4. Only return [AdminProfile] when step 3 is true.
 *
 * The role check happens on the Postgres server, not in this file. This class
 * cannot be tricked by modifying the AdminProfile object on the device.
 */
@Singleton
class AuthRepositoryImpl @Inject constructor(
    private val supabase: SupabaseProvider,
    private val session: SessionManager,
) : AuthRepository {

    override suspend fun signIn(email: String, password: String): Result<AdminProfile> =
        runCatching {
            // Step 1 — Supabase Auth
            supabase.client.auth.signInWith(Email) {
                this.email = email.trim()
                this.password = password
            }

            // Step 2 — load profile
            val userId = supabase.client.auth.currentUserOrNull()?.id
                ?: error("Auth succeeded but no user ID available")

            val remoteProfile = supabase.client.postgrest
                .from("profiles")
                .select { filter { eq("id", userId) } }
                .decodeSingle<RemoteProfile>()

            // Step 3 — backend authorization check
            val isAuthorized: Boolean = supabase.client.postgrest
                .rpc("is_super_admin")
                .decodeAs()

            if (!isAuthorized) {
                supabase.client.auth.signOut()
                error("FORBIDDEN: account is not an active super admin")
            }

            val profile = remoteProfile.toDomain()

            // Persist minimal state to encrypted local store
            session.adminId = profile.id
            session.adminName = profile.fullName
            session.adminRole = remoteProfile.role

            profile
        }

    override suspend fun currentProfile(): Result<AdminProfile?> = runCatching {
        val supabaseSession = supabase.client.auth.currentSessionOrNull()
            ?: return Result.Success(null)

        val userId = supabaseSession.user?.id ?: return Result.Success(null)

        val remoteProfile = supabase.client.postgrest
            .from("profiles")
            .select { filter { eq("id", userId) } }
            .decodeSingle<RemoteProfile>()

        remoteProfile.toDomain()
    }

    override suspend fun signOut(): Result<Unit> = runCatching {
        supabase.client.auth.signOut()
        session.clear()
    }

    override suspend fun verifyAuthorization(): Result<Boolean> = runCatching {
        // Re-run the backend check on every resume — a role change server-side
        // takes effect immediately on the next app open.
        supabase.client.postgrest
            .rpc("is_super_admin")
            .decodeAs<Boolean>()
    }
}
