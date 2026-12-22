"""Build a real, editable 16:9 PowerPoint from a lesson. Light theme by default; `klh` uses maroon and navy accents."""
import io

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Inches, Pt

from .lesson_service import segments

FONT = "Arial"
THEMES = {
    "light": dict(bg="F8FAFC", card="FFFFFF", line="E2E8F0", soft="EFF6FF", soft2="F3E8FF", accent="4F7DF3", accent2="8B5CF6", title="0F172A", text="0F172A", sub="475569", muted="64748B"),
    "klh": dict(bg="FFFFFF", card="FFFFFF", line="D9DCE8", soft="F1F3FA", soft2="FBF1F2", accent="2F3C7E", accent2="98001B", title="2F3C7E", text="1B2140", sub="475569", muted="64748B"),
}


def rgb(h):
    return RGBColor.from_string(h)


class Deck:
    def __init__(self, lesson: dict, course, topic: str, level: str, theme: str):
        self.p = Presentation()
        self.p.slide_width, self.p.slide_height = Inches(13.333), Inches(7.5)
        self.l, self.course, self.topic, self.level, self.t = lesson, course, topic, level, THEMES[theme]
        self.total = len(lesson["slides"])

    # -- primitives --
    def box(self, s, x, y, w, h, fill, line=None, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.12):
        b = s.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
        b.shadow.inherit = False
        b.fill.solid()
        b.fill.fore_color.rgb = rgb(self.t[fill])
        if line:
            b.line.color.rgb = rgb(self.t[line])
            b.line.width = Pt(1)
        else:
            b.line.fill.background()
        if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
            b.adjustments[0] = min(0.5, radius / min(w, h))
        return b

    def text(self, s, x, y, w, h, paras, size=18, color="text", bold=False, align=None, anchor=MSO_ANCHOR.TOP, gap=0):
        tb = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
        tf = tb.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = anchor
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = Emu(0)
        for i, p in enumerate(paras if isinstance(paras, list) else [paras]):
            para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            if align:
                para.alignment = align
            para.space_after = Pt(gap)
            para.line_spacing = 1.08
            for run in p if isinstance(p, list) else [(p, {})]:
                r = para.add_run()
                r.text = run[0]
                o = run[1]
                r.font.name, r.font.size, r.font.bold = FONT, Pt(o.get("size", size)), o.get("bold", bold)
                r.font.color.rgb = rgb(self.t[o.get("color", color)])
        return tb

    def base(self, title=True):
        """Uses the layout's real title placeholder so outline view and screen readers work."""
        s = self.p.slides.add_slide(self.p.slide_layouts[5])
        s.background.fill.solid()
        s.background.fill.fore_color.rgb = rgb(self.t["bg"])
        b = self.box(s, 12.03, 0.42, 0.75, 0.42, "accent2" if self.t is THEMES["klh"] else "accent", radius=0.08)
        self.label(b, "KLH", 13, "card")
        return s

    def label(self, shape, text, size, color, bold=True):
        tf = shape.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_right = Inches(0.06)
        tf.margin_top = tf.margin_bottom = Inches(0.02)
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.CENTER
        r = p.add_run()
        r.text = text
        r.font.name, r.font.size, r.font.bold = FONT, Pt(size), bold
        r.font.color.rgb = rgb(self.t[color])

    def set_title(self, s, title, x, y, w, h, size):
        t = s.shapes.title
        t.left, t.top, t.width, t.height = Inches(x), Inches(y), Inches(w), Inches(h)
        tf = t.text_frame
        tf.word_wrap = True
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = Emu(0)
        tf.text = title
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.LEFT
        r = p.runs[0]
        r.font.name, r.font.size, r.font.bold = FONT, Pt(size), True
        r.font.color.rgb = rgb(self.t["title"])

    # -- slides --
    def cover(self):
        s = self.base()
        self.box(s, 0, 0, 0.18, 7.5, "accent", shape=MSO_SHAPE.RECTANGLE)
        self.text(s, 0.95, 1.55, 9, 0.4, self.course.title, 18, "accent", True)
        self.set_title(s, self.l["lesson_title"], 0.95, 2.0, 8.2, 1.7, 42 if len(self.l["lesson_title"]) < 42 else 32)
        self.text(s, 0.95, 3.95, 8, 0.4, f"{self.level.title()} lesson  |  {self.course.cluster}", 18, "sub")
        if self.course.notice:
            self.text(s, 0.95, 4.6, 8, 0.6, self.course.notice, 14, "sub")
        self.robot(s, 9.75, 2.0)
        self.text(s, 0.95, 6.75, 10, 0.3, "KLH-AI Tutor: One Tutor, Every Course", 12, "muted")
        s.notes_slide.notes_text_frame.text = f"Welcome to this lesson on {self.topic}."

    def robot(self, s, x, y):
        t = MSO_SHAPE
        ln = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x + 1.2), Inches(y - 0.35), Inches(x + 1.2), Inches(y + 0.1))
        ln.line.color.rgb, ln.line.width = rgb(self.t["accent"]), Pt(3)
        self.box(s, x + 1.08, y - 0.5, 0.24, 0.24, "accent2", shape=t.OVAL)
        self.box(s, x, y, 2.4, 1.75, "card", "accent", radius=0.5)
        self.box(s, x + 0.28, y + 0.35, 1.84, 1.05, "soft", radius=0.35)
        for dx in (0.65, 1.45):
            self.box(s, x + dx, y + 0.65, 0.3, 0.34, "accent", shape=t.OVAL)
        self.box(s, x + 0.95, y + 1.12, 0.5, 0.09, "accent", radius=0.04)
        self.box(s, x + 0.4, y + 1.9, 1.6, 1.3, "card", "accent", radius=0.35)
        b = self.box(s, x + 0.85, y + 2.2, 0.7, 0.4, "soft", radius=0.1)
        self.label(b, "KLH", 11, "accent")

    def footer(self, s, sl):
        by_file: dict[str, list[str]] = {}
        for c in sl["citations"]:
            by_file.setdefault(c["file"], []).extend([str(c["page"])] if c["page"] else [])
        cites = "; ".join(f + (f", p. {', '.join(dict.fromkeys(pp))}" if pp else "") for f, pp in by_file.items())
        room = 150 - len(self.course.title) - len(self.topic)
        if len(cites) > room:  # the full list is always in the speaker notes
            cites = cites[:room].rsplit(",", 1)[0] + " (more in notes)"
        ln = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(0.6), Inches(6.88), Inches(12.78), Inches(6.88))
        ln.line.color.rgb, ln.line.width = rgb(self.t["line"]), Pt(1)
        self.text(s, 0.6, 6.97, 10.9, 0.3, f"{self.course.title}  |  {self.topic}" + (f"  |  Source: {cites}" if cites else ""), 11, "muted")
        self.text(s, 11.6, 6.97, 1.18, 0.3, f"{sl['slide_number']} / {self.total}", 11, "muted", align=PP_ALIGN.RIGHT)

    def bullets(self, s, x, y, w, h, items, numbered=False):
        n = len(items)
        rowh = h / n
        fits = lambda z: all(-(-len(b["text"]) * z * 0.53 // ((w - 0.6) * 72)) * z * 1.35 <= rowh * 72 for b in items)
        size = next((z for z in (20, 18, 16, 14, 12) if fits(z)), 11)
        for i, b in enumerate(items):
            cy = y + rowh * i
            if numbered:
                d = self.box(s, x, cy + 0.03, 0.4, 0.4, "accent", shape=MSO_SHAPE.OVAL)
                self.label(d, str(i + 1), 13, "card")
            else:
                self.box(s, x + 0.1, cy + 0.13, 0.12, 0.12, "accent", shape=MSO_SHAPE.OVAL)
            self.text(s, x + (0.6 if numbered else 0.42), cy, w - 0.6, rowh, b["text"], size)

    def flow(self, s, x, y, w, labels):
        n = len(labels)
        bw = (w - 0.4 * (n - 1)) / n
        for i, lab in enumerate(labels):
            bx = x + i * (bw + 0.4)
            self.label(self.box(s, bx, y, bw, 0.8, "soft", "accent"), lab, 14 if len(lab) < 26 else 12, "text")
            if i:
                self.box(s, bx - 0.31, y + 0.31, 0.22, 0.18, "accent", shape=MSO_SHAPE.RIGHT_ARROW)

    def content(self, sl):
        s = self.base()
        self.set_title(s, sl["title"], 0.6, 0.35, 11.1, 0.8, 30 if len(sl["title"]) < 50 else 24)
        self.box(s, 0.6, 1.18, 0.9, 0.05, "accent2" if self.t is THEMES["klh"] else "accent", shape=MSO_SHAPE.RECTANGLE)
        lay, ex, top = sl["layout"], sl["example"], 1.5
        if lay == "compare" and sl["columns"]:
            bot = 4.95 if ex or sl["key_takeaway"] else 6.6
            for k in (0, 1):
                x = 0.6 + k * 6.19
                self.box(s, x, top, 5.99, bot - top, "card", "line")
                self.text(s, x + 0.35, top + 0.25, 5.3, 0.4, sl["columns"][k], 18, "accent2" if k else "accent", True)
                items = [b for b in sl["bullets"] if (b["column"] or 0) == k]
                self.bullets(s, x + 0.3, top + 0.9, 5.4, bot - top - 1.05, items)
            self.notes_row(s, sl, 5.15, 1.5)
        else:
            if sl["flow"]:
                self.flow(s, 0.6, top, 12.18, sl["flow"])
                top += 1.05
            side = bool(ex) and lay not in ("summary", "objectives")
            w = 7.75 if side else 12.18
            take = sl["key_takeaway"] and lay != "objectives"
            bot = 5.65 if take else 6.6
            self.box(s, 0.6, top, w, bot - top, "card", "line")
            self.bullets(s, 0.9, top + 0.35, w - 0.5, bot - top - 0.5, sl["bullets"], lay == "worked_example")
            if side:
                self.box(s, 8.55, top, 4.23, bot - top, "soft2", radius=0.12)
                self.text(s, 8.85, top + 0.3, 3.7, 0.35, "Example", 14, "accent2", True)
                self.text(s, 8.85, top + 0.72, 3.65, bot - top - 0.9, ex, 16 if len(ex) < 230 else 13 if len(ex) < 420 else 11)
            if take:
                self.box(s, 0.6, 5.85, 12.18, 0.8, "soft")
                self.text(s, 0.9, 5.85, 11.6, 0.8, [[("Key takeaway   " if lay != "summary" else "Next   ", {"bold": True, "color": "accent"}), (sl["key_takeaway"], {})]],
                          16 if len(sl["key_takeaway"]) < 150 else 13, anchor=MSO_ANCHOR.MIDDLE)
        self.footer(s, sl)
        refs = "\n".join(f"- {c['file']}{', page ' + str(c['page']) if c['page'] else ''}" for c in sl["citations"])
        s.notes_slide.notes_text_frame.text = "\n\n".join(g["text"] for g in segments(sl)) + (f"\n\nSources:\n{refs}" if refs else "")

    def notes_row(self, s, sl, y, h):
        parts = [(k, v) for k, v in (("Example", sl["example"]), ("Key takeaway", sl["key_takeaway"])) if v]
        w = (12.18 - 0.2 * (len(parts) - 1)) / max(1, len(parts))
        for i, (k, v) in enumerate(parts):
            x = 0.6 + i * (w + 0.2)
            self.box(s, x, y, w, h, "soft2" if k == "Example" else "soft")
            self.text(s, x + 0.3, y + 0.16, w - 0.6, 0.3, k, 13, "accent2" if k == "Example" else "accent", True)
            self.text(s, x + 0.3, y + 0.5, w - 0.6, h - 0.6, v, 14 if len(v) < 200 else 11)


def build(lesson: dict, course, topic: str, level: str, theme: str = "light") -> bytes:
    d = Deck(lesson, course, topic, level, theme)
    d.p.core_properties.title = lesson["lesson_title"]
    d.p.core_properties.author = "KLH-AI Tutor"
    d.cover()
    for sl in lesson["slides"]:
        d.content(sl)
    out = io.BytesIO()
    d.p.save(out)
    return out.getvalue()
