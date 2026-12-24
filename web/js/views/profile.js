// Lightweight 3-step Candidate Profile onboarding & editor (Stage · Daily Goal · Covered Chapters).
// Used both on first launch (right after medical disclaimer, skippable) and from Setări › Profil de candidat.
import { h, clear, surface, pill, button, numberCell, logo, toast } from "../ui.js";
import { icon } from "../icons.js";
import { CANDIDATE_STAGES, normalizeProfile, matches, count } from "../domain.js";
import { haptic } from "../ui.js";

const STAGE_ORDER = ["prima_trecere", "recapitulare", "sprint_final"];
const GOAL_PRESETS = [20, 30, 50, 75, 100, 150];

/** Reads saved candidate profile from IndexedDB kv store. */
export function readProfile(data) {
  return normalizeProfile({
    stage: data.kv("profile.stage", "recapitulare"),
    dailyGoal: data.kv("study.dailyGoal", 50),
    coveredChapters: data.kv("profile.coveredChapters", []),
    completed: !!data.kv("profile.completed", false),
  });
}

/** Saves candidate profile atomically into IndexedDB kv store. */
export async function saveProfile(data, profile) {
  const clean = normalizeProfile({ ...profile, completed: true });
  await data.write([
    { store: "kv", value: { key: "profile.stage", value: clean.stage } },
    { store: "kv", value: { key: "study.dailyGoal", value: clean.dailyGoal } },
    { store: "kv", value: { key: "profile.coveredChapters", value: clean.coveredChapters } },
    { store: "kv", value: { key: "profile.completed", value: true } },
  ]);
  return clean;
}

/** Shared interactive 3-step wizard body (onboarding = true shows step indicator & skip button). */
function buildWizard(ctx, { onboarding = false, onDone }) {
  const { content, data } = ctx;
  const initial = readProfile(data);
  let step = 1; // 1 = etapa, 2 = obiectiv, 3 = capitole parcurse
  let stage = initial.stage;
  let dailyGoal = initial.dailyGoal;
  let goalTouched = !onboarding;
  const covered = new Set(initial.coveredChapters);
  let search = "";

  const wrap = h("div", { class: "stack", style: { gap: "14px" } });

  async function finish(skipped = false) {
    if (skipped) {
      await saveProfile(data, { stage: "recapitulare", dailyGoal: 50, coveredChapters: [] });
    } else {
      await saveProfile(data, { stage, dailyGoal, coveredChapters: [...covered] });
    }
    onDone?.();
  }

  function draw() {
    clear(wrap);

    if (onboarding) {
      wrap.append(
        h("div", { class: "row", style: { alignItems: "center", gap: "10px" } },
          logo(40),
          h("div", { style: { flex: "1" } },
            h("div", { class: "caption", text: `Pasul ${step} din 3 · Profil candidat` }),
            h("div", { class: "headline", text: step === 1 ? "Unde ești cu pregătirea?" : step === 2 ? "Câte grile vrei să faci pe zi?" : "Ce capitole ai parcurs deja?" })),
          h("button", { type: "button", class: "linkbtn", style: { fontSize: "14px" }, text: "Sari peste",
            on: { click: () => finish(true) } })),
      );
    } else {
      // Compact step switcher when editing from Settings
      wrap.append(
        h("div", { class: "preset-row" }, [
          [1, `1. ${CANDIDATE_STAGES[stage].label}`],
          [2, `2. ${dailyGoal} grile/zi`],
          [3, `3. ${covered.size ? `${covered.size} capitole` : "Toate capitolele"}`],
        ].map(([n, lbl]) => h("button", {
          type: "button",
          "data-step-chip": String(n),
          class: `chip-btn${step === n ? " active" : ""}`,
          text: lbl,
          on: { click: () => { step = n; draw(); } },
        }))),
      );
    }

    if (step === 1) {
      wrap.append(
        h("p", { class: "footnote", style: { margin: 0 }, text: "Personalizăm ecranul Acasă pentru etapa ta — toate celelalte funcții rămân accesibile din tab-uri." }),
        ...STAGE_ORDER.map((id) => {
          const st = CANDIDATE_STAGES[id];
          const active = stage === id;
          return h("button", {
            type: "button",
            "data-testid": `stage-${id}`,
            "aria-pressed": String(active),
            class: "surface stack",
            style: {
              gap: "6px", textAlign: "left", width: "100%", cursor: "pointer",
              borderColor: active ? "var(--accent)" : "var(--border)",
              borderWidth: active ? "2px" : "1px",
              background: active ? "color-mix(in srgb, var(--accent) 6%, var(--surface))" : "var(--surface)",
            },
            on: {
              click: () => {
                haptic();
                stage = id;
                if (!goalTouched) dailyGoal = st.recommendedGoal;
                draw();
              },
            },
          },
            h("div", { class: "row" },
              h("span", { class: "headline", text: st.label }),
              h("span", { class: "spacer" }),
              pill(`${st.recommendedGoal} grile/zi`, { tint: active ? "var(--accent)" : "var(--text-2)" })),
            h("div", { class: "footnote", text: st.shortDesc }));
        }),
        button("Continuă", () => { step = 2; draw(); }, { testid: "profile-next" }),
      );
    } else if (step === 2) {
      wrap.append(
        h("p", { class: "footnote", style: { margin: 0 }, text: `Pentru „${CANDIDATE_STAGES[stage].label}” recomandăm ${CANDIDATE_STAGES[stage].recommendedGoal} grile/zi, dar poți alege orice ritm sustenabil.` }),
        h("div", { class: "group" },
          numberCell("Obiectiv zilnic", dailyGoal, 10, 300, 10, (v) => { goalTouched = true; dailyGoal = v; draw(); }, { presets: GOAL_PRESETS, testid: "profile-goal" })),
        h("div", { class: "row", style: { gap: "10px" } },
          button("Înapoi", () => { step = 1; draw(); }, { kind: "secondary" }),
          button("Continuă", () => { step = 3; draw(); }, { testid: "profile-next" })),
      );
    } else {
      const statusText = () => (covered.size
        ? `${count(covered.size, "capitol bifat", "capitole bifate")} — testele noi vor porni pre-filtrate pe ele.`
        : "Opțional: bifează capitolele pe care le-ai citit deja. Dacă nu bifezi nimic, intră toate cele 39 de capitole.");
      const statusEl = h("p", { class: "footnote", style: { margin: 0, minHeight: "2.6em" }, text: statusText() });
      const searchInput = h("input", {
        type: "search",
        placeholder: "Filtrează capitolele…",
        value: search,
        on: { input: (e) => { search = e.target.value; drawChapters(); } },
      });
      const listWrap = h("div", { class: "stack" });

      function updateSelection() {
        statusEl.textContent = statusText();
        const step3Chip = wrap.querySelector('[data-step-chip="3"]');
        if (step3Chip) step3Chip.textContent = `3. ${covered.size ? `${covered.size} capitole` : "Toate capitolele"}`;
        drawChapters();
      }

      function drawChapters() {
        clear(listWrap);
        for (const b of content.books) {
          const chs = content.chaptersInBook(b.id).filter((c) => !search.trim() || matches(c.title, search));
          if (!chs.length) continue;
          const allSelected = chs.every((c) => covered.has(c.id));
          listWrap.append(
            h("section", {},
              h("div", { class: "group-label row", style: { marginTop: "6px" } },
                h("span", { style: { flex: "1" }, text: b.title }),
                h("button", {
                  type: "button", class: "linkbtn", style: { fontSize: "13px", fontWeight: "600" },
                  text: allSelected ? "Niciunul" : "Toate",
                  on: { click: () => { chs.forEach((c) => (allSelected ? covered.delete(c.id) : covered.add(c.id))); updateSelection(); } },
                })),
              h("div", { class: "group" }, chs.map((c) =>
                h("button", {
                  type: "button", class: "cell", "aria-pressed": String(covered.has(c.id)),
                  on: { click: () => { haptic(); covered.has(c.id) ? covered.delete(c.id) : covered.add(c.id); updateSelection(); } },
                },
                  h("div", { class: "grow" },
                    h("div", { text: c.title }),
                    h("div", { class: "caption", text: `p. ${c.pageFrom}–${c.pageTo} · ${c.questionCount} grile` })),
                  covered.has(c.id) ? h("span", { style: { color: "var(--accent)" } }, icon("check", 20)) : null)))),
          );
        }
      }

      drawChapters();
      wrap.append(
        statusEl,
        searchInput,
        h("div", { class: "row", style: { gap: "10px" } },
          button("Înapoi", () => { step = 2; draw(); }, { kind: "secondary" }),
          button(onboarding ? "Salvează și intră" : "Salvează profilul", () => finish(false), { testid: "profile-save" })),
        listWrap,
      );
    }
  }

  draw();
  return wrap;
}

/** First-launch full-page onboarding gate (shown once after disclaimer acceptance). */
export function profileOnboardingScreen(ctx, onComplete) {
  return h("main", { class: "column narrow stack", style: { paddingTop: "24px", paddingBottom: "48px" } },
    buildWizard(ctx, { onboarding: true, onDone: onComplete }));
}

/** Editable profile route (#/profil) reachable anytime from Setări or Home stage badge. */
export function profileView(ctx) {
  return {
    title: "Profil de candidat",
    large: true,
    tab: "setari",
    reading: true,
    el: buildWizard(ctx, {
      onboarding: false,
      onDone: () => {
        toast("Profil actualizat ✓");
        ctx.go("/");
      },
    }),
  };
}
