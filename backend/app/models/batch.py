import uuid
from datetime import date

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Batch(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Manufacturing production batch linked to a same-company product."""

    __tablename__ = "batches"
    __table_args__ = (
        UniqueConstraint(
            "company_id",
            "batch_number",
            name="uq_batches_company_id_batch_number",
        ),
        UniqueConstraint("company_id", "id", name="uq_batches_company_id_id"),
        ForeignKeyConstraint(
            ["company_id", "product_id"],
            ["products.company_id", "products.id"],
            ondelete="RESTRICT",
            name="fk_batches_company_product_products",
        ),
        ForeignKeyConstraint(
            ["company_id", "created_by"],
            ["users.company_id", "users.id"],
            ondelete="RESTRICT",
            name="fk_batches_company_created_by_users",
        ),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint(
            "expiry_date IS NULL OR expiry_date >= manufacturing_date",
            name="valid_dates",
        ),
        CheckConstraint(
            "status IN ('active', 'completed', 'revoked')",
            name="status_valid",
        ),
        Index("ix_batches_product_id", "product_id"),
        Index("ix_batches_status", "status"),
        Index("ix_batches_created_at", "created_at"),
    )

    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=False,
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
    )
    batch_number: Mapped[str] = mapped_column(String(100), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    manufacturing_date: Mapped[date] = mapped_column(Date, nullable=False)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="active",
        server_default=text("'active'"),
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )

    company: Mapped["Company"] = relationship(
        back_populates="batches",
        overlaps="batches,product",
    )
    product: Mapped["Product"] = relationship(
        back_populates="batches",
        foreign_keys="[Batch.company_id, Batch.product_id]",
        overlaps="company,batches",
    )
    creator: Mapped["User | None"] = relationship(
        foreign_keys="[Batch.company_id, Batch.created_by]",
        overlaps="company,batches,product",
    )
    units: Mapped[list["ProductUnit"]] = relationship(
        back_populates="batch",
        passive_deletes=True,
        overlaps="company,product_units",
    )
