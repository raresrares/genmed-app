"""Application configuration loaded from environment variables (.env supported)."""
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[1]
SPRINTS_ROOT = BACKEND_ROOT.parent
DEFAULT_RAG = SPRINTS_ROOT.parent / "residency-synth-rag" / "export"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(BACKEND_ROOT / ".env"), env_file_encoding="utf-8", extra="ignore")

    app_name: str = "genMed API"
    app_version: str = "2.0.0"
    env: str = "development"  # development | staging | production

    # Database & Redis (Postgres in prod on narsil; SQLite fallback for local dev/tests)
    database_url: str = f"sqlite:///{BACKEND_ROOT / 'genmed_dev.db'}"
    redis_url: str = ""  # e.g. redis://redis:6379/0 (empty -> in-memory fallback for local dev/tests)

    # Security & Auth
    jwt_secret: str = "dev-only-change-me-in-production-32bytes!"
    jwt_access_minutes: int = 30
    jwt_refresh_days: int = 90
    cookie_secure: bool = False  # True in production (HTTPS behind Caddy)
    trust_proxy: bool = False    # True behind Caddy / Cloudflare
    cors_origins: str = "http://localhost:8790,http://127.0.0.1:8790,https://genmed.ro,https://app.genmed.ro"
    rate_auth_per_min: int = 12
    rate_writes_per_min: int = 120

    # Static Web PWA & Content v2 paths
    web_dir: str = str(SPRINTS_ROOT / "web")
    content_dir: str = str(SPRINTS_ROOT / "content-v2")
    page_map_path: str = str(SPRINTS_ROOT / "factory" / "book_page_map.json")
    rag_data_dir: str = str(DEFAULT_RAG)

    # Production LLM (OpenAI-compatible vLLM on fep.grid.pub.ro via SSH tunnel, with automatic cloud fallback)
    llm_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""
    llm_timeout_seconds: int = 120
    llm_fallback_url: str = ""
    llm_fallback_api_key: str = ""
    llm_fallback_model: str = ""

    # Entitlement quotas, anti-scraping paywall & Countdown Season Pass pricing
    enforce_content_paywall: bool = False
    free_preview_chapters: str = "c0,c13"
    exam_date: str = "2027-11-14"
    monthly_price_ron: int = 59
    season_min_ron: int = 129
    season_max_ron: int = 449
    season_per_day_ron: float = 1.6
    free_ai_daily_limit: int = 5
    pro_ai_daily_limit: int = 80
    free_questions_daily_limit: int = 60

    # Billing & Romanian e-Factura webhooks
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    revenuecat_webhook_secret: str = ""
    oblio_email: str = ""
    oblio_secret: str = ""
    oblio_cif: str = ""
    public_base_url: str = "https://genmed.ro"

    # Transactional email (password reset)
    resend_api_key: str = ""
    email_from: str = "genMed <noreply@genmed.ro>"


settings = Settings()
