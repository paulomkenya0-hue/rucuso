package online.rucuso.sms.core.data.repository

import io.github.jan.tennert.supabase.postgrest.postgrest
import io.github.jan.tennert.supabase.postgrest.rpc
import io.github.jan.tennert.supabase.postgrest.query.Count
import io.github.jan.tennert.supabase.postgrest.query.Order
import online.rucuso.sms.core.data.model.RemoteFilterOptions
import online.rucuso.sms.core.data.model.RemoteStudent
import online.rucuso.sms.core.data.remote.SupabaseProvider
import online.rucuso.sms.core.domain.model.Student
import online.rucuso.sms.core.domain.repository.StudentRepository
import online.rucuso.sms.core.util.Result
import online.rucuso.sms.core.util.runCatching
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class StudentRepositoryImpl @Inject constructor(
    private val supabase: SupabaseProvider,
) : StudentRepository {

    override suspend fun listStudents(
        search: String,
        faculty: String?,
        programme: String?,
        year: String?,
        status: String?,
        page: Int,
        pageSize: Int,
    ): Result<Pair<List<Student>, Int>> = runCatching {
        val safePageSize = pageSize.coerceIn(1, 500)
        val from = (page - 1) * safePageSize
        val to = from + safePageSize - 1

        val result = supabase.client.postgrest
            .from("students")
            .select(
                columns = buildString {
                    append("id, registration_number, first_name, middle_name, last_name, ")
                    append("full_name, programme, faculty, department, year_of_study, ")
                    append("academic_year, phone_number, email, gender, student_status")
                }
            ) {
                // Server-side filters (PostgREST translates these to WHERE clauses)
                filter {
                    if (!faculty.isNullOrBlank()) eq("faculty", faculty)
                    if (!programme.isNullOrBlank()) eq("programme", programme)
                    if (!year.isNullOrBlank()) eq("year_of_study", year)
                    if (!status.isNullOrBlank()) eq("student_status", status)
                    if (search.isNotBlank()) {
                        val term = search.trim()
                        or {
                            ilike("full_name", "%$term%")
                            ilike("registration_number", "%$term%")
                        }
                    }
                }
                order("registration_number", Order.ASCENDING)
                range(from.toLong(), to.toLong())
                count(Count.EXACT)
            }

        val students = result.decodeList<RemoteStudent>().map { it.toDomain() }
        val total = result.countOrNull()?.toInt() ?: students.size
        Pair(students, total)
    }

    override suspend fun studentCount(): Result<Int> = runCatching {
        val count: Long = supabase.client.postgrest
            .rpc("student_count")
            .decodeAs()
        count.toInt()
    }

    override suspend fun filterOptions(): Result<StudentRepository.FilterOptions> = runCatching {
        val rows = supabase.client.postgrest
            .rpc("student_filter_options")
            .decodeList<RemoteFilterOptions>()
        val first = rows.firstOrNull() ?: RemoteFilterOptions()
        StudentRepository.FilterOptions(
            programmes = first.programmes,
            faculties = first.faculties,
            years = first.years,
        )
    }

    override suspend fun phonesForScope(
        faculty: String?,
        programme: String?,
        year: String?,
        activeOnly: Boolean,
    ): Result<List<String>> = runCatching {
        // We page through the whole table in chunks of 1000 to avoid hitting
        // the PostgREST Max Rows cap on a single request.
        val phones = mutableListOf<String>()
        val chunkSize = 1000
        var from = 0
        while (true) {
            val chunk = supabase.client.postgrest
                .from("students")
                .select("phone_number") {
                    filter {
                        if (activeOnly) or {
                            isNull("student_status")
                            eq("student_status", "active")
                        }
                        if (!faculty.isNullOrBlank()) eq("faculty", faculty)
                        if (!programme.isNullOrBlank()) eq("programme", programme)
                        if (!year.isNullOrBlank()) eq("year_of_study", year)
                    }
                    range(from.toLong(), (from + chunkSize - 1).toLong())
                }
                .decodeList<Map<String, String?>>()

            chunk.forEach { row ->
                val raw = row["phone_number"] ?: return@forEach
                val normalized = Student.normalizeToE164(raw) ?: return@forEach
                phones.add(normalized)
            }

            if (chunk.size < chunkSize) break
            from += chunkSize
        }
        phones.distinct()
    }
}
