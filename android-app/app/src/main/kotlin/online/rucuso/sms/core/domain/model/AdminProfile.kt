package online.rucuso.sms.core.domain.model

/**
 * The signed-in administrator's identity, resolved from `profiles` after
 * Supabase Auth succeeds.
 *
 * Authorization is ALWAYS verified on the backend via RPC (`is_super_admin()`)
 * or Edge Function (`requireSuperAdmin()`). This object is a cache of the
 * server's answer, not an authoritative source of truth.
 */
data class AdminProfile(
    val id: String,
    val fullName: String,
    val role: Role,
    val active: Boolean,
    val mustChangePassword: Boolean,
) {
    enum class Role {
        SUPER_ADMIN,
        ADMIN,
        LEADER,
        UNKNOWN;

        companion object {
            fun fromString(raw: String?): Role = when (raw?.lowercase()) {
                "super_admin" -> SUPER_ADMIN
                "admin"       -> ADMIN
                "leader"      -> LEADER
                else          -> UNKNOWN
            }
        }
    }

    /** True only when the backend confirmed super_admin and the account is usable. */
    val isSuperAdmin: Boolean
        get() = role == Role.SUPER_ADMIN && active && !mustChangePassword
}
