-- =============================================================================
-- MISDAQ — Migration 0003: Platform Super Admin Control & Company Approval Gate
-- =============================================================================

-- 1. Add locked platform admin flag on public.users (never writable by authenticated users)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_platform_admin boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS ix_users_platform_admin
  ON public.users (id)
  WHERE is_platform_admin = true;

CREATE OR REPLACE FUNCTION private.prevent_platform_admin_self_escalation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_platform_admin IS DISTINCT FROM OLD.is_platform_admin THEN
    IF current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'is_platform_admin can only be changed by database owner' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_protect_platform_admin ON public.users;
CREATE TRIGGER trg_users_protect_platform_admin
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION private.prevent_platform_admin_self_escalation();

-- 2. Helper to assert caller is an active Platform Super Admin
CREATE OR REPLACE FUNCTION private.assert_platform_admin(p_actor_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ok boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = p_actor_user_id
      AND u.status = 'active'
      AND u.is_platform_admin = true
  ) INTO v_ok;

  IF NOT v_ok THEN
    RAISE EXCEPTION 'Platform administrator privileges required' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_platform_admin(uuid) FROM PUBLIC, anon, authenticated;

-- 3. Update rpc_create_company_with_owner:
--    Normal users create companies in 'pending' status (awaiting Super Admin approval).
--    Platform admins creating a company get 'active' immediately.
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
  v_user_status     varchar(20);
  v_is_plat_admin   boolean;
  v_initial_status  varchar(20);
  v_company         public.companies%ROWTYPE;
  v_membership      public.company_memberships%ROWTYPE;
  v_clean_slug      varchar(100);
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT u.status, u.is_platform_admin
  INTO v_user_status, v_is_plat_admin
  FROM public.users u
  WHERE u.id = p_actor_user_id;

  IF NOT FOUND OR v_user_status <> 'active' THEN
    RAISE EXCEPTION 'User account is missing or suspended' USING ERRCODE = '42501';
  END IF;

  v_clean_slug := LOWER(BTRIM(p_slug));
  IF v_clean_slug = '' OR BTRIM(p_name) = '' THEN
    RAISE EXCEPTION 'Company name and slug are required' USING ERRCODE = '22023';
  END IF;

  v_initial_status := CASE WHEN v_is_plat_admin THEN 'active' ELSE 'pending' END;

  INSERT INTO public.companies (
    name, slug, email, phone, address, origin_country, status
  ) VALUES (
    BTRIM(p_name),
    v_clean_slug,
    NULLIF(BTRIM(p_email), ''),
    NULLIF(BTRIM(p_phone), ''),
    NULLIF(BTRIM(p_address), ''),
    NULLIF(BTRIM(p_origin_country), ''),
    v_initial_status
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

-- 4. Authenticated RPC so user sees their own pending/suspended/active companies clearly
CREATE OR REPLACE FUNCTION public.get_my_companies_overview()
RETURNS TABLE (
  membership_id  uuid,
  company_id     uuid,
  role           varchar(20),
  member_status  varchar(20),
  joined_at      timestamptz,
  company_name   varchar(200),
  company_slug   varchar(100),
  company_email  varchar(255),
  company_phone  varchar(30),
  company_address text,
  origin_country varchar(100),
  company_status varchar(20),
  created_at     timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
  SELECT
    cm.id AS membership_id,
    c.id AS company_id,
    cm.role,
    cm.status AS member_status,
    cm.joined_at,
    c.name AS company_name,
    c.slug AS company_slug,
    c.email AS company_email,
    c.phone AS company_phone,
    c.address AS company_address,
    c.origin_country,
    c.status AS company_status,
    c.created_at
  FROM public.company_memberships cm
  JOIN public.users u ON u.id = cm.user_id
  JOIN public.companies c ON c.id = cm.company_id
  WHERE cm.user_id = (SELECT auth.uid())
    AND u.status = 'active'
    AND cm.status = 'active'
  ORDER BY cm.joined_at ASC;
$$;

REVOKE ALL ON FUNCTION public.get_my_companies_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_companies_overview() TO authenticated;

-- 5. Platform Super Admin RPCs (service_role only, invoked via platform-admin Edge Function)

CREATE OR REPLACE FUNCTION public.rpc_admin_get_overview(p_actor_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
  v_res jsonb;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_platform_admin(p_actor_user_id);

  SELECT jsonb_build_object(
    'totalUsers', (SELECT COUNT(*) FROM public.users),
    'activeUsers', (SELECT COUNT(*) FROM public.users WHERE status = 'active'),
    'suspendedUsers', (SELECT COUNT(*) FROM public.users WHERE status = 'suspended'),
    'totalCompanies', (SELECT COUNT(*) FROM public.companies),
    'pendingCompanies', (SELECT COUNT(*) FROM public.companies WHERE status = 'pending'),
    'activeCompanies', (SELECT COUNT(*) FROM public.companies WHERE status = 'active'),
    'suspendedCompanies', (SELECT COUNT(*) FROM public.companies WHERE status = 'suspended'),
    'totalProducts', (SELECT COUNT(*) FROM public.products WHERE deleted_at IS NULL),
    'totalBatches', (SELECT COUNT(*) FROM public.batches),
    'totalCodes', (SELECT COUNT(*) FROM public.verification_codes),
    'totalScans', (SELECT COUNT(*) FROM public.verification_logs),
    'openAlerts', (SELECT COUNT(*) FROM public.alerts WHERE status IN ('open', 'acknowledged'))
  ) INTO v_res;

  RETURN v_res;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_list_companies(p_actor_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
  v_list jsonb;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_platform_admin(p_actor_user_id);

  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_list
  FROM (
    SELECT
      c.id,
      c.name,
      c.slug,
      c.email,
      c.phone,
      c.origin_country,
      c.status,
      c.created_at,
      (
        SELECT u.full_name
        FROM public.company_memberships cm
        JOIN public.users u ON u.id = cm.user_id
        WHERE cm.company_id = c.id AND cm.role = 'owner'
        ORDER BY cm.created_at ASC
        LIMIT 1
      ) AS owner_name,
      (
        SELECT u.email
        FROM public.company_memberships cm
        JOIN public.users u ON u.id = cm.user_id
        WHERE cm.company_id = c.id AND cm.role = 'owner'
        ORDER BY cm.created_at ASC
        LIMIT 1
      ) AS owner_email,
      (SELECT COUNT(*) FROM public.company_memberships cm WHERE cm.company_id = c.id AND cm.status = 'active') AS members_count,
      (SELECT COUNT(*) FROM public.products p WHERE p.company_id = c.id AND p.deleted_at IS NULL) AS products_count,
      (SELECT COUNT(*) FROM public.batches b WHERE b.company_id = c.id) AS batches_count,
      (SELECT COUNT(*) FROM public.verification_codes vc WHERE vc.company_id = c.id) AS codes_count,
      (SELECT COUNT(*) FROM public.verification_logs vl WHERE vl.company_id = c.id) AS scans_count
    FROM public.companies c
  ) t;

  RETURN v_list;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_company_status(
  p_actor_user_id uuid,
  p_company_id    uuid,
  p_status        varchar(20)
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_company public.companies%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_platform_admin(p_actor_user_id);

  IF p_status NOT IN ('active', 'suspended', 'pending') THEN
    RAISE EXCEPTION 'Invalid company status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.companies
  SET status = p_status, updated_at = now()
  WHERE id = p_company_id
  RETURNING * INTO v_company;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_company.id,
    'name', v_company.name,
    'status', v_company.status,
    'updated_at', v_company.updated_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_last_active_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_other_owners integer;
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('misdaq.deleting_company_id', true) = OLD.company_id::text THEN
    RETURN OLD;
  END IF;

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

CREATE OR REPLACE FUNCTION public.rpc_admin_delete_company(
  p_actor_user_id uuid,
  p_company_id    uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name varchar(200);
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_platform_admin(p_actor_user_id);

  SELECT name INTO v_name FROM public.companies WHERE id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('misdaq.deleting_company_id', p_company_id::text, true);

  DELETE FROM public.alerts WHERE company_id = p_company_id;
  DELETE FROM public.verification_logs WHERE company_id = p_company_id;
  DELETE FROM public.verification_codes WHERE company_id = p_company_id;
  DELETE FROM public.product_units WHERE company_id = p_company_id;
  DELETE FROM public.batches WHERE company_id = p_company_id;
  DELETE FROM public.products WHERE company_id = p_company_id;
  DELETE FROM public.company_invitations WHERE company_id = p_company_id;
  DELETE FROM public.company_memberships WHERE company_id = p_company_id;
  DELETE FROM public.companies WHERE id = p_company_id;

  RETURN jsonb_build_object('deleted', true, 'id', p_company_id, 'name', v_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_list_users(p_actor_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
STABLE
AS $$
DECLARE
  v_list jsonb;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_platform_admin(p_actor_user_id);

  SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_list
  FROM (
    SELECT
      u.id,
      u.full_name,
      u.email,
      u.status,
      u.is_platform_admin,
      u.last_login_at,
      u.created_at,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'company_id', c.id,
              'company_name', c.name,
              'company_status', c.status,
              'role', cm.role,
              'member_status', cm.status
            )
          )
          FROM public.company_memberships cm
          JOIN public.companies c ON c.id = cm.company_id
          WHERE cm.user_id = u.id
        ),
        '[]'::jsonb
      ) AS companies
    FROM public.users u
  ) t;

  RETURN v_list;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_user_status(
  p_actor_user_id  uuid,
  p_target_user_id uuid,
  p_status         varchar(20)
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user public.users%ROWTYPE;
BEGIN
  IF current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.assert_platform_admin(p_actor_user_id);

  IF p_actor_user_id = p_target_user_id AND p_status <> 'active' THEN
    RAISE EXCEPTION 'Platform admin cannot suspend themselves' USING ERRCODE = '23514';
  END IF;

  IF p_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'Invalid user status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.users
  SET status = p_status, updated_at = now()
  WHERE id = p_target_user_id
  RETURNING * INTO v_user;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_user.id,
    'full_name', v_user.full_name,
    'email', v_user.email,
    'status', v_user.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_get_overview(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_get_overview(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_list_companies(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_companies(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_set_company_status(uuid, uuid, varchar) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_company_status(uuid, uuid, varchar) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_delete_company(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_delete_company(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_list_users(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_users(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.rpc_admin_set_user_status(uuid, uuid, varchar) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_user_status(uuid, uuid, varchar) TO service_role;
