(() => {
  // 1. Live Countdown Season Pass pricing hydration from /api/v1/billing/pricing
  fetch("/api/v1/billing/pricing", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((p) => {
      if (!p) return;
      const set = (id, text) => {
        const el = document.getElementById(id);
        if (el && text != null) el.textContent = text;
      };
      set("days-left-badge", `${p.days_left} zile până la Rezidențiat (${p.exam_date})`);
      set("season-price", `${p.season_ron} RON`);
      set("monthly-price", `${p.monthly_ron} RON / lună`);
      set("season-sub", `Plată unică · acces nelimitat până la ${p.exam_date} (+7 zile)`);
    })
    .catch(() => {});

  // 2. Live stats hydration from /health
  fetch("/health", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((h) => {
      if (!h || !h.questions) return;
      const qEl = document.getElementById("stat-questions");
      if (qEl) qEl.textContent = Number(h.questions).toLocaleString("ro-RO");
      const cEl = document.getElementById("stat-chapters");
      if (cEl && h.chapters) cEl.textContent = String(h.chapters);
    })
    .catch(() => {});

  // 3. Interactive Rezidențiat CM sample question
  const CORRECT = new Set(["A", "C", "D"]);
  const RATIONALES = {
    A: "Corect — FR ≥ 22/min este unul dintre cele 3 criterii clinice qSOFA la patul bolnavului.",
    B: "Fals — pragul qSOFA pentru hipotensiune este TAS ≤ 100 mmHg, nu ≤ 120 mmHg.",
    C: "Corect — alterarea statusului mental (scor Glasgow < 15) completează triada qSOFA.",
    D: "Corect — TAS ≤ 100 mmHg este criteriul hemodinamic al scorului qSOFA (Sepsis-3).",
    E: "Fals — lactatul seric nu intră în scorul rapid qSOFA (intră în definiția șocului septic > 2 mmol/L).",
  };
  const LETTERS = ["A", "B", "C", "D", "E"];
  const selected = new Set();
  let revealed = false;

  const opts = [...document.querySelectorAll(".demo-opt")];
  const checkBtn = document.getElementById("demo-check");
  const resetBtn = document.getElementById("demo-reset");
  const resultBox = document.getElementById("demo-result");

  function renderDemo() {
    for (const btn of opts) {
      const L = btn.dataset.letter;
      btn.classList.remove("selected", "correct", "wrong");
      btn.setAttribute("aria-pressed", String(selected.has(L)));
      if (!revealed) {
        if (selected.has(L)) btn.classList.add("selected");
      } else {
        if (CORRECT.has(L)) btn.classList.add("correct");
        else if (selected.has(L)) btn.classList.add("wrong");
      }
    }
    if (checkBtn) checkBtn.disabled = revealed || selected.size === 0;
  }

  for (const btn of opts) {
    btn.addEventListener("click", () => {
      if (revealed) return;
      const L = btn.dataset.letter;
      if (selected.has(L)) selected.delete(L);
      else selected.add(L);
      renderDemo();
    });
  }

  if (checkBtn && resultBox) {
    checkBtn.addEventListener("click", () => {
      revealed = true;
      const validCM = selected.size >= 2 && selected.size <= 4;
      const pts = validCM ? LETTERS.filter((L) => selected.has(L) === CORRECT.has(L)).length : 0;
      const exact = pts === 5;
      resultBox.hidden = false;
      resultBox.textContent = "";

      const head = document.createElement("strong");
      head.textContent = exact
        ? `Punctaj oficial CM: 5 / 5 puncte — Răspuns complet corect! (A, C, D)`
        : !validCM
          ? `Punctaj oficial CM: 0 / 5 puncte (la CM se bifează 2–4 variante; corect: A, C, D)`
          : `Punctaj oficial CM: ${pts} / 5 puncte (variante corecte: A, C, D)`;
      resultBox.appendChild(head);

      const ref = document.createElement("div");
      ref.className = "fs13 mt6 muted";
      ref.textContent = "Referință manual tipărit: Kumar & Clark — Cap. 8 Sepsis, p. 199 (criterii Sepsis-3 / qSOFA).";
      resultBox.appendChild(ref);

      const ul = document.createElement("ul");
      for (const L of LETTERS) {
        const li = document.createElement("li");
        li.textContent = `${L}. ${RATIONALES[L]}`;
        ul.appendChild(li);
      }
      resultBox.appendChild(ul);
      renderDemo();
    });
  }

  if (resetBtn && resultBox) {
    resetBtn.addEventListener("click", () => {
      selected.clear();
      revealed = false;
      resultBox.hidden = true;
      renderDemo();
    });
  }

  renderDemo();
})();
