"""Recorded voice clips with the voice built into macOS (`say`). One clip per narration line, with its real duration.

Optional: the player uses the browser's own speech by default. No model download, works offline.
"""
import hashlib
import json
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor

from ..config import settings
from ..database import SessionLocal
from ..models import Lesson
from . import offline_service as off
from .ai_service import Meta


def available() -> bool:
    return bool(shutil.which("say") and shutil.which("afinfo"))


def _hash(speech: str) -> str:
    return hashlib.sha1(f"{settings.tts_voice}|{settings.tts_rate}|{speech}".encode()).hexdigest()[:16]


def _file(lesson_id: str, slide: int, key: str, speech: str):
    from .lesson_service import GENERATED

    return GENERATED / lesson_id / "audio" / f"s{slide}-{key}-{_hash(speech)}.m4a"


def clip_info(lesson: Lesson, slide: int, seg: dict) -> dict | None:
    """The file name contains a hash of the text, so editing a line makes its old clip stop matching."""
    f = _file(lesson.id, slide, seg["key"], seg["speech"])
    meta = f.with_suffix(".json")
    if not meta.exists():
        return None
    return {"url": f"/api/lessons/{lesson.id}/audio/{f.name}", "duration_s": json.loads(meta.read_text())["duration_s"]}


def _record(args) -> float:
    lesson_id, slide, key, speech = args
    f = _file(lesson_id, slide, key, speech)
    if f.with_suffix(".json").exists():
        return 0
    f.parent.mkdir(parents=True, exist_ok=True)
    # Text goes through stdin, never the command line; [[...]] would be read as speech commands
    text = speech.replace("[[", " ").replace("]]", " ")
    subprocess.run(["say", "-v", settings.tts_voice, "-r", str(settings.tts_rate), "-o", str(f), "--file-format=m4af", "--data-format=aac", "-f", "-"],
                   input=text.encode(), check=True, capture_output=True, timeout=90)
    info = subprocess.run(["afinfo", str(f)], capture_output=True, text=True, timeout=20).stdout
    m = re.search(r"estimated duration: ([\d.]+)", info)
    if not m:
        raise RuntimeError("clip has no duration")
    dur = round(float(m[1]), 2)
    f.with_suffix(".json").write_text(json.dumps({"duration_s": dur}))
    return dur


def record_lesson(lesson_id: str, user_id: str | None):
    from .lesson_service import segments

    with SessionLocal() as db:
        lesson = db.get(Lesson, lesson_id)
        jobs = [(lesson.id, s["slide_number"], g["key"], g["speech"]) for s in lesson.data["slides"] for g in segments(s)]
        meta = Meta(provider="macos", name=f"say/{settings.tts_voice}")
        try:
            with ThreadPoolExecutor(3) as ex:
                total = sum(ex.map(_record, jobs))
            keep = {_file(*j).stem for j in jobs}
            for f in (_file(*jobs[0]).parent).iterdir():
                if f.stem not in keep:
                    f.unlink()
            lesson.audio_status = "ready"
            off.trace(user_id, lesson.course_id, "record_voice", meta, audio_s=round(total, 1))
        except (subprocess.SubprocessError, RuntimeError, OSError) as e:
            lesson.audio_status = "failed"
            off.trace(user_id, lesson.course_id, "record_voice", meta, error=type(e).__name__)
        db.commit()
