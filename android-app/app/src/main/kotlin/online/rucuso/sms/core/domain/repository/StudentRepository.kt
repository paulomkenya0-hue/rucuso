package online.rucuso.sms.core.domain.repository

import online.rucuso.sms.core.domain.model.Student
import online.rucuso.sms.core.domain.model.StudentSummary
import online.rucuso.sms.core.util.Result

/**
 * Contract for student registry access.
 *
 * All reads go through PostgREST with the authenticated user's JWT, so
 * the server's RLS policy (`is_staff()`) applies automatically. The Android
 * app never reads student data without a valid super-admin session.
 */
interface StudentRepository {

    /**
     * Return a paginated, optionally filtered list of students.
     *
     * @param search   Free-text — matches full_name or registration_number.
     * @param faculty  Optional faculty filter.
     * @param programme Optional programme filter.
     * @param year     Optional year_of_study filter.
     * @param status   Optional student_status filter ("active" / "inactive").
     * @param page     1-based page number.
     * @param pageSize Rows per page (server caps at 500).
     */
    suspend fun listStudents(
        search: String = "",
        faculty: String? = null,
        programme: String? = null,
        year: String? = null,
        status: String? = null,
        page: Int = 1,
        pageSize: Int = 100,
    ): Result<Pair<List<Student>, Int>> // data + total count

    /** Total student count — uses the `student_count()` RPC. */
    suspend fun studentCount(): Result<Int>

    /**
     * All distinct filter option values for the UI dropdowns
     * (programmes, faculties, years). Uses the `student_filter_options()` RPC.
     */
    suspend fun filterOptions(): Result<FilterOptions>

    /**
     * Phone numbers of all students in the specified scope.
     * Used to build the recipient list for an SMS campaign before dispatch.
     * Returns only non-null, E.164-normalised numbers.
     */
    suspend fun phonesForScope(
        faculty: String? = null,
        programme: String? = null,
        year: String? = null,
        activeOnly: Boolean = true,
    ): Result<List<String>>

    data class FilterOptions(
        val programmes: List<String>,
        val faculties: List<String>,
        val years: List<String>,
    )
}
