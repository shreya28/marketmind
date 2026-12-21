"""Typed application settings loaded from environment variables (.env in development)."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(str(ROOT_ENV), ".env"), extra="ignore")

    app_name: str = "MarketMind Intelligence"
    environment: str = "development"
    database_url: str = Field(..., description="SQLAlchemy URL, postgresql+psycopg://...")
    test_database_url: str | None = None
    db_pool_size: int = 10
    db_max_overflow: int = 10

    jwt_secret: str = Field(..., min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 60 * 8
    cookie_name: str = "mm_session"
    cookie_secure: bool = False
    cors_origins: str = "http://localhost:3030"

    bootstrap_admin_email: str | None = None
    bootstrap_admin_password: str | None = None

    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_chat_model: str = "granite4.1:3b"
    ollama_embed_model: str = "nomic-embed-text:v1.5"
    ollama_timeout_s: float = 90.0

    external_llm_base_url: str | None = None
    external_llm_api_key: str | None = None
    external_llm_model: str | None = None

    enable_scheduler: bool = False
    storage_dir: Path = Path("./storage")
    max_upload_mb: int = 20

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
