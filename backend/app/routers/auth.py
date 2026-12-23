"""Authentication, rotating JWT refresh, password reset, Sign in with Apple hook, and Apple 5.1.1(v) Account Deletion."""
import re
import secrets
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Entitlement, PasswordResetToken, QuestionReport, RefreshToken, SyncRecord, User
from ..rag import rag_engine
from ..security import (
    clear_auth_cookies,
    client_ip,
    create_access_token,
    get_current_user,
    get_optional_user,
    hash_password,
    issue_refresh_token,
    set_auth_cookies,
    sha256_hex,
    store,
    user_entitlement,
    verify_password,
)

router = APIRouter(tags=["auth"])
MIN_PASSWORD = 8


class RegisterBody(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    password: str = Field(min_length=MIN_PASSWORD, max_length=128)
    email: str | None = Field(default=None, max_length=255)
    client: str = "web"


class LoginBody(BaseModel):
    name: str = Field(min_length=1, max_length=255)  # accepts username OR email
    password: str = Field(min_length=1, max_length=128)
    client: str = "web"


class RefreshBody(BaseModel):
    refresh_token: str | None = None


class ForgotBody(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class ResetBody(BaseModel):
    token: str = Field(min_length=12, max_length=256)
    new_password: str = Field(min_length=MIN_PASSWORD, max_length=128)


def _clean_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def _auth_payload(db: Session, user: User, response: Response, native: bool) -> dict:
    access = create_access_token(user)
    refresh = issue_refresh_token(db, user)
    db.commit()
    tier, expires_at = user_entitlement(db, user)
    if not native:
        set_auth_cookies(response, access, refresh)
    out = {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "tier": tier,
        "entitlement_expires_at": expires_at,
    }
    if native:
        out["token"] = access
        out["access_token"] = access
        out["refresh_token"] = refresh
    return out


@router.post("/api/v1/auth/register")
@router.post("/api/register")
def register(body: RegisterBody, request: Request, response: Response, db: Session = Depends(get_db)):
    store.check_rate_limit(f"auth:{client_ip(request)}", settings.rate_auth_per_min)
    name = _clean_ws(body.name)[:40]
    email = _clean_ws(body.email).lower() if body.email else None
    if email and "@" not in email:
        raise HTTPException(status_code=400, detail="Adresă de email invalidă.")
    if db.scalar(select(User.id).where(func.lower(User.name) == name.lower())):
        raise HTTPException(status_code=400, detail="Numele este deja folosit.")
    if email and db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise HTTPException(status_code=400, detail="Adresa de email este deja înregistrată.")

    user = User(name=name, email=email, password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    db.add(Entitlement(user_id=user.id, tier="free", source="none"))
    return _auth_payload(db, user, response, native=(body.client == "native"))


@router.post("/api/v1/auth/login")
@router.post("/api/login")
def login(body: LoginBody, request: Request, response: Response, db: Session = Depends(get_db)):
    store.check_rate_limit(f"auth:{client_ip(request)}", settings.rate_auth_per_min)
    ident = _clean_ws(body.name).lower()
    user = db.scalar(
        select(User).where((func.lower(User.name) == ident) | (func.lower(User.email) == ident))
    )
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=400, detail="Nume/email sau parolă greșită.")
    return _auth_payload(db, user, response, native=(body.client == "native"))


@router.post("/api/v1/auth/refresh")
def refresh_session(body: RefreshBody, request: Request, response: Response, db: Session = Depends(get_db)):
    raw = body.refresh_token or request.cookies.get("gm_refresh")
    if not raw:
        raise HTTPException(status_code=401, detail="Lipsește token-ul de reîmprospătare.")
    rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha256_hex(raw)))
    if not rt or rt.revoked_at is not None or rt.expires_at < time.time():
        raise HTTPException(status_code=401, detail="Sesiunea a expirat. Autentifică-te din nou.")
    user = db.get(User, rt.user_id)
    if not user:
        raise HTTPException(status_code=401, detail="Utilizator inexistent.")
    # Rotate refresh token
    rt.revoked_at = time.time()
    native = body.refresh_token is not None
    return _auth_payload(db, user, response, native=native)


@router.post("/api/v1/auth/logout")
@router.post("/api/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get("gm_refresh")
    if raw:
        rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha256_hex(raw)))
        if rt:
            rt.revoked_at = time.time()
            db.commit()
    clear_auth_cookies(response)
    return {"ok": True}


@router.get("/api/v1/auth/me")
@router.get("/api/me")
def me(user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    if not user:
        return {"user": None, "llm": rag_engine.llm_status(), "entitlement": {"tier": "free", "expires_at": None}}
    tier, exp = user_entitlement(db, user)
    return {
        "user": {"id": user.id, "name": user.name, "email": user.email, "is_admin": user.is_admin},
        "entitlement": {"tier": tier, "expires_at": exp},
        "llm": rag_engine.llm_status(),
    }


@router.post("/api/v1/auth/forgot-password")
def forgot_password(body: ForgotBody, request: Request, db: Session = Depends(get_db)):
    store.check_rate_limit(f"auth:{client_ip(request)}", settings.rate_auth_per_min)
    email = _clean_ws(body.email).lower()
    user = db.scalar(select(User).where(func.lower(User.email) == email))
    # Always return ok to avoid email enumeration
    reset_token_dev = None
    if user:
        raw = secrets.token_urlsafe(32)
        db.add(PasswordResetToken(user_id=user.id, token_hash=sha256_hex(raw), expires_at=time.time() + 3600))
        db.commit()
        if settings.env == "development":
            reset_token_dev = raw
    return {"ok": True, **({"dev_reset_token": reset_token_dev} if reset_token_dev else {})}


@router.post("/api/v1/auth/reset-password")
def reset_password(body: ResetBody, request: Request, db: Session = Depends(get_db)):
    store.check_rate_limit(f"auth:{client_ip(request)}", settings.rate_auth_per_min)
    prt = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == sha256_hex(body.token)))
    if not prt or prt.used_at is not None or prt.expires_at < time.time():
        raise HTTPException(status_code=400, detail="Codul de resetare este invalid sau a expirat.")
    user = db.get(User, prt.user_id)
    if not user:
        raise HTTPException(status_code=400, detail="Utilizator inexistent.")
    user.password_hash = hash_password(body.new_password)
    prt.used_at = time.time()
    # Revoke all existing sessions on password change
    db.execute(delete(RefreshToken).where(RefreshToken.user_id == user.id))
    db.commit()
    return {"ok": True}


@router.delete("/api/v1/account")
@router.delete("/api/account")
def delete_account(response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Apple App Store Guideline 5.1.1(v) + GDPR Right to Erasure: cascades deletion of all user records."""
    uid = user.id
    db.execute(delete(SyncRecord).where(SyncRecord.user_id == uid))
    db.execute(delete(RefreshToken).where(RefreshToken.user_id == uid))
    db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == uid))
    db.execute(delete(Entitlement).where(Entitlement.user_id == uid))
    db.execute(delete(QuestionReport).where(QuestionReport.user_id == uid))
    db.delete(user)
    db.commit()
    clear_auth_cookies(response)
    return {"ok": True, "deleted": True}
