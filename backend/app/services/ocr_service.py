"""Read handwriting: Gemini when online, else Apple's built-in Vision text recognition. Never claimed to be exact."""
import io
import logging

from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel

from .ai_service import AIUnavailable, Meta, prompt, run_json

log = logging.getLogger("klh.ocr")
Image.MAX_IMAGE_PIXELS = 50_000_000


class Read(BaseModel):
    text: str


def clean_image(data: bytes) -> bytes:
    """Check that the bytes really are a PNG or JPEG, fix rotation, limit size, drop metadata."""
    try:
        im = Image.open(io.BytesIO(data))
        if im.format not in ("PNG", "JPEG"):
            raise ValueError("Upload a PNG, JPG or JPEG image.")
        im = ImageOps.exif_transpose(im).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise ValueError("This file is not a readable PNG or JPG image.")
    im.thumbnail((2200, 2200))
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()


def apple_vision(png: bytes) -> str | None:
    try:
        import Vision
        from Foundation import NSData
    except ImportError:
        return None
    try:
        req = Vision.VNRecognizeTextRequest.alloc().init()
        req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
        req.setUsesLanguageCorrection_(True)
        handler = Vision.VNImageRequestHandler.alloc().initWithData_options_(NSData.dataWithBytes_length_(png, len(png)), None)
        ok, err = handler.performRequests_error_([req], None)
        if not ok:
            log.warning("Vision failed: %s", err)
            return None
        rows = []
        for o in req.results() or []:
            box = o.boundingBox()
            rows.append((round(1 - box.origin.y - box.size.height, 3), box.origin.x, str(o.topCandidates_(1)[0].string())))
        rows.sort()
        return "\n".join(r[2] for r in rows)
    except Exception:
        log.exception("Vision OCR error")
        return None


def read_image(png: bytes, offline: bool, meta: Meta) -> tuple[str, str]:
    """Returns (text, engine). Empty text means the student should type the answer."""
    try:
        r = run_json(prompt("read_image.v1"), Read, offline, meta, images=[("image/png", png)], timeout=30)
        return r.text.strip(), f"Gemini ({meta.name})"
    except AIUnavailable:
        pass
    text = apple_vision(png)
    meta.provider, meta.name, meta.mode = "local", "Apple Vision OCR" if text is not None else "manual entry", "offline"
    return (text or "").strip(), "Apple Vision text recognition" if text is not None else "none"
