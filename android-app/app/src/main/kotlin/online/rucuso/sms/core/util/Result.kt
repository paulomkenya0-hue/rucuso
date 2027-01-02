package online.rucuso.sms.core.util

/**
 * A discriminated union for async operations that can succeed or fail without
 * throwing across suspension boundaries.
 *
 * Usage:
 *   val result = repository.signIn(email, password)
 *   when (result) {
 *       is Result.Success -> { /* use result.data */ }
 *       is Result.Error   -> { /* show result.message */ }
 *       is Result.Loading -> { /* show spinner */ }
 *   }
 */
sealed class Result<out T> {
    data class Success<T>(val data: T) : Result<T>()
    data class Error(
        val message: String,
        val code: ErrorCode = ErrorCode.UNKNOWN,
        val cause: Throwable? = null,
    ) : Result<Nothing>()
    data object Loading : Result<Nothing>()
}

enum class ErrorCode {
    UNKNOWN,
    NETWORK,
    UNAUTHORIZED,       // 401 — no valid session
    FORBIDDEN,          // 403 — session valid but not super_admin
    NOT_FOUND,
    DUPLICATE,
    VALIDATION,
    SERVER_ERROR,
    SMS_PROVIDER_ERROR,
}

/** Map a Throwable to a [Result.Error] with an appropriate code. */
fun Throwable.toResultError(): Result.Error {
    val msg = message ?: "Unknown error"
    val code = when {
        msg.contains("401") || msg.contains("NOT_AUTHENTICATED")     -> ErrorCode.UNAUTHORIZED
        msg.contains("403") || msg.contains("FORBIDDEN")             -> ErrorCode.FORBIDDEN
        msg.contains("42501") || msg.contains("row-level security")  -> ErrorCode.FORBIDDEN
        msg.contains("23505") || msg.contains("duplicate")           -> ErrorCode.DUPLICATE
        msg.contains("network") || msg.contains("connect")
            || msg.contains("timeout", ignoreCase = true)            -> ErrorCode.NETWORK
        msg.contains("SMS_PROVIDER")                                 -> ErrorCode.SMS_PROVIDER_ERROR
        else                                                          -> ErrorCode.UNKNOWN
    }
    return Result.Error(msg, code, this)
}

/** Convenience: execute [block] and wrap any exception in [Result.Error]. */
suspend inline fun <T> runCatching(crossinline block: suspend () -> T): Result<T> =
    try {
        Result.Success(block())
    } catch (e: Throwable) {
        e.toResultError()
    }
