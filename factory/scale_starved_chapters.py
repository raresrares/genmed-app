#!/usr/bin/env python3
"""scale_starved_chapters.py — Sprint 3 cluster generator for fep.grid.pub.ro (vLLM H100/H200).

Zero external dependencies (stdlib only).
Targets starved chapters (especially Sinopsis: Etică 7->300+, Dermato 28->300+, Psihi 39->300+,
Lawrence small chapters, Pedi/Ob-Gyn, etc.) to scale genMed from 5,031 -> 12,000–15,000+
legal-scrubbed questions with:
  - Concurrent ThreadPoolExecutor workers (default 24) to saturate vLLM continuous batching
  - Resumable JSONL output (safe to restart after preemption/timeout)
  - Qwen3 / Qwen3.6 / Qwen3.8 thinking-tag safe parsing
  - Post-generation option shuffle with lockstep correct + optionRationales[5] remapping
  - Zero >=12-word verbatim textbook overlap (strict inline legal-scrub check before saving)
  - 25% CS / 75% CM balance matching official Romanian Rezidențiat exam ratios
"""
import argparse
import concurrent.futures
import json
import os
import random
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

FACTORY = Path(__file__).resolve().parent
SPRINTS = FACTORY.parent
DEFAULT_PARAGRAPHS = SPRINTS.parent / "residency-synth-rag" / "export" / "paragraphs.jsonl"
DEFAULT_INDEX = SPRINTS / "content-v2" / "content-index.json"
DEFAULT_PAGEMAP = FACTORY / "book_page_map.json"

LETTERS = "ABCDE"
META_FORBIDDEN_RE = re.compile(
    r"\b(conform\s+textului|în\s+textul\s+dat|în\s+paragraf|fragmentul\s+de\s+referin|potrivit\s+pasajului|din\s+fragment)\b",
    re.I,
)

GEN_PROMPT = """Ești medic examinator la Concursul Național de Rezidențiat din România.
Pornește de la faptele medicale din fragmentul de referință (NU copia fraze cuvânt cu cuvânt — reformulează 100% original!) și scrie o grilă excelentă în limba română:
- Tip cerut: {qtype} ({qtype_rule})
- Stil cerut: {style_hint}
- FĂRĂ referințe la "text", "paragraf", "fragment" sau "pasaj". Enunțul trebuie să fie 100% autonom clinic.
- Întoarce STRICT JSON valid (fără markdown, fără text suplimentar) cu cheile:
  "stem": string (enunț clar, autonom clinic),
  "options": [5 string-uri distincte, concise, reformulate original],
  "correct": [exact 1 literă pt CS, sau 2–4 litere distincte din A..E pt CM],
  "optionRationales": [5 explicații concise de 1 propoziție, una pt fiecare literă A..E în ordine, fără citate copiate],
  "explanation": "Obiectiv de 10 secunde (1-2 propoziții originale cu regula cheie)",
  "hint": "Indiciu clinic scurt (1 propoziție, fără a dezvălui literele corecte)"

Referință ({book}, {chapter}, p. {printed_page}):
\"\"\"{text}\"\"\""""


def fold_words(s: str) -> list[str]:
    s = unicodedata.normalize("NFKD", (s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", s)


def has_verbatim(text: str, shingles: set[tuple[str, ...]], win: int = 12) -> bool:
    w = fold_words(text)
    if len(w) < win:
        return False
    return any(tuple(w[i : i + win]) in shingles for i in range(len(w) - win + 1))


def clean_option(s: str) -> str:
    s = re.sub(r"^\s*[A-E]\s*[\.\)\-:]\s*", "", (s or "").strip())
    return re.sub(r"\s+", " ", s).strip()


def extract_json_obj(raw: str) -> dict | None:
    if not raw:
        return None
    cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.S).strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.I | re.S).strip()
    m = re.search(r"\{.*\}", cleaned, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def http_json(url: str, payload: dict | None = None, timeout: int = 180) -> tuple[int, dict]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(body)
        except Exception:
            return e.code, {"error": body[:300]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--llm-url", default=os.environ.get("LLM_URL", "http://127.0.0.1:8000/v1"))
    ap.add_argument("--model", default=os.environ.get("LLM_MODEL", ""))
    ap.add_argument("--paragraphs", default=str(DEFAULT_PARAGRAPHS))
    ap.add_argument("--index", default=str(DEFAULT_INDEX))
    ap.add_argument("--page-map", default=str(DEFAULT_PAGEMAP))
    ap.add_argument("--target-min", type=int, default=320, help="Minimum target questions per chapter")
    ap.add_argument("--max-new", type=int, default=9500, help="Cap total new questions generated in one run")
    ap.add_argument("--concurrency", type=int, default=24, help="Parallel vLLM HTTP requests")
    ap.add_argument("--out", default=str(FACTORY / "scaled_extra.jsonl"))
    args = ap.parse_args()

    idx = json.loads(Path(args.index).read_text(encoding="utf-8"))
    pmap = json.loads(Path(args.page_map).read_text(encoding="utf-8"))
    existing_counts = {c["id"]: c["questionCount"] for c in idx["chapters"]}
    ch_meta = {c["id"]: c for c in idx["chapters"]}

    # Resume support: count already-scaled questions in --out
    out_path = Path(args.out)
    already_by_cid: Counter[str] = Counter()
    seen_stems: set[str] = set()
    existing_scaled = 0
    if out_path.exists():
        with open(out_path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                    already_by_cid[rec["chapter"]] += 1
                    seen_stems.add(" ".join(fold_words(rec.get("stem", ""))))
                    existing_scaled += 1
                except Exception:
                    continue
    print(f"Resuming with {existing_scaled} existing scaled questions across {len(already_by_cid)} chapters.", flush=True)

    # Map (book, printed_page) -> chapter id
    page_to_cid = {}
    for cid, c in ch_meta.items():
        for a, b in c.get("printedRanges") or [[c["pageFrom"], c["pageTo"]]]:
            for pg in range(a, b + 1):
                page_to_cid[(c["book"], pg)] = cid

    paras_by_cid = defaultdict(list)
    shingles: set[tuple[str, ...]] = set()
    with open(args.paragraphs, encoding="utf-8") as fh:
        for line in fh:
            p = json.loads(line)
            w = fold_words(p["text"])
            for i in range(max(0, len(w) - 11)):
                shingles.add(tuple(w[i : i + 12]))
            if p["pid"].endswith("#0") or len(p["text"]) < 220:
                continue
            fkey = f"{p['book']}/{p['file']}"
            printed = int(pmap.get(fkey, {}).get("pages", {}).get(str(p["page"]), p["page"]))
            cid = page_to_cid.get((p["book"], printed))
            if cid:
                p["printed_page"] = printed
                paras_by_cid[cid].append(p)

    # Prioritize most starved chapters first
    deficits = sorted(
        [(max(0, args.target_min - (existing_counts[cid] + already_by_cid[cid])), cid) for cid in existing_counts],
        reverse=True,
    )
    print("Top starved chapters (remaining deficit):", flush=True)
    for need, cid in deficits[:15]:
        if need > 0:
            have = existing_counts[cid] + already_by_cid[cid]
            print(f"  {cid} ({ch_meta[cid]['book']} · {ch_meta[cid]['title']}): have {have}, need +{need}, paras={len(paras_by_cid[cid])}", flush=True)

    base_url = args.llm_url.rstrip("/")
    st, models_resp = http_json(f"{base_url}/models", None, timeout=30)
    if st != 200 or not models_resp.get("data"):
        raise SystemExit(f"vLLM /models probe failed: status={st} resp={models_resp}")
    model = args.model or models_resp["data"][0]["id"]
    print(f"Using model: {model} @ {base_url} (concurrency={args.concurrency})", flush=True)

    styles = [
        "grilă clasică de rezidențiat pe criterii diagnostice și tratament",
        "grilă cu formulare de negație / excepție (ex. 'Cu excepția', 'NU este adevărată')",
        "grilă concentrată pe praguri numerice, doze sau scoruri clinice",
        "mini-vignetă clinică (vârstă, simptome cheie, investigație) cu întrebare de conduită sau diagnostic",
    ]

    # Build task queue with 1.4x oversampling to absorb strict legal-scrub/format filtering
    tasks: list[tuple[str, int, dict, bool, str]] = []
    remaining_budget = Counter()
    total_target = 0
    for need, cid in deficits:
        if need <= 0 or total_target >= args.max_new:
            continue
        pool = paras_by_cid.get(cid, [])
        if not pool:
            continue
        cap = min(need, args.max_new - total_target)
        remaining_budget[cid] = cap
        total_target += cap
        rng = random.Random(f"genmed-{cid}-v3")
        shuffled_pool = pool[:]
        rng.shuffle(shuffled_pool)
        attempts = int(cap * 1.4) + 10
        start_idx = already_by_cid[cid]
        for i in range(attempts):
            idx_i = start_idx + i
            p = shuffled_pool[idx_i % len(shuffled_pool)]
            is_cs = (idx_i % 4 == 0)  # 25% CS / 75% CM
            tasks.append((cid, idx_i, p, is_cs, styles[idx_i % len(styles)]))

    print(f"Scheduled {len(tasks)} generation jobs to produce up to {total_target} net clean questions.", flush=True)

    lock = threading.Lock()
    stats = Counter()
    start_t = time.time()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_f = open(out_path, "a", encoding="utf-8")

    def worker(task: tuple[str, int, dict, bool, str]) -> None:
        cid, idx_i, p, is_cs, style_hint = task
        with lock:
            if remaining_budget[cid] <= 0 or stats["saved"] >= args.max_new:
                return
        qtype = "CS" if is_cs else "CM"
        rule = "exact 1 variantă corectă din A–E" if is_cs else "între 2 și 4 variante corecte din A–E"
        prompt = GEN_PROMPT.format(
            qtype=qtype,
            qtype_rule=rule,
            style_hint=style_hint,
            book=p["book"],
            chapter=ch_meta[cid]["title"],
            printed_page=p["printed_page"],
            text=p["text"][:2200],
        )
        payload = {
            "model": model,
            "temperature": 0.45,
            "max_tokens": 1200,
            "messages": [{"role": "user", "content": prompt}],
            "chat_template_kwargs": {"enable_thinking": False},
        }
        try:
            code, resp = http_json(f"{base_url}/chat/completions", payload, timeout=180)
            if code == 400:
                payload.pop("chat_template_kwargs", None)
                code, resp = http_json(f"{base_url}/chat/completions", payload, timeout=180)
            if code != 200:
                with lock:
                    stats["http_err"] += 1
                return
            raw = resp["choices"][0]["message"]["content"]
            obj = extract_json_obj(raw)
        except Exception:
            with lock:
                stats["http_err"] += 1
            return

        if not isinstance(obj, dict):
            with lock:
                stats["json_err"] += 1
            return

        opts_raw = obj.get("options") or []
        rats_raw = obj.get("optionRationales") or []
        corr_raw = sorted({str(L).strip().upper()[:1] for L in (obj.get("correct") or []) if str(L).strip().upper()[:1] in LETTERS})
        stem = re.sub(r"\s+", " ", (obj.get("stem") or "").strip())
        explanation = re.sub(r"\s+", " ", (obj.get("explanation") or "").strip())
        hint = re.sub(r"\s+", " ", (obj.get("hint") or "").strip())

        if len(opts_raw) != 5 or len(rats_raw) != 5 or len(stem) < 20 or len(explanation) < 15:
            with lock:
                stats["shape_drop"] += 1
            return

        opts = [clean_option(str(x)) for x in opts_raw]
        rats = [clean_option(str(x)) for x in rats_raw]
        if any(len(o) < 2 for o in opts) or len({o.lower() for o in opts}) < 5 or any(len(x) < 5 for x in rats):
            with lock:
                stats["shape_drop"] += 1
            return

        if (is_cs and len(corr_raw) != 1) or (not is_cs and not 2 <= len(corr_raw) <= 4):
            with lock:
                stats["type_drop"] += 1
            return

        all_txt = [stem, explanation, hint, *opts, *rats]
        if any(META_FORBIDDEN_RE.search(t) for t in all_txt):
            with lock:
                stats["meta_drop"] += 1
            return

        # Strict legal-scrub inline gate: drop any item with >=12-word verbatim textbook overlap
        if any(has_verbatim(t, shingles, win=12) for t in all_txt):
            with lock:
                stats["verbatim_drop"] += 1
            return

        # Shuffle options deterministically and remap correct + optionRationales in lockstep
        perm = list(range(5))
        random.Random(f"{cid}-{idx_i}-{stem[:24]}").shuffle(perm)
        corr_old_idx = {LETTERS.index(L) for L in corr_raw}
        new_opts = [opts[j] for j in perm]
        new_rats = [rats[j] for j in perm]
        new_corr = [LETTERS[new_i] for new_i, old_j in enumerate(perm) if old_j in corr_old_idx]

        stem_key = " ".join(fold_words(stem))
        with lock:
            if remaining_budget[cid] <= 0 or stats["saved"] >= args.max_new:
                return
            if stem_key in seen_stems:
                stats["dup_drop"] += 1
                return
            seen_stems.add(stem_key)
            seq_num = existing_scaled + stats["saved"] + 1
            rec = {
                "id": f"scale-{cid}-{seq_num}",
                "kind": "single",
                "pattern": "negation" if re.search(r"\b(excepț|except|nu\s+este|nu\s+sunt|fals[ăa])\b", stem, re.I) else "recall",
                "stem": stem,
                "options": new_opts,
                "correct": new_corr,
                "chapter": cid,
                "page": p["printed_page"],
                "printedPages": [p["printed_page"]],
                "heading": re.sub(r"\s+", " ", p.get("heading") or ch_meta[cid]["title"])[:80],
                "hint": hint,
                "explanation": explanation,
                "optionRationales": new_rats,
                "verifiedBy": "ai_scaled",
            }
            out_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            out_f.flush()
            remaining_budget[cid] -= 1
            stats["saved"] += 1
            if stats["saved"] % 100 == 0:
                elapsed = max(1.0, time.time() - start_t)
                rate = stats["saved"] / elapsed
                print(
                    f"[progress] saved={stats['saved']}/{total_target} ({rate:.2f} q/s) "
                    f"drops: verbatim={stats['verbatim_drop']} shape={stats['shape_drop']} "
                    f"type={stats['type_drop']} meta={stats['meta_drop']} json={stats['json_err']} http={stats['http_err']}",
                    flush=True,
                )

    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as ex:
            list(ex.map(worker, tasks))
    finally:
        out_f.close()

    elapsed = max(1.0, time.time() - start_t)
    print(f"Done in {elapsed:.1f}s! Saved {stats['saved']} new clean legal-scrubbed questions -> {out_path}", flush=True)
    print(f"Stats: {dict(stats)}", flush=True)


if __name__ == "__main__":
    main()
