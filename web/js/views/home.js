// Dashboard and per-book chapter lists. Mirrors Features/Home/*.swift.
import { h, surface, sectionTitle, meter, statTile, pill } from "../ui.js";
import { icon } from "../icons.js";
import { wrongStates, isMastered, isDue, streak, count, percent, formatNumber, relative, mistakeDNA } from "../domain.js";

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
  const { content, data } = ctx;
  const s = progressStats(ctx);
  const unfinished = data.all("tests").filter((t) => t.finishedAt == null).sort((a, b) => b.createdAt - a.createdAt)[0];

  const header = h("div", { class: "row", style: { alignItems: "center" } },
    h("div", { style: { flex: "1" } },
      h("div", { class: "headline", style: { fontSize: "22px", fontWeight: "700" }, text: greeting() }),
      h("div", { class: "footnote", style: { fontSize: "15px" }, text: s.answeredToday > 0 ? `Azi: ${count(s.answeredToday, "grilă rezolvată", "grile rezolvate")}` : "Nicio grilă rezolvată azi încă" })),
    h("div", { role: "img", "aria-label": `Serie de studiu: ${s.streak} zile consecutive`,
      style: { textAlign: "center", padding: "10px", borderRadius: "12px", background: "color-mix(in srgb, var(--terracotta) 10%, transparent)" } },
      h("div", { style: { color: "var(--terracotta)" } }, icon("flame", 26)),
      h("div", { style: { font: "700 20px var(--rounded)" }, text: String(s.streak) }),
      h("div", { class: "caption", text: s.streak === 1 ? "zi" : "zile" })));

  const resume = unfinished ? h("a", { href: `#/test/${unfinished.id}`, class: "surface row", style: { color: "var(--text)", gap: "12px" } },
    h("span", { style: { color: "var(--accent)" } }, icon("play", 34)),
    h("div", { style: { flex: "1" } },
      h("div", { class: "headline", text: `Continuă: ${unfinished.title}` }),
      h("div", { class: "footnote", text: `${data.answersOf(unfinished.id).length} din ${unfinished.items.length} răspunsuri · ${relative(unfinished.createdAt)}` }),
      h("div", { style: { marginTop: "6px" } }, meter(data.answersOf(unfinished.id).length / Math.max(1, unfinished.items.length))))) : null;

  const quick = (href, title, subtitle, iconName, badge = false) => h("a", { href, class: "surface tight" },
    h("div", { class: "quick-tile" },
      h("div", { class: "row" }, h("span", { style: { color: "var(--accent)" } }, icon(iconName, 22)), h("span", { class: "spacer" }), badge ? h("span", { class: "dot", "aria-hidden": "true" }) : null),
      h("h3", { text: title }), h("p", { text: subtitle })));

  const quickGrid = h("div", { class: "grid quick" },
    quick("#/setup/exam", "Simulare 950p", "50 CS + 150 CM, 4 ore", "timer"),
    quick("#/setup/wrong", "Grile de reluat", s.wrongDue > 0 ? `${s.wrongDue} de reluat azi` : "Nimic de reluat azi", "redo", s.wrongDue > 0),
    quick("#/setup/practice", "Antrenament", "Corectură + UAsk AI", "bolt"),
    quick("#/setup/pages", "Cu cartea", "Grile strict pe pagini reale", "pages"),
    quick("#/cifre", "Cifre & Tabele", "Praguri, doze și scoruri", "bolt"),
    quick("#/recall", "Active recall", "Scrie din memorie", "brain"),
    quick("#/asistent", "UAsk AI", "Citări pe pagină din manuale", "sparkles"),
    quick("#/repetitie", "Flashcarduri", s.cardsDue > 0 ? `${count(s.cardsDue, "card", "carduri")} de repetat` : "Niciun card scadent", "cards", s.cardsDue > 0));

  const allAnswers = data.all("answers");
  const dna = mistakeDNA(allAnswers, ctx.records([...new Set(allAnswers.map((a) => a.qid))]));
  const dnaCard = dna.wrongTotal >= 3 ? surface({ class: "stack", style: { gap: "8px" } },
    h("div", { class: "headline", text: "ADN-ul greșelilor tale" }),
    h("div", { class: "dna-bar" },
      dna.cmOver ? pill(`Over-selection CM: ${dna.cmOver}`, { tint: "var(--terracotta)" }) : null,
      dna.cmUnder ? pill(`Under-selection CM: ${dna.cmUnder}`, { tint: "var(--terracotta)" }) : null,
      dna.negation ? pill(`Capcane negație: ${dna.negation}`, { tint: "var(--danger)" }) : null,
      dna.numeric ? pill(`Praguri/cifre: ${dna.numeric}`, { tint: "var(--accent)" }) : null),
    dna.topWeakChapters.length ? h("div", { class: "footnote", text: "Top ROI de recapitulat: " +
      dna.topWeakChapters.map((w) => `${content.chapterInfo(w.chapterID)?.title ?? w.chapterID} (-${w.lostPoints}p)`).join(" · ") }) : null) : null;

  const specialties = content.books.map((b) => {
    const chs = content.chaptersInBook(b.id);
    const total = chs.reduce((t, c) => t + c.questionCount, 0);
    const seen = chs.reduce((t, c) => t + (s.perChapter.get(c.id)?.seen ?? 0), 0);
    return h("a", { href: `#/carte/${b.id}`, class: "surface", style: { color: "var(--text)" }, "aria-label": `${b.field}: ${seen} din ${total} grile rezolvate` },
      h("div", { class: "row" },
        h("div", { style: { flex: "1" } }, h("div", { class: "headline", text: b.field }),
          h("div", { class: "footnote", text: `${b.short} · ${chs.length} capitole · ${formatNumber(total)} grile` })),
        h("span", { style: { color: "var(--accent)", font: "600 15px var(--rounded)" }, text: percent(seen, total) })),
      h("div", { style: { marginTop: "8px" } }, meter(seen / Math.max(1, total))));
  });

  const stats = h("div", { class: "grid stats" },
    statTile(formatNumber(s.distinct), `grile rezolvate din ${formatNumber(content.questions.size)} (${percent(s.distinct, content.questions.size)})`, "checkCircle"),
    statTile(percent(s.exactAnswers, s.totalAnswers), "răspunsuri complet corecte", "seal"),
    statTile(String(s.wrongTracked), "grile greșite în repetare", "redo", "var(--terracotta)"),
    statTile(String(s.cardsDue), "flashcarduri de repetat azi", "cards"));

  return {
    title: "genMed", large: true, tab: "acasa",
    el: h("div", { class: "stack" }, header, resume, sectionTitle("Începe"), quickGrid, dnaCard, sectionTitle("Specialități"), ...specialties,
      sectionTitle("Progres"), stats),
  };
}

export function chapterRow(ch, progress) {
  return h("div", { class: "grow" },
    h("div", { style: { fontWeight: "500" }, text: ch.title }),
    h("div", { class: "footnote" }, `${ch.questionCount} grile`,
      progress?.seen ? ` · ${progress.seen} rezolvate, ${Math.round((100 * progress.right) / progress.seen)}% corecte` : "",
      ch.hasSummary ? " · " : "", ch.hasSummary ? pill("AI", { iconName: "sparkles", tint: "var(--text-2)", label: "are rezumat" }) : null),
    progress?.seen ? h("div", { style: { marginTop: "6px" } }, meter(progress.seen / Math.max(1, ch.questionCount))) : null);
}

export function bookView(ctx, bookID) {
  const b = ctx.content.book(bookID);
  const s = progressStats(ctx);
  return {
    title: b?.field ?? "Carte", large: true, tab: "acasa",
    el: h("div", { class: "group" }, ctx.content.chaptersInBook(bookID).map((ch) =>
      h("a", { href: `#/capitol/${ch.id}`, class: "cell" }, chapterRow(ch, s.perChapter.get(ch.id)), h("span", { class: "chev" }, icon("chevronRight", 16))))),
  };
}

export { surface };
