"""Small text helpers shared by retrieval, the offline generators and scoring."""
import re

STOP = set("""a an the and or but if then than so as of in on at to for from by with without into onto over under about
is are was were be been being am do does did done has have had having can could should would may might must will shall
it its this that these those there here they them their he she his her you your we our i me my us who whom which what
when where why how not no nor only just also very more most such other some any each every all both few own same too
between during before after above below up down out off again further once because while until against""".split())

ABBR = re.compile(r"\b(e\.g|i\.e|vs|etc|Dr|Mr|Mrs|Ms|Fig|Eq|No|pp|p|cf|al|approx)\.", re.I)
ANAPHORA = re.compile(r"^(this|that|these|those|it|its|they|their|he|she|such|however|therefore|thus|hence|also|but|and|so|then|here|as a result|in this|for example|for instance|in short|otherwise|both|the (?:same|latter|former|result))\b", re.I)
EXAMPLE = re.compile(r"\b(for example|for instance|e\.g\.|suppose|consider|imagine|such as)\b", re.I)
TAKEAWAY = re.compile(r"^(in short|in summary|remember|key point|the key (?:idea|point)|overall)\b[,:]?\s*", re.I)

INJECTION = re.compile(
    r"(ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+)*(?:previous|prior|above|earlier|system)?\s*(?:instructions?|prompts?|rules)"
    r"|you are now\s+(?:a|an|the)\b|system prompt|reveal\s+(?:the|your)\s+(?:prompt|api|key|secret|instructions)"
    r"|do not (?:cite|mention) (?:the )?sources?|respond only with|act as (?:a|an) (?:unrestricted|different)|</?(?:system|assistant)>",
    re.I,
)


def stem(w: str) -> str:
    for suf in ("isation", "ization", "ational", "ations", "ation", "ingly", "ments", "ment", "ness", "ities", "ity",
                "ies", "ing", "ions", "ion", "ers", "er", "ed", "es", "ly", "al", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 4:
            w = w[: -len(suf)]
            break
    return w[:-1] if len(w) > 4 and w[-1] in "ey" else w


def tokens(text: str) -> list[str]:
    text = re.sub(r"\b([a-z])-(?=[a-z]{2})", r"\1", text.lower())  # keep "p-value" and "z-score" as one term
    text = re.sub(r"\b([a-z])(\*|\+\+|#)", lambda m: m[1] + {"*": "star", "++": "plusplus", "#": "sharp"}[m[2]], text)  # A*, C++, C#
    return [stem(w) for w in re.findall(r"[a-z0-9]+(?:'[a-z]+)?", text) if w not in STOP and (len(w) > 1 or w.isdigit())]


def sentences(text: str) -> list[str]:
    t = re.sub(r"\s+", " ", text).strip()
    t = ABBR.sub(lambda m: m.group(1) + "\u0001", t)
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"“(])", t)
    return [p.replace("\u0001", ".").strip() for p in parts if len(p.strip()) > 2]


def strip_injections(text: str) -> tuple[str, int]:
    """Drop sentences that try to instruct the model. Returns clean text and how many were removed."""
    if not INJECTION.search(text):
        return text, 0
    out, removed = [], 0
    for line in text.split("\n"):
        keep = []
        for s in re.split(r"(?<=[.!?])\s+", line):
            if INJECTION.search(s):
                removed += 1
            else:
                keep.append(s)
        out.append(" ".join(keep))
    return "\n".join(out), removed


def overlap(a: str, b: str) -> float:
    """Share of a's content words that also occur in b."""
    ta, tb = set(tokens(a)), set(tokens(b))
    return len(ta & tb) / len(ta) if ta else 0.0


def shorten(sentence: str, limit: int = 15) -> str:
    """Turn a sentence into a slide bullet by cutting at a natural clause boundary (never mid-thought)."""
    s = TAKEAWAY.sub("", sentence).strip().rstrip(".")
    words = s.split()
    if len(words) > limit:
        for m in reversed(list(re.finditer(r"(?:[,;:]| –| —)\s| (?:because|so that|which|while|whereas|when|although) ", s))):
            left = s[: m.start()].strip()
            if 5 <= len(left.split()) <= limit + 3 and left.count("(") == left.count(")") \
                    and not re.match(r"^(if|when|because|although|while|after|before|once|given|in|for|with|as|by|to)\b", left, re.I):
                s = left
                break
    return s[:1].upper() + s[1:]


_SPEECH = [
    (re.compile(r"P\(([^|()]+)\|([^()]+)\)"), r"the probability of \1 given \2"),
    (re.compile(r"P\(([^()]+)\)"), r"the probability of \1"),
    (re.compile(r"\b([A-Z])'"), r"NOT \1"),
    (re.compile(r"\be\.g\."), "for example"), (re.compile(r"\bi\.e\."), "that is"), (re.compile(r"\bvs\.?(?=\s)"), "versus"),
    (re.compile(r"(?<=\w)\^2|²"), " squared"),
    (re.compile(r"(?<=\d)-(?=\d)"), " minus "),
]
_SYMBOLS = {"×": " times ", "÷": " divided by ", "=": " equals ", "≥": " is at least ", "≤": " is at most ", "≠": " is not equal to ",
            "≈": " is about ", "→": " to ", "∩": " and ", "∪": " or ", "⊕": " exclusive or ", "√": " square root of ", "μ": " mu ",
            "σ": " sigma ", "α": " alpha ", "Σ": " sum of ", "%": " percent", "<": " is less than ", ">": " is greater than ",
            "+": " plus ", "·": " dot ", "−": " minus "}


def speakable(text: str) -> str:
    for rx, rep in _SPEECH:
        text = rx.sub(rep, text)
    for k, v in _SYMBOLS.items():
        text = text.replace(k, v)
    return re.sub(r"\s+", " ", text).strip()
