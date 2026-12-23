"""Exhaustive unit, integration, security, concurrency, and mocked-LLM tests for app/server.py.

Run together with test_server.py:
    python3 -m unittest discover -s app/tests -v
"""
import http.client
import http.server
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.dont_write_bytecode = True
import server  # noqa: E402

PW = "strong-test-pw-99"


class PureLogicTests(unittest.TestCase):
    """Exhaustive unit tests for scoring, SM-2, BM25, Romanian folding, and rate limiter pruning."""

    def test_residency_scoring_cs(self):
        self.assertEqual(server.grade(["A"], ["A"]), (True, 4.0, 4.0))
        self.assertEqual(server.grade(["A"], ["B"]), (False, 0.0, 4.0))
        self.assertEqual(server.grade(["A"], ["A", "B"]), (False, 0.0, 4.0))
        self.assertEqual(server.grade(["C"], []), (False, 0.0, 4.0))

    def test_residency_scoring_cm_all_edge_cases(self):
        # Exact match on 2, 3, 4 correct answers -> 5.0
        self.assertEqual(server.grade(["A", "B"], ["A", "B"]), (True, 5.0, 5.0))
        self.assertEqual(server.grade(["A", "C", "E"], ["A", "C", "E"]), (True, 5.0, 5.0))
        self.assertEqual(server.grade(["A", "B", "C", "D"], ["A", "B", "C", "D"]), (True, 5.0, 5.0))
        # Partial match: 1 option wrong -> 4.0; 2 options wrong -> 3.0
        self.assertEqual(server.grade(["A", "B", "C"], ["A", "B"]), (False, 4.0, 5.0))
        self.assertEqual(server.grade(["A", "B", "C"], ["A", "D"]), (False, 2.0, 5.0))
        # Romanian residency rule: <2 or >4 marked on CM -> 0 points!
        self.assertEqual(server.grade(["A", "B", "C"], ["A"]), (False, 0.0, 5.0))
        self.assertEqual(server.grade(["A", "B", "C"], []), (False, 0.0, 5.0))
        self.assertEqual(server.grade(["A", "B", "C"], ["A", "B", "C", "D", "E"]), (False, 0.0, 5.0))
        self.assertEqual(server.grade(["A", "B", "C", "D"], ["A", "B", "C", "D", "E"]), (False, 0.0, 5.0))

    def test_sm2_full_progression_and_lapses(self):
        c = dict(ease=2.5, interval=0, reps=0, lapses=0, due=0)
        # First Good -> 1 day
        s1 = server.sm2(c, 2)
        self.assertEqual((s1["reps"], s1["interval"], s1["ease"]), (1, 1, 2.5))
        # Second Good -> 6 days
        s2 = server.sm2(s1, 2)
        self.assertEqual((s2["reps"], s2["interval"]), (2, 6))
        # Third Good -> 6 * 2.5 = 15 days
        s3 = server.sm2(s2, 2)
        self.assertEqual((s3["reps"], s3["interval"]), (3, 15.0))
        # Easy increases ease (+0.15) and multiplies by ease * 1.3
        s4 = server.sm2(s3, 3)
        self.assertEqual(s4["ease"], 2.65)
        self.assertGreater(s4["interval"], s3["interval"] * 2.5)
        # Lapse (Again = 0) resets reps & interval, increments lapses, drops ease, due in 10 min
        now = time.time()
        s5 = server.sm2(s4, 0)
        self.assertEqual((s5["reps"], s5["interval"], s5["lapses"]), (0, 0, 1))
        self.assertAlmostEqual(s5["ease"], 2.45, places=3)
        self.assertTrue(now + 590 <= s5["due"] <= now + 615)
        # Ease floor stays at 1.3 even after repeated lapses
        low = dict(ease=1.35, interval=5, reps=2, lapses=0, due=0)
        for _ in range(5):
            low = server.sm2(low, 0)
        self.assertEqual(low["ease"], 1.3)

    def test_romanian_folding_and_bm25_ranking(self):
        self.assertEqual(server.fold("Științe Țesut Învățământ Â"), "stiinte tesut invatamant a")
        idx = server.BM25Index([
            "Pancreatita acută severă determină necroză pancreatică și durere în bară.",
            "Infarctul miocardic acut cu supradenivelare ST necesită angioplastie primară.",
            "Diabetul zaharat tip 1 este o boală autoimună cu deficit absolut de insulină.",
        ])
        hits = idx.search("pancreatită necroza", limit=3)
        self.assertEqual(hits[0][0], 0)
        self.assertGreater(hits[0][1], 0)
        # Restricted allowed set
        hits_restricted = idx.search("pancreatită", limit=3, allowed={1, 2})
        self.assertEqual(hits_restricted, [])
        # Empty / stopword-only query returns []
        self.assertEqual(idx.search("de la în cu", limit=3), [])

    def test_rate_limiter_prunes_stale_keys(self):
        rl = server.RateLimiter()
        # Insert 1050 stale keys from 120 seconds ago
        for i in range(1050):
            rl.hits[("auth", f"10.0.0.{i}")] = [100.0]
        rl.check(("auth", "fresh"), limit=5, window=60.0, now=500.0)
        self.assertEqual(list(rl.hits.keys()), [("auth", "fresh")])


class _MockLLMHandler(http.server.BaseHTTPRequestHandler):
    fail_mode = False
    last_chat_body = None

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.endswith("/models"):
            b = json.dumps({"data": [{"id": "mock-qwen-27b"}]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        _MockLLMHandler.last_chat_body = body
        if _MockLLMHandler.fail_mode:
            self.send_response(500)
            self.end_headers()
            return
        if "response_format" in body:
            # Recall grading JSON schema response
            content = json.dumps({
                "ideas": [{"idea": "Idee 1", "status": "covered"}],
                "errors": ["Ai inversat doza"],
                "score": 78,
                "feedback": "Bun, dar verifică doza.",
            })
        else:
            content = "Conform manualului, termenii inventați apar în capitolul 2 [1]."
        b = json.dumps({"choices": [{"message": {"content": content}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


class FullAppIntegrationTests(unittest.TestCase):
    """End-to-end HTTP tests covering every API surface, isolation, multimodal chunks, mocked LLM, and concurrency."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        tmp_path = Path(cls.tmp.name)
        # Copy fixture data + add a multimodal mm_chunks.jsonl file to test VLM table/figure indexing
        data_dir = tmp_path / "data"
        data_dir.mkdir()
        for name in ("paragraphs.jsonl", "synthetic_questions.jsonl"):
            (data_dir / name).write_text((HERE / "fixtures" / name).read_text(encoding="utf-8"), encoding="utf-8")
        (data_dir / "mm_chunks.jsonl").write_text(
            json.dumps({
                "mm_id": "Kumar/1#p2:tab0",
                "modality": "table",
                "book": "Kumar",
                "chapter": "Cap 1. Capitol de test",
                "heading": "Tabelul 1.1 Criterii Ranson",
                "page": 2,
                "image_path": "pages/Kumar/1_p002.png",
                "text": "Tabelul 1.1 Criterii Ranson | Varsta > 55 ani | Leucocite > 16000 | Glicemie > 200 mg/dL",
                "pids": ["Fixture/1#1"],
            }, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        cls.old_db, cls.old_data = server.DB, server.DATA
        cls.old_c = server.C
        server.DB = tmp_path / "app_comprehensive.db"
        server.DATA = data_dir
        server.init_db()
        server.C = server.Content()

        cls.httpd = server.Server(("127.0.0.1", 0), server.H)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

        cls.llm_srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _MockLLMHandler)
        cls.llm_port = cls.llm_srv.server_address[1]
        threading.Thread(target=cls.llm_srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.llm_srv.shutdown()
        cls.llm_srv.server_close()
        server.DB, server.DATA, server.C = cls.old_db, cls.old_data, cls.old_c
        server.LLM_URL, server.LLM_MODEL = "", ""
        cls.tmp.cleanup()

    def setUp(self):
        server.LIMITS.hits.clear()
        server.LLM_URL = ""
        server.LLM_MODEL = ""
        _MockLLMHandler.fail_mode = False
        _MockLLMHandler.last_chat_body = None

    def call(self, method, path, body=None, token=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        h = {}
        data = json.dumps(body).encode() if body is not None else None
        if data is not None:
            h["Content-Type"] = "application/json"
        if token:
            h["Authorization"] = f"Bearer {token}"
        conn.request(method, path, body=data, headers=h)
        r = conn.getresponse()
        raw = r.read()
        conn.close()
        try:
            return r.status, json.loads(raw or b"{}")
        except json.JSONDecodeError:
            return r.status, {}

    def register(self, name):
        st, body = self.call("POST", "/api/register", {"name": name, "password": PW, "client": "native"})
        self.assertEqual(st, 200, body)
        return body["token"]

    # --- Full test lifecycle, live vs non-live, permutation remapping, wrong pool, stats

    def test_full_exam_and_live_practice_lifecycle(self):
        tok = self.register("exam_user")
        # 1. Non-live exam simulation
        st, created = self.call("POST", "/api/tests", {
            "mode": "exam", "n": 2, "live": False, "shuffle_q": False, "shuffle_opts": True
        }, token=tok)
        self.assertEqual(st, 200)
        tid = created["id"]
        st, t = self.call("GET", f"/api/tests/{tid}", token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(len(t["items"]), 2)
        self.assertEqual(t["time_limit"], round(4 * 3600 * 2 / 200))
        # Before finishing, explanations are hidden
        self.assertNotIn("explain", t["items"][0])

        # Answer first question, then change answer, then clear it, then set final answer
        q0 = t["items"][0]["qid"]
        self.assertEqual(self.call("POST", f"/api/tests/{tid}/answer", {"qid": q0, "selected": ["A"]}, token=tok)[0], 200)
        self.assertEqual(self.call("POST", f"/api/tests/{tid}/answer", {"qid": q0, "selected": []}, token=tok)[0], 200)
        self.assertEqual(self.call("POST", f"/api/tests/{tid}/answer", {"qid": q0, "selected": ["A", "B"]}, token=tok)[0], 200)

        # Finish exam (and verify idempotency)
        self.assertEqual(self.call("POST", f"/api/tests/{tid}/finish", {}, token=tok)[0], 200)
        self.assertEqual(self.call("POST", f"/api/tests/{tid}/finish", {}, token=tok)[0], 200)
        # Cannot answer after finish
        self.assertEqual(self.call("POST", f"/api/tests/{tid}/answer", {"qid": q0, "selected": ["C"]}, token=tok)[0], 400)

        # After finish, explanations + unanswered flags appear
        st, done_t = self.call("GET", f"/api/tests/{tid}", token=tok)
        self.assertIsNotNone(done_t["finished"])
        self.assertIn("explain", done_t["items"][0])
        self.assertTrue(done_t["items"][1]["result"]["unanswered"])

        # 2. Live practice mode: immediate feedback & no re-answering
        st, live_created = self.call("POST", "/api/tests", {"mode": "practice", "n": 1, "live": True}, token=tok)
        ltid = live_created["id"]
        _, lt = self.call("GET", f"/api/tests/{ltid}", token=tok)
        lq = lt["items"][0]["qid"]
        st, ans = self.call("POST", f"/api/tests/{ltid}/answer", {"qid": lq, "selected": ["A"]}, token=tok)
        self.assertEqual(st, 200)
        self.assertIn("explain", ans)
        self.assertIn("result", ans)
        # Second answer to same live question is rejected
        self.assertEqual(self.call("POST", f"/api/tests/{ltid}/answer", {"qid": lq, "selected": ["B"]}, token=tok)[0], 400)

        # Stats & wrong pool work
        st, stats = self.call("GET", "/api/stats", token=tok)
        self.assertEqual(st, 200)
        self.assertGreaterEqual(stats["answers"], 2)
        st, wrong = self.call("GET", "/api/wrong", token=tok)
        self.assertEqual(st, 200)
        self.assertIn("now_wrong", wrong)

        # Delete test
        self.assertEqual(self.call("DELETE", f"/api/tests/{tid}", token=tok)[0], 200)
        self.assertEqual(self.call("GET", f"/api/tests/{tid}", token=tok)[0], 404)

    def test_page_range_validation(self):
        tok = self.register("pages_user")
        # Invalid range from > to -> 400
        self.assertEqual(self.call("POST", "/api/tests", {
            "mode": "pages", "cid": "c0", "page_from": 10, "page_to": 2
        }, token=tok)[0], 400)
        # Valid range with matching question
        st, res = self.call("POST", "/api/tests", {
            "mode": "pages", "cid": "c0", "page_from": 1, "page_to": 5
        }, token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(res["n"], 1)

    # --- Flashcards & SM-2 endpoints

    def test_flashcards_crud_and_sm2_review(self):
        tok = self.register("cards_user")
        st, d = self.call("POST", "/api/decks", {"name": "Cardiologie"}, token=tok)
        self.assertEqual(st, 200)
        did = d["id"]
        self.assertEqual(self.call("PUT", f"/api/decks/{did}", {"name": "Cardio v2"}, token=tok)[0], 200)

        st, c = self.call("POST", "/api/cards", {"deck_id": did, "front": "Q?", "back": "A!"}, token=tok)
        self.assertEqual(st, 200)
        cid = c["id"]
        self.assertEqual(self.call("PUT", f"/api/cards/{cid}", {"front": "Q2?"}, token=tok)[0], 200)

        # Study queue has the new card (due=0)
        st, study = self.call("GET", f"/api/decks/{did}/study", token=tok)
        self.assertEqual(len(study["cards"]), 1)

        # Invalid grade rejected
        self.assertEqual(self.call("POST", f"/api/cards/{cid}/review", {"grade": 9}, token=tok)[0], 400)
        # Valid grade schedules card 1 day ahead -> due queue now empty
        st, rev = self.call("POST", f"/api/cards/{cid}/review", {"grade": 2}, token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(rev["reps"], 1)
        st, study2 = self.call("GET", f"/api/decks/{did}/study", token=tok)
        self.assertEqual(len(study2["cards"]), 0)
        # ?all=1 still returns it for cramming
        st, study_all = self.call("GET", f"/api/decks/{did}/study?all=1", token=tok)
        self.assertEqual(len(study_all["cards"]), 1)

        # Delete card & deck
        self.assertEqual(self.call("DELETE", f"/api/cards/{cid}", token=tok)[0], 200)
        self.assertEqual(self.call("DELETE", f"/api/decks/{did}", token=tok)[0], 200)

    # --- Notes CRUD, search, tags, and cross-user isolation

    def test_notes_and_strict_cross_user_isolation(self):
        a = self.register("alice_iso")
        b = self.register("bob_iso")

        # Empty note rejected
        self.assertEqual(self.call("POST", "/api/notes", {"title": "  ", "body": ""}, token=a)[0], 400)
        st, n = self.call("POST", "/api/notes", {
            "title": "Hipertensiune", "body": "Ținta TA < 140/90", "tags": ["cardio", "rezi"]
        }, token=a)
        self.assertEqual(st, 200)
        nid = n["id"]

        # Accent-insensitive search & tag filter
        st, res = self.call("GET", "/api/notes?q=tinta", token=a)
        self.assertEqual(len(res["notes"]), 1)
        st, res = self.call("GET", "/api/notes?tag=cardio", token=a)
        self.assertEqual(len(res["notes"]), 1)
        st, res = self.call("GET", "/api/notes?tag=nefro", token=a)
        self.assertEqual(len(res["notes"]), 0)

        # User B CANNOT see, edit, or delete User A's note
        self.assertEqual(len(self.call("GET", "/api/notes", token=b)[1]["notes"]), 0)
        self.assertEqual(self.call("PUT", f"/api/notes/{nid}", {"title": "hacked"}, token=b)[0], 404)
        self.call("DELETE", f"/api/notes/{nid}", token=b)
        self.assertEqual(len(self.call("GET", "/api/notes", token=a)[1]["notes"]), 1)

        # User B CANNOT access User A's test, deck, or private question
        _, t = self.call("POST", "/api/tests", {"n": 1}, token=a)
        self.assertEqual(self.call("GET", f"/api/tests/{t['id']}", token=b)[0], 404)
        self.assertEqual(self.call("POST", f"/api/tests/{t['id']}/finish", {}, token=b)[0], 404)
        self.assertEqual(self.call("DELETE", f"/api/tests/{t['id']}", token=b)[0], 404)

        _, dk = self.call("POST", "/api/decks", {"name": "Secret"}, token=a)
        self.assertEqual(self.call("GET", f"/api/decks/{dk['id']}/cards", token=b)[0], 404)
        self.assertEqual(self.call("DELETE", f"/api/decks/{dk['id']}", token=b)[0], 404)

        _, pq = self.call("POST", "/api/myquestions", {
            "question": "Privata?", "options": ["1", "2", "3", "4", "5"], "correct": ["A"], "visibility": "private"
        }, token=a)
        self.assertEqual(self.call("GET", f"/api/questions/{pq['qid']}/explain", token=b)[0], 404)

    # --- Multimodal mm_chunks.jsonl search & mocked LLM /api/chat + /api/recall/grade

    def test_multimodal_table_chunk_search_and_mocked_llm_chat(self):
        tok = self.register("mm_llm_user")
        # Search hits the VLM-extracted Ranson table chunk!
        st, res = self.call("GET", "/api/search?q=Ranson+leucocite", token=tok)
        self.assertEqual(st, 200, res)
        self.assertGreaterEqual(len(res["paragraphs"]), 1)
        self.assertEqual(res["paragraphs"][0]["modality"], "table")
        self.assertEqual(res["paragraphs"][0]["image_path"], "pages/Kumar/1_p002.png")

        # Point LLM_URL at our local mock server and verify real LLM chat path
        server.LLM_URL = f"http://127.0.0.1:{self.llm_port}/v1"
        server.LLM_MODEL = ""
        st, chat = self.call("POST", "/api/chat", {
            "question": "Care sunt criteriile Ranson?", "mode": "academic", "k": 3
        }, token=tok)
        self.assertEqual(st, 200, chat)
        self.assertEqual(chat["generator"], "llm:mock-qwen-27b")
        self.assertIsNone(chat["warning"])
        self.assertIn("[1]", chat["answer"])
        self.assertEqual(chat["citations"][0]["modality"], "table")
        self.assertIn("limbaj medical riguros", _MockLLMHandler.last_chat_body["messages"][0]["content"])

        # Verify simplified mode switches prompt style
        st, chat_s = self.call("POST", "/api/chat", {
            "question": "Care sunt criteriile Ranson?", "mode": "simplified"
        }, token=tok)
        self.assertEqual(st, 200)
        self.assertIn("clar și accesibil", _MockLLMHandler.last_chat_body["messages"][0]["content"])

        # Verify graceful extractive fallback when LLM returns HTTP 500
        _MockLLMHandler.fail_mode = True
        st, chat_fb = self.call("POST", "/api/chat", {"question": "Criterii Ranson"}, token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(chat_fb["generator"], "extractive")
        self.assertIn("nu a răspuns", chat_fb["warning"])

    def test_recall_and_cloze_with_mocked_llm_and_fallback(self):
        tok = self.register("recall_user")
        # Direct recall grading against a fixture group key
        key = next(iter(server.C.groups))
        # Built-in grader
        st, res = self.call("POST", "/api/recall/grade", {"key": key, "answer": "subiect test propozitie"}, token=tok)
        self.assertEqual(st, 200, res)
        self.assertEqual(res["grader"], "builtin")
        self.assertIn("score", res)

        # Mocked LLM grader
        server.LLM_URL = f"http://127.0.0.1:{self.llm_port}/v1"
        server.LLM_MODEL = ""
        st, res_llm = self.call("POST", "/api/recall/grade", {"key": key, "answer": "răspuns test"}, token=tok)
        self.assertEqual(st, 200, res_llm)
        self.assertEqual(res_llm["grader"], "llm:mock-qwen-27b")
        self.assertEqual(res_llm["score"], 78)
        self.assertEqual(res_llm["errors"], ["Ai inversat doza"])

        # History records both attempts
        st, hist = self.call("GET", "/api/recall/history", token=tok)
        self.assertEqual(len(hist["history"]), 2)

        # Cloze result logging
        self.assertEqual(self.call("GET", "/api/cloze?cid=c0", token=tok)[0], 200)
        self.assertEqual(self.call("POST", "/api/cloze/result", {"pid": "Fixture/1#1", "right": 2, "total": 2}, token=tok)[0], 200)

    # --- Security & Concurrency stress

    def test_sql_injection_and_unicode_payloads_are_harmless(self):
        tok = self.register("sec_user")
        nasty = "'; DROP TABLE users; -- <script>alert(1)</script> 🩺"
        st, note = self.call("POST", "/api/notes", {"title": nasty, "body": nasty, "tags": [nasty]}, token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(note["title"], nasty)
        # Users table still intact!
        self.assertEqual(self.call("GET", "/api/me", token=tok)[0], 200)
        # Search with SQL injection string does not crash
        self.assertEqual(self.call("GET", "/api/search?q=DROP+TABLE+users", token=tok)[0], 200)

    def test_concurrent_sqlite_writes_under_wal(self):
        tok = self.register("stress_user")
        old_limit = server.WRITES_PER_MIN
        server.WRITES_PER_MIN = 500
        try:
            def worker(i):
                st, _ = self.call("POST", "/api/notes", {"title": f"Note {i}", "body": f"Body {i}"}, token=tok)
                return st

            with ThreadPoolExecutor(max_workers=16) as pool:
                codes = list(pool.map(worker, range(40)))
            self.assertEqual(set(codes), {200})
            st, notes = self.call("GET", "/api/notes", token=tok)
            self.assertEqual(len(notes["notes"]), 40)
        finally:
            server.WRITES_PER_MIN = old_limit


if __name__ == "__main__":
    unittest.main()
