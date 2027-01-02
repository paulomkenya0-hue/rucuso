package online.rucuso.sms.core.domain.model

/**
 * A student record as read from the `students` table via RLS-gated PostgREST.
 *
 * Only staff (authenticated + is_staff() = true) may access this table. The
 * RLS policy is enforced on the server; the Android app does not enforce it.
 *
 * Fields match the columns in schema.sql / migration 002.
 */
data class Student(
    val id: String,
    val registrationNumber: String,
    val firstName: String,
    val middleName: String?,
    val lastName: String,
    val fullName: String,
    val programme: String?,
    val faculty: String?,
    val department: String?,
    val yearOfStudy: String?,
    val academicYear: String?,
    val phoneNumber: String?,
    val email: String?,
    val gender: String?,
    val studentStatus: String?,
) {
    val displayName: String get() = fullName.ifBlank { "$firstName $lastName" }

    val isActive: Boolean
        get() = studentStatus == null || studentStatus.equals("active", ignoreCase = true)

    /** Normalised phone for SMS dispatch (adds +255 if needed). */
    val e164Phone: String?
        get() = phoneNumber?.let { normalizeToE164(it) }

    companion object {
        fun normalizeToE164(raw: String): String? {
            val digits = raw.trim().replace(Regex("[\\s()-]"), "")
            return when {
                Regex("^\\+255[678]\\d{8}$").matches(digits)  -> digits
                Regex("^0[678]\\d{8}$").matches(digits)        -> "+255${digits.drop(1)}"
                Regex("^255[678]\\d{8}$").matches(digits)      -> "+$digits"
                else                                            -> null
            }
        }
    }
}

/** Lightweight projection for list views and recipient selection. */
data class StudentSummary(
    val id: String,
    val registrationNumber: String,
    val fullName: String,
    val programme: String?,
    val faculty: String?,
    val yearOfStudy: String?,
    val phoneNumber: String?,
)
