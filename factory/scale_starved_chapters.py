#!/usr/bin/env python3
"""scale_starved_chapters.py — Sprint 3 cluster generator for fep.grid.pub.ro (vLLM).

Targets starved chapters (especially Sinopsis: Etică 7->120+, Dermato 28->200+, Psihi 39->200+,
Pedi/Ob-Gyn 300+, plus Lawrence small chapters & VLM table/cutoff questions) to scale genMed from
5,031 -> 12,000–15,000+ legal-scrubbed questions with:
  - Strict post-shuffle optionRationales[5], 10-second takeaway, and AMBOSS-style clinical hint
  - Zero >=12-word verbatim textbook overlap (built-in legal-scrub check before saving)
  - 25% CS / 75% CM balance matching official Romanian Rezidențiat exam ratios
  - Automatic negation & numeric-threshold drills

Run on fep.grid.pub.ro against local vLLM:
  LLM_URL=http://127.0.0.1:8000/v1 python3 scale_starved_chapters.py --target-min 180 --out scaled_extra.jsonl
"""
import argparse
import json
import os
import random
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import httpx

FACTORY = Path(__file__).resolve().parent
SPRINTS = FACTORY.parent
RAG_EXPORT = SPRINTS.parent / "residency-synth-rag" / "export"

GEN_PROMPT = """Ești medic examinator la Concursul Național de Rezidențiat din România.
Pornește de la faptele medicale din fragmentul de referință (NU copia fraze cuvânt cu cuvânt — reformulează 100% original!) și scrie o grilă excelentă în limba română:
- Tip cerut: {qtype} ({qtype_rule})
- Stil cerut: {style_hint}
- Întoarce STRICT JSON valid cu cheile:
  "stem": string (enunț clar, fără referințe la "text" sau "paragraf"),
  "options": [5 string-uri distincte, reformulate original],
  "correct": [1 literă pt CS, sau 2–4 litere din A..E pt CM],
  "optionRationales": [5 explicații concise de 1 propoziție, una pt fiecare literă A..E, fără citate copiate],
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
    return any(tuple(w[i : i + win]) in shingles for i in range(max(0, len(w) - win + 1)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--llm-url", default=os.environ.get("LLM_URL", "http://127.0.0.1:8000/v1"))
    ap.add_argument("--model", default=os.environ.get("LLM_MODEL", ""))
    ap.add_argument("--target-min", type=int, default=180, help="Minimum target questions per chapter")
    ap.add_argument("--max-new", type=int, default=6000, help="Cap total new questions generated in one run")
    ap.add_argument("--out", default=str(FACTORY / "scaled_extra.jsonl"))
    args = ap.parse_args()

    idx = json.loads((SPRINTS / "content-v2" / "content-index.json").read_text(encoding="utf-8"))
    pmap = json.loads((FACTORY / "book_page_map.json").read_text(encoding="utf-8"))
    existing_counts = {c["id"]: c["questionCount"] for c in idx["chapters"]}
    ch_meta = {c["id"]: c for c in idx["chapters"]}

    # Load paragraphs grouped by (book, printed_page) -> chapter id
    page_to_cid = {}
    for cid, c in ch_meta.items():
        for a, b in c.get("printedRanges") or [[c["pageFrom"], c["pageTo"]]]:
            for pg in range(a, b + 1):
                page_to_cid[(c["book"], pg)] = cid

    paras_by_cid = defaultdict(list)
    shingles = set()
    with open(RAG_EXPORT / "paragraphs.jsonl", encoding="utf-8") as fh:
        for line in fh:
            p = json.loads(line)
            w = fold_words(p["text"])
            for i in range(max(0, len(w) - 11)):
                shingles.add(tuple(w[i : i + 12]))
            if p["pid"].endswith("#0") or len(p["text"]) < 250:
                continue
            fkey = f"{p['book']}/{p['file']}"
            printed = int(pmap.get(fkey, {}).get("pages", {}).get(str(p["page"]), p["page"]))
            cid = page_to_cid.get((p["book"], printed))
            if cid:
                p["printed_page"] = printed
                paras_by_cid[cid].append(p)

    # Prioritize most starved chapters first (Sinopsis Cap. 15 Etică, Dermato, Lawrence Sângerări, Psihiatrie, etc.)
    deficits = sorted(
        [(max(0, args.target_min - existing_counts[cid]), cid) for cid in existing_counts],
        reverse=True,
    )
    print("Top starved chapters:")
    for need, cid in deficits[:12]:
        if need > 0:
            print(f"  {cid} ({ch_meta[cid]['book']} · {ch_meta[cid]['title']}): have {existing_counts[cid]}, need +{need}")

    cli = httpx.Client(timeout=120.0)
    model = args.model or cli.get(f"{args.llm_url.rstrip('/')}/models").json()["data"][0]["id"]
    print(f"Using model: {model} @ {args.llm_url}")

    styles = [
        "grilă clasică de rezidențiat pe criterii diagnostice și tratament",
        "grilă cu formulare de negație / excepție (ex. 'Cu excepția', 'NU este adevărată')",
        "grilă concentrată pe praguri numerice, doze sau scoruri clinice",
    ]

    generated = 0
    out_path = Path(args.out)
    with open(out_path, "a", encoding="utf-8") as out_f:
        for need, cid in deficits:
            if need <= 0 or generated >= args.max_new:
                continue
            pool = paras_by_cid.get(cid, [])
            if not pool:
                continue
            rng = random.Random(hash(cid))
            for i in range(need):
                if generated >= args.max_new:
                    break
                p = pool[i % len(pool)]
                is_cs = (i % 4 == 0)  # 25% CS / 75% CM
                qtype = "CS" if is_cs else "CM"
                rule = "exact 1 variantă corectă din A–E" if is_cs else "între 2 și 4 variante corecte din A–E"
                prompt = GEN_PROMPT.format(
                    qtype=qtype, qtype_rule=rule, style_hint=styles[i % len(styles)],
                    book=p["book"], chapter=ch_meta[cid]["title"], printed_page=p["printed_page"],
                    text=p["text"][:2200],
                )
                try:
                    r = cli.post(
                        f"{args.llm_url.rstrip('/')}/chat/completions",
                        json={"model": model, "temperature": 0.4, "max_tokens": 1100, "messages": [{"role": "user", "content": prompt}]},
                    )
                    r.raise_for_status()
                    raw = r.json()["choices"][0]["message"]["content"]
                    m = re.search(r"\{.*\}", raw, re.S)
                    obj = json.loads(m.group(0))
                except Exception as e:
                    print(f"  skip {cid}#{i}: {e}")
                    continue

                opts = obj.get("options") or []
                rats = obj.get("optionRationales") or []
                corr = sorted({L for L in (obj.get("correct") or []) if L in "ABCDE"})
                stem = (obj.get("stem") or "").strip()
                if len(opts) != 5 or len(rats) != 5 or not stem:
                    continue
                if (is_cs and len(corr) != 1) or (not is_cs and not 2 <= len(corr) <= 4):
                    continue
                # Legal-scrub inline gate: drop any item with >=12-word verbatim textbook overlap
                all_txt = [stem, obj.get("explanation", ""), obj.get("hint", ""), *opts, *rats]
                if any(has_verbatim(t, shingles) for t in all_txt):
                    continue

                rec = {
                    "id": f"scale-{cid}-{generated + 1}",
                    "kind": "single",
                    "pattern": "negation" if "except" in stem.lower() or " nu " in stem.lower() else "recall",
                    "stem": stem,
                    "options": opts,
                    "correct": corr,
                    "chapter": cid,
                    "page": p["printed_page"],
                    "printedPages": [p["printed_page"]],
                    "heading": p.get("heading", ch_meta[cid]["title"])[:80],
                    "hint": (obj.get("hint") or "").strip(),
                    "explanation": (obj.get("explanation") or "").strip(),
                    "optionRationales": rats,
                    "verifiedBy": "ai_scaled",
                }
                out_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                out_f.flush()
                generated += 1
    print(f"Done! Generated {generated} clean legal-scrubbed questions -> {out_path}")


if __name__ == "__main__":
    main()
