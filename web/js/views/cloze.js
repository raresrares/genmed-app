// Fill in the blanks: sentences of the manual with key terms missing. Mirrors Features/Study/ClozeView.swift.
import { h, clear, redraw, group, cell, surface, stepperCell, button, haptic, toast, emptyState } from "../ui.js";
import { clozeCorrect, shuffle } from "../domain.js";
import { uuid } from "../db.js";

const blanksOf = (item) => item.parts.filter((p) => p.blank !== undefined).map((p) => p.blank);

/** Chapter list used by both exercises: only chapters that have items. */
export function chapterPicker(ctx, { title, intro, path, countKey }) {
  const { content } = ctx;
  return {
    title, tab: "studiu",
    el: h("div", {}, surface({ style: { marginTop: "8px" } }, h("p", { class: "secondary", style: { margin: 0 }, text: intro })),
      content.books.map((b) => {
        const chapters = content.chaptersInBook(b.id).filter((c) => c[countKey] > 0);
        return chapters.length ? group(b.title, chapters.map((c) => cell({ href: `#${path}?ch=${c.id}`, title: c.title, detail: String(c[countKey]) }))) : null;
      })),
  };
}

export async function clozeView(ctx, query) {
  const id = query.get("ch");
  if (!id) return chapterPicker(ctx, { title: "Fill in the blanks", path: "/completari", countKey: "clozeCount",
    intro: "Fraze din manual cu termenii cheie lipsă. Diacriticele și o greșeală de tastare sunt tolerate." });
  const { content, data } = ctx;
  const info = content.chapterInfo(id);
  if (!info) return { title: "Fill in the blanks", tab: "studiu", el: emptyState("warning", "Capitol necunoscut") };
  const body = await content.chapter(id);

  const cfg = { from: info.pageFrom, to: info.pageTo, count: 10 };
  let items = [], fields = [], checked = false;
  const config = h("div"), exercises = h("div", { class: "stack" });

  function generate() {
    const pool = body.cloze.filter((c) => c.page >= cfg.from && c.page <= Math.max(cfg.from, cfg.to));
    // At most one sentence per paragraph, so a set covers more of the range.
    const seen = new Set();
    items = shuffle(pool).filter((c) => !seen.has(c.pid) && seen.add(c.pid)).slice(0, cfg.count);
    checked = false;
    drawExercises();
  }

  const tally = () => items.map((item, i) => {
    const blanks = blanksOf(item);
    return { item, right: blanks.filter((b, j) => clozeCorrect(fields[i][j].value, b)).length, total: blanks.length };
  });

  async function check() {
    if (checked) return;
    checked = true;
    const results = tally(), now = Date.now();
    drawResult(results);
    const right = results.reduce((t, r) => t + r.right, 0), total = results.reduce((t, r) => t + r.total, 0);
    haptic(total > 0 && right / total >= 0.6 ? "success" : "error");
    try {
      await data.write([...results.map((r) => ({ store: "cloze", value: { id: uuid(), pid: r.item.pid, chapterID: id, right: r.right, total: r.total, createdAt: now } })),
        data.recordActivity("cloze", now)]);
    } catch (e) {
      toast(`Rezultatul nu a putut fi salvat: ${e.message}`);
    }
  }

  function blankField(expected) {
    return h("input", { type: "text", "aria-label": "Spațiu liber", autocapitalize: "none", autocomplete: "off", autocorrect: "off", spellcheck: "false",
      style: { width: `${Math.max(70, Math.min(260, expected.length * 11))}px` },
      on: { keydown: (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const all = fields.flat(), next = all[all.indexOf(e.target) + 1];
        if (next) next.focus(); else check();
      } } });
  }

  const footer = h("div", { class: "stack" });

  function drawExercises() {
    fields = items.map((item) => blanksOf(item).map(blankField));
    clear(exercises);
    if (!items.length) { exercises.append(h("p", { class: "secondary", text: "Nicio frază în acest interval." })); clear(footer); return; }
    items.forEach((item, i) => {
      let blank = 0;
      exercises.append(surface({ class: "stack", style: { gap: "6px" } }, h("div", { class: "caption", text: `${item.heading} · p. ${item.page}` }),
        h("div", { class: "cloze-line" }, item.parts.map((p) => (p.blank !== undefined ? h("span", { class: "cloze-blank" }, fields[i][blank++]) : p.text)))));
    });
    clear(footer).append(button("Verifică", check), sourceNote());
  }

  const sourceNote = () => h("p", { class: "caption", style: { margin: 0 }, text: items[0].generated ? "Frazele și termenii au fost aleși de AI și verificați literă cu literă în manual."
    : "Termeni aleși automat după frecvența lor în manual." });

  function drawResult(results) {
    results.forEach(({ item }, i) => blanksOf(item).forEach((expected, j) => {
      const input = fields[i][j], ok = clozeCorrect(input.value, expected);
      input.readOnly = true;
      input.classList.add(ok ? "ok" : "bad");
      input.setAttribute("aria-label", ok ? "Spațiu liber, corect" : `Spațiu liber, greșit, corect este ${expected}`);
      if (!ok) input.after(h("small", { text: expected }));
    }));
    const right = results.reduce((t, r) => t + r.right, 0), total = results.reduce((t, r) => t + r.total, 0);
    const again = button("Alte fraze", () => { generate(); window.scrollTo({ top: 0 }); });
    clear(footer).append(h("div", { class: "headline", role: "status", style: { textAlign: "center", fontSize: "20px" }, text: `${right} din ${count2(total)}` }), again, sourceNote());
    again.focus({ preventScroll: true });
  }

  function drawConfig() {
    const set = (patch) => { Object.assign(cfg, patch); drawConfig(); };
    redraw(config, h("div", { class: "group" },
      stepperCell(`De la p. ${cfg.from}`, cfg.from, info.pageFrom, info.pageTo, 1, (v) => set({ from: v, to: Math.max(v, cfg.to) })),
      stepperCell(`Până la p. ${cfg.to}`, cfg.to, cfg.from, info.pageTo, 1, (v) => set({ to: v })),
      stepperCell(`Fraze: ${cfg.count}`, cfg.count, 5, 30, 5, (v) => set({ count: v }))),
    h("div", { style: { marginTop: "10px" } }, button("Generează exercițiile", generate, { kind: "secondary" })));
  }

  drawConfig();
  generate();
  return {
    title: "Fill in the blanks", tab: "studiu", reading: true,
    el: h("div", { class: "stack", style: { gap: "14px", paddingTop: "8px" } }, h("div", { class: "headline secondary", text: info.title }), config, exercises, footer),
  };
}

const count2 = (total) => (total === 1 ? "1 termen corect" : `${total} termeni corecți`);
