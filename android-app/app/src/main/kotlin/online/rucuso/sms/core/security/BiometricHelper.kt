package online.rucuso.sms.core.security

import android.content.Context
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/**
 * Wraps the AndroidX Biometric API into a suspend-friendly interface.
 *
 * Biometric authentication is used as an additional convenience layer on top
 * of the Supabase session — it does NOT replace the backend authorization
 * check. After a successful biometric prompt, the app still verifies the
 * Supabase session via [AuthRepository.verifyAuthorization].
 */
object BiometricHelper {

    /** Whether the device can present a strong biometric prompt. */
    fun isAvailable(context: Context): Boolean {
        val manager = BiometricManager.from(context)
        return manager.canAuthenticate(BIOMETRIC_STRONG or DEVICE_CREDENTIAL) ==
                BiometricManager.BIOMETRIC_SUCCESS
    }

    /**
     * Show the biometric prompt attached to [activity].
     * [onSuccess] is called on the main thread when the user authenticates.
     * [onFailure] is called with an error message on cancellation or failure.
     */
    fun showPrompt(
        activity: FragmentActivity,
        title: String,
        subtitle: String,
        cancelLabel: String,
        onSuccess: () -> Unit,
        onFailure: (String) -> Unit,
    ) {
        val executor = ContextCompat.getMainExecutor(activity)
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                onSuccess()
            }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                if (errorCode != BiometricPrompt.ERROR_USER_CANCELED &&
                    errorCode != BiometricPrompt.ERROR_NEGATIVE_BUTTON
                ) {
                    onFailure(errString.toString())
                } else {
                    // User cancelled — not an error; silently ignore
                    onFailure("")
                }
            }
            override fun onAuthenticationFailed() {
                // Biometric not recognised — the system shows its own retry UI,
                // so we do nothing here until onAuthenticationError fires.
            }
        }

        val prompt = BiometricPrompt(activity, executor, callback)
        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setNegativeButtonText(cancelLabel)
            .setAllowedAuthenticators(BIOMETRIC_STRONG)
            .build()

        prompt.authenticate(promptInfo)
    }
}
