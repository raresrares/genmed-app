"""Build the read-only content bundle of the iOS app from the same sources the web app uses.

    python3 ios/tools/build_content.py            # writes ios/genMed/Resources/Content/

Inputs (same as app/server.py): export/paragraphs.jsonl, export/synthetic_questions.jsonl,
app/data/explanations.json, app/data/study_content.json (optional).

The processing (chapter titles, section groups, recall sections, blanks, fallback mindmaps, IDF weights)
is imported from app/server.py so the web app and the iOS app always show the same content.

Outputs (all UTF-8 JSON):
    content-index.json        chapters, books, counts, content version
    content-questions.json    the question bank with explanations, evidence quotes and sources
    content-chapter-<cid>.json  paragraphs, AI summary, section points, mindmap, recall sections, blanks
    content-lexicon.json      stop words and IDF weights used by the on-device recall grader
"""
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "ios" / "GenMed" / "Resources" / "Content"
sys.path.insert(0, str(ROOT / "app"))
sys.dont_write_bytecode = True
import server  # noqa: E402

FORMAT = 1  # bump when the JSON layout changes; the app refuses content with a newer format

BOOKS = {
    "Kumar": dict(title="Kumar & Clark — Medicină clinică", short="Kumar & Clark", field="Medicină internă"),
    "Lawrence": dict(title="Lawrence — Chirurgie generală", short="Lawrence", field="Chirurgie"),
    "Sinopsis": dict(title="Sinopsis de medicină", short="Sinopsis", field="Specialități"),
}


def dump(name, obj):
    path = OUT / name
    data = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode()
    path.write_bytes(data)
    return hashlib.sha256(data).hexdigest()[:16], len(data)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("content-*.json"):
        old.unlink()
    C = server.C = server.Content()
    study = C.study or {}

    questions = []
    for q in C.qs.values():
        if len(q["options"]) != 5 or not 1 <= len(q["correct"]) <= 4:
            raise SystemExit(f"malformed question {q['qid']}")
        questions.append(dict(id=q["qid"], stem=q["question"], options=q["options"], correct=q["correct"],
                              pid=q["pid"], chapter=q["cid"], page=q["page"], heading=q["heading"],
                              explanation=q["explanation"], evidence=q["evidence"]))
    digests = {}
    digests["questions"], size_q = dump("content-questions.json", questions)

    chapters = []
    total = size_q
    for cid, ch in C.chapters.items():
        qn = {}
        for x in ch["qids"]:
            qn[C.qs[x]["pid"]] = qn.get(C.qs[x]["pid"], 0) + 1
        paras = [dict(pid=p, page=C.paras[p]["page"], heading=C.paras[p]["heading"], text=C.paras[p]["text"],
                      questions=qn.get(p, 0)) for p in ch["pids"]]
        s = study.get("chapters", {}).get(cid, {})
        summary = None
        if s.get("summary"):
            summary = dict(text=s["summary"]["rezumat"], keyPoints=s["summary"]["puncte_cheie"])
        mm = s.get("mindmap") or server.fallback_mindmap(cid)
        mindmap = dict(center=mm["centru"], generated=bool(s.get("mindmap")),
                       branches=[dict(title=b["titlu"], nodes=[dict(title=n["titlu"], details=n.get("detalii", []))
                                                              for n in b["noduri"]]) for b in mm["ramuri"]])
        recall = []
        for key in server.recall_items(cid):
            it = server.recall_item(key)
            recall.append(dict(key=key, heading=it["heading"], page=it["page"], pids=it["pids"], ideas=it["ideas"],
                               ideasGenerated=it["ideas_generated"]))
        cloze = []
        for p in ch["pids"]:
            if p.endswith("#0"):
                continue
            for c in server.cloze_for(p):
                cloze.append(dict(pid=p, page=c["page"], heading=c["heading"], generated=c["generated"],
                                  parts=[dict(text=x["t"]) if "t" in x else dict(blank=x["blank"]) for x in c["parts"]]))
        body = dict(id=cid, paragraphs=paras, summary=summary,
                    sections=[dict(heading=h["heading"], points=h["points"]) for h in study.get("headings", {}).get(cid, [])],
                    mindmap=mindmap, recall=recall, cloze=cloze)
        digests[cid], size = dump(f"content-chapter-{cid}.json", body)
        total += size
        chapters.append(dict(id=cid, book=ch["book"], title=ch["chapter"], pageFrom=ch["pages"][0], pageTo=ch["pages"][1],
                             questionCount=len(ch["qids"]), paragraphCount=len(ch["pids"]), hasSummary=summary is not None,
                             hasAIMindmap=mindmap["generated"], recallCount=len(recall), clozeCount=len(cloze)))

    lexicon = dict(stopwords=sorted(server.STOP_F), idf={k: round(v, 3) for k, v in C.idf.items()})
    digests["lexicon"], size = dump("content-lexicon.json", lexicon)
    total += size

    version = hashlib.sha256(json.dumps(digests, sort_keys=True).encode()).hexdigest()[:12]
    index = dict(format=FORMAT, version=version,
                 builtAt=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                 studyModel=study.get("model"),
                 questionModel="Qwen3.8-27B (generator), MedGemma-27B (validation judge)",
                 books=[dict(id=k, **v) for k, v in BOOKS.items()], chapters=chapters)
    dump("content-index.json", index)
    print(f"{len(questions)} questions, {len(chapters)} chapters, {total / 1e6:.1f} MB -> {OUT} (version {version})")


if __name__ == "__main__":
    main()
