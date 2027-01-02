# RUCUSO SMS — ProGuard / R8 rules
# Keep Supabase / kotlinx-serialization annotations so the JSON codec works.
-keepattributes *Annotation*
-keepattributes Signature
-keepattributes Exceptions

# kotlinx.serialization
-keepclassmembers class kotlinx.serialization.json.** { *** *; }
-keepclasseswithmembers class * {
    @kotlinx.serialization.Serializable <fields>;
}
-keep class kotlinx.serialization.** { *; }
-keep @kotlinx.serialization.Serializable class * { *; }

# Supabase Kotlin SDK data models
-keep class io.github.jan.tennert.supabase.** { *; }
-dontwarn io.github.jan.tennert.supabase.**

# Ktor
-keep class io.ktor.** { *; }
-dontwarn io.ktor.**

# Keep domain/data models used for JSON serialisation
-keep class online.rucuso.sms.core.domain.model.** { *; }
-keep class online.rucuso.sms.core.data.model.** { *; }

# Hilt generated code
-keep class dagger.hilt.** { *; }
-keep class * extends dagger.hilt.android.internal.managers.ComponentSupplier { *; }
-dontwarn dagger.hilt.**

# Biometric
-keep class androidx.biometric.** { *; }

# Kotlin coroutines
-keep class kotlinx.coroutines.** { *; }
-dontwarn kotlinx.coroutines.**

# Suppress harmless warnings from Ktor / Supabase on Android
-dontwarn org.slf4j.**
-dontwarn java.awt.**
