// Grile tab: clean sub-tabs (Test nou · Istoric · Grile proprii) + simplified Test Setup with direct number input & presets.
import { h, clear, featureTile, surface, pill, group, cell, toggleCell, numberCell, selectCell, segmented, button, sheet, emptyState, haptic, dialog } from "../ui.js";
import { icon } from "../icons.js";
import { buildTest, dueQueue, wrongStates, isMastered, examTimeLimit, duration, shortDate, count, TestBuildError } from "../domain.js";
import { uuid } from "../db.js";
import { readProfile } from "./profile.js";

export const MODES = {
  exam: { title: "Simulare examen", icon: "timer" },
  practice: { title: "Antrenament", icon: "bolt" },
  wrong: { title: "Grile greșite", icon: "redo" },
  pages: { title: "Test pe pagini", icon: "pages" },
  community: { title: "Grile din comunitate", icon: "people" },
};

let hubTab = "nou"; // "nou" | "istoric" | "proprii"

// ---------------------------------------------------------------- pool and creation

export function poolIds(ctx, c, { includeNotDue = false, now = Date.now() } = {}) {
  const { content, data } = ctx;
  const inScope = (ch) => !c.chapterIDs.length || (ch != null && c.chapterIDs.includes(ch));
  if (c.mode === "pages") {
    const ch = c.chapterIDs[0];
    if (!ch) return [];
    const to = Math.max(c.pageFrom, c.pageTo);
    return (content.byChapter.get(ch) ?? []).filter((id) => { const p = content.questions.get(id)?.page; return p >= c.pageFrom && p <= to; });
  }
  if (c.mode === "wrong") {
    const history = data.answerHistory();
    const candidates = includeNotDue ? [...wrongStates(history).values()].filter((s) => !isMastered(s)).map((s) => s.qid) : dueQueue(history, now);
    return candidates.filter((id) => { const r = ctx.record(id); return r && inScope(r.chapterID); });
  }
  if (c.mode === "community") {
    return data.all("community").filter((q) => inScope(q.chapterID)).map((q) => `c-${q.remoteID}`);
  }
  let pool = [];
  if (c.includeBank) for (const ch of c.chapterIDs.length ? c.chapterIDs : content.chapters.map((x) => x.id)) pool.push(...(content.byChapter.get(ch) ?? []));
  if (c.includeMine) pool.push(...data.all("questions").filter((q) => !q.pendingDeletion && inScope(q.chapterID)).map((q) => `u-${q.id}`));
  if (c.includeCommunity) pool.push(...data.all("community").filter((q) => inScope(q.chapterID)).map((q) => `c-${q.remoteID}`));
  if (c.unseenOnly) {
    const seen = new Set(data.all("answers").map((a) => a.qid));
    pool = pool.filter((id) => !seen.has(id));
  }
  return pool;
}

/** Builds and saves a test; returns its id. */
export async function createTest(ctx, config, { title = null, pool = null } = {}) {
  const ids = pool ?? poolIds(ctx, config);
  const built = buildTest(config, ids, ctx.records(ids), (id) => ctx.content.chapterOrder(id));
  const test = { id: uuid(), title: title ?? MODES[config.mode].title, mode: config.mode, createdAt: Date.now(), finishedAt: null,
                 live: config.live, timeLimit: built.timeLimit, items: built.items, flagged: [], currentIndex: 0,
                 score: null, maxScore: null, exactCount: null };
  await ctx.data.put("tests", test);
  return test.id;
}

export function defaultConfig(mode, chapter) {
  const c = { mode, chapterIDs: chapter ? [chapter] : [], count: 200, includeBank: true, includeMine: false, includeCommunity: false,
              unseenOnly: false, shuffleQuestions: true, shuffleOptions: true, live: false, timeLimit: undefined, pageFrom: 1, pageTo: 10 };
  if (mode === "exam") Object.assign(c, { count: 200, live: false, shuffleQuestions: false });
  if (mode === "practice") Object.assign(c, { count: 20, live: true });
  if (mode === "wrong") Object.assign(c, { count: 50, live: true });
  if (mode === "pages") Object.assign(c, { count: 999, live: true });
  if (mode === "community") Object.assign(c, { count: 20, live: true, includeBank: false, includeCommunity: true });
  return c;
}

// ---------------------------------------------------------------- hub and history

export function historyRow(ctx, t) {
  const pct = t.maxScore > 0 ? `${Math.round((100 * t.score) / t.maxScore)}%` : null;
  return h("a", { href: t.finishedAt != null ? `#/rezultate/${t.id}` : `#/test/${t.id}`, class: "surface tight row", style: { color: "var(--text)", gap: "12px" } },
    h("span", { style: { color: "var(--accent)" } }, icon(MODES[t.mode]?.icon ?? "checklist", 20)),
    h("div", { style: { flex: "1" } }, h("div", { class: "headline", text: t.title }),
      h("div", { class: "footnote", text: `${count(t.items.length, "grilă", "grile")} · ${shortDate(t.createdAt)}` })),
    pct ? h("span", { class: "headline", text: pct }) : pill("În curs", { tint: "var(--terracotta)" }));
}

export function testsHub(ctx) {
  const { data } = ctx;
  const tests = data.all("tests").sort((a, b) => b.createdAt - a.createdAt);
  const myCount = data.all("questions").filter((q) => !q.pendingDeletion).length;
  const due = dueQueue(data.answerHistory(), Date.now()).filter((id) => ctx.record(id)).length;

  const tabsWrap = h("div");
  const panel = h("div", { class: "stack" });

  function draw() {
    clear(tabsWrap);
    tabsWrap.appendChild(
      segmented(
        [
          { value: "nou", label: "Test nou" },
          { value: "istoric", label: tests.length ? `Istoric (${tests.length})` : "Istoric" },
          { value: "proprii", label: myCount ? `Proprii (${myCount})` : "Proprii" },
        ],
        hubTab,
        (v) => { hubTab = v; draw(); },
        "Secțiuni Grile",
      ),
    );
    clear(panel);

    if (hubTab === "nou") {
      panel.append(
        featureTile("#/setup/practice", "Antrenament", "Vezi răspunsul și explicația după fiecare grilă.", "bolt"),
        featureTile("#/setup/exam", "Simulare examen", "200 grile, 4 ore, punctaj ca la Rezidențiat.", "timer"),
        featureTile("#/setup/wrong", "Repetă greșelile", "Reiei grilele greșite la 1, 3 și 7 zile.", "redo", due > 0 ? `${due} azi` : null),
        featureTile("#/setup/pages", "Test pe pagini", "Grile strict din paginile citite azi.", "pages"),
      );
    } else if (hubTab === "istoric") {
      if (!tests.length) {
        panel.append(emptyState("checklist", "Niciun test încă", "Începe un antrenament sau o simulare din „Test nou”."));
      } else {
        panel.append(
          ...tests.slice(0, 8).map((t) => historyRow(ctx, t)),
          tests.length > 8 ? h("a", { href: "#/istoric", class: "btn secondary", text: `Vezi toate cele ${tests.length} teste` }) : null,
        );
      }
    } else {
      panel.append(
        featureTile("#/grilele-mele", "Grile create de mine", myCount ? `Ai ${count(myCount, "grilă proprie", "grile proprii")} salvate.` : "Scrie propriile tale grile CS/CM pentru recapitulare.", "pencil"),
      );
    }
  }

  draw();
  return {
    title: "Grile", large: true, tab: "grile",
    el: h("div", { class: "stack" }, tabsWrap, panel),
  };
}

export function historyView(ctx) {
  const tests = ctx.data.all("tests").sort((a, b) => b.createdAt - a.createdAt);
  const del = (t) => dialog({ title: `Ștergi testul „${t.title}”?`, message: "Răspunsurile lui nu vor mai apărea la statistici.",
    actions: [{ label: "Șterge", role: "destructive", onClick: async () => {
      await ctx.data.write([{ store: "tests", delete: t.id }, ...ctx.data.answersOf(t.id).map((a) => ({ store: "answers", delete: a.id }))]);
      ctx.refresh();
    } }, { label: "Anulează", role: "cancel" }] });
  return {
    title: "Istoric teste", large: true, tab: "grile",
    el: tests.length ? h("div", { class: "stack" }, tests.map((t) => h("div", { class: "row" },
      h("div", { style: { flex: "1" } }, historyRow(ctx, t)),
      h("button", { type: "button", class: "iconbtn", "aria-label": `Șterge ${t.title}`, on: { click: () => del(t) } }, icon("trash", 20)))))
      : emptyState("checklist", "Niciun test încă", "Începe o simulare sau un antrenament din tabul Grile."),
  };
}

// ---------------------------------------------------------------- setup

const INTRO = {
  exam: "Test cronometrat în formatul oficial de Rezidențiat.",
  practice: "Exersezi în ritmul tău, cu explicații imediat după răspuns.",
  wrong: "Reiei automat grilele greșite până le răspunzi corect de 3 ori la rând.",
  pages: "Alegi capitolul și paginile citite azi din manual.",
  community: "Grile partajate de colegi.",
};

const setupState = new Map(); // keeps the form across re-renders of the same route

export function setupView(ctx, mode, query) {
  if (!MODES[mode]) throw new Error("Tip de test necunoscut.");
  const preset = query.get("ch");
  const profile = readProfile(ctx.data);
  const key = `${mode}|${preset ?? ""}|${profile.coveredChapters.join(",")}`;
  if (!setupState.has(key)) {
    const c = defaultConfig(mode, preset);
    if (!preset && mode !== "pages" && profile.coveredChapters.length) {
      c.chapterIDs = profile.coveredChapters.filter((id) => ctx.content.chapterInfo(id));
    }
    if (mode === "pages" && preset) { const ch = ctx.content.chapterInfo(preset); if (ch) { c.pageFrom = ch.pageFrom; c.pageTo = Math.min(ch.pageTo, ch.pageFrom + 9); } }
    setupState.set(key, { c, includeNotDue: false, error: null });
  }
  const st = setupState.get(key);
  const c = st.c;
  const pool = new Set(poolIds(ctx, c, { includeNotDue: st.includeNotDue })).size;
  const myCount = ctx.data.all("questions").filter((q) => !q.pendingDeletion).length;
  const set = (patch) => { Object.assign(c, patch); ctx.refresh(); };
  const { content } = ctx;

  const introCard = surface({ class: "stack", style: { gap: "8px", marginTop: "8px" } },
    h("p", { class: "secondary", style: { margin: 0 }, text: INTRO[mode] }),
    mode === "exam" ? h("div", { class: "preset-row" },
      pill("50 CS · 4p", { tint: "var(--accent)" }),
      pill("150 CM · 5p", { tint: "var(--terracotta)" }),
      pill(`Timp: ${duration(examTimeLimit(Math.min(c.count, Math.max(pool, 1))))}`, { tint: "var(--text-2)" })) : null);

  const chapterGroup = mode === "pages" ? pagesGroup(ctx, c, set) : group("Capitole", [
    cell({ onClick: () => openChapterPicker(ctx, c.chapterIDs, (ids) => set({ chapterIDs: ids })),
      title: c.chapterIDs.length === 0 ? "Toate capitolele" : c.chapterIDs.length === 1 ? "1 capitol ales" : `${c.chapterIDs.length} capitole alese`,
      detail: h("span", { style: { color: "var(--accent)" }, text: "Alege" }) }),
    c.chapterIDs.length ? h("div", { class: "cell footnote", text: content.chapters.filter((x) => c.chapterIDs.includes(x.id)).map((x) => x.title).join(", ") }) : null,
    !preset && profile.coveredChapters.length && c.chapterIDs.length ? h("div", { class: "cell row", style: { gap: "8px" } },
      pill("Din capitolele parcurse", { tint: "var(--accent)" }),
      h("span", { class: "spacer" }),
      h("button", { type: "button", class: "linkbtn", style: { fontSize: "13px" }, text: "Folosește toate", on: { click: () => set({ chapterIDs: [] }) } })) : null,
  ]);

  const wrongGroup = mode === "wrong" ? group(null, [toggleCell("Arată și grilele programate pentru zilele următoare", st.includeNotDue, (v) => { st.includeNotDue = v; ctx.refresh(); })]) : null;

  const mainOptions = group("Configurare", [
    mode !== "pages"
      ? numberCell("Câte grile?", c.count, 5, 200, 5, (v) => set({ count: v }), { presets: [10, 20, 50, 100, 200], testid: "setup-count" })
      : null,
    h("div", { class: "cell", style: { flexDirection: "column", alignItems: "stretch", gap: "8px" } },
      h("div", { class: "row" },
        h("div", { class: "grow", style: { fontWeight: "500" }, text: "Când vezi răspunsul corect?" }),
        h("span", { class: "caption", text: c.live ? "După fiecare grilă" : "La finalul testului" })),
      segmented(
        [{ value: true, label: "Pe loc (Antrenament)" }, { value: false, label: "La final (Examen)" }],
        c.live,
        (v) => set({ live: v }),
        "Mod corectură",
      )),
  ], `Disponibile în selecție: ${count(pool, "grilă", "grile")}.`);

  const advancedItems = [
    mode === "exam" || mode === "practice" ? toggleCell("Doar grile noi (nerezolvate)", c.unseenOnly, (v) => set({ unseenOnly: v })) : null,
    toggleCell("Amestecă ordinea grilelor", c.shuffleQuestions, (v) => set({ shuffleQuestions: v })),
    toggleCell("Amestecă ordinea variantelor A–E", c.shuffleOptions, (v) => set({ shuffleOptions: v })),
    (mode === "exam" || mode === "practice") && myCount > 0 ? toggleCell(`Include grilele create de mine (${myCount})`, c.includeMine, (v) => set({ includeMine: v })) : null,
    (mode === "exam" || mode === "practice") && myCount > 0 ? toggleCell(`Include grilele oficiale genMed (${content.questions.size.toLocaleString("ro-RO")})`, c.includeBank, (v) => set({ includeBank: v })) : null,
  ].filter(Boolean);

  const advanced = advancedItems.length ? h("details", { class: "advanced-box" },
    h("summary", { text: "Opțiuni avansate (filtre și amestecare)" }),
    h("div", { class: "group", style: { marginTop: "8px" } }, advancedItems)) : null;

  const start = async () => {
    try {
      const id = await createTest(ctx, { ...c, count: mode === "pages" ? 999 : c.count },
        { pool: poolIds(ctx, c, { includeNotDue: st.includeNotDue }) });
      setupState.delete(key);
      haptic();
      ctx.replace(`/test/${id}`);
    } catch (e) {
      st.error = e instanceof TestBuildError ? e.message : `Testul nu a putut fi creat: ${e.message}`;
      ctx.refresh();
    }
  };

  return {
    title: MODES[mode].title, tab: "grile",
    el: h("div", {},
      introCard,
      chapterGroup, wrongGroup, mainOptions, advanced,
      h("div", { style: { marginTop: "20px" } }, button(pool === 0 ? "Nu există grile în selecție" : `Începe · ${count(Math.min(mode === "pages" ? pool : c.count, pool), "grilă", "grile")}`, start, { disabled: pool === 0 })),
      st.error ? h("p", { class: "err", text: st.error }) : null),
  };
}

function pagesGroup(ctx, c, set) {
  const { content } = ctx;
  const ch = c.chapterIDs[0] ? content.chapterInfo(c.chapterIDs[0]) : null;
  const opts = [{ value: "", label: "Alege capitolul…" }, ...content.books.map((b) => ({ group: b.short, options: content.chaptersInBook(b.id).map((x) => ({ value: x.id, label: x.title })) }))];
  return group("Pagini citite", [
    selectCell("Capitol", c.chapterIDs[0] ?? "", opts, (v) => {
      const info = content.chapterInfo(v);
      set({ chapterIDs: v ? [v] : [], pageFrom: info ? info.pageFrom : 1, pageTo: info ? Math.min(info.pageTo, info.pageFrom + 9) : 10 });
    }),
    ch ? numberCell("De la pagina", c.pageFrom, ch.pageFrom, ch.pageTo, 1, (v) => set({ pageFrom: v, pageTo: Math.max(v, c.pageTo) })) : null,
    ch ? numberCell("Până la pagina", c.pageTo, c.pageFrom, ch.pageTo, 1, (v) => set({ pageTo: v })) : null,
  ], ch ? `Capitolul acoperă paginile ${ch.pageFrom}–${ch.pageTo} din manualul tipărit.` : null);
}

/** Multi-select of chapters grouped by manual. */
export function openChapterPicker(ctx, initial, onDone) {
  const sel = new Set(initial);
  const body = h("div");
  const draw = () => {
    body.replaceChildren(...ctx.content.books.map((b) => {
      const chs = ctx.content.chaptersInBook(b.id);
      const all = chs.every((x) => sel.has(x.id));
      return h("section", {},
        h("div", { class: "group-label row" }, h("span", { style: { flex: "1" }, text: b.title }),
          h("button", { type: "button", class: "linkbtn", style: { fontSize: "13px", fontWeight: "600" }, text: all ? "Niciunul" : "Toate",
            on: { click: () => { chs.forEach((x) => (all ? sel.delete(x.id) : sel.add(x.id))); draw(); } } })),
        h("div", { class: "group" }, chs.map((x) => h("button", { type: "button", class: "cell", "aria-pressed": String(sel.has(x.id)),
          on: { click: () => { haptic(); sel.has(x.id) ? sel.delete(x.id) : sel.add(x.id); draw(); } } },
          h("div", { class: "grow" }, h("div", { text: x.title }), h("div", { class: "footnote", text: `${x.questionCount} grile` })),
          sel.has(x.id) ? h("span", { style: { color: "var(--accent)" } }, icon("check", 20)) : null))));
    }));
  };
  draw();
  sheet({ title: "Capitole parcurse", confirm: { label: "Gata", onClick: (close) => { close(); onDone([...sel]); } },
    body: h("div", {}, h("p", { class: "footnote", style: { margin: "12px 4px 0" }, text: "Dacă nu bifezi nimic, intră toate capitolele." }), body) });
}
