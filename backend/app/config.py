"""Central settings. Everything is read from backend/.env (never from the frontend or SQLite)."""
import hashlib
import hmac
import os
import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent
# On Vercel only /tmp can be written, it is wiped often, and nothing runs after a response has been sent
SERVERLESS = bool(os.environ.get("VERCEL"))
_DATA = "/tmp/klh" if SERVERLESS else "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    # Online AI
    gemini_api_key: str = ""
    gemini_model: str = "gemini-flash-latest"
    gemini_timeout_s: float = 60
    # Local AI (used only if Ollama is already installed and has a model)
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = ""  # empty = pick a suitable installed model
    ollama_timeout_s: float = 60
    ollama_lesson_budget_s: float = 75
    offline_mode: bool = False  # start with the cloud switched off for everyone
    # Retrieval
    embeddings: str = "auto"  # auto | off
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    # Auth
    jwt_secret: str = ""
    access_token_minutes: int = 15
    refresh_token_days: int = 7
    demo_mode: bool = True
    # Which one-click demo accounts exist. A public site only offers the student one unless this is set
    demo_roles: str = "student" if SERVERLESS else "student,faculty,admin"
    demo_password: str = "klh-demo-2026"
    faculty_signup_code: str = ""  # when set, registering as faculty needs this code
    # Storage
    database_url: str = ""  # postgresql://...; empty = the SQLite file below
    database_path: str = f"{_DATA}/database/klh_tutor.db"
    upload_dir: str = f"{_DATA}/uploads"
    generated_dir: str = f"{_DATA}/generated"
    models_dir: str = "data/models"
    courses_dir: str = "courses"
    max_upload_mb: int = 4 if SERVERLESS else 20  # Vercel refuses requests above 4.5 MB
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Voice clips
    tts_voice: str = "Rishi"
    tts_rate: int = 150
    # Cost estimate for the traces page (USD per 1M tokens; 0 = free tier)
    price_in_per_m: float = 0
    price_out_per_m: float = 0

    def path(self, value: str) -> Path:
        p = Path(value).expanduser()
        return p if p.is_absolute() else ROOT_DIR / p


settings = Settings()
DEMO_ROLES = [r for r in ("student", "faculty", "admin") if settings.demo_mode and r in settings.demo_roles.replace(" ", "").split(",")]

DB_FILE = settings.path(settings.database_path)
UPLOADS = settings.path(settings.upload_dir)
GENERATED = settings.path(settings.generated_dir)
MODELS = settings.path(settings.models_dir)
COURSES = settings.path(settings.courses_dir)
BUNDLED_MODEL = MODELS / "bundled"  # a plain copy made by scripts/vercel_build.py
for _d in (DB_FILE.parent, UPLOADS, GENERATED, *(() if SERVERLESS else (MODELS, COURSES))):
    _d.mkdir(parents=True, exist_ok=True)


def jwt_secret() -> str:
    """Use JWT_SECRET from .env, or create a private random one on first start."""
    if settings.jwt_secret and not settings.jwt_secret.startswith("change-me"):
        return settings.jwt_secret
    if settings.database_url:  # every server instance must agree, so derive it from the one secret they share
        return hmac.new(settings.database_url.encode(), b"klh-tutor-jwt", hashlib.sha256).hexdigest()
    f = DB_FILE.parent / ".jwt_secret"
    if not f.exists():
        f.write_text(secrets.token_urlsafe(48))
        f.chmod(0o600)
    return f.read_text().strip()
