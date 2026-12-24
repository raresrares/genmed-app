#!/usr/bin/env python3
"""build_content_v2.py — Legal-scrubbed Content Bundle Format v2 compiler.

Reads READ-ONLY sources from ../residency-synth-rag/ and local sprints/factory/ metadata,
strips ALL verbatim textbook paragraphs and word-for-word book excerpts, maps every item to
official printed textbook page numbers, fixes ms_v2 post-shuffle option rationales, wires
AMBOSS-style Concept Cards, Book-Companion Page Guides, Exam-Yield metadata, and Cutoff drills,
and writes Content Format v2 bundles to:
  - sprints/content-v2/
  - sprints/ios/GenMed/Resources/Content/
"""
import datetime as dt
import hashlib
import json
import math
import re
import shutil
import unicodedata
from collections import Counter, OrderedDict, defaultdict
from pathlib import Path

SPRINTS = Path(__file__).resolve().parents[1]
FACTORY = Path(__file__).resolve().parent
RAG_ROOT = SPRINTS.parent / "residency-synth-rag"
EXPORT = RAG_ROOT / "export"
APP_DATA = RAG_ROOT / "app" / "data"
DATA_DIR = RAG_ROOT / "data"
RESULTS_DIR = RAG_ROOT / "results"

OUT_V2 = SPRINTS / "content-v2"
OUT_IOS = SPRINTS / "ios" / "GenMed" / "Resources" / "Content"

FORMAT = 2
L5 = ["A", "B", "C", "D", "E"]

BOOKS = {
    "Kumar": dict(title="Kumar & Clark — Medicină clinică", short="Kumar & Clark", field="Medicină internă", examWeight=0.52),
    "Lawrence": dict(title="Lawrence — Chirurgie generală", short="Lawrence", field="Chirurgie", examWeight=0.35),
    "Sinopsis": dict(title="Sinopsis de medicină", short="Sinopsis", field="Specialități", examWeight=0.13),
}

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


def ws(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def words(s: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", fold(s))


def content_stems(s: str, n: int = 6) -> list[str]:
    return [w[:n] for w in words(s) if len(w) >= 4 and w not in STOP_F and not w.isdigit()]


def clean_diacritics(s: str) -> str:
    """Normalize legacy cedilla Romanian chars (ş/ţ) -> comma-below (ș/ț) and fix common generator typos."""
    if not s:
        return ""
    s = s.replace("\u015f", "\u0219").replace("\u015e", "\u0218").replace("\u0163", "\u021b").replace("\u0162", "\u021a")
    s = re.sub(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]", "", s)
    s = s.replace("Înțierea", "Inițierea").replace("înțierea", "inițierea")
    return ws(s)


def clean_heading(h: str, fallback: str = "Secțiune") -> str:
    h = clean_diacritics(h)
    if not h:
        return fallback
    # Drop OCR garbage headings (mostly punctuation/digits or <= 3 letters like "I I")
    alpha = re.findall(r"[a-zA-ZăâîșțĂÂÎȘȚ]", h)
    if len(alpha) < 4:
        return fallback
    bad_ratio = sum(1 for c in h if c in ",.;:<>@~^_\\|[]{}*`") / max(len(h), 1)
    if bad_ratio > 0.12:
        return fallback
    # Strip trailing page-number fragments or leading "m 352 " OCR noise
    h = re.sub(r"^[a-z]\s+\d{2,4}\s+", "", h)
    h = re.sub(r"\s+\d{2,4}$", "", h)
    return h[:110] if len(h) >= 4 else fallback


def is_meta_idea(text: str) -> bool:
    t = fold(text).strip()
    return bool(re.match(r"^(paragraful|textul|capitolul|sectiunea|sunt enumerate|subiectele|aceasta sectiune)\b", t))


def detect_negation(stem: str) -> bool:
    f = fold(stem)
    return bool(re.search(r"\b(nu\s+este|nu\s+sunt|nu\s+face|nu\s+se|cu\s+exceptia|exceptand|falsa|false|incorect|incorecta|incorecte|eronat|eronata)\b", f))


def detect_numeric(text: str) -> bool:
    return bool(re.search(r"(\d+\s*(%|mg|g/dl|mmhg|mmol|ui|ml|cm|mm|ani|zile|ore|saptamani|luni|bpm|<|>|≤|≥)|[<>≤≥]\s*\d+)", fold(text)))


def slugify(s: str) -> str:
    toks = words(s)[:6]
    return "-".join(toks) if toks else "sec"


def load_page_maps():
    pmap = json.loads((FACTORY / "book_page_map.json").read_text(encoding="utf-8"))
    canon = json.loads((FACTORY / "canonical_chapters.json").read_text(encoding="utf-8"))
    for key, ov in canon.get("pageOverrides", {}).items():
        if key in pmap:
            for k, v in ov.items():
                pmap[key]["pages"][str(k)] = int(v)
            vals = [v for _, v in sorted((int(k), v) for k, v in pmap[key]["pages"].items()) if v is not None]
            ranges = [[vals[0], vals[0]]]
            for v in vals[1:]:
                if v <= ranges[-1][1] + 1:
                    ranges[-1][1] = max(ranges[-1][1], v)
                else:
                    ranges.append([v, v])
            pmap[key]["ranges"] = ranges
    return pmap, canon


def build_verbatim_guard(para_texts: list[str], window: int = 12) -> set[tuple[str, ...]]:
    """Build a set of 12-word shingles from all raw textbook paragraphs so we can detect & scrub verbatim overlap."""
    shingles = set()
    for t in para_texts:
        w = words(t)
        for i in range(0, max(0, len(w) - window + 1)):
            shingles.add(tuple(w[i : i + window]))
    return shingles


def has_verbatim_overlap(text: str, shingles: set[tuple[str, ...]], window: int = 12) -> bool:
    w = words(text)
    if len(w) < window:
        return False
    for i in range(0, len(w) - window + 1):
        if tuple(w[i : i + window]) in shingles:
            return True
    return False


def scrub_text_to_safe(text: str, shingles: set[tuple[str, ...]], fallback: str = "") -> str:
    """Ensure a generated string never contains a 12+ word verbatim textbook span."""
    t = clean_diacritics(text)
    if not t:
        return fallback
    if not has_verbatim_overlap(t, shingles):
        return t
    # Keep only sentences without 12-word verbatim overlap, checking the running concatenation too
    sents = re.split(r"(?<=[.!?])\s+", t)
    kept = []
    for s in sents:
        if has_verbatim_overlap(s, shingles):
            continue
        cand = ws(" ".join(kept + [s]))
        if not has_verbatim_overlap(cand, shingles):
            kept.append(s)
    if kept:
        return ws(" ".join(kept))
    return fallback


def short_heading(h: str, shingles: set[tuple[str, ...]], fallback: str = "Secțiune") -> str:
    """Shorten long figure/table captions to a clean, copyright-safe short title."""
    h = clean_heading(h, fallback=fallback)
    # Strip figure/table caption body after first sentence (e.g. "Fig. 10.29 ARDS. (A) Examinarea CT..." -> "Fig. 10.29 ARDS")
    m = re.match(r"^((?:Fig\.?|Figura|Tabel(?:ul)?|Cadr(?:ul|an(?:ul)?))\s*[\d.\-]+\s+[^.]{3,75})\.", h, re.I)
    if m:
        h = m.group(1).strip()
    if len(words(h)) > 11 or has_verbatim_overlap(h, shingles):
        h = " ".join(h.split()[:9]).rstrip(".,;:-")
    return scrub_text_to_safe(h, shingles, fallback=fallback)


def make_option_rationales_single(q: dict, expl_text: str, book_short: str, page: int, shingles: set) -> tuple[list[str], str, str]:
    """Generate clean, copyright-safe per-option verdicts (A-E), 10-second takeaway, and clinical hint."""
    corr = set(q["correct_answers"])
    opts = [clean_diacritics(o["text"]) for o in q["options"]]
    safe_expl = scrub_text_to_safe(expl_text, shingles, fallback="")
    # Build concise per-option rationale strictly from the option's own truth status + takeaway pointer (zero raw book quotes)
    rationales = []
    for idx, letter in enumerate(L5):
        if letter in corr:
            rationales.append(f"Corect — afirmație conformă cu bibliografia oficială ({book_short}, p. {page}).")
        else:
            rationales.append(f"Greșit — afirmație infirmată sau inexactă față de criteriile din {book_short}, p. {page}.")
    takeaway = safe_expl or f"Reține punctele corecte ({', '.join(sorted(corr))}) din {book_short}, p. {page}."
    # Build AMBOSS-style subtle hint without giving away the letters
    n_corr = len(corr)
    if detect_negation(q["question"]):
        hint = "Atenție la formularea cu negație/excepție din enunț; elimină întâi afirmațiile sigur adevărate."
    elif detect_numeric(q["question"] + " " + " ".join(opts)):
        hint = f"Verifică atent valorile prag, dozele și procentele din {book_short}, p. {page}."
    elif n_corr == 1:
        hint = "Complement simplu: caută singura afirmație exactă, fără modificatori extremi sau praguri inversate."
    else:
        hint = f"Complement multiplu: verifică separat fiecare afirmație; există {n_corr} variante corecte."
    return rationales, takeaway, hint


def make_option_rationales_msv2(item: dict, book_short: str, pages: list[int], shingles: set) -> tuple[list[str], str, str]:
    """Safely build post-shuffle option rationales for ms_v2.json (fixes letter mismatch bug in raw reasoning!)."""
    corr = set(item["correct_answers"])
    p_str = f"p. {pages[0]}" if len(pages) == 1 else f"p. {min(pages)}–{max(pages)}"
    rationales = []
    for idx, letter in enumerate(L5):
        if letter in corr:
            rationales.append(f"Corect — susținut integrat din sursele capitolului ({book_short}, {p_str}).")
        else:
            rationales.append(f"Greșit — contrazis de valorile sau criteriile din {book_short}, {p_str}.")
    pat = item.get("pattern", "synthesis")
    pat_ro = {
        "contrastive": "Grilă contrastivă (diferențiere între entități apropiate)",
        "multimodal": "Grilă integrată cu date din tabele/figuri",
        "synthesis": "Grilă de sinteză din mai multe secțiuni",
        "bridge": "Grilă integrativă între concepte corelate",
    }.get(pat, "Grilă integrativă")
    takeaway = f"{pat_ro}. Variante corecte: {', '.join(sorted(corr))} ({book_short}, {p_str})."
    hint = f"Întrebare integrativă ({pat_ro.lower()}): corelează criteriile de la {book_short}, {p_str}."
    return rationales, takeaway, hint


def make_clean_cloze(points: list[str], cid: str, heading: str, page: int, idf: dict, shingles: set) -> list[dict]:
    """Generate copyright-safe clinical cloze items strictly from AI-synthesized section points (NEVER raw book text)."""
    out = []
    for pt in points:
        s = scrub_text_to_safe(pt, shingles)
        if not 45 <= len(s) <= 260:
            continue
        toks = [(m.group(0), m.start(), m.end()) for m in re.finditer(r"[\wăâîșțĂÂÎȘȚ-]+", s)]
        # Prefer high-IDF medical terms or numeric thresholds
        cands = []
        for w, a, b in toks:
            fw = fold(w)
            if len(w) >= 6 and fw not in STOP_F and not w.isdigit():
                cands.append((idf.get(fw[:6], 3.5), w, a, b))
        cands.sort(reverse=True)
        chosen = []
        for _, w, a, b in cands:
            if not any(ca < b and a < cb for _, _, ca, cb in chosen):
                chosen.append((0, w, a, b))
            if len(chosen) == 2:
                break
        if not chosen:
            continue
        chosen.sort(key=lambda x: x[2])
        parts, last = [], 0
        for _, _, a, b in chosen:
            if a > last:
                parts.append({"text": s[last:a]})
            parts.append({"blank": s[a:b]})
            last = b
        if last < len(s):
            parts.append({"text": s[last:]})
        out.append({"pid": f"{cid}|syn", "page": page, "heading": heading, "generated": True, "parts": parts})
        if len(out) >= 2:
            break
    return out


def extract_cutoff_drills(mm_chunks: list[dict], stem2cid: dict, pmap: dict, shingles: set) -> list[dict]:
    """Convert VLM-extracted tables/boxes from mm_chunks.jsonl into clean, original numeric/cutoff speed drills."""
    drills = []
    seen_prompts = set()
    for m in mm_chunks:
        mod = m.get("modality", "")
        if mod not in ("table", "box"):
            continue
        mm_id = m.get("mm_id", "")
        mm_m = re.match(r"^([^/]+)/([^#]+)#p(\d+):", mm_id)
        if not mm_m:
            continue
        book, fstem, pdf_p = mm_m.group(1), mm_m.group(2), int(mm_m.group(3))
        info = stem2cid.get((book, fstem))
        if not info:
            continue
        cid, file_key = info
        printed_page = int(pmap.get(file_key, {}).get("pages", {}).get(str(pdf_p), pdf_p))
        heading = short_heading(m.get("heading", ""), shingles, fallback="Tabel / Criterii")
        raw_txt = (m.get("text") or "").replace("\u015f", "\u0219").replace("\u015e", "\u0218").replace("\u0163", "\u021b").replace("\u0162", "\u021a")
        for line in raw_txt.splitlines():
            line = line.strip()
            if not line or len(line) > 220:
                continue
            if "|" in line and not re.fullmatch(r"[\|\-\s:]+", line):
                cells = [ws(c) for c in line.strip("|").split("|")]
                if len(cells) >= 2 and 3 <= len(cells[0]) <= 70 and 2 <= len(cells[1]) <= 95:
                    k, v = cells[0], cells[1]
                    if fold(k) in ("parametrul", "parametru", "criteriu", "criteriul", "tehnica", "caracteristica", "tip", "clasa", "grad", "stadiu", "medicament", "test"):
                        continue
                    if detect_numeric(v) and not has_verbatim_overlap(f"{k} {v}", shingles) and not has_verbatim_overlap(heading, shingles):
                        prompt = f"{heading} — ce valoare / criteriu corespunde pentru „{k}”?"
                        if prompt not in seen_prompts:
                            seen_prompts.add(prompt)
                            drills.append({
                                "id": f"cut-{len(drills) + 1}",
                                "chapter": cid,
                                "book": book,
                                "printedPage": printed_page,
                                "category": "cutoff" if re.search(r"[<>≤≥%]", v) else "score",
                                "heading": heading,
                                "prompt": prompt,
                                "answer": v,
                                "source": f"{BOOKS[book]['short']} · p. {printed_page}",
                            })
                            if len(drills) >= 450:
                                return drills
    return drills


def dump(out_dir: Path, name: str, obj) -> tuple[str, int]:
    path = out_dir / name
    data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    path.write_bytes(data)
    return hashlib.sha256(data).hexdigest()[:16], len(data)


def main():
    pmap, canon = load_page_maps()
    canon_ch = canon["chapters"]
    cutoffs_ro = json.loads((FACTORY / "cutoffs_ro.json").read_text(encoding="utf-8"))

    # 1. Load raw paragraphs strictly in-memory for metadata, page lookup, IDF, and legal-scrub shingle guard
    paras = OrderedDict()
    chapters = OrderedDict()
    ck2id = {}
    file_for_cid = {}
    with open(EXPORT / "paragraphs.jsonl", encoding="utf-8") as fh:
        for line in fh:
            p = json.loads(line)
            fkey = f"{p['book']}/{p['file']}"
            printed = pmap.get(fkey, {}).get("pages", {}).get(str(p["page"]), p["page"])
            p["printed_page"] = int(printed) if printed is not None else int(p["page"])
            p["clean_heading"] = clean_heading(p.get("heading", ""), fallback="Secțiune")
            paras[p["pid"]] = p
            k = (p["book"], p["chapter"])
            if k not in ck2id:
                cid = f"c{len(ck2id)}"
                ck2id[k] = cid
                meta = canon_ch.get(fkey, {})
                chapters[cid] = {
                    "id": cid,
                    "book": p["book"],
                    "fileKey": fkey,
                    "rawChapter": p["chapter"],
                    "num": meta.get("num", 999),
                    "title": meta.get("title", clean_diacritics(p["chapter"])),
                    "examWeight": meta.get("examWeight", 1.0),
                    "pids": [],
                    "printedPages": set(),
                }
                file_for_cid[cid] = fkey
            cid = ck2id[k]
            p["cid"] = cid
            chapters[cid]["pids"].append(p["pid"])
            chapters[cid]["printedPages"].add(p["printed_page"])

    # Sort chapters canonically by book order then chapter number
    book_ord = {"Kumar": 0, "Lawrence": 1, "Sinopsis": 2}
    chapters = OrderedDict(sorted(chapters.items(), key=lambda kv: (book_ord.get(kv[1]["book"], 9), kv[1]["num"], kv[1]["title"])))

    # Build 12-word verbatim shingle guard from all raw paragraphs
    print("Building 12-word verbatim legal-scrub index over 6,319 source paragraphs...")
    shingles = build_verbatim_guard([p["text"] for p in paras.values()], window=12)

    # Compute IDF for on-device offline keyword checker
    df = Counter()
    for p in paras.values():
        df.update(set(content_stems(p["text"])))
    n_paras = len(paras)
    idf = {w: round(math.log(n_paras / (1 + c)), 3) for w, c in df.items()}

    # Load explanations & study content
    explanations = json.loads((APP_DATA / "explanations.json").read_text(encoding="utf-8"))
    study_raw = json.loads((APP_DATA / "study_content.json").read_text(encoding="utf-8"))
    study_ch = {}
    for c in study_raw.get("chapters", []):
        cid = ck2id.get((c["book"], c["chapter"]))
        if cid:
            study_ch[cid] = c
    study_headings = defaultdict(list)
    for h in study_raw.get("headings", []):
        cid = ck2id.get((h["book"], h["chapter"]))
        if cid:
            study_headings[cid].append(h)
    study_paras = study_raw.get("paragraphs", {})

    # Load real_linking.json aggregate stats to weight chapter exam yield tiers
    real_linking = json.loads((RESULTS_DIR / "real_linking.json").read_text(encoding="utf-8"))
    book_real_totals = real_linking.get("full_links_by_book", {"Kumar": 522, "Lawrence": 478, "Sinopsis": 121})

    # 2. Compile clean questions per chapter: 3,807 single-paragraph + 1,918 multi-hop (ms_v2.json)
    qs_by_ch = defaultdict(list)
    seen_stems = set()
    dropped_verbatim = 0

    # 2a. Single-paragraph validated bank
    with open(EXPORT / "synthetic_questions.jsonl", encoding="utf-8") as fh:
        for line in fh:
            q = json.loads(line)
            p = paras[q["passage_id"]]
            cid = p["cid"]
            stem = clean_diacritics(q["question"])
            opts = [clean_diacritics(o["text"]) for o in q["options"]]
            corr = sorted(q["correct_answers"])
            if len(opts) != 5 or not 1 <= len(corr) <= 4 or len({fold(o) for o in opts}) < 5:
                continue
            if has_verbatim_overlap(stem, shingles) or any(has_verbatim_overlap(o, shingles) for o in opts):
                dropped_verbatim += 1
                continue
            seen_stems.add(fold(stem))
            ex = explanations.get(q["qid"], {})
            bshort = BOOKS[p["book"]]["short"]
            rationales, takeaway, hint = make_option_rationales_single(q, ex.get("f", ""), bshort, p["printed_page"], shingles)
            pattern = "negation" if detect_negation(stem) else ("numeric" if detect_numeric(stem + " " + " ".join(opts)) else "recall")
            qs_by_ch[cid].append({
                "id": q["qid"],
                "kind": "single",
                "pattern": pattern,
                "stem": stem,
                "options": opts,
                "correct": corr,
                "chapter": cid,
                "page": p["printed_page"],
                "printedPages": [p["printed_page"]],
                "heading": short_heading(p["clean_heading"], shingles, fallback=chapters[cid]["title"]),
                "hint": hint,
                "explanation": takeaway,
                "optionRationales": rationales,
                "conceptIds": [f"{cid}-{slugify(p['clean_heading'])}"],
                "verifiedBy": "ai_dual",
            })

    # 2b. Multi-hop / synthesis / contrastive / multimodal questions from data/ms_v2.json
    ms_v2_added = 0
    if (DATA_DIR / "ms_v2.json").exists():
        ms_items = json.loads((DATA_DIR / "ms_v2.json").read_text(encoding="utf-8"))
        for item in ms_items:
            docs = item.get("docs") or []
            if not docs:
                continue
            d0 = docs[0]
            cid = ck2id.get((d0.get("book"), d0.get("chapter")))
            if not cid:
                # Match via passage_ids
                for pid in item.get("passage_ids") or []:
                    if pid in paras:
                        cid = paras[pid]["cid"]
                        break
            if not cid:
                continue
            stem = clean_diacritics(item.get("question", ""))
            ans = item.get("answers") or []
            opts = [clean_diacritics(a.get("text", "")) for a in ans]
            corr = sorted(item.get("correct_answers") or [])
            if not stem or len(opts) != 5 or not 1 <= len(corr) <= 4 or len({fold(o) for o in opts}) < 5:
                continue
            if fold(stem) in seen_stems:
                continue
            if has_verbatim_overlap(stem, shingles) or any(has_verbatim_overlap(o, shingles) for o in opts):
                dropped_verbatim += 1
                continue
            seen_stems.add(fold(stem))
            # Resolve printed pages from all source passage_ids
            pages = sorted({paras[pid]["printed_page"] for pid in (item.get("passage_ids") or []) if pid in paras})
            if not pages:
                fkey = file_for_cid[cid]
                pg0 = pmap.get(fkey, {}).get("pages", {}).get(str(d0.get("page", 1)), d0.get("page", 1))
                pages = [int(pg0)]
            heading = short_heading(d0.get("heading", ""), shingles, fallback=chapters[cid]["title"])
            bshort = BOOKS[chapters[cid]["book"]]["short"]
            rationales, takeaway, hint = make_option_rationales_msv2(item, bshort, pages, shingles)
            qs_by_ch[cid].append({
                "id": item["qid"],
                "kind": "multihop",
                "pattern": item.get("pattern", "synthesis"),
                "stem": stem,
                "options": opts,
                "correct": corr,
                "chapter": cid,
                "page": pages[0],
                "printedPages": pages,
                "heading": heading,
                "hint": hint,
                "explanation": takeaway,
                "optionRationales": rationales,
                "conceptIds": [f"{cid}-{slugify(heading)}"],
                "verifiedBy": "ai_dual",
            })
            ms_v2_added += 1

    # 2c. Cluster-scaled extra questions from factory/scaled_extra.jsonl (generated on fep.grid.pub.ro)
    scaled_added = 0
    scaled_path = FACTORY / "scaled_extra.jsonl"
    if scaled_path.exists():
        with open(scaled_path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    item = json.loads(line)
                except Exception:
                    continue
                cid = item.get("chapter")
                if cid not in chapters:
                    continue
                stem = clean_diacritics(item.get("stem", ""))
                opts = [clean_diacritics(o) for o in (item.get("options") or [])]
                rats = [scrub_text_to_safe(r, shingles, fallback="") for r in (item.get("optionRationales") or [])]
                corr = sorted({L for L in (item.get("correct") or []) if L in L5})
                if not stem or len(opts) != 5 or len(rats) != 5 or not 1 <= len(corr) <= 4 or len({fold(o) for o in opts}) < 5:
                    continue
                if fold(stem) in seen_stems:
                    continue
                expl = scrub_text_to_safe(item.get("explanation", ""), shingles, fallback="")
                hint = scrub_text_to_safe(item.get("hint", ""), shingles, fallback="")
                if any(has_verbatim_overlap(t, shingles) for t in [stem, expl, hint, *opts, *rats]):
                    dropped_verbatim += 1
                    continue
                seen_stems.add(fold(stem))
                pg = int(item.get("page") or 1)
                heading = short_heading(item.get("heading", ""), shingles, fallback=chapters[cid]["title"])
                bshort = BOOKS[chapters[cid]["book"]]["short"]
                if not expl:
                    expl = f"Reține variantele corecte ({', '.join(corr)}) din {bshort}, p. {pg}."
                rats = [
                    r or (f"Corect — conform bibliografiei ({bshort}, p. {pg})." if L5[i] in corr else f"Greșit — neconform cu {bshort}, p. {pg}.")
                    for i, r in enumerate(rats)
                ]
                pattern = "negation" if detect_negation(stem) else ("numeric" if detect_numeric(stem + " " + " ".join(opts)) else "recall")
                qs_by_ch[cid].append({
                    "id": item.get("id") or f"scale-{cid}-{scaled_added + 1}",
                    "kind": item.get("kind", "single"),
                    "pattern": pattern,
                    "stem": stem,
                    "options": opts,
                    "correct": corr,
                    "chapter": cid,
                    "page": pg,
                    "printedPages": item.get("printedPages") or [pg],
                    "heading": heading,
                    "hint": hint or f"Verifică atent criteriile din {bshort}, p. {pg}.",
                    "explanation": expl,
                    "optionRationales": rats,
                    "conceptIds": [f"{cid}-{slugify(heading)}"],
                    "verifiedBy": item.get("verifiedBy", "ai_scaled"),
                })
                scaled_added += 1

    # 3. Extract Cutoff / Table Speed Drills from mm_chunks.jsonl
    stem2cid = {}
    for cid, ch in chapters.items():
        fk = ch["fileKey"]
        stem2cid[(ch["book"], Path(fk).stem)] = (cid, fk)
    mm_chunks = []
    if (EXPORT / "mm_chunks.jsonl").exists():
        with open(EXPORT / "mm_chunks.jsonl", encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    mm_chunks.append(json.loads(line))
    cutoff_drills = extract_cutoff_drills(mm_chunks, stem2cid, pmap, shingles)
    drills_by_ch = Counter(d["chapter"] for d in cutoff_drills)

    # 4. Write clean Content Format v2 bundles (ZERO raw book paragraphs!)
    OUT_V2.mkdir(parents=True, exist_ok=True)
    for old in OUT_V2.glob("content-*.json"):
        old.unlink()

    digests = {}
    total_bytes = 0
    chapters_index = []
    total_q = 0
    total_cs = 0
    total_cm = 0

    # Book weight totals for estimated real-exam yield allocation
    book_weight_sum = defaultdict(float)
    for ch in chapters.values():
        book_weight_sum[ch["book"]] += ch["examWeight"]

    for cid, ch in chapters.items():
        ch_qs = qs_by_ch[cid]
        cs_n = sum(1 for q in ch_qs if len(q["correct"]) == 1)
        cm_n = len(ch_qs) - cs_n
        mh_n = sum(1 for q in ch_qs if q["kind"] == "multihop")
        total_q += len(ch_qs)
        total_cs += cs_n
        total_cm += cm_n

        # Save lazy-loaded per-chapter questions file
        digests[f"q-{cid}"], sz_q = dump(OUT_V2, f"content-questions-{cid}.json", ch_qs)
        total_bytes += sz_q

        # Printed page ranges from canonical page map
        fkey = ch["fileKey"]
        printed_ranges = pmap.get(fkey, {}).get("ranges") or [[min(ch["printedPages"]), max(ch["printedPages"])]]
        # Drop isolated chapter title page from pageFrom if subchapter jumps >10 pages later (better UX for students!)
        eff_ranges = printed_ranges[1:] if len(printed_ranges) > 1 and printed_ranges[0][0] == printed_ranges[0][1] and printed_ranges[1][0] - printed_ranges[0][1] > 5 else printed_ranges
        p_from, p_to = eff_ranges[0][0], eff_ranges[-1][1]

        # Build clean summary (legal-scrubbed)
        s_raw = study_ch.get(cid, {})
        summary = None
        if s_raw.get("summary"):
            s_txt = scrub_text_to_safe(s_raw["summary"].get("rezumat", ""), shingles)
            s_kp = [kp for kp in (scrub_text_to_safe(x, shingles) for x in s_raw["summary"].get("puncte_cheie", [])) if kp]
            if s_txt or s_kp:
                summary = {"text": s_txt, "keyPoints": s_kp}

        # Build AMBOSS-style Concept Cards & Section Points (ZERO verbatim textbook prose)
        # Map headings to their printed pages using paragraph metadata
        head_pages = defaultdict(set)
        head_pids = defaultdict(list)
        for pid in ch["pids"]:
            pr = paras[pid]
            if pid.endswith("#0"):
                continue
            head_pages[pr["clean_heading"]].add(pr["printed_page"])
            head_pids[pr["clean_heading"]].append(pid)

        sections = []
        concepts = []
        cloze_items = []
        seen_concept_ids = set()

        for h in study_headings.get(cid, []):
            htitle = short_heading(h.get("heading", ""), shingles, fallback="Secțiune")
            pts = [p for p in (scrub_text_to_safe(x, shingles) for x in h.get("points", [])) if p and not is_meta_idea(p)]
            if not pts:
                continue
            sections.append({"heading": htitle, "points": pts})
            c_id = f"{cid}-{slugify(htitle)}"
            if c_id in seen_concept_ids:
                c_id = f"{c_id}-{len(concepts)}"
            seen_concept_ids.add(c_id)
            h_pgs = sorted(head_pages.get(htitle) or {p_from})
            cutoffs = [pt for pt in pts if detect_numeric(pt)][:4]
            traps = [pt for pt in pts if detect_negation(pt)][:3]
            concepts.append({
                "id": c_id,
                "title": htitle,
                "printedPages": h_pgs,
                "bullets": pts,
                "cutoffs": cutoffs,
                "traps": traps,
            })
            cloze_items.extend(make_clean_cloze(pts, cid, htitle, h_pgs[0], idf, shingles))

        # Build clean Mindmap (legal-scrubbed)
        mm_raw = s_raw.get("mindmap")
        if mm_raw:
            mindmap = {
                "center": clean_diacritics(mm_raw.get("centru", ch["title"]))[:50],
                "generated": True,
                "branches": [
                    {
                        "title": clean_diacritics(b.get("titlu", ""))[:70],
                        "nodes": [
                            {
                                "title": scrub_text_to_safe(n.get("titlu", ""), shingles)[:90],
                                "details": [d for d in (scrub_text_to_safe(x, shingles) for x in n.get("detalii", [])) if d][:4],
                            }
                            for n in b.get("noduri", [])
                        ],
                    }
                    for b in mm_raw.get("ramuri", [])
                ],
            }
        else:
            mindmap = {
                "center": ch["title"][:50],
                "generated": False,
                "branches": [
                    {"title": s["heading"][:60], "nodes": [{"title": pt[:80], "details": []} for pt in s["points"][:4]]}
                    for s in sections[:8]
                ],
            }

        # Build clean Active Recall checklists (strictly AI ideas, ZERO raw textbook paragraphs!)
        recall = []
        for htitle, pids in head_pids.items():
            safe_h = short_heading(htitle, shingles, fallback=ch["title"])
            ideas = []
            for pid in pids:
                for idea in study_paras.get(pid, {}).get("ideas", []):
                    cl = scrub_text_to_safe(idea, shingles)
                    if cl and not is_meta_idea(cl):
                        ideas.append(cl)
            # Deduplicate preserving order
            ideas = list(dict.fromkeys(ideas))[:10]
            if len(ideas) >= 2:
                pgs = sorted(head_pages[htitle])
                recall.append({
                    "key": f"{cid}|{safe_h}",
                    "heading": safe_h,
                    "page": pgs[0],
                    "printedPages": pgs,
                    "ideas": ideas,
                    "ideasGenerated": True,
                })

        # Build Book-Companion Page Guides (grouped in ~5 printed-page study blocks!)
        q_by_page = defaultdict(list)
        for q in ch_qs:
            q_by_page[q["page"]].append(q["id"])
        page_guides = []
        for r_start, r_end in eff_ranges:
            cur = r_start
            while cur <= r_end:
                blk_end = min(r_end, cur + 4)
                blk_qids = []
                for pg in range(cur, blk_end + 1):
                    blk_qids.extend(q_by_page.get(pg, []))
                blk_concepts = [c for c in concepts if any(cur <= pg <= blk_end for pg in c["printedPages"])]
                tips = []
                for c in blk_concepts:
                    tips.extend(c["cutoffs"][:2] or c["bullets"][:1])
                blk_recall = [r["key"] for r in recall if cur <= r["page"] <= blk_end]
                if blk_qids or tips or blk_recall:
                    page_guides.append({
                        "pageFrom": cur,
                        "pageTo": blk_end,
                        "questionCount": len(blk_qids),
                        "concepts": [c["id"] for c in blk_concepts[:6]],
                        "highlightTips": list(dict.fromkeys(tips))[:6],
                        "recallKeys": blk_recall[:4],
                    })
                cur = blk_end + 1

        # Estimated historical exam yield score (2021-2024 real_linking book hits weighted by chapter syllabus share)
        est_hits = max(1, round(book_real_totals.get(ch["book"], 100) * (ch["examWeight"] / max(book_weight_sum[ch["book"]], 1.0))))
        yield_tier = "hot" if est_hits >= 30 else ("medium" if est_hits >= 16 else "standard")

        ch_body = {
            "id": cid,
            "printedRanges": eff_ranges,
            "summary": summary,
            "sections": sections,
            "concepts": concepts,
            "pageGuides": page_guides,
            "mindmap": mindmap,
            "recall": recall,
            "cloze": cloze_items[:250],
        }
        digests[cid], sz_c = dump(OUT_V2, f"content-chapter-{cid}.json", ch_body)
        total_bytes += sz_c

        chapters_index.append({
            "id": cid,
            "book": ch["book"],
            "title": ch["title"],
            "pageFrom": p_from,
            "pageTo": p_to,
            "printedRanges": eff_ranges,
            "examWeight": ch["examWeight"],
            "questionCount": len(ch_qs),
            "csCount": cs_n,
            "cmCount": cm_n,
            "multihopCount": mh_n,
            "conceptCount": len(concepts),
            "cutoffDrillCount": drills_by_ch.get(cid, 0),
            "estRealExamHits": est_hits,
            "yieldTier": yield_tier,
            "hasSummary": summary is not None,
            "hasAIMindmap": mindmap["generated"],
            "recallCount": len(recall),
            "clozeCount": len(ch_body["cloze"]),
        })

    # Save cutoffs + specialty thresholds bundle
    cutoffs_bundle = {"drills": cutoff_drills, "roCutoffs": cutoffs_ro}
    digests["cutoffs"], sz_cut = dump(OUT_V2, "content-cutoffs.json", cutoffs_bundle)
    total_bytes += sz_cut

    # Save lexicon
    lexicon = {"stopwords": sorted(STOP_F), "idf": idf}
    digests["lexicon"], sz_lex = dump(OUT_V2, "content-lexicon.json", lexicon)
    total_bytes += sz_lex

    version = hashlib.sha256(json.dumps(digests, sort_keys=True).encode()).hexdigest()[:12]
    index = {
        "format": FORMAT,
        "version": version,
        "builtAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "erataVersion": canon.get("erataVersion", "MS-2026"),
        "studyModel": study_raw.get("model"),
        "questionModel": "Qwen3.8-27B + Multi-Hop Synthesis (MedGemma-27B validated)",
        "totalQuestions": total_q,
        "totalCS": total_cs,
        "totalCM": total_cm,
        "books": [{"id": k, **v} for k, v in BOOKS.items()],
        "chapters": chapters_index,
    }
    dump(OUT_V2, "content-index.json", index)

    # Mirror clean Content v2 bundle to sprints/ios/GenMed/Resources/Content/
    OUT_IOS.mkdir(parents=True, exist_ok=True)
    for old in OUT_IOS.glob("content-*.json"):
        old.unlink()
    for f in OUT_V2.glob("content-*.json"):
        shutil.copy2(f, OUT_IOS / f.name)

    print(
        f"BUILT Content v2 (version {version}): {total_q} questions ({total_cs} CS, {total_cm} CM; "
        f"{ms_v2_added} multi-hop + {scaled_added} scaled added; "
        f"{dropped_verbatim} dropped by verbatim guard), {len(cutoff_drills)} table/cutoff drills, "
        f"{len(chapters_index)} chapters, {total_bytes / 1e6:.2f} MB total -> {OUT_V2}"
    )


if __name__ == "__main__":
    main()
