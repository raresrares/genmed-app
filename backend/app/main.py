"""genMed Production FastAPI Application (Sprint 2)."""
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse

from .config import settings
from .db import init_db
from .rag import rag_engine
from .routers import admin_ui, ai, auth, billing, content, sync

logger = logging.getLogger("genmed")
STATIC_PAGES_DIR = Path(__file__).resolve().parent / "static_pages"

GENMED_CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
    "connect-src 'self'; font-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; "
    "form-action 'self'; frame-ancestors 'none'"
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    rag_engine.load()
    yield


_is_prod = settings.env.lower() == "production"
app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    res = await call_next(request)
    res.headers.setdefault("X-Content-Type-Options", "nosniff")
    res.headers.setdefault("Referrer-Policy", "no-referrer")
    res.headers.setdefault("X-Frame-Options", "DENY")
    if request.url.path.startswith("/genmed") or request.url.path in ("/", "/termeni", "/confidentialitate"):
        res.headers.setdefault("Content-Security-Policy", GENMED_CSP)
    return res


@app.exception_handler(Exception)
async def safe_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled server exception: %s", type(exc).__name__)
    return JSONResponse(status_code=500, content={"error": "Eroare internă de server."})


app.include_router(auth.router)
app.include_router(sync.router)
app.include_router(content.router)
app.include_router(ai.router)
app.include_router(billing.router)
app.include_router(admin_ui.router)


@app.get("/health")
def health():
    rag_engine.load()
    return {
        "status": "ok",
        "version": settings.app_version,
        "questions": len(rag_engine.questions),
        "chapters": len(rag_engine.chapters),
        "llm": rag_engine.llm_status(),
    }


@app.get("/")
def landing_page():
    target = STATIC_PAGES_DIR / "landing.html"
    if target.is_file():
        return FileResponse(target, media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-cache"})
    return RedirectResponse(url="/genmed/", status_code=302)


@app.get("/termeni")
def terms_page():
    return FileResponse(STATIC_PAGES_DIR / "termeni.html", media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-cache"})


@app.get("/confidentialitate")
def privacy_page():
    return FileResponse(STATIC_PAGES_DIR / "confidentialitate.html", media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-cache"})


@app.get("/static/{filename}")
def serve_landing_asset(filename: str):
    target = (STATIC_PAGES_DIR / filename).resolve()
    if not target.is_file() or not target.is_relative_to(STATIC_PAGES_DIR.resolve()) or target.suffix not in (".css", ".js", ".svg", ".png"):
        return JSONResponse(status_code=404, content={"error": "not found"})
    return FileResponse(target, headers={"Cache-Control": "public, max-age=3600"})


@app.get("/genmed")
def genmed_slash():
    return RedirectResponse(url="/genmed/", status_code=301)


@app.get("/genmed/{path:path}")
def serve_web_pwa(path: str):
    web_root = Path(settings.web_dir).resolve()
    target = (web_root / (path or "index.html")).resolve()
    if not target.is_relative_to(web_root):
        return JSONResponse(status_code=404, content={"error": "not found"})
    if not target.is_file() and "." not in Path(path).name:
        target = web_root / "index.html"
    if not target.is_file():
        return JSONResponse(status_code=404, content={"error": "not found"})
    return FileResponse(target, headers={"Cache-Control": "no-cache"})
