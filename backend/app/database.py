import re
from contextlib import contextmanager

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import DB_FILE, SERVERLESS, settings

POSTGRES = bool(settings.database_url)
if POSTGRES:
    # Hosted Postgres sits behind a pooler, so prepared statements are off and idle connections are checked before use
    engine = create_engine(re.sub(r"^postgres(ql)?(\+\w+)?://", "postgresql+psycopg://", settings.database_url),
                           pool_size=3, max_overflow=4, pool_pre_ping=True, pool_recycle=240, connect_args={"prepare_threshold": None})
else:
    engine = create_engine(f"sqlite:///{DB_FILE}", connect_args={"check_same_thread": False, "timeout": 30})

    @event.listens_for(engine, "connect")
    def _pragmas(conn, _):
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()


SessionLocal = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    with SessionLocal() as db:
        yield db


@contextmanager
def start_lock():
    """Several server instances can start at once; only one may create tables and load the course packs."""
    if not POSTGRES:
        yield
        return
    with engine.begin() as c:
        c.execute(text("SELECT pg_advisory_xact_lock(5251)"))
        yield


def init_db():
    from . import models  # noqa: F401

    if SERVERLESS and not POSTGRES:
        raise RuntimeError("DATABASE_URL is not set. Connect a Postgres database to this project: files on Vercel are temporary, so accounts and progress would be lost.")
    Base.metadata.create_all(engine)
