"""Course-isolated retrieval: one FAISS index + BM25 table per course, built only from that course's chunks.

Dense vectors come from a small local ONNX model (bge-small, 64 MB). If the model was never downloaded the same
API works with BM25 alone, so nothing here needs the network at run time.
"""
import logging
import math
import re
import threading
from collections import Counter
from dataclasses import dataclass

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import BUNDLED_MODEL, MODELS, settings
from ..models import Chunk, Course
from ..utils.text import STOP, tokens

log = logging.getLogger("klh.rag")
_lock = threading.RLock()
_embedder = None
_embedder_tried = False
_indexes: dict[str, "CourseIndex"] = {}
_versions: dict[str, tuple] = {}

REFUSAL_OFF_TOPIC = ("I can help with your selected course and its learning materials. "
                     "Please ask a question related to this topic.")
NOT_FOUND = "Not found in this course's sources."


def embedder():
    global _embedder, _embedder_tried
    with _lock:
        if not _embedder_tried:
            _embedder_tried = True
            if settings.embeddings != "off":
                try:
                    from fastembed import TextEmbedding

                    where = {"specific_model_path": str(BUNDLED_MODEL)} if BUNDLED_MODEL.exists() else {"cache_dir": str(MODELS), "local_files_only": True}
                    _embedder = TextEmbedding(settings.embedding_model, **where)
                except Exception as e:  # not downloaded yet, or package missing
                    log.warning("Local embedding model not available, using keyword retrieval (%s)", type(e).__name__)
        return _embedder


def embed(texts: list[str]) -> np.ndarray | None:
    m = embedder()
    if m is None or not texts:
        return None
    v = np.array(list(m.embed(texts)), dtype=np.float32)
    return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)


def chunk_label(c) -> str:
    return " - ".join(x for x in (c.section, c.heading) if x)


@dataclass
class Hit:
    chunk: Chunk
    score: float
    dense: float
    coverage: float
    rare: bool = False  # every word of the question occurs here, including a distinctive one


class CourseIndex:
    def __init__(self, course_id: str, chunks: list[Chunk]):
        self.course_id, self.chunks = course_id, chunks
        self.docs = [Counter(tokens(f"{chunk_label(c)} {chunk_label(c)} {c.text}")) for c in chunks]
        self.len = [sum(d.values()) for d in self.docs]
        self.avg = (sum(self.len) / len(self.len)) if self.len else 1
        df = Counter(t for d in self.docs for t in d)
        n = len(chunks)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}
        self.max_idf = math.log(1 + (n + 0.5) / 0.5)
        self.words = None
        self.faiss = None
        if chunks and all(c.embedding for c in chunks) and embedder() is not None:
            mat = np.stack([np.frombuffer(c.embedding, dtype=np.float32) for c in chunks])
            self.matrix = mat
            try:
                import faiss

                self.faiss = faiss.IndexFlatIP(mat.shape[1])
                self.faiss.add(mat)
            except ImportError:
                self.faiss = None
        else:
            self.matrix = None

    def expand(self, query: str) -> str:
        """Spell out acronyms the course uses in full, e.g. BFS -> breadth first search."""
        query = re.sub(r"^\s*what (?:does|do) (.+?) mean\s*\??\s*$", r"what is \1?", query, flags=re.I)
        if self.words is None:
            self.words = [re.findall(r"[a-z]+", f"{c.heading} . {c.text}".lower()) for c in self.chunks]
        for ac in re.findall(r"\b[A-Za-z]{3,4}\b", query):
            a = ac.lower()
            if a in STOP or any(t in self.idf for t in tokens(a)):
                continue
            found = Counter(" ".join(w[i: i + len(a)]) for w in self.words for i in range(len(w) - len(a) + 1)
                            if all(x[0] == y for x, y in zip(w[i: i + len(a)], a)) and not set(w[i: i + len(a)]) & STOP)
            if found and found.most_common(1)[0][1] >= 2:
                query = re.sub(rf"\b{ac}\b", found.most_common(1)[0][0], query)
        return query

    def search(self, query: str, k: int) -> list[Hit]:
        if not self.chunks:
            return []
        query = self.expand(query)
        q = list(dict.fromkeys(tokens(query)))
        n = len(self.chunks)
        bm = np.zeros(n)
        cov = np.zeros(n)
        total = sum(self.idf.get(t, self.max_idf) for t in q) or 1
        for i, d in enumerate(self.docs):
            for t in q:
                if f := d.get(t):
                    bm[i] += self.idf[t] * f * 2.5 / (f + 1.5 * (0.25 + 0.75 * self.len[i] / self.avg))
                    cov[i] += self.idf[t]
        cov /= total
        dense = np.zeros(n)
        if self.matrix is not None and (qv := embed([query])) is not None:
            if self.faiss is not None:
                s, idx = self.faiss.search(qv, n)
                dense[idx[0]] = s[0]
            else:
                dense = self.matrix @ qv[0]
        bmn = bm / bm.max() if bm.max() > 0 else bm
        score = 0.45 * bmn + 0.55 * np.clip((dense - 0.4) / 0.45, 0, 1) if self.matrix is not None else bmn
        order = np.argsort(-score, kind="stable")[:k]
        distinct = max((self.idf.get(t, 0) for t in q), default=0) >= 0.6 * self.max_idf
        return [Hit(self.chunks[i], float(score[i]), float(dense[i]), float(cov[i]), bool(distinct and cov[i] > 0.99)) for i in order]


def index_for(db: Session, course_id: str) -> CourseIndex:
    version = tuple(db.execute(select(func.count(), func.max(Chunk.id)).where(Chunk.course_id == course_id)).one())
    with _lock:
        # Another server instance may have processed new documents since this index was built
        if course_id in _indexes and _versions.get(course_id) != version:
            _indexes.pop(course_id)
        if course_id not in _indexes:
            chunks = list(db.scalars(select(Chunk).where(Chunk.course_id == course_id).order_by(Chunk.document_id, Chunk.ord)))
            missing = [c for c in chunks if not c.embedding]
            if missing and embedder() is not None:
                vecs = embed([f"{chunk_label(c)}. {c.text}" for c in missing])
                for c, v in zip(missing, vecs):
                    c.embedding = v.tobytes()
                db.commit()
            for c in chunks:
                db.expunge(c)
            _indexes[course_id], _versions[course_id] = CourseIndex(course_id, chunks), version
        return _indexes[course_id]


def invalidate(course_id: str):
    with _lock:
        _indexes.pop(course_id, None)


def retrieve(db: Session, course_id: str, query: str, k: int = 5) -> list[Hit]:
    hits = index_for(db, course_id).search(query, k)
    assert all(h.chunk.course_id == course_id for h in hits), "course isolation violated"
    return hits


def support_level(hits: list[Hit]) -> str:
    """'supported' | 'weak' (on-course but not covered) | 'none' (unrelated)."""
    if not hits:
        return "none"
    dense = max(h.dense for h in hits)
    cov = max(h.coverage for h in hits[:3])
    if dense == 0:  # keyword-only mode
        return "supported" if cov >= 0.5 else "weak" if cov >= 0.25 else "none"
    if dense >= 0.75 or (dense >= 0.66 and cov >= 0.4) or (dense >= 0.6 and cov >= 0.75) \
            or (dense >= 0.5 and any(h.rare for h in hits[:3])):
        return "supported"
    return "weak" if dense >= 0.62 or (dense >= 0.56 and cov >= 0.3) else "none"


def nearest_topics(db: Session, course: Course, query: str, n: int = 3) -> list[str]:
    topics = list(course.topics or [])
    if not topics:
        return []
    qv, tv = embed([query]), embed(topics)
    if qv is not None and tv is not None:
        return [topics[i] for i in np.argsort(-(tv @ qv[0]))[:n]]
    q = set(tokens(query))
    return sorted(topics, key=lambda t: -len(q & set(tokens(t))))[:n]


def source_of(c: Chunk) -> dict:
    return {"file": c.document_name, "page": c.page, "heading": c.heading or c.section, "chunk_id": c.id, "course_id": c.course_id}


def suggest_topics(chunks: list[Chunk], n: int = 6) -> list[str]:
    """Topic suggestions for a new course: its H1 sections, else its most common headings."""
    bad = re.compile(r"^(contents|references|index|appendix|introduction|preface|summary|worked example|exercises?|table of contents|glossary)$", re.I)
    for attr in ("section", "heading"):
        seen = [t for t, _ in Counter(getattr(c, attr) for c in chunks if getattr(c, attr)).most_common(40) if not bad.match(t) and len(t) < 70]
        order = {getattr(c, attr): i for i, c in reversed(list(enumerate(chunks)))}
        seen = sorted(seen[: n * 2], key=lambda t: order[t])[:n]
        if len(seen) >= 2 or (attr == "heading" and seen):
            return seen
    return []
