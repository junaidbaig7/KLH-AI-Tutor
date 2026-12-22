"""Kill switch, per-user offline preference and request tracing."""
from sqlalchemy.orm import Session

from ..config import settings
from ..database import SessionLocal
from ..models import Setting, Trace, User
from .ai_service import Meta


def kill_switch(db: Session) -> bool:
    row = db.get(Setting, "kill_switch")
    return row.value == "on" if row else settings.offline_mode


def set_kill_switch(db: Session, on: bool):
    db.merge(Setting(key="kill_switch", value="on" if on else "off"))
    db.commit()


def is_offline(db: Session, user: User) -> bool:
    return user.offline_mode or kill_switch(db)


def trace(user_id: str | None, course_id: str, task: str, meta: Meta | None = None, *, error: str = "", audio_s: float = 0):
    m = meta or Meta()
    with SessionLocal() as db:
        db.add(Trace(user_id=user_id, course_id=course_id, task=task, provider=m.provider, model=m.name, mode=m.mode,
                     audio_s=audio_s, error=(error or m.note)[:300], **m.metrics()))
        db.commit()


def envelope(course, task: str, modality: str, result: dict, sources: list, meta: Meta, error=None) -> dict:
    """The common response shape used by every AI module."""
    return {"course_id": course.id, "task": task, "modality": modality, "result": result, "sources": sources,
            "notice": course.notice or None, "model": meta.model(), "metrics": meta.metrics(), "error": error}
