"""Gated Content v2 serving, legal-scrubbed Search, Question Error Reports & Admin Triage."""
import re
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import QuestionReport, User
from ..rag import rag_engine
from ..security import client_ip, get_admin_user, get_optional_user, store, user_entitlement

router = APIRouter(tags=["content"])

FREE_PREVIEW_CHAPTERS = {"c13", "c0"}  # Default Cap 8 Sepsis & Cap 10 ATI free preview chapters


def free_chapters_set() -> set[str]:
    parsed = {c.strip() for c in (settings.free_preview_chapters or "").split(",") if c.strip()}
    return parsed or set(FREE_PREVIEW_CHAPTERS)


@router.get("/api/paragraphs")
@router.get("/api/v1/paragraphs")
def paragraphs_removed():
    """Textbook prose is never redistributed."""
    raise HTTPException(
        status_code=410,
        detail="Textul integral al manualelor nu este distribuit în aplicație. Folosește Book-Companion cu manualul tipărit.",
    )


@router.get("/api/v1/content/access")
def content_access(user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    tier, expires_at = user_entitlement(db, user)
    return {
        "tier": tier,
        "expires_at": expires_at,
        "paywall_enforced": bool(settings.enforce_content_paywall),
        "free_chapters": sorted(free_chapters_set()),
    }


@router.get("/genmed/content/{filename}")
@router.get("/api/v1/content/{filename}")
def serve_content_file(
    filename: str,
    request: Request,
    response: Response,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if not re.fullmatch(r"content-[a-z0-9-]+\.json", filename):
        raise HTTPException(status_code=404, detail="Fișier inexistent.")
    f = (Path(settings.content_dir) / filename).resolve()
    if not f.is_file() or not f.is_relative_to(Path(settings.content_dir).resolve()):
        raise HTTPException(status_code=404, detail="Fișier de conținut lipsă.")

    tier, _ = user_entitlement(db, user)
    free_set = free_chapters_set()
    chapter_match = re.fullmatch(r"content-(?:questions|chapter)-([a-z0-9-]+)\.json", filename)
    is_gated_chapter = bool(chapter_match and chapter_match.group(1) not in free_set)

    if settings.enforce_content_paywall and is_gated_chapter and tier == "free":
        return JSONResponse(
            status_code=402,
            content={
                "error": "Capitol disponibil în genMed Pro. Activează abonamentul pentru acces la toate cele 39 de capitole.",
                "code": "pro_required",
                "chapter": chapter_match.group(1),
            },
            headers={"X-GenMed-Tier": tier, "Cache-Control": "no-store", "Vary": "Cookie, Authorization"},
        )

    response.headers["X-GenMed-Tier"] = tier
    if settings.enforce_content_paywall and is_gated_chapter:
        response.headers["Cache-Control"] = "private, max-age=3600"
        response.headers["Vary"] = "Cookie, Authorization"
    elif "v=" in str(request.url.query):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        response.headers["Cache-Control"] = "no-cache"
    return Response(content=f.read_bytes(), media_type="application/json; charset=utf-8", headers=dict(response.headers))


@router.get("/api/v1/search")
@router.get("/api/search")
def search(
    q: str = Query(min_length=1, max_length=200),
    kind: str = Query(default="all", pattern="^(all|paragraphs|questions)$"),
    cid: str | None = Query(default=None),
    limit: int = Query(default=10, ge=1, le=50),
):
    res = {"query": q.strip(), "paragraphs": [], "questions": []}
    if kind in ("all", "paragraphs"):
        res["paragraphs"] = [
            {k: v for k, v in d.items() if k not in ("text", "snippet")}
            for d in rag_engine.search_docs(q, cid=cid, limit=limit)
        ]
    if kind in ("all", "questions"):
        res["questions"] = rag_engine.search_questions(q, cid=cid, limit=limit)
    return res


class ReportBody(BaseModel):
    qid: str = Field(min_length=1, max_length=64)
    chapter: str = Field(default="", max_length=32)
    page: int | None = None
    reason: str = Field(min_length=2, max_length=40)
    note: str = Field(default="", max_length=2000)


@router.post("/api/v1/reports")
@router.post("/api/reports")
def create_report(
    body: ReportBody,
    request: Request,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    store.check_rate_limit(f"report:{user.id if user else client_ip(request)}", 30)
    rep = QuestionReport(
        user_id=user.id if user else None,
        qid=body.qid.strip(),
        chapter=body.chapter.strip(),
        page=body.page,
        reason=body.reason.strip(),
        note=body.note.strip(),
    )
    db.add(rep)
    db.commit()
    return {"ok": True, "id": rep.id}


@router.get("/api/v1/admin/reports")
def list_reports(status: str = "open", admin: User = Depends(get_admin_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(QuestionReport).where(QuestionReport.status == status).order_by(QuestionReport.created_at.desc()).limit(200)
    ).all()
    return {
        "reports": [
            {
                "id": r.id, "qid": r.qid, "chapter": r.chapter, "page": r.page,
                "reason": r.reason, "note": r.note, "status": r.status, "created_at": r.created_at,
            }
            for r in rows
        ]
    }


class PatchReportBody(BaseModel):
    status: str = Field(pattern="^(open|fixed|dismissed)$")


@router.patch("/api/v1/admin/reports/{report_id}")
def update_report(report_id: int, body: PatchReportBody, admin: User = Depends(get_admin_user), db: Session = Depends(get_db)):
    rep = db.get(QuestionReport, report_id)
    if not rep:
        raise HTTPException(status_code=404, detail="Raport inexistent.")
    rep.status = body.status
    db.commit()
    return {"ok": True, "id": rep.id, "status": rep.status}
