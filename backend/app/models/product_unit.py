import uuid

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, UUIDPrimaryKeyMixin


class ProductUnit(UUIDPrimaryKeyMixin, CreatedAtMixin, Base):
    """Individual serialized unit belonging to a production batch and company."""

    __tablename__ = "product_units"
    __table_args__ = (
        UniqueConstraint(
            "batch_id",
            "unit_number",
            name="uq_product_units_batch_id_unit_number",
        ),
        UniqueConstraint("company_id", "id", name="uq_product_units_company_id_id"),
        ForeignKeyConstraint(
            ["company_id", "batch_id"],
            ["batches.company_id", "batches.id"],
            ondelete="RESTRICT",
            name="fk_product_units_company_batch_batches",
        ),
        CheckConstraint("unit_number > 0", name="unit_number_positive"),
        Index("ix_product_units_created_at", "created_at"),
    )

    company_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=False,
    )
    batch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
    )
    unit_number: Mapped[int] = mapped_column(Integer, nullable=False)

    company: Mapped["Company"] = relationship(
        back_populates="product_units",
        overlaps="batch,units",
    )
    batch: Mapped["Batch"] = relationship(
        back_populates="units",
        foreign_keys="[ProductUnit.company_id, ProductUnit.batch_id]",
        overlaps="company,product_units",
    )
    verification_code: Mapped["VerificationCode | None"] = relationship(
        back_populates="unit",
        uselist=False,
        passive_deletes=True,
        overlaps="company,verification_codes",
    )
