-- =============================================================================
-- BSHAR — Supabase PostgreSQL Core Schema, Triggers, Helpers, RLS & Grants
-- Migration 0001: Multi-tenant schema with private security helpers,
--                 composite FKs, column-level GRANTs, and strict RLS.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Private Security Schema (MUST remain outside PostgREST Exposed Schemas)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;

-- Lock down default privileges on public schema
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 2. TABLES
-- =============================================================================

-- 2.1 Companies
CREATE TABLE public.companies (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           varchar(200) NOT NULL,
  slug           varchar(100) NOT NULL,
  email          varchar(255) NULL,
  phone          varchar(30)  NULL,
  address        text         NULL,
  origin_country varchar(100) NULL,
  logo_url       text         NULL,
  status         varchar(20)  NOT NULL DEFAULT 'active',
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT ck_companies_slug_format CHECK (slug ~ '^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$'),
  CONSTRAINT ck_companies_status_valid CHECK (status IN ('active', 'suspended', 'pending'))
);

CREATE UNIQUE INDEX uq_companies_slug_lower ON public.companies (LOWER(slug));
CREATE INDEX ix_companies_status ON public.companies (status);

-- 2.2 Users (1:1 profile mirror of auth.users; zero tenant role columns)
CREATE TABLE public.users (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  full_name     varchar(150) NOT NULL,
  email         varchar(255) NOT NULL,
  status        varchar(20)  NOT NULL DEFAULT 'active',
  last_login_at timestamptz  NULL,
  created_at    timestamptz  NOT NULL DEFAULT now(),
  updated_at    timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT ck_users_status_valid CHECK (status IN ('active', 'suspended', 'pending'))
);

CREATE UNIQUE INDEX uq_users_email_lower ON public.users (LOWER(email));
CREATE INDEX ix_users_status ON public.users (status);

-- 2.3 Company Memberships (Separates global identity from per-company role)
CREATE TABLE public.company_memberships (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid        NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  user_id    uuid        NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  role       varchar(20) NOT NULL DEFAULT 'staff',
  status     varchar(20) NOT NULL DEFAULT 'active',
  invited_by uuid        NULL,
  joined_at  timestamptz NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT uq_company_memberships_company_user UNIQUE (company_id, user_id),
  CONSTRAINT uq_company_memberships_company_id UNIQUE (company_id, id),
  CONSTRAINT fk_company_memberships_invited_by
    FOREIGN KEY (company_id, invited_by)
    REFERENCES public.company_memberships(company_id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_company_memberships_role_valid
    CHECK (role IN ('owner', 'admin', 'manager', 'staff')),
  CONSTRAINT ck_company_memberships_status_valid
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked'))
);

CREATE INDEX ix_company_memberships_user_status
  ON public.company_memberships (user_id, status);
CREATE INDEX ix_company_memberships_company_role_active
  ON public.company_memberships (company_id, role)
  WHERE status = 'active';

-- 2.4 Company Invitations
CREATE TABLE public.company_invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid         NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  email       varchar(255) NOT NULL,
  role        varchar(20)  NOT NULL,
  token_hash  bytea        NOT NULL,
  status      varchar(20)  NOT NULL DEFAULT 'pending',
  invited_by  uuid         NOT NULL,
  expires_at  timestamptz  NOT NULL,
  accepted_at timestamptz  NULL,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT uq_company_invitations_token_hash UNIQUE (token_hash),
  CONSTRAINT fk_company_invitations_invited_by
    FOREIGN KEY (company_id, invited_by)
    REFERENCES public.company_memberships(company_id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_company_invitations_role_valid
    CHECK (role IN ('admin', 'manager', 'staff')),
  CONSTRAINT ck_company_invitations_status_valid
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  CONSTRAINT ck_company_invitations_expiry
    CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX uq_company_invitations_pending_email
  ON public.company_invitations (company_id, LOWER(email))
  WHERE status = 'pending';
CREATE INDEX ix_company_invitations_company_status
  ON public.company_invitations (company_id, status);

-- 2.5 Products
CREATE TABLE public.products (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid         NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  name           varchar(200) NOT NULL,
  sku            varchar(100) NOT NULL,
  category       varchar(100) NULL,
  origin_country varchar(100) NULL,
  description    text         NULL,
  status         varchar(20)  NOT NULL DEFAULT 'active',
  created_by     uuid         NULL,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  deleted_at     timestamptz  NULL,

  CONSTRAINT uq_products_company_id UNIQUE (company_id, id),
  CONSTRAINT fk_products_company_created_by
    FOREIGN KEY (company_id, created_by)
    REFERENCES public.company_memberships(company_id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_products_status_valid CHECK (status IN ('active', 'inactive'))
);

CREATE UNIQUE INDEX uq_products_company_sku_active
  ON public.products (company_id, UPPER(sku))
  WHERE deleted_at IS NULL;
CREATE INDEX ix_products_company_status_created
  ON public.products (company_id, status, created_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX ix_products_company_category
  ON public.products (company_id, category)
  WHERE deleted_at IS NULL;

-- 2.6 Batches
CREATE TABLE public.batches (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         uuid         NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  product_id         uuid         NOT NULL,
  batch_number       varchar(100) NOT NULL,
  quantity           integer      NOT NULL,
  manufacturing_date date         NOT NULL,
  expiry_date        date         NULL,
  origin_country     varchar(100) NULL,
  status             varchar(20)  NOT NULL DEFAULT 'active',
  generation_status  varchar(20)  NOT NULL DEFAULT 'pending',
  export_status      varchar(20)  NOT NULL DEFAULT 'not_exported',
  codes_exported_at  timestamptz  NULL,
  export_expires_at  timestamptz  NULL,
  created_by         uuid         NULL,
  created_at         timestamptz  NOT NULL DEFAULT now(),
  updated_at         timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT uq_batches_company_batch_number UNIQUE (company_id, batch_number),
  CONSTRAINT uq_batches_company_id UNIQUE (company_id, id),
  CONSTRAINT fk_batches_company_product
    FOREIGN KEY (company_id, product_id)
    REFERENCES public.products(company_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_batches_company_created_by
    FOREIGN KEY (company_id, created_by)
    REFERENCES public.company_memberships(company_id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_batches_quantity_positive CHECK (quantity > 0),
  CONSTRAINT ck_batches_valid_dates CHECK (expiry_date IS NULL OR expiry_date >= manufacturing_date),
  CONSTRAINT ck_batches_status_valid CHECK (status IN ('active', 'completed', 'revoked')),
  CONSTRAINT ck_batches_generation_status_valid
    CHECK (generation_status IN ('pending', 'generating', 'completed', 'failed')),
  CONSTRAINT ck_batches_export_status_valid
    CHECK (export_status IN ('not_exported', 'exported', 'purged'))
);

CREATE INDEX ix_batches_company_product ON public.batches (company_id, product_id);
CREATE INDEX ix_batches_company_status_created ON public.batches (company_id, status, created_at DESC);

-- 2.7 Product Units
CREATE TABLE public.product_units (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid        NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  batch_id    uuid        NOT NULL,
  unit_number integer     NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT uq_product_units_batch_unit_number UNIQUE (batch_id, unit_number),
  CONSTRAINT uq_product_units_company_id UNIQUE (company_id, id),
  CONSTRAINT fk_product_units_company_batch
    FOREIGN KEY (company_id, batch_id)
    REFERENCES public.batches(company_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_product_units_unit_number_positive CHECK (unit_number > 0)
);

CREATE INDEX ix_product_units_company_batch ON public.product_units (company_id, batch_id);

-- 2.8 Verification Codes (Separated HMAC vs AES-GCM key versions)
CREATE TABLE public.verification_codes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        uuid        NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  unit_id           uuid        NOT NULL,
  hmac_key_version  smallint    NOT NULL DEFAULT 1,
  token_hash        bytea       NOT NULL,
  token_ciphertext  bytea       NULL,
  enc_key_version   varchar(30) NULL,
  token_last4       varchar(4)  NULL,
  status            varchar(20) NOT NULL DEFAULT 'active',
  first_verified_at timestamptz NULL,
  last_verified_at  timestamptz NULL,
  scan_count        bigint      NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT uq_verification_codes_unit_id UNIQUE (unit_id),
  CONSTRAINT uq_verification_codes_token_hash UNIQUE (token_hash),
  CONSTRAINT uq_verification_codes_company_id UNIQUE (company_id, id),
  CONSTRAINT fk_verification_codes_company_unit
    FOREIGN KEY (company_id, unit_id)
    REFERENCES public.product_units(company_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_verification_codes_hmac_version_positive CHECK (hmac_key_version > 0),
  CONSTRAINT ck_verification_codes_enc_pair CHECK (
    (token_ciphertext IS NULL AND enc_key_version IS NULL)
    OR (token_ciphertext IS NOT NULL AND enc_key_version IS NOT NULL)
  ),
  CONSTRAINT ck_verification_codes_status_valid CHECK (status IN ('active', 'revoked')),
  CONSTRAINT ck_verification_codes_scan_count_non_negative CHECK (scan_count >= 0)
);

CREATE INDEX ix_verification_codes_company_status_created
  ON public.verification_codes (company_id, status, created_at DESC);
CREATE INDEX ix_verification_codes_hmac_hash
  ON public.verification_codes (hmac_key_version, token_hash);

-- 2.9 Verification Logs (Normalized via company_id + code_id; zero redundant unit_id/batch_id)
CREATE TABLE public.verification_logs (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           uuid        NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  code_id              uuid        NULL,
  hmac_key_version     smallint    NULL,
  submitted_code_hash  bytea       NULL,
  result               varchar(30) NOT NULL,
  scan_number_snapshot bigint      NULL,
  ip_hash              bytea       NULL,
  country_code         varchar(2)  NULL,
  user_agent           text        NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_verification_logs_company_code
    FOREIGN KEY (company_id, code_id)
    REFERENCES public.verification_codes(company_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_verification_logs_company_required_for_code CHECK (
    code_id IS NULL OR company_id IS NOT NULL
  ),
  CONSTRAINT ck_verification_logs_result_valid CHECK (
    result IN ('valid', 'repeated', 'revoked', 'unknown', 'expired', 'product_inactive', 'company_suspended')
  )
);

CREATE INDEX ix_verification_logs_company_created
  ON public.verification_logs (company_id, created_at DESC);
CREATE INDEX ix_verification_logs_code_created
  ON public.verification_logs (code_id, created_at DESC);
CREATE INDEX ix_verification_logs_company_result_created
  ON public.verification_logs (company_id, result, created_at DESC);

-- 2.10 Security & Operational Alerts (Generated atomically inside verification RPC)
CREATE TABLE public.alerts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id          uuid         NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  code_id             uuid         NULL,
  log_id              uuid         NULL REFERENCES public.verification_logs(id) ON DELETE SET NULL,
  alert_type          varchar(40)  NOT NULL,
  severity            varchar(20)  NOT NULL DEFAULT 'medium',
  status              varchar(20)  NOT NULL DEFAULT 'open',
  title               varchar(200) NOT NULL,
  description         text         NOT NULL,
  scan_count_snapshot bigint       NULL,
  country_code        varchar(2)   NULL,
  resolution_note     text         NULL,
  resolved_by         uuid         NULL,
  resolved_at         timestamptz  NULL,
  created_at          timestamptz  NOT NULL DEFAULT now(),
  updated_at          timestamptz  NOT NULL DEFAULT now(),

  CONSTRAINT fk_alerts_company_code
    FOREIGN KEY (company_id, code_id)
    REFERENCES public.verification_codes(company_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_alerts_company_resolved_by
    FOREIGN KEY (company_id, resolved_by)
    REFERENCES public.company_memberships(company_id, user_id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_alerts_type_valid CHECK (
    alert_type IN (
      'high_scan_frequency',
      'multi_region_scan',
      'revoked_code_scan',
      'expired_code_scan',
      'inactive_product_scan'
    )
  ),
  CONSTRAINT ck_alerts_severity_valid CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT ck_alerts_status_valid CHECK (status IN ('open', 'acknowledged', 'resolved', 'dismissed'))
);

CREATE INDEX ix_alerts_company_status_created
  ON public.alerts (company_id, status, created_at DESC);
CREATE INDEX ix_alerts_company_code_type
  ON public.alerts (company_id, code_id, alert_type)
  WHERE status IN ('open', 'acknowledged');

-- 2.11 Distributed Rate Limiting Table (Private Schema Only)
CREATE TABLE private.rate_limit_buckets (
  bucket_key    text PRIMARY KEY,
  window_start  timestamptz NOT NULL DEFAULT now(),
  request_count integer     NOT NULL DEFAULT 0,
  unknown_count integer     NOT NULL DEFAULT 0,
  blocked_until timestamptz NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.rate_limit_buckets FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 3. TRIGGERS & INVARIANT GUARDS
-- =============================================================================

CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_companies_updated_at BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_company_memberships_updated_at BEFORE UPDATE ON public.company_memberships
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_company_invitations_updated_at BEFORE UPDATE ON public.company_invitations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_batches_updated_at BEFORE UPDATE ON public.batches
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();
CREATE TRIGGER trg_alerts_updated_at BEFORE UPDATE ON public.alerts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- 3.1 Auth Profile Sync Trigger (Safe against metadata injection & preserves status)
CREATE OR REPLACE FUNCTION private.handle_auth_user_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email     text;
  v_full_name text;
BEGIN
  v_email := COALESCE(NEW.email, NEW.id::text || '@no-email.local');
  v_full_name := LEFT(
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(SPLIT_PART(v_email, '@', 1), ''),
      'مستخدم'
    ),
    150
  );

  INSERT INTO public.users (id, full_name, email, status)
  VALUES (NEW.id, v_full_name, v_email, 'active')
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      full_name = CASE
        WHEN COALESCE(BTRIM(public.users.full_name), '') = '' THEN EXCLUDED.full_name
        ELSE public.users.full_name
      END,
      updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_synced ON auth.users;
CREATE TRIGGER on_auth_user_synced
  AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_auth_user_sync();

-- 3.2 Guard Last Active Owner (Serialized by locking parent company row)
CREATE OR REPLACE FUNCTION private.guard_last_active_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other_owners integer;
BEGIN
  IF OLD.role = 'owner' AND OLD.status = 'active' THEN
    IF TG_OP = 'DELETE'
       OR NEW.role <> 'owner'
       OR NEW.status <> 'active'
       OR NEW.company_id <> OLD.company_id THEN
      PERFORM 1 FROM public.companies WHERE id = OLD.company_id FOR UPDATE;

      SELECT COUNT(*) INTO v_other_owners
      FROM public.company_memberships cm
      WHERE cm.company_id = OLD.company_id
        AND cm.id <> OLD.id
        AND cm.role = 'owner'
        AND cm.status = 'active';

      IF v_other_owners = 0 THEN
        RAISE EXCEPTION 'Cannot remove, suspend, or demote the last active owner of company %', OLD.company_id
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_last_active_owner
  BEFORE UPDATE OR DELETE ON public.company_memberships
  FOR EACH ROW EXECUTE FUNCTION private.guard_last_active_owner();

-- 3.3 Immutable Ownership / Audit Columns Guard (separate per-column functions so PL/pgSQL record binding never sees missing fields)
CREATE OR REPLACE FUNCTION private.prevent_immutable_company_id()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'company_id is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.prevent_immutable_created_by()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'created_by is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.prevent_immutable_user_id()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'user_id is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.prevent_immutable_alert_cols()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.code_id IS DISTINCT FROM OLD.code_id OR NEW.alert_type IS DISTINCT FROM OLD.alert_type THEN
    RAISE EXCEPTION 'alert metadata is immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_products_immutable_company BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_company_id();
CREATE TRIGGER trg_products_immutable_creator BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_created_by();

CREATE TRIGGER trg_batches_immutable_company BEFORE UPDATE ON public.batches
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_company_id();
CREATE TRIGGER trg_batches_immutable_creator BEFORE UPDATE ON public.batches
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_created_by();

CREATE TRIGGER trg_memberships_immutable_company BEFORE UPDATE ON public.company_memberships
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_company_id();
CREATE TRIGGER trg_memberships_immutable_user BEFORE UPDATE ON public.company_memberships
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_user_id();

CREATE TRIGGER trg_units_immutable_company BEFORE UPDATE ON public.product_units
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_company_id();
CREATE TRIGGER trg_codes_immutable_company BEFORE UPDATE ON public.verification_codes
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_company_id();

CREATE TRIGGER trg_alerts_immutable_company BEFORE UPDATE ON public.alerts
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_company_id();
CREATE TRIGGER trg_alerts_immutable_meta BEFORE UPDATE ON public.alerts
  FOR EACH ROW EXECUTE FUNCTION private.prevent_immutable_alert_cols();

-- 3.4 Product / Batch / Unit Lifecycle Integrity Triggers
CREATE OR REPLACE FUNCTION private.ensure_active_product_for_batch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_company_id uuid;
  v_status     text;
  v_deleted_at timestamptz;
BEGIN
  SELECT p.company_id, p.status, p.deleted_at INTO v_company_id, v_status, v_deleted_at
  FROM public.products p
  WHERE p.id = NEW.product_id;

  -- Let fk_batches_company_product reject missing or cross-tenant product references cleanly
  IF NOT FOUND OR v_company_id IS DISTINCT FROM NEW.company_id THEN
    RETURN NEW;
  END IF;

  IF v_deleted_at IS NOT NULL OR v_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot create batch for inactive or deleted product' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_batches_require_active_product
  BEFORE INSERT ON public.batches
  FOR EACH ROW EXECUTE FUNCTION private.ensure_active_product_for_batch();

CREATE OR REPLACE FUNCTION private.ensure_valid_unit_for_batch()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_company_id uuid;
  v_qty        integer;
  v_status     text;
BEGIN
  SELECT b.company_id, b.quantity, b.status INTO v_company_id, v_qty, v_status
  FROM public.batches b
  WHERE b.id = NEW.batch_id;

  -- Let fk_product_units_company_batch reject missing or cross-tenant batch references cleanly
  IF NOT FOUND OR v_company_id IS DISTINCT FROM NEW.company_id THEN
    RETURN NEW;
  END IF;

  IF v_status = 'revoked' THEN
    RAISE EXCEPTION 'Cannot add units to revoked batch' USING ERRCODE = '23514';
  END IF;
  IF NEW.unit_number > v_qty THEN
    RAISE EXCEPTION 'unit_number (%) exceeds batch quantity (%)', NEW.unit_number, v_qty USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_product_units_validate_batch
  BEFORE INSERT ON public.product_units
  FOR EACH ROW EXECUTE FUNCTION private.ensure_valid_unit_for_batch();

-- =============================================================================
-- 4. RLS HELPER FUNCTIONS & READ-ONLY TEAM VIEWER / VIEWS
-- =============================================================================

CREATE OR REPLACE FUNCTION private.is_active_user()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = (SELECT auth.uid()) AND u.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.user_active_company_ids()
RETURNS SETOF uuid LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $$
  SELECT cm.company_id
  FROM public.company_memberships cm
  JOIN public.users u ON u.id = cm.user_id
  JOIN public.companies c ON c.id = cm.company_id
  WHERE cm.user_id = (SELECT auth.uid())
    AND u.status = 'active'
    AND cm.status = 'active'
    AND c.status = 'active';
$$;

CREATE OR REPLACE FUNCTION private.has_company_role(p_company_id uuid, p_allowed_roles text[])
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.company_memberships cm
    JOIN public.users u ON u.id = cm.user_id
    JOIN public.companies c ON c.id = cm.company_id
    WHERE cm.company_id = p_company_id
      AND cm.user_id = (SELECT auth.uid())
      AND u.status = 'active'
      AND cm.status = 'active'
      AND c.status = 'active'
      AND cm.role = ANY(p_allowed_roles)
  );
$$;

REVOKE ALL ON FUNCTION private.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.user_active_company_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_company_role(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION private.user_active_company_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_company_role(uuid, text[]) TO authenticated;

-- Role-aware member directory (hides email & last_login_at from manager/staff)
CREATE OR REPLACE FUNCTION public.get_company_members(p_company_id uuid)
RETURNS TABLE (
  membership_id uuid,
  user_id       uuid,
  full_name     varchar(150),
  email         varchar(255),
  role          varchar(20),
  status        varchar(20),
  joined_at     timestamptz,
  last_login_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  IF NOT private.has_company_role(p_company_id, ARRAY['owner', 'admin', 'manager', 'staff']) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = '42501';
  END IF;

  v_is_admin := private.has_company_role(p_company_id, ARRAY['owner', 'admin']);

  RETURN QUERY
  SELECT
    cm.id AS membership_id,
    u.id AS user_id,
    u.full_name,
    CASE WHEN v_is_admin THEN u.email ELSE NULL END AS email,
    cm.role,
    cm.status,
    cm.joined_at,
    CASE WHEN v_is_admin THEN u.last_login_at ELSE NULL END AS last_login_at
  FROM public.company_memberships cm
  JOIN public.users u ON u.id = cm.user_id
  WHERE cm.company_id = p_company_id
  ORDER BY cm.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_company_members(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_company_members(uuid) TO authenticated;

-- View pending invitations for current verified user without leaking token_hash
CREATE OR REPLACE FUNCTION public.get_my_pending_invitations()
RETURNS TABLE (
  invitation_id uuid,
  company_id    uuid,
  company_name  varchar(200),
  role          varchar(20),
  expires_at    timestamptz,
  created_at    timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
  SELECT
    ci.id AS invitation_id,
    ci.company_id,
    c.name AS company_name,
    ci.role,
    ci.expires_at,
    ci.created_at
  FROM public.company_invitations ci
  JOIN public.companies c ON c.id = ci.company_id
  JOIN public.users u ON u.id = (SELECT auth.uid())
  WHERE u.status = 'active'
    AND c.status = 'active'
    AND ci.status = 'pending'
    AND ci.expires_at > now()
    AND LOWER(ci.email) = LOWER(u.email)
  ORDER BY ci.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_my_pending_invitations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_pending_invitations() TO authenticated;

-- Verification Log Details View (inherits RLS via security_invoker = true)
CREATE OR REPLACE VIEW public.verification_log_details
WITH (security_invoker = true)
AS
SELECT
  vl.id,
  vl.company_id,
  vl.code_id,
  pu.unit_number,
  b.id AS batch_id,
  b.batch_number,
  p.id AS product_id,
  p.name AS product_name,
  p.sku AS product_sku,
  vc.token_last4,
  vc.status AS code_status,
  vl.result,
  vl.scan_number_snapshot,
  vl.country_code,
  vl.user_agent,
  vl.created_at
FROM public.verification_logs vl
LEFT JOIN public.verification_codes vc
  ON vc.company_id = vl.company_id AND vc.id = vl.code_id
LEFT JOIN public.product_units pu
  ON pu.company_id = vc.company_id AND pu.id = vc.unit_id
LEFT JOIN public.batches b
  ON b.company_id = pu.company_id AND b.id = pu.batch_id
LEFT JOIN public.products p
  ON p.company_id = b.company_id AND p.id = b.product_id;

-- Verification Code Directory View (inherits RLS via security_invoker = true, excludes token_hash & token_ciphertext)
CREATE OR REPLACE VIEW public.verification_code_details
WITH (security_invoker = true)
AS
SELECT
  vc.id,
  vc.company_id,
  vc.unit_id,
  pu.unit_number,
  b.id AS batch_id,
  b.batch_number,
  b.status AS batch_status,
  b.export_status,
  b.export_expires_at,
  p.id AS product_id,
  p.name AS product_name,
  p.sku AS product_sku,
  vc.hmac_key_version,
  vc.enc_key_version,
  vc.token_last4,
  vc.status,
  vc.first_verified_at,
  vc.last_verified_at,
  vc.scan_count,
  vc.created_at
FROM public.verification_codes vc
JOIN public.product_units pu
  ON pu.company_id = vc.company_id AND pu.id = vc.unit_id
JOIN public.batches b
  ON b.company_id = pu.company_id AND b.id = pu.batch_id
JOIN public.products p
  ON p.company_id = b.company_id AND p.id = b.product_id;

-- =============================================================================
-- 5. GRANTS & ROW LEVEL SECURITY
-- =============================================================================

GRANT SELECT ON public.companies TO authenticated;
GRANT UPDATE (name, email, phone, address, origin_country, logo_url) ON public.companies TO authenticated;

GRANT SELECT ON public.users TO authenticated;
GRANT UPDATE (full_name) ON public.users TO authenticated;

GRANT SELECT ON public.company_memberships TO authenticated;
GRANT SELECT ON public.company_invitations TO authenticated;

GRANT SELECT, INSERT ON public.products TO authenticated;
GRANT UPDATE (name, sku, category, origin_country, description, status, deleted_at)
  ON public.products TO authenticated;

GRANT SELECT, INSERT ON public.batches TO authenticated;
GRANT UPDATE (status, origin_country, expiry_date) ON public.batches TO authenticated;

GRANT SELECT ON public.product_units TO authenticated;
GRANT SELECT (
  id, company_id, unit_id, hmac_key_version, enc_key_version,
  token_last4, status, first_verified_at, last_verified_at, scan_count, created_at
) ON public.verification_codes TO authenticated;
GRANT SELECT ON public.verification_logs TO authenticated;
GRANT SELECT ON public.alerts TO authenticated;
GRANT UPDATE (status, resolution_note, resolved_by, resolved_at) ON public.alerts TO authenticated;
GRANT SELECT ON public.verification_log_details TO authenticated;
GRANT SELECT ON public.verification_code_details TO authenticated;

GRANT USAGE ON SCHEMA private TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;

-- companies
CREATE POLICY companies_select_member ON public.companies
  FOR SELECT TO authenticated
  USING (id IN (SELECT private.user_active_company_ids()));
CREATE POLICY companies_update_owner_admin ON public.companies
  FOR UPDATE TO authenticated
  USING (private.has_company_role(id, ARRAY['owner', 'admin']))
  WITH CHECK (private.has_company_role(id, ARRAY['owner', 'admin']));

-- users (strictly self-only direct SELECT; team directory via get_company_members)
CREATE POLICY users_select_self ON public.users
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) AND status = 'active');
CREATE POLICY users_update_self ON public.users
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) AND status = 'active')
  WITH CHECK (id = (SELECT auth.uid()) AND status = 'active');

-- company_memberships & invitations
CREATE POLICY memberships_select_company ON public.company_memberships
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));
CREATE POLICY invitations_select_admin ON public.company_invitations
  FOR SELECT TO authenticated
  USING (private.has_company_role(company_id, ARRAY['owner', 'admin']));

-- products
CREATE POLICY products_select_member ON public.products
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));
CREATE POLICY products_insert_manager ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager'])
    AND created_by = (SELECT auth.uid())
  );
CREATE POLICY products_update_manager ON public.products
  FOR UPDATE TO authenticated
  USING (private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager']))
  WITH CHECK (private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager']));

-- batches
CREATE POLICY batches_select_member ON public.batches
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));
CREATE POLICY batches_insert_manager ON public.batches
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager'])
    AND created_by = (SELECT auth.uid())
  );
CREATE POLICY batches_update_manager ON public.batches
  FOR UPDATE TO authenticated
  USING (private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager']))
  WITH CHECK (private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager']));

-- product_units, verification_codes, verification_logs
CREATE POLICY units_select_member ON public.product_units
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));
CREATE POLICY codes_select_member ON public.verification_codes
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));
CREATE POLICY logs_select_member ON public.verification_logs
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));

-- alerts
CREATE POLICY alerts_select_member ON public.alerts
  FOR SELECT TO authenticated
  USING (company_id IN (SELECT private.user_active_company_ids()));
CREATE POLICY alerts_update_manager ON public.alerts
  FOR UPDATE TO authenticated
  USING (private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager']))
  WITH CHECK (
    private.has_company_role(company_id, ARRAY['owner', 'admin', 'manager'])
    AND (resolved_by IS NULL OR resolved_by = (SELECT auth.uid()))
  );
