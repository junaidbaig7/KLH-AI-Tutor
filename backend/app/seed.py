"""First-start data: demo accounts, course packs found in courses/, and one published lesson per pack."""
import logging
from datetime import timedelta

from sqlalchemy import select

from .config import DEMO_ROLES, SERVERLESS, settings
from .database import SessionLocal
from .models import Course, Lesson, User, now
from .services import course_service, lesson_service
from .services.ai_service import Meta
from .utils.security import hash_password

log = logging.getLogger("klh.seed")
DEMO = {"student": ("Demo Student", "student@klh.demo"), "faculty": ("Demo Faculty", "faculty@klh.demo"), "admin": ("Demo Admin", "admin@klh.demo")}


def run():
    with SessionLocal() as db:
        if settings.demo_mode:
            for role in DEMO_ROLES:
                name, email = DEMO[role]
                if not db.scalar(select(User).where(User.email == email)):
                    db.add(User(name=name, email=email, role=role, password_hash=hash_password(settings.demo_password)))
            db.commit()
        owner = db.scalar(select(User).where(User.email == DEMO["faculty"][1])) or db.scalar(select(User).where(User.role.in_(("faculty", "admin"))))
        before = {c for c in db.scalars(select(Course.id))}
        res = course_service.scan_packs(db, owner)
        for e in res["errors"]:
            log.error("Course pack not loaded: %s", e)
        for c in db.scalars(select(Course).where(Course.id.not_in(before))):
            if not c.topics:
                continue
            try:
                chunks = lesson_service.topic_chunks(db, c, c.topics[0])
                data, _ = lesson_service.build_local(c, c.topics[0], "beginner", 5, chunks)
                m = Meta()
                db.add(Lesson(course_id=c.id, topic=c.topics[0], level="beginner", duration=5, title=data.lesson_title, data=data.model_dump(), status="published",
                              progress=100, stage="Ready", provider=m.provider, model=m.name, mode=m.mode, created_by=owner.id if owner else None))
                db.commit()
            except lesson_service.InsufficientMaterial as e:
                log.warning("No example lesson for %s: %s", c.id, e)
        # A restart can interrupt a build; never leave a page waiting for it.
        # With several server instances, a recent build may still be running in another one
        old = now() - timedelta(minutes=10) if SERVERLESS else now()
        for l in db.scalars(select(Lesson).where(Lesson.status == "generating", Lesson.created_at <= old)):
            l.status, l.error = "failed", "The server restarted while this lesson was being built. Please generate it again."
        for l in db.scalars(select(Lesson).where(Lesson.audio_status == "recording")):
            l.audio_status = "failed"
        db.commit()
