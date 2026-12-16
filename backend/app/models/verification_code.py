import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    LargeBinary,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, UUIDPrimaryKeyMixin


class VerificationCode(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Hashed/encrypted verification code metadata bound 1:1 to a product unit."""

    __tablename__ = "verification_codes"
    __table_args__ = (
        UniqueConstraint("unit_id", name="uq_verification_codes_unit_id"),
        UniqueConstraint(
            "company_id",
            "token_hash",
            name="uq_verification_codes_company_id_token_hash",
        ),
        UniqueConstraint(
            "company_id",
            "id",
            name="uq_verification_codes_company_id_id",
        ),
        ForeignKeyConstraint(
            ["company_id", "unit_id"],
            ["product_units.company_id", "product_units.id"],
            ondelete="RESTRICT",
            name="fk_verification_codes_company_unit_product_units",
        ),
        CheckConstraint("status IN ('active', 'revoked')", name="status_valid"),
        CheckConstraint("scan_count >= 0", name="scan_count_non_negative"),
        Index("ix_verification_codes_token_hash", "token_hash"),
        Index("ix_verification_codes_status", "status"),
        Index("ix_verification_codes_created_at", "created_at"),
    )

    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=False,
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
    )
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    token_ciphertext: Mapped[bytes | None] = mapped_column(
        LargeBinary,
        nullable=True,
    )
    key_version: Mapped[str | None] = mapped_column(String(30), nullable=True)
    token_last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="active",
        server_default=text("'active'"),
    )
    first_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    scan_count: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=0,
        server_default=text("0"),
    )

    company: Mapped["Company"] = relationship(
        back_populates="verification_codes",
        overlaps="unit,verification_code",
    )
    unit: Mapped["ProductUnit"] = relationship(
        back_populates="verification_code",
        foreign_keys="[VerificationCode.company_id, VerificationCode.unit_id]",
        overlaps="company,verification_codes",
    )
    verification_logs: Mapped[list["VerificationLog"]] = relationship(
        back_populates="verification_code",
        passive_deletes=True,
        overlaps="company,verification_logs",
    )
