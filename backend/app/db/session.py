import uuid
from collections.abc import AsyncIterator
from functools import lru_cache

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings, get_settings


def create_engine_from_settings(settings: Settings) -> AsyncEngine:
    """Create a SQLAlchemy async engine configured for PostgreSQL + asyncpg."""
    return create_async_engine(
        settings.database_url,
        echo=settings.db_echo,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_pre_ping=True,
    )


@lru_cache(maxsize=1)
def get_engine() -> AsyncEngine:
    """Return the cached application async engine."""
    return create_engine_from_settings(get_settings())


@lru_cache(maxsize=1)
def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    """Return the cached async session factory."""
    return async_sessionmaker(
        bind=get_engine(),
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


async def get_db_session() -> AsyncIterator[AsyncSession]:
    """Yield an async database session for FastAPI request dependencies."""
    session_factory = get_sessionmaker()
    async with session_factory() as session:
        yield session


async def set_tenant_context(session: AsyncSession, company_id: uuid.UUID) -> None:
    """
    Bind the PostgreSQL RLS tenant context for the current transaction only.

    Uses parameterized `set_config(..., is_local => true)`, which is equivalent to
    `SET LOCAL app.current_company_id = '...'` and prevents SQL interpolation issues.
    """
    validated_id = uuid.UUID(str(company_id))
    await session.execute(
        text("SELECT set_config('app.current_company_id', :company_id, true)"),
        {"company_id": str(validated_id)},
    )
