from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import secrets
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import asyncpg
import pytest
import pytest_asyncio

REPO_ROOT = Path(__file__).resolve().parents[2]
SHIM_SQL = Path(__file__).resolve().parent / "shim_supabase_auth.sql"
MIGRATIONS = [
    REPO_ROOT / "supabase" / "migrations" / "202612130001_core_schema_rls.sql",
    REPO_ROOT / "supabase" / "migrations" / "202612130002_edge_rpcs.sql",
    REPO_ROOT / "supabase" / "migrations" / "202612150003_platform_super_admin.sql",
]

TEST_PG_DSN = os.environ.get(
    "SUPABASE_TEST_PG_DSN",
    "postgresql://postgres:bshar_verify_pg15@127.0.0.1:5433/bshar_supabase_test",
)


def _hmac_hex(key: bytes, token: str) -> str:
    return hmac.new(key, token.encode("utf-8"), hashlib.sha256).hexdigest()


_SCHEMA_READY = False


@pytest_asyncio.fixture
async def pg_pool():
    global _SCHEMA_READY
    try:
        pool = await asyncpg.create_pool(TEST_PG_DSN, min_size=2, max_size=25)
    except Exception as exc:
        pytest.skip(f"Docker PostgreSQL unavailable at {TEST_PG_DSN}: {exc}")

    if not _SCHEMA_READY:
        async with pool.acquire() as conn:
            await conn.execute(
                """
                DROP SCHEMA IF EXISTS public CASCADE;
                CREATE SCHEMA public;
                GRANT USAGE ON SCHEMA public TO postgres;
                DROP SCHEMA IF EXISTS private CASCADE;
                DROP SCHEMA IF EXISTS auth CASCADE;
                """
            )
            await conn.execute(SHIM_SQL.read_text(encoding="utf-8"))
            for migration in MIGRATIONS:
                await conn.execute(migration.read_text(encoding="utf-8"))
        _SCHEMA_READY = True

    yield pool
    await pool.close()


@asynccontextmanager
async def as_role(pool: asyncpg.Pool, role: str, user_id: uuid.UUID | None = None, email: str | None = None):
    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(f"SET LOCAL ROLE {role}")
            if user_id is not None:
                await conn.execute(
                    "SELECT set_config('request.jwt.claim.sub', $1, true)",
                    str(user_id),
                )
            else:
                await conn.execute("SELECT set_config('request.jwt.claim.sub', '', true)")
            if email is not None:
                await conn.execute(
                    "SELECT set_config('request.jwt.claim.email', $1, true)",
                    email,
                )
            yield conn


async def create_auth_user(pool: asyncpg.Pool, email: str, metadata: dict | None = None, confirmed: bool = True) -> uuid.UUID:
    uid = uuid.uuid4()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data)
            VALUES ($1, $2, CASE WHEN $4 THEN now() ELSE NULL END, $3::jsonb)
            """,
            uid,
            email,
            json.dumps(metadata or {}),
            confirmed,
        )
    return uid


@pytest.mark.asyncio
async def test_01_auth_sync_trigger_ignores_metadata_injection_and_preserves_suspension(pg_pool):
    uid = await create_auth_user(
        pg_pool,
        "injected@bshar.test",
        {"full_name": "Ali Hassan", "role": "owner", "status": "suspended"},
    )
    async with pg_pool.acquire() as conn:
        user = await conn.fetchrow("SELECT id, full_name, email, status FROM public.users WHERE id = $1", uid)
        assert user is not None
        assert user["full_name"] == "Ali Hassan"
        assert user["status"] == "active"

        await conn.execute("UPDATE public.users SET status = 'suspended' WHERE id = $1", uid)
        await conn.execute("UPDATE auth.users SET email = 'injected_v2@bshar.test' WHERE id = $1", uid)
        user_after = await conn.fetchrow("SELECT email, status FROM public.users WHERE id = $1", uid)
        assert user_after["email"] == "injected_v2@bshar.test"
        assert user_after["status"] == "suspended"


@pytest.mark.asyncio
async def test_02_anon_denied_across_tables_views_and_rpcs(pg_pool):
    async with as_role(pg_pool, "anon") as conn:
        for query in [
            "SELECT * FROM public.companies",
            "SELECT * FROM public.users",
            "SELECT * FROM public.products",
            "SELECT * FROM public.verification_codes",
            "SELECT * FROM public.verification_log_details",
            "SELECT * FROM public.alerts",
            "SELECT * FROM private.rate_limit_buckets",
            f"SELECT public.get_dashboard_kpis('{uuid.uuid4()}')",
            "SELECT public.rpc_check_rate_limit('ip:test', 60, 10)",
        ]:
            with pytest.raises(asyncpg.InsufficientPrivilegeError):
                async with conn.transaction():
                    await conn.execute(query)

        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.fetchval(
                    "SELECT public.rpc_verify_and_log_code($1::jsonb, NULL, 'SA', 'pytest')",
                    json.dumps([{"version": 1, "hash_hex": "aa" * 32}]),
                )


@pytest.mark.asyncio
async def test_03_multi_tenant_isolation_roles_and_column_grants(pg_pool):
    owner_a = await create_auth_user(pg_pool, "owner_a@companya.test", {"full_name": "Owner A"})
    staff_a = await create_auth_user(pg_pool, "staff_a@companya.test", {"full_name": "Staff A"})
    owner_b = await create_auth_user(pg_pool, "owner_b@companyb.test", {"full_name": "Owner B"})

    # Create two companies via service_role RPC
    async with as_role(pg_pool, "service_role") as conn:
        res_a = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_create_company_with_owner($1, $2, $3, $4, NULL, NULL, 'SA')::text",
                owner_a,
                "Company Alpha",
                "company-alpha",
                "ops@companya.test",
            )
        )
        res_b = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_create_company_with_owner($1, $2, $3, $4, NULL, NULL, 'AE')::text",
                owner_b,
                "Company Beta",
                "company-beta",
                "ops@companyb.test",
            )
        )
        company_a = uuid.UUID(res_a["company"]["id"])
        company_b = uuid.UUID(res_b["company"]["id"])
        await conn.execute("UPDATE public.companies SET status = 'active' WHERE id = ANY($1::uuid[])", [company_a, company_b])

        # Invite and accept Staff A in Company A
        inv_token = secrets.token_bytes(32)
        inv_hash = hashlib.sha256(inv_token).digest()
        await conn.fetchval(
            "SELECT public.rpc_invite_member($1, $2, $3, 'staff', $4, now() + interval '2 days')::text",
            owner_a,
            company_a,
            "staff_a@companya.test",
            inv_hash,
        )
        await conn.fetchval(
            "SELECT public.rpc_accept_invitation($1, $2, $3, NULL, true)::text",
            staff_a,
            "staff_a@companya.test",
            inv_hash,
        )

    # Owner A creates a product & batch directly through RLS
    async with as_role(pg_pool, "authenticated", owner_a) as conn:
        prod_a = await conn.fetchval(
            """
            INSERT INTO public.products (company_id, name, sku, category, origin_country, created_by)
            VALUES ($1, 'Alpha Olive Oil', 'ALP-001', 'أغذية', 'SA', $2)
            RETURNING id
            """,
            company_a,
            owner_a,
        )
        batch_a = await conn.fetchval(
            """
            INSERT INTO public.batches (company_id, product_id, batch_number, quantity, manufacturing_date, created_by)
            VALUES ($1, $2, 'BATCH-A1', 5, CURRENT_DATE, $3)
            RETURNING id
            """,
            company_a,
            prod_a,
            owner_a,
        )
        # Owner A cannot insert into Company B
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO public.products (company_id, name, sku, created_by)
                    VALUES ($1, 'Hack Prod', 'HACK-1', $2)
                    """,
                    company_b,
                    owner_a,
                )

    # Owner B creates product B & checks cross-tenant isolation
    async with as_role(pg_pool, "authenticated", owner_b) as conn:
        rows = await conn.fetch("SELECT id FROM public.products WHERE company_id = $1", company_a)
        assert rows == []
        batches_seen = await conn.fetch("SELECT id FROM public.batches WHERE company_id = $1", company_a)
        assert batches_seen == []

        # Attempt cross-tenant batch referencing Company A product
        prod_b = await conn.fetchval(
            """
            INSERT INTO public.products (company_id, name, sku, created_by)
            VALUES ($1, 'Beta Honey', 'BET-001', $2)
            RETURNING id
            """,
            company_b,
            owner_b,
        )
        with pytest.raises(asyncpg.ForeignKeyViolationError):
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO public.batches (company_id, product_id, batch_number, quantity, manufacturing_date, created_by)
                    VALUES ($1, $2, 'CROSS-1', 2, CURRENT_DATE, $3)
                    """,
                    company_b,
                    prod_a,
                    owner_b,
                )

        # Direct call to get_company_members for Company A must fail
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.fetch("SELECT * FROM public.get_company_members($1)", company_a)

    # Staff A permissions, PII protection, and column privileges
    async with as_role(pg_pool, "authenticated", staff_a) as conn:
        # Staff sees only self in public.users
        users_seen = await conn.fetch("SELECT id FROM public.users")
        assert [r["id"] for r in users_seen] == [staff_a]

        # Staff sees team members via get_company_members, but email & last_login_at are NULL
        members = await conn.fetch("SELECT user_id, role, email, last_login_at FROM public.get_company_members($1)", company_a)
        assert len(members) == 2
        assert all(m["email"] is None and m["last_login_at"] is None for m in members)

        # Staff cannot insert products
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO public.products (company_id, name, sku, created_by) VALUES ($1, 'X', 'X1', $2)",
                    company_a,
                    staff_a,
                )

        # Staff cannot select company_invitations
        assert await conn.fetch("SELECT * FROM public.company_invitations WHERE company_id = $1", company_a) == []

    # Column-level lockdown check for Owner A
    async with as_role(pg_pool, "authenticated", owner_a) as conn:
        members_admin = await conn.fetch("SELECT user_id, email FROM public.get_company_members($1)", company_a)
        assert all(m["email"] is not None for m in members_admin)

        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.fetch("SELECT token_hash FROM public.verification_codes")
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.fetch("SELECT token_ciphertext FROM public.verification_codes")
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute("UPDATE public.companies SET status = 'suspended' WHERE id = $1", company_a)
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute("UPDATE public.products SET created_by = $1 WHERE id = $2", staff_a, prod_a)
        assert prod_b is not None and batch_a is not None


@pytest.mark.asyncio
async def test_04_guard_last_active_owner_under_concurrency(pg_pool):
    owner1 = await create_auth_user(pg_pool, "own1@guard.test", {"full_name": "Owner One"})
    owner2 = await create_auth_user(pg_pool, "own2@guard.test", {"full_name": "Owner Two"})

    async with as_role(pg_pool, "service_role") as conn:
        created = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_create_company_with_owner($1, 'Guard Co', 'guard-co', NULL, NULL, NULL, 'SA')::text",
                owner1,
            )
        )
        cid = uuid.UUID(created["company"]["id"])
        await conn.execute("UPDATE public.companies SET status = 'active' WHERE id = $1", cid)
        mem1_id = uuid.UUID(created["membership"]["id"])

        tok = secrets.token_bytes(16)
        tok_h = hashlib.sha256(tok).digest()
        await conn.fetchval(
            "SELECT public.rpc_invite_member($1, $2, 'own2@guard.test', 'admin', $3, now() + interval '1 day')::text",
            owner1,
            cid,
            tok_h,
        )
        accepted = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_accept_invitation($1, 'own2@guard.test', $2, NULL, true)::text",
                owner2,
                tok_h,
            )
        )
        mem2_id = uuid.UUID(accepted["membership"]["id"])

        # Promote owner2 to owner first
        await conn.fetchval(
            "SELECT public.rpc_manage_member($1, $2, $3, 'owner', NULL)::text",
            owner1,
            cid,
            mem2_id,
        )

    # Fire two concurrent demotions of owner1 and owner2; ONLY ONE may succeed!
    async def attempt_demote(actor: uuid.UUID, membership_id: uuid.UUID):
        async with as_role(pg_pool, "service_role") as c:
            return await c.fetchval(
                "SELECT public.rpc_manage_member($1, $2, $3, 'staff', NULL)::text",
                actor,
                cid,
                membership_id,
            )

    results = await asyncio.gather(
        attempt_demote(owner1, mem1_id),
        attempt_demote(owner2, mem2_id),
        return_exceptions=True,
    )
    successes = [r for r in results if not isinstance(r, Exception)]
    failures = [r for r in results if isinstance(r, Exception)]
    assert len(successes) == 1
    assert len(failures) == 1
    assert "last active owner" in str(failures[0])


@pytest.mark.asyncio
async def test_05_generation_rotation_concurrency_verify_alerts_rate_limit_purge(pg_pool):
    owner = await create_auth_user(pg_pool, "gen_owner@bshar.test", {"full_name": "Gen Owner"})

    async with as_role(pg_pool, "service_role") as conn:
        comp = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_create_company_with_owner($1, 'Crypto Foods', 'crypto-foods', NULL, NULL, NULL, 'SA')::text",
                owner,
            )
        )
        cid = uuid.UUID(comp["company"]["id"])
        await conn.execute("UPDATE public.companies SET status = 'active' WHERE id = $1", cid)

    async with as_role(pg_pool, "authenticated", owner) as conn:
        pid = await conn.fetchval(
            "INSERT INTO public.products (company_id, name, sku, created_by) VALUES ($1, 'Saffron', 'SAF-1', $2) RETURNING id",
            cid,
            owner,
        )
        bid = await conn.fetchval(
            """
            INSERT INTO public.batches (company_id, product_id, batch_number, quantity, manufacturing_date, created_by)
            VALUES ($1, $2, 'SAF-B01', 3, CURRENT_DATE, $3)
            RETURNING id
            """,
            cid,
            pid,
            owner,
        )

    hmac_v1 = b"test_hmac_key_v1_secret_bytes"
    hmac_v2 = b"test_hmac_key_v2_secret_bytes"
    tokens = [f"BSHAR-{secrets.token_hex(12).upper()}" for _ in range(3)]
    codes_payload = [
        {
            "unit_number": idx + 1,
            "hmac_key_version": 1,
            "token_hash_hex": _hmac_hex(hmac_v1, tok),
            "token_ciphertext_hex": secrets.token_bytes(32).hex(),
            "enc_key_version": "enc_v1",
            "token_last4": tok[-4:],
        }
        for idx, tok in enumerate(tokens)
    ]

    async with as_role(pg_pool, "service_role") as conn:
        # Verify direct table reads used by generate-batch-codes Edge Function
        batch_row = await conn.fetchrow("SELECT id, quantity FROM public.batches WHERE id = $1", bid)
        mem_row = await conn.fetchrow("SELECT role FROM public.company_memberships WHERE company_id = $1 AND user_id = $2", cid, owner)
        assert batch_row["quantity"] == 3 and mem_row["role"] == "owner"

        gen_res = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_generate_batch_codes_tx($1, $2, $3::jsonb)::text",
                owner,
                bid,
                json.dumps(codes_payload),
            )
        )
        assert gen_res["total_generated"] == 3
        assert gen_res["generation_status"] == "completed"
        units_cnt = await conn.fetchval("SELECT COUNT(*) FROM public.product_units WHERE batch_id = $1", bid)
        assert units_cnt == 3

        # Key rotation verify: v2 is active candidate[0], v1 is fallback candidate[1]
        tok0 = tokens[0]
        candidates = json.dumps([
            {"version": 2, "hash_hex": _hmac_hex(hmac_v2, tok0)},
            {"version": 1, "hash_hex": _hmac_hex(hmac_v1, tok0)},
        ])
        v_first = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_verify_and_log_code($1::jsonb, $2, 'SA', 'pytest-browser')::text",
                candidates,
                hashlib.sha256(b"1.2.3.4").digest(),
            )
        )
        assert v_first["result"] == "valid"
        assert v_first["status"] == "authentic"
        assert v_first["verificationCount"] == 1

    # Verify only ONE log was written for key rotation fallback!
    async with as_role(pg_pool, "authenticated", owner) as conn:
        logs = await conn.fetch("SELECT result FROM public.verification_logs WHERE company_id = $1", cid)
        assert len(logs) == 1

    # Fire 10 concurrent scans on the same v1 token via v2->v1 candidate rotation
    async def scan_once(country: str):
        async with as_role(pg_pool, "service_role") as c:
            return json.loads(
                await c.fetchval(
                    "SELECT public.rpc_verify_and_log_code($1::jsonb, $2, $3, 'concurrent-agent')::text",
                    candidates,
                    hashlib.sha256(b"5.6.7.8").digest(),
                    country,
                )
            )

    concurrent_results = await asyncio.gather(
        *[scan_once("AE" if i == 0 else "SA") for i in range(10)]
    )
    counts = sorted(r["verificationCount"] for r in concurrent_results)
    assert counts == list(range(2, 12))
    assert all(r["result"] == "repeated" for r in concurrent_results)

    # Check alerts deduplication & dashboard KPIs via authenticated Owner
    async with as_role(pg_pool, "authenticated", owner) as conn:
        alerts = await conn.fetch("SELECT alert_type, severity, scan_count_snapshot FROM public.alerts WHERE company_id = $1", cid)
        alert_types = [a["alert_type"] for a in alerts]
        assert "high_scan_frequency" in alert_types
        assert alert_types.count("high_scan_frequency") == 1  # deduplicated open alert

        kpis = json.loads(await conn.fetchval("SELECT public.get_dashboard_kpis($1)::text", cid))
        assert kpis["totalProducts"] == 1
        assert kpis["totalBatches"] == 1
        assert kpis["generatedCodes"] == 3
        assert kpis["totalVerifications"] == 11
        assert kpis["validVerifications"] == 1
        assert kpis["repeatedVerifications"] == 10

    # Test rate limit & unknown attempt block
    async with as_role(pg_pool, "service_role") as conn:
        rl1 = json.loads(await conn.fetchval("SELECT public.rpc_check_rate_limit('ip:abc', 60, 2)::text"))
        rl2 = json.loads(await conn.fetchval("SELECT public.rpc_check_rate_limit('ip:abc', 60, 2)::text"))
        rl3 = json.loads(await conn.fetchval("SELECT public.rpc_check_rate_limit('ip:abc', 60, 2)::text"))
        assert rl1["allowed"] is True
        assert rl2["allowed"] is True
        assert rl3["allowed"] is False

        # Export + Purge ciphertexts
        exp_data = json.loads(await conn.fetchval("SELECT public.rpc_get_batch_ciphertexts_for_export($1, $2)::text", owner, bid))
        assert len(exp_data["items"]) == 3
        await conn.fetchval("SELECT public.rpc_mark_batch_exported($1, $2)::text", owner, bid)
        purge_res = json.loads(await conn.fetchval("SELECT public.rpc_purge_batch_ciphertexts($1, $2)::text", owner, bid))
        assert purge_res["purged_codes_count"] == 3
        assert purge_res["export_status"] == "purged"

        # Revoke single code and verify it reports revoked
        code_id = uuid.UUID(exp_data["items"][0]["code_id"])
        await conn.fetchval("SELECT public.rpc_revoke_code($1, $2, NULL)::text", owner, code_id)
        v_revoked = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_verify_and_log_code($1::jsonb, NULL, 'SA', 'pytest')::text",
                candidates,
            )
        )
        assert v_revoked["result"] == "revoked"
        assert v_revoked["status"] == "revoked"


@pytest.mark.asyncio
async def test_06_platform_super_admin_gate_and_controls(pg_pool):
    super_admin = await create_auth_user(pg_pool, "boss@misdaq.sa", {"full_name": "Platform Owner"})
    tenant_user = await create_auth_user(pg_pool, "client@brand.sa", {"full_name": "Client User"})

    # Only database owner can grant is_platform_admin
    async with pg_pool.acquire() as conn:
        await conn.execute("UPDATE public.users SET is_platform_admin = true WHERE id = $1", super_admin)

    # Normal user cannot self-promote or call platform admin RPCs
    async with as_role(pg_pool, "authenticated", tenant_user) as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute("UPDATE public.users SET is_platform_admin = true WHERE id = $1", tenant_user)

    async with as_role(pg_pool, "service_role") as conn:
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.fetchval("SELECT public.rpc_admin_list_companies($1)::text", tenant_user)

        # Normal user self-created company starts as 'pending'
        created = json.loads(
            await conn.fetchval(
                "SELECT public.rpc_create_company_with_owner($1, 'Pending Brand', 'pending-brand', NULL, NULL, NULL, 'SA')::text",
                tenant_user,
            )
        )
        assert created["company"]["status"] == "pending"
        cid = uuid.UUID(created["company"]["id"])

    # While 'pending', tenant cannot add products even though they are 'owner'
    async with as_role(pg_pool, "authenticated", tenant_user) as conn:
        overview = await conn.fetch("SELECT company_id, company_status FROM public.get_my_companies_overview()")
        assert len(overview) == 1 and overview[0]["company_status"] == "pending"
        with pytest.raises(asyncpg.InsufficientPrivilegeError):
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO public.products (company_id, name, sku, created_by) VALUES ($1, 'Blocked', 'BLK-1', $2)",
                    cid,
                    tenant_user,
                )

    # Super Admin lists companies, activates Pending Brand, and lists users
    async with as_role(pg_pool, "service_role") as conn:
        companies = json.loads(await conn.fetchval("SELECT public.rpc_admin_list_companies($1)::text", super_admin))
        assert any(uuid.UUID(c["id"]) == cid and c["status"] == "pending" for c in companies)

        activated = json.loads(
            await conn.fetchval("SELECT public.rpc_admin_set_company_status($1, $2, 'active')::text", super_admin, cid)
        )
        assert activated["status"] == "active"

    # Now tenant_user can add products
    async with as_role(pg_pool, "authenticated", tenant_user) as conn:
        pid = await conn.fetchval(
            "INSERT INTO public.products (company_id, name, sku, created_by) VALUES ($1, 'Approved Prod', 'APR-1', $2) RETURNING id",
            cid,
            tenant_user,
        )
        assert pid is not None

    # Super Admin suspends tenant_user -> immediately locked out via RLS
    async with as_role(pg_pool, "service_role") as conn:
        await conn.fetchval("SELECT public.rpc_admin_set_user_status($1, $2, 'suspended')::text", super_admin, tenant_user)

    async with as_role(pg_pool, "authenticated", tenant_user) as conn:
        assert await conn.fetch("SELECT id FROM public.products WHERE company_id = $1", cid) == []

    # Super Admin deletes company cleanly
    async with as_role(pg_pool, "service_role") as conn:
        deleted = json.loads(await conn.fetchval("SELECT public.rpc_admin_delete_company($1, $2)::text", super_admin, cid))
        assert deleted["deleted"] is True
