"""Typed application settings loaded from environment variables (.env in development)."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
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

    # One-click "Try the demo" sign-in: a shared, view-only account that needs no password. Off by default, because
    # everyone who can open the site can then read what is saved in it.
    demo_login_enabled: bool = False

    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_chat_model: str = "granite4.1:3b"
    ollama_embed_model: str = "nomic-embed-text:v1.5"
    ollama_timeout_s: float = 90.0

    external_llm_base_url: str | None = None
    external_llm_api_key: str | None = None
    external_llm_model: str | None = None

    # Scout, the in-app guide. Providers are tried in SCOUT_PROVIDER_ORDER (comma-separated: ollama, groq, gemini).
    # Cloud keys are optional and only ever read on the server. See docs/SCOUT.md.
    scout_enabled: bool = True
    scout_provider_order: str = "ollama"
    scout_first_token_timeout_s: float = 10.0
    groq_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_reasoning_effort: str = "low"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-flash-lite-latest"
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai"

    enable_scheduler: bool = False
    storage_dir: Path = Path("./storage")
    max_upload_mb: int = 20

    @field_validator(
        "demo_login_enabled",
        "scout_enabled",
        "scout_provider_order",
        "scout_first_token_timeout_s",
        "groq_model",
        "groq_base_url",
        "groq_reasoning_effort",
        "gemini_model",
        "gemini_base_url",
        mode="before",
    )
    @classmethod
    def _blank_means_default(cls, v, info):
        # .env.example ships these empty; an empty value keeps the default instead of failing to parse.
        if isinstance(v, str) and not v.strip():
            return cls.model_fields[info.field_name].default
        return v

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
