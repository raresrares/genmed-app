// genMed Pro Upgrade & Countdown Season Pass checkout (Web Stripe + OUG 34/2014 Art. 16 lit. m compliance).
import { h, redraw, surface, group, cell, button, pill } from "../ui.js";
import { icon } from "../icons.js";
import { examCountdown, DEFAULT_EXAM_DATE, shortDate } from "../domain.js";

const FALLBACK_PRICING = () => {
  const { examDate, daysLeft } = examCountdown(DEFAULT_EXAM_DATE);
  const season = Math.max(129, Math.min(449, Math.round(daysLeft * 1.6)));
  return {
    exam_date: examDate,
    days_left: daysLeft,
    monthly_ron: 59,
    season_ron: season,
    currency: "RON",
    free_limits: { questions_per_day: 60, ai_per_day: 5 },
    pro_limits: { questions_per_day: null, ai_per_day: 80 },
  };
};

const FEATURES = [
  ["Toate cele 39 de capitole (12.310+ grile verificate)", "2 capitole preview", "Toate 39"],
  ["Simulări oficiale 950p & proiecție specialități", "Nelimitat (preview)", "Nelimitat"],
  ["Book-Companion pe paginile tipărite + Cifre & Tabele", "Preview", "Complet"],
  ["UAsk AI (răspunsuri cu pagină exactă din manuale)", "5 / zi", "80 / zi"],
  ["Sincronizare cloud Web ↔ iPhone / iPad + Export Anki", "Inclus", "Inclus"],
];

export async function upgradeView(ctx, query) {
  const { community } = ctx;
  const body = h("div", { class: "stack", style: { paddingTop: "8px" } });
  const checkoutState = query?.get("checkout");

  let pricing = FALLBACK_PRICING();
  let selectedPlan = "pro_season";
  let acceptedOug = false;
  let busy = false;
  let statusMsg = checkoutState === "success"
    ? "Plata a fost înregistrată! Reîncărcăm statusul genMed Pro…"
    : checkoutState === "cancel"
      ? "Plata a fost anulată. Poți reveni oricând."
      : null;
  let errorMsg = null;

  if (checkoutState === "success") {
    community.refresh().then(() => {
      if (community.entitlement?.tier && community.entitlement.tier !== "free") {
        statusMsg = "genMed Pro este activ pe contul tău! Toate cele 39 de capitole sunt deblocate.";
      }
      draw();
    }).catch(() => {});
  }

  try {
    pricing = await community.fetchPricing();
  } catch {
    /* keep deterministic fallback pricing when offline */
  }

  async function startCheckout() {
    errorMsg = null;
    if (!community.signedIn) {
      errorMsg = "Autentifică-te sau creează un cont gratuit înainte de plată, pentru a lega abonamentul de contul tău Web + iOS.";
      draw();
      return;
    }
    if (!acceptedOug) {
      errorMsg = "Bifează acordul OUG 34/2014 art. 16 lit. m pentru livrarea imediată a conținutului digital.";
      draw();
      return;
    }
    busy = true;
    draw();
    try {
      const res = await community.createCheckout(selectedPlan, acceptedOug);
      if (res.checkout_url) {
        location.href = res.checkout_url;
        return;
      }
      statusMsg = res.message ?? "Plata Stripe va fi activată în curând pe acest server.";
    } catch (e) {
      errorMsg = e.message;
    } finally {
      busy = false;
      draw();
    }
  }

  function planCard(id, title, priceText, subtitle, badgeText) {
    const active = selectedPlan === id;
    return h("button", {
      type: "button",
      "data-testid": `plan-${id}`,
      "aria-pressed": String(active),
      class: "surface",
      style: {
        textAlign: "left",
        cursor: "pointer",
        width: "100%",
        borderColor: active ? "var(--accent)" : "var(--border)",
        borderWidth: active ? "2px" : "1px",
        background: active ? "color-mix(in srgb, var(--accent) 6%, var(--surface))" : "var(--surface)",
      },
      on: { click: () => { selectedPlan = id; errorMsg = null; draw(); } },
    },
      h("div", { class: "row", style: { alignItems: "center", gap: "8px", flexWrap: "wrap" } },
        h("span", { class: "headline", text: title }),
        badgeText ? pill(badgeText, { tint: "var(--terracotta)" }) : null,
        h("span", { class: "spacer" }),
        h("span", { style: { font: "700 22px var(--rounded)", color: "var(--accent)" }, text: priceText })),
      h("div", { class: "footnote", style: { marginTop: "6px" }, text: subtitle }));
  }

  function draw() {
    const isPro = community.entitlement?.tier && community.entitlement.tier !== "free";
    const expTxt = community.entitlement?.expires_at ? ` · valabil până la ${shortDate(community.entitlement.expires_at * 1000)}` : "";

    const checkInput = h("input", {
      type: "checkbox",
      "data-testid": "oug34-checkbox",
      checked: acceptedOug,
      on: { change: () => { acceptedOug = checkInput.checked; errorMsg = null; draw(); } },
    });

    redraw(body,
      statusMsg ? surface({ style: { borderColor: "var(--accent)", background: "color-mix(in srgb, var(--accent) 8%, var(--surface))" } },
        h("div", { class: "row", style: { gap: "10px" } },
          h("span", { style: { color: "var(--accent)" } }, icon("checkCircle", 22)),
          h("div", { text: statusMsg }))) : null,

      isPro ? surface({ class: "stack", style: { gap: "8px", borderColor: "var(--success)" } },
        h("div", { class: "row", style: { gap: "10px" } },
          h("span", { style: { color: "var(--success)" } }, icon("seal", 26)),
          h("div", {},
            h("div", { class: "headline", text: `genMed Pro activ (${community.entitlement.tier})` }),
            h("div", { class: "footnote", text: `Acces complet la cele 39 de capitole, 80 întrebări UAsk AI/zi și sync Web ↔ iOS${expTxt}.` })))) : null,

      surface({ class: "stack", style: { gap: "6px" } },
        h("div", { class: "row", style: { gap: "8px", flexWrap: "wrap" } },
          pill(`${pricing.days_left} zile până la Rezidențiat`, { tint: "var(--terracotta)" }),
          pill(`Data examenului: ${pricing.exam_date}`, { tint: "var(--text-2)" })),
        h("h2", { class: "headline", style: { margin: "4px 0 0", fontSize: "21px" }, text: "Deblochează toate cele 39 de capitole și UAsk AI" }),
        h("p", { class: "secondary", style: { margin: 0 }, text: "Prețul Season Pass scade zilnic pe măsură ce se apropie examenul. Un singur abonament funcționează sincronizat pe Web și pe iPhone/iPad." })),

      !isPro ? h("div", { class: "stack", style: { gap: "10px" } },
        planCard(
          "pro_season",
          "Season Pass (până la examen)",
          `${pricing.season_ron} RON`,
          `Plată unică · acces nelimitat până la ${pricing.exam_date} (+7 zile) · fără reînnoire automată.`,
          "Recomandat",
        ),
        planCard(
          "pro_monthly",
          "Abonament Lunar",
          `${pricing.monthly_ron} RON / lună`,
          "Reînnoire lunară flexibilă · poți anula oricând cu un click.",
          null,
        )) : null,

      group("Ce include genMed Pro", FEATURES.map(([feat, freeVal, proVal]) =>
        h("div", { class: "cell", style: { gap: "10px" } },
          h("div", { class: "grow" },
            h("div", { style: { fontWeight: "500" }, text: feat }),
            h("div", { class: "caption", text: `Free: ${freeVal}` })),
          pill(proVal, { tint: "var(--accent)" })))),

      !isPro ? surface({ class: "stack", style: { gap: "12px" } },
        !community.signedIn ? h("div", { class: "row", style: { gap: "10px", flexWrap: "wrap" } },
          h("div", { class: "footnote", style: { flex: "1" }, text: "Autentifică-te întâi pentru ca accesul Pro să se lege automat de contul tău Web + iOS." }),
          h("a", { href: "#/cont", class: "btn secondary", style: { width: "auto" }, text: "Conectează-te" })) : null,
        h("label", { class: "checkbox" },
          checkInput,
          h("span", {
            class: "footnote",
            text: "Solicit furnizarea imediată a conținutului digital genMed Pro și confirm că am luat la cunoștință pierderea dreptului de retragere de 14 zile după activarea accesului (OUG 34/2014 art. 16 lit. m).",
          })),
        errorMsg ? h("p", { class: "err", role: "alert", style: { margin: 0 }, text: errorMsg }) : null,
        button(
          busy ? "Se inițiază plata…" : selectedPlan === "pro_season" ? `Activează Season Pass · ${pricing.season_ron} RON` : `Activează Lunar · ${pricing.monthly_ron} RON/lună`,
          startCheckout,
          { disabled: busy || !acceptedOug, testid: "checkout-submit" },
        ),
        h("div", { class: "caption", style: { textAlign: "center" } },
          "Plată securizată prin Stripe · ",
          h("a", { href: "/termeni", target: "_blank", rel: "noopener", text: "Termeni și condiții" }),
          " · ",
          h("a", { href: "/confidentialitate", target: "_blank", rel: "noopener", text: "Confidențialitate" }),
          " · ",
          h("a", { href: "https://anpc.ro/ce-este-sal/", target: "_blank", rel: "noopener", text: "ANPC SAL" }))) : null);
  }

  draw();
  return { title: "genMed Pro", large: true, tab: "setari", reading: true, el: body, onLeave: community.onChange(draw) };
}
