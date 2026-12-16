import os
from collections.abc import AsyncIterator

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

# Provide deterministic non-production defaults for unit tests before importing app
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+asyncpg://test_user:test_password@localhost:5432/bshar_unit_unused",
)
os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("SECRET_KEY", "test-only-placeholder-key-not-for-production")

from app.db.base import Base  # noqa: E402
import app.models  # noqa: E402, F401


RLS_TEST_ROLE = "bshar_rls_tester"
TENANT_RLS_TABLES = (
    "users",
    "products",
    "batches",
    "product_units",
    "verification_codes",
    "verification_logs",
)


@pytest_asyncio.fixture(scope="function")
async def pg_engine() -> AsyncIterator[AsyncEngine]:
    """
    Create an async engine connected to a real PostgreSQL test database.

    Skips cleanly if TEST_DATABASE_URL is not configured or PostgreSQL is unreachable.
    """
    test_db_url = os.environ.get("TEST_DATABASE_URL")
    if not test_db_url:
        pytest.skip("TEST_DATABASE_URL is not set; PostgreSQL integration tests NOT RUN.")

    engine = create_async_engine(test_db_url, echo=False)
    try:
        async with engine.begin() as conn:
            await conn.execute(text("SELECT 1"))
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)

            for table_name in TENANT_RLS_TABLES:
                await conn.execute(text(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;"))
                await conn.execute(text(f"ALTER TABLE {table_name} FORCE ROW LEVEL SECURITY;"))
                await conn.execute(
                    text(f"DROP POLICY IF EXISTS tenant_isolation_policy ON {table_name};")
                )
                await conn.execute(
                    text(
                        f"""
                        CREATE POLICY tenant_isolation_policy ON {table_name}
                        FOR ALL
                        USING (
                            company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid
                        )
                        WITH CHECK (
                            company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid
                        );
                        """
                    )
                )

            # Ensure a non-superuser NOBYPASSRLS role exists so RLS cannot be bypassed
            await conn.execute(
                text(
                    f"""
                    DO $$
                    BEGIN
                        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{RLS_TEST_ROLE}') THEN
                            CREATE ROLE {RLS_TEST_ROLE} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
                        END IF;
                    END
                    $$;
                    """
                )
            )
            await conn.execute(text(f"GRANT USAGE ON SCHEMA public TO {RLS_TEST_ROLE};"))
            await conn.execute(
                text(
                    f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {RLS_TEST_ROLE};"
                )
            )
    except Exception as exc:
        await engine.dispose()
        pytest.skip(f"PostgreSQL test database unavailable ({exc}); integration tests NOT RUN.")

    try:
        yield engine
    finally:
        await engine.dispose()


@pytest_asyncio.fixture(scope="function")
async def pg_session(pg_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Provide an isolated async session per test."""
    factory = async_sessionmaker(
        bind=pg_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    async with factory() as session:
        yield session
