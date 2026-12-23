"""Bi-directional cursor-based Cloud Sync between Web IndexedDB and iOS SwiftData (POST /api/v1/sync)."""
import json
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import SyncRecord, User
from ..security import get_current_user, store

router = APIRouter(tags=["sync"])

ALLOWED_STORES = {"tests", "answers", "decks", "cards", "notes", "recall", "cloze", "events", "questions"}
APPEND_ONLY_STORES = {"answers", "events", "recall", "cloze"}


class SyncChange(BaseModel):
    store: str
    record_id: str = Field(min_length=1, max_length=128)
    payload: dict[str, Any] | None = None
    deleted: bool = False
    updated_at: float = Field(default_factory=time.time)


class SyncRequest(BaseModel):
    since_cursor: int = Field(default=0, ge=0)
    changes: list[SyncChange] = Field(default_factory=list, max_length=500)


@router.post("/api/v1/sync")
def sync_delta(body: SyncRequest, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    store.check_rate_limit(f"write:{user.id}", settings.rate_writes_per_min)

    # Current highest seq for this user
    cur_seq = db.scalar(select(func.coalesce(func.max(SyncRecord.seq), 0)).where(SyncRecord.user_id == user.id)) or 0
    applied = 0
    skipped = 0

    for ch in body.changes:
        if ch.store not in ALLOWED_STORES:
            raise HTTPException(status_code=400, detail=f"Store invalid pentru sincronizare: {ch.store}")
        existing = db.scalar(
            select(SyncRecord).where(
                SyncRecord.user_id == user.id,
                SyncRecord.store == ch.store,
                SyncRecord.record_id == ch.record_id,
            )
        )
        encoded = json.dumps(ch.payload or {}, ensure_ascii=False)
        if len(encoded) > 120_000:
            raise HTTPException(status_code=413, detail="Înregistrarea depășește limita de dimensiune.")

        if existing is None:
            cur_seq += 1
            db.add(SyncRecord(
                user_id=user.id, seq=cur_seq, store=ch.store, record_id=ch.record_id,
                payload_json=encoded, deleted=ch.deleted, updated_at=ch.updated_at,
            ))
            applied += 1
        else:
            # Conflict resolution: append-only stores keep newer non-deleted record; LWW uses updated_at
            if ch.store in APPEND_ONLY_STORES and not ch.deleted and existing.updated_at >= ch.updated_at:
                skipped += 1
                continue
            if ch.updated_at < existing.updated_at:
                skipped += 1
                continue
            cur_seq += 1
            existing.seq = cur_seq
            existing.payload_json = encoded
            existing.deleted = ch.deleted
            existing.updated_at = ch.updated_at
            applied += 1

    db.commit()

    # Pull all server mutations strictly newer than client's since_cursor
    rows = db.scalars(
        select(SyncRecord)
        .where(SyncRecord.user_id == user.id, SyncRecord.seq > body.since_cursor)
        .order_by(SyncRecord.seq.asc())
        .limit(1000)
    ).all()

    next_cursor = rows[-1].seq if rows else max(body.since_cursor, cur_seq)
    return {
        "cursor": next_cursor,
        "applied": applied,
        "skipped": skipped,
        "changes": [
            {
                "seq": r.seq,
                "store": r.store,
                "record_id": r.record_id,
                "payload": json.loads(r.payload_json),
                "deleted": r.deleted,
                "updated_at": r.updated_at,
            }
            for r in rows
        ],
    }
