import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import seed
from .config import settings
from .database import init_db, start_lock
from .routers import auth, courses, faculty, lessons, practice, system
from .services import rag_service
from .services.lesson_service import InsufficientMaterial

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # request URLs stay out of the log
log = logging.getLogger("klh")


@asynccontextmanager
async def lifespan(_: FastAPI):
    with start_lock():
        init_db()
        seed.run()
    rag_service.embed(["warm up"])
    log.info("KLH-AI Tutor is ready")
    yield


app = FastAPI(title="KLH-AI Tutor API", version="1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()], allow_credentials=False,
                   allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])


@app.middleware("http")
async def limits(request: Request, call_next):
    size = request.headers.get("content-length")
    if size and size.isdigit() and int(size) > (settings.max_upload_mb + 1) * 1024 * 1024:
        return error(413, f"The upload is larger than the {settings.max_upload_mb} MB limit.")
    r = await call_next(request)
    r.headers["X-Content-Type-Options"] = "nosniff"
    return r


def error(code: int, message: str, fields=None):
    return JSONResponse({"error": {"code": code, "message": message, "fields": fields}}, code)


@app.exception_handler(HTTPException)
async def _http(_, e: HTTPException):
    return error(e.status_code, str(e.detail))


@app.exception_handler(404)
async def _404(_, e):
    return error(404, getattr(e, "detail", None) if getattr(e, "detail", "Not Found") != "Not Found" else "This address does not exist.")


@app.exception_handler(RequestValidationError)
async def _invalid(_, e: RequestValidationError):
    fields = {str(x["loc"][-1]): x["msg"].removeprefix("Value error, ") for x in e.errors()}
    return error(422, "; ".join(f"{k.replace('_', ' ')}: {v}" for k, v in fields.items())[:400], fields)


@app.exception_handler(InsufficientMaterial)
async def _material(_, e: InsufficientMaterial):
    return error(422, str(e))


@app.exception_handler(Exception)
async def _crash(_, e: Exception):
    log.exception("Unhandled error", exc_info=e)
    return error(500, "Something went wrong on the server. Please try again.")


for r in (auth, courses, lessons, practice, faculty, system):
    app.include_router(r.router, prefix="/api")
app.include_router(system.health)
