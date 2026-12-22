"""Grounded Q&A: retrieve from one course, decide if the sources support an answer, answer with citations or refuse."""
import re

from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..models import Chunk, Course, Lesson
from ..utils.text import EXAMPLE, TAKEAWAY, overlap, sentences, tokens
from . import rag_service as rag
from .ai_service import AIUnavailable, Meta, gemini, prompt, run_json
from .lesson_service import grounded, numbered

GENERIC = set(tokens("explain example simple simpler simply mean meaning slide point again understand understood detail details tell say said "
                     "clarify confused confusing give help please repeat elaborate describe words way easy easier topic lesson part first second third last bullet"))
UNSAFE = re.compile(r"\b(make|build|buy|get)\b.{0,30}\b(bomb|explosive|weapon|drugs?)\b|\b(kill|hurt|harm)\b.{0,15}\b(myself|someone|people|him|her)\b|\bhack (?:into|someone)", re.I)


class Draft(BaseModel):
    supported: bool
    answer: str = ""
    example: str = ""
    citations: list[int] = []


class General(BaseModel):
    answer: str


def extract(question: str, hits) -> tuple[str, str, list[Chunk]]:
    """Built-in answer: the source sentences closest to the question, in reading order."""
    pool = [(c, i, s) for h in hits[:3] for c in [h.chunk] for i, s in enumerate(sentences(h.chunk.text))]
    vec = rag.embed([question] + [s for *_, s in pool])
    top_id = hits[0].chunk.id
    scored = []
    for n, (c, i, s) in enumerate(pool):
        score = 0.5 * overlap(question, s) + (float(vec[0] @ vec[n + 1]) if vec is not None else 0) + (0.12 if c.id == top_id else 0) - (0.2 if EXAMPLE.match(s) else 0)
        scored.append((score, c, i, s))
    best = sorted(scored, key=lambda x: -x[0])[:3]
    floor = best[0][0] - 0.22
    best = [b for b in best if b[0] >= floor]
    main = best[0][1]
    best.sort(key=lambda b: (b[1].id != main.id, b[1].id, b[2]))
    answer = " ".join(TAKEAWAY.sub("", s)[:1].upper() + TAKEAWAY.sub("", s)[1:] for *_, s in best)
    used = list({c.id: c for _, c, *_ in best}.values())
    ex = next((s for s in sentences(main.text) if EXAMPLE.search(s) and s not in answer), "")
    return answer, ex, used


def ask(db: Session, course: Course, question: str, offline: bool, *, lesson: Lesson | None = None, slide: int | None = None, allow_general=False) -> tuple[dict, list, Meta]:
    meta = Meta()
    question = question.strip()

    def reply(status, answer, example="", sources=(), chunks=(), **kw):
        return {"status": status, "answer": answer, "example": example, "suggested_topics": [], "can_ask_general": False,
                "retrieved": [{**rag.source_of(h.chunk), "text": h.chunk.text, "score": round(h.score, 3)} for h in chunks], **kw}, list(sources), meta

    if UNSAFE.search(question):
        return reply("off_topic", rag.REFUSAL_OFF_TOPIC)

    query, context, forced = question, "", []
    cur = lesson.data["slides"][slide] if lesson and lesson.data and slide is not None and slide < len(lesson.data["slides"]) else None
    content = [t for t in tokens(question) if t not in GENERIC]
    if cur:
        context = f' about the slide "{cur["title"]}"'
        if not content:  # "Can you explain this again?" is about the slide on screen
            query = f"{cur['title']} {' '.join(b['text'] for b in cur['bullets'])}"
            ids = {b["source"]["chunk_id"] for b in cur["bullets"] if b.get("source")}
            forced = [c for c in rag.index_for(db, course.id).chunks if c.id in ids]
    elif not content:
        return reply("off_topic", "Please ask about a specific idea from this course, for example: " + ", ".join((course.topics or ["any topic"])[:3]) + ".")

    hits = rag.retrieve(db, course.id, query, 5)
    level = "supported" if forced else rag.support_level(hits)
    near = rag.nearest_topics(db, course, question)
    if level == "none":
        return reply("off_topic", rag.REFUSAL_OFF_TOPIC, suggested_topics=near)

    def not_found():
        if allow_general:
            try:
                g = run_json(prompt("general_answer.v1", course=course.title, question=question), General, offline, meta)
                return reply("general", g.answer, suggested_topics=near)
            except AIUnavailable:
                return reply("not_found", f"{rag.NOT_FOUND} A general answer needs an AI model, and none is available right now.", chunks=hits, suggested_topics=near)
        return reply("not_found", f"{rag.NOT_FOUND} The uploaded material does not contain enough information to answer this.", chunks=hits, suggested_topics=near, can_ask_general=True)

    if level == "weak":
        return not_found()

    local = offline or not gemini.available()
    chunks = [h.chunk for h in hits][: 3 if local else 5]  # a shorter prompt keeps the local model quick
    try:
        d = run_json(prompt("answer_question.v1", persona=course.persona or "a clear, friendly university tutor.", course=course.title, context=context,
                            sources=numbered(chunks), question=question), Draft, offline, meta, timeout=30)
        cited = [chunks[i - 1] for i in dict.fromkeys(d.citations) if 1 <= i <= len(chunks)]
        body = " ".join(f"{c.heading} {c.text}" for c in chunks)
        d.answer = grounded(d.answer, body + " " + question)
        if d.supported and d.answer and overlap(d.answer, body + " " + question) >= 0.5:
            # Keep only citations that really contain the answer; otherwise cite the best matching source
            cited = [c for c in cited if overlap(d.answer, c.text) >= 0.3] or [max(chunks, key=lambda c: overlap(d.answer, c.text))]
            ex = d.example if d.example and overlap(d.example, body) >= 0.5 and overlap(d.example, d.answer) < 0.8 else ""
            return reply("answered", d.answer.strip(), ex, [rag.source_of(c) for c in cited], hits)
        if not d.supported and meta.provider == "gemini":
            return not_found()
        # A small local model can misjudge support, so retrieval decides and the sources speak for themselves
        meta.provider, meta.name, meta.mode = "local", Meta().name, "offline"
    except AIUnavailable:
        pass
    answer, ex, used = extract(query, hits)
    return reply("answered", answer, ex, [rag.source_of(c) for c in used], hits)
