// Grile tab: hub, history, test setup and the question pool. Mirrors Features/Tests/TestsHubView.swift and TestSetupView.swift.
import { h, featureTile, sectionTitle, surface, pill, group, cell, toggleCell, stepperCell, selectCell, button, sheet, emptyState, haptic, dialog } from "../ui.js";
import { icon } from "../icons.js";
import { buildTest, dueQueue, wrongStates, isMastered, examTimeLimit, duration, shortDate, count, TestBuildError } from "../domain.js";
import { uuid } from "../db.js";

export const MODES = {
  exam: { title: "Simulare de examen", icon: "timer" },
  practice: { title: "Antrenament", icon: "bolt" },
  wrong: { title: "Grile de reluat", icon: "redo" },
  pages: { title: "Interval de pagini", icon: "pages" },
  community: { title: "Grile din comunitate", icon: "people" },
};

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
  const { data, community } = ctx;
  const tests = data.all("tests").sort((a, b) => b.createdAt - a.createdAt);
  const due = dueQueue(data.answerHistory(), Date.now()).filter((id) => ctx.record(id)).length;
  return {
    title: "Grile", large: true, tab: "grile",
    el: h("div", { class: "stack" },
      sectionTitle("Teste noi"),
      featureTile("#/setup/exam", "Simulare de examen", "200 de grile din capitolele parcurse, cronometru de 4 ore, punctaj ca la examen.", "timer"),
      featureTile("#/setup/practice", "Antrenament cu corectură imediată", "Vezi răspunsul corect, explicația și citatul din manual după fiecare grilă.", "bolt"),
      featureTile("#/setup/wrong", "Repetă grilele greșite", "Grilele greșite revin după 1, 3 și 7 zile, până le răspunzi corect de 3 ori la rând.", "redo", due > 0 ? `${due} azi` : null),
      featureTile("#/setup/pages", "Test pe interval de pagini", "Grile strict din paginile citite.", "pages"),
      sectionTitle("Grilele tale"),
      featureTile("#/grilele-mele", "Grilele mele", "Scrie grile proprii, private sau partajate cu comunitatea.", "pencil"),
      community ? featureTile("#/comunitate", "Comunitate", "Grilele partajate de alți studenți.", "people") : null,
      sectionTitle("Istoric", tests.length ? (tests.length === 1 ? "1 test" : `${tests.length} teste`) : null),
      tests.length ? tests.slice(0, 3).map((t) => historyRow(ctx, t)) : h("p", { class: "footnote", text: "Testele pe care le începi apar aici." }),
      tests.length ? h("a", { href: "#/istoric", class: "btn secondary", text: "Tot istoricul" }) : null),
  };
}

export function historyView(ctx) {
  const tests = ctx.data.all("tests").sort((a, b) => b.createdAt - a.createdAt);
  const del = (t) => dialog({ title: `Ștergi testul „${t.title}”?`, message: "Răspunsurile lui nu mai contează la statistici și la grilele de reluat.",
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
  exam: "Ca la examen: grilele cu complement simplu (4 puncte) apoi cele cu complement multiplu (5 puncte, câte un punct pe variantă), cu 4 ore pentru 200 de grile. Corectura apare la final.",
  practice: "Alegi capitolele și numărul de grile; după fiecare răspuns vezi corectura, explicația și citatul din manual.",
  wrong: "Grilele la care ai greșit, programate inteligent: revin după 1, 3 și 7 zile și ies din repetare după 3 răspunsuri corecte la rând.",
  pages: "Alege capitolul și paginile citite: primești doar grilele scrise din acele pagini.",
  community: "Grile scrise de alți studenți.",
};

const setupState = new Map(); // keeps the form across re-renders of the same route

export function setupView(ctx, mode, query) {
  if (!MODES[mode]) throw new Error("Tip de test necunoscut.");
  const preset = query.get("ch");
  const key = `${mode}|${preset ?? ""}`;
  if (!setupState.has(key)) {
    const c = defaultConfig(mode, preset);
    if (mode === "pages" && preset) { const ch = ctx.content.chapterInfo(preset); if (ch) { c.pageFrom = ch.pageFrom; c.pageTo = Math.min(ch.pageTo, ch.pageFrom + 9); } }
    setupState.set(key, { c, includeNotDue: false, error: null });
  }
  const st = setupState.get(key);
  const c = st.c;
  const pool = new Set(poolIds(ctx, c, { includeNotDue: st.includeNotDue })).size;
  const set = (patch) => { Object.assign(c, patch); ctx.refresh(); };
  const { content } = ctx;

  const chapterGroup = mode === "pages" ? pagesGroup(ctx, c, set) : group("Capitole", [
    cell({ onClick: () => openChapterPicker(ctx, c.chapterIDs, (ids) => set({ chapterIDs: ids })),
      title: c.chapterIDs.length === 0 ? "Toate capitolele" : c.chapterIDs.length === 1 ? "1 capitol ales" : `${c.chapterIDs.length} capitole alese`,
      detail: h("span", { style: { color: "var(--accent)" }, text: "Alege" }) }),
    c.chapterIDs.length ? h("div", { class: "cell footnote", text: content.chapters.filter((x) => c.chapterIDs.includes(x.id)).map((x) => x.title).join(", ") }) : null,
  ]);

  const sources = mode === "exam" || mode === "practice" ? group("Surse", [
    toggleCell(`Banca de grile (${content.questions.size.toLocaleString("ro-RO")})`, c.includeBank, (v) => set({ includeBank: v })),
    toggleCell("Grilele mele", c.includeMine, (v) => set({ includeMine: v })),
    toggleCell("Grile din comunitate", c.includeCommunity, (v) => set({ includeCommunity: v })),
    toggleCell("Doar grile nerezolvate", c.unseenOnly, (v) => set({ unseenOnly: v })),
  ]) : null;

  const wrongGroup = mode === "wrong" ? group(null, [toggleCell("Include și grilele care nu sunt încă scadente", st.includeNotDue, (v) => { st.includeNotDue = v; ctx.refresh(); })],
    "Implicit primești doar grilele programate pentru azi: cele greșite recent și cele care trebuie verificate din nou după 1, 3 sau 7 zile.") : null;

  const options = group("Opțiuni", [
    mode !== "pages" ? stepperCell(`Număr de grile: ${c.count}`, c.count, 5, 200, 5, (v) => set({ count: v })) : null,
    toggleCell("Corectură după fiecare grilă", c.live, (v) => set({ live: v })),
    toggleCell("Ordine aleatorie a grilelor", c.shuffleQuestions, (v) => set({ shuffleQuestions: v })),
    toggleCell("Ordine aleatorie a variantelor", c.shuffleOptions, (v) => set({ shuffleOptions: v })),
    mode === "exam" ? cell({ title: "Timp", detail: duration(examTimeLimit(Math.min(c.count, Math.max(pool, 1)))) }) : null,
  ], `Disponibile: ${count(pool, "grilă", "grile")}.` + (c.shuffleQuestions ? "" : " Fără amestecare, grilele CS vin primele, apoi CM, în ordinea manualului."));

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
      surface({ style: { marginTop: "8px" } }, h("p", { class: "secondary", style: { margin: 0 }, text: INTRO[mode] })),
      chapterGroup, sources, wrongGroup, options,
      h("div", { style: { marginTop: "20px" } }, button(pool === 0 ? "Nu există grile" : `Începe · ${count(Math.min(mode === "pages" ? pool : c.count, pool), "grilă", "grile")}`, start, { disabled: pool === 0 })),
      st.error ? h("p", { class: "err", text: st.error }) : null),
  };
}

function pagesGroup(ctx, c, set) {
  const { content } = ctx;
  const ch = c.chapterIDs[0] ? content.chapterInfo(c.chapterIDs[0]) : null;
  const opts = [{ value: "", label: "Alege…" }, ...content.books.map((b) => ({ group: b.short, options: content.chaptersInBook(b.id).map((x) => ({ value: x.id, label: x.title })) }))];
  return group("Pagini citite", [
    selectCell("Capitol", c.chapterIDs[0] ?? "", opts, (v) => {
      const info = content.chapterInfo(v);
      set({ chapterIDs: v ? [v] : [], pageFrom: info ? info.pageFrom : 1, pageTo: info ? Math.min(info.pageTo, info.pageFrom + 9) : 10 });
    }),
    ch ? stepperCell(`De la pagina ${c.pageFrom}`, c.pageFrom, ch.pageFrom, ch.pageTo, 1, (v) => set({ pageFrom: v, pageTo: Math.max(v, c.pageTo) })) : null,
    ch ? stepperCell(`Până la pagina ${c.pageTo}`, c.pageTo, c.pageFrom, ch.pageTo, 1, (v) => set({ pageTo: v })) : null,
  ], ch ? `Capitolul are paginile ${ch.pageFrom}–${ch.pageTo}.` : null);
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
    body: h("div", {}, h("p", { class: "footnote", style: { margin: "12px 4px 0" }, text: "Nicio bifă înseamnă toate capitolele." }), body) });
}
