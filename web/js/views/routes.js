// Every screen reachable by address (the hash part of the URL). Views receive (ctx, ...path parameters, query).
import { homeView, bookView } from "./home.js";
import { testsHub, historyView, setupView } from "./tests.js";
import { runnerView } from "./runner.js";
import { resultsView } from "./results.js";
import { studyHub, chapterHub, summaryView, companionView } from "./study.js";
import { assistantView } from "./assistant.js";
import { cutoffsView } from "./cutoffs.js";
import { mindmapView } from "./mindmap.js";
import { recallView } from "./recall.js";
import { clozeView } from "./cloze.js";
import { notesView } from "./notes.js";
import { decksView, deckView, cardStudyView } from "./flashcards.js";
import { myQuestionsView } from "./questions.js";
import { settingsView, accountView, dataView, diagnosticsView } from "./settings.js";
import { profileView } from "./profile.js";
import { upgradeView } from "./upgrade.js";
import { disclaimerView, privacyView, sourcesView } from "./legal.js";

const route = (path, tab, view) => ({ pattern: new RegExp(`^${path.replace(/:\w+/g, "([^/]+)")}$`), tab, view });

export const routes = [
  route("/", "acasa", homeView),
  route("/carte/:id", "acasa", bookView),

  route("/grile", "grile", testsHub),
  route("/setup/:mode", "grile", setupView),
  route("/test/:id", "grile", runnerView),
  route("/rezultate/:id", "grile", resultsView),
  route("/istoric", "grile", historyView),
  route("/grilele-mele", "grile", myQuestionsView),

  route("/studiu", "studiu", studyHub),
  route("/capitol/:id", "studiu", chapterHub),
  route("/rezumat/:id", "studiu", summaryView),
  route("/mindmap/:id", "studiu", mindmapView),
  route("/companion/:id", "studiu", companionView),
  route("/cifre", "studiu", cutoffsView),
  route("/recall", "studiu", recallView),
  route("/completari", "studiu", clozeView),
  route("/notite", "studiu", notesView),
  route("/asistent", "studiu", assistantView),
  route("/surse", "studiu", sourcesView),

  route("/flashcarduri", "flashcarduri", decksView),
  route("/set/:id", "flashcarduri", deckView),
  route("/repetitie", "flashcarduri", cardStudyView),

  route("/setari", "setari", settingsView),
  route("/profil", "setari", profileView),
  route("/abonament", "setari", upgradeView),
  route("/avertisment", "setari", disclaimerView),
  route("/confidentialitate", "setari", privacyView),
  route("/cont", "setari", accountView),
  route("/date", "setari", dataView),
  route("/diagnostic", "setari", diagnosticsView),
];

/** Pure route matcher (reused by app.js and directly unit-testable in Node). */
export function matchRoute(path, list = routes) {
  const [p, qs] = (path || "/").split("?");
  for (const r of list) {
    const m = r.pattern.exec(p);
    if (m) return { route: r, params: m.slice(1).map(decodeURIComponent), query: new URLSearchParams(qs ?? "") };
  }
  return null;
}
