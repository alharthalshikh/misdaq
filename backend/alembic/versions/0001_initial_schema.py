"""Initial BSHAR Phase 1 schema, composite tenant constraints, and RLS policies.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-11 00:00:00+00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0001_initial_schema"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TENANT_RLS_TABLES: tuple[str, ...] = (
    "users",
    "products",
    "batches",
    "product_units",
    "verification_codes",
    "verification_logs",
)


def upgrade() -> None:
    """Create all Phase 1 tables, indexes, composite foreign keys, and RLS policies."""
    op.create_table(
        "companies",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("slug", sa.String(length=100), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=True),
        sa.Column("phone", sa.String(length=30), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("logo_url", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'active'"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('active', 'suspended', 'pending')",
            name=op.f("ck_companies_status_valid"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_companies")),
        sa.UniqueConstraint("slug", name=op.f("uq_companies_slug")),
    )
    op.create_index(op.f("ix_companies_status"), "companies", ["status"], unique=False)
    op.create_index(
        op.f("ix_companies_created_at"), "companies", ["created_at"], unique=False
    )

    op.create_table(
        "users",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("full_name", sa.String(length=150), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=True),
        sa.Column(
            "role",
            sa.String(length=20),
            server_default=sa.text("'staff'"),
            nullable=False,
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "role IN ('owner', 'admin', 'manager', 'staff')",
            name=op.f("ck_users_role_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name=op.f("fk_users_company_id_companies"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
        sa.UniqueConstraint("company_id", "email", name="uq_users_company_id_email"),
        sa.UniqueConstraint("company_id", "id", name="uq_users_company_id_id"),
    )
    op.create_index(
        "ix_users_company_id_is_active",
        "users",
        ["company_id", "is_active"],
        unique=False,
    )
    op.create_index(op.f("ix_users_created_at"), "users", ["created_at"], unique=False)

    op.create_table(
        "products",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("sku", sa.String(length=100), nullable=False),
        sa.Column("category", sa.String(length=100), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'active'"),
            nullable=False,
        ),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('active', 'inactive')",
            name=op.f("ck_products_status_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name=op.f("fk_products_company_id_companies"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "created_by"],
            ["users.company_id", "users.id"],
            name="fk_products_company_created_by_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_products")),
        sa.UniqueConstraint("company_id", "id", name="uq_products_company_id_id"),
        sa.UniqueConstraint("company_id", "sku", name="uq_products_company_id_sku"),
    )
    op.create_index(op.f("ix_products_status"), "products", ["status"], unique=False)
    op.create_index(
        op.f("ix_products_created_at"), "products", ["created_at"], unique=False
    )

    op.create_table(
        "batches",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("product_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("batch_number", sa.String(length=100), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("manufacturing_date", sa.Date(), nullable=False),
        sa.Column("expiry_date", sa.Date(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'active'"),
            nullable=False,
        ),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("quantity > 0", name=op.f("ck_batches_quantity_positive")),
        sa.CheckConstraint(
            "expiry_date IS NULL OR expiry_date >= manufacturing_date",
            name=op.f("ck_batches_valid_dates"),
        ),
        sa.CheckConstraint(
            "status IN ('active', 'completed', 'revoked')",
            name=op.f("ck_batches_status_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name=op.f("fk_batches_company_id_companies"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "product_id"],
            ["products.company_id", "products.id"],
            name="fk_batches_company_product_products",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "created_by"],
            ["users.company_id", "users.id"],
            name="fk_batches_company_created_by_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_batches")),
        sa.UniqueConstraint(
            "company_id",
            "batch_number",
            name="uq_batches_company_id_batch_number",
        ),
        sa.UniqueConstraint("company_id", "id", name="uq_batches_company_id_id"),
    )
    op.create_index(
        op.f("ix_batches_product_id"), "batches", ["product_id"], unique=False
    )
    op.create_index(op.f("ix_batches_status"), "batches", ["status"], unique=False)
    op.create_index(
        op.f("ix_batches_created_at"), "batches", ["created_at"], unique=False
    )

    op.create_table(
        "product_units",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("batch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("unit_number", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "unit_number > 0",
            name=op.f("ck_product_units_unit_number_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name=op.f("fk_product_units_company_id_companies"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "batch_id"],
            ["batches.company_id", "batches.id"],
            name="fk_product_units_company_batch_batches",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_product_units")),
        sa.UniqueConstraint(
            "batch_id",
            "unit_number",
            name="uq_product_units_batch_id_unit_number",
        ),
        sa.UniqueConstraint("company_id", "id", name="uq_product_units_company_id_id"),
    )
    op.create_index(
        op.f("ix_product_units_created_at"),
        "product_units",
        ["created_at"],
        unique=False,
    )

    op.create_table(
        "verification_codes",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("unit_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("token_hash", sa.LargeBinary(), nullable=False),
        sa.Column("token_ciphertext", sa.LargeBinary(), nullable=True),
        sa.Column("key_version", sa.String(length=30), nullable=True),
        sa.Column("token_last4", sa.String(length=4), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'active'"),
            nullable=False,
        ),
        sa.Column("first_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "scan_count",
            sa.BigInteger(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('active', 'revoked')",
            name=op.f("ck_verification_codes_status_valid"),
        ),
        sa.CheckConstraint(
            "scan_count >= 0",
            name=op.f("ck_verification_codes_scan_count_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name=op.f("fk_verification_codes_company_id_companies"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "unit_id"],
            ["product_units.company_id", "product_units.id"],
            name="fk_verification_codes_company_unit_product_units",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_verification_codes")),
        sa.UniqueConstraint("unit_id", name="uq_verification_codes_unit_id"),
        sa.UniqueConstraint(
            "company_id",
            "token_hash",
            name="uq_verification_codes_company_id_token_hash",
        ),
        sa.UniqueConstraint(
            "company_id",
            "id",
            name="uq_verification_codes_company_id_id",
        ),
    )
    op.create_index(
        op.f("ix_verification_codes_token_hash"),
        "verification_codes",
        ["token_hash"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_codes_status"),
        "verification_codes",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_codes_created_at"),
        "verification_codes",
        ["created_at"],
        unique=False,
    )

    op.create_table(
        "verification_logs",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("code_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("unit_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("batch_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("submitted_code_hash", sa.LargeBinary(), nullable=True),
        sa.Column("result", sa.String(length=30), nullable=False),
        sa.Column("ip_hash", sa.LargeBinary(), nullable=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(code_id IS NULL AND unit_id IS NULL AND batch_id IS NULL) "
            "OR company_id IS NOT NULL",
            name=op.f("ck_verification_logs_company_required_for_refs"),
        ),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name=op.f("fk_verification_logs_company_id_companies"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "code_id"],
            ["verification_codes.company_id", "verification_codes.id"],
            name="fk_verification_logs_company_code_verification_codes",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "unit_id"],
            ["product_units.company_id", "product_units.id"],
            name="fk_verification_logs_company_unit_product_units",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["company_id", "batch_id"],
            ["batches.company_id", "batches.id"],
            name="fk_verification_logs_company_batch_batches",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_verification_logs")),
    )
    op.create_index(
        op.f("ix_verification_logs_company_id"),
        "verification_logs",
        ["company_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_logs_code_id"),
        "verification_logs",
        ["code_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_logs_batch_id"),
        "verification_logs",
        ["batch_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_logs_result"),
        "verification_logs",
        ["result"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_logs_created_at"),
        "verification_logs",
        ["created_at"],
        unique=False,
    )

    for table_name in TENANT_RLS_TABLES:
        op.execute(f"ALTER TABLE {table_name} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table_name} FORCE ROW LEVEL SECURITY;")
        op.execute(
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


def downgrade() -> None:
    """Drop RLS policies and all Phase 1 tables in reverse dependency order."""
    for table_name in reversed(TENANT_RLS_TABLES):
        op.execute(
            f"DROP POLICY IF EXISTS tenant_isolation_policy ON {table_name};"
        )
        op.execute(f"ALTER TABLE {table_name} NO FORCE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table_name} DISABLE ROW LEVEL SECURITY;")

    op.drop_index(op.f("ix_verification_logs_created_at"), table_name="verification_logs")
    op.drop_index(op.f("ix_verification_logs_result"), table_name="verification_logs")
    op.drop_index(op.f("ix_verification_logs_batch_id"), table_name="verification_logs")
    op.drop_index(op.f("ix_verification_logs_code_id"), table_name="verification_logs")
    op.drop_index(op.f("ix_verification_logs_company_id"), table_name="verification_logs")
    op.drop_table("verification_logs")

    op.drop_index(op.f("ix_verification_codes_created_at"), table_name="verification_codes")
    op.drop_index(op.f("ix_verification_codes_status"), table_name="verification_codes")
    op.drop_index(op.f("ix_verification_codes_token_hash"), table_name="verification_codes")
    op.drop_table("verification_codes")

    op.drop_index(op.f("ix_product_units_created_at"), table_name="product_units")
    op.drop_table("product_units")

    op.drop_index(op.f("ix_batches_created_at"), table_name="batches")
    op.drop_index(op.f("ix_batches_status"), table_name="batches")
    op.drop_index(op.f("ix_batches_product_id"), table_name="batches")
    op.drop_table("batches")

    op.drop_index(op.f("ix_products_created_at"), table_name="products")
    op.drop_index(op.f("ix_products_status"), table_name="products")
    op.drop_table("products")

    op.drop_index(op.f("ix_users_created_at"), table_name="users")
    op.drop_index("ix_users_company_id_is_active", table_name="users")
    op.drop_table("users")

    op.drop_index(op.f("ix_companies_created_at"), table_name="companies")
    op.drop_index(op.f("ix_companies_status"), table_name="companies")
    op.drop_table("companies")
