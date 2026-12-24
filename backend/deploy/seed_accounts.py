#!/usr/bin/env python3
"""Create/update Admin and Apple App Review Pro test accounts directly in PostgreSQL/SQLite.

Run inside the api container on gandalf:
  sudo docker exec backend-api-1 python /srv/backend/deploy/seed_accounts.py
"""
import os
import secrets
import time

from sqlalchemy import select

from app.db import SessionLocal, init_db
from app.models import Entitlement, User
from app.security import hash_password


def upsert_user(db, name: str, email: str, password: str, is_admin: bool = False, pro: bool = False):
    u = db.scalar(select(User).where(User.email == email))
    if not u:
        u = User(name=name, email=email, password_hash=hash_password(password), is_admin=is_admin)
        db.add(u)
        db.flush()
        created = True
    else:
        u.is_admin = is_admin
        created = False
    if pro:
        ent = db.scalar(select(Entitlement).where(Entitlement.user_id == u.id))
        exp = time.time() + 365 * 86400
        if not ent:
            db.add(Entitlement(user_id=u.id, tier="pro_season", source="manual_seed", expires_at=exp))
        else:
            ent.tier = "pro_season"
            ent.expires_at = exp
    db.commit()
    return created


def main():
    init_db()
    admin_email = os.environ.get("ADMIN_EMAIL", "rares.stanca2001@gmail.com")
    admin_pw = os.environ.get("ADMIN_PASSWORD") or secrets.token_urlsafe(16)
    rev_email = os.environ.get("REVIEWER_EMAIL", "reviewer@genmed.ro")
    rev_pw = os.environ.get("REVIEWER_PASSWORD") or secrets.token_urlsafe(14)

    with SessionLocal() as db:
        c1 = upsert_user(db, "rares_admin", admin_email, admin_pw, is_admin=True, pro=True)
        c2 = upsert_user(db, "appreview", rev_email, rev_pw, is_admin=False, pro=True)

    print(f"admin:    email={admin_email} created={c1} password={admin_pw if c1 else '(existing unchanged)'}")
    print(f"reviewer: email={rev_email} created={c2} password={rev_pw if c2 else '(existing unchanged)'}")


if __name__ == "__main__":
    main()
