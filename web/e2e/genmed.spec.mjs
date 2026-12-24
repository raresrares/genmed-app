import { test, expect } from "@playwright/test";

function attachErrorGuards(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 500) errors.push(`HTTP ${res.status()} on ${res.url()}`);
  });
  return errors;
}

async function completeOnboarding(page, { stage = "recapitulare", tickFirstChapter = false } = {}) {
  await page.goto("/genmed/");
  // 1. Medical disclaimer gate
  await expect(page.getByRole("heading", { name: "Înainte de a începe" })).toBeVisible();
  await page.locator('input[type="checkbox"]').check();
  await page.getByRole("button", { name: "Continuă" }).click();

  // 2. 3-step Candidate Profile onboarding
  await expect(page.getByTestId(`stage-${stage}`)).toBeVisible();
  await page.getByTestId(`stage-${stage}`).click();
  await page.getByTestId("profile-next").click();
  await expect(page.getByTestId("profile-goal")).toBeVisible();
  await page.getByTestId("profile-next").click();

  if (tickFirstChapter) {
    // Regression check: ticking a chapter must NOT narrow the .column container
    const col = page.locator("main.column");
    const widthBefore = (await col.boundingBox()).width;
    await page.getByRole("button", { name: /Cap\. 30\. Cardiologie/ }).click();
    const widthAfter = (await col.boundingBox()).width;
    expect(Math.abs(widthAfter - widthBefore)).toBeLessThan(2);
  }

  await page.getByTestId("profile-save").click();
  await expect(page.getByTestId("home-countdown")).toBeVisible();
}

test("landing and legal pages work under strict CSP with interactive CM demo and zero em-dashes", async ({ page }) => {
  const errors = attachErrorGuards(page);

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Rezidențiat");
  expect(await page.locator("body").innerText()).not.toContain("\u2014");

  // Interactive CM demo question (A, C, D = 5/5)
  await page.locator('.demo-opt[data-letter="A"]').click();
  await page.locator('.demo-opt[data-letter="C"]').click();
  await page.locator('.demo-opt[data-letter="D"]').click();
  await page.locator("#demo-check").click();
  await expect(page.locator("#demo-result")).toContainText("5 / 5 puncte");
  expect(await page.locator("#demo-result").innerText()).not.toContain("\u2014");

  for (const route of ["/termeni", "/confidentialitate"]) {
    await page.goto(route);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText.length).toBeGreaterThan(200);
    expect(bodyText).not.toContain("\u2014");
  }

  expect(errors).toEqual([]);
});

test("insecure HTTP origin: onboarding layout stability, random tips, full test runner, flashcard & results", async ({ page }) => {
  const errors = attachErrorGuards(page);

  await completeOnboarding(page, { stage: "recapitulare", tickFirstChapter: true });

  // Prove we are running in a real browser insecure HTTP context (same as http://100.69.14.55/genmed/)
  const ctxInfo = await page.evaluate(() => ({
    isSecureContext: window.isSecureContext,
    hasRandomUUID: typeof crypto?.randomUUID === "function",
  }));
  expect(ctxInfo.isSecureContext).toBe(false);
  expect(ctxInfo.hasRandomUUID).toBe(false);

  // Home: pure random tip card (no category badges or buttons inside), sub-tabs Azi / Manuale / Progres
  const tipCard = page.getByTestId("study-tip-card");
  await expect(tipCard).toBeVisible();
  expect(await tipCard.locator("button").count()).toBe(0);
  expect(await page.locator("body").innerText()).not.toContain("\u2014");

  await page.getByRole("radio", { name: "Manuale" }).click();
  await expect(page.getByText("Medicină internă")).toBeVisible();
  await page.getByRole("radio", { name: "Progres" }).click();
  await expect(page.getByText(/ADN-ul greșelilor/)).toBeVisible();

  // Navigate to Grile -> Antrenament -> create test (exercises uuid() on insecure HTTP + IndexedDB!)
  await page.goto("/genmed/#/setup/practice");
  await expect(page.getByTestId("setup-count")).toBeVisible();
  // Pre-filtered from covered chapters in onboarding
  await expect(page.getByText("Din capitolele parcurse")).toBeVisible();
  await page.getByRole("button", { name: /Începe/ }).click();

  // Inside Test Runner: hint, trap highlighter, strike-through with "×", answer, check, explanation
  await expect(page.getByTestId("runner-primary")).toBeVisible();
  await page.getByTestId("runner-hint").click();
  await expect(page.locator(".hint-box")).toBeVisible();
  await page.getByTestId("runner-traps").click();
  await page.getByTestId("strike-E").click();
  await expect(page.getByTestId("strike-E")).toHaveText("×");
  await expect(page.getByTestId("strike-E")).toHaveAttribute("aria-pressed", "true");

  await page.getByTestId("option-A").click();
  await page.getByTestId("option-B").click();
  await page.getByTestId("runner-primary").click(); // "Verifică"
  await expect(page.getByText("DE REȚINUT")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("\u2014");

  // Save a flashcard from the question (exercises uuid() + sheet + IndexedDB write)
  await page.getByRole("button", { name: "Flashcard" }).click();
  await page.locator(".sheet header button.strong").click();

  // Finish test via grid navigator -> verify Results + Specialty predictor
  await page.getByRole("button", { name: "Toate grilele" }).click();
  await page.getByRole("button", { name: "Încheie testul" }).click();
  await page.getByRole("button", { name: "Încheie și vezi rezultatele" }).click();
  await expect(page.getByText(/Unde intri azi\?/)).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("\u2014");

  expect(errors).toEqual([]);
});

test("search (including 2-letter acronyms), Cifre & Tabele, Active Recall, Flashcards, Notes, Account & Upgrade", async ({ page }) => {
  const errors = attachErrorGuards(page);

  await completeOnboarding(page, { stage: "prima_trecere", tickFirstChapter: false });

  // Search view: input must NOT be crushed by submit button; 2-letter acronym "IC" returns results
  await page.goto("/genmed/#/asistent?tab=search");
  const searchInput = page.getByTestId("search-input");
  const searchSubmit = page.getByTestId("search-submit");
  await expect(searchInput).toBeVisible();
  expect((await searchInput.boundingBox()).width).toBeGreaterThan(200);
  expect((await searchSubmit.boundingBox()).width).toBeLessThan(160);

  await searchInput.fill("IC");
  await searchSubmit.click();
  await expect(page.getByText("Secțiuni din manuale")).toBeVisible();
  await expect(page.getByText("Grile găsite")).toBeVisible();

  // Cifre, Doze & Tabele
  await page.goto("/genmed/#/cifre");
  await page.getByTestId("cutoff-reveal").click();
  await expect(page.getByTestId("cutoff-answer")).toBeVisible();
  await page.getByTestId("cutoff-known").click();

  // Active recall offline grading (exercises uuid() + IndexedDB)
  await page.goto("/genmed/#/recall?ch=c0");
  await page.locator("textarea").fill("Frecventa respiratorie peste 22, scor GCS sub 15 si tensiune sistolica sub 100 mmHg.");
  await page.getByRole("button", { name: "Evaluează" }).click();
  await expect(page.getByText(/idei acoperite/)).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("\u2014");

  // Notes: create a note on insecure HTTP (exercises uuid())
  await page.goto("/genmed/#/notite");
  await page.getByRole("button", { name: "Notiță nouă" }).click();
  await page.getByRole("textbox", { name: "Titlu" }).fill("Praguri qSOFA");
  await page.locator(".sheet textarea").fill("FR >= 22, GCS < 15, TAS <= 100");
  await page.locator(".sheet header button.strong").click();
  await expect(page.getByText("Praguri qSOFA")).toBeVisible();

  // Flashcards: create a deck + card + SM-2 review flip & grade (exercises uuid() + IndexedDB)
  await page.goto("/genmed/#/flashcarduri");
  await page.getByRole("button", { name: "Set nou" }).click();
  await page.getByLabel("Numele setului").fill("Cardio E2E");
  await page.locator(".sheet header button.strong").click();
  await page.getByRole("link", { name: /Cardio E2E/ }).click();
  await page.getByRole("button", { name: "Card nou" }).click();
  await page.locator(".sheet textarea").nth(0).fill("Prag HFrEF?");
  await page.locator(".sheet textarea").nth(1).fill("FEVS <= 40%");
  await page.locator(".sheet header button.strong").click();
  await expect(page.getByText("Prag HFrEF?")).toBeVisible();
  await page.getByRole("link", { name: /Repetă/ }).click();
  await page.getByRole("button", { name: "Arată răspunsul" }).click();
  await page.getByRole("button", { name: /Bine/ }).click();
  await expect(page.getByText("Gata pentru azi")).toBeVisible();

  // Book-Companion + Cloze + Mindmap render cleanly with zero console/page errors
  await page.goto("/genmed/#/companion/c7?from=1080&to=1085");
  await expect(page.getByText("Ce să subliniezi în carte")).toBeVisible();
  await page.goto("/genmed/#/completari?ch=c7");
  await expect(page.getByRole("button", { name: "Verifică" })).toBeVisible();
  await page.goto("/genmed/#/mindmap/c7");
  await expect(page.locator("svg.mindmap")).toBeVisible();

  // Account registration, Cloud Sync & Upgrade OUG 34/2014 checkbox
  await page.goto("/genmed/#/cont");
  await page.getByRole("radio", { name: "Cont nou" }).click();
  await page.getByLabel("Nume de utilizator").fill("e2estudent");
  await page.getByLabel("Email").fill("e2e@umf.ro");
  await page.getByLabel("Parolă").fill("parola12345");
  await page.getByRole("button", { name: "Creează contul" }).click();
  await expect(page.getByText("e2estudent")).toBeVisible();
  await page.getByRole("button", { name: /Sincronizează progresul/ }).click();
  await expect(page.locator(".toast")).toContainText("sincronizat");

  await page.goto("/genmed/#/abonament");
  await expect(page.getByTestId("checkout-submit")).toBeDisabled();
  await page.getByTestId("oug34-checkbox").check();
  await expect(page.getByTestId("checkout-submit")).toBeEnabled();

  expect(errors).toEqual([]);
});
