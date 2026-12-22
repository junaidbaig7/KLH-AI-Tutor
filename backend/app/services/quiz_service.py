"""Quizzes, viva questions and answer scoring."""
import random
import re

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import BankQuestion, Chunk, Course
from ..schemas import LEVELS
from ..utils.text import EXAMPLE, TAKEAWAY, overlap, sentences, shorten, tokens
from . import rag_service as rag
from .ai_service import AIUnavailable, Meta, prompt, run_json
from .lesson_service import numbered, question_for, topic_chunks

DEFINE = re.compile(r"^(?:An?|The)?\s*([A-Z]?[\w'’\- ]{3,45}?) (is|are|means|refers to|measures|describes|gives|counts|stores|returns) (.{25,220})$")
BAD_TERM = re.compile(r"\b(this|that|it|they|there|which|what|each|one|you|we|if|when|example|result|answer|reason|all|every|both|value|number|goal|aim|idea|step)\b", re.I)


class DraftQ(BaseModel):
    question: str
    options: list[str] = Field(min_length=4, max_length=4)
    answer: int = Field(ge=0, le=3)
    explanation: str
    source: int = 0

    @field_validator("options")
    @classmethod
    def _different(cls, v):
        if len({o.strip().lower() for o in v}) != 4:
            raise ValueError("options must be different")
        return v


class DraftQuiz(BaseModel):
    questions: list[DraftQ] = Field(min_length=3)


def make_mcq(db: Session, course: Course, topic: str, difficulty: str, n: int, offline: bool, meta: Meta) -> list[dict]:
    chunks = topic_chunks(db, course, topic)
    top = chunks[:10]
    try:  # The 3B local model writes unreliable distractors, so offline quizzes use checked questions instead
        d = run_json(prompt("build_quiz.v1", n=n, topic=topic, course=course.title, difficulty=difficulty, sources=numbered(top)), DraftQuiz, offline, meta, use_ollama=False)
        out = []
        for q in d.questions[:n]:
            c = top[q.source - 1] if 1 <= q.source <= len(top) else None
            if c is None or overlap(f"{q.options[q.answer]} {q.explanation}", f"{c.text} {c.heading}") < 0.3:
                c = max(top, key=lambda c: overlap(f"{q.options[q.answer]} {q.explanation}", c.text))
            out.append({**q.model_dump(exclude={"source"}), "source": rag.source_of(c)})
        if len(out) >= n:
            return out
    except AIUnavailable:
        out = []
        meta.provider, meta.name, meta.mode = "local", "course question bank + sources", "offline"
    seen = {q["question"] for q in out}
    for q in bank(db, course, topic, difficulty) + from_sources(db, course, chunks):
        if len(out) >= n:
            break
        if q["question"] not in seen:
            seen.add(q["question"])
            out.append(q)
    return out


def bank(db: Session, course: Course, topic: str, difficulty: str) -> list[dict]:
    rows = list(db.scalars(select(BankQuestion).where(BankQuestion.course_id == course.id)))
    rows = [r for r in rows if r.topic.lower() == topic.lower()]
    random.shuffle(rows)
    lv = LEVELS.index(difficulty)
    rows.sort(key=lambda r: abs(LEVELS.index(r.difficulty) - lv))
    out = []
    for r in rows:
        h = rag.retrieve(db, course.id, f"{r.question} {r.options[r.answer]} {r.explanation}", 1)
        order = random.sample(range(4), 4)
        out.append({"question": r.question, "options": [r.options[i] for i in order], "answer": order.index(r.answer), "explanation": r.explanation,
                    "source": rag.source_of(h[0].chunk) if h else None})
    return out


def from_sources(db: Session, course: Course, chunks: list[Chunk]) -> list[dict]:
    """Questions whose correct option is quoted from the sources, so they stay right for any uploaded course."""
    allc = rag.index_for(db, course.id).chunks
    terms: dict[str, str] = {}
    for c in allc:
        for s in sentences(c.text):
            m = DEFINE.match(s)
            if m and len(m[1].split()) <= 4 and not BAD_TERM.search(m[1]):
                terms.setdefault(m[1].strip().lower(), s)
    out = []
    ids = {c.id for c in chunks[:14]}
    pool = [c for c in allc if c.id in ids]
    for c in pool:
        for s in sentences(c.text):
            m = DEFINE.match(s)
            if not m or m[1].strip().lower() not in terms or re.search(rf"\b{re.escape(m[1].strip())}\b", m[3], re.I):
                continue
            term = m[1].strip()
            others = [t for t in terms if t != term.lower() and overlap(t, term) == 0]
            if len(others) < 3:
                continue
            opts = [term[:1].upper() + term[1:]] + [t[:1].upper() + t[1:] for t in random.sample(others, 3)]
            order = random.sample(range(4), 4)
            out.append({"question": f"Which term fits this description? “… {m[2]} {m[3].rstrip('.')}.”", "options": [opts[i] for i in order], "answer": order.index(0),
                        "explanation": s, "source": rag.source_of(c)})
            break
    name = lambda c: c.heading or c.section
    usable = lambda s: 6 <= len(s.split()) <= 28 and not EXAMPLE.search(s) and not re.match(r"^(this|it|they|these|that)\b", s, re.I)
    heads = {name(c): c for c in allc if name(c) and len(sentences(c.text)) >= 2}
    for c in pool:
        others = [o for h, o in heads.items() if h != name(c) and overlap(h, name(c)) < 0.34]
        good = [s for s in sentences(c.text) if usable(s)]
        if not name(c) or len(others) < 3 or not good:
            continue
        for right in random.sample(good, min(2, len(good))):
            wrong = []
            for o in random.sample(others, len(others)):
                if len(wrong) < 3 and (w := [s for s in sentences(o.text) if usable(s) and overlap(s, c.text) < 0.5]):
                    wrong.append(random.choice(w))
            if len(set(wrong)) < 3:
                break
            opts = [TAKEAWAY.sub("", x)[:1].upper() + TAKEAWAY.sub("", x)[1:] for x in (right, *wrong)]
            order = random.sample(range(4), 4)
            out.append({"question": f"Which statement do the course notes make about “{name(c)}”?", "options": [opts[i] for i in order], "answer": order.index(0),
                        "explanation": f"The notes on {name(c)} say: {opts[0]}", "source": rag.source_of(c)})
    random.shuffle(out)
    return out


def viva_questions(db: Session, course: Course, topic: str, difficulty: str, n: int = 5) -> list[dict]:
    chunks = topic_chunks(db, course, topic)
    by_head: dict[str, list[Chunk]] = {}
    for c in chunks:
        if not re.search(r"\bexample\b", c.heading or "", re.I):
            by_head.setdefault(c.heading or c.section or topic, []).append(c)
    out = [{"question": question_for(h, difficulty), "chunk_ids": [c.id for c in cs], "source": rag.source_of(cs[0])} for h, cs in by_head.items()]
    if len(out) < n:
        for c in chunks:
            for s in sentences(c.text):
                if len(out) < n and DEFINE.match(s) and not BAD_TERM.search(DEFINE.match(s)[1]):
                    term = DEFINE.match(s)[1].strip()
                    q = f"What do you understand by “{term}”?"
                    if all(overlap(term, o["question"]) < 0.99 for o in out):
                        out.append({"question": q, "chunk_ids": [c.id], "source": rag.source_of(c)})
    return out[:n]


# ---------- scoring ----------
class ScoreDraft(BaseModel):
    score: float = Field(ge=0, le=10)
    covered_points: list[str] = []
    missing_points: list[str] = []
    feedback: str
    improvements: list[str] = []
    follow_up: str = ""


def score_answer(db: Session, course: Course, question: str, answer: str, offline: bool, meta: Meta, chunk_ids: list[int] | None = None) -> tuple[dict, list[dict]]:
    """Score out of 10 against the course sources. Returns (result, sources)."""
    index = rag.index_for(db, course.id)
    chunks = [c for c in index.chunks if chunk_ids and c.id in chunk_ids]
    if not chunks:
        hits = rag.retrieve(db, course.id, question, 5)
        if rag.support_level(hits) != "supported":
            return {"score": None, "status": "not_found", "covered_points": [], "missing_points": [], "improvements": [], "follow_up": "",
                    "feedback": f"{rag.NOT_FOUND} The question could not be matched to the course material, so the answer was not scored."}, []
        chunks = [h.chunk for h in hits[:3] if h.score >= hits[0].score * 0.6]
    sources = [rag.source_of(c) for c in chunks[:3]]
    answer = answer.strip()
    if len(tokens(answer)) >= 3:
        try:
            d = run_json(prompt("score_answer.v1", persona=course.persona or "a fair, encouraging examiner.", sources=numbered(chunks), question=question, answer=answer),
                         ScoreDraft, offline, meta, use_ollama=False, timeout=30)
            return {"status": "scored", **d.model_dump(), "score": round(d.score, 1)}, sources
        except AIUnavailable:
            pass
    meta.provider, meta.name, meta.mode = "local", "source-matching rubric", "offline"
    return rubric(question, answer, chunks), sources


def same_formula(point: str, answer: str) -> bool:
    squash = lambda t: re.sub(r"\s+", "", t.lower()).replace("×", "*")
    found = re.findall(r"[\w()|^]+\s*=\s*[\w()|^]+(?:\s*[+\-*/×]\s*[\w()|^]+)+", point)
    return any(squash(f) in squash(answer) for f in found)


def credit(terms: float, sim: float) -> float:
    """1 when a key point is clearly made, 0.6 when it is partly made, else 0."""
    if terms >= 0.6 or sim >= 0.86 or (sim >= 0.78 and terms >= 0.35):
        return 1.0
    return 0.6 if terms >= 0.55 or sim >= 0.82 or (sim >= 0.74 and terms >= 0.25) else 0.0


def rubric(question: str, answer: str, chunks: list[Chunk]) -> dict:
    """Compare the answer with the key sentences of the sources, by meaning (local vectors) and by shared terms."""
    pool = [(s, k) for k, c in enumerate(chunks) for s in sentences(c.text) if not EXAMPLE.match(s) and 5 <= len(s.split()) <= 45]
    # A key point must be about the thing that was asked, not only sit on the same page
    if len(about := [x for x in pool if set(tokens(x[0])) & set(tokens(question))]) >= 2:
        pool = about
    qv = rag.embed([question] + [s for s, _ in pool])
    # Prefer sentences close to the question, from the best matching passages first
    rank = [(overlap(question, s) * 0.3 + (float(qv[0] @ qv[i + 1]) if qv is not None else 0) + (0.05 if TAKEAWAY.match(s) else 0) - 0.08 * k, i, s) for i, (s, k) in enumerate(pool)]
    points: list[str] = []
    for _, _, s in sorted(rank, key=lambda x: -x[0]):
        if all(overlap(s, p) < 0.6 for p in points):
            points.append(s)
        if len(points) == 4:
            break
    label = lambda s: shorten(s, 18)
    mine = sentences(answer) or ([answer] if answer else [])
    # An answer that only repeats the question has nothing new to score
    if len(tokens(answer)) < 3 or overlap(answer, question) > 0.85:
        return {"status": "scored", "score": 0, "covered_points": [], "missing_points": [label(p) for p in points],
                "feedback": "There is not enough of an answer to score yet. Try to explain the idea in two or three sentences.",
                "improvements": ["Start with a one-sentence definition.", "Add one reason or step from the course notes.", "Finish with a short example."],
                "follow_up": f"Can you tell me one thing about this: {label(points[0]).lower()}?" if points else ""}
    vec = rag.embed(points + mine + [answer])
    np_, covered, missing, got_all = len(points), [], [], []
    for i, p in enumerate(points):
        # Words that the question already gave away earn nothing
        new = set(tokens(p)) - set(tokens(question))
        terms = len(new & set(tokens(answer))) / len(new) if new else overlap(p, answer)
        sim = float(max(vec[i] @ vec[j] for j in range(np_, len(vec)))) if vec is not None else 0
        got = 1.0 if same_formula(p, answer) else credit(terms, sim)
        got_all.append(got)
        (covered if got else missing).append(label(p))
    # Making the central point well is a good answer; supporting points make it excellent
    core = max(got_all[:3], default=0)
    rest = min(1.0, (sum(got_all) - core) / max(1, min(np_ - 1, 2)))
    score = round(10 * (0.7 * core + 0.3 * rest), 1)
    fb = ("Excellent answer. You covered the key ideas in the course notes." if score >= 8.5 else
          "Good answer. You have the main idea, and adding the missing points would complete it." if score >= 6 else
          "You are on the right track, but some key ideas from the notes are missing." if score >= 3 else
          "This answer does not yet match the course notes. Review the topic and try again.")
    imp = [f"Add this point: {m}." for m in missing[:2]]
    if not EXAMPLE.search(answer):
        imp.append("Include a short example to show that you can apply the idea.")
    if len(answer.split()) < 25:
        imp.append("Write a little more: aim for three or four complete sentences.")
    return {"status": "scored", "score": score, "covered_points": covered, "missing_points": missing, "feedback": fb, "improvements": imp[:3],
            "follow_up": f"You did not mention this: {missing[0][:1].lower() + missing[0][1:] if missing[0][1:2].islower() else missing[0]}. Can you say more about it?" if missing else "Can you give a short example of this idea?"}


def next_difficulty(difficulty: str, percent: float) -> str:
    i = LEVELS.index(difficulty)
    return LEVELS[min(2, i + 1)] if percent >= 80 else LEVELS[max(0, i - 1)] if percent < 50 else difficulty
