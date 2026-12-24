"""Comprehensive Sprint 2 backend test suite (Auth, Account Delete, Sync, Legal Scrub, AI Quotas, Billing)."""
import hashlib
import hmac
import json
import os
import tempfile
import time
from pathlib import Path

# Isolate test DB and ensure self-contained Content v2 fixtures in CI (when content-v2/ is gitignored)
_tmp_db = tempfile.mktemp(suffix=".db")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db}"
_default_content = Path(__file__).resolve().parents[2] / "content-v2"
if not (_default_content / "content-index.json").exists():
    _fx = Path(tempfile.mkdtemp(prefix="genmed_fx_"))
    (_fx / "content-index.json").write_text(json.dumps({
        "format": 2, "version": "ci-fixture", "builtAt": "2026-12-24T00:00:00Z",
        "books": [{"id": "Kumar", "title": "Kumar & Clark", "short": "Kumar", "field": "Medicină internă"}],
        "chapters": [
            {"id": "c0", "book": "Kumar", "title": "Cap. 10. ATI (Preview)", "pageFrom": 1, "pageTo": 20,
             "printedRanges": [[1, 20]], "questionCount": 1, "hasSummary": True, "hasAIMindmap": False, "recallCount": 0, "clozeCount": 0},
            {"id": "c7", "book": "Kumar", "title": "Cap. 30. Cardiologie", "pageFrom": 1045, "pageTo": 1128,
             "printedRanges": [[1045, 1128]], "questionCount": 1, "hasSummary": True, "hasAIMindmap": True, "recallCount": 0, "clozeCount": 0},
        ],
    }), encoding="utf-8")
    (_fx / "content-questions-c0.json").write_text(json.dumps([{
        "id": "synth-0", "kind": "single", "pattern": "recall", "stem": "ATI preview question:",
        "options": ["a", "b", "c", "d", "e"], "correct": ["A"], "chapter": "c0", "page": 5,
        "printedPages": [5], "heading": "ATI", "hint": "Hint",
        "explanation": "Exp", "optionRationales": ["C", "G", "G", "G", "G"],
    }]), encoding="utf-8")
    (_fx / "content-questions-c7.json").write_text(json.dumps([{
        "id": "synth-1", "kind": "single", "pattern": "recall", "stem": "Insuficiența cardiacă cu FEVS redusă:",
        "options": ["FEVS <40%", "o2", "o3", "o4", "o5"], "correct": ["A"], "chapter": "c7", "page": 1082,
        "printedPages": [1082], "heading": "Insuficiența cardiacă", "hint": "Prag FEVS",
        "explanation": "FEVS <40% definește IC cu fracție redusă.", "optionRationales": ["Corect", "G", "G", "G", "G"],
    }]), encoding="utf-8")
    (_fx / "content-chapter-c7.json").write_text(json.dumps({
        "id": "c7", "summary": {"text": "Sinteză IC.", "keyPoints": ["FEVS <40%"]}, "sections": [],
        "concepts": [{"id": "c7-ic", "title": "Insuficiența cardiacă", "printedPages": [1082], "bullets": ["FEVS <40% definește IC cu fracție redusă.", "Diabet zaharat diagnostic HbA1c >=6.5%", "Sepsis criterii qSOFA"]}],
        "pageGuides": [{"pageFrom": 1080, "pageTo": 1085, "questionCount": 1, "highlightTips": ["FEVS <40%"]}],
        "mindmap": {"center": "Cardio", "generated": True, "branches": []}, "recall": [], "cloze": [],
    }), encoding="utf-8")
    os.environ["CONTENT_DIR"] = str(_fx)
    os.environ["RAG_DATA_DIR"] = str(_fx / "empty_rag")
os.environ["REDIS_URL"] = ""
os.environ["ENV"] = "development"
os.environ["TRUST_PROXY"] = "true"
os.environ["STRIPE_WEBHOOK_SECRET"] = "whsec_test_secret"
os.environ["REVENUECAT_WEBHOOK_SECRET"] = "rc_test_secret"
os.environ["FREE_AI_DAILY_LIMIT"] = "2"
os.environ["PRO_AI_DAILY_LIMIT"] = "50"
os.environ["LLM_URL"] = ""

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal, init_db
from app.main import app
from app.models import Entitlement, InvoiceLog, QuestionReport, SyncRecord, User
from app.security import store


@pytest.fixture(autouse=True)
def reset_state():
    init_db()
    store.reset_memory()
    with SessionLocal() as db:
        for model in (SyncRecord, QuestionReport, InvoiceLog, Entitlement, User):
            db.query(model).delete()
        db.commit()
    yield


client = TestClient(app)


def register_native(name="student1", email="s1@umfcd.ro", password="password123"):
    r = client.post("/api/v1/auth/register", json={"name": name, "email": email, "password": password, "client": "native"})
    assert r.status_code == 200, r.text
    return r.json()


def test_health_and_legal_scrubbed_endpoints():
    r = client.get("/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"
    assert data["questions"] >= 1
    assert data["chapters"] >= 1

    # /api/paragraphs MUST be 410 Gone
    assert client.get("/api/paragraphs").status_code == 410
    assert client.get("/api/v1/paragraphs").status_code == 410

    # Content v2 index & chapter must contain 0 raw paragraphs
    idx = client.get("/genmed/content/content-index.json").json()
    assert idx["format"] == 2
    ch7 = client.get("/genmed/content/content-chapter-c7.json").json()
    assert "paragraphs" not in ch7
    assert len(ch7["concepts"]) > 0


def test_auth_refresh_password_reset_and_apple_account_deletion():
    u = register_native("ana", "ana@umf.ro", "parola1234")
    tok = u["access_token"]
    rt = u["refresh_token"]

    # /me works with Bearer
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()
    assert me["user"]["name"] == "ana"
    assert me["entitlement"]["tier"] == "free"

    # Rotating refresh token works once and revokes old token
    r2 = client.post("/api/v1/auth/refresh", json={"refresh_token": rt})
    assert r2.status_code == 200
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": rt}).status_code == 401
    new_tok = r2.json()["access_token"]

    # Password forgot + reset
    fp = client.post("/api/v1/auth/forgot-password", json={"email": "ana@umf.ro"}).json()
    assert fp["ok"] is True and fp.get("dev_reset_token")
    rp = client.post("/api/v1/auth/reset-password", json={"token": fp["dev_reset_token"], "new_password": "newpassword99"})
    assert rp.status_code == 200
    assert client.post("/api/v1/auth/login", json={"name": "ana@umf.ro", "password": "parola1234", "client": "native"}).status_code == 400
    login_ok = client.post("/api/v1/auth/login", json={"name": "ana@umf.ro", "password": "newpassword99", "client": "native"})
    assert login_ok.status_code == 200
    tok = login_ok.json()["access_token"]

    # Seed sync data + report, then DELETE /api/v1/account (Apple 5.1.1(v))
    client.post("/api/v1/sync", headers={"Authorization": f"Bearer {tok}"}, json={
        "since_cursor": 0,
        "changes": [{"store": "notes", "record_id": "n1", "payload": {"id": "n1", "title": "T"}, "updated_at": 1000.0}],
    })
    dl = client.delete("/api/v1/account", headers={"Authorization": f"Bearer {tok}"})
    assert dl.status_code == 200 and dl.json()["deleted"] is True
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()["user"] is None
    with SessionLocal() as db:
        assert db.query(SyncRecord).count() == 0
        assert db.query(User).count() == 0


def test_proxy_safe_rate_limiter_separates_ips():
    # Distinct X-Forwarded-For IPs must NOT share one global 127.0.0.1 rate-limit bucket
    for i in range(12):
        r = client.post("/api/v1/auth/login", json={"name": "nobody", "password": "wrong"}, headers={"X-Forwarded-For": "10.0.0.1"})
        assert r.status_code == 400
    # 13th attempt from IP 10.0.0.1 is 429
    r_blocked = client.post("/api/v1/auth/login", json={"name": "nobody", "password": "wrong"}, headers={"X-Forwarded-For": "10.0.0.1"})
    assert r_blocked.status_code == 429
    # Different user IP 10.0.0.2 is NOT blocked!
    r_other = client.post("/api/v1/auth/login", json={"name": "nobody", "password": "wrong"}, headers={"X-Forwarded-For": "10.0.0.2"})
    assert r_other.status_code == 400


def test_bidirectional_cloud_sync_and_conflict_resolution():
    u = register_native("syncer", "sync@umf.ro")
    hdr = {"Authorization": f"Bearer {u['access_token']}"}

    # Device A pushes note v1 and answer a1
    s1 = client.post("/api/v1/sync", headers=hdr, json={
        "since_cursor": 0,
        "changes": [
            {"store": "notes", "record_id": "n1", "payload": {"id": "n1", "title": "v1"}, "updated_at": 100.0},
            {"store": "answers", "record_id": "t1|q1", "payload": {"id": "t1|q1", "exact": True}, "updated_at": 100.0},
        ],
    }).json()
    assert s1["applied"] == 2 and s1["cursor"] == 2

    # Device B pulls from cursor 0 -> gets both records
    b_pull = client.post("/api/v1/sync", headers=hdr, json={"since_cursor": 0, "changes": []}).json()
    assert len(b_pull["changes"]) == 2
    assert b_pull["cursor"] == 2

    # Stale update (updated_at=50 < 100) is skipped; newer update (updated_at=200) wins LWW
    s2 = client.post("/api/v1/sync", headers=hdr, json={
        "since_cursor": 2,
        "changes": [
            {"store": "notes", "record_id": "n1", "payload": {"id": "n1", "title": "stale"}, "updated_at": 50.0},
            {"store": "notes", "record_id": "n1", "payload": {"id": "n1", "title": "v2"}, "updated_at": 200.0},
        ],
    }).json()
    assert s2["skipped"] == 1 and s2["applied"] == 1
    assert s2["changes"][0]["payload"]["title"] == "v2"


def test_uask_ai_quotas_and_stripe_revenuecat_entitlements():
    u = register_native("pro_candidate", "pro@umf.ro")
    hdr = {"Authorization": f"Bearer {u['access_token']}"}

    # Free tier has FREE_AI_DAILY_LIMIT=2 in tests
    c1 = client.post("/api/v1/chat", headers=hdr, json={"question": "insuficienta cardiaca tratament"})
    assert c1.status_code == 200
    assert all("snippet" not in c and "text" not in c for c in c1.json()["citations"])
    assert c1.json()["quota"] == {"used": 1, "limit": 2, "tier": "free"}

    c2 = client.post("/api/v1/chat", headers=hdr, json={"question": "diabet zaharat diagnostic"})
    assert c2.status_code == 200
    # 3rd call hits Free daily quota (429)
    c3 = client.post("/api/v1/chat", headers=hdr, json={"question": "sepsis criterii"})
    assert c3.status_code == 429

    # Checkout enforces OUG 34/2014 Art. 16 lit. m waiver checkbox
    bad_chk = client.post("/api/v1/billing/checkout", headers=hdr, json={"plan": "pro_season", "accepted_oug34_waiver": False})
    assert bad_chk.status_code == 400
    pricing = client.get("/api/v1/billing/pricing").json()
    assert 129 <= pricing["season_ron"] <= 449 and pricing["monthly_ron"] == 59

    # Signed Stripe webhook activates pro_season & unlocks higher AI quota (50/day)!
    ev_bytes = json.dumps({
        "type": "checkout.session.completed",
        "data": {"object": {"id": "cs_test_001", "amount_total": 44900, "customer": "cus_1",
                            "metadata": {"user_id": str(u["id"]), "plan": "pro_season"}}},
    }).encode()
    ts = str(int(time.time()))
    sig = hmac.new(b"whsec_test_secret", f"{ts}.".encode() + ev_bytes, hashlib.sha256).hexdigest()
    wh = client.post("/api/v1/billing/webhooks/stripe", content=ev_bytes, headers={"Stripe-Signature": f"t={ts},v1={sig}"})
    assert wh.status_code == 200 and wh.json()["ok"] is True

    # Idempotent replay does not duplicate InvoiceLog
    wh2 = client.post("/api/v1/billing/webhooks/stripe", content=ev_bytes, headers={"Stripe-Signature": f"t={ts},v1={sig}"})
    assert wh2.json().get("duplicate") is True
    with SessionLocal() as db:
        assert db.query(InvoiceLog).count() == 1

    # Now AI quota is Pro (50/day) -> chat succeeds immediately!
    c4 = client.post("/api/v1/chat", headers=hdr, json={"question": "sepsis criterii"})
    assert c4.status_code == 200 and c4.json()["quota"]["tier"] == "pro_season"

    # RevenueCat webhook also syncs iOS StoreKit 2 entitlements cleanly
    rc = client.post(
        "/api/v1/billing/webhooks/revenuecat",
        headers={"Authorization": "Bearer rc_test_secret"},
        json={"event": {"type": "INITIAL_PURCHASE", "app_user_id": str(u["id"]), "product_id": "genmed_pro_monthly"}},
    )
    assert rc.status_code == 200
    me = client.get("/api/v1/auth/me", headers=hdr).json()
    assert me["entitlement"]["tier"] == "pro_monthly"


def test_question_reports_and_admin_triage():
    u = register_native("reporter", "rep@umf.ro")
    hdr = {"Authorization": f"Bearer {u['access_token']}"}
    r = client.post("/api/v1/reports", headers=hdr, json={"qid": "synth-1", "chapter": "c7", "page": 1082, "reason": "wrong_key", "note": "Erata MS"})
    assert r.status_code == 200
    rid = r.json()["id"]

    # Non-admin refused on admin triage
    assert client.get("/api/v1/admin/reports", headers=hdr).status_code == 403
    with SessionLocal() as db:
        usr = db.get(User, u["id"])
        usr.is_admin = True
        db.commit()
    lst = client.get("/api/v1/admin/reports", headers=hdr).json()
    assert len(lst["reports"]) == 1 and lst["reports"][0]["qid"] == "synth-1"
    patch = client.patch(f"/api/v1/admin/reports/{rid}", headers=hdr, json={"status": "fixed"})
    assert patch.status_code == 200 and patch.json()["status"] == "fixed"


def test_auth_validation_duplicate_and_cookie_flow():
    # Short password rejected
    assert client.post("/api/v1/auth/register", json={"name": "shortpw", "password": "123"}).status_code in (400, 422)

    # Web cookie registration sets HttpOnly gm_access + gm_refresh cookies
    c = TestClient(app)
    r = c.post("/api/v1/auth/register", json={"name": "webuser", "email": "web@umf.ro", "password": "password123"})
    assert r.status_code == 200
    assert "gm_access" in c.cookies and "gm_refresh" in c.cookies
    assert "access_token" not in r.json()  # web flow never leaks tokens into JSON body

    # Duplicate username or email rejected
    assert client.post("/api/v1/auth/register", json={"name": "webuser", "password": "password123"}).status_code == 400
    assert client.post("/api/v1/auth/register", json={"name": "otheruser", "email": "web@umf.ro", "password": "password123"}).status_code == 400

    # Cookie /me, /refresh, and /logout round-trip
    assert c.get("/api/v1/auth/me").json()["user"]["name"] == "webuser"
    assert c.post("/api/v1/auth/refresh", json={}).status_code == 200
    assert c.post("/api/v1/auth/logout", json={}).status_code == 200
    assert c.get("/api/v1/auth/me").json()["user"] is None


def test_tampered_tokens_and_invalid_webhooks_rejected():
    # Tampered Bearer JWT returns user=None on /me and 401 on protected routes
    bad_hdr = {"Authorization": "Bearer not.a.valid.jwt"}
    assert client.get("/api/v1/auth/me", headers=bad_hdr).json()["user"] is None
    assert client.post("/api/v1/sync", headers=bad_hdr, json={"since_cursor": 0, "changes": []}).status_code == 401
    assert client.delete("/api/v1/account", headers=bad_hdr).status_code == 401

    # Invalid password reset tokens rejected (short -> 422, unknown valid-length -> 400)
    assert client.post("/api/v1/auth/reset-password", json={"token": "short", "new_password": "password999"}).status_code == 422
    assert client.post("/api/v1/auth/reset-password", json={"token": "a" * 32, "new_password": "password999"}).status_code == 400

    # Tampered Stripe webhook signature rejected
    ev = b'{"type":"checkout.session.completed","data":{"object":{"id":"cs_bad"}}}'
    assert client.post("/api/v1/billing/webhooks/stripe", content=ev, headers={"Stripe-Signature": "t=1,v1=deadbeef"}).status_code == 400
    assert client.post("/api/v1/billing/webhooks/stripe", content=ev).status_code == 400

    # Invalid RevenueCat Bearer secret rejected
    assert client.post("/api/v1/billing/webhooks/revenuecat", headers={"Authorization": "Bearer wrong"}, json={"event": {}}).status_code == 401


def test_content_path_traversal_and_search_scrubbed():
    # Path traversal and unknown content files never leak server files
    assert client.get("/genmed/content/..%2F..%2Fetc%2Fpasswd").status_code in (400, 404)
    assert client.get("/genmed/content/nonexistent.json").status_code == 404

    # /api/v1/search strips raw text/snippet keys from paragraph hits AND indexes 2-letter medical acronyms (e.g. "IC")
    sr = client.get("/api/v1/search", params={"q": "insuficienta cardiaca", "limit": 5})
    assert sr.status_code == 200
    body = sr.json()
    assert all("text" not in p and "snippet" not in p for p in body["paragraphs"])

    acronym = client.get("/api/v1/search", params={"q": "IC", "limit": 5})
    assert acronym.status_code == 200
    assert len(acronym.json()["paragraphs"]) >= 1


def test_sync_tombstones_and_anonymous_reports_and_admin_ui():
    u = register_native("tombstone_u", "tomb@umf.ro")
    hdr = {"Authorization": f"Bearer {u['access_token']}"}

    # Push a record then delete via tombstone
    s1 = client.post("/api/v1/sync", headers=hdr, json={
        "since_cursor": 0,
        "changes": [{"store": "notes", "record_id": "n_del", "payload": {"id": "n_del", "title": "A"}, "updated_at": 100.0}],
    }).json()
    s2 = client.post("/api/v1/sync", headers=hdr, json={
        "since_cursor": s1["cursor"],
        "changes": [{"store": "notes", "record_id": "n_del", "payload": None, "deleted": True, "updated_at": 200.0}],
    }).json()
    assert s2["applied"] == 1 and s2["changes"][0]["deleted"] is True

    # Anonymous question report works
    anon_rep = client.post("/api/v1/reports", json={"qid": "synth-1", "chapter": "c7", "page": 1082, "reason": "typo", "note": "Anon"})
    assert anon_rep.status_code == 200

    # /admin/reports HTML UI loads; /api/v1/admin/stats enforces admin role
    assert client.get("/admin/reports").status_code == 200
    assert client.get("/api/v1/admin/stats", headers=hdr).status_code == 403
    with SessionLocal() as db:
        usr = db.get(User, u["id"])
        usr.is_admin = True
        db.commit()
    st = client.get("/api/v1/admin/stats", headers=hdr)
    assert st.status_code == 200 and st.json()["reports_by_status"].get("open", 0) >= 1


def test_landing_and_legal_pages_served_with_strict_csp():
    r = client.get("/")
    assert r.status_code == 200
    assert "text/html" in r.headers["content-type"]
    assert "anpc.ro/ce-este-sal" in r.text and "ec.europa.eu/consumers/odr" in r.text
    assert "script-src 'self'" in r.headers.get("content-security-policy", "")

    for path, needle in [
        ("/termeni", "OUG nr. 34/2014"),
        ("/confidentialitate", "GDPR"),
        ("/static/landing.css", "--accent"),
        ("/static/landing.js", "/api/v1/billing/pricing"),
    ]:
        res = client.get(path)
        assert res.status_code == 200 and needle in res.text
        assert "—" not in res.text
    assert "—" not in r.text

    assert client.get("/static/..%2Fmain.py").status_code == 404


def test_content_paywall_enforced_blocks_free_allows_preview_and_pro():
    from app.config import settings
    from app.models import Entitlement

    free_u = register_native("paywall_free", "pfree@umf.ro")
    pro_u = register_native("paywall_pro", "ppro@umf.ro")
    with SessionLocal() as db:
        ent = db.get(Entitlement, pro_u["id"])
        ent.tier = "pro_season"
        ent.expires_at = time.time() + 86400 * 30
        db.commit()

    prev = settings.enforce_content_paywall
    settings.enforce_content_paywall = True
    try:
        # Access introspection
        acc = client.get("/api/v1/content/access").json()
        assert acc["paywall_enforced"] is True and "c0" in acc["free_chapters"]

        # Free user / anonymous: preview chapter + index allowed, locked chapter returns 402
        free_hdr = {"Authorization": f"Bearer {free_u['access_token']}"}
        assert client.get("/genmed/content/content-index.json", headers=free_hdr).status_code == 200
        assert client.get("/genmed/content/content-questions-c0.json", headers=free_hdr).status_code == 200
        locked = client.get("/genmed/content/content-questions-c7.json", headers=free_hdr)
        assert locked.status_code == 402
        assert locked.json()["code"] == "pro_required" and locked.json()["chapter"] == "c7"
        assert client.get("/genmed/content/content-chapter-c7.json", headers=free_hdr).status_code == 402

        # Pro user unlocks gated chapters with private caching
        pro_hdr = {"Authorization": f"Bearer {pro_u['access_token']}"}
        unlocked = client.get("/genmed/content/content-questions-c7.json", headers=pro_hdr)
        assert unlocked.status_code == 200
        assert "private" in unlocked.headers.get("cache-control", "")
    finally:
        settings.enforce_content_paywall = prev


def test_llm_dual_upstream_automatic_failover(monkeypatch):
    import httpx
    from app.config import settings
    from app.rag import rag_engine

    prev_vals = (
        settings.llm_url, settings.llm_model,
        settings.llm_fallback_url, settings.llm_fallback_api_key, settings.llm_fallback_model,
    )
    settings.llm_url = "http://primary.local/v1"
    settings.llm_model = "primary-vllm"
    settings.llm_fallback_url = "https://fallback.example/v1"
    settings.llm_fallback_api_key = "fb-key"
    settings.llm_fallback_model = "cloud-qwen"

    calls = []

    class FakeResp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def raise_for_status(self):
            if self.status_code >= 400:
                raise RuntimeError(f"HTTP {self.status_code}")

        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self, timeout=None):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            calls.append((url, headers, json["model"]))
            if url.startswith("http://primary.local"):
                raise httpx.ConnectError("primary down")
            return FakeResp(200, {
                "choices": [{"message": {"content": "<think>internal</think>Răspuns clinic verificat [1]."}}],
            })

    monkeypatch.setattr(httpx, "Client", FakeClient)
    try:
        out = rag_engine.chat("Care este tratamentul insuficientei cardiace unice?", mode="simplified", use_llm=True)
        assert out["generator"] == "fallback:cloud-qwen"
        assert out["answer"] == "Răspuns clinic verificat [1]."
        assert "<think>" not in out["answer"]
        assert len(calls) == 2
        assert calls[0][0].startswith("http://primary.local")
        assert calls[1][0].startswith("https://fallback.example")
        assert calls[1][1]["Authorization"] == "Bearer fb-key"
    finally:
        (
            settings.llm_url, settings.llm_model,
            settings.llm_fallback_url, settings.llm_fallback_api_key, settings.llm_fallback_model,
        ) = prev_vals
