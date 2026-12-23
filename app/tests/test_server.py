"""HTTP tests of app/server.py, run against a real server on a free port with a throwaway database.

    python3 -m unittest discover -s app/tests -v

Covers the endpoints the iOS app relies on (health, native tokens, community sync), the genMed web app under /genmed/,
and the unhappy paths:
bad credentials, invalid JSON, oversized bodies, wrong field types, rate limiting, expired/unknown tokens.
"""
import gzip
import http.client
import json
import os
import re
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = tempfile.TemporaryDirectory()
os.environ["APP_DB"] = str(Path(TMP.name) / "test.db")
# Invented fixture data: the tests never need the real (private) dataset, so they also run in CI.
os.environ["APP_DATA"] = str(HERE / "fixtures")
os.environ["GENMED_CONTENT"] = str(HERE / "fixtures" / "genmed-content")
sys.path.insert(0, str(HERE.parent))
sys.dont_write_bytecode = True
import server  # noqa: E402

PASSWORD = "test-password-123"


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._old = (server.DB, server.DATA, server.GENMED_CONTENT, server.C)
        server.DB = Path(TMP.name) / "test.db"
        server.DATA = HERE / "fixtures"
        server.GENMED_CONTENT = (HERE / "fixtures" / "genmed-content").resolve()
        server.init_db()
        server.C = server.Content()
        cls.httpd = server.Server(("127.0.0.1", 0), server.H)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        server.DB, server.DATA, server.GENMED_CONTENT, server.C = cls._old
        TMP.cleanup()

    def setUp(self):
        server.LIMITS.hits.clear()

    def call(self, method, path, body=None, token=None, raw=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        h = dict(headers or {})
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        if data is not None:
            h["Content-Type"] = "application/json"
        if token:
            h["Authorization"] = f"Bearer {token}"
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        payload = r.read()
        conn.close()
        try:
            return r.status, json.loads(payload or b"{}"), r
        except json.JSONDecodeError:
            return r.status, {}, r

    def register(self, name):
        status, body, _ = self.call("POST", "/api/register", {"name": name, "password": PASSWORD, "client": "native"})
        self.assertEqual(status, 200, body)
        return body["token"]

    # --- health and auth

    def test_health(self):
        status, body, _ = self.call("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["questions"], 2)

    def test_native_register_returns_token_without_cookie(self):
        status, body, r = self.call("POST", "/api/register", {"name": "ana", "password": PASSWORD, "client": "native"})
        self.assertEqual(status, 200)
        self.assertRegex(body["token"], r"^[0-9a-f]{48}$")
        self.assertIsNone(r.getheader("Set-Cookie"))
        status, me, _ = self.call("GET", "/api/me", token=body["token"])
        self.assertEqual(me["user"]["name"], "ana")

    def test_web_login_still_uses_cookie(self):
        self.register("web")
        status, body, r = self.call("POST", "/api/login", {"name": "web", "password": PASSWORD})
        self.assertEqual(status, 200)
        self.assertNotIn("token", body)
        self.assertIn("HttpOnly", r.getheader("Set-Cookie"))

    def test_short_password_rejected(self):
        status, body, _ = self.call("POST", "/api/register", {"name": "scurt", "password": "1234567"})
        self.assertEqual(status, 400)
        self.assertIn("8", body["error"])

    def test_wrong_password_and_types(self):
        self.register("ion")
        self.assertEqual(self.call("POST", "/api/login", {"name": "ion", "password": "gresit-gresit"})[0], 400)
        self.assertEqual(self.call("POST", "/api/login", {"name": ["ion"], "password": PASSWORD})[0], 400)

    def test_unknown_token_is_unauthorized(self):
        self.assertEqual(self.call("GET", "/api/community", token="ab" * 24)[0], 401)
        self.assertEqual(self.call("GET", "/api/community")[0], 401)

    def test_logout_revokes_token(self):
        tok = self.register("pleaca")
        self.assertEqual(self.call("POST", "/api/logout", {}, token=tok)[0], 200)
        self.assertEqual(self.call("GET", "/api/community", token=tok)[0], 401)

    def test_expired_session(self):
        tok = self.register("vechi")
        con = server.db()
        con.execute("update sessions set created=? where token=?", (1.0, tok))
        con.commit()
        con.close()
        self.assertEqual(self.call("GET", "/api/community", token=tok)[0], 401)

    # --- malformed input

    def test_invalid_json(self):
        tok = self.register("json")
        status, body, _ = self.call("POST", "/api/notes", raw=b"{not json", token=tok)
        self.assertEqual(status, 400)
        status, _, _ = self.call("POST", "/api/notes", raw=b"[1,2]", token=tok)
        self.assertEqual(status, 400)

    def test_oversized_body(self):
        tok = self.register("mare")
        status, _, _ = self.call("POST", "/api/notes", raw=b"x" * (server.MAX_BODY + 1), token=tok)
        self.assertEqual(status, 413)

    def test_question_with_wrong_types(self):
        tok = self.register("tipuri")
        bad = {"question": "Q?", "options": "A,B,C,D,E", "correct": ["A"]}
        self.assertEqual(self.call("POST", "/api/myquestions", bad, token=tok)[0], 400)
        bad = {"question": "Q?", "options": ["a", "b", "c", "d", 5], "correct": ["A"]}
        self.assertEqual(self.call("POST", "/api/myquestions", bad, token=tok)[0], 400)
        bad = {"question": "Q?", "options": ["a", "b", "c", "d", "e"], "correct": ["A", "B", "C", "D", "E"]}
        self.assertEqual(self.call("POST", "/api/myquestions", bad, token=tok)[0], 400)

    # --- community sync as the iOS app does it

    def test_shared_question_round_trip(self):
        author = self.register("autor")
        reader = self.register("cititor")
        q = {"question": "Care este agentul?", "options": ["a", "b", "c", "d", "e"], "correct": ["B"],
             "explanation": "pentru că", "cid": "c1", "visibility": "shared"}
        status, created, _ = self.call("POST", "/api/myquestions", q, token=author)
        self.assertEqual(status, 200)
        status, listing, _ = self.call("GET", "/api/community", token=reader)
        mine = [x for x in listing["questions"] if x["qid"] == f"u-{created['id']}"]
        self.assertEqual(len(mine), 1)
        self.assertEqual(mine[0]["author"], "autor")
        self.assertFalse(mine[0]["mine"])
        # Only the author can edit or delete it.
        self.assertEqual(self.call("PUT", f"/api/myquestions/{created['id']}", q, token=reader)[0], 404)
        self.assertEqual(self.call("DELETE", f"/api/myquestions/{created['id']}", {}, token=author)[0], 200)
        status, listing, _ = self.call("GET", "/api/community", token=reader)
        self.assertFalse(any(x["qid"] == f"u-{created['id']}" for x in listing["questions"]))

    # --- genMed web app

    def fetch(self, path, method="GET", headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        conn.request(method, path, headers=headers or {})
        r = conn.getresponse()
        body = r.read()
        conn.close()
        return r, body

    def test_web_app_page_and_security_headers(self):
        r, body = self.fetch("/genmed")
        self.assertEqual((r.status, r.getheader("Location")), (301, "/genmed/"))
        r, body = self.fetch("/genmed/")
        self.assertEqual(r.status, 200)
        self.assertEqual(r.getheader("Content-Type"), "text/html; charset=utf-8")
        self.assertIn("script-src 'self'", r.getheader("Content-Security-Policy"))
        self.assertNotIn("unsafe-inline", r.getheader("Content-Security-Policy"))
        self.assertEqual(r.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(r.getheader("X-Frame-Options"), "DENY")

    def test_web_app_page_obeys_its_own_policy(self):
        """The policy blocks inline code, and every file the page and the manifest name must exist."""
        page = self.fetch("/genmed/")[1].decode()
        self.assertNotRegex(page, r"<style|\sstyle=|\son\w+=|<script(?![^>]*\ssrc=)")
        files = re.findall(r'(?:src|href)="([^"]+)"', page)
        self.assertIn("js/app.js", files)
        manifest = json.loads(self.fetch("/genmed/manifest.webmanifest")[1])
        for f in files + [i["src"] for i in manifest["icons"]]:
            self.assertEqual(self.fetch("/genmed/" + f)[0].status, 200, f)

    def test_web_app_imports_resolve(self):
        """Follows every import from app.js: a missing module would leave a blank page."""
        seen, todo = set(), ["js/app.js"]
        while todo:
            f = todo.pop()
            if f in seen:
                continue
            seen.add(f)
            r, body = self.fetch("/genmed/" + f)
            self.assertEqual((r.status, r.getheader("Content-Type")), (200, "text/javascript; charset=utf-8"), f)
            for target in re.findall(r'^(?:import|export)\b.*?from "(\.[^"]+)"', body.decode(), re.M):
                todo.append(os.path.normpath(os.path.join(os.path.dirname(f), target)))
        self.assertIn("js/views/routes.js", seen)

    def test_web_content_is_compressed_and_cached_only_when_versioned(self):
        r, body = self.fetch("/genmed/content/content-index.json", headers={"Accept-Encoding": "gzip"})
        self.assertEqual((r.status, r.getheader("Content-Encoding"), r.getheader("Vary")), (200, "gzip", "Accept-Encoding"))
        self.assertEqual(json.loads(gzip.decompress(body))["version"], "fixture")
        self.assertEqual(r.getheader("Cache-Control"), "no-cache")
        r, body = self.fetch("/genmed/content/content-index.json?v=fixture")
        self.assertIsNone(r.getheader("Content-Encoding"))
        self.assertIn("immutable", r.getheader("Cache-Control"))
        self.assertEqual(json.loads(body)["version"], "fixture")

    def test_web_app_serves_nothing_else(self):
        for path in ("/genmed/content/content-missing.json", "/genmed/js/missing.js", "/genmed/../app/server.py",
                     "/genmed/../ios/GenMedTests/web-backup.json", "/genmed/PROGRESS.md", "/genmed/.DS_Store",
                     "/genmed/content/../../fixtures/paragraphs.jsonl"):
            self.assertEqual(self.fetch(path)[0].status, 404, path)
        self.assertEqual(self.call("POST", "/genmed/", {})[0], 404)

    def test_burst_of_requests_is_served(self):
        """A browser loads all modules at once; none of the connections may be reset."""
        gate = threading.Barrier(40)

        def load(_):
            gate.wait()
            return self.fetch("/genmed/js/app.js")[0].status

        with ThreadPoolExecutor(40) as pool:
            self.assertEqual(set(pool.map(load, range(40))), {200})

    def test_head_requests_have_no_body(self):
        r, body = self.fetch("/genmed/", method="HEAD")
        self.assertEqual((r.status, body), (200, b""))
        self.assertGreater(int(r.getheader("Content-Length")), 0)
        self.assertEqual(self.fetch("/genmed/nimic.js", method="HEAD")[0].status, 404)

    # --- rate limiting

    def test_login_rate_limit(self):
        old = server.AUTH_PER_MIN
        server.AUTH_PER_MIN = 3
        try:
            codes = [self.call("POST", "/api/login", {"name": "x", "password": "y" * 8})[0] for _ in range(4)]
            self.assertEqual(codes[:3], [400, 400, 400])
            self.assertEqual(codes[3], 429)
            _, _, r = self.call("POST", "/api/login", {"name": "x", "password": "y" * 8})
            self.assertTrue(int(r.getheader("Retry-After")) >= 1)
        finally:
            server.AUTH_PER_MIN = old

    def test_write_rate_limit_is_per_user(self):
        a, b = self.register("rapid"), self.register("lent")
        old = server.WRITES_PER_MIN
        server.WRITES_PER_MIN = 2
        try:
            note = {"title": "t", "body": "b"}
            codes = [self.call("POST", "/api/notes", note, token=a)[0] for _ in range(3)]
            self.assertEqual(codes, [200, 200, 429])
            self.assertEqual(self.call("POST", "/api/notes", note, token=b)[0], 200)
        finally:
            server.WRITES_PER_MIN = old

    # --- search and cited RAG chat

    def test_search_paragraphs_and_questions(self):
        tok = self.register("cautare")
        status, body, _ = self.call("GET", "/api/search?q=inventati", token=tok)
        self.assertEqual(status, 200, body)
        self.assertEqual(len(body["paragraphs"]), 1)
        self.assertEqual(body["paragraphs"][0]["pid"], "Fixture/2#1")
        self.assertEqual(body["paragraphs"][0]["modality"], "text")
        # Chapter filter excludes non-matching chapters
        status, body, _ = self.call("GET", "/api/search?q=inventati&cid=c0", token=tok)
        self.assertEqual(status, 200)
        self.assertEqual(body["paragraphs"], [])
        # Invalid parameters
        self.assertEqual(self.call("GET", "/api/search?q=", token=tok)[0], 400)
        self.assertEqual(self.call("GET", "/api/search?q=test&kind=bad", token=tok)[0], 400)
        self.assertEqual(self.call("GET", "/api/search?q=test&cid=missing", token=tok)[0], 400)

    def test_chat_extractive_and_validation(self):
        tok = self.register("ragchat")
        status, body, _ = self.call("POST", "/api/chat", {"question": "Ce termeni inventați apar?", "mode": "simplified"}, token=tok)
        self.assertEqual(status, 200, body)
        self.assertEqual(body["generator"], "extractive")
        self.assertEqual(body["mode"], "simplified")
        self.assertGreaterEqual(len(body["citations"]), 1)
        self.assertEqual(body["citations"][0]["pid"], "Fixture/2#1")
        self.assertIn("[1]", body["answer"])
        # Unmatched query returns clean empty response
        status, body, _ = self.call("POST", "/api/chat", {"question": "zzzznonexistentterm"}, token=tok)
        self.assertEqual(status, 200)
        self.assertEqual(body["citations"], [])
        self.assertEqual(body["generator"], "none")
        # Invalid inputs
        self.assertEqual(self.call("POST", "/api/chat", {"question": ""}, token=tok)[0], 400)
        self.assertEqual(self.call("POST", "/api/chat", {"question": "test", "mode": "invalid"}, token=tok)[0], 400)
        self.assertEqual(self.call("POST", "/api/chat", {"question": ["not str"]}, token=tok)[0], 400)


if __name__ == "__main__":
    unittest.main()
