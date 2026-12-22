import re

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, Response
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as lite_insert
from sqlalchemy.orm import Session

from ..config import GENERATED
from ..database import POSTGRES, get_db
from ..models import Course, Lesson, LessonProgress, User
from ..schemas import CheckAnswers, GenerateLesson, LessonEdit, Position
from ..services import lesson_service, ppt_service, progress_service, quiz_service, voice_service
from ..services import offline_service as off
from ..services.ai_service import Meta
from ..utils import jobs
from ..utils.security import current_user, faculty_user, owned_course, owns, readable_course
from .courses import lesson_card

insert = pg_insert if POSTGRES else lite_insert
router = APIRouter(prefix="/lessons", tags=["Lessons"])


def load(db: Session, lesson_id: str, user: User) -> tuple[Lesson, Course]:
    l = db.get(Lesson, lesson_id)
    if not l:
        raise HTTPException(404, "Lesson not found.")
    c = readable_course(db, l.course_id, user)
    if l.status != "published" and l.created_by != user.id and not owns(user, c):
        raise HTTPException(403, "This lesson is not published.")
    return l, c


def ready(l: Lesson):
    if l.status not in ("draft", "published"):
        raise HTTPException(409, "This lesson is not ready yet.")


@router.get("")
def my_lessons(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Lessons this user can continue, most recent first."""
    rows = db.execute(select(Lesson, LessonProgress, Course).join(LessonProgress, LessonProgress.lesson_id == Lesson.id).join(Course, Course.id == Lesson.course_id)
                      .where(LessonProgress.user_id == user.id, Lesson.status.in_(("draft", "published"))).order_by(LessonProgress.updated_at.desc()).limit(12)).all()
    return [{**lesson_card(l, user), "course": c.title, "color": c.color, "icon": c.icon, "slide": p.slide, "completed": p.completed, "check_score": p.check_score}
            for l, p, c in rows if c.status == "published" or owns(user, c)]


@router.post("/generate", status_code=202)
def generate(body: GenerateLesson, user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = readable_course(db, body.course_id, user)
    lesson_service.topic_chunks(db, c, body.topic)  # refuse uncovered topics before starting a build
    l = lesson_service.start(db, c, user, body.topic, body.level, body.duration)
    return lesson_service.lesson_out(db, l, c, user)


@router.get("/{lesson_id}")
def get_lesson(lesson_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    l, c = load(db, lesson_id, user)
    return {**lesson_service.lesson_out(db, l, c, user), "can_edit": owns(user, c)}


@router.post("/{lesson_id}/position")
def position(lesson_id: str, body: Position, user: User = Depends(current_user), db: Session = Depends(get_db)):
    l, c = load(db, lesson_id, user)
    ready(l)
    key = (user.id, l.id)
    p = db.get(LessonProgress, key)
    if not p:
        # Two calls can arrive together when a lesson opens, so let the database decide which one creates the row
        made = db.execute(insert(LessonProgress).values(user_id=user.id, lesson_id=l.id).on_conflict_do_nothing()).rowcount
        db.commit()
        p = db.get(LessonProgress, key)
    else:
        made = 0
    if made:
        progress_service.add(db, user.id, c.id, "lesson_started", l.topic, detail=f"{l.level} lesson")
    p.slide, p.segment = min(body.slide, len(l.data["slides"]) - 1), body.segment
    db.commit()
    return {"ok": True}


@router.post("/{lesson_id}/check")
def check(lesson_id: str, body: CheckAnswers, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The closing check: score three answers, complete the lesson, suggest what is next."""
    l, c = load(db, lesson_id, user)
    ready(l)
    meta, results, sources = Meta(), [], []
    offline = off.is_offline(db, user)
    for q, a in zip(l.data["check_questions"], body.answers):
        ids = [q["source"]["chunk_id"]] if q.get("source") else None
        r, s = quiz_service.score_answer(db, c, q["question"], a, offline, meta, ids)
        if r["score"] is None:
            r, s = {**quiz_service.rubric(q["question"], a, []), "score": 0}, []
        results.append({"question": q["question"], "answer": a, "model_answer": q["model_answer"], **r, "source": q.get("source")})
        sources += s
    score = round(sum(r["score"] for r in results) * 10 / 3)
    p = db.get(LessonProgress, (user.id, l.id)) or LessonProgress(user_id=user.id, lesson_id=l.id)
    first = not p.completed
    p.completed, p.check_score, p.slide, p.segment = True, score, 0, 0
    db.add(p)
    db.commit()
    progress_service.add(db, user.id, c.id, "check", l.topic, score, "Closing check")
    if first:
        progress_service.add(db, user.id, c.id, "lesson_completed", l.topic, detail=l.title)
    nxt = next((x["next_steps"] for x in progress_service.report(db, user)["courses"] if x["course_id"] == c.id), [])
    off.trace(user.id, c.id, "score_check", meta)
    return off.envelope(c, "score_check", "text", {"score": score, "results": results, "next_steps": nxt}, sources, meta)


@router.get("/{lesson_id}/pptx")
def pptx(lesson_id: str, theme: str = "light", user: User = Depends(current_user), db: Session = Depends(get_db)):
    l, c = load(db, lesson_id, user)
    ready(l)
    data = ppt_service.build(l.data, c, l.topic, l.level, theme if theme in ppt_service.THEMES else "light")
    (lesson_service.lesson_dir(l.id) / "lesson.pptx").write_bytes(data)
    name = re.sub(r"[^A-Za-z0-9]+", "-", f"{c.title} {l.topic}").strip("-")[:80]
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": f'attachment; filename="{name}.pptx"'})


@router.post("/{lesson_id}/audio", status_code=202)
def record(lesson_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    l, c = load(db, lesson_id, user)
    ready(l)
    if not voice_service.available():
        raise HTTPException(501, "Recorded voice needs macOS. The browser voice still works.")
    if l.audio_status != "recording":
        l.audio_status = "recording"
        db.commit()
        jobs.start(voice_service.record_lesson, l.id, user.id)
    return {"audio_status": "recording"}


@router.get("/{lesson_id}/audio/{name}")
def audio(lesson_id: str, name: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    l, _ = load(db, lesson_id, user)
    f = GENERATED / l.id / "audio" / name
    if not re.fullmatch(r"s\d+-\w+-[0-9a-f]{16}\.m4a", name) or not f.exists():
        raise HTTPException(404, "Clip not found.")
    return FileResponse(f, media_type="audio/mp4")


@router.post("/{lesson_id}/save")
@router.put("/{lesson_id}")
def save(lesson_id: str, body: LessonEdit, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    return save_edit(lesson_id, body, user, db)


def save_edit(lesson_id: str, body: LessonEdit, user: User, db: Session):
    l = db.get(Lesson, lesson_id)
    if not l:
        raise HTTPException(404, "Lesson not found.")
    c = owned_course(db, l.course_id, user)
    ready(l)
    data = {**l.data, "lesson_title": body.title}
    if len(body.slides) != len(data["slides"]):
        raise HTTPException(422, "The number of slides cannot change here.")
    new = []
    for old, e in zip(data["slides"], body.slides):
        s = {**old, **e.model_dump()}
        for i, b in enumerate(s["bullets"]):  # citations are kept from the original, never taken from the client
            b["source"] = old["bullets"][i]["source"] if i < len(old["bullets"]) else None
            b["column"] = old["bullets"][i]["column"] if i < len(old["bullets"]) else (1 if old["columns"] else None)
        new.append(s)
    data["slides"] = new
    l.data, l.title = data, body.title
    if l.audio_status == "ready":
        l.audio_status = "none"  # changed lines lost their clip; unchanged clips are reused when recording again
    db.commit()
    return {**lesson_service.lesson_out(db, l, c, user), "can_edit": True}


@router.post("/{lesson_id}/publish")
def publish(lesson_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    l = db.get(Lesson, lesson_id)
    if not l:
        raise HTTPException(404, "Lesson not found.")
    c = owned_course(db, l.course_id, user)
    ready(l)
    l.status = "published" if l.status == "draft" else "draft"
    db.commit()
    return {**lesson_service.lesson_out(db, l, c, user), "can_edit": True}
