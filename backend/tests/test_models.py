import warnings
from unittest.mock import AsyncMock

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError
from sqlalchemy import CheckConstraint, DateTime, UniqueConstraint, inspect
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.exc import SAWarning, SQLAlchemyError
from sqlalchemy.orm import configure_mappers

from app.core.config import Settings
from app.db.base import Base
from app.db.session import get_db_session
from app.main import create_app


def test_all_tables_registered_in_metadata() -> None:
    expected_tables = {
        "companies",
        "users",
        "products",
        "batches",
        "product_units",
        "verification_codes",
        "verification_logs",
    }
    assert expected_tables.issubset(set(Base.metadata.tables.keys()))


def test_mapper_configuration_has_no_sqlalchemy_warnings() -> None:
    with warnings.catch_warnings(record=True) as recorded:
        warnings.simplefilter("always", SAWarning)
        configure_mappers()
    sa_warnings = [w for w in recorded if issubclass(w.category, SAWarning)]
    assert sa_warnings == [], f"Unexpected SAWarnings: {[str(w.message) for w in sa_warnings]}"


def test_uuid_primary_keys_and_timestamptz_columns() -> None:
    for table_name, table in Base.metadata.tables.items():
        pk_cols = list(table.primary_key.columns)
        assert len(pk_cols) == 1, f"{table_name} must have a single-column primary key"
        pk_col = pk_cols[0]
        assert pk_col.name == "id"
        assert isinstance(pk_col.type, PG_UUID), f"{table_name}.id must be UUID"

        assert "created_at" in table.c, f"{table_name} must have created_at"
        created_type = table.c.created_at.type
        assert isinstance(created_type, DateTime) and created_type.timezone is True

        if "updated_at" in table.c:
            updated_type = table.c.updated_at.type
            assert isinstance(updated_type, DateTime) and updated_type.timezone is True


def test_unique_constraints_and_composite_foreign_keys() -> None:
    tables = Base.metadata.tables

    def unique_col_sets(table_name: str) -> set[tuple[str, ...]]:
        table = tables[table_name]
        cols = {
            tuple(c.name for c in cons.columns)
            for cons in table.constraints
            if isinstance(cons, UniqueConstraint)
        }
        for col in table.columns:
            if col.unique:
                cols.add((col.name,))
        return cols

    assert ("slug",) in unique_col_sets("companies")
    assert ("company_id", "email") in unique_col_sets("users")
    assert ("company_id", "sku") in unique_col_sets("products")
    assert ("company_id", "batch_number") in unique_col_sets("batches")
    assert ("batch_id", "unit_number") in unique_col_sets("product_units")
    assert ("unit_id",) in unique_col_sets("verification_codes")
    assert ("company_id", "token_hash") in unique_col_sets("verification_codes")

    def fk_pairs(table_name: str) -> set[tuple[tuple[str, ...], str, tuple[str, ...]]]:
        table = tables[table_name]
        return {
            (
                tuple(elem.parent.name for elem in fk.elements),
                fk.referred_table.name,
                tuple(elem.column.name for elem in fk.elements),
            )
            for fk in table.foreign_key_constraints
        }

    assert (("company_id", "product_id"), "products", ("company_id", "id")) in fk_pairs("batches")
    assert (("company_id", "batch_id"), "batches", ("company_id", "id")) in fk_pairs("product_units")
    assert (("company_id", "unit_id"), "product_units", ("company_id", "id")) in fk_pairs(
        "verification_codes"
    )
    assert (
        ("company_id", "code_id"),
        "verification_codes",
        ("company_id", "id"),
    ) in fk_pairs("verification_logs")


def test_check_constraints_present() -> None:
    tables = Base.metadata.tables

    def check_sqls(table_name: str) -> list[str]:
        return [
            str(cons.sqltext)
            for cons in tables[table_name].constraints
            if isinstance(cons, CheckConstraint)
        ]

    assert any("quantity > 0" in sql for sql in check_sqls("batches"))
    assert any("expiry_date >= manufacturing_date" in sql for sql in check_sqls("batches"))
    assert any("unit_number > 0" in sql for sql in check_sqls("product_units"))
    assert any("scan_count >= 0" in sql for sql in check_sqls("verification_codes"))


def test_settings_validation() -> None:
    with pytest.raises(ValidationError):
        Settings(
            database_url="postgresql://user:pass@localhost:5432/bshar",
            secret_key="x" * 32,
        )

    with pytest.raises(ValidationError):
        Settings(
            app_env="production",
            database_url="postgresql+asyncpg://user:pass@localhost:5432/bshar",
            secret_key="CHANGE_ME",
        )


@pytest.mark.asyncio
async def test_health_endpoints_and_phase1_boundaries() -> None:
    app = create_app()

    route_paths = {route.path for route in app.routes}
    assert "/health" in route_paths
    assert "/health/db" in route_paths
    for forbidden_prefix in ("/auth", "/products", "/batches", "/verify", "/dashboard"):
        assert not any(path.startswith(forbidden_prefix) for path in route_paths)

    mock_session = AsyncMock()
    app.dependency_overrides[get_db_session] = lambda: mock_session

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        res = await client.get("/health")
        assert res.status_code == 200
        assert res.json()["status"] == "ok"

        db_ok = await client.get("/health/db")
        assert db_ok.status_code == 200
        assert db_ok.json() == {"status": "ok", "database": "connected"}

        mock_session.execute.side_effect = SQLAlchemyError("connection refused")
        db_fail = await client.get("/health/db")
        assert db_fail.status_code == 503
        assert db_fail.json()["error"]["code"] == "database_unavailable"
