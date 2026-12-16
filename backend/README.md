# BSHAR Backend — Phase 1 Foundation

Separate FastAPI + PostgreSQL 16 + SQLAlchemy 2.x Async + Alembic backend foundation for the **BSHAR (بشّار)** anti-counterfeit product verification platform.

> **Phase 1 Boundary:** This directory establishes only configuration, async database connectivity, ORM models, composite tenant constraints, PostgreSQL Row Level Security (RLS) migrations, `/health` and `/health/db` endpoints, and foundation tests. Authentication, CRUD, QR generation, verification, and dashboard APIs are intentionally excluded from Phase 1.

---

## Architecture Overview

- **Python 3.12+** / **FastAPI** / **Pydantic v2** / **pydantic-settings**
- **PostgreSQL 16+** / **SQLAlchemy 2.x Async** / **asyncpg** / **Alembic**
- **UUID** primary keys (`gen_random_uuid()` server default + `uuid.uuid4` Python default)
- **Timezone-aware timestamps** (`TIMESTAMPTZ` via `DateTime(timezone=True)`)

---

## Multi-Tenant Security & RLS Model

1. **Tenant-Owned Tables:** `users`, `products`, `batches`, `product_units`, `verification_codes`, `verification_logs` all carry `company_id`.
2. **Composite Unique Constraints & Composite Foreign Keys:**
   - `batches(company_id, product_id)` $\rightarrow$ `products(company_id, id)`
   - `product_units(company_id, batch_id)` $\rightarrow$ `batches(company_id, id)`
   - `verification_codes(company_id, unit_id)` $\rightarrow$ `product_units(company_id, id)`
   - `products(company_id, created_by)` & `batches(company_id, created_by)` $\rightarrow$ `users(company_id, id)`
   - `verification_logs(company_id, code_id / unit_id / batch_id)` $\rightarrow$ parent `(company_id, id)` with a `CHECK` constraint forbidding non-null references when `company_id IS NULL`.
   - PostgreSQL prevents cross-tenant references at the storage engine level.
3. **Row Level Security (RLS):**
   - Enabled and **forced** (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`) on `users`, `products`, `batches`, `product_units`, `verification_codes`, and `verification_logs`.
   - Policy predicate:
     `company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid`
   - **Fail-closed default:** When `app.current_company_id` is unset or empty, all `SELECT`, `INSERT`, `UPDATE`, and `DELETE` operations under RLS return 0 rows or fail policy checks.
   - Application helper [`set_tenant_context`](app/db/session.py) binds the transaction-local variable via parameterized `SELECT set_config('app.current_company_id', :company_id, true)` (equivalent to `SET LOCAL app.current_company_id`).

### Migration Owner vs. Runtime Role Separation

PostgreSQL `SUPERUSER` and roles with `BYPASSRLS` always bypass RLS, and table owners bypass RLS unless `FORCE ROW LEVEL SECURITY` is set. Therefore:

- **Migration Owner Role (e.g., `bshar_migrator`):** Owns the schema and tables, runs `alembic upgrade head`, and is used only during deployments/migrations (`MIGRATION_DATABASE_URL`).
- **Runtime Application Role (e.g., `bshar_app`):** Must be created with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, granted `USAGE` on schema `public` and `SELECT, INSERT, UPDATE, DELETE` on application tables, and used by FastAPI (`DATABASE_URL`). It never owns tables.

### Future Phase Authentication & Tenant Context Flow

In later phases (authentication & tenant endpoints):
- `company_id` will **never** be trusted from request bodies, query params, or headers supplied by the frontend.
- Upon login, the server resolves the user's `company_id` from the database and embeds it inside a signed server-issued JWT (or server session).
- Authenticated tenant route dependencies will extract `company_id` from the verified token/user record and call `await set_tenant_context(session, current_user.company_id)` at the start of the database transaction before executing any query.
- Public verification endpoints (Phase 3/4) will require a narrowly scoped database function/role (`SECURITY DEFINER` or dedicated verifier role) so unauthenticated consumers can verify a `token_hash` and log `verification_logs` (including `company_id IS NULL` for unknown codes) without exposing tenant tables.

---

## Assumptions & Design Decisions

1. **Check Constraints over Native Postgres Enums:** Status/role columns (`companies.status`, `users.role`, `products.status`, `batches.status`, `verification_codes.status`) use `VARCHAR(20)` + `CHECK` constraints instead of `CREATE TYPE ... AS ENUM` to simplify future Alembic migrations.
2. **Non-Redundant Indexes:** Single-column `company_id` or `batch_id` B-tree indexes are omitted where a composite `UNIQUE` constraint already has that column in the leading position (e.g., `uq_users_company_id_email`, `uq_products_company_id_sku`, `uq_batches_company_id_batch_number`, `uq_product_units_batch_id_unit_number`, `uq_verification_codes_company_id_token_hash`).
3. **`ON DELETE RESTRICT` across Tenant Hierarchy:** Prevents accidental cascading deletion of companies, users, products, batches, or units that have audit/verification history.
4. **Separate `verification_logs.result` Flexibility:** `result` is `VARCHAR(30) NOT NULL` without a hard-coded `CHECK` constraint in Phase 1 so later phases can finalize exact status codes (`valid`, `repeated`, `revoked`, `unknown`, `expired`) without breaking schema compatibility.
5. **Companies Table RLS:** RLS is applied to all 6 tenant-owned tables (`users`, `products`, `batches`, `product_units`, `verification_codes`, `verification_logs`). `companies` itself does not have tenant RLS yet because login/tenant resolution and super-admin lookup rules will be finalized in the auth phase.

---

## Local Setup & Commands (Windows PowerShell)

### 1. Create Virtual Environment & Install Dependencies
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -e ".[dev]"
```

### 2. Configure Environment Variables
```powershell
Copy-Item .env.example .env
# Edit .env with real local PostgreSQL credentials and a generated SECRET_KEY
```

### 3. Configure PostgreSQL Roles & Databases (via `psql` as superuser)
```sql
CREATE ROLE bshar_migrator WITH LOGIN PASSWORD '<STRONG_MIGRATOR_PASSWORD>';
CREATE ROLE bshar_app WITH LOGIN PASSWORD '<STRONG_APP_PASSWORD>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

CREATE DATABASE bshar OWNER bshar_migrator;
CREATE DATABASE bshar_test OWNER bshar_migrator;

\c bshar
GRANT USAGE ON SCHEMA public TO bshar_app;
ALTER DEFAULT PRIVILEGES FOR ROLE bshar_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bshar_app;
```

### 4. Run Alembic Migrations
```powershell
alembic upgrade head
```

### 5. Start FastAPI Development Server
```powershell
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 6. Run Tests
```powershell
# Unit tests (always run)
pytest tests/test_models.py -v

# Full suite including real PostgreSQL RLS integration tests
$env:TEST_DATABASE_URL="postgresql+asyncpg://bshar_migrator:<PASSWORD>@localhost:5432/bshar_test"
pytest -v
```
