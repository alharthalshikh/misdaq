import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Product(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Registered product catalog item owned by a company."""

    __tablename__ = "products"
    __table_args__ = (
        UniqueConstraint("company_id", "sku", name="uq_products_company_id_sku"),
        UniqueConstraint("company_id", "id", name="uq_products_company_id_id"),
        ForeignKeyConstraint(
            ["company_id", "created_by"],
            ["users.company_id", "users.id"],
            ondelete="RESTRICT",
            name="fk_products_company_created_by_users",
        ),
        CheckConstraint("status IN ('active', 'inactive')", name="status_valid"),
        Index("ix_products_status", "status"),
        Index("ix_products_created_at", "created_at"),
    )

    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    sku: Mapped[str] = mapped_column(String(100), nullable=False)
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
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
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    company: Mapped["Company"] = relationship(back_populates="products")
    creator: Mapped["User | None"] = relationship(
        foreign_keys="[Product.company_id, Product.created_by]",
        overlaps="company,products",
    )
    batches: Mapped[list["Batch"]] = relationship(
        back_populates="product",
        passive_deletes=True,
        overlaps="company,batches",
    )
