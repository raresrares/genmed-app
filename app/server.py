"""Rezidențiat — exam practice app over the synthetic question bank and the book paragraphs.

Standard library only (http.server + sqlite3). Run:
    python3 app/server.py                # http://localhost:8790
Options (environment):
    PORT=8790
    APP_DATA=<folder with synthetic_questions.jsonl, paragraphs.jsonl>   (default: ../export)
    APP_DB=<path of the SQLite database>                                  (default: app/app.db)
    GENMED_WEB=<folder of the genMed web app>                             (default: ../web)
    GENMED_CONTENT=<folder of the genMed content bundle>                  (default: ../ios/GenMed/Resources/Content)
The genMed web app (browser mirror of the iOS app) is served at /genmed/.
    LLM_URL=http://localhost:8000/v1     OpenAI-compatible endpoint of a LOCAL model for AI grading
    LLM_MODEL=<model name>               (default: the first model the endpoint lists)
Without LLM_URL, active recall is graded by the built-in key-idea matcher.
"""
import gzip
import hashlib
import http.server
import json
import math
import os
import random
import re
import secrets
import sqlite3
import threading
import time
import unicodedata
import urllib.request
from collections import Counter, OrderedDict, defaultdict
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
RAG_DATA = HERE.parent.parent / "residency-synth-rag" / "export"
DATA = Path(os.environ.get("APP_DATA") or (RAG_DATA if RAG_DATA.exists() else HERE.parent / "export"))
GENMED_WEB = Path(os.environ.get("GENMED_WEB") or HERE.parent / "web").resolve()
GENMED_CONTENT = Path(os.environ.get("GENMED_CONTENT") or HERE.parent / "content-v2").resolve()
DB = Path(os.environ.get("APP_DB") or HERE / "app.db")
PORT = int(os.environ.get("PORT", 8790))
TRUST_PROXY = os.environ.get("TRUST_PROXY", "0") in ("1", "true", "yes")
LLM_URL = os.environ.get("LLM_URL", "").rstrip("/")
LLM_MODEL = os.environ.get("LLM_MODEL", "")
L5 = "ABCDE"
EXAM_SECONDS = 4 * 3600  # real exam: 200 questions in 4 hours
SESSION_DAYS = 365
MAX_BODY = 1_000_000  # bytes; larger requests are refused
MIN_PASSWORD = 8

# ----------------------------------------------------------------------------- text helpers
STOP = set("""acea aceasta aceea acel acela acest acesta aceste acestea acestei acestor acolo acum ale alt alta
altă alte altele altor anume asupra atat atât atata atâta atunci avea avem aveti au aici astfel ar avand având
care cand când cat cât cate câte catre către ce cea cei cel cele celor ceva chiar cine cum cu dacă daca dar de
deci deja desi deşi după dupa din dintre doar este eu fara fără fata faţă fi fie fiind fost foarte iar in în
inainte înainte intre între isi îşi îşi la le lor mai mult multe multi mulţi ne nici nu ori pe pentru prin
poate pot printre sa să se si şi și sunt sau spre sub sunt tot toate toti toţi totuşi un una unei unele unor
unui unul vor fost fiecare alti alţi asa aşa când cand iar doua două mai foarte prin ale unei acestui""".split())


def fold(s):
    s = unicodedata.normalize("NFKD", s.lower())
    return "".join(c for c in s if not unicodedata.combining(c))


def words(s):
    return re.findall(r"[a-z0-9]+", fold(s))


def content_stems(s, n=6):
    return [w[:n] for w in words(s) if len(w) >= 4 and w not in STOP_F and not w.isdigit()]


def search_tokens(s):
    """BM25 tokens matching synth/rag.py: diacritic-folded, len > 2, 7-char Romanian stem prefix."""
    return [w[:7] for w in words(s) if len(w) > 2 and w not in STOP_F]


class BM25Index:
    """Zero-dependency BM25Okapi inverted index for instant in-memory search."""

    def __init__(self, docs, k1=1.5, b=0.75):
        self.k1, self.b = k1, b
        self.n = len(docs)
        self.postings = defaultdict(list)
        self.doc_len = []
        for idx, text in enumerate(docs):
            toks = search_tokens(text)
            self.doc_len.append(len(toks))
            for term, tf in Counter(toks).items():
                self.postings[term].append((idx, tf))
        self.avgdl = sum(self.doc_len) / max(self.n, 1)
        self.idf = {
            t: math.log((self.n - len(pl) + 0.5) / (len(pl) + 0.5) + 1.0)
            for t, pl in self.postings.items()
        }

    def search(self, query, limit=10, allowed=None):
        q_toks = list(dict.fromkeys(search_tokens(query)))
        if not q_toks or not self.n:
            return []
        scores = defaultdict(float)
        k1, b, avgdl = self.k1, self.b, self.avgdl or 1.0
        for t in q_toks:
            pl = self.postings.get(t)
            if not pl:
                continue
            idf = self.idf[t]
            for idx, tf in pl:
                if allowed is not None and idx not in allowed:
                    continue
                dl = self.doc_len[idx]
                scores[idx] += idf * (tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * dl / avgdl))
        top = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))[:limit]
        return [(idx, round(sc, 4)) for idx, sc in top]


STOP_F = {fold(w) for w in STOP}


def ws(s):
    return re.sub(r"\s+", " ", s or "").strip()


def clean_chapter(c):
    return ws(c)


EXPAND = {"Pedi": "Pediatrie", "Gineco": "Ginecologie", "Psihi": "Psihiatrie", "Orto": "Ortopedie", "Uro": "Urologie",
          "Dermato": "Dermatologie", "Traum": "Traumatologie", "Infectii chx": "Infecții chirurgicale",
          "Sangerari": "Sângerări", "Obstetrica": "Obstetrică", "Vascular": "Chirurgie vasculară",
          "Stomac Si Duoden": "Stomac și duoden", "Colon Rect Anus": "Colon, rect, anus", "Ficat Splina": "Ficat, splină",
          "Diabet Zaharat": "Diabet zaharat", "Eval": "Evaluarea preoperatorie",
          "Is - appy": "Intestinul subțire și apendicele", "CB": "Căile biliare", "Etica": "Etică și statistică medicală"}


def chapter_title(raw):
    """Display title: author names dropped, short file names expanded ("Cap 28. Orto" -> "Cap 28. Ortopedie")."""
    parts = re.split(r"\s{2,}", raw.strip())
    keep = [parts[0]]
    for p in parts[1:]:
        if re.match(r"[A-Z][a-z]+\.? [A-Z)/]", p) or re.match(r"[A-Z][a-z]+ [A-Z]\.", p):
            break
        keep.append(p)
    t = ws(" ".join(keep)).rstrip(",")
    m = re.match(r"(Cap \d+\.)\s*(.*)", t)
    if m and m.group(2) in EXPAND:
        t = f"{m.group(1)} {EXPAND[m.group(2)]}"
    return t


# ----------------------------------------------------------------------------- content
class Content:
    def __init__(self):
        t0 = time.time()
        self.paras = OrderedDict()
        with open(DATA / "paragraphs.jsonl", encoding="utf-8") as fh:
            lines = fh.readlines()
        for line in lines:
            p = json.loads(line)
            p["raw_chapter"] = p["chapter"]
            p["chapter"] = chapter_title(p["chapter"])
            self.paras[p["pid"]] = p
        self.chapters = OrderedDict()  # cid -> info
        ck2id = {}
        for p in self.paras.values():
            k = (p["book"], p["raw_chapter"])
            if k not in ck2id:
                cid = f"c{len(ck2id)}"
                ck2id[k] = cid
                self.chapters[cid] = dict(id=cid, book=p["book"], chapter=p["chapter"], pids=[], qids=[],
                                          pages=[p["page"], p["page"]])
            ch = self.chapters[ck2id[k]]
            ch["pids"].append(p["pid"])
            ch["pages"] = [min(ch["pages"][0], p["page"]), max(ch["pages"][1], p["page"])]
            p["cid"] = ck2id[k]
        self.ck2id = ck2id
        num = lambda c: int(m.group(1)) if (m := re.match(r"Cap (\d+)", c["chapter"])) else 999
        border = {"Kumar": 0, "Lawrence": 1, "Sinopsis": 2}
        self.chapters = OrderedDict(sorted(self.chapters.items(),
                                           key=lambda kv: (border.get(kv[1]["book"], 9), num(kv[1]), kv[1]["chapter"])))
        expl = load_explanations()
        self.qs = OrderedDict()
        with open(DATA / "synthetic_questions.jsonl", encoding="utf-8") as fh:
            lines = fh.readlines()
        for line in lines:
            q = json.loads(line)
            p = self.paras[q["passage_id"]]
            ex = expl.get(q["qid"], {})
            self.qs[q["qid"]] = dict(qid=q["qid"], question=q["question"], options=[o["text"] for o in q["options"]],
                                     correct=sorted(q["correct_answers"]), pid=q["passage_id"], cid=p["cid"],
                                     book=p["book"], chapter=p["chapter"], heading=p["heading"], page=p["page"],
                                     explanation=ex.get("f", ""), evidence=ex.get("e", [""] * 5), source="bank")
            self.chapters[p["cid"]]["qids"].append(q["qid"])
        # heading groups (consecutive paragraphs sharing a heading)
        self.groups = OrderedDict()
        for p in self.paras.values():
            k = f"{p['cid']}|{p['heading']}"
            self.groups.setdefault(k, []).append(p["pid"])
        # idf for blanks and recall grading
        df = Counter()
        for p in self.paras.values():
            df.update(set(content_stems(p["text"])))
        n = len(self.paras)
        self.idf = {w: math.log(n / (1 + c)) for w, c in df.items()}
        self.study = load_study(self)
        # Optional multimodal table/figure/box chunks exported by synth/s01b_extract_multimodal.py
        self.mm_chunks = []
        for mm_f in (DATA / "mm_chunks.jsonl", HERE / "data" / "mm_chunks.jsonl"):
            if mm_f.exists():
                with open(mm_f, encoding="utf-8") as fh:
                    for line in fh:
                        if line.strip():
                            m = json.loads(line)
                            m["cid"] = ck2id.get((m.get("book"), m.get("chapter")), "")
                            self.mm_chunks.append(m)
                break
        # Build BM25 indices over paragraphs (+ multimodal chunks) and bank questions
        self._search_docs = []
        for p in self.paras.values():
            self._search_docs.append(dict(pid=p["pid"], cid=p["cid"], book=p["book"], chapter=p["chapter"],
                                          heading=p["heading"], page=p["page"], text=p["text"], modality="text",
                                          image_path=None))
        for m in self.mm_chunks:
            self._search_docs.append(dict(pid=m.get("mm_id", ""), cid=m.get("cid", ""), book=m.get("book", ""),
                                          chapter=chapter_title(m.get("chapter", "")), heading=m.get("heading", ""),
                                          page=m.get("page"), text=m.get("text", ""),
                                          modality=m.get("modality", "figure"), image_path=m.get("image_path")))
        self._para_by_cid = defaultdict(set)
        for i, d in enumerate(self._search_docs):
            if d["cid"]:
                self._para_by_cid[d["cid"]].add(i)
        self.para_index = BM25Index([f"{d['book']} {d['chapter']} {d['heading']} {d['text']}" for d in self._search_docs])
        self._q_list = list(self.qs.values())
        self._q_by_cid = defaultdict(set)
        for i, q in enumerate(self._q_list):
            if q["cid"]:
                self._q_by_cid[q["cid"]].add(i)
        self.q_index = BM25Index([f"{q['question']} {' '.join(q['options'])}" for q in self._q_list])
        print(f"loaded {len(self.qs)} questions, {len(self.paras)} paragraphs, {len(self.mm_chunks)} mm chunks, "
              f"{len(self.chapters)} chapters, study content: {'yes' if self.study else 'no'} "
              f"({time.time() - t0:.1f}s)", flush=True)

    def search_paragraphs(self, query, cid=None, limit=10):
        allowed = self._para_by_cid.get(cid, set()) if cid else None
        hits = self.para_index.search(query, limit=limit, allowed=allowed)
        out = []
        for idx, sc in hits:
            d = self._search_docs[idx]
            snippet = d["text"][:420] + ("…" if len(d["text"]) > 420 else "")
            out.append(dict(pid=d["pid"], cid=d["cid"], book=d["book"], chapter=d["chapter"],
                            heading=d["heading"], page=d["page"], modality=d["modality"],
                            image_path=d["image_path"], snippet=snippet, text=d["text"], score=sc))
        return out

    def search_questions(self, query, cid=None, limit=10):
        allowed = self._q_by_cid.get(cid, set()) if cid else None
        hits = self.q_index.search(query, limit=limit, allowed=allowed)
        out = []
        for idx, sc in hits:
            q = self._q_list[idx]
            out.append(dict(qid=q["qid"], cid=q["cid"], book=q["book"], chapter=q["chapter"],
                            heading=q["heading"], page=q["page"], question=q["question"],
                            type="CS" if len(q["correct"]) == 1 else "CM", score=sc))
        return out

    def catalog(self):
        out = []
        for ch in self.chapters.values():
            s = self.study.get("chapters", {}).get(ch["id"], {}) if self.study else {}
            out.append(dict(id=ch["id"], book=ch["book"], chapter=ch["chapter"], n_questions=len(ch["qids"]),
                            n_paragraphs=len(ch["pids"]), pages=ch["pages"], has_summary=bool(s.get("summary")),
                            has_mindmap=bool(s.get("mindmap"))))
        return out


def load_explanations():
    """Explanation + per-option evidence quotes, written when the questions were generated.
    Cached from question-review.html (same order of options, checked) into data/explanations.json."""
    cache = HERE / "data" / "explanations.json"
    if cache.exists():
        with open(cache, encoding="utf-8") as fh:
            return json.load(fh)
    src = HERE.parent / "question-review.html"
    if not src.exists():
        return {}
    h = src.read_text(encoding="utf-8")
    m = re.search(r"const D=(.*?);\n", h, re.S)
    D = json.loads(m.group(1)) if m else []
    out = {d["id"]: {"f": d.get("f", ""), "e": d.get("e", [""] * 5)} for d in D}
    cache.parent.mkdir(exist_ok=True)
    json.dump(out, open(cache, "w", encoding="utf-8"), ensure_ascii=False)
    return out


def load_study(C):
    """AI-generated study content from the cluster (s10_study_content.py), keyed by chapter id."""
    f = HERE / "data" / "study_content.json"
    if not f.exists():
        f = DATA / "study_content.json"
    if not f.exists():
        return {}
    with open(f, encoding="utf-8") as fh:
        S = json.load(fh)
    out = {"model": S.get("model"), "paragraphs": S.get("paragraphs", {}), "chapters": {}, "headings": defaultdict(list)}
    # ideas about the paragraph itself ("Paragraful listează…") state no fact a student could recall
    meta = re.compile(r"(paragraful|textul|sunt enumerate|subiectele)\b", re.I)
    for p in out["paragraphs"].values():
        p["ideas"] = [i for i in p.get("ideas", []) if not meta.match(i.strip())]
    for c in S.get("chapters", []):
        cid = C.ck2id.get((c["book"], c["chapter"]))
        if cid:
            out["chapters"][cid] = c
    for h in S.get("headings", []):
        cid = C.ck2id.get((h["book"], h["chapter"]))
        if cid:
            out["headings"][cid].append(dict(heading=h["heading"], points=h["points"]))
    return out


C = None

# ----------------------------------------------------------------------------- database
SCHEMA = """
create table if not exists users(id integer primary key, name text unique not null, salt text, pw text,
  created real);
create table if not exists sessions(token text primary key, user_id integer, created real);
create table if not exists tests(id integer primary key, user_id integer, title text, mode text, created real,
  finished real, live integer, time_limit integer, items text, score real, max_score real, n_exact integer);
create table if not exists answers(test_id integer, qid text, selected text, exact integer, points real,
  max_points real, answered real, primary key(test_id, qid));
create table if not exists notes(id integer primary key, user_id integer, title text, body text, tags text,
  ref text, created real, updated real);
create table if not exists uquestions(id integer primary key, user_id integer, question text, options text,
  correct text, explanation text, cid text, visibility text, created real, updated real);
create table if not exists decks(id integer primary key, user_id integer, name text, created real);
create table if not exists cards(id integer primary key, deck_id integer, front text, back text, source text,
  ease real default 2.5, interval real default 0, reps integer default 0, lapses integer default 0,
  due real default 0, created real);
create table if not exists recall(id integer primary key, user_id integer, item text, title text, answer text,
  score real, result text, grader text, created real);
create table if not exists cloze(id integer primary key, user_id integer, pid text, right integer,
  total integer, created real);
create table if not exists qreports(id integer primary key, user_id integer, qid text not null, chapter text,
  page integer, reason text not null, note text, created real);
create index if not exists ix_ans on answers(qid);
"""


def db():
    con = sqlite3.connect(DB, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("pragma foreign_keys=on")
    return con


def init_db():
    con = db()
    con.executescript(SCHEMA)
    con.execute("pragma journal_mode=wal")
    con.commit()
    con.close()


def hash_pw(pw, salt):
    return hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 200_000).hex()


# ----------------------------------------------------------------------------- scoring
def grade(correct, selected):
    """Residency-exam style: single answer (CS) 4 points; multiple (CM) 1 point per option judged
    right, 0 if fewer than 2 or more than 4 options are marked. Also exact match."""
    c, s = set(correct), set(selected)
    exact = c == s
    if len(c) == 1:
        return exact, (4.0 if exact else 0.0), 4.0
    if not 2 <= len(s) <= 4:
        return exact, 0.0, 5.0
    return exact, float(sum((L in s) == (L in c) for L in L5)), 5.0


# ----------------------------------------------------------------------------- questions (bank + user)
def uq_row_to_q(r, own_name=None):
    return dict(qid=f"u-{r['id']}", question=r["question"], options=json.loads(r["options"]),
                correct=json.loads(r["correct"]), pid=None, cid=r["cid"] or "",
                book=C.chapters.get(r["cid"], {}).get("book", ""), chapter=C.chapters.get(r["cid"], {}).get("chapter", ""),
                heading="", page=None, explanation=r["explanation"] or "", evidence=[""] * 5,
                source="mine" if own_name is None else "community", author=own_name, visibility=r["visibility"],
                owner_id=r["user_id"])


def get_q(con, qid, uid=None):
    if qid.startswith("u-"):
        r = con.execute("select uq.*, u.name from uquestions uq join users u on u.id=uq.user_id where uq.id=?",
                        (int(qid[2:]),)).fetchone()
        if not r or (r["user_id"] != uid and r["visibility"] != "shared"):
            return None
        return uq_row_to_q(r, None if r["user_id"] == uid else r["name"])
    return C.qs.get(qid)


def explain(q):
    """Legal-scrubbed explanation response: never ships raw textbook paragraphs."""
    p = C.paras.get(q["pid"]) if q.get("pid") else None
    return dict(qid=q["qid"], correct=q["correct"], explanation=q["explanation"],
                options=q["options"], reference=p and dict(book=p["book"], chapter=p["chapter"],
                                                           heading=p["heading"], page=p["page"], cid=p["cid"]),
                author=q.get("author"))


def last_results(con, uid):
    rows = con.execute("""select a.qid, a.exact from answers a join tests t on t.id=a.test_id
        where t.user_id=? and (t.finished is not null or t.live=1) order by a.answered""", (uid,)).fetchall()
    last, ever = {}, set()
    for r in rows:
        last[r["qid"]] = r["exact"]
        if not r["exact"]:
            ever.add(r["qid"])
    return last, ever


# ----------------------------------------------------------------------------- active recall
def recall_items(cid=None):
    out = []
    for k, pids in C.groups.items():
        g_cid, heading = k.split("|", 1)
        if cid and g_cid != cid:
            continue
        text = "\n\n".join(C.paras[p]["text"] for p in pids)
        digits = sum(ch.isdigit() for ch in text) / len(text)
        sentences = len(re.findall(r"[a-zăâîșțşţ]{3,}[.;]\s", text))
        if (300 <= len(text) <= 6000 and pids[0].split("#")[1] != "0" and text.count("•") < 4 and digits < .06
                and sentences >= 2):
            out.append(k)
    return out


def recall_item(key):
    cid, heading = key.split("|", 1)
    pids = C.groups[key]
    text = "\n\n".join(C.paras[p]["text"] for p in pids)
    ideas = []
    sp = C.study.get("paragraphs", {}) if C.study else {}
    for p in pids:
        ideas += sp.get(p, {}).get("ideas", [])
    generated = bool(ideas)
    if not ideas:  # fallback: the paragraph's own sentences
        ideas = [s for s in re.split(r"(?<=[.;!?])\s+(?=[A-ZĂÂÎȘȚŞŢ(])", ws(text)) if len(s) > 40][:8]
    ch = C.chapters[cid]
    return dict(key=key, cid=cid, heading=heading, book=ch["book"], chapter=ch["chapter"],
                page=C.paras[pids[0]]["page"], text=text, ideas=ideas, ideas_generated=generated, pids=pids)


def grade_recall_builtin(item, answer):
    ans = set(content_stems(answer))
    res = []
    for idea in item["ideas"]:
        st = list(dict.fromkeys(content_stems(idea)))
        if not st:
            continue
        w = sum(C.idf.get(s, 3) for s in st)
        hit = sum(C.idf.get(s, 3) for s in st if s in ans)
        frac = hit / w if w else 0
        res.append(dict(idea=idea, status="covered" if frac >= .5 else "partial" if frac >= .25 else "missing",
                        coverage=round(frac, 2)))
    score = round(100 * sum({"covered": 1, "partial": .5}.get(r["status"], 0) for r in res) / max(len(res), 1))
    # key terms of the original that the answer does not contain
    orig = Counter(content_stems(item["text"]))
    key = sorted(orig, key=lambda s: -C.idf.get(s, 0) * (1 + math.log(orig[s])))[:25]
    surface = {}
    for w in re.findall(r"[\wăâîșțşţĂÂÎȘȚŞŢ-]+", item["text"]):
        s = fold(w)[:6]
        if len(w) >= 4 and s not in surface:
            surface[s] = w
    missing = [surface.get(s, s) for s in key if s not in ans][:12]
    found = [surface.get(s, s) for s in key if s in ans][:12]
    return dict(score=score, ideas=res, missing_terms=missing, found_terms=found, errors=[],
                feedback="Evaluare automată: fiecare idee esențială e căutată în răspunsul tău după termenii ei cheie "
                         "(fără diacritice, după rădăcina cuvântului). Nu verifică dacă afirmațiile tale sunt corecte.")


LLM_PROMPT = """Ești examinator la rezidențiat. Studentul a scris din memorie ce își amintește despre secțiunea „{heading}”.
Compară răspunsul lui cu textul original din manual și cu ideile esențiale.

Text original:
\"\"\"{text}\"\"\"

Idei esențiale:
{ideas}

Răspunsul studentului:
\"\"\"{answer}\"\"\"

Întoarce JSON cu:
- "ideas": pentru fiecare idee esențială, în ordine, {{"idea": textul ideii, "status": "covered" | "partial" | "missing"}};
- "errors": afirmații din răspunsul studentului care contrazic textul original (listă goală dacă nu sunt);
- "score": 0–100, cât din conținutul esențial a reprodus corect;
- "feedback": 2–3 propoziții în română: ce a reținut bine, ce trebuie recitit."""

LLM_SCHEMA = {"type": "object", "properties": {
    "ideas": {"type": "array", "items": {"type": "object", "properties": {
        "idea": {"type": "string"}, "status": {"type": "string", "enum": ["covered", "partial", "missing"]}},
        "required": ["idea", "status"]}},
    "errors": {"type": "array", "items": {"type": "string"}},
    "score": {"type": "integer", "minimum": 0, "maximum": 100},
    "feedback": {"type": "string"}}, "required": ["ideas", "errors", "score", "feedback"]}


def llm_model():
    global LLM_MODEL
    if not LLM_MODEL:
        with urllib.request.urlopen(LLM_URL + "/models", timeout=5) as r:
            LLM_MODEL = json.load(r)["data"][0]["id"]
    return LLM_MODEL


def llm_status():
    if not LLM_URL:
        return dict(available=False, reason="LLM_URL nu este setat")
    try:
        return dict(available=True, model=llm_model(), url=LLM_URL)
    except Exception as e:
        return dict(available=False, reason=f"{LLM_URL} nu răspunde ({type(e).__name__})")


def grade_recall_llm(item, answer):
    body = dict(model=llm_model(), temperature=0, max_tokens=1500,
                messages=[{"role": "user", "content": LLM_PROMPT.format(
                    heading=item["heading"], text=item["text"][:12000], answer=answer[:6000],
                    ideas="\n".join(f"{i + 1}. {x}" for i, x in enumerate(item["ideas"])))}],
                response_format={"type": "json_schema", "json_schema": {"name": "grade", "schema": LLM_SCHEMA}},
                chat_template_kwargs={"enable_thinking": False})
    req = urllib.request.Request(LLM_URL + "/chat/completions", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        txt = json.load(r)["choices"][0]["message"]["content"]
    m = re.search(r"\{.*\}", txt, re.S)
    out = json.loads(m.group(0))
    builtin = grade_recall_builtin(item, answer)
    out["missing_terms"], out["found_terms"] = builtin["missing_terms"], builtin["found_terms"]
    out["score"] = max(0, min(100, int(out.get("score", 0))))
    return out


# ----------------------------------------------------------------------------- fill in the blanks
def split_sentences(text):
    return [s for s in re.split(r"(?<=[.;!?])\s+(?=[A-ZĂÂÎȘȚŞŢ(])", ws(text))]


def cloze_for(pid):
    p = C.paras[pid]
    gen = (C.study.get("paragraphs", {}) if C.study else {}).get(pid, {}).get("cloze")
    items = []
    if gen:
        for c in gen:
            items.append(dict(s=c["s"], terms=c["t"], generated=True))
    else:
        for s in split_sentences(p["text"]):
            if not 60 <= len(s) <= 320:
                continue
            toks = [(m.group(0), m.start()) for m in re.finditer(r"[\wăâîșțşţĂÂÎȘȚŞŢ-]+", s)]
            cand = [(C.idf.get(fold(w)[:6], 0), w) for w, _ in toks
                    if len(w) >= 6 and fold(w) not in STOP_F and not any(ch.isdigit() for ch in w)]
            cand.sort(reverse=True)
            terms = []
            for sc, w in cand:
                if sc > 4 and w not in terms:
                    terms.append(w)
                if len(terms) == 2:
                    break
            if terms:
                items.append(dict(s=s, terms=terms, generated=False))
        items = items[:3]
    out = []
    for it in items:
        s, spans = it["s"], []
        for t in it["terms"]:
            i = s.find(t)
            if i >= 0 and not any(a < i + len(t) and i < b for a, b in spans):
                spans.append((i, i + len(t)))
        spans.sort()
        if not spans:
            continue
        parts, last = [], 0
        for a, b in spans:
            parts.append(dict(t=s[last:a]))
            parts.append(dict(blank=s[a:b]))
            last = b
        parts.append(dict(t=s[last:]))
        out.append(dict(pid=pid, parts=parts, generated=it["generated"], book=p["book"], chapter=p["chapter"],
                        heading=p["heading"], page=p["page"]))
    return out


# ----------------------------------------------------------------------------- mindmap fallback
def fallback_mindmap(cid):
    ch = C.chapters[cid]
    heads = C.study.get("headings", {}).get(cid, []) if C.study else []
    if heads:
        top = sorted(heads, key=lambda h: -len(" ".join(h["points"])))[:8]
        order = {h["heading"]: i for i, h in enumerate(heads)}
        top.sort(key=lambda h: order[h["heading"]])
        return dict(centru=ch["chapter"][:40], ramuri=[dict(titlu=h["heading"][:60], noduri=[
            dict(titlu=pt[:70], detalii=[]) for pt in h["points"][:4]]) for h in top], generated=False)
    groups = [(k.split("|", 1)[1], pids) for k, pids in C.groups.items() if k.startswith(cid + "|")]
    groups = [g for g in groups if g[1][0].split("#")[1] != "0"]
    top = sorted(groups, key=lambda g: -sum(len(C.paras[p]["text"]) for p in g[1]))[:8]
    order = {g[0]: i for i, g in enumerate(groups)}
    top.sort(key=lambda g: order[g[0]])
    branches = []
    for h, pids in top:
        cnt = Counter()
        for p in pids:
            cnt.update(content_stems(C.paras[p]["text"]))
        surface = {}
        for p in pids:
            for w in re.findall(r"[\wăâîșțşţĂÂÎȘȚŞŢ-]+", C.paras[p]["text"]):
                surface.setdefault(fold(w)[:6], w)
        key = sorted(cnt, key=lambda s: -C.idf.get(s, 0) * math.log(1 + cnt[s]))[:4]
        branches.append(dict(titlu=h[:60], noduri=[dict(titlu=surface.get(s, s), detalii=[]) for s in key]))
    return dict(centru=ch["chapter"][:40], ramuri=branches, generated=False)


# ----------------------------------------------------------------------------- SM-2
def sm2(card, q):
    """q: 0 again, 1 hard, 2 good, 3 easy."""
    ease, interval, reps, lapses = card["ease"], card["interval"], card["reps"], card["lapses"]
    now = time.time()
    if q == 0:
        reps, lapses, interval = 0, lapses + 1, 0
        ease = max(1.3, ease - 0.2)
        due = now + 600
    else:
        if reps == 0:
            interval = 1 if q < 3 else 3
        elif reps == 1:
            interval = 3 if q == 1 else 6
        else:
            interval = interval * (1.2 if q == 1 else ease if q == 2 else ease * 1.3)
        ease = max(1.3, ease + {1: -0.15, 2: 0, 3: 0.15}[q])
        reps += 1
        due = now + interval * 86400
    return dict(ease=round(ease, 3), interval=round(interval, 2), reps=reps, lapses=lapses, due=due)


# ----------------------------------------------------------------------------- HTTP
class Err(Exception):
    def __init__(self, code, msg, headers=None):
        super().__init__(msg)
        self.code, self.msg, self.headers = code, msg, headers or {}


class RateLimiter:
    """Sliding-window limiter kept in memory (one server process). Keys are e.g. ("auth", ip)."""

    def __init__(self):
        self.hits = defaultdict(list)
        self.lock = threading.Lock()

    def check(self, key, limit, window=60.0, now=None):
        now = time.time() if now is None else now
        with self.lock:
            if len(self.hits) > 1000:
                cutoff = now - window
                stale = [k for k, ts in self.hits.items() if not ts or ts[-1] <= cutoff]
                for k in stale:
                    del self.hits[k]
            q = [t for t in self.hits[key] if t > now - window]
            if len(q) >= limit:
                self.hits[key] = q
                retry = max(1, int(q[0] + window - now) + 1)
                raise Err(429, "Prea multe cereri. Reîncearcă puțin mai târziu.", {"Retry-After": str(retry)})
            q.append(now)
            self.hits[key] = q


LIMITS = RateLimiter()
AUTH_PER_MIN = int(os.environ.get("RATE_AUTH_PER_MIN", 10))     # login/register attempts per IP
WRITES_PER_MIN = int(os.environ.get("RATE_WRITES_PER_MIN", 120))  # POST/PUT/DELETE per user (or IP)


ROUTES = []


def route(method, pattern, auth=True):
    rx = re.compile("^" + re.sub(r":(\w+)", r"(?P<\1>[^/]+)", pattern) + "$")

    def deco(fn):
        ROUTES.append((method, rx, fn, auth))
        return fn
    return deco


class H(http.server.BaseHTTPRequestHandler):
    server_version = "Rezidentiat/1.0"

    def log_message(self, fmt, *a):
        if os.environ.get("APP_LOG"):
            super().log_message(fmt, *a)

    def send_json(self, obj, code=200, headers=None):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(b)

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def do_PUT(self):
        self.handle_any("PUT")

    def do_DELETE(self):
        self.handle_any("DELETE")

    def token(self):
        """Session token from "Authorization: Bearer" (native apps) or the sid cookie (web app)."""
        m = re.match(r"Bearer ([0-9a-f]{16,128})$", self.headers.get("Authorization", "").strip())
        if m:
            return m.group(1)
        m = re.search(r"(?:^|;\s*)sid=([0-9a-f]+)", self.headers.get("Cookie", ""))
        return m.group(1) if m else None

    def user(self, con):
        tok = self.token()
        if not tok:
            return None
        r = con.execute("""select u.id, u.name from sessions s join users u on u.id=s.user_id
            where s.token=? and s.created>?""", (tok, time.time() - SESSION_DAYS * 86400)).fetchone()
        return dict(r) if r else None

    def handle_any(self, method):
        u = urlparse(self.path)
        if u.path == "/health" and method == "GET":
            return self.send_json({"status": "ok", "questions": len(C.qs), "chapters": len(C.chapters),
                                   "study_content": bool(C.study), "version": self.server_version})
        if u.path == "/" and method in ("GET", "HEAD"):
            self.send_response(302)
            self.send_header("Location", "/genmed/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if u.path == "/genmed" or u.path.startswith("/genmed/"):
            return self.genmed(u.path, u.query) if method in ("GET", "HEAD") else self.send_json({"error": "not found"}, 404)
        if not u.path.startswith("/api/"):
            return self.send_json({"error": "not found"}, 404)
        for m, rx, fn, auth in ROUTES:
            mm = rx.match(u.path)
            if m == method and mm:
                break
        else:
            return self.send_json({"error": "not found"}, 404)
        con = db()
        try:
            me = self.user(con)
            if auth and not me:
                raise Err(401, "Trebuie să fii autentificat.")
            ip = self.client_address[0]
            if TRUST_PROXY:
                ip = (self.headers.get("CF-Connecting-IP")
                      or (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
                      or ip)
            if fn.__name__ in ("r_login", "r_register"):
                LIMITS.check(("auth", ip), AUTH_PER_MIN)
            elif method != "GET":
                LIMITS.check(("write", me["id"] if me else ip), WRITES_PER_MIN)
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise Err(400, "Content-Length invalid.")
            if n > MAX_BODY:
                # Discard a moderately oversized body first: closing while the client is still sending would reset the
                # connection and the client would never see the 413.
                left = min(n, 8 * MAX_BODY)
                while left > 0 and (chunk := self.rfile.read(min(left, 65536))):
                    left -= len(chunk)
                raise Err(413, "Cererea este prea mare.")
            try:
                body = json.loads(self.rfile.read(n) or b"{}") if n else {}
            except (json.JSONDecodeError, UnicodeDecodeError):
                raise Err(400, "JSON invalid.")
            if not isinstance(body, dict):
                raise Err(400, "Corpul cererii trebuie să fie un obiect JSON.")
            qs = {k: v[0] for k, v in parse_qs(u.query).items()}
            res = fn(self, con, me, body=body, q=qs, **mm.groupdict())
            con.commit()
            if isinstance(res, tuple):
                self.send_json(res[0], headers=res[1])
            else:
                self.send_json(res)
        except Err as e:
            self.send_json({"error": e.msg}, e.code, e.headers)
        except Exception as e:  # noqa
            import traceback
            traceback.print_exc()
            self.send_json({"error": "Eroare internă de server."}, 500)
        finally:
            con.close()

    # ---- genMed web app (browser mirror of the iOS app)
    GENMED_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                    ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                    ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json; charset=utf-8",
                    ".webmanifest": "application/manifest+json"}
    GENMED_CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
                  "connect-src 'self'; font-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; "
                  "frame-ancestors 'none'")

    def genmed(self, path, query=""):
        if path == "/genmed":
            self.send_response(301)
            self.send_header("Location", "/genmed/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        rel = path[len("/genmed/"):]
        m = re.fullmatch(r"content/(content-[a-z0-9-]+\.json)", rel)
        if m:
            # Versioned requests (?v=<content version>) never change; the index is always revalidated.
            f, immutable = GENMED_CONTENT / m.group(1), "v=" in query
        else:
            f, immutable = (GENMED_WEB / (rel or "index.html")).resolve(), False
            if not f.is_relative_to(GENMED_WEB):
                return self.send_json({"error": "not found"}, 404)
            if not f.is_file() and "." not in Path(rel).name:
                f = GENMED_WEB / "index.html"  # client-side routes
        ctype = self.GENMED_TYPES.get(f.suffix)  # only web files: notes, .DS_Store and the like stay private
        if not ctype or not f.is_file():
            return self.send_json({"error": "not found"}, 404)
        body = f.read_bytes()
        gz = "gzip" in self.headers.get("Accept-Encoding", "") and f.suffix in (".json", ".js", ".css", ".html", ".svg")
        if gz:
            body = gzip_cached(f, body)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        if gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Cache-Control", "public, max-age=31536000, immutable" if immutable else "no-cache")
        self.send_header("Content-Security-Policy", self.GENMED_CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.handle_any("HEAD")

    def static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        f = (STATIC / path.lstrip("/")).resolve()
        if not str(f).startswith(str(STATIC)) or not f.is_file():
            f = STATIC / "index.html"
        ctype = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml"}.get(
            f.suffix, "application/octet-stream")
        b = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(b)


_GZ = {}
_GZ_LOCK = threading.Lock()


def gzip_cached(path, raw):
    """Compressed bytes of a static file, cached by path and modification time."""
    key = (str(path), path.stat().st_mtime_ns)
    with _GZ_LOCK:
        if key not in _GZ:
            _GZ[key] = gzip.compress(raw, 6)
        return _GZ[key]


def need(body, *keys):
    for k in keys:
        if body.get(k) in (None, "", []):
            raise Err(400, f"Lipsește câmpul „{k}”.")


# ---- auth
@route("POST", "/api/register", auth=False)
def r_register(h, con, me, body, q):
    need(body, "name", "password")
    if not isinstance(body["name"], str) or not isinstance(body["password"], str):
        raise Err(400, "Nume sau parolă invalide.")
    name = ws(body["name"])[:40]
    if len(body["password"]) < MIN_PASSWORD:
        raise Err(400, f"Parola trebuie să aibă cel puțin {MIN_PASSWORD} caractere.")
    if con.execute("select 1 from users where lower(name)=lower(?)", (name,)).fetchone():
        raise Err(400, "Numele este deja folosit.")
    salt = secrets.token_hex(16)
    cur = con.execute("insert into users(name, salt, pw, created) values(?,?,?,?)",
                      (name, salt, hash_pw(body["password"], salt), time.time()))
    deck = con.execute("insert into decks(user_id, name, created) values(?,?,?)", (cur.lastrowid, "Flashcarduri", time.time()))
    return login_response(con, cur.lastrowid, name, native=body.get("client") == "native")


def login_response(con, uid, name, native=False):
    """Web clients get an HttpOnly cookie; native apps (client="native") get the token in the body and
    send it back as "Authorization: Bearer <token>"."""
    tok = secrets.token_hex(24)
    con.execute("insert into sessions values(?,?,?)", (tok, uid, time.time()))
    if native:
        return {"id": uid, "name": name, "token": tok}
    return {"id": uid, "name": name}, {"Set-Cookie": f"sid={tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000"}


@route("POST", "/api/login", auth=False)
def r_login(h, con, me, body, q):
    need(body, "name", "password")
    if not isinstance(body["name"], str) or not isinstance(body["password"], str):
        raise Err(400, "Nume sau parolă greșită.")
    r = con.execute("select * from users where lower(name)=lower(?)", (ws(body["name"]),)).fetchone()
    if not r or not secrets.compare_digest(hash_pw(body["password"], r["salt"]), r["pw"]):
        raise Err(400, "Nume sau parolă greșită.")
    return login_response(con, r["id"], r["name"], native=body.get("client") == "native")


@route("POST", "/api/logout", auth=False)
def r_logout(h, con, me, body, q):
    tok = h.token()
    if tok:
        con.execute("delete from sessions where token=?", (tok,))
    return {"ok": True}, {"Set-Cookie": "sid=; Path=/; Max-Age=0"}


@route("GET", "/api/me", auth=False)
def r_me(h, con, me, body, q):
    return {"user": me, "llm": llm_status(), "study_model": C.study.get("model") if C.study else None}


@route("DELETE", "/api/account")
def r_delete_account(h, con, me, body, q):
    """Apple App Store Guideline 5.1.1(v) + GDPR right to erasure: permanently delete user & all records."""
    uid = me["id"]
    for tbl in ("sessions", "notes", "uquestions", "recall", "cloze", "qreports"):
        con.execute(f"delete from {tbl} where user_id=?", (uid,))
    con.execute("delete from answers where test_id in (select id from tests where user_id=?)", (uid,))
    con.execute("delete from tests where user_id=?", (uid,))
    con.execute("delete from cards where deck_id in (select id from decks where user_id=?)", (uid,))
    con.execute("delete from decks where user_id=?", (uid,))
    con.execute("delete from users where id=?", (uid,))
    return {"ok": True, "deleted": True}, {"Set-Cookie": "sid=; Path=/; Max-Age=0"}


@route("POST", "/api/reports", auth=False)
def r_report_question(h, con, me, body, q):
    """1-tap student error report for continuous Qbank quality triage."""
    need(body, "qid", "reason")
    qid = ws(str(body["qid"]))[:64]
    reason = ws(str(body["reason"]))[:40]
    note = ws(str(body.get("note") or ""))[:2000]
    ch = ws(str(body.get("chapter") or ""))[:32]
    page = body.get("page")
    page = int(page) if isinstance(page, int) or (isinstance(page, str) and page.isdigit()) else None
    cur = con.execute("insert into qreports(user_id, qid, chapter, page, reason, note, created) values(?,?,?,?,?,?,?)",
                      (me["id"] if me else None, qid, ch, page, reason, note, time.time()))
    return {"ok": True, "id": cur.lastrowid}


# ---- catalog and reading
@route("GET", "/api/catalog")
def r_catalog(h, con, me, body, q):
    mine = con.execute("select cid, count(*) n from uquestions where user_id=? group by cid", (me["id"],)).fetchall()
    shared = con.execute("select cid, count(*) n from uquestions where user_id!=? and visibility='shared' group by cid",
                         (me["id"],)).fetchall()
    return {"chapters": C.catalog(), "mine": {r["cid"]: r["n"] for r in mine},
            "community": {r["cid"]: r["n"] for r in shared}}


@route("GET", "/api/paragraphs")
def r_paragraphs(h, con, me, body, q):
    raise Err(410, "Textul integral al manualelor nu este distribuit în aplicație. Folosește Book-Companion cu manualul tipărit.")


@route("GET", "/api/chapter/:cid")
def r_chapter(h, con, me, body, cid, q):
    if cid not in C.chapters:
        raise Err(404, "Capitol necunoscut.")
    ch = C.chapters[cid]
    s = C.study.get("chapters", {}).get(cid, {}) if C.study else {}
    mm = s.get("mindmap")
    if mm:
        mm = dict(mm, generated=True)
    return dict(id=cid, book=ch["book"], chapter=ch["chapter"], pages=ch["pages"], summary=s.get("summary"),
                headings=C.study.get("headings", {}).get(cid, []) if C.study else [],
                mindmap=mm or fallback_mindmap(cid), model=C.study.get("model") if C.study else None,
                n_questions=len(ch["qids"]))


# ---- tests
def pick_pool(con, me, body):
    cids = set(body.get("cids") or [])
    src = body.get("sources") or {"bank": True}
    pool = []
    mode = body.get("mode", "practice")
    if mode == "pages":
        cid = body.get("cid")
        if cid not in C.chapters:
            raise Err(400, "Alege un capitol.")
        a, b = int(body.get("page_from") or 1), int(body.get("page_to") or 999)
        if a > b:
            raise Err(400, "Intervalul de pagini nu este valid.")
        return [x for x in C.chapters[cid]["qids"] if a <= C.qs[x]["page"] <= b]
    if mode == "wrong":
        last, ever = last_results(con, me["id"])
        ids = ever if body.get("ever") else {k for k, v in last.items() if not v}
        out = []
        for x in ids:
            qq = get_q(con, x, me["id"])
            if qq and (not cids or qq["cid"] in cids):
                out.append(x)
        return out
    if src.get("bank", True):
        for cid in (cids or C.chapters):
            pool += C.chapters[cid]["qids"]
    if src.get("mine"):
        pool += [f"u-{r['id']}" for r in con.execute("select id, cid from uquestions where user_id=?", (me["id"],))
                 if not cids or r["cid"] in cids]
    if src.get("community"):
        pool += [f"u-{r['id']}" for r in con.execute(
            "select id, cid from uquestions where user_id!=? and visibility='shared'", (me["id"],))
            if not cids or r["cid"] in cids]
    if body.get("unseen"):
        seen = {r["qid"] for r in con.execute(
            "select distinct a.qid from answers a join tests t on t.id=a.test_id where t.user_id=?", (me["id"],))}
        pool = [x for x in pool if x not in seen]
    return pool


@route("POST", "/api/tests")
def r_new_test(h, con, me, body, q):
    pool = list(dict.fromkeys(pick_pool(con, me, body)))
    if not pool:
        raise Err(400, "Nu există grile pentru selecția aleasă.")
    n = max(1, min(int(body.get("n") or 200), len(pool)))
    rng = random.Random()
    chosen = rng.sample(pool, n)
    qmap = {x: get_q(con, x, me["id"]) for x in chosen}
    if body.get("shuffle_q", True):
        rng.shuffle(chosen)
    else:  # exam order: single-answer first, then multiple, each by chapter and page
        corder = {c: i for i, c in enumerate(C.chapters)}
        chosen.sort(key=lambda x: (len(qmap[x]["correct"]) > 1, corder.get(qmap[x]["cid"], 99),
                                   qmap[x]["page"] or 0))
    items = []
    for x in chosen:
        perm = list(range(5))
        if body.get("shuffle_opts", True):
            rng.shuffle(perm)
        items.append([x, perm])
    mode = body.get("mode", "practice")
    tl = int(body.get("time_limit") or 0)
    if mode == "exam" and body.get("time_limit") is None:
        tl = round(EXAM_SECONDS * n / 200)
    title = ws(body.get("title")) or {"exam": "Simulare", "practice": "Antrenament", "wrong": "Grile greșite",
                                      "pages": "Interval de pagini"}.get(mode, "Test")
    cur = con.execute("insert into tests(user_id, title, mode, created, live, time_limit, items) values(?,?,?,?,?,?,?)",
                      (me["id"], title, mode, time.time(), int(bool(body.get("live"))), tl, json.dumps(items)))
    return {"id": cur.lastrowid, "n": n, "pool": len(pool)}


def test_or_404(con, me, tid):
    t = con.execute("select * from tests where id=? and user_id=?", (int(tid), me["id"])).fetchone()
    if not t:
        raise Err(404, "Testul nu există.")
    return t


def disp(q, perm, sel_orig=None):
    """Question as shown: option i on screen is original option perm[i]."""
    opts = [dict(letter=L5[i], text=q["options"][perm[i]]) for i in range(5)]
    inv = {perm[i]: i for i in range(5)}
    to_disp = lambda letters: sorted(L5[inv[L5.index(L)]] for L in letters)
    return opts, to_disp


@route("GET", "/api/tests/:tid")
def r_test(h, con, me, body, q, tid):
    t = test_or_404(con, me, tid)
    ans = {r["qid"]: dict(r) for r in con.execute("select * from answers where test_id=?", (t["id"],))}
    done = t["finished"] is not None
    out = []
    for i, (qid, perm) in enumerate(json.loads(t["items"])):
        qq = get_q(con, qid, me["id"])
        if not qq:
            qq = dict(qid=qid, question="(grilă ștearsă)", options=[""] * 5, correct=["A"], cid="", book="",
                      chapter="", page=None, explanation="", evidence=[""] * 5, source="deleted", pid=None)
        opts, to_disp = disp(qq, perm)
        a = ans.get(qid)
        item = dict(n=i + 1, qid=qid, question=qq["question"], options=opts,
                    type="CS" if len(qq["correct"]) == 1 else "CM", book=qq["book"], chapter=qq["chapter"],
                    page=qq["page"], source=qq["source"], author=qq.get("author"),
                    selected=to_disp(json.loads(a["selected"])) if a else [])
        if a and (done or t["live"]):
            ex = explain(qq)
            ex["correct"] = to_disp(qq["correct"])
            ex["evidence"] = [qq["evidence"][perm[k]] for k in range(5)]
            ex["options"] = [o["text"] for o in opts]
            item.update(result=dict(exact=bool(a["exact"]), points=a["points"], max_points=a["max_points"]), explain=ex)
        elif done:
            ex = explain(qq)
            ex["correct"] = to_disp(qq["correct"])
            ex["evidence"] = [qq["evidence"][perm[k]] for k in range(5)]
            ex["options"] = [o["text"] for o in opts]
            mx = 4.0 if len(qq["correct"]) == 1 else 5.0
            item.update(result=dict(exact=False, points=0.0, max_points=mx, unanswered=True), explain=ex)
        out.append(item)
    return dict(id=t["id"], title=t["title"], mode=t["mode"], created=t["created"], finished=t["finished"],
                live=bool(t["live"]), time_limit=t["time_limit"], score=t["score"], max_score=t["max_score"],
                n_exact=t["n_exact"], items=out, now=time.time())


@route("POST", "/api/tests/:tid/answer")
def r_answer(h, con, me, body, q, tid):
    t = test_or_404(con, me, tid)
    if t["finished"]:
        raise Err(400, "Testul este încheiat.")
    items = dict((x, p) for x, p in json.loads(t["items"]))
    qid = body.get("qid")
    if qid not in items:
        raise Err(400, "Grila nu face parte din test.")
    perm = items[qid]
    sel_disp = [L for L in body.get("selected", []) if L in L5]
    if t["live"] and con.execute("select 1 from answers where test_id=? and qid=?", (t["id"], qid)).fetchone():
        raise Err(400, "Ai răspuns deja la această grilă.")
    if not sel_disp:
        con.execute("delete from answers where test_id=? and qid=?", (t["id"], qid))
        return {"ok": True}
    sel = sorted(L5[perm[L5.index(L)]] for L in sel_disp)
    qq = get_q(con, qid, me["id"])
    exact, pts, mx = grade(qq["correct"], sel)
    con.execute("insert or replace into answers values(?,?,?,?,?,?,?)",
                (t["id"], qid, json.dumps(sel), int(exact), pts, mx, time.time()))
    if not t["live"]:
        return {"ok": True}
    opts, to_disp = disp(qq, perm)
    ex = explain(qq)
    ex["correct"] = to_disp(qq["correct"])
    ex["evidence"] = [qq["evidence"][perm[k]] for k in range(5)]
    ex["options"] = [o["text"] for o in opts]
    return {"ok": True, "result": dict(exact=exact, points=pts, max_points=mx), "explain": ex}


@route("POST", "/api/tests/:tid/finish")
def r_finish(h, con, me, body, q, tid):
    t = test_or_404(con, me, tid)
    if t["finished"]:
        return {"ok": True}
    items = json.loads(t["items"])
    mx = 0.0
    for qid, _ in items:
        qq = get_q(con, qid, me["id"])
        mx += 4.0 if qq and len(qq["correct"]) == 1 else 5.0
    r = con.execute("select coalesce(sum(points),0) s, coalesce(sum(exact),0) e from answers where test_id=?",
                    (t["id"],)).fetchone()
    con.execute("update tests set finished=?, score=?, max_score=?, n_exact=? where id=?",
                (time.time(), r["s"], mx, r["e"], t["id"]))
    return {"ok": True}


@route("DELETE", "/api/tests/:tid")
def r_del_test(h, con, me, body, q, tid):
    t = test_or_404(con, me, tid)
    con.execute("delete from answers where test_id=?", (t["id"],))
    con.execute("delete from tests where id=?", (t["id"],))
    return {"ok": True}


@route("GET", "/api/tests")
def r_tests(h, con, me, body, q):
    rows = con.execute("""select t.id, t.title, t.mode, t.created, t.finished, t.live, t.score, t.max_score, t.n_exact,
        t.items, (select count(*) from answers a where a.test_id=t.id) answered from tests t where user_id=?
        order by t.created desc limit 200""", (me["id"],)).fetchall()
    return {"tests": [dict({k: r[k] for k in r.keys() if k != "items"}, n=len(json.loads(r["items"]))) for r in rows]}


@route("GET", "/api/questions/:qid/explain")
def r_explain(h, con, me, body, q, qid):
    qq = get_q(con, qid, me["id"])
    if not qq:
        raise Err(404, "Grila nu există.")
    return explain(qq)


@route("GET", "/api/wrong")
def r_wrong(h, con, me, body, q):
    last, ever = last_results(con, me["id"])
    now_wrong = [k for k, v in last.items() if not v]
    by = Counter()
    for x in now_wrong:
        qq = get_q(con, x, me["id"])
        if qq:
            by[qq["cid"]] += 1
    return {"now_wrong": len(now_wrong), "ever_wrong": len(ever), "by_chapter": by}


# ---- stats
@route("GET", "/api/stats")
def r_stats(h, con, me, body, q):
    last, ever = last_results(con, me["id"])
    per = defaultdict(lambda: [0, 0])
    for qid, ok in last.items():
        qq = get_q(con, qid, me["id"])
        if qq:
            per[qq["cid"]][0] += ok
            per[qq["cid"]][1] += 1
    tot = con.execute("""select count(*) n, coalesce(sum(exact),0) e from answers a join tests t on t.id=a.test_id
        where t.user_id=?""", (me["id"],)).fetchone()
    due = con.execute("""select count(*) from cards c join decks d on d.id=c.deck_id where d.user_id=? and c.due<=?""",
                      (me["id"], time.time())).fetchone()[0]
    rec = con.execute("select count(*) n, avg(score) s from recall where user_id=?", (me["id"],)).fetchone()
    cl = con.execute("select coalesce(sum(right),0) r, coalesce(sum(total),0) t from cloze where user_id=?",
                     (me["id"],)).fetchone()
    return dict(answers=tot["n"], exact=tot["e"], distinct=len(last), wrong_now=sum(1 for v in last.values() if not v),
                bank=len(C.qs), per_chapter={k: {"right": v[0], "seen": v[1]} for k, v in per.items()},
                due_cards=due, recall_n=rec["n"], recall_avg=rec["s"], cloze_right=cl["r"], cloze_total=cl["t"],
                notes=con.execute("select count(*) from notes where user_id=?", (me["id"],)).fetchone()[0],
                my_questions=con.execute("select count(*) from uquestions where user_id=?", (me["id"],)).fetchone()[0])


# ---- notes
def note_out(r):
    return dict(id=r["id"], title=r["title"], body=r["body"], tags=json.loads(r["tags"] or "[]"),
                ref=json.loads(r["ref"] or "null"), created=r["created"], updated=r["updated"])


@route("GET", "/api/notes")
def r_notes(h, con, me, body, q):
    rows = con.execute("select * from notes where user_id=? order by updated desc", (me["id"],)).fetchall()
    out = [note_out(r) for r in rows]
    if q.get("q"):
        s = fold(q["q"])
        out = [n for n in out if s in fold(n["title"] + " " + n["body"] + " " + " ".join(n["tags"]))]
    if q.get("tag"):
        out = [n for n in out if q["tag"] in n["tags"]]
    return {"notes": out}


@route("POST", "/api/notes")
def r_note_new(h, con, me, body, q):
    if not ws(body.get("body")) and not ws(body.get("title")):
        raise Err(400, "Notița este goală.")
    tags = [ws(t) for t in body.get("tags", []) if ws(t)][:12]
    now = time.time()
    cur = con.execute("insert into notes(user_id, title, body, tags, ref, created, updated) values(?,?,?,?,?,?,?)",
                      (me["id"], ws(body.get("title"))[:200] or "Fără titlu", body.get("body", "")[:20000],
                       json.dumps(tags, ensure_ascii=False), json.dumps(body.get("ref"), ensure_ascii=False), now, now))
    return note_out(con.execute("select * from notes where id=?", (cur.lastrowid,)).fetchone())


@route("PUT", "/api/notes/:nid")
def r_note_edit(h, con, me, body, q, nid):
    r = con.execute("select * from notes where id=? and user_id=?", (int(nid), me["id"])).fetchone()
    if not r:
        raise Err(404, "Notița nu există.")
    tags = [ws(t) for t in body.get("tags", json.loads(r["tags"] or "[]")) if ws(t)][:12]
    con.execute("update notes set title=?, body=?, tags=?, updated=? where id=?",
                (ws(body.get("title", r["title"]))[:200] or "Fără titlu", body.get("body", r["body"])[:20000],
                 json.dumps(tags, ensure_ascii=False), time.time(), r["id"]))
    return note_out(con.execute("select * from notes where id=?", (r["id"],)).fetchone())


@route("DELETE", "/api/notes/:nid")
def r_note_del(h, con, me, body, q, nid):
    con.execute("delete from notes where id=? and user_id=?", (int(nid), me["id"]))
    return {"ok": True}


# ---- user questions
def uq_validate(body):
    need(body, "question")
    if not isinstance(body["question"], str) or not isinstance(body.get("options"), list) \
            or not all(isinstance(x, str) for x in body["options"]) or not isinstance(body.get("correct", []), list) \
            or not isinstance(body.get("explanation") or "", str) or not isinstance(body.get("cid") or "", str):
        raise Err(400, "Grila are un format invalid.")
    opts = [ws(x)[:1000] for x in body.get("options", [])]
    if len(opts) != 5 or not all(opts):
        raise Err(400, "Completează toate cele 5 variante.")
    if len({fold(o) for o in opts}) < 5:
        raise Err(400, "Variantele trebuie să fie diferite.")
    corr = sorted({L for L in body.get("correct", []) if L in L5})
    if not 1 <= len(corr) <= 4:
        raise Err(400, "Alege între 1 și 4 variante corecte.")
    cid = body.get("cid") or ""
    if cid and cid not in C.chapters:
        raise Err(400, "Capitol necunoscut.")
    vis = "shared" if body.get("visibility") == "shared" else "private"
    return ws(body["question"])[:2000], opts, corr, (body.get("explanation") or "")[:5000], cid, vis


def uq_out(r, me):
    d = uq_row_to_q(r, None if r["user_id"] == me["id"] else r["name"])
    d.update(created=r["created"], updated=r["updated"], mine=r["user_id"] == me["id"])
    return d


@route("GET", "/api/myquestions")
def r_myq(h, con, me, body, q):
    rows = con.execute("""select uq.*, u.name from uquestions uq join users u on u.id=uq.user_id
        where uq.user_id=? order by uq.updated desc""", (me["id"],)).fetchall()
    return {"questions": [uq_out(r, me) for r in rows]}


@route("GET", "/api/community")
def r_comm(h, con, me, body, q):
    rows = con.execute("""select uq.*, u.name from uquestions uq join users u on u.id=uq.user_id
        where uq.visibility='shared' order by uq.updated desc""").fetchall()
    return {"questions": [uq_out(r, me) for r in rows]}


@route("POST", "/api/myquestions")
def r_myq_new(h, con, me, body, q):
    qt, opts, corr, ex, cid, vis = uq_validate(body)
    now = time.time()
    cur = con.execute("""insert into uquestions(user_id, question, options, correct, explanation, cid, visibility,
        created, updated) values(?,?,?,?,?,?,?,?,?)""", (me["id"], qt, json.dumps(opts, ensure_ascii=False),
                                                       json.dumps(corr), ex, cid, vis, now, now))
    return {"id": cur.lastrowid, "qid": f"u-{cur.lastrowid}"}


@route("PUT", "/api/myquestions/:uid")
def r_myq_edit(h, con, me, body, q, uid):
    r = con.execute("select * from uquestions where id=? and user_id=?", (int(uid), me["id"])).fetchone()
    if not r:
        raise Err(404, "Grila nu există sau nu este a ta.")
    qt, opts, corr, ex, cid, vis = uq_validate(body)
    con.execute("""update uquestions set question=?, options=?, correct=?, explanation=?, cid=?, visibility=?,
        updated=? where id=?""", (qt, json.dumps(opts, ensure_ascii=False), json.dumps(corr), ex, cid, vis,
                                  time.time(), r["id"]))
    return {"ok": True}


@route("DELETE", "/api/myquestions/:uid")
def r_myq_del(h, con, me, body, q, uid):
    con.execute("delete from uquestions where id=? and user_id=?", (int(uid), me["id"]))
    return {"ok": True}


# ---- flashcards
def deck_or_404(con, me, did):
    d = con.execute("select * from decks where id=? and user_id=?", (int(did), me["id"])).fetchone()
    if not d:
        raise Err(404, "Setul nu există.")
    return d


@route("GET", "/api/decks")
def r_decks(h, con, me, body, q):
    now = time.time()
    rows = con.execute("""select d.*, (select count(*) from cards c where c.deck_id=d.id) n,
        (select count(*) from cards c where c.deck_id=d.id and c.due<=?) due,
        (select count(*) from cards c where c.deck_id=d.id and c.reps=0) new from decks d where d.user_id=?
        order by d.created""", (now, me["id"])).fetchall()
    return {"decks": [dict(r) for r in rows]}


@route("POST", "/api/decks")
def r_deck_new(h, con, me, body, q):
    need(body, "name")
    cur = con.execute("insert into decks(user_id, name, created) values(?,?,?)", (me["id"], ws(body["name"])[:100], time.time()))
    return {"id": cur.lastrowid}


@route("PUT", "/api/decks/:did")
def r_deck_edit(h, con, me, body, q, did):
    d = deck_or_404(con, me, did)
    need(body, "name")
    con.execute("update decks set name=? where id=?", (ws(body["name"])[:100], d["id"]))
    return {"ok": True}


@route("DELETE", "/api/decks/:did")
def r_deck_del(h, con, me, body, q, did):
    d = deck_or_404(con, me, did)
    con.execute("delete from cards where deck_id=?", (d["id"],))
    con.execute("delete from decks where id=?", (d["id"],))
    return {"ok": True}


@route("GET", "/api/decks/:did/cards")
def r_cards(h, con, me, body, q, did):
    d = deck_or_404(con, me, did)
    rows = con.execute("select * from cards where deck_id=? order by created desc", (d["id"],)).fetchall()
    return {"deck": dict(d), "cards": [dict(r) for r in rows], "now": time.time()}


@route("GET", "/api/decks/:did/study")
def r_study(h, con, me, body, q, did):
    d = deck_or_404(con, me, did)
    rows = con.execute("select * from cards where deck_id=? and due<=? order by due limit 200",
                       (d["id"], time.time())).fetchall()
    rows = list(rows)
    if q.get("all") and not rows:
        rows = list(con.execute("select * from cards where deck_id=? order by random() limit 50", (d["id"],)))
    return {"deck": dict(d), "cards": [dict(r) for r in rows]}


@route("POST", "/api/cards")
def r_card_new(h, con, me, body, q):
    need(body, "deck_id", "front", "back")
    d = deck_or_404(con, me, body["deck_id"])
    cur = con.execute("insert into cards(deck_id, front, back, source, created, due) values(?,?,?,?,?,?)",
                      (d["id"], body["front"][:4000], body["back"][:8000], json.dumps(body.get("source"), ensure_ascii=False),
                       time.time(), 0))
    return {"id": cur.lastrowid}


def card_or_404(con, me, cid):
    r = con.execute("select c.* from cards c join decks d on d.id=c.deck_id where c.id=? and d.user_id=?",
                    (int(cid), me["id"])).fetchone()
    if not r:
        raise Err(404, "Cardul nu există.")
    return r


@route("PUT", "/api/cards/:cid")
def r_card_edit(h, con, me, body, q, cid):
    r = card_or_404(con, me, cid)
    con.execute("update cards set front=?, back=? where id=?", (body.get("front", r["front"])[:4000],
                                                               body.get("back", r["back"])[:8000], r["id"]))
    return {"ok": True}


@route("DELETE", "/api/cards/:cid")
def r_card_del(h, con, me, body, q, cid):
    r = card_or_404(con, me, cid)
    con.execute("delete from cards where id=?", (r["id"],))
    return {"ok": True}


@route("POST", "/api/cards/:cid/review")
def r_card_review(h, con, me, body, q, cid):
    r = card_or_404(con, me, cid)
    g = int(body.get("grade", 2))
    if g not in (0, 1, 2, 3):
        raise Err(400, "Notă invalidă.")
    s = sm2(dict(r), g)
    con.execute("update cards set ease=?, interval=?, reps=?, lapses=?, due=? where id=?",
                (s["ease"], s["interval"], s["reps"], s["lapses"], s["due"], r["id"]))
    return s


# ---- active recall
@route("GET", "/api/recall/item")
def r_recall_item(h, con, me, body, q):
    if q.get("key"):
        if q["key"] not in C.groups:
            raise Err(404, "Secțiune necunoscută.")
        it = recall_item(q["key"])
    else:
        keys = recall_items(q.get("cid") or None)
        if not keys:
            raise Err(400, "Nu există secțiuni potrivite în acest capitol.")
        it = recall_item(random.choice(keys))
    return dict(key=it["key"], cid=it["cid"], heading=it["heading"], book=it["book"], chapter=it["chapter"],
                page=it["page"], n_ideas=len(it["ideas"]), ideas_generated=it["ideas_generated"],
                chars=len(it["text"]))


@route("GET", "/api/recall/sections")
def r_recall_sections(h, con, me, body, q):
    cid = q.get("cid")
    if cid not in C.chapters:
        raise Err(400, "Capitol necunoscut.")
    return {"sections": [dict(key=k, heading=k.split("|", 1)[1], page=C.paras[C.groups[k][0]]["page"])
                         for k in recall_items(cid)]}


@route("POST", "/api/recall/grade")
def r_recall_grade(h, con, me, body, q):
    need(body, "key", "answer")
    if body["key"] not in C.groups:
        raise Err(404, "Secțiune necunoscută.")
    it = recall_item(body["key"])
    grader, warn = "builtin", None
    if LLM_URL and body.get("use_llm", True):
        try:
            res = grade_recall_llm(it, body["answer"])
            grader = "llm:" + llm_model()
        except Exception as e:
            warn = f"Modelul local nu a răspuns ({type(e).__name__}); am folosit evaluarea automată."
            res = grade_recall_builtin(it, body["answer"])
    else:
        res = grade_recall_builtin(it, body["answer"])
    con.execute("insert into recall(user_id, item, title, answer, score, result, grader, created) values(?,?,?,?,?,?,?,?)",
                (me["id"], it["key"], it["heading"], body["answer"][:20000], res["score"],
                 json.dumps(res, ensure_ascii=False), grader, time.time()))
    return dict(res, grader=grader, warning=warn, heading=it["heading"], book=it["book"],
                chapter=it["chapter"], page=it["page"], ideas_generated=it["ideas_generated"])


@route("GET", "/api/recall/history")
def r_recall_hist(h, con, me, body, q):
    rows = con.execute("select id, item, title, score, grader, created from recall where user_id=? order by created desc limit 100",
                       (me["id"],)).fetchall()
    return {"history": [dict(r) for r in rows]}


# ---- fill in the blanks
@route("GET", "/api/cloze")
def r_cloze(h, con, me, body, q):
    cid = q.get("cid")
    if cid not in C.chapters:
        raise Err(400, "Alege un capitol.")
    a, b = int(q.get("from") or 1), int(q.get("to") or 999)
    n = min(int(q.get("n") or 10), 50)
    pids = [p for p in C.chapters[cid]["pids"] if a <= C.paras[p]["page"] <= b and not p.endswith("#0")]
    random.shuffle(pids)
    out = []
    for p in pids:
        items = cloze_for(p)
        if items:
            out.append(random.choice(items))
        if len(out) >= n:
            break
    return {"items": out}


@route("POST", "/api/cloze/result")
def r_cloze_res(h, con, me, body, q):
    con.execute("insert into cloze(user_id, pid, right, total, created) values(?,?,?,?,?)",
                (me["id"], body.get("pid", ""), int(body.get("right", 0)), int(body.get("total", 0)), time.time()))
    return {"ok": True}


# ---- search and cited RAG chat
CHAT_STYLES = {
    "academic": "Folosește limbaj medical riguros, exact ca în manualele de rezidențiat (valori prag, criterii, mecanisme).",
    "simplified": "Explică clar și accesibil, structurat pe puncte, păstrând totuși acuratețea medicală și valorile exacte.",
}

CHAT_PROMPT = """Ești tutore AI pentru examenul de rezidențiat din România.
Răspunde la întrebarea studentului EXCLUSIV pe baza pasajelor din bibliografia oficială furnizate mai jos.
{style_instr}
Reguli obligatorii:
- Citează sursa după fiecare afirmație importantă folosind [1], [2], etc.
- Nu inventa informații care nu apar în pasaje. Dacă pasajele nu acoperă întrebarea, spune clar acest lucru.
- Răspunde în limba română.

Pasaje din manuale:
{context}

Întrebarea studentului:
{question}"""


def answer_chat_llm(question, hits, mode):
    ctx_parts = []
    for i, d in enumerate(hits, 1):
        src = f"{d['book']}, {d['chapter']}" + (f", p. {d['page']}" if d.get("page") else "")
        head = f" — {d['heading']}" if d.get("heading") else ""
        ctx_parts.append(f"[{i}] ({src}{head})\n{d['text'][:2400]}")
    body = dict(
        model=llm_model(),
        temperature=0,
        max_tokens=1200,
        messages=[{
            "role": "user",
            "content": CHAT_PROMPT.format(
                style_instr=CHAT_STYLES[mode],
                context="\n\n".join(ctx_parts)[:14000],
                question=question[:2000],
            ),
        }],
        chat_template_kwargs={"enable_thinking": False},
    )
    req = urllib.request.Request(
        LLM_URL + "/chat/completions",
        json.dumps(body).encode(),
        {"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)["choices"][0]["message"]["content"].strip()


def answer_chat_extractive(hits):
    lines = ["Secțiuni relevante identificate în bibliografia oficială (conectează vLLM pentru explicații sintetizate):"]
    for i, d in enumerate(hits, 1):
        src = f"{d['book']}, {d['chapter']}" + (f", p. {d['page']}" if d.get("page") else "")
        head = f" — {d['heading']}" if d.get("heading") else ""
        lines.append(f"[{i}] {src}{head}")
    return "\n\n".join(lines)


@route("GET", "/api/search")
def r_search(h, con, me, body, q):
    query = ws(q.get("q"))
    if not query:
        raise Err(400, "Introdu un termen de căutare.")
    kind = q.get("kind") or "all"
    if kind not in ("all", "paragraphs", "questions"):
        raise Err(400, "Tip de căutare invalid (all | paragraphs | questions).")
    cid = q.get("cid") or None
    if cid and cid not in C.chapters:
        raise Err(400, "Capitol necunoscut.")
    try:
        limit = max(1, min(int(q.get("limit") or 10), 50))
    except ValueError:
        raise Err(400, "Limită invalidă.")
    res = {"query": query, "paragraphs": [], "questions": []}
    if kind in ("all", "paragraphs"):
        res["paragraphs"] = [
            {k: v for k, v in d.items() if k not in ("text", "snippet")}
            for d in C.search_paragraphs(query, cid=cid, limit=limit)
        ]
    if kind in ("all", "questions"):
        res["questions"] = C.search_questions(query, cid=cid, limit=limit)
    return res


@route("POST", "/api/chat")
def r_chat(h, con, me, body, q):
    need(body, "question")
    if not isinstance(body["question"], str):
        raise Err(400, "Întrebarea trebuie să fie text.")
    question = ws(body["question"])[:2000]
    if not question:
        raise Err(400, "Întrebarea este goală.")
    mode = body.get("mode") or "academic"
    if mode not in CHAT_STYLES:
        raise Err(400, "Mod invalid (academic | simplified).")
    cid = body.get("cid") or None
    if cid and cid not in C.chapters:
        raise Err(400, "Capitol necunoscut.")
    try:
        k = max(1, min(int(body.get("k") or 5), 10))
    except (TypeError, ValueError):
        raise Err(400, "Parametrul k este invalid.")
    hits = C.search_paragraphs(question, cid=cid, limit=k)
    citations = [
        dict(n=i, cid=d["cid"], book=d["book"], chapter=d["chapter"],
             heading=d["heading"], page=d["page"], modality=d["modality"], score=d["score"])
        for i, d in enumerate(hits, 1)
    ]
    if not hits:
        return dict(
            answer="Nu am găsit pasaje relevante în manuale pentru această întrebare.",
            citations=[],
            mode=mode,
            generator="none",
            warning=None,
        )
    generator, warning = "extractive", None
    if LLM_URL and body.get("use_llm", True):
        try:
            answer = answer_chat_llm(question, hits, mode)
            generator = "llm:" + llm_model()
        except Exception as e:
            warning = f"Modelul local nu a răspuns ({type(e).__name__}); am afișat pasajele relevante."
            answer = answer_chat_extractive(hits)
    else:
        warning = "LLM_URL nu este configurat; răspunsul este extractiv, direct din pasajele găsite."
        answer = answer_chat_extractive(hits)
    return dict(answer=answer, citations=citations, mode=mode, generator=generator, warning=warning)


class Server(http.server.ThreadingHTTPServer):
    """The genMed page opens many connections at once (one per module); the default queue of 5 resets some of them."""
    request_queue_size = 128


def main():
    global C
    init_db()
    C = Content()
    srv = Server(("127.0.0.1", PORT), H)
    print(f"Rezidențiat: http://localhost:{PORT}  (AI grading: {llm_status()})", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
