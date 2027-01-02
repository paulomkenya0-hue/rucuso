package online.rucuso.sms.core.domain.repository

import online.rucuso.sms.core.domain.model.AdminProfile
import online.rucuso.sms.core.util.Result

/**
 * Contract for authentication operations.
 *
 * All implementations must verify the `super_admin` role on the backend
 * (via `is_super_admin()` RPC or equivalent) before returning success.
 * The app never trusts a role value stored only on-device.
 */
interface AuthRepository {

    /**
     * Sign in with email and password. Returns [AdminProfile] only after the
     * backend confirms the caller is an active super admin.
     */
    suspend fun signIn(email: String, password: String): Result<AdminProfile>

    /** Return the current cached profile if a valid session exists, else null. */
    suspend fun currentProfile(): Result<AdminProfile?>

    /** Invalidate the Supabase session and clear the local session store. */
    suspend fun signOut(): Result<Unit>

    /**
     * Re-verify the backend authorization for an already-authenticated session.
     * Called on every app resume to guard against role changes while the app
     * is backgrounded.
     */
    suspend fun verifyAuthorization(): Result<Boolean>
}
