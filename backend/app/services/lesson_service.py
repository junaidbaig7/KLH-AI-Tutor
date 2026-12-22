"""Lesson pipeline: find notes -> plan -> write slides -> check facts -> save.

Three writers share one skeleton and one fact check:
  * Gemini writes the whole deck in one call (online).
  * Ollama rewrites one slide at a time from that slide's own source text (offline, small model).
  * The built-in writer selects sentences straight from the sources (always available).
"""
import logging
import re
import threading
import time

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import GENERATED, settings
from ..database import SessionLocal
from ..models import Chunk, Course, Lesson, LessonProgress, User
from ..schemas import Bullet, CheckQuestion, LessonData, Slide, Source
from ..utils.text import ANAPHORA, EXAMPLE, TAKEAWAY, overlap, sentences, shorten, speakable
from . import offline_service as off
from . import rag_service as rag
from .ai_service import AIUnavailable, Meta, gemini, ollama, prompt, run_json

log = logging.getLogger("klh.lesson")
WPM = 145
WORKED = re.compile(r"\b(worked|solved|step.by.step)\b|\bexample\b|\bcase study\b", re.I)
STAGES = re.compile(r"\b(?:steps|stages|phases|parts|layers|order)\b[^.:]{0,40}:\s*([^.;:]+)\.", re.I)


class InsufficientMaterial(Exception):
    pass


# ---------- what the language models return ----------
class DraftBullet(BaseModel):
    text: str
    narration: str
    source: int = 0
    column: int | None = None


class DraftSlide(BaseModel):
    layout: str = "bullets"
    title: str
    bullets: list[DraftBullet] = Field(min_length=3, max_length=5)
    explanation: str = ""
    example: str = ""
    key_takeaway: str = ""
    columns: list[str] | None = None
    flow: list[str] | None = None


class DraftCheck(BaseModel):
    question: str
    model_answer: str
    source: int = 0


class DraftLesson(BaseModel):
    objectives: list[str] = Field(min_length=2, max_length=4)
    slides: list[DraftSlide] = Field(min_length=4, max_length=6)
    check_questions: list[DraftCheck] = Field(min_length=3, max_length=3)


class MiniBullet(BaseModel):
    text: str
    narration: str


class MiniSlide(BaseModel):
    bullets: list[MiniBullet] = Field(min_length=3, max_length=5)
    explanation: str
    key_takeaway: str


def src(c: Chunk) -> Source:
    return Source(**rag.source_of(c))


def clip(s: str, n: int) -> str:
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0]


# ---------- step 1-2: find the notes ----------
def topic_chunks(db: Session, course: Course, topic: str) -> list[Chunk]:
    listed = topic.strip().lower() in {t.lower() for t in course.topics or []}
    hits = rag.retrieve(db, course.id, topic, 18)
    if not hits:
        raise InsufficientMaterial("This course has no processed material yet.")
    if not listed and rag.support_level(hits) != "supported":
        near = rag.nearest_topics(db, course, topic)
        raise InsufficientMaterial(f"{rag.NOT_FOUND} Topics this course does cover: {', '.join(near) or 'none listed yet'}.")
    allc = rag.index_for(db, course.id).chunks
    best: tuple[float, list[Chunk]] = (0, [])
    for key in {(h.chunk.document_id, h.chunk.section) for h in hits[:8] if h.chunk.section}:
        group = [c for c in allc if (c.document_id, c.section) == key]
        match = min(overlap(topic, key[1]), 1) + 0.5 * overlap(key[1], topic)
        if len(group) >= 3 and match > best[0]:
            best = (match, group)
    rest = [h.chunk for h in hits]
    if best[0] >= 0.75:
        ids = {c.id for c in best[1]}
        if len({c.heading for c in best[1]}) >= 5:  # the section can fill a lesson, so stay inside it
            return best[1]
        return best[1] + [c for c in rest if c.id not in ids]
    return rest


class Group:
    """All text under one heading, split into teachable units that keep their source chunk."""

    def __init__(self, title: str):
        self.title, self.units, self.examples, self.takeaway, self.flow, self.chunks = title, [], [], None, None, []

    def add(self, c: Chunk):
        self.chunks.append(c)
        if m := STAGES.search(c.text):
            labels = [re.sub(r"^(and|then|finally|first)\s+", "", x.strip()) for x in re.split(r",|\band then\b|\band\b", m[1]) if x.strip()]
            if 3 <= len(labels) <= 5 and all(len(x.split()) <= 5 for x in labels):
                self.flow = [x[:1].upper() + x[1:] for x in labels]
        for s in sentences(c.text):
            if any(s == u for unit in self.units for u in unit[1]):
                continue
            if TAKEAWAY.match(s):
                self.takeaway = TAKEAWAY.sub("", s)[:1].upper() + TAKEAWAY.sub("", s)[1:]
            elif EXAMPLE.match(s):
                self.examples.append(s)
            elif self.units and ANAPHORA.match(s) and len(self.units[-1][1]) < 3:
                self.units[-1][1].append(s)
            elif len(s.split()) >= 4 and re.search(r"[A-Za-z]{3}", s):
                self.units.append((c, [s]))

    def spread(self, need: int):
        """Split multi-sentence units until there are enough points for a slide."""
        while len(self.units) < need:
            i = next((i for i, u in enumerate(self.units) if len(u[1]) > 1), None)
            if i is None:
                break
            c, ss = self.units[i]
            self.units[i: i + 1] = [(c, ss[:-1]), (c, ss[-1:])]
        return len(self.units) >= need

    def bullets(self, n: int) -> list[Bullet]:
        """n points; sentences that are left over are spoken with the point they follow, so nothing is lost."""
        n = min(n, len(self.units))
        size, extra = divmod(len(self.units), n)
        out, i = [], 0
        for k in range(n):
            part = self.units[i: i + size + (k < extra)]
            i += len(part)
            same = [u for u in part if u[0].id == part[0][0].id]
            out.append(Bullet(text=clip(shorten(part[0][1][0]), 280), narration=clip(" ".join(s for _, ss in same for s in ss), 1100), source=src(part[0][0])))
        return out


def make_groups(chunks: list[Chunk], topic: str) -> tuple[list[Group], Group | None]:
    groups: dict[tuple, Group] = {}
    for c in chunks:
        title = c.heading or c.section or topic
        groups.setdefault((c.document_id, c.section, title), Group(title)).add(c)
    worked = next((g for g in groups.values() if WORKED.search(g.title) and g.spread(3)), None)
    content = [g for g in groups.values() if g is not worked and not WORKED.search(g.title)]
    return content, worked


# ---------- built-in writer ----------
def build_local(course: Course, topic: str, level: str, duration: int, chunks: list[Chunk]) -> tuple[LessonData, list[Group | None]]:
    n_content = 3 if duration == 5 else 4
    n_bul = {"beginner": 3, "intermediate": 4, "exam": 5}[level]
    content, worked = make_groups(chunks, topic)
    usable = [g for g in content if g.spread(3)]
    small = [g for g in content if g not in usable and g.units]
    while len(usable) < n_content and len(small) >= 2:  # join small neighbours so short sources still work
        a, b = small.pop(0), small.pop(0)
        a.units += b.units
        a.examples += b.examples
        a.takeaway = a.takeaway or b.takeaway
        (usable if a.spread(3) else small).append(a)
    big = sorted((g for g in usable if len(g.units) >= 6), key=lambda g: -len(g.units))
    while len(usable) < n_content + (0 if worked else 1) and big:
        g = big.pop(0)
        h = Group(g.title + " (continued)")
        cut = len(g.units) // 2
        g.units, h.units, h.chunks = g.units[:cut], g.units[cut:], g.chunks
        h.examples, g.examples = g.examples[1:], g.examples[:1]
        usable.insert(usable.index(g) + 1, h)
    if worked is None and len(usable) > n_content:  # use an example-rich section as the worked example
        pool = usable[n_content:]
        worked = max(pool, key=lambda g: len(g.examples))
        usable.remove(worked)
    if len(usable) < n_content or worked is None:
        raise InsufficientMaterial(f"The sources do not contain enough material on “{topic}” for a full lesson. Add more notes or pick a broader topic.")

    slides: list[Slide] = []
    owners: list[Group | None] = []
    spare = len(usable) > n_content
    picked = usable[: n_content + 1] if spare else usable[:n_content]
    # Start with the topic itself, then follow the order of the notes
    home = picked[0].chunks[0]
    picked[1:] = sorted(picked[1:], key=lambda g: ((g.chunks[0].document_id, g.chunks[0].section) != (home.document_id, home.section), g.chunks[0].document_id != home.document_id, g.chunks[0].id))
    pair = len(picked) - 2 if spare else -1  # last two sections become a side-by-side slide
    i = 0
    while i < len(picked):
        g = picked[i]
        if i == pair:
            h = picked[i + 1]
            bl = [b.model_copy(update={"column": 0}) for b in g.bullets(2)] + [b.model_copy(update={"column": 1}) for b in h.bullets(3 if level == "exam" else 2)]
            slides.append(Slide(slide_number=0, layout="compare", title=clip(side_by_side(g.title, h.title), 150), bullets=bl, columns=[g.title, h.title],
                                explanation="Look at these two ideas side by side.", example=clip((g.examples + h.examples + [""])[0], 1400),
                                key_takeaway=clip(h.takeaway or g.takeaway or bl[-1].text + ".", 580)))
            owners.append(None)
            i += 2
            continue
        bl = g.bullets(min(n_bul, 4) if g.flow else n_bul)
        slides.append(Slide(slide_number=0, layout="diagram" if g.flow else "bullets", title=clip(g.title, 150), bullets=bl, flow=g.flow,
                            explanation=intro_line(len(slides)),
                            example=clip(" ".join(g.examples[:1]), 1400), key_takeaway=clip(g.takeaway or bl[0].text + ".", 580)))
        owners.append(g)
        i += 1
    wb = worked.bullets(max(3, min(5, len(worked.units))))
    slides.append(Slide(slide_number=0, layout="worked_example", title=clip(worked.title if len(worked.title) > 16 else f"{worked.title}: {topic}", 150), bullets=wb,
                        explanation="Follow each step and check that you could do it yourself.", example=clip(" ".join(worked.examples[:1]), 1400),
                        key_takeaway=clip(worked.takeaway or wb[-1].text + ".", 580)))
    owners.append(None)
    checks = [CheckQuestion(question=question_for(s.title, level), model_answer=clip(" ".join(b.narration for b in s.bullets[:3]), 900), source=s.bullets[0].source)
              for s in slides[:3]]
    return assemble(course, topic, level, [], slides, checks), [None, *owners, None]


def low(t: str) -> str:
    """Lower-case the first letter for use inside a sentence, but leave names like "Type I errors" or "A* search" alone."""
    if " | " in t:
        return ", and ".join(low(p) for p in t.split(" | "))
    w = t.split()
    return t if not t[1:2].islower() or re.search(r"['’]s?$", w[0]) or any(x[:1].isupper() for x in w[1:]) else t[:1].lower() + t[1:]


def goal_line(t: str) -> str:
    if m := re.match(r"^what (is|are) (.+?)\??$", t, re.I):
        return f"Explain what {m[2]} {m[1]}"
    return f"Explain {low(t.rstrip('?'))}"


def side_by_side(a: str, b: str) -> str:
    if " and " in a or " and " in b or a.endswith("?") or b.endswith("?"):
        return f"{a} | {b}"
    return f"{a} and {low(b)}"


def spoken_title(t: str) -> str:
    t = re.sub(r"\s*\(continued\)$", "", t)
    return low(t)


def intro_line(i: int) -> str:
    return ["Let us start with the basic idea.", "Now we build on that idea.", "Here is the next part of the topic.", "One more idea completes the picture."][i % 4]


def question_for(title: str, level: str) -> str:
    t = re.sub(r"\s*\(continued\)$", "", title)
    if t.endswith("?") and " | " not in t:
        return t
    t = t.replace("?", "")
    if m := re.match(r"^(why|how|what|when)\b(.*)", t, re.I):
        return f"In your own words, explain {low(t)}."
    t = low(t)
    return {"beginner": f"In your own words, what are the main ideas behind {t}?", "intermediate": f"Explain {t} and why it matters.",
            "exam": f"State precisely the key facts about {t}, including any conditions."}[level]


def assemble(course, topic, level, objectives, core: list[Slide], checks) -> LessonData:
    """Wrap the content slides with an objectives slide and a summary slide, and number everything."""
    teach = [s for s in core if s.layout != "worked_example"]
    names = [re.sub(r"\s*\(continued\)$", "", s.title) for s in teach]
    goal = objectives or [goal_line(spoken_title(n) if " | " in n else n) for n in dict.fromkeys(names)]
    ob = []
    for i, s in enumerate(teach[:4]):
        text = goal[i] if i < len(goal) else f"Understand {s.title}"
        lead = ["First,", "Next,", "Then,", "After that,"][i]
        ob.append(Bullet(text=clip(text.rstrip("."), 280), narration=f"{lead} we look at {spoken_title(s.title)}. {clip(s.key_takeaway, 500)}", source=s.bullets[0].source))
    ob = ob[:4]
    first = Slide(slide_number=1, layout="objectives", title=clip(f"What you will learn: {topic}", 150), bullets=ob, flow=[clip(n.split(" | ")[0], 42) for n in dict.fromkeys(names)][:4],
                  explanation=f"Welcome. In this lesson we study {topic}.", key_takeaway="Raise your hand at any time to ask a question.")
    sb = [Bullet(text=clip(shorten(s.key_takeaway or s.bullets[0].text, 18), 280), narration=clip(s.key_takeaway or s.bullets[0].narration, 1100), source=s.bullets[0].source) for s in core][:5]
    last = Slide(slide_number=0, layout="summary", title=f"Summary: {topic}"[:150], bullets=sb, explanation="Let us bring the main points together.",
                 key_takeaway="Now try the three quick check questions.")
    slides = [first, *core, last]
    for i, s in enumerate(slides, 1):
        s.slide_number = i
        seen = {}
        for b in s.bullets:
            if b.source:
                seen.setdefault((b.source.file, b.source.page), b.source)
        s.citations = list(seen.values())
    return LessonData(lesson_title=topic[:1].upper() + topic[1:], course=course.title, topic=topic, level=level,
                      objectives=[b.text for b in ob], slides=slides, check_questions=checks)


# ---------- step 5: check the facts ----------
def numbers(text: str) -> set[str]:
    return {n.rstrip(".") for n in re.findall(r"\d[\d.]*", text)}


def grounded(text: str, ref: str) -> str:
    """Drop sentences that bring in numbers or ideas the source does not have."""
    ok = numbers(ref)
    return " ".join(s for s in sentences(text) if numbers(s) <= ok and formula_ok(s, ref) and overlap(s, ref) >= 0.3)


def formula_ok(text: str, ref: str) -> bool:
    """A small model can drop brackets, so a formula is only accepted when the source has exactly the same one."""
    squash = lambda t: re.sub(r"[\s.]+", "", t).lower()
    runs = re.findall(r"[\w()'^]+(?:\s*[=+*/×÷·−]\s*[\w()'^]+)+", text)
    return all(squash(x) in squash(ref) for x in runs)


def supported(text: str, chunk: Chunk) -> bool:
    ref = f"{chunk.section} {chunk.heading} {chunk.text}"
    if not numbers(text) <= numbers(ref):
        return False
    if overlap(text, ref) >= 0.6:
        return True
    v = rag.embed([text, ref])
    return overlap(text, ref) >= 0.35 and (v is None or float(v[0] @ v[1]) >= 0.7)


def verify_draft(draft: DraftLesson, chunks: list[Chunk], base: LessonData) -> tuple[list[Slide], list[CheckQuestion]]:
    """Keep only bullets a source supports; repair wrong source numbers; top up from the built-in writer."""
    spare = [b for s in base.slides[1:-1] for b in s.bullets]
    used: set[str] = set()
    out = []
    for d in draft.slides:
        good = []
        for b in d.bullets:
            order = ([chunks[b.source - 1]] if 1 <= b.source <= len(chunks) else []) + chunks
            c = next((c for c in order if supported(f"{b.text} {b.narration}", c)), None)
            if c is not None:
                good.append(Bullet(text=clip(b.text, 280), narration=clip(b.narration, 1100), source=src(c), column=b.column))
        for b in spare:
            if len(good) >= 3:
                break
            if b.text not in used and overlap(b.text, f"{d.title} {d.explanation}") > 0.15:
                used.add(b.text)
                good.append(b.model_copy(update={"column": 1 if d.layout == "compare" else None}))
        if len(good) < 3:
            continue
        layout = d.layout if d.layout in ("bullets", "compare", "diagram", "worked_example") else "bullets"
        cols = d.columns if layout == "compare" and d.columns and len(d.columns) == 2 and {b.column for b in good} == {0, 1} else None
        flow = [clip(x, 42) for x in d.flow[:5]] if layout == "diagram" and d.flow and len(d.flow) >= 3 else None
        if (layout == "compare" and not cols) or (layout == "diagram" and not flow):
            layout = "bullets"
        body = " ".join(c.text for c in chunks)
        out.append(Slide(slide_number=0, layout=layout, title=clip(d.title, 150), bullets=good[:5], explanation=clip(d.explanation, 1400),
                         example=clip(d.example, 1400) if overlap(d.example, body) >= 0.4 else "", key_takeaway=clip(d.key_takeaway, 580), columns=cols, flow=flow))
    worked = [s for s in out if s.layout == "worked_example"][:1] or [s for s in base.slides if s.layout == "worked_example"]
    n = len(base.slides) - 3
    content = [s for s in out if s.layout != "worked_example"][:n]
    for s in base.slides[1:-1]:
        if len(content) < n and s.layout != "worked_example" and all(overlap(s.title, c.title) < 0.6 for c in content):
            content.append(s)
    if len(content) < n:
        raise ValueError("too few supported slides")
    checks = [CheckQuestion(question=c.question, model_answer=c.model_answer, source=src(chunks[c.source - 1]) if 1 <= c.source <= len(chunks) else None)
              for c in draft.check_questions]
    return content + worked, checks


# ---------- pipeline ----------
def generate(lesson_id: str, user_id: str, offline: bool):
    """Runs in a background thread; progress is written to the lesson row and polled by the page."""
    meta = Meta()
    with SessionLocal() as db:
        lesson = db.get(Lesson, lesson_id)
        course = db.get(Course, lesson.course_id)

        def step(p: int, text: str):
            lesson.progress, lesson.stage = p, text
            db.commit()

        try:
            step(10, "Finding the notes for this topic")
            chunks = topic_chunks(db, course, lesson.topic)
            step(25, "Planning the lesson")
            base, owners = build_local(course, lesson.topic, lesson.level, lesson.duration, chunks)
            data = base
            persona = course.persona or "a clear, friendly university tutor."
            if not offline and gemini.available():
                step(35, "Writing the slides with Gemini")
                top = chunks[:14]
                n_bul = {"beginner": "3-4", "intermediate": "4", "exam": "4-5"}[lesson.level]
                try:
                    draft = run_json(prompt("build_lesson.v1", persona=persona, level=lesson.level, topic=lesson.topic, course=course.title,
                                            audience=course.audience or "university students", sources=numbered(top), n_content=len(base.slides) - 3, n_bullets=n_bul),
                                     DraftLesson, offline, meta, use_ollama=False, timeout=90)
                    step(75, "Checking every point against the sources")
                    core, checks = verify_draft(draft, top, base)
                    data = assemble(course, lesson.topic, lesson.level, draft.objectives, core, checks)
                except (AIUnavailable, ValueError) as e:
                    log.warning("online lesson fell back: %s", e)
                    note = meta.note or str(e)[:200]
                    meta = Meta(tokens_in=meta.tokens_in, tokens_out=meta.tokens_out, started=meta.started, note=note)
            if meta.provider == "local" and ollama.available():
                enhance_with_ollama(base, owners, lesson, meta, step)
                data = assemble(course, lesson.topic, lesson.level, [], base.slides[1:-1], base.check_questions)
            step(92, "Saving the lesson")
            data = LessonData.model_validate(data.model_dump())
            lesson.data = data.model_dump()
            lesson.title = data.lesson_title
            lesson.provider, lesson.model, lesson.mode = meta.provider, meta.name, meta.mode
            lesson.status, lesson.progress, lesson.stage = "draft", 100, "Ready"
            db.commit()
            off.trace(user_id, course.id, "build_lesson", meta)
        except InsufficientMaterial as e:
            lesson.status, lesson.error = "failed", str(e)
            db.commit()
            off.trace(user_id, course.id, "build_lesson", meta, error="insufficient material")
        except Exception:
            log.exception("lesson generation failed")
            db.rollback()
            lesson.status, lesson.error = "failed", "The lesson could not be built. Please try again."
            db.commit()
            off.trace(user_id, course.id, "build_lesson", meta, error="internal error")


def enhance_with_ollama(base: LessonData, owners, lesson: Lesson, meta: Meta, step):
    jobs = [(s, g) for s, g in zip(base.slides, owners) if g is not None]
    end = time.time() + settings.ollama_lesson_budget_s
    done = 0
    for i, (s, g) in enumerate(jobs):
        left = end - time.time()
        if left < 8:
            break
        step(35 + int(50 * i / len(jobs)), f"Writing slide {s.slide_number} with the local model")
        source = clip(" ".join(c.text for c in g.chunks), 2200)
        try:
            d = run_json(prompt("rewrite_slide.v1", title=s.title, topic=lesson.topic, level=lesson.level, source=source, n_bullets=len(s.bullets)),
                         MiniSlide, True, meta, timeout=left)
        except AIUnavailable:
            break
        good = []
        for b in d.bullets:
            say = grounded(b.narration, f"{s.title} {source}")
            both = f"{b.text} {say}"
            c = max(g.chunks, key=lambda c: overlap(both, c.text))
            if say and formula_ok(both, source) and supported(both, c) and 3 <= len(b.text.split()) <= 20 and all(overlap(b.text, x.text) < 0.8 for x in good):
                good.append(Bullet(text=clip(b.text.rstrip("."), 280), narration=clip(say, 1100), source=src(c)))
        for b in s.bullets:  # top up with sentences taken directly from the source
            if len(good) >= len(s.bullets):
                break
            if all(overlap(b.text, f"{x.text} {x.narration}") < 0.6 for x in good):
                good.append(b)
        if len(good) >= 3:
            s.bullets = good[:5]
            done += 1
        if overlap(d.explanation, source + " " + s.title) >= 0.5 and numbers(d.explanation) <= numbers(source):
            s.explanation = clip(d.explanation, 1400)
    if not done:
        meta.provider, meta.name = "local", Meta().name


def numbered(chunks: list[Chunk]) -> str:
    return "\n\n".join(f'<source n="{i}" file="{c.document_name}" page="{c.page or "-"}" heading="{rag.chunk_label(c)}">\n{c.text}\n</source>' for i, c in enumerate(chunks, 1))


def start(db: Session, course: Course, user: User, topic: str, level: str, duration: int) -> Lesson:
    lesson = Lesson(course_id=course.id, topic=topic.strip(), level=level, duration=duration, title=topic.strip(), created_by=user.id, stage="Starting")
    db.add(lesson)
    db.commit()
    threading.Thread(target=generate, args=(lesson.id, user.id, off.is_offline(db, user)), daemon=True).start()
    return lesson


# ---------- what the player needs ----------
def segments(slide: dict) -> list[dict]:
    """The narration script of one slide. The player, captions and voice clips all use these segments."""
    out = [{"key": "intro", "kind": "intro", "bullet": None, "text": f"{slide['title'].rstrip('.').replace(' | ', ' and ')}. {slide['explanation']}".strip()}]
    out += [{"key": f"b{i}", "kind": "bullet", "bullet": i, "text": b["narration"]} for i, b in enumerate(slide["bullets"])]
    if slide.get("example"):
        out.append({"key": "example", "kind": "example", "bullet": None, "text": slide["example"]})
    if slide.get("key_takeaway"):
        out.append({"key": "takeaway", "kind": "takeaway", "bullet": None, "text": slide["key_takeaway"]})
    for s in out:
        s["speech"] = speakable(s["text"])
        s["duration_s"] = round(max(1.5, len(s["speech"].split()) / WPM * 60), 1)
    return out


def lesson_dir(lesson_id: str):
    d = GENERATED / lesson_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def lesson_out(db: Session, lesson: Lesson, course: Course, user: User | None = None) -> dict:
    from .voice_service import clip_info

    out = {"lesson_id": lesson.id, "course_id": course.id, "course": course.title, "topic": lesson.topic, "level": lesson.level, "duration": lesson.duration,
           "title": lesson.title, "status": lesson.status, "progress": lesson.progress, "stage": lesson.stage, "error": lesson.error or None,
           "notice": course.notice or None, "model": {"provider": lesson.provider, "name": lesson.model, "mode": lesson.mode},
           "audio_status": lesson.audio_status, "created_at": lesson.created_at.isoformat() + "Z", "objectives": [], "slides": [], "check_questions": [],
           "pptx_url": f"/api/lessons/{lesson.id}/pptx", "total_duration_s": 0, "position": None}
    if lesson.data:
        out["objectives"] = lesson.data["objectives"]
        out["check_questions"] = [{"question": q["question"], "source": q["source"]} for q in lesson.data["check_questions"]]
        for s in lesson.data["slides"]:
            segs = segments(s)
            for g in segs:
                info = clip_info(lesson, s["slide_number"], g)
                g["audio"] = info
                if info:
                    g["duration_s"] = info["duration_s"]
            out["slides"].append({**s, "segments": segs})
            out["total_duration_s"] += sum(g["duration_s"] for g in segs)
        out["total_duration_s"] = round(out["total_duration_s"])
    if user and (p := db.get(LessonProgress, (user.id, lesson.id))):
        out["position"] = {"slide": p.slide, "segment": p.segment, "completed": p.completed, "check_score": p.check_score}
    return out
