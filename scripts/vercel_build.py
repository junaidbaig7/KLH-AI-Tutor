"""Vercel build step: put the small search model (64 MB) into the function bundle, because the disk is read-only at run time.

The download cache links one file from several places and Vercel counts every link, so only a plain copy is kept.
"""
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from fastembed import TextEmbedding  # noqa: E402

from app.config import BUNDLED_MODEL, settings  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    TextEmbedding(settings.embedding_model, cache_dir=tmp)
    snapshot = next(p for p in Path(tmp).rglob("*.onnx") if "snapshots" in p.parts).parent
    shutil.rmtree(BUNDLED_MODEL, ignore_errors=True)
    shutil.copytree(snapshot, BUNDLED_MODEL)  # follows the links
m = TextEmbedding(settings.embedding_model, specific_model_path=str(BUNDLED_MODEL))
assert len(next(iter(m.embed(["ready"])))) == 384
print("Search model is ready:", sum(f.stat().st_size for f in BUNDLED_MODEL.rglob("*") if f.is_file()) // 1_000_000, "MB")
