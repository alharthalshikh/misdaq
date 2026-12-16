import hashlib
import uuid
from datetime import date

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import set_tenant_context
from app.models import (
    Batch,
    Company,
    Product,
    ProductUnit,
    User,
    VerificationCode,
    VerificationLog,
)
from tests.conftest import RLS_TEST_ROLE


def _sha256_bytes(value: str) -> bytes:
    return hashlib.sha256(value.encode("utf-8")).digest()


async def _create_company(session: AsyncSession, name: str, slug: str) -> Company:
    company = Company(name=name, slug=slug, status="active")
    session.add(company)
    await session.flush()
    return company


@pytest.mark.asyncio
async def test_company_slug_unique_and_company_scoped_user_email(
    pg_session: AsyncSession,
) -> None:
    c1 = await _create_company(pg_session, "Alpha Co", "alpha-co")
    c2 = await _create_company(pg_session, "Beta Co", "beta-co")

    # Duplicate slug must fail
    pg_session.add(Company(name="Alpha Duplicate", slug="alpha-co"))
    with pytest.raises(IntegrityError):
        await pg_session.flush()
    await pg_session.rollback()

    # Recreate after rollback
    c1 = await _create_company(pg_session, "Alpha Co", "alpha-co")
    c2 = await _create_company(pg_session, "Beta Co", "beta-co")

    # Same email allowed across different companies
    pg_session.add(
        User(company_id=c1.id, full_name="Alice A", email="ops@example.com", role="admin")
    )
    pg_session.add(
        User(company_id=c2.id, full_name="Alice B", email="ops@example.com", role="admin")
    )
    await pg_session.flush()

    # Duplicate email within same company must fail
    pg_session.add(
        User(company_id=c1.id, full_name="Alice Dup", email="ops@example.com", role="staff")
    )
    with pytest.raises(IntegrityError):
        await pg_session.flush()
    await pg_session.rollback()


@pytest.mark.asyncio
async def test_product_batch_unit_and_code_constraints(
    pg_session: AsyncSession,
) -> None:
    c1 = await _create_company(pg_session, "Company One", "company-one")
    c2 = await _create_company(pg_session, "Company Two", "company-two")

    p1 = Product(company_id=c1.id, name="Perfume A", sku="SKU-001")
    p2 = Product(company_id=c2.id, name="Perfume B", sku="SKU-001")
    pg_session.add_all([p1, p2])
    await pg_session.flush()

    # Duplicate SKU within same company must fail
    async with pg_session.begin_nested():
        pg_session.add(Product(company_id=c1.id, name="Dup SKU", sku="SKU-001"))
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    b1 = Batch(
        company_id=c1.id,
        product_id=p1.id,
        batch_number="BATCH-001",
        quantity=100,
        manufacturing_date=date(2026, 1, 10),
        expiry_date=date(2028, 1, 10),
    )
    b2 = Batch(
        company_id=c2.id,
        product_id=p2.id,
        batch_number="BATCH-001",
        quantity=50,
        manufacturing_date=date(2026, 1, 10),
        expiry_date=None,
    )
    pg_session.add_all([b1, b2])
    await pg_session.flush()

    # Duplicate batch_number within same company must fail
    async with pg_session.begin_nested():
        pg_session.add(
            Batch(
                company_id=c1.id,
                product_id=p1.id,
                batch_number="BATCH-001",
                quantity=10,
                manufacturing_date=date(2026, 1, 10),
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    # Non-positive batch quantity must fail
    async with pg_session.begin_nested():
        pg_session.add(
            Batch(
                company_id=c1.id,
                product_id=p1.id,
                batch_number="BATCH-ZERO",
                quantity=0,
                manufacturing_date=date(2026, 1, 10),
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    # Expiry date preceding manufacturing date must fail
    async with pg_session.begin_nested():
        pg_session.add(
            Batch(
                company_id=c1.id,
                product_id=p1.id,
                batch_number="BATCH-BAD-DATE",
                quantity=10,
                manufacturing_date=date(2026, 5, 10),
                expiry_date=date(2026, 5, 9),
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    u1 = ProductUnit(company_id=c1.id, batch_id=b1.id, unit_number=1)
    pg_session.add(u1)
    await pg_session.flush()

    # Duplicate unit_number within batch must fail
    async with pg_session.begin_nested():
        pg_session.add(ProductUnit(company_id=c1.id, batch_id=b1.id, unit_number=1))
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    # Verification code bound 1:1 to unit
    vc1 = VerificationCode(
        company_id=c1.id,
        unit_id=u1.id,
        token_hash=_sha256_bytes("token-1"),
        token_last4="0001",
    )
    pg_session.add(vc1)
    await pg_session.flush()

    async with pg_session.begin_nested():
        pg_session.add(
            VerificationCode(
                company_id=c1.id,
                unit_id=u1.id,
                token_hash=_sha256_bytes("token-2"),
                token_last4="0002",
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    await pg_session.rollback()


@pytest.mark.asyncio
async def test_composite_foreign_keys_block_cross_tenant_references(
    pg_session: AsyncSession,
) -> None:
    c1 = await _create_company(pg_session, "Tenant A", "tenant-a")
    c2 = await _create_company(pg_session, "Tenant B", "tenant-b")

    p_a = Product(company_id=c1.id, name="Product A", sku="A-1")
    pg_session.add(p_a)
    await pg_session.flush()

    b_a = Batch(
        company_id=c1.id,
        product_id=p_a.id,
        batch_number="B-A-1",
        quantity=10,
        manufacturing_date=date(2026, 2, 1),
    )
    pg_session.add(b_a)
    await pg_session.flush()

    u_a = ProductUnit(company_id=c1.id, batch_id=b_a.id, unit_number=1)
    pg_session.add(u_a)
    await pg_session.flush()

    # Company B batch referencing Company A product -> rejected
    async with pg_session.begin_nested():
        pg_session.add(
            Batch(
                company_id=c2.id,
                product_id=p_a.id,
                batch_number="B-CROSS",
                quantity=5,
                manufacturing_date=date(2026, 2, 1),
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    # Company B unit referencing Company A batch -> rejected
    async with pg_session.begin_nested():
        pg_session.add(
            ProductUnit(company_id=c2.id, batch_id=b_a.id, unit_number=1)
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    # Company B verification code referencing Company A unit -> rejected
    async with pg_session.begin_nested():
        pg_session.add(
            VerificationCode(
                company_id=c2.id,
                unit_id=u_a.id,
                token_hash=_sha256_bytes("cross-tenant-token"),
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    # VerificationLog with NULL company_id and non-NULL unit_id -> rejected
    async with pg_session.begin_nested():
        pg_session.add(
            VerificationLog(
                company_id=None,
                unit_id=u_a.id,
                result="unknown",
            )
        )
        with pytest.raises(IntegrityError):
            await pg_session.flush()

    await pg_session.rollback()


@pytest.mark.asyncio
async def test_rls_isolates_companies_under_non_superuser_role(
    pg_session: AsyncSession,
) -> None:
    c_a = await _create_company(pg_session, "RLS Company A", "rls-company-a")
    c_b = await _create_company(pg_session, "RLS Company B", "rls-company-b")

    p_a = Product(company_id=c_a.id, name="Prod A", sku="RLS-A")
    p_b = Product(company_id=c_b.id, name="Prod B", sku="RLS-B")
    pg_session.add_all([p_a, p_b])
    await pg_session.flush()

    b_a = Batch(
        company_id=c_a.id,
        product_id=p_a.id,
        batch_number="RLS-BA",
        quantity=10,
        manufacturing_date=date(2026, 3, 1),
    )
    b_b = Batch(
        company_id=c_b.id,
        product_id=p_b.id,
        batch_number="RLS-BB",
        quantity=10,
        manufacturing_date=date(2026, 3, 1),
    )
    pg_session.add_all([b_a, b_b])
    await pg_session.flush()

    u_a = ProductUnit(company_id=c_a.id, batch_id=b_a.id, unit_number=1)
    u_b = ProductUnit(company_id=c_b.id, batch_id=b_b.id, unit_number=1)
    pg_session.add_all([u_a, u_b])
    await pg_session.flush()

    vc_a = VerificationCode(
        company_id=c_a.id, unit_id=u_a.id, token_hash=_sha256_bytes("rls-a")
    )
    vc_b = VerificationCode(
        company_id=c_b.id, unit_id=u_b.id, token_hash=_sha256_bytes("rls-b")
    )
    pg_session.add_all([vc_a, vc_b])
    await pg_session.flush()

    pg_session.add_all(
        [
            VerificationLog(
                company_id=c_a.id,
                code_id=vc_a.id,
                unit_id=u_a.id,
                batch_id=b_a.id,
                result="valid",
            ),
            VerificationLog(
                company_id=c_b.id,
                code_id=vc_b.id,
                unit_id=u_b.id,
                batch_id=b_b.id,
                result="valid",
            ),
            VerificationLog(
                company_id=None,
                submitted_code_hash=_sha256_bytes("unknown-code"),
                result="unknown",
            ),
        ]
    )
    await pg_session.commit()

    # Verify RLS enforcement as a non-superuser NOBYPASSRLS role
    async with pg_session.begin():
        await pg_session.execute(text(f"SET LOCAL ROLE {RLS_TEST_ROLE};"))

        # 1. Fail-closed when app.current_company_id is unset
        unset_products = (await pg_session.execute(select(Product))).scalars().all()
        assert unset_products == []

        # 2. Scoped to Company A
        await set_tenant_context(pg_session, c_a.id)
        prods_a = (await pg_session.execute(select(Product))).scalars().all()
        batches_a = (await pg_session.execute(select(Batch))).scalars().all()
        units_a = (await pg_session.execute(select(ProductUnit))).scalars().all()
        codes_a = (await pg_session.execute(select(VerificationCode))).scalars().all()
        logs_a = (await pg_session.execute(select(VerificationLog))).scalars().all()

        assert [p.id for p in prods_a] == [p_a.id]
        assert [b.id for b in batches_a] == [b_a.id]
        assert [u.id for u in units_a] == [u_a.id]
        assert [vc.id for vc in codes_a] == [vc_a.id]
        assert len(logs_a) == 1 and logs_a[0].company_id == c_a.id

        # Attempting to insert a Product for Company B while scoped to Company A must fail RLS
        with pytest.raises(DBAPIError):
            async with pg_session.begin_nested():
                pg_session.add(
                    Product(
                        id=uuid.uuid4(),
                        company_id=c_b.id,
                        name="Unauthorized B",
                        sku="UNAUTH-B",
                    )
                )
                await pg_session.flush()

        # 3. Scoped to Company B
        await set_tenant_context(pg_session, c_b.id)
        prods_b = (await pg_session.execute(select(Product))).scalars().all()
        assert [p.id for p in prods_b] == [p_b.id]
