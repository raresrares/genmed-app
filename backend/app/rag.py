"""Server-side syllabus-locked RAG index & pluggable OpenAI-compatible LLMRouter (vLLM on fep.grid.pub.ro).

CRITICAL LEGAL INVARIANT:
Raw textbook passages live strictly inside server RAM for retrieval grounding and LLM synthesis.
Neither /api/chat nor /api/search nor /api/recall/grade EVER returns raw book prose or verbatim snippets to clients.
"""
import hashlib
import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import httpx

from .config import settings
from .security import store

STOP = set("""acea aceasta aceea acel acela acest acesta aceste acestea acestei acestor acolo acum ale alt alta
altă alte altele altor anume asupra atat atât atata atâta atunci avea avem aveti au aici astfel ar avand având
care cand când cat cât cate câte catre către ce cea cei cel cele celor ceva chiar cine cum cu dacă daca dar de
deci deja desi deşi după dupa din dintre doar este eu fara fără fata faţă fi fie fiind fost foarte iar in în
inainte înainte intre între isi îşi la le lor mai mult multe multi mulţi ne nici nu ori pe pentru prin
poate pot printre sa să se si şi și sunt sau spre sub tot toate toti toţi totuşi un una unei unele unor
unui unul vor fiecare alti alţi asa aşa doua două""".split())


def fold(s: str) -> str:
    s = unicodedata.normalize("NFKD", (s or "").lower())
    return "".join(c for c in s if not unicodedata.combining(c))


STOP_F = {fold(w) for w in STOP}


def words(s: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", fold(s))


def search_tokens(s: str) -> list[str]:
    return [w[:7] for w in words(s) if len(w) >= 2 and w not in STOP_F]


class BM25Index:
    def __init__(self, docs: list[str], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.n = len(docs)
        self.postings: dict[str, list[tuple[int, int]]] = defaultdict(list)
        self.doc_len: list[int] = []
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

    def search(self, query: str, limit: int = 8, allowed: set[int] | None = None) -> list[tuple[int, float]]:
        q_toks = list(dict.fromkeys(search_tokens(query)))
        if not q_toks or not self.n:
            return []
        scores: dict[int, float] = defaultdict(float)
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


CHAT_STYLES = {
    "academic": "Folosește limbaj medical riguros, cu valorile prag și criteriile din tematică.",
    "simplified": "Explică scurt, direct și pe puncte, păstrând valorile exacte din tematică.",
}

CHAT_PROMPT = """Ești UAsk, tutore AI pentru examenul de rezidențiat din România.
Răspunde EXCLUSIV pe baza informațiilor din sursele de referință de mai jos (bibliografia oficială 2021 + Erata MS).
{style_instr}
Reguli obligatorii:
- Scrie simplu, concis și natural, fără linii lungi (em-dash). Nu copia fraze din manual.
- Citează sursa după afirmațiile importante folosind [1], [2] etc.
- Nu inventa valori care nu apar în surse. Răspunde în limba română.

Surse interne de referință:
{context}

Întrebarea studentului:
{question}"""

RECALL_PROMPT = """Ești examinator la rezidențiat. Studentul a scris din memorie despre „{heading}”.
Compară răspunsul lui cu ideile esențiale de mai jos și întoarce strict JSON valid:
- "ideas": listă de {{"idea": str, "status": "covered"|"partial"|"missing"}}
- "errors": listă de afirmații din răspuns care contrazic medicina din tematică (goală dacă nu sunt)
- "score": întreg 0..100
- "feedback": 1-2 propoziții scurte și directe în română, fără linii lungi (em-dash).

Idei esențiale:
{ideas}

Răspunsul studentului:
\"\"\"{answer}\"\"\""""


class RAGEngine:
    def __init__(self):
        self._loaded = False
        self.docs: list[dict] = []
        self.by_cid: dict[str, set[int]] = defaultdict(set)
        self.doc_index: BM25Index = BM25Index([])
        self.questions: list[dict] = []
        self.q_by_cid: dict[str, set[int]] = defaultdict(set)
        self.q_index: BM25Index = BM25Index([])
        self.chapters: dict[str, dict] = {}
        self.recall_map: dict[str, dict] = {}
        self._resolved_models: dict[str, str] = {}

    def load(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        cdir = Path(settings.content_dir)
        idx_path = cdir / "content-index.json"
        if not idx_path.exists():
            return
        idx = json.loads(idx_path.read_text(encoding="utf-8"))
        for ch in idx.get("chapters", []):
            self.chapters[ch["id"]] = ch

        # Load clean v2 questions + concept/summary docs from content-v2 (works even on narsil without raw book dump!)
        for ch in idx.get("chapters", []):
            cid = ch["id"]
            qf = cdir / f"content-questions-{cid}.json"
            if qf.exists():
                for q in json.loads(qf.read_text(encoding="utf-8")):
                    self.q_by_cid[cid].add(len(self.questions))
                    self.questions.append({
                        "qid": q["id"], "cid": cid, "book": ch["book"], "chapter": ch["title"],
                        "page": q.get("page"), "heading": q.get("heading", ""),
                        "question": q["stem"], "options": q["options"],
                        "type": "CS" if len(q["correct"]) == 1 else "CM",
                    })
            cf = cdir / f"content-chapter-{cid}.json"
            if cf.exists():
                body = json.loads(cf.read_text(encoding="utf-8"))
                for c in body.get("concepts", []):
                    pg = (c.get("printedPages") or [ch["pageFrom"]])[0]
                    self.by_cid[cid].add(len(self.docs))
                    self.docs.append({
                        "cid": cid, "book": ch["book"], "chapter": ch["title"],
                        "heading": c["title"], "page": pg, "modality": "concept",
                        "text": f"{c['title']}. " + " ".join(c.get("bullets", [])),
                    })
                for r in body.get("recall", []):
                    self.recall_map[r["key"]] = {
                        "key": r["key"], "cid": cid, "book": ch["book"],
                        "chapter": ch["title"], "heading": r["heading"],
                        "page": r["page"], "ideas": r["ideas"],
                    }

        # Optionally enrich server-side RAG context with raw paragraphs if present on host (NEVER exposed to clients)
        rag_dir = Path(settings.rag_data_dir)
        paras_f = rag_dir / "paragraphs.jsonl"
        pmap_f = Path(settings.page_map_path)
        if paras_f.exists() and pmap_f.exists():
            pmap = json.loads(pmap_f.read_text(encoding="utf-8"))
            # Map (book, printedPage) -> cid
            page_to_cid = {}
            for cid, ch in self.chapters.items():
                for r0, r1 in ch.get("printedRanges") or [[ch["pageFrom"], ch["pageTo"]]]:
                    for pg in range(r0, r1 + 1):
                        page_to_cid[(ch["book"], pg)] = cid
            with open(paras_f, encoding="utf-8") as fh:
                for line in fh:
                    p = json.loads(line)
                    fkey = f"{p['book']}/{p['file']}"
                    printed = int(pmap.get(fkey, {}).get("pages", {}).get(str(p["page"]), p["page"]))
                    cid = page_to_cid.get((p["book"], printed), "")
                    if not cid:
                        continue
                    self.by_cid[cid].add(len(self.docs))
                    self.docs.append({
                        "cid": cid, "book": p["book"], "chapter": self.chapters[cid]["title"],
                        "heading": p.get("heading", ""), "page": printed, "modality": "text",
                        "text": p["text"],
                    })

        self.doc_index = BM25Index([f"{d['book']} {d['chapter']} {d['heading']} {d['text']}" for d in self.docs])
        self.q_index = BM25Index([f"{q['question']} {' '.join(q['options'])}" for q in self.questions])

    def search_docs(self, query: str, cid: str | None = None, limit: int = 5) -> list[dict]:
        self.load()
        allowed = self.by_cid.get(cid, set()) if cid else None
        return [dict(self.docs[i], score=sc) for i, sc in self.doc_index.search(query, limit=limit, allowed=allowed)]

    def search_questions(self, query: str, cid: str | None = None, limit: int = 15) -> list[dict]:
        self.load()
        allowed = self.q_by_cid.get(cid, set()) if cid else None
        out = []
        for i, sc in self.q_index.search(query, limit=limit, allowed=allowed):
            q = self.questions[i]
            out.append({k: v for k, v in q.items() if k != "options"} | {"score": sc})
        return out

    def _endpoints(self) -> list[dict[str, str]]:
        eps: list[dict[str, str]] = []
        if settings.llm_url:
            eps.append({
                "name": "primary",
                "url": settings.llm_url.rstrip("/"),
                "api_key": settings.llm_api_key,
                "model": settings.llm_model,
            })
        if settings.llm_fallback_url:
            eps.append({
                "name": "fallback",
                "url": settings.llm_fallback_url.rstrip("/"),
                "api_key": settings.llm_fallback_api_key,
                "model": settings.llm_fallback_model,
            })
        return eps

    def _headers_for(self, api_key: str) -> dict[str, str]:
        h = {"Content-Type": "application/json"}
        if api_key:
            h["Authorization"] = f"Bearer {api_key}"
        return h

    def _resolve_model_for(self, ep: dict[str, str]) -> str:
        if ep["model"]:
            return ep["model"]
        cached = self._resolved_models.get(ep["url"])
        if cached:
            return cached
        with httpx.Client(timeout=5.0) as cli:
            r = cli.get(f"{ep['url']}/models", headers=self._headers_for(ep["api_key"]))
            r.raise_for_status()
            model_id = r.json()["data"][0]["id"]
            self._resolved_models[ep["url"]] = model_id
            return model_id

    def resolve_model(self) -> str:
        eps = self._endpoints()
        if not eps:
            return ""
        return self._resolve_model_for(eps[0])

    def llm_status(self) -> dict:
        eps = self._endpoints()
        if not eps:
            return {"available": False, "reason": "LLM_URL nu este setat", "fallback_configured": False}
        errors: list[str] = []
        for ep in eps:
            try:
                model = self._resolve_model_for(ep)
                return {
                    "available": True,
                    "model": model,
                    "provider": ep["name"],
                    "url": ep["url"],
                    "fallback_configured": len(eps) > 1,
                    **({"primary_error": errors[0]} if errors else {}),
                }
            except Exception as e:
                errors.append(f"{ep['name']}: {type(e).__name__}")
        return {
            "available": False,
            "reason": f"LLM indisponibil ({'; '.join(errors)})",
            "fallback_configured": len(eps) > 1,
        }

    def _complete_endpoint(self, ep: dict[str, str], payload: dict) -> tuple[str, str]:
        model = self._resolve_model_for(ep)
        body = {**payload, "model": model, "chat_template_kwargs": {"enable_thinking": False}}
        url = f"{ep['url']}/chat/completions"
        headers = self._headers_for(ep["api_key"])
        with httpx.Client(timeout=settings.llm_timeout_seconds) as cli:
            r = cli.post(url, headers=headers, json=body)
            if r.status_code == 400:
                body.pop("chat_template_kwargs", None)
                r = cli.post(url, headers=headers, json=body)
            r.raise_for_status()
            raw = r.json()["choices"][0]["message"]["content"] or ""
        cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.S).strip()
        cleaned = cleaned.replace(" \u2014 ", ", ").replace("\u2014", "-")
        label = f"vllm:{model}" if ep["name"] == "primary" else f"fallback:{model}"
        return cleaned, label

    def _complete(self, payload: dict) -> tuple[str, str]:
        eps = self._endpoints()
        if not eps:
            raise RuntimeError("Niciun endpoint LLM configurat")
        last_err: Exception | None = None
        for ep in eps:
            try:
                return self._complete_endpoint(ep, payload)
            except Exception as e:
                last_err = e
                # Drop cached model id for failing endpoint so recovery refreshes it
                self._resolved_models.pop(ep["url"], None)
        assert last_err is not None
        raise last_err

    def chat(self, question: str, mode: str = "simplified", cid: str | None = None, k: int = 5, use_llm: bool = True) -> dict:
        self.load()
        hits = self.search_docs(question, cid=cid, limit=k)
        # Legal-scrubbed citations: only bibliographic pointers (book, chapter, printedPage, heading), zero raw book prose.
        citations = [
            {
                "n": i, "cid": d["cid"], "book": d["book"], "chapter": d["chapter"],
                "heading": d["heading"], "page": d["page"], "modality": d["modality"], "score": d["score"],
            }
            for i, d in enumerate(hits, 1)
        ]
        if not hits:
            return {
                "answer": "Nu am găsit secțiuni relevante în bibliografia oficială pentru această întrebare.",
                "citations": [], "mode": mode, "generator": "none", "warning": None, "cached": False,
            }

        cache_key = "uask:" + hashlib.sha256(f"{mode}|{cid or ''}|{fold(question)}".encode()).hexdigest()[:24]
        cached_raw = store.cache_get(cache_key)
        if cached_raw and use_llm:
            data = json.loads(cached_raw)
            data["cached"] = True
            return data

        if self._endpoints() and use_llm:
            ctx_parts = []
            for i, d in enumerate(hits, 1):
                src = f"{d['book']}, {d['chapter']}, p. {d['page']}" + (f" · {d['heading']}" if d["heading"] else "")
                ctx_parts.append(f"[{i}] ({src})\n{d['text'][:2200]}")
            payload = {
                "temperature": 0,
                "max_tokens": 1100,
                "messages": [{
                    "role": "user",
                    "content": CHAT_PROMPT.format(
                        style_instr=CHAT_STYLES.get(mode, CHAT_STYLES["simplified"]),
                        context="\n\n".join(ctx_parts)[:13000],
                        question=question[:2000],
                    ),
                }],
            }
            try:
                ans, gen_label = self._complete(payload)
                out = {
                    "answer": ans, "citations": citations, "mode": mode,
                    "generator": gen_label, "warning": None, "cached": False,
                }
                store.cache_set(cache_key, json.dumps(out, ensure_ascii=False), ttl_sec=86400 * 7)
                return out
            except Exception as e:
                warn = f"Serverul AI nu a răspuns ({type(e).__name__}); am indicat referințele din manual."
        else:
            warn = "LLM_URL nu este activ; am indicat secțiunile și paginile relevante din bibliografia oficială."

        lines = ["Secțiuni relevante identificate în bibliografia oficială:"]
        for c in citations:
            head = f" · {c['heading']}" if c["heading"] else ""
            lines.append(f"[{c['n']}] {c['book']}, {c['chapter']}, p. {c['page']}{head}")
        return {
            "answer": "\n\n".join(lines), "citations": citations, "mode": mode,
            "generator": "extractive", "warning": warn, "cached": False,
        }

    def grade_recall(self, key: str, answer: str, use_llm: bool = True) -> dict:
        self.load()
        item = self.recall_map.get(key)
        if not item:
            return {}
        ideas = item["ideas"]
        # Always compute clean offline keyword stats as fallback + missingTerms
        ans_stems = {w[:6] for w in words(answer) if len(w) >= 4 and w not in STOP_F}
        verdicts = []
        for idea in ideas:
            st = {w[:6] for w in words(idea) if len(w) >= 4 and w not in STOP_F}
            frac = len(st & ans_stems) / max(len(st), 1)
            verdicts.append({"idea": idea, "status": "covered" if frac >= 0.5 else "partial" if frac >= 0.25 else "missing"})
        score = round(100 * sum({"covered": 1.0, "partial": 0.5}.get(v["status"], 0.0) for v in verdicts) / max(len(verdicts), 1))
        builtin = {
            "score": score, "ideas": verdicts, "errors": [], "missing_terms": [], "found_terms": [],
            "feedback": "Verificare offline pe cuvinte cheie. Conectează AI pe server pentru verificare pe sens.",
            "grader": "builtin", "warning": None,
            "heading": item["heading"], "book": item["book"], "chapter": item["chapter"], "page": item["page"],
        }
        if not (self._endpoints() and use_llm):
            return builtin
        try:
            payload = {
                "temperature": 0,
                "max_tokens": 1200,
                "messages": [{
                    "role": "user",
                    "content": RECALL_PROMPT.format(
                        heading=item["heading"],
                        ideas="\n".join(f"{i + 1}. {x}" for i, x in enumerate(ideas)),
                        answer=answer[:5000],
                    ),
                }],
            }
            txt, gen_label = self._complete(payload)
            m = re.search(r"\{.*\}", txt, re.S)
            parsed = json.loads(m.group(0))
            return {
                **builtin,
                "score": max(0, min(100, int(parsed.get("score", score)))),
                "ideas": parsed.get("ideas") or verdicts,
                "errors": parsed.get("errors") or [],
                "feedback": parsed.get("feedback") or "",
                "grader": gen_label,
            }
        except Exception as e:
            builtin["warning"] = f"Serverul AI nu a răspuns ({type(e).__name__}); am folosit verificarea offline."
            return builtin


rag_engine = RAGEngine()
