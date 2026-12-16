from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded and validated from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = Field(default="BSHAR API", min_length=1)
    app_env: Literal["development", "staging", "production", "test"] = "development"
    debug: bool = False

    database_url: str = Field(..., min_length=1)
    migration_database_url: str | None = None
    test_database_url: str | None = None

    secret_key: str = Field(..., min_length=1)

    db_pool_size: int = Field(default=5, ge=1, le=100)
    db_max_overflow: int = Field(default=10, ge=0, le=100)
    db_echo: bool = False

    @field_validator("database_url", "migration_database_url", "test_database_url")
    @classmethod
    def validate_async_postgres_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not value.startswith("postgresql+asyncpg://"):
            raise ValueError(
                "Database URL must use the postgresql+asyncpg:// driver scheme."
            )
        return value

    @field_validator("secret_key")
    @classmethod
    def validate_secret_key(cls, value: str, info) -> str:
        app_env = info.data.get("app_env", "development")
        if app_env in {"staging", "production"} and (
            value == "CHANGE_ME" or len(value) < 32
        ):
            raise ValueError(
                "SECRET_KEY must be a strong random secret (>= 32 chars) in staging/production."
            )
        return value

    @property
    def effective_migration_url(self) -> str:
        return self.migration_database_url or self.database_url


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached validated application settings."""
    return Settings()
