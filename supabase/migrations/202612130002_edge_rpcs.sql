-- =============================================================================
-- BSHAR — Controlled RPCs (Service-Role Edge Operations + Member Read RPCs)
-- Migration 0002: Atomic company onboarding, invitations, member management,
--                 QR code generation/export/purge/revocation, distributed rate
--                 limiting, atomic public verification + alerting, and KPIs.
-- =============================================================================

-- Helper: Assert actor user has an active membership with allowed roles
CREATE OR REPLACE FUNCTION private.assert_actor_company_role(
  p_actor_user_id uuid,
  p_company_id    uuid,
  p_allowed_roles text[],
  p_require_active_company boolean DEFAULT true
)
RETURNS varchar(20)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_status    varchar(20);
  v_company_status varchar(20);
  v_role           varchar(20);
  v_member_status  varchar(20);
BEGIN
  SELECT u.status INTO v_user_status
  FROM public.users u
  WHERE u.id = p_actor_user_id;

  IF NOT FOUND OR v_user_status <> 'active' THEN
    RAISE EXCEPTION 'User account is missing or not active' USING ERRCODE = '42501';
  END IF;

  SELECT c.status INTO v_company_status
  FROM public.companies c
  WHERE c.id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_require_active_company AND v_company_status <> 'active' THEN
    RAISE EXCEPTION 'Company is not active' USING ERRCODE = '42501';
  END IF;

  SELECT cm.role, cm.status INTO v_role, v_member_status
  FROM public.company_memberships cm
  WHERE cm.company_id = p_company_id
    AND cm.user_id = p_actor_user_id;

  IF NOT FOUND OR v_member_status <> 'active' OR NOT (v_role = ANY(p_allowed_roles)) THEN
    RAISE EXCEPTION 'Insufficient company permissions' USING ERRCODE = '42501';
  END IF;

  RETURN v_role;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_actor_company_role(uuid, uuid, text[], boolean)
  FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 1. COMPANY ONBOARDING & TEAM MANAGEMENT (service_role only)
-- =============================================================================

-- 1.1 Create Company + Initial Owner Atomically
CREATE OR REPLACE FUNCTION public.rpc_create_company_with_owner(
  p_actor_user_id  uuid,
  p_name           varchar(200),
  p_slug           varchar(100),
  p_email          varchar(255) DEFAULT NULL,
  p_phone          varchar(30)  DEFAULT NULL,
  p_address        text         DEFAULT NULL,
  p_origin_country varchar(100) DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_status varchar(20);
  v_company     public.companies%ROWTYPE;
  v_membership  public.company_memberships%ROWTYPE;
  v_clean_slug  varchar(100);
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT u.status INTO v_user_status
  FROM public.users u
  WHERE u.id = p_actor_user_id;

  IF NOT FOUND OR v_user_status <> 'active' THEN
    RAISE EXCEPTION 'User account is missing or suspended' USING ERRCODE = '42501';
  END IF;

  v_clean_slug := LOWER(BTRIM(p_slug));
  IF v_clean_slug = '' OR BTRIM(p_name) = '' THEN
    RAISE EXCEPTION 'Company name and slug are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.companies (
    name, slug, email, phone, address, origin_country, status
  ) VALUES (
    BTRIM(p_name),
    v_clean_slug,
    NULLIF(BTRIM(p_email), ''),
    NULLIF(BTRIM(p_phone), ''),
    NULLIF(BTRIM(p_address), ''),
    NULLIF(BTRIM(p_origin_country), ''),
    'active'
  )
  RETURNING * INTO v_company;

  INSERT INTO public.company_memberships (
    company_id, user_id, role, status, invited_by, joined_at
  ) VALUES (
    v_company.id, p_actor_user_id, 'owner', 'active', NULL, now()
  )
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'company', jsonb_build_object(
      'id', v_company.id,
      'name', v_company.name,
      'slug', v_company.slug,
      'email', v_company.email,
      'phone', v_company.phone,
      'address', v_company.address,
      'origin_country', v_company.origin_country,
      'status', v_company.status,
      'created_at', v_company.created_at
    ),
    'membership', jsonb_build_object(
      'id', v_membership.id,
      'company_id', v_membership.company_id,
      'user_id', v_membership.user_id,
      'role', v_membership.role,
      'status', v_membership.status,
      'joined_at', v_membership.joined_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_company_with_owner(uuid, varchar, varchar, varchar, varchar, text, varchar)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_create_company_with_owner(uuid, varchar, varchar, varchar, varchar, text, varchar)
  TO service_role;

-- 1.2 Invite Member to Company
CREATE OR REPLACE FUNCTION public.rpc_invite_member(
  p_actor_user_id uuid,
  p_company_id    uuid,
  p_email         varchar(255),
  p_role          varchar(20),
  p_token_hash    bytea,
  p_expires_at    timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_role   varchar(20);
  v_clean_email  varchar(255);
  v_existing_mem varchar(20);
  v_invitation   public.company_invitations%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  v_actor_role := private.assert_actor_company_role(
    p_actor_user_id, p_company_id, ARRAY['owner', 'admin'], true
  );

  IF p_role NOT IN ('admin', 'manager', 'staff') THEN
    RAISE EXCEPTION 'Invalid invitation role' USING ERRCODE = '22023';
  END IF;

  IF p_role = 'admin' AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Only company owners can invite admins' USING ERRCODE = '42501';
  END IF;

  v_clean_email := LOWER(BTRIM(p_email));
  IF v_clean_email = '' OR POSITION('@' IN v_clean_email) < 2 THEN
    RAISE EXCEPTION 'Valid email address is required' USING ERRCODE = '22023';
  END IF;

  SELECT cm.status INTO v_existing_mem
  FROM public.company_memberships cm
  JOIN public.users u ON u.id = cm.user_id
  WHERE cm.company_id = p_company_id
    AND LOWER(u.email) = v_clean_email
    AND cm.status = 'active';

  IF FOUND THEN
    RAISE EXCEPTION 'User is already an active member of this company' USING ERRCODE = '23505';
  END IF;

  -- Expire stale pending invitations for the same company + email first
  UPDATE public.company_invitations
  SET status = 'expired'
  WHERE company_id = p_company_id
    AND LOWER(email) = v_clean_email
    AND status = 'pending'
    AND expires_at <= now();

  INSERT INTO public.company_invitations (
    company_id, email, role, token_hash, status, invited_by, expires_at
  ) VALUES (
    p_company_id, v_clean_email, p_role, p_token_hash, 'pending', p_actor_user_id, p_expires_at
  )
  RETURNING * INTO v_invitation;

  RETURN jsonb_build_object(
    'id', v_invitation.id,
    'company_id', v_invitation.company_id,
    'email', v_invitation.email,
    'role', v_invitation.role,
    'status', v_invitation.status,
    'expires_at', v_invitation.expires_at,
    'created_at', v_invitation.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_invite_member(uuid, uuid, varchar, varchar, bytea, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_invite_member(uuid, uuid, varchar, varchar, bytea, timestamptz)
  TO service_role;

-- 1.3 Accept Company Invitation (via secret token_hash or verified invitation_id)
CREATE OR REPLACE FUNCTION public.rpc_accept_invitation(
  p_actor_user_id  uuid,
  p_actor_email    varchar(255),
  p_token_hash     bytea DEFAULT NULL,
  p_invitation_id  uuid  DEFAULT NULL,
  p_email_verified boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_status  varchar(20);
  v_inv          public.company_invitations%ROWTYPE;
  v_company      public.companies%ROWTYPE;
  v_membership   public.company_memberships%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_token_hash IS NULL AND p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'Invitation token or ID is required' USING ERRCODE = '22023';
  END IF;

  SELECT u.status INTO v_user_status
  FROM public.users u
  WHERE u.id = p_actor_user_id;

  IF NOT FOUND OR v_user_status <> 'active' THEN
    RAISE EXCEPTION 'User account is not active' USING ERRCODE = '42501';
  END IF;

  IF p_token_hash IS NOT NULL THEN
    SELECT ci.* INTO v_inv
    FROM public.company_invitations ci
    WHERE ci.token_hash = p_token_hash
    FOR UPDATE;
  ELSE
    IF NOT p_email_verified THEN
      RAISE EXCEPTION 'Verified email is required to accept invitation by ID' USING ERRCODE = '42501';
    END IF;
    SELECT ci.* INTO v_inv
    FROM public.company_invitations ci
    WHERE ci.id = p_invitation_id
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Invitation is no longer pending' USING ERRCODE = '23514';
  END IF;

  IF v_inv.expires_at <= now() THEN
    UPDATE public.company_invitations SET status = 'expired' WHERE id = v_inv.id;
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '23514';
  END IF;

  IF LOWER(v_inv.email) <> LOWER(BTRIM(p_actor_email)) THEN
    RAISE EXCEPTION 'Authenticated email does not match invitation recipient' USING ERRCODE = '42501';
  END IF;

  SELECT c.* INTO v_company
  FROM public.companies c
  WHERE c.id = v_inv.company_id;

  IF NOT FOUND OR v_company.status <> 'active' THEN
    RAISE EXCEPTION 'Company is not active' USING ERRCODE = '42501';
  END IF;

  UPDATE public.company_invitations
  SET status = 'accepted',
      accepted_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.company_memberships (
    company_id, user_id, role, status, invited_by, joined_at
  ) VALUES (
    v_inv.company_id, p_actor_user_id, v_inv.role, 'active', v_inv.invited_by, now()
  )
  ON CONFLICT (company_id, user_id) DO UPDATE
  SET role = EXCLUDED.role,
      status = 'active',
      invited_by = EXCLUDED.invited_by,
      joined_at = COALESCE(public.company_memberships.joined_at, now()),
      updated_at = now()
  RETURNING * INTO v_membership;

  RETURN jsonb_build_object(
    'company', jsonb_build_object(
      'id', v_company.id,
      'name', v_company.name,
      'slug', v_company.slug
    ),
    'membership', jsonb_build_object(
      'id', v_membership.id,
      'company_id', v_membership.company_id,
      'user_id', v_membership.user_id,
      'role', v_membership.role,
      'status', v_membership.status,
      'joined_at', v_membership.joined_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_accept_invitation(uuid, varchar, bytea, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_accept_invitation(uuid, varchar, bytea, uuid, boolean)
  TO service_role;

-- 1.4 Manage Member (Role Change / Suspend / Activate / Revoke) + Revoke Invitation
CREATE OR REPLACE FUNCTION public.rpc_manage_member(
  p_actor_user_id uuid,
  p_company_id    uuid,
  p_membership_id uuid,
  p_new_role      varchar(20) DEFAULT NULL,
  p_new_status    varchar(20) DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_role varchar(20);
  v_target     public.company_memberships%ROWTYPE;
  v_updated    public.company_memberships%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  v_actor_role := private.assert_actor_company_role(
    p_actor_user_id, p_company_id, ARRAY['owner', 'admin'], true
  );

  SELECT cm.* INTO v_target
  FROM public.company_memberships cm
  WHERE cm.company_id = p_company_id
    AND cm.id = p_membership_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002';
  END IF;

  -- Prevent privilege escalation: admins cannot modify owners or other admins, and cannot assign owner/admin
  IF v_actor_role <> 'owner' THEN
    IF v_target.role IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only company owners can modify owner or admin memberships' USING ERRCODE = '42501';
    END IF;
    IF p_new_role IS NOT NULL AND p_new_role IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Only company owners can assign owner or admin roles' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_new_role IS NOT NULL AND p_new_role NOT IN ('owner', 'admin', 'manager', 'staff') THEN
    RAISE EXCEPTION 'Invalid role' USING ERRCODE = '22023';
  END IF;

  IF p_new_status IS NOT NULL AND p_new_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;

  -- Prevent admins/owners from self-promoting; note guard_last_active_owner also blocks removing last active owner
  IF v_target.user_id = p_actor_user_id AND p_new_role IS NOT NULL AND p_new_role <> v_target.role AND v_actor_role <> 'owner' THEN
    RAISE EXCEPTION 'Cannot change your own role' USING ERRCODE = '42501';
  END IF;

  UPDATE public.company_memberships
  SET role   = COALESCE(p_new_role, role),
      status = COALESCE(p_new_status, status),
      updated_at = now()
  WHERE id = v_target.id
  RETURNING * INTO v_updated;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'company_id', v_updated.company_id,
    'user_id', v_updated.user_id,
    'role', v_updated.role,
    'status', v_updated.status,
    'updated_at', v_updated.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_manage_member(uuid, uuid, uuid, varchar, varchar)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_manage_member(uuid, uuid, uuid, varchar, varchar)
  TO service_role;

-- 1.5 Revoke Pending Invitation
CREATE OR REPLACE FUNCTION public.rpc_revoke_invitation(
  p_actor_user_id uuid,
  p_company_id    uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inv public.company_invitations%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  PERFORM private.assert_actor_company_role(
    p_actor_user_id, p_company_id, ARRAY['owner', 'admin'], true
  );

  UPDATE public.company_invitations
  SET status = 'revoked'
  WHERE company_id = p_company_id
    AND id = p_invitation_id
    AND status = 'pending'
  RETURNING * INTO v_inv;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending invitation not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('id', v_inv.id, 'status', v_inv.status);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_revoke_invitation(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_revoke_invitation(uuid, uuid, uuid)
  TO service_role;

-- =============================================================================
-- 2. DISTRIBUTED RATE LIMITING (service_role only; $0 PostgreSQL backend)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_check_rate_limit(
  p_bucket_key     text,
  p_window_seconds integer DEFAULT 60,
  p_max_requests   integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now           timestamptz := now();
  v_bucket        private.rate_limit_buckets%ROWTYPE;
  v_retry_seconds integer;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.rate_limit_buckets (bucket_key, window_start, request_count, unknown_count, updated_at)
  VALUES (p_bucket_key, v_now, 1, 0, v_now)
  ON CONFLICT (bucket_key) DO UPDATE
  SET window_start = CASE
        WHEN private.rate_limit_buckets.window_start + make_interval(secs => p_window_seconds) <= v_now
          THEN v_now
        ELSE private.rate_limit_buckets.window_start
      END,
      request_count = CASE
        WHEN private.rate_limit_buckets.window_start + make_interval(secs => p_window_seconds) <= v_now
          THEN 1
        ELSE private.rate_limit_buckets.request_count + 1
      END,
      unknown_count = CASE
        WHEN private.rate_limit_buckets.window_start + make_interval(secs => p_window_seconds) <= v_now
          AND (private.rate_limit_buckets.blocked_until IS NULL OR private.rate_limit_buckets.blocked_until <= v_now)
          THEN 0
        ELSE private.rate_limit_buckets.unknown_count
      END,
      blocked_until = CASE
        WHEN private.rate_limit_buckets.blocked_until IS NOT NULL AND private.rate_limit_buckets.blocked_until <= v_now
          THEN NULL
        ELSE private.rate_limit_buckets.blocked_until
      END,
      updated_at = v_now
  RETURNING * INTO v_bucket;

  IF v_bucket.blocked_until IS NOT NULL AND v_bucket.blocked_until > v_now THEN
    v_retry_seconds := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_bucket.blocked_until - v_now)))::integer);
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'temporary_block',
      'retry_after_seconds', v_retry_seconds
    );
  END IF;

  IF v_bucket.request_count > p_max_requests THEN
    v_retry_seconds := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM ((v_bucket.window_start + make_interval(secs => p_window_seconds)) - v_now)))::integer
    );
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'rate_limit_exceeded',
      'retry_after_seconds', v_retry_seconds
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'request_count', v_bucket.request_count,
    'unknown_count', v_bucket.unknown_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_unknown_attempt(
  p_bucket_key    text,
  p_max_unknowns  integer DEFAULT 10,
  p_block_seconds integer DEFAULT 600
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now    timestamptz := now();
  v_bucket private.rate_limit_buckets%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO private.rate_limit_buckets (bucket_key, window_start, request_count, unknown_count, updated_at)
  VALUES (p_bucket_key, v_now, 1, 1, v_now)
  ON CONFLICT (bucket_key) DO UPDATE
  SET unknown_count = private.rate_limit_buckets.unknown_count + 1,
      blocked_until = CASE
        WHEN private.rate_limit_buckets.unknown_count + 1 >= p_max_unknowns
          THEN v_now + make_interval(secs => p_block_seconds)
        ELSE private.rate_limit_buckets.blocked_until
      END,
      updated_at = v_now
  RETURNING * INTO v_bucket;

  RETURN jsonb_build_object(
    'unknown_count', v_bucket.unknown_count,
    'blocked_until', v_bucket.blocked_until
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_check_rate_limit(text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_check_rate_limit(text, integer, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.rpc_record_unknown_attempt(text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_record_unknown_attempt(text, integer, integer)
  TO service_role;

-- =============================================================================
-- 3. BATCH CODE GENERATION, EXPORT, PURGE & REVOCATION (service_role only)
-- =============================================================================

-- 3.1 Generate Batch Codes Atomically (Supports single-shot or chunked generation up to batch.quantity)
CREATE OR REPLACE FUNCTION public.rpc_generate_batch_codes_tx(
  p_actor_user_id uuid,
  p_batch_id      uuid,
  p_codes         jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch          public.batches%ROWTYPE;
  v_prod_status    varchar(20);
  v_prod_deleted   timestamptz;
  v_existing_count integer;
  v_max_unit       integer;
  v_chunk_len      integer;
  v_item           jsonb;
  v_unit_id        uuid;
  v_unit_num       integer;
  v_inserted_count integer := 0;
  v_total_units    integer;
  v_new_gen_status varchar(20);
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_codes IS NULL OR jsonb_typeof(p_codes) <> 'array' THEN
    RAISE EXCEPTION 'p_codes must be a JSON array' USING ERRCODE = '22023';
  END IF;

  v_chunk_len := jsonb_array_length(p_codes);
  IF v_chunk_len = 0 THEN
    RAISE EXCEPTION 'p_codes array cannot be empty' USING ERRCODE = '22023';
  END IF;

  SELECT b.* INTO v_batch
  FROM public.batches b
  WHERE b.id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM private.assert_actor_company_role(
    p_actor_user_id, v_batch.company_id, ARRAY['owner', 'admin', 'manager'], true
  );

  IF v_batch.status = 'revoked' THEN
    RAISE EXCEPTION 'Cannot generate codes for revoked batch' USING ERRCODE = '23514';
  END IF;

  SELECT p.status, p.deleted_at INTO v_prod_status, v_prod_deleted
  FROM public.products p
  WHERE p.company_id = v_batch.company_id AND p.id = v_batch.product_id;

  IF NOT FOUND OR v_prod_deleted IS NOT NULL OR v_prod_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot generate codes for inactive or deleted product' USING ERRCODE = '23514';
  END IF;

  SELECT COUNT(*), COALESCE(MAX(unit_number), 0)
  INTO v_existing_count, v_max_unit
  FROM public.product_units pu
  WHERE pu.company_id = v_batch.company_id AND pu.batch_id = v_batch.id;

  IF v_existing_count + v_chunk_len > v_batch.quantity THEN
    RAISE EXCEPTION 'Generated unit count (% + %) would exceed batch quantity (%)',
      v_existing_count, v_chunk_len, v_batch.quantity
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.batches
  SET generation_status = 'generating'
  WHERE id = v_batch.id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_codes) LOOP
    v_unit_num := (v_item ->> 'unit_number')::integer;
    IF v_unit_num IS NULL OR v_unit_num <= 0 OR v_unit_num > v_batch.quantity THEN
      RAISE EXCEPTION 'Invalid unit_number: %', v_item ->> 'unit_number' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.product_units (company_id, batch_id, unit_number)
    VALUES (v_batch.company_id, v_batch.id, v_unit_num)
    RETURNING id INTO v_unit_id;

    INSERT INTO public.verification_codes (
      company_id,
      unit_id,
      hmac_key_version,
      token_hash,
      token_ciphertext,
      enc_key_version,
      token_last4,
      status
    ) VALUES (
      v_batch.company_id,
      v_unit_id,
      (v_item ->> 'hmac_key_version')::smallint,
      decode(v_item ->> 'token_hash_hex', 'hex'),
      CASE
        WHEN NULLIF(v_item ->> 'token_ciphertext_hex', '') IS NOT NULL
          THEN decode(v_item ->> 'token_ciphertext_hex', 'hex')
        ELSE NULL
      END,
      NULLIF(v_item ->> 'enc_key_version', ''),
      LEFT(v_item ->> 'token_last4', 4),
      'active'
    );

    v_inserted_count := v_inserted_count + 1;
  END LOOP;

  v_total_units := v_existing_count + v_inserted_count;
  v_new_gen_status := CASE WHEN v_total_units >= v_batch.quantity THEN 'completed' ELSE 'generating' END;

  UPDATE public.batches
  SET generation_status = v_new_gen_status,
      updated_at = now()
  WHERE id = v_batch.id;

  RETURN jsonb_build_object(
    'batch_id', v_batch.id,
    'company_id', v_batch.company_id,
    'inserted_count', v_inserted_count,
    'total_generated', v_total_units,
    'quantity', v_batch.quantity,
    'generation_status', v_new_gen_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_generate_batch_codes_tx(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_generate_batch_codes_tx(uuid, uuid, jsonb)
  TO service_role;

-- 3.2 Read Batch Ciphertexts for Authorized Print Export (Two-step export safe on download failure)
CREATE OR REPLACE FUNCTION public.rpc_get_batch_ciphertexts_for_export(
  p_actor_user_id uuid,
  p_batch_id      uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch   public.batches%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_items   jsonb;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT b.* INTO v_batch
  FROM public.batches b
  WHERE b.id = p_batch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM private.assert_actor_company_role(
    p_actor_user_id, v_batch.company_id, ARRAY['owner', 'admin', 'manager'], true
  );

  IF v_batch.export_status = 'purged' THEN
    RAISE EXCEPTION 'Export window has already been purged for security' USING ERRCODE = '23514';
  END IF;

  IF v_batch.export_expires_at IS NOT NULL AND v_batch.export_expires_at <= now() THEN
    RAISE EXCEPTION 'Print export window (24h) has expired' USING ERRCODE = '23514';
  END IF;

  SELECT p.* INTO v_product
  FROM public.products p
  WHERE p.company_id = v_batch.company_id AND p.id = v_batch.product_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'code_id', vc.id,
        'unit_id', pu.id,
        'unit_number', pu.unit_number,
        'token_ciphertext_hex', encode(vc.token_ciphertext, 'hex'),
        'enc_key_version', vc.enc_key_version,
        'token_last4', vc.token_last4,
        'status', vc.status
      )
      ORDER BY pu.unit_number ASC
    ),
    '[]'::jsonb
  ) INTO v_items
  FROM public.product_units pu
  JOIN public.verification_codes vc
    ON vc.company_id = pu.company_id AND vc.unit_id = pu.id
  WHERE pu.company_id = v_batch.company_id
    AND pu.batch_id = v_batch.id
    AND vc.token_ciphertext IS NOT NULL;

  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'No exportable encrypted tokens found for this batch' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'batch_id', v_batch.id,
    'company_id', v_batch.company_id,
    'batch_number', v_batch.batch_number,
    'product_name', v_product.name,
    'product_sku', v_product.sku,
    'export_status', v_batch.export_status,
    'items', v_items
  );
END;
$$;

-- 3.3 Mark Batch Exported ONLY After CSV Build / AES Decryption Succeeds
CREATE OR REPLACE FUNCTION public.rpc_mark_batch_exported(
  p_actor_user_id uuid,
  p_batch_id      uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch public.batches%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT b.* INTO v_batch FROM public.batches b WHERE b.id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM private.assert_actor_company_role(
    p_actor_user_id, v_batch.company_id, ARRAY['owner', 'admin', 'manager'], true
  );

  UPDATE public.batches
  SET export_status     = CASE WHEN export_status = 'purged' THEN 'purged' ELSE 'exported' END,
      codes_exported_at = COALESCE(codes_exported_at, now()),
      export_expires_at = COALESCE(export_expires_at, now() + interval '24 hours'),
      updated_at        = now()
  WHERE id = v_batch.id
  RETURNING * INTO v_batch;

  RETURN jsonb_build_object(
    'batch_id', v_batch.id,
    'export_status', v_batch.export_status,
    'codes_exported_at', v_batch.codes_exported_at,
    'export_expires_at', v_batch.export_expires_at
  );
END;
$$;

-- 3.4 Purge Plaintext Recovery Ciphertexts for a Batch (Or Expired Windows)
CREATE OR REPLACE FUNCTION public.rpc_purge_batch_ciphertexts(
  p_actor_user_id uuid,
  p_batch_id      uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_batch        public.batches%ROWTYPE;
  v_purged_count integer;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT b.* INTO v_batch FROM public.batches b WHERE b.id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM private.assert_actor_company_role(
    p_actor_user_id, v_batch.company_id, ARRAY['owner', 'admin', 'manager'], true
  );

  UPDATE public.verification_codes vc
  SET token_ciphertext = NULL,
      enc_key_version  = NULL
  FROM public.product_units pu
  WHERE pu.company_id = v_batch.company_id
    AND pu.batch_id = v_batch.id
    AND vc.company_id = pu.company_id
    AND vc.unit_id = pu.id
    AND vc.token_ciphertext IS NOT NULL;

  GET DIAGNOSTICS v_purged_count = ROW_COUNT;

  UPDATE public.batches
  SET export_status = 'purged',
      updated_at    = now()
  WHERE id = v_batch.id;

  RETURN jsonb_build_object(
    'batch_id', v_batch.id,
    'export_status', 'purged',
    'purged_codes_count', v_purged_count
  );
END;
$$;

-- 3.5 Revoke Single Verification Code or Whole Batch
CREATE OR REPLACE FUNCTION public.rpc_revoke_code(
  p_actor_user_id uuid,
  p_code_id       uuid DEFAULT NULL,
  p_batch_id      uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code          public.verification_codes%ROWTYPE;
  v_batch         public.batches%ROWTYPE;
  v_revoked_count integer := 0;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_code_id IS NULL AND p_batch_id IS NULL THEN
    RAISE EXCEPTION 'Either p_code_id or p_batch_id must be provided' USING ERRCODE = '22023';
  END IF;

  IF p_code_id IS NOT NULL THEN
    SELECT vc.* INTO v_code FROM public.verification_codes vc WHERE vc.id = p_code_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Verification code not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM private.assert_actor_company_role(
      p_actor_user_id, v_code.company_id, ARRAY['owner', 'admin', 'manager'], true
    );

    UPDATE public.verification_codes
    SET status = 'revoked'
    WHERE id = v_code.id AND status <> 'revoked';
    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    RETURN jsonb_build_object(
      'scope', 'code',
      'code_id', v_code.id,
      'revoked_count', v_revoked_count
    );
  ELSE
    SELECT b.* INTO v_batch FROM public.batches b WHERE b.id = p_batch_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Batch not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM private.assert_actor_company_role(
      p_actor_user_id, v_batch.company_id, ARRAY['owner', 'admin', 'manager'], true
    );

    UPDATE public.batches
    SET status = 'revoked', updated_at = now()
    WHERE id = v_batch.id;

    UPDATE public.verification_codes vc
    SET status = 'revoked'
    FROM public.product_units pu
    WHERE pu.company_id = v_batch.company_id
      AND pu.batch_id = v_batch.id
      AND vc.company_id = pu.company_id
      AND vc.unit_id = pu.id
      AND vc.status <> 'revoked';
    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    RETURN jsonb_build_object(
      'scope', 'batch',
      'batch_id', v_batch.id,
      'revoked_count', v_revoked_count
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_batch_ciphertexts_for_export(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_get_batch_ciphertexts_for_export(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_mark_batch_exported(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mark_batch_exported(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_purge_batch_ciphertexts(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_purge_batch_ciphertexts(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_revoke_code(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_revoke_code(uuid, uuid, uuid) TO service_role;

-- =============================================================================
-- 4. ATOMIC PUBLIC VERIFY & LOG + ANOMALY ALERTING (service_role only)
-- =============================================================================
-- Supports HMAC key rotation in a SINGLE atomic DB call via p_candidates jsonb:
--   [{"version": 2, "hash_hex": "..."}, {"version": 1, "hash_hex": "..."}]
-- Index 0 is ALWAYS the current active HMAC key version (used for 'unknown' logs).

CREATE OR REPLACE FUNCTION private.upsert_operational_alert(
  p_company_id   uuid,
  p_code_id      uuid,
  p_log_id       uuid,
  p_alert_type   varchar(40),
  p_severity     varchar(20),
  p_title        varchar(200),
  p_description  text,
  p_scan_count   bigint,
  p_country_code varchar(2)
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.alerts a
  SET log_id              = p_log_id,
      severity            = p_severity,
      description         = p_description,
      scan_count_snapshot = p_scan_count,
      country_code        = COALESCE(p_country_code, a.country_code),
      updated_at          = now()
  WHERE a.company_id = p_company_id
    AND a.code_id = p_code_id
    AND a.alert_type = p_alert_type
    AND a.status IN ('open', 'acknowledged');

  IF NOT FOUND THEN
    INSERT INTO public.alerts (
      company_id, code_id, log_id, alert_type, severity, status,
      title, description, scan_count_snapshot, country_code
    ) VALUES (
      p_company_id, p_code_id, p_log_id, p_alert_type, p_severity, 'open',
      p_title, p_description, p_scan_count, p_country_code
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.upsert_operational_alert(uuid, uuid, uuid, varchar, varchar, varchar, text, bigint, varchar)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_verify_and_log_code(
  p_candidates   jsonb,
  p_ip_hash      bytea,
  p_country_code varchar(2),
  p_user_agent   text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_active_version  smallint;
  v_active_hash     bytea;
  v_clean_country   varchar(2);
  v_code            public.verification_codes%ROWTYPE;
  v_batch           public.batches%ROWTYPE;
  v_product         public.products%ROWTYPE;
  v_company         public.companies%ROWTYPE;
  v_result          text;
  v_new_scan_count  bigint;
  v_log_id          uuid;
  v_first_verified  timestamptz;
  v_prev_countries  boolean := false;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_candidates IS NULL OR jsonb_typeof(p_candidates) <> 'array' OR jsonb_array_length(p_candidates) = 0 THEN
    RAISE EXCEPTION 'p_candidates must be a non-empty array' USING ERRCODE = '22023';
  END IF;

  v_active_version := (p_candidates -> 0 ->> 'version')::smallint;
  v_active_hash    := decode(p_candidates -> 0 ->> 'hash_hex', 'hex');
  v_clean_country  := NULLIF(UPPER(BTRIM(p_country_code)), '');

  SELECT vc.* INTO v_code
  FROM public.verification_codes vc
  JOIN jsonb_to_recordset(p_candidates) AS c(version smallint, hash_hex text)
    ON vc.hmac_key_version = c.version
   AND vc.token_hash = decode(c.hash_hex, 'hex')
  LIMIT 1
  FOR UPDATE OF vc;

  IF NOT FOUND THEN
    INSERT INTO public.verification_logs (
      company_id, code_id, hmac_key_version, submitted_code_hash,
      result, scan_number_snapshot, ip_hash, country_code, user_agent
    ) VALUES (
      NULL, NULL, v_active_version, v_active_hash,
      'unknown', NULL, p_ip_hash, v_clean_country, LEFT(p_user_agent, 512)
    );
    RETURN jsonb_build_object(
      'status', 'counterfeit',
      'result', 'unknown',
      'verificationCount', 0
    );
  END IF;

  -- Check if another distinct country scanned this code in the last 7 days before updating
  IF v_clean_country IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.verification_logs prev
      WHERE prev.company_id = v_code.company_id
        AND prev.code_id = v_code.id
        AND prev.country_code IS NOT NULL
        AND prev.country_code <> v_clean_country
        AND prev.created_at >= now() - interval '7 days'
    ) INTO v_prev_countries;
  END IF;

  UPDATE public.verification_codes
  SET scan_count        = scan_count + 1,
      first_verified_at = COALESCE(first_verified_at, now()),
      last_verified_at  = now()
  WHERE id = v_code.id
  RETURNING scan_count, first_verified_at INTO v_new_scan_count, v_first_verified;

  SELECT b.* INTO v_batch
  FROM public.product_units pu
  JOIN public.batches b ON b.company_id = pu.company_id AND b.id = pu.batch_id
  WHERE pu.company_id = v_code.company_id AND pu.id = v_code.unit_id;

  SELECT p.* INTO v_product
  FROM public.products p
  WHERE p.company_id = v_batch.company_id AND p.id = v_batch.product_id;

  SELECT c.* INTO v_company
  FROM public.companies c
  WHERE c.id = v_code.company_id;

  IF v_company.status <> 'active' THEN
    v_result := 'company_suspended';
  ELSIF v_code.status = 'revoked' OR v_batch.status = 'revoked' THEN
    v_result := 'revoked';
  ELSIF v_product.deleted_at IS NOT NULL OR v_product.status <> 'active' THEN
    v_result := 'product_inactive';
  ELSIF v_batch.expiry_date IS NOT NULL AND v_batch.expiry_date < CURRENT_DATE THEN
    v_result := 'expired';
  ELSIF v_new_scan_count > 1 THEN
    v_result := 'repeated';
  ELSE
    v_result := 'valid';
  END IF;

  INSERT INTO public.verification_logs (
    company_id, code_id, hmac_key_version, submitted_code_hash,
    result, scan_number_snapshot, ip_hash, country_code, user_agent
  ) VALUES (
    v_code.company_id, v_code.id, v_code.hmac_key_version, v_code.token_hash,
    v_result, v_new_scan_count, p_ip_hash, v_clean_country, LEFT(p_user_agent, 512)
  )
  RETURNING id INTO v_log_id;

  -- Record / update non-accusatory operational alerts independently when anomaly signals occur
  IF v_company.status = 'active' THEN
    IF v_result = 'revoked' THEN
      PERFORM private.upsert_operational_alert(
        v_code.company_id, v_code.id, v_log_id,
        'revoked_code_scan', 'high', 'محاولة مسح رمز ملغى',
        'تم رصد مسح على رمز تحقق تم إلغاؤه مسبقاً ضمن الدفعة ' || v_batch.batch_number || '.',
        v_new_scan_count, v_clean_country
      );
    ELSIF v_result = 'expired' THEN
      PERFORM private.upsert_operational_alert(
        v_code.company_id, v_code.id, v_log_id,
        'expired_code_scan', 'medium', 'مسح منتج منتهي الصلاحية',
        'تم مسح وحدة تابعة للدفعة ' || v_batch.batch_number || ' بعد تجاوز تاريخ انتهاء الصلاحية.',
        v_new_scan_count, v_clean_country
      );
    ELSIF v_result = 'product_inactive' THEN
      PERFORM private.upsert_operational_alert(
        v_code.company_id, v_code.id, v_log_id,
        'inactive_product_scan', 'medium', 'مسح رمز لمنتج غير نشط',
        'تم مسح رمز مرتبط بمنتج تم تعطيله أو أرشفته (' || v_product.name || ').',
        v_new_scan_count, v_clean_country
      );
    END IF;

    IF v_prev_countries THEN
      PERFORM private.upsert_operational_alert(
        v_code.company_id, v_code.id, v_log_id,
        'multi_region_scan', 'critical', 'نشاط مسح من مناطق جغرافية متعددة',
        'لوحظ مسح الرمز المنتهي بـ ' || COALESCE(v_code.token_last4, '****') || ' من أكثر من دولة خلال 7 أيام.',
        v_new_scan_count, v_clean_country
      );
    END IF;

    IF v_new_scan_count >= 5 THEN
      PERFORM private.upsert_operational_alert(
        v_code.company_id, v_code.id, v_log_id,
        'high_scan_frequency',
        CASE WHEN v_new_scan_count >= 10 THEN 'critical' ELSE 'high' END,
        'تكرار مسح مرتفع لنفس الرمز',
        'وصل عدد مرات مسح الرمز (' || COALESCE(v_code.token_last4, '****') || ') إلى ' || v_new_scan_count || ' مرة؛ يوصى بمراجعة النشاط.',
        v_new_scan_count, v_clean_country
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'status', CASE WHEN v_result IN ('valid', 'repeated') THEN 'authentic' ELSE v_result END,
    'result', v_result,
    'name', v_product.name,
    'category', v_product.category,
    'batch', v_batch.batch_number,
    'manufacturingDate', v_batch.manufacturing_date,
    'expiryDate', v_batch.expiry_date,
    'origin', COALESCE(v_batch.origin_country, v_product.origin_country, v_company.origin_country),
    'manufacturer', v_company.name,
    'verificationCount', v_new_scan_count,
    'firstVerifiedAt', v_first_verified,
    'lastVerifiedAt', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_verify_and_log_code(jsonb, bytea, varchar, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_verify_and_log_code(jsonb, bytea, varchar, text)
  TO service_role;

-- =============================================================================
-- 5. AUTHENTICATED MEMBER DASHBOARD & ANALYTICS READ RPCs
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_dashboard_kpis(p_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
  v_total_products      integer;
  v_active_products     integer;
  v_total_batches       integer;
  v_active_batches      integer;
  v_total_units         bigint;
  v_generated_codes     bigint;
  v_total_scans         bigint;
  v_valid_scans         bigint;
  v_repeated_scans      bigint;
  v_flagged_scans       bigint;
  v_open_alerts         integer;
  v_critical_alerts     integer;
  v_recent_events       jsonb;
BEGIN
  IF NOT private.has_company_role(p_company_id, ARRAY['owner', 'admin', 'manager', 'staff']) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status = 'active')
  INTO v_total_products, v_active_products
  FROM public.products
  WHERE company_id = p_company_id AND deleted_at IS NULL;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status = 'active'),
    COALESCE(SUM(quantity), 0)
  INTO v_total_batches, v_active_batches, v_total_units
  FROM public.batches
  WHERE company_id = p_company_id;

  SELECT COUNT(*)
  INTO v_generated_codes
  FROM public.verification_codes
  WHERE company_id = p_company_id;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE result = 'valid'),
    COUNT(*) FILTER (WHERE result = 'repeated'),
    COUNT(*) FILTER (WHERE result IN ('revoked', 'expired', 'product_inactive', 'company_suspended'))
  INTO v_total_scans, v_valid_scans, v_repeated_scans, v_flagged_scans
  FROM public.verification_logs
  WHERE company_id = p_company_id;

  SELECT
    COUNT(*) FILTER (WHERE status IN ('open', 'acknowledged')),
    COUNT(*) FILTER (WHERE status IN ('open', 'acknowledged') AND severity = 'critical')
  INTO v_open_alerts, v_critical_alerts
  FROM public.alerts
  WHERE company_id = p_company_id;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_recent_events
  FROM (
    SELECT
      vl.id,
      COALESCE(p.name, 'منتج غير محدد') AS product_name,
      b.batch_number,
      vc.token_last4,
      vl.result,
      vl.scan_number_snapshot,
      vl.country_code,
      vl.created_at
    FROM public.verification_logs vl
    LEFT JOIN public.verification_codes vc
      ON vc.company_id = vl.company_id AND vc.id = vl.code_id
    LEFT JOIN public.product_units pu
      ON pu.company_id = vc.company_id AND pu.id = vc.unit_id
    LEFT JOIN public.batches b
      ON b.company_id = pu.company_id AND b.id = pu.batch_id
    LEFT JOIN public.products p
      ON p.company_id = b.company_id AND p.id = b.product_id
    WHERE vl.company_id = p_company_id
    ORDER BY vl.created_at DESC
    LIMIT 6
  ) t;

  RETURN jsonb_build_object(
    'totalProducts', v_total_products,
    'activeProducts', v_active_products,
    'totalBatches', v_total_batches,
    'activeBatches', v_active_batches,
    'totalUnits', v_total_units,
    'generatedCodes', v_generated_codes,
    'totalVerifications', v_total_scans,
    'validVerifications', v_valid_scans,
    'repeatedVerifications', v_repeated_scans,
    'flaggedVerifications', v_flagged_scans,
    'openAlerts', v_open_alerts,
    'criticalAlerts', v_critical_alerts,
    'recentActivity', v_recent_events
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_analytics_summary(
  p_company_id uuid,
  p_days       integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
  v_days       integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_timeseries jsonb;
  v_results    jsonb;
  v_countries  jsonb;
  v_top_prods  jsonb;
BEGIN
  IF NOT private.has_company_role(p_company_id, ARRAY['owner', 'admin', 'manager', 'staff']) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(d) ORDER BY d.day ASC), '[]'::jsonb)
  INTO v_timeseries
  FROM (
    SELECT
      gs::date AS day,
      COALESCE(COUNT(vl.id), 0) AS total,
      COALESCE(COUNT(vl.id) FILTER (WHERE vl.result = 'valid'), 0) AS valid,
      COALESCE(COUNT(vl.id) FILTER (WHERE vl.result = 'repeated'), 0) AS repeated,
      COALESCE(COUNT(vl.id) FILTER (WHERE vl.result IN ('revoked', 'expired', 'product_inactive')), 0) AS flagged
    FROM generate_series(
      (CURRENT_DATE - (v_days - 1)),
      CURRENT_DATE,
      interval '1 day'
    ) gs
    LEFT JOIN public.verification_logs vl
      ON vl.company_id = p_company_id
     AND vl.created_at >= gs
     AND vl.created_at < gs + interval '1 day'
    GROUP BY gs::date
  ) d;

  SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb)
  INTO v_results
  FROM (
    SELECT result, COUNT(*) AS count
    FROM public.verification_logs
    WHERE company_id = p_company_id
      AND created_at >= now() - make_interval(days => v_days)
    GROUP BY result
    ORDER BY count DESC
  ) r;

  SELECT COALESCE(jsonb_agg(row_to_json(c)), '[]'::jsonb)
  INTO v_countries
  FROM (
    SELECT COALESCE(country_code, 'غير محدد') AS country_code, COUNT(*) AS count
    FROM public.verification_logs
    WHERE company_id = p_company_id
      AND created_at >= now() - make_interval(days => v_days)
    GROUP BY COALESCE(country_code, 'غير محدد')
    ORDER BY count DESC
    LIMIT 10
  ) c;

  SELECT COALESCE(jsonb_agg(row_to_json(tp)), '[]'::jsonb)
  INTO v_top_prods
  FROM (
    SELECT
      p.id AS product_id,
      p.name AS product_name,
      p.sku AS product_sku,
      COUNT(vl.id) AS total_scans,
      COUNT(vl.id) FILTER (WHERE vl.result = 'valid') AS valid_scans,
      COUNT(vl.id) FILTER (WHERE vl.result IN ('repeated', 'revoked', 'expired', 'product_inactive')) AS flagged_scans
    FROM public.products p
    JOIN public.batches b ON b.company_id = p.company_id AND b.product_id = p.id
    JOIN public.product_units pu ON pu.company_id = b.company_id AND pu.batch_id = b.id
    JOIN public.verification_codes vc ON vc.company_id = pu.company_id AND vc.unit_id = pu.id
    JOIN public.verification_logs vl ON vl.company_id = vc.company_id AND vl.code_id = vc.id
    WHERE p.company_id = p_company_id
      AND vl.created_at >= now() - make_interval(days => v_days)
    GROUP BY p.id, p.name, p.sku
    ORDER BY total_scans DESC
    LIMIT 6
  ) tp;

  RETURN jsonb_build_object(
    'days', v_days,
    'timeseries', v_timeseries,
    'resultBreakdown', v_results,
    'countryBreakdown', v_countries,
    'topProducts', v_top_prods
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_kpis(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_kpis(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_analytics_summary(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_analytics_summary(uuid, integer) TO authenticated;
