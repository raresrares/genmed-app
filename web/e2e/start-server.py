"""Self-contained FastAPI + Content v2 fixture server for Playwright browser E2E tests.

Creates an isolated temporary SQLite DB and realistic Content v2 bundle so E2E tests work
identically locally and in GitHub Actions (where private content-v2/ is gitignored).
"""
import atexit
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

WEB_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = WEB_DIR.parent / "backend"
PORT = int(os.environ.get("E2E_PORT", "8799"))

TMP_ROOT = Path(tempfile.mkdtemp(prefix="genmed_e2e_"))
atexit.register(lambda: shutil.rmtree(TMP_ROOT, ignore_errors=True))

CONTENT_DIR = TMP_ROOT / "content-v2"
CONTENT_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = TMP_ROOT / "e2e.db"


def write_json(name: str, payload) -> None:
    (CONTENT_DIR / name).write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def build_fixtures() -> None:
    write_json("content-index.json", {
        "format": 2,
        "version": "e2e-v2",
        "builtAt": "2026-12-24T00:00:00Z",
        "questionModel": "e2e-validator",
        "studyModel": "e2e-study",
        "erataVersion": "MS-2026",
        "books": [
            {"id": "Kumar", "title": "Kumar & Clark Medicină Clinică", "short": "Kumar", "field": "Medicină internă"},
            {"id": "Lawrence", "title": "Lawrence Chirurgie Generală", "short": "Lawrence", "field": "Chirurgie"},
        ],
        "chapters": [
            {
                "id": "c0", "book": "Kumar", "title": "Cap. 8. Sepsis și ATI",
                "pageFrom": 190, "pageTo": 215, "printedRanges": [[190, 215]],
                "questionCount": 2, "csCount": 1, "cmCount": 1, "multihopCount": 0,
                "yieldTier": "hot", "hasSummary": True, "hasAIMindmap": True,
                "conceptCount": 1, "recallCount": 1, "clozeCount": 1, "cutoffDrillCount": 1,
            },
            {
                "id": "c7", "book": "Kumar", "title": "Cap. 30. Cardiologie",
                "pageFrom": 1045, "pageTo": 1128, "printedRanges": [[1045, 1128]],
                "questionCount": 3, "csCount": 1, "cmCount": 2, "multihopCount": 1,
                "yieldTier": "hot", "hasSummary": True, "hasAIMindmap": True,
                "conceptCount": 1, "recallCount": 1, "clozeCount": 1, "cutoffDrillCount": 1,
            },
            {
                "id": "c1", "book": "Lawrence", "title": "Cap. 12. Abdomen acut",
                "pageFrom": 220, "pageTo": 260, "printedRanges": [[220, 260]],
                "questionCount": 2, "csCount": 1, "cmCount": 1, "multihopCount": 0,
                "yieldTier": "medium", "hasSummary": True, "hasAIMindmap": False,
                "conceptCount": 1, "recallCount": 1, "clozeCount": 1, "cutoffDrillCount": 0,
            },
        ],
    })

    write_json("content-questions-c0.json", [
        {
            "id": "e2e-c0-1", "kind": "single", "pattern": "recall",
            "stem": "Care este valoarea prag pentru frecvența respiratorie în scorul qSOFA?",
            "options": ["FR >= 22/min", "FR >= 16/min", "FR >= 30/min", "FR >= 12/min", "FR >= 40/min"],
            "correct": ["A"], "chapter": "c0", "page": 199, "printedPages": [199],
            "heading": "Sepsis și qSOFA", "hint": "Verifică cele 3 criterii clinice qSOFA.",
            "explanation": "qSOFA include FR >= 22/min, GCS < 15 și TAS <= 100 mmHg.",
            "optionRationales": ["Corect: criteriu qSOFA.", "Fals.", "Fals (CURB-65).", "Fals.", "Fals."],
            "conceptIds": ["c0-qsofa"],
        },
        {
            "id": "e2e-c0-2", "kind": "multi", "pattern": "numeric",
            "stem": "Care criterii intră în scorul clinic qSOFA?",
            "options": ["FR >= 22/min", "TAS <= 120 mmHg", "GCS < 15", "TAS <= 100 mmHg", "Lactat > 2 mmol/L"],
            "correct": ["A", "C", "D"], "chapter": "c0", "page": 199, "printedPages": [199],
            "heading": "Sepsis și qSOFA", "hint": "Sunt exact 3 criterii clinice simple.",
            "explanation": "qSOFA: FR >= 22/min, GCS < 15, TAS <= 100 mmHg.",
            "optionRationales": ["Corect.", "Fals: pragul e 100.", "Corect.", "Corect.", "Fals: șoc septic."],
            "conceptIds": ["c0-qsofa"],
        },
    ])

    write_json("content-questions-c7.json", [
        {
            "id": "e2e-c7-1", "kind": "single", "pattern": "negation",
            "stem": "Care afirmație NU este corectă în insuficiența cardiacă cu FEVS <= 40%?",
            "options": [
                "FEVS redusă este definită prin FEVS <= 40%",
                "Beta-blocantele se inițiază în edem pulmonar acut",
                "IECA reduc mortalitatea în HFrEF",
                "BNP ajută la excluderea diagnosticului",
                "Diureticele de ansă ameliorează congestia",
            ],
            "correct": ["B"], "chapter": "c7", "page": 1082, "printedPages": [1082],
            "heading": "Insuficiența cardiacă", "hint": "Atenție la cuvântul NU și la pacientul congestiv acut.",
            "explanation": "Beta-blocantele se pornesc doar la pacient stabil hemodinamic, fără congestie acută.",
            "optionRationales": ["Adevărat.", "Fals: contraindicate în EPA acut.", "Adevărat.", "Adevărat.", "Adevărat."],
            "conceptIds": ["c7-ic"],
        },
        {
            "id": "e2e-c7-2", "kind": "multihop", "pattern": "numeric",
            "stem": "Despre insuficiența cardiacă (IC) cu fracție de ejecție redusă sunt adevărate:",
            "options": [
                "FEVS <= 40%",
                "Necesită terapie ghidată pe clasele fundamentale",
                "FEVS trebuie să fie >= 60%",
                "Se asociază cu creșterea NT-proBNP",
                "Nu necesită monitorizare electrolitică",
            ],
            "correct": ["A", "B", "D"], "chapter": "c7", "page": 1083, "printedPages": [1083],
            "heading": "Insuficiența cardiacă", "hint": "Verifică pragul FEVS și markerii natriuretici.",
            "explanation": "HFrEF are FEVS <= 40% și NT-proBNP crescut.",
            "optionRationales": ["Corect.", "Corect.", "Fals.", "Corect.", "Fals."],
            "conceptIds": ["c7-ic"],
        },
        {
            "id": "e2e-c7-3", "kind": "multi", "pattern": "recall",
            "stem": "Modificările EKG tipice în pericardita acută includ:",
            "options": [
                "Supradenivelare ST difuză, concavă în sus",
                "Subdenivelare PR",
                "Unde Q patologice imediate",
                "Modificări limitate la un singur teritoriu",
                "Bloc complet de ramură stângă obligatoriu",
            ],
            "correct": ["A", "B"], "chapter": "c7", "page": 1095, "printedPages": [1095],
            "heading": "Pericardita acută", "hint": "Compară cu STEMI.",
            "explanation": "Pericardita acută dă supradenivelare ST difuză concavă și subdenivelare PR.",
            "optionRationales": ["Corect.", "Corect.", "Fals.", "Fals.", "Fals."],
            "conceptIds": ["c7-ic"],
        },
    ])

    write_json("content-questions-c1.json", [
        {
            "id": "e2e-c1-1", "kind": "single", "pattern": "recall",
            "stem": "Triada Charcot din colangita acută include:",
            "options": [
                "Febră cu frison, icter și durere în hipocondrul drept",
                "Hipotensiune, bradicardie și febră",
                "Hematurie, durere lombară și masă palpabilă",
                "Anemie, icter și splenomegalie",
                "Disfagie, regurgitație și scădere ponderală",
            ],
            "correct": ["A"], "chapter": "c1", "page": 235, "printedPages": [235],
            "heading": "Colangita acută", "hint": "Triada clasică a căilor biliare.",
            "explanation": "Triada Charcot: febră cu frison, icter, durere în hipocondrul drept.",
            "optionRationales": ["Corect.", "Fals.", "Fals.", "Fals.", "Fals."],
            "conceptIds": ["c1-charcot"],
        },
        {
            "id": "e2e-c1-2", "kind": "multi", "pattern": "recall",
            "stem": "Pentada Reynolds adaugă la triada Charcot:",
            "options": ["Hipotensiune arterială", "Confuzie / alterarea statusului mental", "Bradicardie", "Poliurie", "Hemoptizie"],
            "correct": ["A", "B"], "chapter": "c1", "page": 236, "printedPages": [236],
            "heading": "Colangita acută", "hint": "Două semne de sepsis sever.",
            "explanation": "Pentada Reynolds = Charcot + hipotensiune + confuzie.",
            "optionRationales": ["Corect.", "Corect.", "Fals.", "Fals.", "Fals."],
            "conceptIds": ["c1-charcot"],
        },
    ])

    write_json("content-chapter-c0.json", {
        "id": "c0",
        "summary": {"text": "Sepsisul necesită recunoaștere rapidă cu qSOFA și antibioterapie promptă.", "keyPoints": ["qSOFA: FR >= 22, GCS < 15, TAS <= 100."]},
        "sections": [{"heading": "Sepsis și qSOFA", "points": ["FR >= 22/min", "TAS <= 100 mmHg", "GCS < 15"]}],
        "concepts": [{"id": "c0-qsofa", "title": "Sepsis și qSOFA", "printedPages": [199], "cutoffs": ["FR >= 22/min", "TAS <= 100 mmHg"], "bullets": ["Scor clinic rapid la patul pacientului.", "Lactatul > 2 mmol/L intră în șocul septic."]}],
        "pageGuides": [{"pageFrom": 195, "pageTo": 202, "questionCount": 2, "highlightTips": ["Subliniază pragurile qSOFA și șoc septic."]}],
        "mindmap": {"center": "Sepsis", "generated": True, "branches": [{"title": "qSOFA", "nodes": [{"title": "3 criterii", "details": ["FR >= 22", "GCS < 15", "TAS <= 100"]}]}]},
        "recall": [{"key": "c0:qsofa", "heading": "Sepsis și qSOFA", "page": 199, "ideasGenerated": True, "ideas": ["Frecvența respiratorie >= 22/min.", "Alterarea statusului mental cu GCS < 15.", "Tensiunea arterială sistolică <= 100 mmHg."]}],
        "cloze": [{"pid": "p1", "heading": "Sepsis și qSOFA", "page": 199, "generated": True, "parts": [{"text": "Pragul de tensiune în qSOFA este TAS <= "}, {"blank": "100"}, {"text": " mmHg."}]}],
    })

    write_json("content-chapter-c7.json", {
        "id": "c7",
        "summary": {"text": "Insuficiența cardiacă (IC) se clasifică după FEVS.", "keyPoints": ["HFrEF: FEVS <= 40%.", "Beta-blocantele se pornesc la pacient stabil."]},
        "sections": [{"heading": "Insuficiența cardiacă", "points": ["FEVS <= 40% definește HFrEF."]}],
        "concepts": [{"id": "c7-ic", "title": "Insuficiența cardiacă", "printedPages": [1082, 1083], "cutoffs": ["FEVS <= 40%"], "bullets": ["Insuficiența cardiacă (IC) cu fracție redusă are FEVS <= 40%.", "Beta-blocantele se inițiază doar fără congestie acută."]}],
        "pageGuides": [{"pageFrom": 1080, "pageTo": 1086, "questionCount": 2, "highlightTips": ["Memorează pragul FEVS <= 40%."]}],
        "mindmap": {"center": "Cardiologie", "generated": True, "branches": [{"title": "IC", "nodes": [{"title": "HFrEF", "details": ["FEVS <= 40%"]}]}]},
        "recall": [{"key": "c7:ic", "heading": "Insuficiența cardiacă", "page": 1082, "ideasGenerated": True, "ideas": ["HFrEF este definită prin FEVS <= 40%.", "Beta-blocantele se inițiază la pacient stabil hemodinamic.", "NT-proBNP este util pentru diagnostic."]}],
        "cloze": [{"pid": "p2", "heading": "Insuficiența cardiacă", "page": 1082, "generated": True, "parts": [{"text": "HFrEF este definită prin FEVS <= "}, {"blank": "40%"}, {"text": "."}]}],
    })

    write_json("content-chapter-c1.json", {
        "id": "c1",
        "summary": {"text": "Colangita acută este o urgență biliară.", "keyPoints": ["Triada Charcot + hipotensiune și confuzie = pentada Reynolds."]},
        "sections": [{"heading": "Colangita acută", "points": ["Febră, icter, durere hipocondru drept."]}],
        "concepts": [{"id": "c1-charcot", "title": "Colangita acută", "printedPages": [235, 236], "cutoffs": [], "bullets": ["Triada Charcot: febră, icter, durere.", "Pentada Reynolds adaugă hipotensiune și confuzie."]}],
        "pageGuides": [{"pageFrom": 234, "pageTo": 238, "questionCount": 2, "highlightTips": ["Diferențiază Charcot de Reynolds."]}],
        "mindmap": {"center": "Abdomen acut", "generated": False, "branches": [{"title": "Colangită", "nodes": [{"title": "Charcot", "details": ["Febră, icter, durere"]}]}]},
        "recall": [{"key": "c1:charcot", "heading": "Colangita acută", "page": 235, "ideasGenerated": True, "ideas": ["Triada Charcot cuprinde febră, icter și durere în hipocondrul drept.", "Pentada Reynolds adaugă hipotensiune și confuzie."]}],
        "cloze": [{"pid": "p3", "heading": "Colangita acută", "page": 235, "generated": True, "parts": [{"text": "Triada "}, {"blank": "Charcot"}, {"text": " apare în colangita acută."}]}],
    })

    write_json("content-cutoffs.json", {
        "drills": [
            {"id": "d1", "chapter": "c0", "category": "cutoff", "printedPage": 199, "source": "Kumar · p. 199", "prompt": "Care este pragul TAS în scorul qSOFA?", "answer": "TAS <= 100 mmHg"},
            {"id": "d2", "chapter": "c7", "category": "cutoff", "printedPage": 1082, "source": "Kumar · p. 1082", "prompt": "Care este pragul FEVS pentru HFrEF?", "answer": "FEVS <= 40%"},
        ],
        "roCutoffs": {
            "scaleMax": 950,
            "passThresholdFraction": 0.6,
            "specialties": [
                {"name": "Cardiologie", "centers": {"București": 830, "Cluj": 820}},
                {"name": "Medicină internă", "centers": {"București": 720, "Cluj": 710}},
                {"name": "Medicină de familie", "centers": {"București": 600, "Cluj": 595}},
            ],
        },
    })

    write_json("content-lexicon.json", {
        "stopwords": ["si", "in", "la", "de", "cu", "este", "sunt", "prin", "pentru", "din", "sau"],
        "idf": {"frecve": 5, "respir": 5, "tensiu": 5, "arteri": 4, "sistol": 5, "status": 4, "mental": 4, "fevs": 6, "pacien": 3, "stabil": 4},
    })


def main() -> None:
    build_fixtures()
    os.environ["DATABASE_URL"] = f"sqlite:///{DB_PATH}"
    os.environ["CONTENT_DIR"] = str(CONTENT_DIR)
    os.environ["WEB_DIR"] = str(WEB_DIR)
    os.environ["RAG_DATA_DIR"] = str(TMP_ROOT / "empty_rag")
    os.environ["REDIS_URL"] = ""
    os.environ["ENV"] = "development"
    os.environ["COOKIE_SECURE"] = "false"
    os.environ["LLM_URL"] = ""
    os.environ["ENFORCE_CONTENT_PAYWALL"] = "false"

    sys.path.insert(0, str(BACKEND_DIR))
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
