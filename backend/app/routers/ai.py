"""Syllabus-locked UAsk AI Tutor & Active Recall semantic grading with per-tier daily quotas."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import User
from ..rag import rag_engine
from ..security import get_current_user, store, user_entitlement

router = APIRouter(tags=["ai"])


class ChatBody(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    mode: str = Field(default="simplified", pattern="^(academic|simplified)$")
    cid: str | None = None
    k: int = Field(default=5, ge=1, le=10)
    use_llm: bool = True


class RecallGradeBody(BaseModel):
    key: str = Field(min_length=2, max_length=200)
    answer: str = Field(min_length=5, max_length=12000)
    use_llm: bool = True


@router.post("/api/v1/chat")
@router.post("/api/chat")
def chat(body: ChatBody, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tier, _ = user_entitlement(db, user)
    limit = settings.pro_ai_daily_limit if tier != "free" else settings.free_ai_daily_limit
    used, cap = store.consume_daily_quota("ai_chat", str(user.id), limit)
    res = rag_engine.chat(body.question.strip(), mode=body.mode, cid=body.cid, k=body.k, use_llm=body.use_llm)
    res["quota"] = {"used": used, "limit": cap, "tier": tier}
    return res


@router.post("/api/v1/recall/grade")
@router.post("/api/recall/grade")
def recall_grade(body: RecallGradeBody, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tier, _ = user_entitlement(db, user)
    limit = settings.pro_ai_daily_limit if tier != "free" else settings.free_ai_daily_limit
    used, cap = store.consume_daily_quota("ai_recall", str(user.id), limit)
    res = rag_engine.grade_recall(body.key, body.answer, use_llm=body.use_llm)
    if not res:
        raise HTTPException(status_code=404, detail="Secțiune necunoscută.")
    res["quota"] = {"used": used, "limit": cap, "tier": tier}
    return res
