"""Read course files, keep page numbers and headings, and split them into chunks."""
import csv
import io
import json
import re
import statistics
from html.parser import HTMLParser
from pathlib import Path

import pymupdf

from ..utils.text import sentences, strip_injections

ALLOWED = {".pdf", ".txt", ".md", ".csv", ".json", ".html", ".htm"}
CHUNK_CHARS = 900
# PDFs often store "fi" as one glyph and hyphenate with a soft hyphen; both would break search
LIGATURES = str.maketrans({"ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl", "\u00ad": "", "\u00a0": " ", "\u200b": ""})


def check_file(name: str, data: bytes) -> str:
    """Validate type by extension and by content. Returns the extension or raises ValueError."""
    ext = Path(name).suffix.lower()
    if ext not in ALLOWED:
        raise ValueError(f"{ext or 'This file type'} is not supported. Use PDF, TXT, MD, CSV, JSON or HTML.")
    if not data:
        raise ValueError("The file is empty.")
    if ext == ".pdf":
        if b"%PDF-" not in data[:1024]:
            raise ValueError("This file is named .pdf but is not a PDF.")
    else:
        if b"\x00" in data[:4096]:
            raise ValueError("This file does not contain readable text.")
        try:
            data.decode("utf-8")
        except UnicodeDecodeError:
            try:
                data.decode("cp1252")
            except UnicodeDecodeError:
                raise ValueError("The text encoding could not be read. Save the file as UTF-8.")
    return ext


class _HTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "nav", "footer", "head"):
            self.skip += 1
        elif tag in ("h1", "h2", "h3"):
            self.out.append("\n\n" + "#" * int(tag[1]) + " ")
        elif tag in ("p", "li", "div", "br", "tr"):
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "nav", "footer", "head"):
            self.skip = max(0, self.skip - 1)
        elif tag in ("h1", "h2", "h3"):
            self.out.append("\n")

    def handle_data(self, d):
        if not self.skip:
            self.out.append(d)


def _read_pdf(path: Path) -> tuple[list[dict], int]:
    """Yield {page, level, text} blocks. Headings are found by font size, so any PDF works."""
    blocks = []
    with pymupdf.open(path) as doc:
        if doc.needs_pass:
            raise ValueError("This PDF is password protected.")
        sizes = []
        raw = []
        for pno, page in enumerate(doc, 1):
            h = page.rect.height
            for b in page.get_text("dict")["blocks"]:
                for ln in b.get("lines", []):
                    spans = [s for s in ln["spans"] if s["text"].strip()]
                    if not spans:
                        continue
                    text = "".join(s["text"] for s in ln["spans"]).translate(LIGATURES).strip()
                    size = max(s["size"] for s in spans)
                    bold = all(s["flags"] & 16 or "bold" in s["font"].lower() for s in spans)
                    y = ln["bbox"][1]
                    raw.append([pno, text, size, bold, y / h, b["number"]])
                    sizes += [round(size, 1)] * len(text)
        body = statistics.mode(sizes) if sizes else 11
        # Running headers and footers repeat at the same place on many pages
        edge = {}
        for p, t, *_, y, _b in raw:
            if y < 0.08 or y > 0.9:
                key = re.sub(r"\d+", "#", t)
                edge.setdefault(key, set()).add(p)
        last = None
        for p, t, size, bold, y, bn in raw:
            if (y < 0.08 or y > 0.9) and (len(edge.get(re.sub(r"\d+", "#", t), ())) > 1 or re.fullmatch(r"[\W\d]*(page)?[\W\d]*", t, re.I)):
                continue
            words = len(t.split())
            level = 0
            if words <= 14 and not t.endswith((".", ",", ";")) and re.search(r"[A-Za-z]{3}", t):
                if size >= body * 1.5:
                    level = 1
                elif size >= body * 1.12 or (bold and words <= 9 and t[0].isupper()):
                    level = 2
            if last and last["level"] == level and last["page"] == p and (level == 0 or last["bn"] == bn):
                joiner = "" if last["text"].endswith("-") and t[:1].islower() else " "
                last["text"] = (last["text"][:-1] if joiner == "" else last["text"]) + joiner + t
            else:
                last = {"page": p, "level": level, "text": t, "bn": bn}
                blocks.append(last)
        return blocks, doc.page_count


def _read_text(text: str, ext: str) -> list[dict]:
    if ext in (".html", ".htm"):
        p = _HTML()
        p.feed(text)
        text = "".join(p.out)
    if ext == ".csv":
        rows = [r for r in csv.reader(io.StringIO(text)) if any(c.strip() for c in r)]
        if not rows:
            return []
        head, out = rows[0], []
        for r in rows[1:]:
            pairs = [(h.strip(), c.strip()) for h, c in zip(head, r) if c.strip()]
            if not pairs:
                continue
            # First column names the record; the rest reads as sentences
            body = " ".join(c if c.endswith(".") and len(c.split()) > 4 else f"{h}: {c}." for h, c in pairs[1:])
            out.append({"page": None, "level": 2, "text": pairs[0][1]})
            out.append({"page": None, "level": 0, "text": f"{pairs[0][1]}: {body[:1].lower() + body[1:]}" if body else pairs[0][1]})
        return out
    if ext == ".json":
        try:
            obj = json.loads(text)
        except json.JSONDecodeError as e:
            raise ValueError(f"Invalid JSON: {e}")
        recs = obj if isinstance(obj, list) else obj.get("records", [obj]) if isinstance(obj, dict) else [obj]
        out = []
        for r in recs:
            if isinstance(r, dict):
                vals = list(r.items())
                out.append({"page": None, "level": 2, "text": str(vals[0][1])[:90]})
                out.append({"page": None, "level": 0, "text": " ".join(f"{k}: {v}." for k, v in vals[1:])})
            else:
                out.append({"page": None, "level": 0, "text": str(r)})
        return out
    out = []
    for para in re.split(r"\n\s*\n|\n(?=#)", text):
        para = para.strip()
        if not para:
            continue
        m = re.match(r"^(#{1,6})\s+(.+?)(?:\n|$)(.*)", para, re.S)
        if m:
            out.append({"page": None, "level": 1 if len(m[1]) == 1 else 2, "text": m[2].strip()})
            para = m[3].strip()
        if para:
            out.append({"page": None, "level": 0, "text": re.sub(r"[*_`]{1,2}", "", re.sub(r"\s*\n\s*", " ", para))})
    return out


def extract_chunks(path: Path) -> tuple[list[dict], int, int]:
    """Returns (chunks, pages, removed_instruction_count)."""
    ext = path.suffix.lower()
    if ext == ".pdf":
        blocks, pages = _read_pdf(path)
    else:
        data = path.read_bytes()
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252")
        blocks, pages = _read_text(text, ext), 0

    chunks: list[dict] = []
    removed = 0
    section = heading = ""
    buf, page = "", None

    def flush():
        nonlocal buf, removed
        clean, n = strip_injections(buf)
        removed += n
        clean = re.sub(r"\s+", " ", clean).strip()
        buf = ""
        if len(clean) < 25:
            return
        cur = ""
        for s in sentences(clean):
            if cur and len(cur) + len(s) > CHUNK_CHARS:
                chunks.append({"page": page, "section": section, "heading": heading, "text": cur})
                cur = sentences(cur)[-1] if len(sentences(cur)[-1]) < 200 else ""  # one-sentence overlap
            cur = f"{cur} {s}".strip()
        if cur:
            chunks.append({"page": page, "section": section, "heading": heading, "text": cur})

    for b in blocks:
        if b["level"]:
            flush()
            title, n = strip_injections(b["text"])
            removed += n
            if b["level"] == 1:
                section, heading = title[:120], ""
            else:
                heading = title[:120]
            page = b["page"]
        else:
            if buf and b["page"] != page:
                flush()
            page = b["page"]
            buf += " " + b["text"]
    flush()
    return chunks, pages, removed
