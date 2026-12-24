// End-to-end interactive Web view tests driven through the zero-dependency Mini-DOM harness.
import test from "node:test";
import assert from "node:assert/strict";
import { installDOM, makeTestContext } from "./dom-harness.mjs";

installDOM();
const { runnerView } = await import("../js/views/runner.js");
const { resultsView } = await import("../js/views/results.js");
const { cutoffsView, filterDrills } = await import("../js/views/cutoffs.js");
const { assistantView, localQuestionSearch, resetAssistantState } = await import("../js/views/assistant.js");
const { studyHub, chapterHub, companionView } = await import("../js/views/study.js");
const { homeView } = await import("../js/views/home.js");
const { disclaimerView, privacyView, sourcesView } = await import("../js/views/legal.js");

test("runnerView live mode: strike-through, AMBOSS hint, trap highlighter, check, and navigate", async () => {
  const ctx = await makeTestContext();
  await ctx.data.put("tests", {
    id: "T1", title: "Live Practice", mode: "practice", live: true, timeLimit: 0,
    createdAt: Date.now(), finishedAt: null, flagged: [], currentIndex: 0,
    // perm [1, 2, 3, 4, 0] -> screen A shows original index 1 ("B", which is the correct answer for q-cs-1!)
    items: [
      { qid: "q-cs-1", perm: [1, 2, 3, 4, 0] },
      { qid: "q-cm-2", perm: [0, 1, 2, 3, 4] },
    ],
  });

  const view = runnerView(ctx, "T1");
  try {
    // AMBOSS Hint toggles open
    const hintBtn = view.el.byTestId("runner-hint");
    assert.ok(hintBtn);
    hintBtn.click();
    assert.ok(view.el.textContent.includes("Verifică pragul FEVS"));

    // Trap highlighter marks negation & numeric threshold (<40%, NU)
    view.el.byTestId("runner-traps").click();
    assert.ok(view.el.querySelectorAll("mark.trap-mark").length >= 1);

    // Strike option A, then click option A -> strike clears and option A becomes selected
    view.el.byTestId("strike-A").click();
    assert.equal(view.el.byTestId("strike-A").getAttribute("aria-pressed"), "true");
    view.el.byTestId("option-A").click();
    assert.equal(view.el.byTestId("option-A").getAttribute("aria-pressed"), "true");

    // Primary button ("Verifică") is enabled; click grades q-cs-1 as 4/4 exact!
    const primary = view.bottom.byTestId("runner-primary");
    assert.equal(primary.disabled, false);
    assert.equal(primary.textContent, "Verifică");
    primary.click();
    await new Promise((r) => setTimeout(r, 10));

    const saved = ctx.data.answerOf("T1", "q-cs-1");
    assert.ok(saved && saved.exact === true && saved.points === 4);
    assert.ok(view.el.textContent.includes("FEVS <40%")); // explanation revealed

    // Flag toggle works
    const flagBtn = view.actions[1];
    flagBtn.click();
    assert.deepEqual(ctx.data.get("tests", "T1").flagged, ["q-cs-1"]);

    // Advance to question 2 via primary button ("Următoarea")
    assert.equal(primary.textContent, "Următoarea");
    primary.click();
    assert.equal(ctx.data.get("tests", "T1").currentIndex, 1);
  } finally {
    view.onLeave();
  }
});

test("runnerView exam mode disables AMBOSS hints and saves editable drafts", async () => {
  const ctx = await makeTestContext();
  await ctx.data.put("tests", {
    id: "T_EXAM", title: "Simulare", mode: "exam", live: false, timeLimit: 3600,
    createdAt: Date.now(), finishedAt: null, flagged: [], currentIndex: 0,
    items: [{ qid: "q-cs-1", perm: [0, 1, 2, 3, 4] }],
  });
  const view = runnerView(ctx, "T_EXAM");
  try {
    assert.equal(view.el.byTestId("runner-hint"), null);
    view.el.byTestId("option-A").click();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(ctx.data.answerOf("T_EXAM", "q-cs-1").selected, ["A"]);
    // Re-click option B overwrites draft cleanly
    view.el.byTestId("option-B").click();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(ctx.data.answerOf("T_EXAM", "q-cs-1").selected, ["B"]);
  } finally {
    view.onLeave();
  }
});

test("resultsView renders score, 950-pt specialty predictor, Mistake-DNA, and chapter breakdown", async () => {
  const ctx = await makeTestContext();
  const now = Date.now();
  await ctx.data.put("tests", {
    id: "T_RES", title: "Simulare", mode: "exam", live: false, timeLimit: 3600,
    createdAt: now - 600_000, finishedAt: now, flagged: ["q-cm-2"], currentIndex: 0,
    score: 8, maxScore: 9, exactCount: 1,
    items: [
      { qid: "q-cs-1", perm: [0, 1, 2, 3, 4] },
      { qid: "q-cm-2", perm: [0, 1, 2, 3, 4] },
    ],
  });
  await ctx.data.write([
    { store: "answers", value: { id: "T_RES|q-cs-1", testId: "T_RES", qid: "q-cs-1", selected: ["B"], exact: true, points: 4, maxPoints: 4, answeredAt: now } },
    { store: "answers", value: { id: "T_RES|q-cm-2", testId: "T_RES", qid: "q-cm-2", selected: ["A", "C", "D"], exact: false, points: 4, maxPoints: 5, answeredAt: now } },
  ]);

  const view = await resultsView(ctx, "T_RES");
  assert.equal(view.title, "Rezultate");
  assert.ok(view.el.textContent.includes("8 / 9"));
  assert.ok(view.el.textContent.includes("Unde intri azi?"));
  assert.ok(view.el.textContent.includes("Cardiologie"));
  assert.ok(view.el.textContent.includes("Over-selection CM: 1"));
  assert.ok(view.el.textContent.includes("Cap. 30. Cardiologie"));
});

test("cutoffsView filters drills, reveals official answer, and tracks known/missed counters", async () => {
  const ctx = await makeTestContext();
  const { drills } = await ctx.content.cutoffs();
  assert.equal(filterDrills(drills, "c7").length, 2);
  assert.equal(filterDrills(drills, "c99").length, 0);

  const view = await cutoffsView(ctx, new URLSearchParams("ch=c7"));
  assert.equal(view.el.byTestId("cutoff-answer"), null);
  view.el.byTestId("cutoff-reveal").click();
  assert.ok(view.el.byTestId("cutoff-answer").textContent.includes("< 40%"));

  view.el.byTestId("cutoff-known").click();
  assert.ok(view.el.textContent.includes("✓ 1"));
  assert.ok(view.el.textContent.includes("2 / 2"));

  view.el.byTestId("cutoff-reveal").click();
  view.el.byTestId("cutoff-missed").click();
  assert.ok(view.el.textContent.includes("✗ 1"));
});

test("studyHub, chapterHub, companionView, homeView, and legal views render with clean sub-tabs and zero raw paragraphs", async () => {
  const ctx = await makeTestContext();
  const home = homeView(ctx);
  assert.ok(home.el.byTestId("study-tip-card"));
  // Switch Home sub-tab from Azi -> Manuale -> Progres
  const homeTabs = home.el.querySelectorAll('button[role="radio"]');
  assert.equal(homeTabs.length, 3);
  homeTabs[1].click();
  assert.ok(home.el.textContent.includes("Kumar & Clark"));
  homeTabs[2].click();
  assert.ok(home.el.textContent.includes("ADN-ul greșelilor"));
  homeTabs[0].click();

  const hub = studyHub(ctx);
  assert.ok(hub.el.textContent.includes("Cap. 30. Cardiologie"));
  assert.ok(hub.el.textContent.includes("1045–1128"));
  const studyTabs = hub.el.querySelectorAll('button[role="radio"]');
  studyTabs[1].click();
  assert.ok(hub.el.textContent.includes("UAsk AI & Căutare rapidă"));
  studyTabs[0].click();

  const ch = await chapterHub(ctx, "c7");
  assert.ok(ch.el.textContent.includes("Cu cartea pe birou"));
  assert.ok(!ch.el.textContent.includes("Citește manualul"));

  const comp = await companionView(ctx, "c7", new URLSearchParams("from=1080&to=1085"));
  assert.ok(comp.el.textContent.includes("Insuficiența cardiacă"));
  assert.ok(comp.el.textContent.includes("1 grilă"));

  assert.ok(disclaimerView().el.textContent.length > 50);
  assert.ok(privacyView().el.textContent.length > 50);
  assert.ok(sourcesView(ctx).el.textContent.includes("Kumar & Clark"));
});

test("assistantView localQuestionSearch finds accent-insensitive matches and search button uses compact layout", async () => {
  resetAssistantState();
  const ctx = await makeTestContext();
  const found = localQuestionSearch(ctx, "insuficienta", "c7");
  assert.equal(found.length, 1);
  assert.equal(found[0].qid, "q-cs-1");
  assert.equal(found[0].type, "CS");
  assert.equal(localQuestionSearch(ctx, "insuficienta", "c99").length, 0);

  const view = assistantView(ctx, new URLSearchParams("tab=search&ch=c7"));
  const input = view.el.byTestId("search-input");
  const submit = view.el.byTestId("search-submit");
  assert.ok(input && submit);
  assert.ok(submit.className.includes("small"));
});

test("testsHub, setupView, flashcards decksView, and settingsView render and create tests/decks cleanly", async () => {
  const { testsHub, setupView, createTest } = await import("../js/views/tests.js");
  const { decksView } = await import("../js/views/flashcards.js");
  const { settingsView, accountView } = await import("../js/views/settings.js");
  const ctx = await makeTestContext();

  const hub = testsHub(ctx);
  assert.ok(hub.el.textContent.includes("Simulare"));

  const setup = setupView(ctx, "exam", new URLSearchParams());
  assert.ok(setup.el.textContent.includes("200") || setup.el.textContent.includes("grile"));

  const testId = await createTest(ctx, { mode: "practice", chapterIDs: [], count: 2, live: true, includeBank: true, shuffleQuestions: false, shuffleOptions: false });
  assert.ok(ctx.data.get("tests", testId));
  assert.equal(ctx.data.get("tests", testId).items.length, 2);

  await ctx.data.defaultDeck();
  const decks = await decksView(ctx);
  assert.ok(decks.el.textContent.includes("Flashcarduri"));

  const sett = await settingsView(ctx);
  assert.ok(sett.el.textContent.includes("Setări") || sett.el.textContent.includes("Date"));

  const acct = await accountView(ctx);
  assert.ok(acct.el.textContent.includes("Autentific") || acct.el.textContent.includes("Cont"));
  assert.ok(acct.el.textContent.includes("Ai uitat parola?"));
});

test("upgradeView renders live Countdown Season Pass, enforces OUG 34/2014 checkbox, and triggers checkout", async () => {
  const { upgradeView } = await import("../js/views/upgrade.js");
  const { Community } = await import("../js/community.js");
  const ctx = await makeTestContext();
  const calls = [];
  ctx.community = new Community(ctx.data, {
    fetchImpl: async (path, init) => {
      calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : null });
      if (path === "/api/v1/billing/pricing") {
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ exam_date: "2027-11-14", days_left: 320, monthly_ron: 59, season_ron: 399, currency: "RON" }) };
      }
      if (path === "/api/v1/billing/checkout") {
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ mode: "unconfigured", amount_ron: 399, message: "Stripe test OK" }) };
      }
      return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
    },
  });
  ctx.community.user = { id: 4, name: "rares" };

  const view = await upgradeView(ctx, new URLSearchParams());
  assert.equal(view.title, "genMed Pro");
  assert.ok(view.el.textContent.includes("399 RON"));
  assert.ok(view.el.textContent.includes("320 zile până la Rezidențiat"));

  // Checkout button disabled until OUG 34/2014 checkbox is ticked
  const submitBefore = view.el.byTestId("checkout-submit");
  assert.equal(submitBefore.disabled, true);

  const cb = view.el.byTestId("oug34-checkbox");
  cb.checked = true;
  cb.dispatchEvent({ type: "change" });
  const submitAfter = view.el.byTestId("checkout-submit");
  assert.equal(submitAfter.disabled, false);

  submitAfter.click();
  await new Promise((r) => setTimeout(r, 15));
  const checkoutCall = calls.find((c) => c.path === "/api/v1/billing/checkout");
  assert.ok(checkoutCall);
  assert.equal(checkoutCall.body.plan, "pro_season");
  assert.equal(checkoutCall.body.accepted_oug34_waiver, true);
  assert.ok(view.el.textContent.includes("Stripe test OK"));
});

test("homeView displays exam countdown and daily goal progress", async () => {
  const ctx = await makeTestContext();
  await ctx.data.setKV("study.dailyGoal", 40);
  const home = homeView(ctx);
  const card = home.el.byTestId("home-countdown");
  assert.ok(card);
  assert.ok(card.textContent.includes("zile până la Rezidențiat"));
  assert.ok(card.textContent.includes("0 / 40 grile"));
});

test("Rezidențiat loading tips are pure random (no exposed category/selector), greetings vary by time/goal, and setupView has editable count", async () => {
  const { STUDY_TIPS, TIP_CATEGORIES, pickTip, pickGreeting } = await import("../js/tips.js");
  const { loadingTip, tipCard } = await import("../js/ui.js");
  const { setupView } = await import("../js/views/tests.js");

  assert.deepEqual(Object.keys(TIP_CATEGORIES).sort(), ["invatare", "medicina", "strategie"]);
  for (const cat of Object.keys(TIP_CATEGORIES)) {
    assert.ok(STUDY_TIPS.filter((t) => t.category === cat).length >= 10);
  }
  assert.ok(STUDY_TIPS.every((t) => !t.text.includes("—")), "no em-dashes in tips");
  assert.ok(pickTip().text.length > 20);

  // Neither loadingTip nor tipCard exposes category filters or "Alt sfat" picker buttons
  const loader = loadingTip("Se încarcă grilele…");
  assert.ok(loader.textContent.includes("Se încarcă grilele…"));
  assert.ok(loader.textContent.includes("Sfat pentru Rezidențiat"));
  assert.equal(loader.querySelectorAll("button").length, 0);

  const card = tipCard();
  assert.ok(card.textContent.includes("Sfat pentru Rezidențiat"));
  assert.equal(card.querySelectorAll("button").length, 0);

  // Claude-style greetings adapt to time of day, name, and daily goal reached
  const early = pickGreeting({ hour: 6, name: "Rares", answeredToday: 0, random: () => 0.1 });
  assert.ok(early.title.includes("Rares"));
  const late = pickGreeting({ hour: 2, answeredToday: 0, random: () => 0.1 });
  assert.ok(late.title.length > 5 && late.subtitle.length > 10);
  const done = pickGreeting({ hour: 20, answeredToday: 50, dailyGoal: 50, random: () => 0.1 });
  assert.ok(done.subtitle.includes("50"));

  const ctx = await makeTestContext();
  const setup = setupView(ctx, "practice", new URLSearchParams());
  const numInput = setup.el.byTestId("setup-count");
  assert.ok(numInput);
  assert.equal(numInput.getAttribute("type"), "number");
  assert.ok(setup.el.textContent.includes("Pe loc (Antrenament)"));
  assert.ok(setup.el.textContent.includes("La final (Examen)"));
});

test("Candidate Profile 3-step onboarding tailors Home CTA/tiles and pre-filters Test Setup chapters", async () => {
  const { candidateHomePlan } = await import("../js/domain.js");
  const { profileOnboardingScreen, readProfile, saveProfile } = await import("../js/views/profile.js");
  const { setupView } = await import("../js/views/tests.js");

  // Stage tailoring rules
  assert.equal(candidateHomePlan({ stage: "prima_trecere" }).primaryCTA.href, "#/setup/pages");
  assert.equal(candidateHomePlan({ stage: "recapitulare" }).primaryCTA.href, "#/setup/practice");
  assert.equal(candidateHomePlan({ stage: "sprint_final" }).primaryCTA.href, "#/setup/exam");
  assert.equal(candidateHomePlan({ stage: "sprint_final" }, { wrongDue: 12 }).primaryCTA.href, "#/setup/wrong");

  // Interactive 3-step wizard saves stage, dailyGoal, and coveredChapters
  const ctx = await makeTestContext();
  let completed = false;
  const screen = profileOnboardingScreen(ctx, () => { completed = true; });
  screen.byTestId("stage-sprint_final").click();
  screen.byTestId("profile-next").click();
  assert.equal(screen.byTestId("profile-goal").value, "100");
  screen.byTestId("profile-next").click();
  screen.byTestId("profile-save").click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(completed, true);
  assert.equal(readProfile(ctx.data).stage, "sprint_final");
  assert.equal(readProfile(ctx.data).dailyGoal, 100);

  // Home reflects Sprint final CTA & stage pill
  const home = homeView(ctx);
  assert.ok(home.el.byTestId("home-stage-pill").textContent.includes("Sprint final"));
  assert.ok(home.el.byTestId("home-primary-cta").textContent.includes("simulare 950p"));

  // Covered chapters automatically pre-filter Test Setup
  await saveProfile(ctx.data, { stage: "recapitulare", dailyGoal: 50, coveredChapters: ["c7"] });
  const setup = setupView(ctx, "practice", new URLSearchParams());
  assert.ok(setup.el.textContent.includes("Din capitolele parcurse"));
  assert.ok(setup.el.textContent.includes("1 capitol ales"));
});
