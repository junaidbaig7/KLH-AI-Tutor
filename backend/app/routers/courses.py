from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import SERVERLESS, UPLOADS, settings
from ..database import get_db
from ..models import Chunk, Course, Document, EvalQuestion, Lesson, StoredFile, User, uid
from ..schemas import CourseIn, EvalIn
from ..services import course_service, progress_service, rag_service
from ..services.documents import check_file
from ..utils import jobs
from ..utils.security import current_user, faculty_user, owned_course, owns, readable_course

router = APIRouter(prefix="/courses", tags=["Courses"])


def course_out(db: Session, c: Course, user: User, progress: dict | None = None) -> dict:
    return {"id": c.id, "title": c.title, "cluster": c.cluster, "description": c.description, "audience": c.audience, "notice": c.notice, "topics": c.topics or [],
            "icon": c.icon, "color": c.color, "status": c.status, "can_edit": owns(user, c),
            "documents": db.scalar(select(func.count()).select_from(Document).where(Document.course_id == c.id)),
            "progress": (progress or {}).get(c.id, {}).get("progress", 0), "started": c.id in (progress or {})}


def doc_out(d: Document) -> dict:
    return {k: getattr(d, k) for k in ("id", "filename", "size", "pages", "chunk_count", "flagged", "status", "error", "licence")}


@router.get("")
def list_courses(user: User = Depends(current_user), db: Session = Depends(get_db)):
    pr = {x["course_id"]: x for x in progress_service.report(db, user)["courses"]}
    return [course_out(db, c, user, pr) for c in db.scalars(select(Course).where(Course.status == "published").order_by(Course.created_at))]


@router.get("/{course_id}")
def get_course(course_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = readable_course(db, course_id, user)
    pr = {x["course_id"]: x for x in progress_service.report(db, user)["courses"]}
    q = select(Lesson).where(Lesson.course_id == c.id, Lesson.status.in_(("published", "draft"))).order_by(Lesson.created_at.desc())
    ls = [l for l in db.scalars(q) if l.status == "published" or l.created_by == user.id]
    return {**course_out(db, c, user, pr), "lessons": [lesson_card(l, user) for l in ls],
            "sources": [{"filename": d.filename, "pages": d.pages, "licence": d.licence} for d in db.scalars(select(Document).where(Document.course_id == c.id, Document.status == "ready"))]}


def lesson_card(l: Lesson, user: User) -> dict:
    return {"id": l.id, "title": l.title, "topic": l.topic, "level": l.level, "duration": l.duration, "status": l.status, "course_id": l.course_id, "error": l.error,
            "slides": len((l.data or {}).get("slides", [])), "mine": l.created_by == user.id, "mode": l.mode, "audio_status": l.audio_status, "created_at": l.created_at.isoformat() + "Z"}


@router.post("", status_code=201)
def create_course(body: CourseIn, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    n = db.scalar(select(func.count()).select_from(Course))
    c = Course(id=course_service.slug(db, body.title), owner_id=user.id, icon=course_service.icon_for(body.cluster), color=course_service.COLORS[n % 4], **body.model_dump())
    db.add(c)
    db.commit()
    return course_out(db, c, user)


@router.put("/{course_id}")
def update_course(course_id: str, body: CourseIn, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    c = owned_course(db, course_id, user)
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    c.icon = course_service.icon_for(c.cluster)
    db.commit()
    return course_out(db, c, user)


@router.get("/{course_id}/documents")
def documents(course_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    owned_course(db, course_id, user)
    return [doc_out(d) for d in db.scalars(select(Document).where(Document.course_id == course_id).order_by(Document.created_at))]


@router.post("/{course_id}/documents", status_code=201)
def upload(course_id: str, file: UploadFile = File(...), licence: str = Form("", max_length=120), user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    owned_course(db, course_id, user)
    limit = settings.max_upload_mb * 1024 * 1024
    data = file.file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, f"The file is larger than the {settings.max_upload_mb} MB limit.")
    name = (file.filename or "document").replace("\\", "/").split("/")[-1][-120:]
    try:
        ext = check_file(name, data)
    except ValueError as e:
        raise HTTPException(415, str(e))
    if db.scalar(select(Document).where(Document.course_id == course_id, Document.filename == name)):
        raise HTTPException(409, f"{name} is already in this course.")
    d = Document(id=uid(), course_id=course_id, filename=name, size=len(data), licence=licence, path="")
    folder = UPLOADS / course_id  # course_id comes from the database row; the stored name is random
    folder.mkdir(parents=True, exist_ok=True)
    f = folder / f"{d.id}{ext}"
    f.write_bytes(data)
    d.path = str(f)
    db.add(d)
    if SERVERLESS:
        db.add(StoredFile(path=d.path, data=data))
    db.commit()
    return doc_out(d)


@router.delete("/{course_id}/documents/{doc_id}", status_code=204)
def remove_document(course_id: str, doc_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    owned_course(db, course_id, user)
    d = db.get(Document, doc_id)
    if not d or d.course_id != course_id:
        raise HTTPException(404, "Document not found.")
    if d.path.startswith(str(UPLOADS)):  # files of folder-based packs stay on disk
        from pathlib import Path

        Path(d.path).unlink(missing_ok=True)
        if kept := db.get(StoredFile, d.path):
            db.delete(kept)
    db.delete(d)
    db.commit()
    rag_service.invalidate(course_id)


@router.post("/{course_id}/process", status_code=202)
def process(course_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    owned_course(db, course_id, user)
    docs = list(db.scalars(select(Document).where(Document.course_id == course_id)))
    if not docs:
        raise HTTPException(422, "Upload at least one document first.")
    todo = [d for d in docs if d.status in ("uploaded", "failed")] or docs
    for d in todo:
        d.status = "processing"
    db.commit()
    jobs.start(course_service.process_course, course_id, [d.id for d in todo])
    for d in docs:
        db.refresh(d)
    return [doc_out(d) for d in docs]


@router.get("/{course_id}/documents/{doc_id}/preview")
def preview(course_id: str, doc_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    owned_course(db, course_id, user)
    d = db.get(Document, doc_id)
    if not d or d.course_id != course_id:
        raise HTTPException(404, "Document not found.")
    rows = db.scalars(select(Chunk).where(Chunk.document_id == doc_id).order_by(Chunk.ord).limit(200))
    return {**doc_out(d), "chunks": [{"id": c.id, "page": c.page, "section": c.section, "heading": c.heading, "text": c.text} for c in rows]}


@router.post("/{course_id}/publish")
def publish(course_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    c = owned_course(db, course_id, user)
    if not db.scalar(select(func.count()).select_from(Chunk).where(Chunk.course_id == course_id)):
        raise HTTPException(422, "Process at least one document before publishing.")
    course_service.fill_topics(db, c)
    if not c.topics:
        raise HTTPException(422, "Add at least one topic before publishing.")
    c.status = "published"
    db.commit()
    return course_out(db, c, user)


@router.post("/{course_id}/unpublish")
def unpublish(course_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    c = owned_course(db, course_id, user)
    c.status = "draft"
    db.commit()
    return course_out(db, c, user)


@router.get("/{course_id}/evaluation")
def evaluation(course_id: str, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    return course_service.evaluate(db, owned_course(db, course_id, user))


@router.post("/{course_id}/evaluation", status_code=201)
def add_eval(course_id: str, body: EvalIn, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    c = owned_course(db, course_id, user)
    if not db.scalar(select(Document).where(Document.course_id == course_id, Document.filename == body.expected_file)):
        raise HTTPException(422, "Choose a document that belongs to this course.")
    db.add(EvalQuestion(course_id=course_id, **body.model_dump()))
    db.commit()
    return course_service.evaluate(db, c)


@router.delete("/{course_id}/evaluation/{qid}")
def del_eval(course_id: str, qid: int, user: User = Depends(faculty_user), db: Session = Depends(get_db)):
    c = owned_course(db, course_id, user)
    q = db.get(EvalQuestion, qid)
    if not q or q.course_id != course_id:
        raise HTTPException(404, "Question not found.")
    db.delete(q)
    db.commit()
    return course_service.evaluate(db, c)
