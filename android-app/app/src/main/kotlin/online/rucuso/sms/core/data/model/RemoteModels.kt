package online.rucuso.sms.core.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import online.rucuso.sms.core.domain.model.AdminProfile
import online.rucuso.sms.core.domain.model.Student
import online.rucuso.sms.core.domain.model.StudentSummary

/**
 * Wire-format models that map 1:1 to Supabase PostgREST column names.
 * These are kept in the data layer so domain models never carry
 * serialisation annotations.
 */

@Serializable
data class RemoteProfile(
    val id: String,
    @SerialName("full_name")     val fullName: String,
    val role: String,
    val active: Boolean,
    @SerialName("must_change_password") val mustChangePassword: Boolean? = false,
) {
    fun toDomain(): AdminProfile = AdminProfile(
        id = id,
        fullName = fullName,
        role = AdminProfile.Role.fromString(role),
        active = active,
        mustChangePassword = mustChangePassword ?: false,
    )
}

@Serializable
data class RemoteStudent(
    val id: String,
    @SerialName("registration_number") val registrationNumber: String,
    @SerialName("first_name")          val firstName: String,
    @SerialName("middle_name")         val middleName: String? = null,
    @SerialName("last_name")           val lastName: String,
    @SerialName("full_name")           val fullName: String,
    val programme: String? = null,
    val faculty: String? = null,
    val department: String? = null,
    @SerialName("year_of_study")       val yearOfStudy: String? = null,
    @SerialName("academic_year")       val academicYear: String? = null,
    @SerialName("phone_number")        val phoneNumber: String? = null,
    val email: String? = null,
    val gender: String? = null,
    @SerialName("student_status")      val studentStatus: String? = null,
) {
    fun toDomain(): Student = Student(
        id = id,
        registrationNumber = registrationNumber,
        firstName = firstName,
        middleName = middleName,
        lastName = lastName,
        fullName = fullName,
        programme = programme,
        faculty = faculty,
        department = department,
        yearOfStudy = yearOfStudy,
        academicYear = academicYear,
        phoneNumber = phoneNumber,
        email = email,
        gender = gender,
        studentStatus = studentStatus,
    )

    fun toSummary(): StudentSummary = StudentSummary(
        id = id,
        registrationNumber = registrationNumber,
        fullName = fullName,
        programme = programme,
        faculty = faculty,
        yearOfStudy = yearOfStudy,
        phoneNumber = phoneNumber,
    )
}

@Serializable
data class RemoteFilterOptions(
    val programmes: List<String> = emptyList(),
    val faculties: List<String> = emptyList(),
    val years: List<String> = emptyList(),
)

@Serializable
data class RemoteHeslbBeneficiary(
    @SerialName("index_number") val indexNumber: String,
    val phone: String,
)

@Serializable
data class RemoteBulkSmsResult(
    val requested: Int = 0,
    val sent: Int = 0,
    val failed: Int = 0,
    val skipped: Int = 0,
)
