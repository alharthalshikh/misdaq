import uuid

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    LargeBinary,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, UUIDPrimaryKeyMixin


class VerificationLog(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Audit trail of verification attempts (valid, repeated, revoked, unknown, expired)."""

    __tablename__ = "verification_logs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["company_id", "code_id"],
            ["verification_codes.company_id", "verification_codes.id"],
            ondelete="RESTRICT",
            name="fk_verification_logs_company_code_verification_codes",
        ),
        ForeignKeyConstraint(
            ["company_id", "unit_id"],
            ["product_units.company_id", "product_units.id"],
            ondelete="RESTRICT",
            name="fk_verification_logs_company_unit_product_units",
        ),
        ForeignKeyConstraint(
            ["company_id", "batch_id"],
            ["batches.company_id", "batches.id"],
            ondelete="RESTRICT",
            name="fk_verification_logs_company_batch_batches",
        ),
        CheckConstraint(
            "(code_id IS NULL AND unit_id IS NULL AND batch_id IS NULL) "
            "OR company_id IS NOT NULL",
            name="company_required_for_refs",
        ),
        Index("ix_verification_logs_company_id", "company_id"),
        Index("ix_verification_logs_code_id", "code_id"),
        Index("ix_verification_logs_batch_id", "batch_id"),
        Index("ix_verification_logs_result", "result"),
        Index("ix_verification_logs_created_at", "created_at"),
    )

    company_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=True,
    )
    code_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    unit_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    batch_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    submitted_code_hash: Mapped[bytes | None] = mapped_column(
        LargeBinary,
        nullable=True,
    )
    result: Mapped[str] = mapped_column(String(30), nullable=False)
    ip_hash: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    user_agent: Mapped[str | None] = mapped_column(Text, nullable=True)

    company: Mapped["Company | None"] = relationship(
        back_populates="verification_logs",
        overlaps="verification_code,verification_logs",
    )
    verification_code: Mapped["VerificationCode | None"] = relationship(
        back_populates="verification_logs",
        foreign_keys="[VerificationLog.company_id, VerificationLog.code_id]",
        overlaps="company,verification_logs",
    )
