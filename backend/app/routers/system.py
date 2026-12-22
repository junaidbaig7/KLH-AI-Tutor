from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import Course, Trace, User
from ..schemas import OfflineToggle
from ..services import ai_service, rag_service, voice_service
from ..services import offline_service as off
from ..utils.security import admin_user, current_user

router = APIRouter(prefix="/system", tags=["System"])
health = APIRouter(tags=["System"])


@router.get("/status")
def status(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {**ai_service.status(user.offline_mode, off.kill_switch(db)), "retrieval": "hybrid" if rag_service.embedder() else "keyword",
            "recorded_voice": voice_service.available(), "max_upload_mb": settings.max_upload_mb}


@router.post("/offline-mode")
def offline_mode(body: OfflineToggle, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.scope == "everyone":
        if user.role != "admin":
            raise HTTPException(403, "Only an administrator can switch cloud AI off for everyone.")
        off.set_kill_switch(db, body.enabled)
    else:
        user.offline_mode = body.enabled
        db.commit()
    return status(user, db)


@router.get("/traces")
def traces(user: User = Depends(admin_user), db: Session = Depends(get_db)):
    names = dict(db.execute(select(Course.id, Course.title)).all())
    rows = db.scalars(select(Trace).order_by(Trace.id.desc()).limit(50))
    cost = lambda i, o: round((i * settings.price_in_per_m + o * settings.price_out_per_m) / 1e6, 5)
    per = db.execute(select(Trace.course_id, func.count(), func.sum(Trace.tokens_in), func.sum(Trace.tokens_out), func.sum(Trace.audio_s)).group_by(Trace.course_id)).all()
    paid = dict((c, (i, o)) for c, i, o in db.execute(select(Trace.course_id, func.sum(Trace.tokens_in), func.sum(Trace.tokens_out)).where(Trace.mode == "online").group_by(Trace.course_id)))
    return {"requests": [{k: getattr(t, k) for k in ("id", "task", "provider", "model", "mode", "latency_ms", "tokens_in", "tokens_out", "audio_s", "error")}
                         | {"course": names.get(t.course_id, t.course_id), "at": t.created_at.isoformat() + "Z"} for t in rows],
            "courses": [{"course": names.get(c, c), "requests": n, "tokens_in": i or 0, "tokens_out": o or 0, "audio_s": round(a or 0), "cost_usd": cost(*paid.get(c, (0, 0)))} for c, n, i, o, a in per],
            "priced": bool(settings.price_in_per_m or settings.price_out_per_m)}


@health.get("/health")
def check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    g = ai_service.gemini
    return {"status": "ok", "services": {"api": "ok", "database": "ok", "retrieval": "hybrid" if rag_service.embedder() else "keyword",
                                         "local_model": ai_service.ollama.model or "not installed", "recorded_voice": "ok" if voice_service.available() else "browser only",
                                         "cloud_ai": "ok" if g.reachable() else "not configured" if not g.configured() else "unreachable"}}
