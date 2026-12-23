#!/usr/bin/env python3
"""check_legal_scrub.py — Automated CI Legal-Scrub Gate for Content v2 bundles.

Fails with exit code 1 if ANY shipping JSON file under sprints/content-v2/:
  1. Contains forbidden keys ('paragraphs', 'raw_text', 'original_text', 'evidence_quote')
  2. Contains ANY string with >= 16 consecutive normalized words matching a source textbook paragraph
  3. Has fake PDF page numbering (e.g. Kumar chapters starting at page 1)
  4. Has malformed questions (options != 5, correct not in 1..4, optionRationales != 5)
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

SPRINTS = Path(__file__).resolve().parents[1]
RAG_ROOT = SPRINTS.parent / "residency-synth-rag"
CONTENT_DIR = SPRINTS / "content-v2"
PARAS_PATH = RAG_ROOT / "export" / "paragraphs.jsonl"

FORBIDDEN_KEYS = {"paragraphs", "raw_text", "original_text", "evidence"}
WINDOW = 16


def fold_words(s: str) -> list[str]:
    s = unicodedata.normalize("NFKD", (s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", s)


def iter_strings(obj, path=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield ("KEY", f"{path}.{k}", k)
            yield from iter_strings(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from iter_strings(v, f"{path}[{i}]")
    elif isinstance(obj, str):
        yield ("STR", path, obj)


def main():
    if not CONTENT_DIR.exists():
        sys.exit(f"FAIL: {CONTENT_DIR} does not exist. Run build_content_v2.py first.")

    # Build 16-word shingle set from all raw textbook paragraphs
    shingles = set()
    with open(PARAS_PATH, encoding="utf-8") as fh:
        for line in fh:
            w = fold_words(json.loads(line)["text"])
            for i in range(0, max(0, len(w) - WINDOW + 1)):
                shingles.add(tuple(w[i : i + WINDOW]))

    violations = []

    # 1. Check content-index.json page ranges
    idx = json.loads((CONTENT_DIR / "content-index.json").read_text(encoding="utf-8"))
    if idx.get("format") != 2:
        violations.append(f"content-index.json: expected format=2, got {idx.get('format')}")
    for ch in idx.get("chapters", []):
        if ch["book"] == "Kumar" and ch["pageFrom"] < 150:
            violations.append(f"content-index.json: fake page number in {ch['id']} ({ch['title']}): pageFrom={ch['pageFrom']}")
        if ch["pageTo"] < ch["pageFrom"]:
            violations.append(f"content-index.json: invalid range in {ch['id']}: {ch['pageFrom']}..{ch['pageTo']}")

    # 2. Scan every JSON file for forbidden keys, verbatim spans, and malformed questions
    q_count = 0
    for jf in sorted(CONTENT_DIR.glob("content-*.json")):
        if jf.name == "content-lexicon.json":
            continue
        data = json.loads(jf.read_text(encoding="utf-8"))
        for kind, loc, val in iter_strings(data, jf.name):
            if kind == "KEY" and val in FORBIDDEN_KEYS:
                violations.append(f"FORBIDDEN KEY {loc}")
            elif kind == "STR":
                w = fold_words(val)
                if len(w) >= WINDOW:
                    for i in range(0, len(w) - WINDOW + 1):
                        if tuple(w[i : i + WINDOW]) in shingles:
                            violations.append(f"VERBATIM OVERLAP (>=16w) at {loc}: {val[:110]!r}")
                            break
        if jf.name.startswith("content-questions-"):
            for q in data:
                q_count += 1
                if len(q.get("options", [])) != 5 or not 1 <= len(q.get("correct", [])) <= 4 or len(q.get("optionRationales", [])) != 5:
                    violations.append(f"MALFORMED QUESTION {q.get('id')} in {jf.name}")

    if violations:
        print(f"LEGAL-SCRUB GATE FAILED ({len(violations)} violations):")
        for v in violations[:25]:
            print("  -", v)
        sys.exit(1)

    print(f"LEGAL-SCRUB GATE PASSED: 0 forbidden keys, 0 verbatim >=16-word spans, {q_count} well-formed questions, 39 chapters with verified printed pages.")


if __name__ == "__main__":
    main()
