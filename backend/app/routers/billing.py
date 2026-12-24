"""Monetization: Countdown Season Pass pricing, Stripe Checkout + OUG 34/2014 waiver,
RevenueCat StoreKit 2 webhook, and Romanian Oblio e-Factura issuance hook."""
import datetime as dt
import hashlib
import hmac
import json
import time

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import Entitlement, InvoiceLog, User
from ..security import get_current_user, user_entitlement

router = APIRouter(tags=["billing"])


def compute_season_price(today: dt.date | None = None) -> dict:
    """Dynamic Exam Countdown pricing (inspired by Osden + Medicoo), capped cleanly between min/max RON."""
    now_d = today or dt.date.today()
    exam_d = dt.date.fromisoformat(settings.exam_date)
    days_left = max(1, (exam_d - now_d).days)
    raw = round(days_left * settings.season_per_day_ron)
    season_ron = max(settings.season_min_ron, min(settings.season_max_ron, raw))
    return {
        "exam_date": settings.exam_date,
        "days_left": days_left,
        "monthly_ron": settings.monthly_price_ron,
        "season_ron": season_ron,
        "currency": "RON",
        "free_limits": {
            "questions_per_day": settings.free_questions_daily_limit,
            "ai_per_day": settings.free_ai_daily_limit,
        },
        "pro_limits": {
            "questions_per_day": None,
            "ai_per_day": settings.pro_ai_daily_limit,
        },
        "paywall_enforced": bool(settings.enforce_content_paywall),
        "free_chapters": sorted(c.strip() for c in (settings.free_preview_chapters or "c0,c13").split(",") if c.strip()),
    }


@router.get("/api/v1/billing/pricing")
def get_pricing():
    return compute_season_price()


class CheckoutBody(BaseModel):
    plan: str = Field(pattern="^(pro_monthly|pro_season)$")
    accepted_oug34_waiver: bool = False  # OUG 34/2014 Art. 16 lit. m mandatory digital withdrawal checkbox


@router.post("/api/v1/billing/checkout")
def create_checkout(body: CheckoutBody, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not body.accepted_oug34_waiver:
        raise HTTPException(
            status_code=400,
            detail="Trebuie să confirmi acordul expres pentru livrarea imediată a conținutului digital (OUG 34/2014 art. 16 lit. m).",
        )
    pricing = compute_season_price()
    amount_ron = pricing["monthly_ron"] if body.plan == "pro_monthly" else pricing["season_ron"]

    if not settings.stripe_secret_key:
        return {
            "mode": "unconfigured",
            "plan": body.plan,
            "amount_ron": amount_ron,
            "message": "STRIPE_SECRET_KEY nu este configurat încă pe acest server.",
        }

    # Create Stripe Checkout Session via REST API (no heavy SDK needed)
    data = {
        "mode": "subscription" if body.plan == "pro_monthly" else "payment",
        "success_url": f"{settings.public_base_url}/genmed/#/abonament?checkout=success",
        "cancel_url": f"{settings.public_base_url}/genmed/#/abonament?checkout=cancel",
        "client_reference_id": str(user.id),
        "metadata[user_id]": str(user.id),
        "metadata[plan]": body.plan,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "ron",
        "line_items[0][price_data][unit_amount]": str(int(amount_ron * 100)),
        "line_items[0][price_data][product_data][name]": (
            "genMed Pro (Abonament Lunar)" if body.plan == "pro_monthly" else f"genMed Season Pass (până la {pricing['exam_date']})"
        ),
    }
    if body.plan == "pro_monthly":
        data["line_items[0][price_data][recurring][interval]"] = "month"
    if user.email:
        data["customer_email"] = user.email

    with httpx.Client(timeout=15.0) as cli:
        r = cli.post(
            "https://api.stripe.com/v1/checkout/sessions",
            auth=(settings.stripe_secret_key, ""),
            data=data,
        )
        if r.status_code >= 400:
            raise HTTPException(status_code=502, detail="Nu am putut iniția sesiunea de plată Stripe.")
        sess = r.json()
    return {"checkout_url": sess["url"], "session_id": sess["id"], "amount_ron": amount_ron}


def _activate_entitlement(db: Session, user_id: int, tier: str, source: str, expires_at: float, customer_id: str | None = None) -> None:
    ent = db.get(Entitlement, user_id)
    if not ent:
        ent = Entitlement(user_id=user_id, tier=tier, source=source, expires_at=expires_at, stripe_customer_id=customer_id, updated_at=time.time())
        db.add(ent)
    else:
        ent.tier = tier
        ent.source = source
        ent.expires_at = expires_at
        if customer_id:
            ent.stripe_customer_id = customer_id
        ent.updated_at = time.time()


def _verify_stripe_sig(payload: bytes, sig_header: str, secret: str) -> bool:
    parts = dict(kv.split("=", 1) for kv in sig_header.split(",") if "=" in kv)
    ts, v1 = parts.get("t"), parts.get("v1")
    if not ts or not v1:
        return False
    signed = f"{ts}.".encode() + payload
    expected = hmac.new(secret.encode("utf-8"), signed, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1)


@router.post("/api/v1/billing/webhooks/stripe")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
    db: Session = Depends(get_db),
):
    raw = await request.body()
    if settings.stripe_webhook_secret:
        if not stripe_signature or not _verify_stripe_sig(raw, stripe_signature, settings.stripe_webhook_secret):
            raise HTTPException(status_code=400, detail="Semnătură Stripe invalidă.")
    event = json.loads(raw.decode("utf-8"))
    ev_type = event.get("type", "")
    obj = event.get("data", {}).get("object", {})

    if ev_type == "checkout.session.completed":
        meta = obj.get("metadata") or {}
        uid_raw = meta.get("user_id") or obj.get("client_reference_id")
        plan = meta.get("plan", "pro_season")
        if not uid_raw:
            return {"ok": True, "ignored": "no_user_id"}
        uid = int(uid_raw)
        if not db.get(User, uid):
            return {"ok": True, "ignored": "unknown_user"}
        # Idempotency check
        ext_id = obj.get("id", f"stripe-{uid}-{int(time.time())}")
        if db.scalar(select(InvoiceLog.id).where(InvoiceLog.external_id == ext_id)):
            return {"ok": True, "duplicate": True}

        if plan == "pro_monthly":
            exp = time.time() + 32 * 86400
        else:
            exam_dt = dt.datetime.fromisoformat(settings.exam_date).replace(tzinfo=dt.timezone.utc)
            exp = max(time.time() + 30 * 86400, exam_dt.timestamp() + 7 * 86400)
        _activate_entitlement(db, uid, plan, "stripe", exp, customer_id=obj.get("customer"))
        amount_ron = (obj.get("amount_total") or 0) / 100.0
        efactura = "pending" if settings.oblio_secret else "skipped"
        db.add(InvoiceLog(user_id=uid, provider="stripe", external_id=ext_id, plan=plan, amount_ron=amount_ron, efactura_status=efactura))
        db.commit()
    return {"ok": True}


@router.post("/api/v1/billing/webhooks/revenuecat")
async def revenuecat_webhook(
    request: Request,
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    """Syncs iOS StoreKit 2 purchases from RevenueCat into the shared Postgres entitlements table."""
    if settings.revenuecat_webhook_secret:
        expected = f"Bearer {settings.revenuecat_webhook_secret}"
        if not authorization or not hmac.compare_digest(authorization, expected):
            raise HTTPException(status_code=401, detail="Webhook RevenueCat neautorizat.")
    payload = await request.json()
    ev = payload.get("event") or {}
    ev_type = ev.get("type", "")
    app_uid = ev.get("app_user_id")
    if not app_uid or not str(app_uid).isdigit():
        return {"ok": True, "ignored": "non_numeric_user_id"}
    uid = int(app_uid)
    if not db.get(User, uid):
        return {"ok": True, "ignored": "unknown_user"}

    if ev_type in ("INITIAL_PURCHASE", "RENEWAL", "UNCANCELLATION", "NON_RENEWING_PURCHASE"):
        exp_ms = ev.get("expiration_at_ms")
        exp = (exp_ms / 1000.0) if exp_ms else (time.time() + 365 * 86400)
        product = ev.get("product_id", "")
        tier = "pro_monthly" if "month" in product.lower() else "pro_season"
        _activate_entitlement(db, uid, tier, "revenuecat", exp)
        db.commit()
    elif ev_type in ("EXPIRATION",):
        _activate_entitlement(db, uid, "free", "revenuecat", time.time())
        db.commit()
    return {"ok": True}


@router.get("/api/v1/billing/status")
def billing_status(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tier, exp = user_entitlement(db, user)
    return {"tier": tier, "expires_at": exp, "pricing": compute_season_price()}
