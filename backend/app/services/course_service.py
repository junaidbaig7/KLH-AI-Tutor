"""Course packs: a folder with course.yaml + sources/ (+ eval/questions.jsonl, quiz.yaml), or a course made in the app."""
import json
import logging
import re
from pathlib import Path

import yaml
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..config import COURSES
from ..database import SessionLocal
from ..models import BankQuestion, Chunk, Course, Document, EvalQuestion, StoredFile, User
from ..schemas import LEVELS
from . import rag_service as rag
from .documents import check_file, extract_chunks

log = logging.getLogger("klh.courses")
COLORS = ["blue", "lavender", "mint", "peach"]
ICONS = {"computer": "cpu", "artificial": "brain", "math": "sigma", "electr": "circuit", "business": "briefcase", "health": "heart", "law": "scale", "art": "palette", "language": "languages"}


def icon_for(cluster: str) -> str:
    return next((v for k, v in ICONS.items() if k in cluster.lower()), "book")


def slug(db: Session, title: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:48] or "course"
    s, i = base, 2
    while db.get(Course, s) or (COURSES / s).exists():
        s, i = f"{base}-{i}", i + 1
    return s


def process_document(db: Session, doc: Document):
    doc.status, doc.error = "processing", ""
    db.commit()
    try:
        f = Path(doc.path)
        if not f.exists() and (kept := db.get(StoredFile, doc.path)):  # uploaded through another server instance
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(kept.data)
        chunks, pages, removed = extract_chunks(f)
        if not chunks:
            raise ValueError("No readable text was found. Scanned PDFs need to be converted to text first.")
        db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
        vecs = rag.embed([f"{c['section']} - {c['heading']}. {c['text']}" for c in chunks])
        for i, c in enumerate(chunks):
            db.add(Chunk(course_id=doc.course_id, document_id=doc.id, document_name=doc.filename, ord=i, embedding=vecs[i].tobytes() if vecs is not None else None,
                         **{k: v.replace("\0", "") if isinstance(v, str) else v for k, v in c.items()}))  # Postgres refuses NUL characters
        doc.status, doc.pages, doc.chunk_count, doc.flagged = "ready", pages, len(chunks), removed
    except ValueError as e:
        doc.status, doc.error = "failed", str(e)
    except Exception:
        log.exception("processing %s failed", doc.filename)
        db.rollback()
        doc.status, doc.error = "failed", "This file could not be read."
    db.commit()
    rag.invalidate(doc.course_id)


def process_course(course_id: str, doc_ids: list[str]):
    with SessionLocal() as db:
        for i in doc_ids:
            if doc := db.get(Document, i):
                process_document(db, doc)
        fill_topics(db, db.get(Course, course_id))


def fill_topics(db: Session, course: Course):
    if not course.topics:
        course.topics = rag.suggest_topics(rag.index_for(db, course.id).chunks)
        db.commit()


def load_pack(db: Session, folder: Path, owner: User | None) -> Course:
    """Import one course folder. Nothing here is specific to any course."""
    cfg = yaml.safe_load((folder / "course.yaml").read_text())
    if not isinstance(cfg, dict) or not cfg.get("title"):
        raise ValueError("course.yaml needs at least a title")
    cid = re.sub(r"[^a-z0-9\-]+", "-", str(cfg.get("id") or folder.name).lower())
    cluster = str(cfg.get("cluster") or "General")
    n = db.scalar(select(func.count()).select_from(Course))
    course = Course(id=cid, title=str(cfg["title"]), cluster=cluster, description=str(cfg.get("description") or ""), audience=str(cfg.get("audience") or ""),
                    persona=str(cfg.get("persona") or ""), notice=str(cfg.get("notice") or ""), topics=[str(t) for t in cfg.get("topics") or []],
                    icon=cfg.get("icon") or icon_for(cluster), color=cfg.get("color") or COLORS[n % 4],
                    status="published" if cfg.get("published", True) else "draft", owner_id=owner.id if owner else None)
    db.add(course)
    db.commit()
    lic = {s["file"]: s.get("licence", "") for s in cfg.get("sources") or [] if isinstance(s, dict) and s.get("file")}
    src_dir = (folder / "sources").resolve()
    for f in sorted(src_dir.glob("*")):
        if not f.is_file() or f.name.startswith("."):
            continue
        doc = Document(course_id=cid, filename=f.name, path=str(f), size=f.stat().st_size, licence=lic.get(f.name, ""))
        db.add(doc)
        db.commit()
        try:
            check_file(f.name, f.read_bytes())
        except ValueError as e:
            doc.status, doc.error = "failed", str(e)
            db.commit()
            continue
        process_document(db, doc)
    ev = folder / "eval" / "questions.jsonl"
    if ev.exists():
        for line in ev.read_text().splitlines():
            if line.strip():
                q = json.loads(line)
                db.add(EvalQuestion(course_id=cid, question=q["question"], expected_file=q.get("file", ""), expected_page=q.get("page")))
    bank = folder / "quiz.yaml"
    if bank.exists():
        for q in yaml.safe_load(bank.read_text()) or []:
            if len(q["options"]) == 4 and q["difficulty"] in LEVELS:
                db.add(BankQuestion(course_id=cid, topic=q["topic"], difficulty=q["difficulty"], question=q["question"], options=[str(o) for o in q["options"]],
                                    answer=q["answer"], explanation=q["explanation"]))
    db.commit()
    fill_topics(db, course)
    return course


def scan_packs(db: Session, owner: User | None) -> dict:
    """Load every folder in courses/ that is not in the database yet."""
    added, errors = [], []
    for f in sorted(COURSES.glob("*/course.yaml")):
        try:
            cfg = yaml.safe_load(f.read_text())
            cid = re.sub(r"[^a-z0-9\-]+", "-", str((cfg or {}).get("id") or f.parent.name).lower())
            if db.get(Course, cid):
                continue
            added.append(load_pack(db, f.parent, owner).title)
        except Exception as e:
            db.rollback()
            log.exception("course pack %s failed", f.parent.name)
            errors.append(f"{f.parent.name}: {type(e).__name__}: {str(e)[:160]}")
    return {"added": added, "errors": errors}


def evaluate(db: Session, course: Course) -> dict:
    """Hit Rate@5 and MRR over the course's own test questions."""
    rows, hits, rr = [], 0, 0.0
    for q in db.scalars(select(EvalQuestion).where(EvalQuestion.course_id == course.id)):
        found = rag.retrieve(db, course.id, q.question, 5)
        rank = next((i for i, h in enumerate(found, 1) if h.chunk.document_name == q.expected_file and (q.expected_page is None or h.chunk.page == q.expected_page)), None)
        hits += rank is not None
        rr += 1 / rank if rank else 0
        rows.append({"id": q.id, "question": q.question, "expected_file": q.expected_file, "expected_page": q.expected_page, "rank": rank,
                     "top": rag.source_of(found[0].chunk) if found else None})
    n = len(rows)
    return {"count": n, "hit_rate_at_5": round(hits / n, 3) if n else None, "mrr": round(rr / n, 3) if n else None, "questions": rows,
            "retriever": "hybrid (bge-small vectors + BM25)" if rag.embedder() else "BM25 keyword"}
