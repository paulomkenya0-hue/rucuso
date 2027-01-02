package online.rucuso.sms.core.domain.model

import kotlinx.serialization.Serializable

/** How a campaign distributes its recipients. */
enum class RecipientScope {
    ALL_STUDENTS,
    HESLB_BENEFICIARIES,
    CUSTOM,
}

/**
 * A single outbound SMS campaign before it is submitted to the backend.
 */
data class SmsCampaignDraft(
    val message: String,
    val recipientScope: RecipientScope,
    val customPhones: List<String> = emptyList(),
) {
    val characterCount: Int get() = message.length
    val segmentCount: Int get() = maxOf(1, (characterCount + 159) / 160)
    val estimatedRecipients: Int get() = customPhones.size
}

/** Delivery summary returned by the `send-bulk-sms` Edge Function. */
@Serializable
data class SmsBatchResult(
    val requested: Int,
    val sent: Int,
    val failed: Int,
    val skipped: Int,
)

/** A persisted campaign record for the history / reports screen. */
data class Campaign(
    val id: String,
    val message: String,
    val recipientScope: String,
    val recipientCount: Int,
    val sentCount: Int,
    val failedCount: Int,
    val skippedCount: Int,
    val sentAt: String,
    val sentBy: String,
)
