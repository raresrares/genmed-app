// Medical disclaimer, privacy policy and sources. Mirrors Features/Legal/*.swift; the texts differ from iOS only where
// the browser works differently (where data is stored, how the session is kept, how content arrives).
import { h, surface, group, cell, button, logo } from "../ui.js";
import { icon } from "../icons.js";
import { count, shortDate } from "../domain.js";

/** Bump when the text changes materially; students then see and accept it again. */
export const DISCLAIMER_VERSION = 1;

const DISCLAIMER = [
  ["Scop exclusiv educațional", "crossCase", "genMed te ajută să te pregătești pentru examenul de rezidențiat. Nu oferă sfaturi medicale, diagnostic sau tratament și nu înlocuiește judecata clinică."],
  ["Nu folosi aplicația pentru decizii medicale", "warning", "Pentru orice problemă de sănătate, a ta sau a unui pacient, consultă un medic calificat. În caz de urgență sună la 112."],
  ["Conținut generat automat", "sparkles", "Grilele, explicațiile, rezumatele și hărțile mentale au fost scrise de modele de inteligență artificială pornind de la manualele din bibliografie și pot conține erori. Fiecare grilă indică pasajul din manual pe care se bazează: verifică întotdeauna în manual."],
  ["Datele tale rămân în browser", "lock", "Progresul, notițele și flashcardurile sunt salvate doar în acest browser, pe acest dispozitiv. Nu colectăm date de sănătate și nu folosim urmărire publicitară."],
];

const disclaimerBlocks = () => DISCLAIMER.map(([title, iconName, text]) => surface({ class: "row", style: { alignItems: "flex-start", gap: "12px" } },
  h("span", { style: { color: "var(--terracotta)" } }, icon(iconName, 24)),
  h("div", {}, h("h2", { class: "headline", style: { margin: "0 0 4px" }, text: title }), h("div", { class: "secondary", text }))));

/** First-launch gate: cannot be skipped; onAccept saves the acceptance. */
export function disclaimerScreen(onAccept) {
  const error = h("p", { class: "err", role: "alert", style: { margin: 0 } });
  const go = button("Continuă", async () => {
    go.disabled = true;
    try { await onAccept(); } catch (e) { error.textContent = `Acceptul nu a putut fi salvat: ${e.message}`; go.disabled = false; }
  }, { disabled: true });
  const check = h("input", { type: "checkbox", on: { change: () => { go.disabled = !check.checked; } } });
  return h("main", { class: "column stack", style: { maxWidth: "640px", gap: "16px", paddingTop: "32px" } },
    logo(72), h("h1", { class: "largetitle", style: { margin: 0 }, text: "Înainte de a începe" }), disclaimerBlocks(),
    h("label", { class: "checkbox" }, check, h("span", { text: "Am citit și înțeleg că genMed este doar un instrument de învățare." })), error, go);
}

export const disclaimerView = () => ({ title: "Avertisment medical", tab: "setari", reading: true, el: h("div", { class: "stack", style: { paddingTop: "8px" } }, disclaimerBlocks()) });

const PRIVACY = [
  ["Pe scurt", "genMed nu colectează date personale de sănătate (PHI), nu are reclame, nu folosește instrumente de analiză sau urmărire de la terți și nu vinde date."],
  ["Ce se păstrează în browser", "Testele, răspunsurile, notițele, flashcardurile, grilele tale și încercările de active recall sunt salvate local, în baza de date a browserului (IndexedDB). Le poți exporta sau șterge oricând din Setări › Datele mele. Dacă ștergi datele de navigare ale acestui site, se șterg și ele."],
  ["Ce primește serverul", "Pagina, grilele și capitolele sunt descărcate de pe serverul genMed de la care ai deschis aplicația. Progresul tău nu îi este trimis."],
  ["Comunitatea (opțional)", "Doar dacă îți creezi un cont pe acest server și marchezi o grilă ca „partajată”, acea grilă și numele tău de utilizator îi sunt trimise, ca să le vadă ceilalți studenți. Grilele private nu părăsesc browserul. Parola nu este salvată în browser; sesiunea este păstrată într-un cookie pe care scripturile paginii nu îl pot citi."],
  ["Evaluarea AI", "Evaluarea automată rulează integral în browser. Dacă alegi evaluarea pe server, răspunsul tău la active recall este trimis serverului, care îl păstrează în istoricul contului tău."],
  ["Diagnostic", "Jurnalul aplicației rămâne în browser. Îl trimiți doar dacă alegi tu să îl descarci din Setări › Diagnostic și să îl partajezi."],
  ["Nu introduce date despre pacienți", "Nu scrie în notițe sau grile informații care pot identifica un pacient."],
];

export const privacyView = () => ({
  title: "Confidențialitate", tab: "setari", reading: true,
  el: h("div", { class: "stack", style: { paddingTop: "8px" } },
    ...PRIVACY.map(([title, text]) => surface({}, h("h2", { class: "headline", style: { margin: "0 0 6px" }, text: title }), h("div", { class: "secondary", text }))),
    surface({ class: "stack", style: { gap: "6px" } },
      h("h2", { class: "headline", style: { margin: 0 }, text: "Documente legale & Protecția consumatorilor (ANPC)" }),
      h("div", { class: "row", style: { gap: "12px", flexWrap: "wrap" } },
        h("a", { href: "/termeni", target: "_blank", rel: "noopener", text: "Termeni și condiții (OUG 34/2014)" }),
        h("a", { href: "/confidentialitate", target: "_blank", rel: "noopener", text: "Politica GDPR completă" }),
        h("a", { href: "https://anpc.ro/ce-este-sal/", target: "_blank", rel: "noopener", text: "ANPC — SAL" }),
        h("a", { href: "https://ec.europa.eu/consumers/odr", target: "_blank", rel: "noopener", text: "Soluționarea Online a Litigiilor (SOL)" })))),
});

/** "Referințe și surse": the bibliography every learning item cites, and how the content was produced. */
export function sourcesView(ctx) {
  const { content } = ctx;
  const index = content.index;
  const built = Date.parse(index.builtAt ?? "");
  const info = (title, text) => h("div", { class: "cell", style: { display: "block" } }, h("div", { style: { fontWeight: "600", fontSize: "15px" }, text: title }), h("div", { class: "footnote", text }));
  return {
    title: "Referințe și surse", large: true, tab: "studiu",
    el: h("div", {},
      surface({}, h("p", { style: { margin: 0 }, text: "genMed este un instrument original de antrenament aliniat la tematica oficială a examenului de Rezidențiat (Editura Hipocrate, 2021) și la Erata Ministerului Sănătății. Aplicația nu reproduce textul manualelor — fiecare grilă și card de concept indică pagina exactă din manualul tipărit pentru studiu cu cartea pe birou." })),
      group("Bibliografie oficială (doar referințe de pagină)", content.books.map((b) => cell({ href: `#/carte/${b.id}`, title: b.title, subtitle: `${b.field} · ${count(content.chaptersInBook(b.id).length, "capitol", "capitole")}` })),
        "Paginile indicate sunt numerele reale de pagină din edițiile tipărite incluse în tematica oficială a Ministerului Sănătății."),
      group("Metodologie și verificare", [
        info("Grile & Analiză pe variante", `Grile originale CS/CM și integrative create din tematica oficială (${index.questionModel ?? "validare duală"}), cu obiective de 10 secunde, indicii clinice și trimitere la pagina din manual.`),
        info("Concepte, Sinteze & Tabele", `Sinteze originale, carduri de concept, praguri numerice și fraze clinice de completat — fără reproducerea textului protejat al cărților.`),
        info("Erata MS & Raportare rapidă", `Aliniere: ${index.erataVersion ?? "MS-2026"}. Orice grilă suspectă poate fi raportată într-un click direct din ecranul de corectură.`),
      ]),
      group("Versiunea conținutului", [
        cell({ title: "Versiune", detail: index.version ?? "–" }), cell({ title: "Generat", detail: Number.isFinite(built) ? shortDate(built) : "–" }),
        cell({ title: "Grile", detail: String(content.questions.size) }),
        content.dropped ? cell({ title: "Grile excluse (format invalid)", detail: String(content.dropped) }) : null,
      ])),
  };
}
