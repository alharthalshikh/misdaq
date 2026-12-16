from sqlalchemy import CheckConstraint, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Company(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Tenant organization (manufacturer / brand owner)."""

    __tablename__ = "companies"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'suspended', 'pending')",
            name="status_valid",
        ),
        Index("ix_companies_status", "status"),
        Index("ix_companies_created_at", "created_at"),
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(30), nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="active",
        server_default=text("'active'"),
    )

    users: Mapped[list["User"]] = relationship(
        back_populates="company",
        passive_deletes=True,
    )
    products: Mapped[list["Product"]] = relationship(
        back_populates="company",
        passive_deletes=True,
    )
    batches: Mapped[list["Batch"]] = relationship(
        back_populates="company",
        passive_deletes=True,
        overlaps="product,batches",
    )
    product_units: Mapped[list["ProductUnit"]] = relationship(
        back_populates="company",
        passive_deletes=True,
        overlaps="batch,units",
    )
    verification_codes: Mapped[list["VerificationCode"]] = relationship(
        back_populates="company",
        passive_deletes=True,
        overlaps="unit,verification_code",
    )
    verification_logs: Mapped[list["VerificationLog"]] = relationship(
        back_populates="company",
        passive_deletes=True,
        overlaps="verification_code,verification_logs,unit,batch",
    )
