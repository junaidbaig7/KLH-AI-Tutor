"""Provider abstraction: Gemini (cloud) -> Ollama (local model, if installed) -> caller's deterministic fallback.

Every request asks `run_json` for a validated Pydantic object. Invalid output is retried once with the validation
error in the prompt; then the next provider is tried. If none works, AIUnavailable is raised and the caller uses
its built-in fallback, so a missing key or a dead network can never break a page.
"""
import base64
import json
import logging
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import httpx
from pydantic import BaseModel, ValidationError

from ..config import settings

log = logging.getLogger("klh.ai")
PROMPTS = Path(__file__).resolve().parent.parent / "prompts"
GEMINI = "https://generativelanguage.googleapis.com/v1beta/models"


class AIUnavailable(Exception):
    pass


class ProviderError(Exception):
    pass


@dataclass
class Meta:
    provider: str = "local"
    name: str = "built-in extractive tutor"
    mode: str = "offline"
    tokens_in: int = 0
    tokens_out: int = 0
    started: float = field(default_factory=time.perf_counter)
    note: str = ""

    def model(self) -> dict:
        return {"provider": self.provider, "name": self.name, "mode": self.mode}

    def metrics(self) -> dict:
        return {"latency_ms": round((time.perf_counter() - self.started) * 1000), "tokens_in": self.tokens_in, "tokens_out": self.tokens_out}


def prompt(name: str, **kw) -> str:
    """Prompts are versioned files, e.g. prompts/answer_question.v1.txt."""
    text = (PROMPTS / f"{name}.txt").read_text()
    for k, v in kw.items():
        text = text.replace("{{" + k + "}}", str(v))
    return text


class GeminiProvider:
    name, mode = "gemini", "online"
    _pause_until = 0.0
    last_error = ""
    _check: tuple[float, bool] = (0.0, False)

    @property
    def model(self):
        return settings.gemini_model

    def configured(self) -> bool:
        return bool(settings.gemini_api_key.strip())

    def available(self) -> bool:
        return self.configured() and time.time() >= GeminiProvider._pause_until

    def reachable(self) -> bool:
        """Light, cached check used by the status badge."""
        if not self.available():
            return False
        at, ok = GeminiProvider._check
        if time.time() - at < 45:
            return ok
        try:
            r = httpx.get(f"{GEMINI}/{self.model}", headers={"x-goog-api-key": settings.gemini_api_key}, timeout=4)
            ok = r.status_code == 200
            GeminiProvider.last_error = "" if ok else self._explain(r.status_code)
        except httpx.HTTPError:
            ok = False
            GeminiProvider.last_error = "Gemini could not be reached."
        GeminiProvider._check = (time.time(), ok)
        return ok

    @staticmethod
    def _explain(code: int) -> str:
        return {400: "Gemini rejected the request or API key.", 401: "The Gemini API key is not valid.", 403: "The Gemini API key is not allowed to use this model.",
                404: "The configured Gemini model was not found.", 429: "Gemini's rate limit was reached."}.get(code, f"Gemini returned an error ({code}).")

    def complete(self, text: str, schema: dict, images=None, timeout: float | None = None) -> tuple[str, int, int]:
        parts = [{"text": text}] + [{"inline_data": {"mime_type": m, "data": base64.b64encode(b).decode()}} for m, b in images or []]
        try:
            r = httpx.post(f"{GEMINI}/{self.model}:generateContent", headers={"x-goog-api-key": settings.gemini_api_key},
                           json={"contents": [{"role": "user", "parts": parts}], "generationConfig": {"responseMimeType": "application/json"}},
                           timeout=timeout or settings.gemini_timeout_s)
        except httpx.HTTPError as e:
            GeminiProvider._pause_until = time.time() + 20
            GeminiProvider._check = (0, False)
            GeminiProvider.last_error = "Gemini could not be reached."
            raise ProviderError(type(e).__name__)
        if r.status_code != 200:
            GeminiProvider.last_error = self._explain(r.status_code)
            GeminiProvider._check = (0, False)
            GeminiProvider._pause_until = time.time() + (30 if r.status_code == 429 else 10)
            raise ProviderError(GeminiProvider.last_error)
        GeminiProvider.last_error = ""
        body = r.json()
        usage = body.get("usageMetadata", {})
        try:
            out = "".join(p.get("text", "") for p in body["candidates"][0]["content"]["parts"] if not p.get("thought"))
        except (KeyError, IndexError):
            raise ProviderError("Gemini returned no text")
        return out, usage.get("promptTokenCount", 0), usage.get("candidatesTokenCount", 0)


class OllamaProvider:
    name, mode = "ollama", "offline"
    PREFERRED = ("qwen2.5:3b", "qwen3:4b", "gemma3:4b", "llama3.2:3b", "phi", "qwen", "gemma", "llama", "mistral")
    _cache: tuple[float, str] = (0.0, "")

    @property
    def model(self) -> str:
        at, name = OllamaProvider._cache
        if time.time() - at < 30:
            return name
        name = ""
        try:
            tags = httpx.get(f"{settings.ollama_url}/api/tags", timeout=1.5).json().get("models", [])
            names = [m["name"] for m in tags if "embed" not in m["name"] and not m["name"].endswith("cloud")]
            if settings.ollama_model:
                name = next((n for n in names if n == settings.ollama_model or n.split(":")[0] == settings.ollama_model), "")
            else:
                name = next((n for p in self.PREFERRED for n in names if n.startswith(p)), names[0] if names else "")
        except (httpx.HTTPError, ValueError, KeyError):
            pass
        OllamaProvider._cache = (time.time(), name)
        return name

    def available(self) -> bool:
        return bool(self.model)

    def complete(self, text: str, schema: dict, images=None, timeout: float | None = None) -> tuple[str, int, int]:
        if images:
            raise ProviderError("The local model cannot read images")
        try:
            r = httpx.post(f"{settings.ollama_url}/api/chat", timeout=timeout or settings.ollama_timeout_s, json={
                "model": self.model, "stream": False, "format": schema, "keep_alive": "20m",
                "messages": [{"role": "user", "content": text}], "options": {"temperature": 0.2, "num_ctx": 6144, "num_predict": 1100}})
            r.raise_for_status()
            b = r.json()
            return b["message"]["content"], b.get("prompt_eval_count", 0), b.get("eval_count", 0)
        except (httpx.HTTPError, KeyError, ValueError) as e:
            raise ProviderError(type(e).__name__)


gemini, ollama = GeminiProvider(), OllamaProvider()
_ollama_lock = threading.Lock()  # one local generation at a time keeps a laptop responsive


def parse_json(text: str):
    """Safe parsing: plain JSON, fenced JSON, or the outermost object in surrounding prose."""
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        i, j = text.find("{"), text.rfind("}")
        if i >= 0 and j > i:
            return json.loads(text[i: j + 1])
        raise


def run_json(text: str, schema: type[BaseModel], offline: bool, meta: Meta, *, images=None, use_ollama=True, use_gemini=True, timeout=None):
    """Return a validated `schema` object and fill in `meta`, or raise AIUnavailable."""
    chain = ([gemini] if use_gemini and not offline and gemini.available() else []) + ([ollama] if use_ollama and not images and ollama.available() else [])
    js = schema.model_json_schema()
    for p in chain:
        ask = text + "\n\nReturn only JSON that matches this schema:\n" + json.dumps(js) if p is gemini else text
        for attempt in (1, 2):
            try:
                if p is ollama:
                    with _ollama_lock:
                        out, ti, to = p.complete(ask, js, images, timeout)
                else:
                    out, ti, to = p.complete(ask, js, images, timeout)
                meta.tokens_in += ti
                meta.tokens_out += to
                obj = schema.model_validate(parse_json(out))
                meta.provider, meta.name, meta.mode = p.name, p.model, p.mode
                return obj
            except (ValidationError, json.JSONDecodeError) as e:
                log.warning("%s output invalid (attempt %d)", p.name, attempt)
                ask += f"\n\nYour previous reply was invalid: {str(e)[:400]}\nReply again with corrected JSON only."
            except ProviderError as e:
                log.warning("%s failed: %s", p.name, e)
                meta.note = str(e)
                break
    raise AIUnavailable(meta.note or "No AI provider is available")


def status(offline_user: bool, kill_switch: bool) -> dict:
    local = ollama.model
    off = offline_user or kill_switch
    online = not off and gemini.reachable()
    if online:
        state, label, detail = "online", "Online AI", f"Lessons and answers use Gemini ({gemini.model})."
    elif off or local:
        state, label = "offline", "Offline mode"
        why = "An administrator switched cloud AI off." if kill_switch else "You switched cloud AI off." if offline_user else \
            "No Gemini API key is configured." if not gemini.configured() else gemini.last_error or "Gemini could not be reached."
        detail = f"{why} " + (f"The local model {local} on this computer is used instead." if local else "The built-in tutor uses text taken directly from the course sources.")
    else:
        state, label = "unavailable", "AI unavailable"
        detail = ("No Gemini API key is configured" if not gemini.configured() else gemini.last_error or "Gemini could not be reached") + \
            ". The built-in tutor uses text taken directly from the course sources."
    return {"state": state, "label": label, "detail": detail, "gemini_configured": gemini.configured(), "gemini_model": gemini.model,
            "local_model": local or None, "offline_mode": offline_user, "kill_switch": kill_switch}
