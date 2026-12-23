"""Security primitives: Argon2id passwords, JWT access + rotating refresh tokens, proxy-safe Redis rate limits & quotas."""
import datetime as dt
import hashlib
import secrets
import threading
import time
from collections import defaultdict

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import Entitlement, RefreshToken, User

PH = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)


def hash_password(password: str) -> str:
    return PH.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    try:
        return PH.verify(password_hash, password)
    except VerifyMismatchError:
        return False


def sha256_hex(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def client_ip(request: Request) -> str:
    """Proxy-safe IP extraction (prevents 127.0.0.1 global bucket collapse behind Caddy/Cloudflare)."""
    if settings.trust_proxy:
        cf = request.headers.get("cf-connecting-ip")
        if cf:
            return cf.strip()
        xff = request.headers.get("x-forwarded-for")
        if xff:
            first = xff.split(",")[0].strip()
            if first:
                return first
    return request.client.host if request.client else "unknown"


# ------------------------------------------------------------------ Redis / In-Memory Store

class StoreBackend:
    """Uses Redis when REDIS_URL is configured; seamlessly falls back to thread-safe memory in dev/tests."""

    def __init__(self):
        self._redis = None
        if settings.redis_url:
            try:
                import redis
                self._redis = redis.Redis.from_url(settings.redis_url, decode_responses=True, socket_connect_timeout=2)
                self._redis.ping()
            except Exception:
                self._redis = None
        self._lock = threading.Lock()
        self._hits: dict[str, list[float]] = defaultdict(list)
        self._kv: dict[str, tuple[str, float]] = {}

    def check_rate_limit(self, key: str, limit: int, window_sec: int = 60) -> None:
        now = time.time()
        if self._redis is not None:
            rkey = f"rl:{key}"
            pipe = self._redis.pipeline()
            pipe.zremrangebyscore(rkey, 0, now - window_sec)
            pipe.zcard(rkey)
            pipe.zadd(rkey, {f"{now}:{secrets.token_hex(4)}": now})
            pipe.expire(rkey, window_sec + 5)
            _, count, _, _ = pipe.execute()
            if count >= limit:
                raise HTTPException(status_code=429, detail="Prea multe cereri. Reîncearcă puțin mai târziu.",
                                    headers={"Retry-After": str(window_sec)})
            return

        with self._lock:
            q = [t for t in self._hits[key] if t > now - window_sec]
            if len(q) >= limit:
                self._hits[key] = q
                retry = max(1, int(q[0] + window_sec - now) + 1)
                raise HTTPException(status_code=429, detail="Prea multe cereri. Reîncearcă puțin mai târziu.",
                                    headers={"Retry-After": str(retry)})
            q.append(now)
            self._hits[key] = q

    def consume_daily_quota(self, namespace: str, subject: str, limit: int) -> tuple[int, int]:
        """Increment daily UTC counter; raises 429 if limit exceeded. Returns (used, limit)."""
        day = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        key = f"quota:{namespace}:{subject}:{day}"
        if self._redis is not None:
            used = self._redis.incr(key)
            if used == 1:
                self._redis.expire(key, 90_000)
            if used > limit:
                raise HTTPException(
                    status_code=429,
                    detail=f"Ai atins limita zilnică ({limit}/{limit}). Treci la genMed Pro pentru limită extinsă.",
                )
            return int(used), limit

        with self._lock:
            raw, exp = self._kv.get(key, ("0", time.time() + 90_000))
            if time.time() > exp:
                raw, exp = "0", time.time() + 90_000
            used = int(raw) + 1
            if used > limit:
                raise HTTPException(
                    status_code=429,
                    detail=f"Ai atins limita zilnică ({limit}/{limit}). Treci la genMed Pro pentru limită extinsă.",
                )
            self._kv[key] = (str(used), exp)
            return used, limit

    def cache_get(self, key: str) -> str | None:
        if self._redis is not None:
            return self._redis.get(f"cache:{key}")
        with self._lock:
            hit = self._kv.get(f"cache:{key}")
            if not hit:
                return None
            val, exp = hit
            if time.time() > exp:
                del self._kv[f"cache:{key}"]
                return None
            return val

    def cache_set(self, key: str, value: str, ttl_sec: int = 86400 * 7) -> None:
        if self._redis is not None:
            self._redis.setex(f"cache:{key}", ttl_sec, value)
            return
        with self._lock:
            self._kv[f"cache:{key}"] = (value, time.time() + ttl_sec)

    def reset_memory(self) -> None:
        with self._lock:
            self._hits.clear()
            self._kv.clear()


store = StoreBackend()


# ------------------------------------------------------------------ JWT & Cookies

def create_access_token(user: User) -> str:
    now = int(time.time())
    payload = {
        "sub": str(user.id),
        "name": user.name,
        "adm": bool(user.is_admin),
        "iat": now,
        "exp": now + settings.jwt_access_minutes * 60,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def issue_refresh_token(db: Session, user: User) -> str:
    raw = secrets.token_urlsafe(36)
    db.add(RefreshToken(
        user_id=user.id,
        token_hash=sha256_hex(raw),
        expires_at=time.time() + settings.jwt_refresh_days * 86400,
    ))
    return raw


def set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    response.set_cookie(
        key="gm_access", value=access_token, httponly=True, secure=settings.cookie_secure,
        samesite="lax", path="/", max_age=settings.jwt_access_minutes * 60,
    )
    response.set_cookie(
        key="gm_refresh", value=refresh_token, httponly=True, secure=settings.cookie_secure,
        samesite="lax", path="/", max_age=settings.jwt_refresh_days * 86400,
    )


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie("gm_access", path="/")
    response.delete_cookie("gm_refresh", path="/")
    response.delete_cookie("sid", path="/")


def extract_bearer_or_cookie(request: Request) -> str | None:
    auth = request.headers.get("authorization", "").strip()
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.cookies.get("gm_access")


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    tok = extract_bearer_or_cookie(request)
    if not tok:
        return None
    try:
        data = jwt.decode(tok, settings.jwt_secret, algorithms=["HS256"])
        uid = int(data["sub"])
    except Exception:
        return None
    return db.get(User, uid)


def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if not user:
        raise HTTPException(status_code=401, detail="Trebuie să fii autentificat.")
    return user


def get_admin_user(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Acces permis doar administratorilor.")
    return user


def user_entitlement(db: Session, user: User | None) -> tuple[str, float | None]:
    """Returns active (tier, expires_at). Expired pro tiers downgrade automatically to 'free'."""
    if not user:
        return "free", None
    ent = db.get(Entitlement, user.id)
    if not ent or ent.tier == "free":
        return "free", None
    if ent.expires_at is not None and ent.expires_at < time.time():
        return "free", ent.expires_at
    return ent.tier, ent.expires_at
