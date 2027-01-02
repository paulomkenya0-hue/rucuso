package online.rucuso.sms.core.domain.repository

import online.rucuso.sms.core.domain.model.SmsBatchResult
import online.rucuso.sms.core.domain.model.SmsCampaignDraft
import online.rucuso.sms.core.util.Result

/**
 * Contract for SMS dispatch operations.
 *
 * The underlying provider (Beem, Africa's Talking, …) is configured server-side
 * in Supabase secrets. The Android app only knows the `send-bulk-sms` Edge
 * Function endpoint — it never holds an SMS provider key.
 *
 * Batching is handled here: [sendCampaign] walks the recipient list in chunks
 * of [BATCH_SIZE] and aggregates the counts. Progress is reported via a
 * suspend lambda so the UI can update a progress indicator on each batch.
 */
interface SmsRepository {

    companion object {
        /** Max recipients per Edge Function call — mirrors MAX_RECIPIENTS_PER_CALL in sms.ts */
        const val BATCH_SIZE = 100
    }

    /**
     * Dispatch a campaign. Calls the `send-bulk-sms` Edge Function in batches.
     *
     * @param draft        The composed message and recipient scope.
     * @param phones       Resolved E.164 phone list from [StudentRepository.phonesForScope]
     *                     or the HESLB beneficiary register.
     * @param onBatchDone  Called after each batch with cumulative (sent, total).
     */
    suspend fun sendCampaign(
        draft: SmsCampaignDraft,
        phones: List<String>,
        onBatchDone: ((sent: Int, total: Int) -> Unit)? = null,
    ): Result<SmsBatchResult>

    /**
     * Phone numbers of active HESLB beneficiaries.
     * Fetched from the `heslb_beneficiaries` table, which requires
     * `is_heslb_manager()` to be true (checked server-side by RLS).
     */
    suspend fun heslbBeneficiaryPhones(): Result<List<String>>
}
