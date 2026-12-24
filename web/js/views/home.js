// Dashboard and per-book chapter lists. Simplified 3-tab Home layout (Azi · Manuale · Progres) to eliminate overwhelm.
import { h, clear, surface, meter, statTile, pill, segmented, tipCard } from "../ui.js";
import { icon } from "../icons.js";
import { wrongStates, isMastered, isDue, streak, count, percent, formatNumber, relative, mistakeDNA, examCountdown, dailyGoalProgress, DEFAULT_DAILY_GOAL } from "../domain.js";

let homeTab = "azi"; // "azi" | "manuale" | "progres"

/** Aggregated progress (same rules as ProgressStats.swift). */
export function progressStats(ctx, now = Date.now()) {
  const { data } = ctx;
  const history = data.answerHistory();
  const last = new Map();
  for (const a of history) last.set(a.qid, a.exact);
  const records = ctx.records([...last.keys()]);
  const perChapter = new Map();
  for (const [qid, ok] of last) {
    const ch = records.get(qid)?.chapterID;
    if (!ch) continue;
    const p = perChapter.get(ch) ?? { seen: 0, right: 0 };
    p.seen++; if (ok) p.right++;
    perChapter.set(ch, p);
  }
  const states = [...wrongStates(history).values()];
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  return {
    totalAnswers: history.length,
    exactAnswers: history.filter((a) => a.exact).length,
    distinct: last.size,
    perChapter,
    wrongTracked: states.filter((s) => !isMastered(s)).length,
    wrongDue: states.filter((s) => isDue(s, now) && ctx.record(s.qid)).length,
    answeredToday: history.filter((a) => a.at >= today.getTime()).length,
    cardsDue: data.all("cards").filter((c) => c.due <= now).length,
    streak: streak(data.all("events").map((e) => e.at), now),
  };
}

function greeting() {
  const hr = new Date().getHours();
  return hr >= 5 && hr < 12 ? "Bună dimineața" : hr >= 12 && hr < 18 ? "Bună ziua" : "Bună seara";
}

export function homeView(ctx) {
  const { content, data, community } = ctx;
  const s = progressStats(ctx);
  const unfinished = data.all("tests").filter((t) => t.finishedAt == null).sort((a, b) => b.createdAt - a.createdAt)[0];
  const countdown = examCountdown();
  const goal = dailyGoalProgress(s.answeredToday, data.kv("study.dailyGoal", DEFAULT_DAILY_GOAL));
  const isFree = !community?.entitlement?.tier || community.entitlement.tier === "free";

  const header = h("div", { class: "row", style: { alignItems: "center" } },
    h("div", { style: { flex: "1" } },
      h("div", { class: "headline", style: { fontSize: "22px", fontWeight: "700" }, text: greeting() }),
      h("div", { class: "footnote", style: { fontSize: "15px" }, text: s.answeredToday > 0 ? `Azi: ${count(s.answeredToday, "grilă rezolvată", "grile rezolvate")}` : "Gata de o sesiune scurtă?" })),
    h("div", { role: "img", "aria-label": `Serie de studiu: ${s.streak} zile consecutive`,
      style: { textAlign: "center", padding: "8px 12px", borderRadius: "12px", background: "color-mix(in srgb, var(--terracotta) 10%, transparent)" } },
      h("div", { style: { color: "var(--terracotta)" } }, icon("flame", 22)),
      h("div", { style: { font: "700 18px var(--rounded)" }, text: String(s.streak) }),
      h("div", { class: "caption", text: s.streak === 1 ? "zi" : "zile" })));

  const examCard = surface({ class: "stack", style: { gap: "8px" }, "data-testid": "home-countdown" },
    h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap", alignItems: "center" } },
      pill(`${countdown.daysLeft} zile până la Rezidențiat`, { tint: "var(--terracotta)" }),
      h("span", { class: "spacer" }),
      isFree ? h("a", { href: "#/abonament", class: "pill", style: { color: "var(--accent)", background: "color-mix(in srgb, var(--accent) 12%, transparent)" }, text: "genMed Pro →" }) : pill("genMed Pro ✓", { tint: "var(--success)" })),
    h("div", { class: "row", style: { alignItems: "baseline" } },
      h("div", { class: "footnote", style: { flex: "1" }, text: goal.reached ? `Obiectiv atins (${goal.answered}/${goal.target} grile) ✓` : `Obiectiv azi: ${goal.answered} / ${goal.target} grile` }),
      h("a", { href: "#/setari", class: "caption", text: "Schimbă" })),
    meter(goal.fraction));

  // Single clear primary action so the student always knows where to start
  const primaryCTA = unfinished
    ? h("a", { href: `#/test/${unfinished.id}`, class: "surface row", style: { color: "var(--text)", gap: "12px", borderColor: "var(--accent)" } },
        h("span", { style: { color: "var(--accent)" } }, icon("play", 32)),
        h("div", { style: { flex: "1" } },
          h("div", { class: "headline", text: `Continuă: ${unfinished.title}` }),
          h("div", { class: "footnote", text: `${data.answersOf(unfinished.id).length} din ${unfinished.items.length} · ${relative(unfinished.createdAt)}` }),
          h("div", { style: { marginTop: "6px" } }, meter(data.answersOf(unfinished.id).length / Math.max(1, unfinished.items.length)))))
    : s.wrongDue > 0
      ? h("a", { href: "#/setup/wrong", class: "btn primary", text: `Reia ${count(s.wrongDue, "grilă greșită", "grile greșite")} azi` })
      : h("a", { href: "#/setup/practice", class: "btn primary", text: "Începe un antrenament rapid" });

  const quick = (href, title, subtitle, iconName, badge = false) => h("a", { href, class: "surface tight" },
    h("div", { class: "quick-tile" },
      h("div", { class: "row" }, h("span", { style: { color: "var(--accent)" } }, icon(iconName, 22)), h("span", { class: "spacer" }), badge ? h("span", { class: "dot", "aria-hidden": "true" }) : null),
      h("h3", { text: title }), h("p", { text: subtitle })));

  const panel = h("div", { class: "stack" });
  const tabsWrap = h("div");

  function drawPanel() {
    clear(tabsWrap);
    tabsWrap.appendChild(
      segmented(
        [{ value: "azi", label: "Azi" }, { value: "manuale", label: "Manuale" }, { value: "progres", label: "Progres" }],
        homeTab,
        (v) => { homeTab = v; drawPanel(); },
        "Secțiuni Acasă",
      ),
    );
    clear(panel);

    if (homeTab === "azi") {
      panel.append(
        h("div", { class: "grid quick2" },
          quick("#/setup/practice", "Antrenament", "Alegi capitolele și exersezi pe loc", "bolt"),
          quick("#/setup/exam", "Simulare", "Test cronometrat în format oficial", "timer"),
          quick("#/setup/pages", "Cu cartea", "Grile strict pe paginile citite", "pages"),
          quick("#/asistent", "UAsk AI", "Întreabă sau caută în manuale", "sparkles")),
        tipCard(),
      );
    } else if (homeTab === "manuale") {
      for (const b of content.books) {
        const chs = content.chaptersInBook(b.id);
        const total = chs.reduce((t, c) => t + c.questionCount, 0);
        const seen = chs.reduce((t, c) => t + (s.perChapter.get(c.id)?.seen ?? 0), 0);
        panel.append(
          h("a", { href: `#/carte/${b.id}`, class: "surface", style: { color: "var(--text)" }, "aria-label": `${b.field}: ${seen} din ${total} grile rezolvate` },
            h("div", { class: "row" },
              h("div", { style: { flex: "1" } }, h("div", { class: "headline", text: b.field }),
                h("div", { class: "footnote", text: `${b.short} · ${chs.length} capitole · ${formatNumber(total)} grile` })),
              h("span", { style: { color: "var(--accent)", font: "600 15px var(--rounded)" }, text: percent(seen, total) })),
            h("div", { style: { marginTop: "8px" } }, meter(seen / Math.max(1, total)))),
        );
      }
    } else {
      const allAnswers = data.all("answers");
      const dna = mistakeDNA(allAnswers, ctx.records([...new Set(allAnswers.map((a) => a.qid))]));
      panel.append(
        h("div", { class: "grid stats" },
          statTile(formatNumber(s.distinct), `rezolvate din ${formatNumber(content.questions.size)} (${percent(s.distinct, content.questions.size)})`, "checkCircle"),
          statTile(percent(s.exactAnswers, s.totalAnswers), "complet corecte", "seal"),
          statTile(String(s.wrongTracked), "greșite de reluat", "redo", "var(--terracotta)"),
          statTile(String(s.cardsDue), "flashcarduri azi", "cards")),
        dna.wrongTotal >= 3
          ? surface({ class: "stack", style: { gap: "8px" } },
              h("div", { class: "headline", text: "ADN-ul greșelilor tale" }),
              h("div", { class: "dna-bar" },
                dna.cmOver ? pill(`Prea multe variante CM: ${dna.cmOver}`, { tint: "var(--terracotta)" }) : null,
                dna.cmUnder ? pill(`Prea puține variante CM: ${dna.cmUnder}`, { tint: "var(--terracotta)" }) : null,
                dna.negation ? pill(`Capcane negație: ${dna.negation}`, { tint: "var(--danger)" }) : null,
                dna.numeric ? pill(`Praguri/cifre: ${dna.numeric}`, { tint: "var(--accent)" }) : null),
              dna.topWeakChapters.length ? h("div", { class: "footnote", text: "Merită recapitulate: " +
                dna.topWeakChapters.map((w) => `${content.chapterInfo(w.chapterID)?.title ?? w.chapterID} (-${w.lostPoints}p)`).join(" · ") }) : null)
          : surface({}, h("div", { class: "footnote", text: "ADN-ul greșelilor apare automat după ce rezolvi câteva grile și identificăm tiparele unde pierzi puncte." })),
      );
    }
  }

  drawPanel();
  return {
    title: "genMed", large: true, tab: "acasa",
    el: h("div", { class: "stack" }, header, examCard, primaryCTA, tabsWrap, panel),
  };
}

export function chapterRow(ch, progress, locked = false) {
  return h("div", { class: "grow" },
    h("div", { class: "row", style: { gap: "6px" } },
      h("span", { style: { fontWeight: "500" }, text: ch.title }),
      locked ? pill("Pro", { tint: "var(--terracotta)" }) : null),
    h("div", { class: "footnote" }, `${ch.questionCount} grile`,
      progress?.seen ? ` · ${progress.seen} făcute, ${Math.round((100 * progress.right) / progress.seen)}% corecte` : "",
      ch.hasSummary ? " · " : "", ch.hasSummary ? pill("Sinteză", { tint: "var(--text-2)" }) : null),
    progress?.seen ? h("div", { style: { marginTop: "6px" } }, meter(progress.seen / Math.max(1, ch.questionCount))) : null);
}

export function bookView(ctx, bookID) {
  const b = ctx.content.book(bookID);
  const s = progressStats(ctx);
  return {
    title: b?.field ?? "Manual", large: true, tab: "acasa",
    el: h("div", { class: "group" }, ctx.content.chaptersInBook(bookID).map((ch) =>
      h("a", { href: `#/capitol/${ch.id}`, class: "cell" }, chapterRow(ch, s.perChapter.get(ch.id), ctx.content.isChapterLocked?.(ch.id) ?? false), h("span", { class: "chev" }, icon("chevronRight", 16))))),
  };
}

export { surface };
