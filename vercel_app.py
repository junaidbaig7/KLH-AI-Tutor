"""Entry point for Vercel only. Everywhere else the app starts with scripts/start.sh."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "backend"))

from app.main import app  # noqa: E402, F401
