#!/usr/bin/env bash
# Deploy ONLY the SMS Edge Function; never auto-push old database migrations or Git branches.
set -euo pipefail
cd "$(dirname "$0")"
[[ -f supabase/config.js && -f supabase/functions/send-bulk-sms/index.ts ]] || { echo 'Run from RUCUSO website root.'; exit 1; }
if command -v supabase >/dev/null 2>&1; then CLI=(supabase); elif command -v npx >/dev/null 2>&1; then CLI=(npx --yes supabase); else echo 'Supabase CLI or npx is required.'; exit 1; fi
REF=$(grep -Eo 'https://[a-z0-9]+\.supabase\.co' supabase/config.js | head -n 1 | sed -E 's#https://([a-z0-9]+)\.supabase\.co#\1#' || true)
[[ -n "$REF" ]] || { echo 'Could not detect project ref from supabase/config.js.'; exit 1; }
printf 'Target Supabase project: %s\n' "$REF"
read -rp 'Did you run migration 042 in this project and confirm the target? Type YES: ' OK
[[ "$OK" == YES ]] || exit 1
read -rsp 'DARSMS API key (hidden): ' KEY; echo
[[ -n "$KEY" && "$KEY" =~ ^[A-Za-z0-9_.-]+$ ]] || { echo 'Invalid key format.'; exit 1; }
read -rp 'MKENYA Supabase Auth user UUID (blank = any super-admin): ' OWNER
[[ -z "$OWNER" || "$OWNER" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]] || { echo 'Invalid UUID.'; exit 1; }
# A temporary file outside the repository keeps secrets out of shell history and Git.
umask 077
ENV_FILE=$(mktemp)
trap 'rm -f "$ENV_FILE"; unset KEY' EXIT
printf 'DARSMS_API_KEY=%s\nDARSMS_ADMIN_ID=%s\nDARSMS_LIVE_ENABLED=false\nDARSMS_MAX_BATCH_RECIPIENTS=1\n' "$KEY" "$OWNER" > "$ENV_FILE"
unset KEY
# CLI v2 uses --project-ref; v3 uses --remote. Detect from help.
if "${CLI[@]}" secrets set --help | grep -q -- '--remote'; then
  "${CLI[@]}" secrets set --remote="$REF" --env-file "$ENV_FILE" --yes
else
  "${CLI[@]}" secrets set --project-ref "$REF" --env-file "$ENV_FILE"
fi
rm -f "$ENV_FILE"
if "${CLI[@]}" functions deploy --help | grep -q -- '--remote'; then
  "${CLI[@]}" functions deploy send-bulk-sms --remote="$REF" --yes
else
  "${CLI[@]}" functions deploy send-bulk-sms --project-ref "$REF"
fi
printf '\nDeployed SMS function with live sending OFF. Review changes before publishing website.\n'
printf '%s\n' 'git add admin/sms/index.html admin/dashboard/index.html admin/heslb/index.html js/admin-sms-darsms.js supabase/supabase-client.js supabase/functions/send-bulk-sms/index.ts supabase/functions/_shared/darsms.ts supabase/migrations/042_darsms_batches.sql tests/bulk-sms.test.js tests/darsms-gateway.test.js DARSMS-SETUP.md deploy-darsms.sh' 'git diff --cached --stat' 'git commit -m "Integrate DARSMS SMS center"' 'git push origin main  # only if main is your current publishing branch'
