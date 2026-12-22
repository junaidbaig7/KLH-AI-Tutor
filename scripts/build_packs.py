"""Rebuild the three demo course packs in courses/ from the plain-text notes in scripts/pack_sources/.

Run: backend/.venv/bin/python scripts/build_packs.py
"""
import html
import json
import re
import shutil
import sys
from pathlib import Path

import pymupdf
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from app.services.documents import extract_chunks  # noqa: E402

CSS = "body{font-family:sans-serif;font-size:11.5pt;color:#0f172a;line-height:1.5} h1{font-size:21pt;color:#3b6de0} h2{font-size:14.5pt} p{margin-top:8pt}"
PACKS = {
    "artificial-intelligence": dict(title="Artificial Intelligence", cluster="Computer Science", icon="brain", color="blue", audience="Second-year undergraduate students",
        description="How machines learn from data, search for solutions, and how we judge whether they work.",
        persona="a friendly AI lecturer. You explain ideas with everyday examples before you use formulas."),
    "probability-statistics": dict(title="Probability and Statistics", cluster="Mathematics", icon="sigma", color="lavender", audience="First-year undergraduate students",
        description="Reason about chance, summarise data, and decide what a sample really tells you.",
        persona="a patient statistics tutor. You state each rule in words, then apply it to small numbers."),
    "digital-electronics": dict(title="Digital Electronics", cluster="Electronics", icon="circuit", color="mint", audience="Second-year electronics students",
        description="From logic gates to counters: how circuits calculate, choose and remember.",
        persona="a practical electronics lab tutor. You connect each rule to what a circuit does."),
}
FOOT = "KLH-AI Tutor demo notes. Self-written, CC BY 4.0."


def make_pdf(md: Path, out: Path, title: str):
    """One section per page, so a page citation points to exactly one idea."""
    pages, topic = [], ""
    for block in re.split(r"\n(?=#)", md.read_text().strip()):
        head, _, body = block.partition("\n")
        if head.startswith("# "):
            topic = head[2:]
            first = True
        else:
            h1 = f"<h1>{html.escape(topic)}</h1>" if first else ""
            first = False
            sents = re.split(r"(?<=[.?])\s+(?=[A-Z])", body.strip())
            paras = [" ".join(sents[i: i + 3]) for i in range(0, len(sents), 3)]
            pages.append(f"{h1}<h2>{html.escape(head[3:])}</h2>" + "".join(f"<p>{html.escape(p)}</p>" for p in paras))
    doc = pymupdf.open()
    for i, h in enumerate(pages, 1):
        page = doc.new_page(width=420, height=595)
        spare, _ = page.insert_htmlbox(pymupdf.Rect(42, 58, 378, 530), h, css=CSS)
        assert spare >= 0, f"page {i} of {md.name} overflows"
        page.insert_text((42, 36), title, fontsize=8, color=(0.4, 0.45, 0.55))
        page.insert_text((42, 566), f"{FOOT}   Page {i}", fontsize=8, color=(0.4, 0.45, 0.55))
    doc.set_metadata({"title": f"{title}: {md.stem.replace('_', ' ')}", "author": "KLH-AI Tutor"})
    doc.subset_fonts()
    doc.save(out, garbage=4, deflate=True)


for cid, cfg in PACKS.items():
    src, dst = ROOT / "scripts/pack_sources" / cid, ROOT / "courses" / cid
    (dst / "sources").mkdir(parents=True, exist_ok=True)
    (dst / "eval").mkdir(exist_ok=True)
    topics, sources, where = [], [], {}
    for md in sorted(src.glob("*.md")):
        topics += re.findall(r"^# (.+)$", md.read_text(), re.M)
        out = dst / "sources" / f"{md.stem}.pdf"
        make_pdf(md, out, cfg["title"])
        chunks, pages, _ = extract_chunks(out)
        want = re.findall(r"^## (.+)$", md.read_text(), re.M)
        got = list(dict.fromkeys(c["heading"] for c in chunks))
        assert [w for w in want] == got, f"headings changed in {out.name}: {set(want) ^ set(got)}"
        where |= {(md.stem, c["heading"]): c["page"] for c in chunks}
        sources.append(dict(file=out.name, title=f"{cfg['title']} notes: {md.stem}", licence="CC BY 4.0 (self-written)", url="", pages=pages))
    for f in src.glob("*.csv"):
        shutil.copy(f, dst / "sources" / f.name)
        sources.append(dict(file=f.name, title=f"{cfg['title']} glossary", licence="CC BY 4.0 (self-written)", url="", records=len(f.read_text().splitlines()) - 1))
    ev = []
    for line in (src / "eval.txt").read_text().splitlines():
        q, f, h = (x.strip() for x in line.rsplit("|", 2))
        ev.append(json.dumps(dict(question=q, file=f"{f}.pdf", page=where[(f, h)])))
    (dst / "eval/questions.jsonl").write_text("\n".join(ev) + "\n")
    quiz = []
    for line in (src / "quiz.txt").read_text().splitlines():
        parts = [p.strip() for p in re.split(r" \| (?![^(]*\))", line)]
        assert len(parts) == 8 and parts[0] in topics, line
        quiz.append(dict(topic=parts[0], difficulty=parts[1], question=parts[2], options=parts[3:7], answer=0, explanation=parts[7]))
    (dst / "quiz.yaml").write_text(yaml.safe_dump(quiz, sort_keys=False, allow_unicode=True, width=200))
    course = dict(id=cid, **cfg, notice="", topics=topics, published=True, sources=sources,
                  teach=dict(slides="6-8", voice="en-IN, calm, 145 words per minute", layouts=["objectives", "bullets", "compare", "diagram", "worked_example", "summary"]),
                  refuse_when="no source supports the answer")
    (dst / "course.yaml").write_text(yaml.safe_dump(course, sort_keys=False, allow_unicode=True, width=200))
    print(cid, "|", len(topics), "topics |", [s.get("pages") or f"{s['records']} records" for s in sources], "|", len(ev), "eval |", len(quiz), "quiz")
