# MISDAQ (مِصداق) Supabase Backend — Architecture, Migrations & Edge Functions

This directory contains the complete production database schema, Row Level Security (RLS) policies, atomic RPCs, and Deno Edge Functions for **MISDAQ (مِصداق)**.

## Architecture Summary

- **Auth**: Supabase Auth (`auth.users` synced safely via `private.handle_auth_user_sync()` trigger into `public.users`, ignoring metadata role/status injection).
- **Database**: Supabase PostgreSQL 15+ with strict Multi-Tenant isolation:
  - `company_memberships` separates global user identity from per-company roles (`owner`, `admin`, `manager`, `staff`).
  - Composite Unique Constraints + Composite Foreign Keys guarantee batches, units, verification codes, logs, and alerts can never cross company boundaries.
  - `private` schema stays **excluded from PostgREST Exposed Schemas** and houses security helpers + `private.rate_limit_buckets`.
  - Column-level `GRANT`s lock down `token_hash` and `token_ciphertext` on `public.verification_codes` from `authenticated` and `anon`.
  - `private.guard_last_active_owner()` locks the parent company row (`FOR UPDATE`) to prevent removing or demoting the last active owner even under concurrent requests.
- **Edge Functions (`functions/`)**:
  - Authenticated (`verify_jwt = true`): `create-company`, `invite-member`, `accept-invitation`, `manage-member`, `generate-batch-codes`, `export-batch-codes`, `purge-batch-ciphertexts`, `revoke-code`.
  - Public (`verify_jwt = false`): `verify-product` (consumer QR check + distributed rate limit + key-rotation HMAC lookup + atomic scan counting + operational alerting).

## Supabase Cloud Deployment Steps

1. Link project and push SQL migrations (`supabase/migrations/202612130001_core_schema_rls.sql` & `202612130002_edge_rpcs.sql`):

```powershell
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

2. Generate strong 32-byte base64/hex secrets (never commit real secrets) and set them in Supabase Secrets (see `supabase/.env.example`):

```powershell
supabase secrets set `
  ACTIVE_HMAC_KEY_VERSION=1 `
  VERIFICATION_HMAC_KEYS_JSON='{"1":"<32-BYTE-BASE64-SECRET>"}' `
  ACTIVE_ENC_KEY_VERSION=enc_v1 `
  VERIFICATION_ENC_KEYS_JSON='{"enc_v1":"<32-BYTE-BASE64-SECRET>"}' `
  IP_HASH_SALT='<RANDOM-HEX-SALT>' `
  FRONTEND_BASE_URL='https://your-domain.example'
```

3. Deploy all 9 Edge Functions (`verify-product` uses `--no-verify-jwt` so consumers do not require login):

```powershell
supabase functions deploy create-company
supabase functions deploy invite-member
supabase functions deploy accept-invitation
supabase functions deploy manage-member
supabase functions deploy generate-batch-codes
supabase functions deploy export-batch-codes
supabase functions deploy purge-batch-ciphertexts
supabase functions deploy revoke-code
supabase functions deploy verify-product --no-verify-jwt
```

4. In Supabase Dashboard -> Authentication -> URL Configuration:
   - Set **Site URL** to your frontend URL (`http://localhost:5173` locally or your production domain).
   - Optionally configure Custom SMTP under Project Settings -> Auth for production invitation/password-reset emails.

## Running PostgreSQL Integration & RLS Tests Locally (Docker)

```powershell
docker run -d --name bshar-pg-verify `
  -e POSTGRES_USER=postgres `
  -e POSTGRES_PASSWORD=bshar_verify_pg15 `
  -e POSTGRES_DB=bshar_supabase_test `
  -p 127.0.0.1:5433:5432 postgres:15-alpine

backend\.venv\Scripts\pytest.exe supabase\tests\test_supabase_rls.py -v
```
