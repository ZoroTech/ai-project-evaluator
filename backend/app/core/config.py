"""Environment configuration. PostgreSQL only — no SQLite, no Docker.

The app refuses to start without DATABASE_URL, and refuses SQLite URLs,
instead of silently opening a local file that looks like the real database.
"""
import os
from pathlib import Path
from dotenv import load_dotenv

# Load backend/.env automatically
load_dotenv(Path(__file__).resolve().parents[2] / ".env")
ENV = os.getenv("ENV", "development").lower()

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
if not DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL is not set. Point it at Supabase PostgreSQL, e.g. "
        "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres"
    )
if DATABASE_URL.startswith("sqlite"):
    raise RuntimeError("SQLite is not supported. Set DATABASE_URL to Supabase PostgreSQL.")

SECRET_KEY = os.getenv("SECRET_KEY", "")
if ENV == "production" and (not SECRET_KEY or SECRET_KEY == "dev-only-secret-change-me"):
    raise RuntimeError("SECRET_KEY must be set to a real random value in production.")
if not SECRET_KEY:
    SECRET_KEY = "dev-only-secret-change-me"

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))

INSTITUTIONAL_EMAIL_DOMAIN = os.getenv("INSTITUTIONAL_EMAIL_DOMAIN", "@pvppcoe.ac.in")
ADMIN_EMAILS = {
    e.strip().lower()
    for e in os.getenv("ADMIN_EMAILS", "admin@pvppcoe.ac.in").split(",")
    if e.strip()
}
COORDINATOR_EMAILS = {
    e.strip().lower()
    for e in os.getenv("COORDINATOR_EMAILS", "").split(",")
    if e.strip()
}

# Students submit up to 3 project proposals initially; the mentor approves
# one and rejects the rest, so milestones and uploads focus on that one.
MAX_ACTIVE_PROJECTS_PER_STUDENT = int(os.getenv("MAX_ACTIVE_PROJECTS_PER_STUDENT", "3"))
MAX_TEAM_SIZE = int(os.getenv("MAX_TEAM_SIZE", "4"))
SEMESTER_WEEKS = int(os.getenv("SEMESTER_WEEKS", "14"))

FRONTEND_ORIGINS = [
    o.strip()
    for o in os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
]
FRONTEND_BASE_URL = os.getenv("FRONTEND_BASE_URL", "http://localhost:5173")
BACKEND_BASE_URL = os.getenv("BACKEND_BASE_URL", "http://localhost:8000")

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
GOOGLE_REDIRECT_URI = os.getenv("GOOGLE_REDIRECT_URI", f"{BACKEND_BASE_URL}/auth/google/callback")

SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "")
SUPABASE_BUCKET = os.getenv("SUPABASE_BUCKET", "project-uploads")

AI_PROVIDER = os.getenv("AI_PROVIDER", "none").lower()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
EMBEDDING_DIM = int(os.getenv("EMBEDDING_DIM", "1536"))

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USER or "no-reply@example.com")
ALLOW_DEV_EMAIL_PRINT = os.getenv("ALLOW_DEV_EMAIL_PRINT", "false").lower() == "true"

MAX_UPLOAD_ZIP_MB = int(os.getenv("MAX_UPLOAD_ZIP_MB", "50"))
MAX_UNCOMPRESSED_MB = int(os.getenv("MAX_UNCOMPRESSED_MB", "200"))
MAX_UPLOAD_FILE_COUNT = int(os.getenv("MAX_UPLOAD_FILE_COUNT", "5000"))
