#!/usr/bin/env python3
"""Extract exact printed textbook page numbers for every page of all 39 chapter PDFs
in /Users/rares/main/docs/Cărți rezi pe capitole/ and dump tematica-rezidentiat-nov-2026.pdf.

Outputs (in sprints/factory/):
  - book_page_map.json  mapping "Book/filename" -> {"pdf_pages": N, "pages": {"1": printed, ...}, "ranges": [[a,b], ...]}
  - tematica_2026.txt   extracted official syllabus text for verification
"""
import json
import re
import subprocess
import unicodedata
from pathlib import Path

DOCS = Path("/Users/rares/main/docs")
OUT_DIR = Path(__file__).resolve().parent
PDFTOTEXT = "/opt/homebrew/bin/pdftotext"
PDFINFO = "/opt/homebrew/bin/pdfinfo"

# Expected printed page bounds per book (sanity guard against stray numbers in body text)
BOOK_BOUNDS = {
    "Kumar": (140, 1500),
    "Lawrence": (1, 900),
    "Sinopsis": (1, 500),
}


def find_chapters_dir() -> Path:
    for p in DOCS.iterdir():
        if p.is_dir() and "rezi" in unicodedata.normalize("NFKD", p.name.lower()):
            return p
    raise SystemExit("Could not find 'Cărți rezi pe capitole' folder in /Users/rares/main/docs")


def pdf_page_count(pdf: Path) -> int:
    out = subprocess.check_output([PDFINFO, str(pdf)], text=True, errors="replace")
    m = re.search(r"^Pages:\s+(\d+)", out, re.M)
    return int(m.group(1)) if m else 0


def extract_all_pages_text(pdf: Path) -> list[str]:
    raw = subprocess.check_output([PDFTOTEXT, "-layout", str(pdf), "-"], text=True, errors="replace")
    pages = raw.split("\x0c")
    if pages and not pages[-1].strip():
        pages.pop()
    return pages


def candidates_from_page(text: str, lo: int, hi: int) -> list[tuple[int, int]]:
    """Return [(priority, page_num)] from top/bottom lines of a page. Lower priority = stronger signal."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return []
    out = []
    # Top 3 lines and bottom 4 lines are where printed page numbers live
    edges = [(0, lines[0])] if len(lines) >= 1 else []
    edges += [(1, ln) for ln in lines[1:3]]
    edges += [(0, lines[-1])] if len(lines) >= 2 else []
    edges += [(1, ln) for ln in lines[-4:-1]]

    for prio, ln in edges:
        # Standalone number on header/footer line
        m = re.fullmatch(r"[\W_]*(\d{1,4})[\W_]*", ln)
        if m:
            v = int(m.group(1))
            if lo <= v <= hi:
                out.append((prio, v))
            continue
        # Leading or trailing number separated by multiple spaces (running header/footer)
        for rx in (r"^(\d{1,4})(?:\s{2,}|\s+[A-ZĂÂÎȘȚ])", r"(?:\s{2,}|\s)(\d{1,4})$"):
            m = re.search(rx, ln)
            if m:
                v = int(m.group(1))
                if lo <= v <= hi:
                    out.append((prio + 1, v))
    return out


def solve_monotonic_sequence(cand_lists: list[list[tuple[int, int]]], book: str) -> list[int | None]:
    """Find the most consistent increasing printed page sequence across the PDF.
    Handles non-contiguous subchapter jumps (e.g., p. 336 -> p. 351 in Hematologie)
    while rejecting stray OCR numbers."""
    n = len(cand_lists)
    # Build per-page unique candidate values with best priority
    opts = []
    for cl in cand_lists:
        best = {}
        for pr, v in cl:
            if v not in best or pr < best[v]:
                best[v] = pr
        opts.append(sorted(best.items()))  # [(val, prio)]

    # Dynamic programming over (page_idx, value):
    # Reward step == +1 strongly; allow small forward jumps (+2..+40 for skipped subchapters in same chapter)
    # Penalize skipping a page without a match
    dp: list[dict[int, tuple[float, int | None, int | None]]] = [{} for _ in range(n)]
    # dp[i][val] = (score, prev_i, prev_val)
    for i in range(n):
        for v, pr in opts[i]:
            base = 2.0 - 0.3 * pr
            best_sc = base
            best_prev = (None, None)
            # Look back up to 6 pages (handles blank/full-figure pages without OCR page numbers)
            for j in range(max(0, i - 6), i):
                gap = i - j
                for pv, (psc, _, _) in dp[j].items():
                    dv = v - pv
                    if dv == gap:
                        sc = psc + base + 6.0  # exact +1 per page!
                    elif gap < dv <= gap + 45:
                        sc = psc + base + 1.5 - 0.02 * (dv - gap)  # valid subchapter jump
                    elif dv == 0 and gap == 1:
                        continue  # same page number twice unlikely
                    else:
                        continue
                    if sc > best_sc:
                        best_sc = sc
                        best_prev = (j, pv)
            dp[i][v] = (best_sc, best_prev[0], best_prev[1])

    # Pick highest-scoring endpoint across all pages
    best_end = (-1e9, None, None)
    for i in range(n):
        for v, (sc, _, _) in dp[i].items():
            if sc > best_end[0]:
                best_end = (sc, i, v)

    anchors: dict[int, int] = {}
    _, ci, cv = best_end
    while ci is not None and cv is not None:
        anchors[ci] = cv
        _, ci, cv = dp[ci][cv]

    # Interpolate/extrapolate missing pages from anchors
    res: list[int | None] = [None] * n
    if not anchors:
        return res
    sorted_idx = sorted(anchors)
    for idx in sorted_idx:
        res[idx] = anchors[idx]
    # Extrapolate backward from first anchor
    first = sorted_idx[0]
    for i in range(first - 1, -1, -1):
        res[i] = max(1, anchors[first] - (first - i))
    # Interpolate between anchors
    for a, b in zip(sorted_idx, sorted_idx[1:]):
        va, vb = anchors[a], anchors[b]
        for i in range(a + 1, b):
            if vb - va == b - a:
                res[i] = va + (i - a)
            else:
                res[i] = va + round((vb - va) * (i - a) / (b - a))
    # Extrapolate forward from last anchor
    last = sorted_idx[-1]
    for i in range(last + 1, n):
        res[i] = anchors[last] + (i - last)
    return res


def compress_ranges(pages: list[int | None]) -> list[list[int]]:
    vals = [p for p in pages if p is not None]
    if not vals:
        return []
    ranges = [[vals[0], vals[0]]]
    for v in vals[1:]:
        if v <= ranges[-1][1] + 1:
            ranges[-1][1] = max(ranges[-1][1], v)
        else:
            ranges.append([v, v])
    return ranges


def main():
    # 1. Extract tematica-rezidentiat-nov-2026.pdf
    tematica_pdf = DOCS / "tematica-rezidentiat-nov-2026.pdf"
    if tematica_pdf.exists():
        txt = subprocess.check_output([PDFTOTEXT, "-layout", str(tematica_pdf), "-"], text=True, errors="replace")
        (OUT_DIR / "tematica_2026.txt").write_text(txt, encoding="utf-8")
        print(f"Extracted tematica_2026.txt ({len(txt)} chars)")

    # 2. Extract printed page maps for all 39 chapter PDFs
    chap_root = find_chapters_dir()
    mapping = {}
    for book in ("Kumar", "Lawrence", "Sinopsis"):
        bdir = chap_root / book
        lo, hi = BOOK_BOUNDS[book]
        for pdf in sorted(bdir.glob("*.pdf")):
            pages_txt = extract_all_pages_text(pdf)
            cands = [candidates_from_page(t, lo, hi) for t in pages_txt]
            solved = solve_monotonic_sequence(cands, book)
            ranges = compress_ranges(solved)
            key = f"{book}/{pdf.name}"
            mapping[key] = {
                "book": book,
                "file": pdf.name,
                "pdf_pages": len(pages_txt),
                "ranges": ranges,
                "pages": {str(i + 1): p for i, p in enumerate(solved)},
            }
            print(f"{key:45s} pdf=1..{len(pages_txt):2d}  printed={ranges}")

    out_path = OUT_DIR / "book_page_map.json"
    out_path.write_text(json.dumps(mapping, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nWrote {len(mapping)} chapter page maps -> {out_path}")


if __name__ == "__main__":
    main()
