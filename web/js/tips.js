// Curated Romanian Rezidențiat loading-screen & study tips across 3 categories:
// 1) medicină (High-Yield clinical pearls & exam traps)
// 2) învățare (Evidence-based learning behaviours)
// 3) strategie (Romanian Rezidențiat exam-day tactics & psychology)
// Mirrored 1:1 in iOS GenMed/Domain/StudyTips.swift.

export const TIP_CATEGORIES = {
  medicina: { id: "medicina", label: "Medicină", tint: "var(--accent)" },
  invatare: { id: "invatare", label: "Învățare", tint: "var(--terracotta)" },
  strategie: { id: "strategie", label: "Strategie examen", tint: "var(--success)" },
};

export const STUDY_TIPS = [
  // --- 1. Medicină (High-Yield) ---
  {
    id: "m1", category: "medicina",
    text: "qSOFA are 3 criterii: FR ≥ 22/min, GCS < 15 și TAS ≤ 100 mmHg. Lactatul > 2 mmol/L intră la șoc septic, nu în qSOFA.",
  },
  {
    id: "m2", category: "medicina",
    text: "În insuficiența cardiacă, HFrEF înseamnă FEVS ≤ 40%. Beta-blocantele se pornesc doar la pacient stabil, fără congestie acută.",
  },
  {
    id: "m3", category: "medicina",
    text: "Criterii Light pentru exsudat pleural: proteine lichid/ser > 0,5, LDH lichid/ser > 0,6 sau LDH lichid > 2/3 din limita normală a serului. Ajunge un singur criteriu.",
  },
  {
    id: "m4", category: "medicina",
    text: "Triada Charcot (colangită acută): febră cu frison, icter și durere în hipocondrul drept. Cu hipotensiune și confuzie devine pentada Reynolds.",
  },
  {
    id: "m5", category: "medicina",
    text: "Hiperkaliemie cu modificări EKG (unde T înalte, QRS lărgit): primul gest este gluconatul de calciu i.v. pentru stabilizarea membranei, nu scăderea K+.",
  },
  {
    id: "m6", category: "medicina",
    text: "Boala Crohn prinde transmural orice segment din tractul digestiv, discontinuu. RCUH afectează doar mucoasa, continuu, pornind din rect.",
  },
  {
    id: "m7", category: "medicina",
    text: "Diagnostic diabet zaharat: HbA1c ≥ 6,5% (48 mmol/mol), glicemie à jeun ≥ 126 mg/dL sau la 2h TTGO ≥ 200 mg/dL. Fără simptome tipice, testul se repetă.",
  },
  {
    id: "m8", category: "medicina",
    text: "În pancreatita acută, lipaza e mai specifică și rămâne crescută mai mult decât amilaza. Valoarea enzimelor nu arată severitatea.",
  },
  {
    id: "m9", category: "medicina",
    text: "Pericardita acută dă supradenivelare ST difuză, concavă în sus, cu subdenivelare PR. În STEMI, modificările urmează un teritoriu coronarian și au imagini în oglindă.",
  },
  {
    id: "m10", category: "medicina",
    text: "Corectarea prea rapidă a hiponatremiei cronice (> 8-10 mmol/L în 24h) poate duce la demielinizare osmotică.",
  },
  {
    id: "m11", category: "medicina",
    text: "În embolia pulmonară, D-dimerii exclud diagnosticul doar la probabilitate mică sau medie. La probabilitate mare se face direct angio-CT.",
  },
  {
    id: "m12", category: "medicina",
    text: "CURB-65 în pneumonia comunitară: Confuzie, Uree > 7 mmol/L, FR ≥ 30/min, TA < 90/60 mmHg, vârstă ≥ 65 ani. De la 2 puncte în sus se ia în calcul internarea.",
  },

  // --- 2. Învățare (Learning Behaviours) ---
  {
    id: "l1", category: "invatare",
    text: "Închide manualul după fiecare subcapitol și scrie 5 idei din memorie. Retenția e mult mai bună decât la recitit.",
  },
  {
    id: "l2", category: "invatare",
    text: "Nu sublinia pagini întregi. Marchează doar pragurile numerice, excepțiile, prima linie de tratament și diferențele dintre boli apropiate.",
  },
  {
    id: "l3", category: "invatare",
    text: "7-8 ore de somn după o zi de învățat valorează mai mult decât o noapte trasă cu cafea.",
  },
  {
    id: "l4", category: "invatare",
    text: "Când greșești o grilă, notează de ce: ai uitat un prag, ai sărit o negație sau ai bifat prea multe variante? Corectează greșeala, nu doar grila.",
  },
  {
    id: "l5", category: "invatare",
    text: "Combină 2 capitole diferite în aceeași zi (de exemplu Cardio și Chirurgie). Rămâi mai atent decât la ore întregi din același subiect.",
  },
  {
    id: "l6", category: "invatare",
    text: "50 de minute de concentrare cu telefonul în altă cameră, apoi 10 minute pauză. Ritmul ține mai ușor până seara.",
  },
  {
    id: "l7", category: "invatare",
    text: "Repetă grilele greșite la 1, 3 și 7 zile. Reamintirea chiar înainte să uiți fixează cel mai bine informația.",
  },
  {
    id: "l8", category: "invatare",
    text: "Fă flashcarduri scurte: o întrebare, o cifră sau un criteriu. Cardurile lungi ajung să fie sărite.",
  },
  {
    id: "l9", category: "invatare",
    text: "Fă grile încă din prima trecere, pe paginile citite azi. Vezi imediat ce detalii chiar se dau la examen.",
  },
  {
    id: "l10", category: "invatare",
    text: "50 de grile făcute atent pe zi înseamnă 1.500 pe lună. Ritmul constant bate maratoanele de weekend.",
  },
  {
    id: "l11", category: "invatare",
    text: "Încearcă să explici un mecanism cu voce tare, în 30 de secunde. Unde te blochezi, acolo mai trebuie citit.",
  },
  {
    id: "l12", category: "invatare",
    text: "Uită-te din când în când la capitolele unde pierzi cele mai multe puncte. Acolo recuperezi cel mai repede.",
  },

  // --- 3. Strategie de examen (Rezidențiat) ---
  {
    id: "s1", category: "strategie",
    text: "200 de grile în 4 ore înseamnă cam 72 de secunde pe grilă. Lasă 25-30 de minute la final pentru îmbulinat și verificat.",
  },
  {
    id: "s2", category: "strategie",
    text: "La Complement Multiplu (CM), dacă bifezi 1 variantă sau toate 5 primești 0 puncte. Verifică să ai mereu între 2 și 4 bife.",
  },
  {
    id: "s3", category: "strategie",
    text: "Citește de două ori finalul enunțului. Cuvinte ca „cu excepția”, „falsă” sau „NU” schimbă tot răspunsul.",
  },
  {
    id: "s4", category: "strategie",
    text: "Taie variantele sigur false pe măsură ce citești. La CM e mult mai ușor să decizi când rămân 2-3 opțiuni.",
  },
  {
    id: "s5", category: "strategie",
    text: "La CM nu bifa o variantă doar ca să iasă 3. Fiecare literă e un Adevărat/Fals de 1 punct: bifează doar dacă ești destul de sigur.",
  },
  {
    id: "s6", category: "strategie",
    text: "Nu sta mai mult de 2 minute pe o grilă. Pune steguleț și revino după ce iei punctele ușoare.",
  },
  {
    id: "s7", category: "strategie",
    text: "În ultimele 2 luni, dă simulările dimineața la ora 10:00, la fel ca în ziua examenului.",
  },
  {
    id: "s8", category: "strategie",
    text: "Ai grijă la cuvinte absolute („exclusiv”, „întotdeauna”, „niciodată”). De multe ori sunt capcane, cu excepția criteriilor fixe din manual.",
  },
  {
    id: "s9", category: "strategie",
    text: "Nu schimba primul răspuns la final decât dacă îți amintești clar regula din manual. Schimbările făcute pe grabă strică des scorul.",
  },
  {
    id: "s10", category: "strategie",
    text: "Verifică unitățile de măsură din variante (mg/dL vs mmol/L, mL vs L, ore vs zile). Acolo se pierd puncte ușor.",
  },
  {
    id: "s11", category: "strategie",
    text: "Capitolele scurte și dense (Sepsis, ATI, Urgențe) aduc multe puncte raportat la pagini. Nu le lăsa pe ultima săptămână.",
  },
  {
    id: "s12", category: "strategie",
    text: "Verifică și Erata oficială a Ministerului Sănătății. O singură cifră corectată acolo poate schimba o grilă.",
  },
];

let lastTipIdx = -1;

/** Picks a random tip from the full pool (medicină, învățare, strategie), avoiding immediate repeats. */
export function pickTip(random = Math.random) {
  let idx = Math.floor(random() * STUDY_TIPS.length);
  if (STUDY_TIPS.length > 1 && idx === lastTipIdx) idx = (idx + 1) % STUDY_TIPS.length;
  lastTipIdx = idx;
  return STUDY_TIPS[idx];
}

// ---------------------------------------------------------------- Dynamic Romanian greetings

const GREETINGS_BY_SLOT = {
  earlyMorning: [
    ["Bună dimineața{n}.", "E liniște la ora asta. De unde începem?"],
    ["De dimineață{n}.", "20 de minute acum fac cât o oră mai târziu."],
    ["Cafeaua e gata{n}?", "Începem ușor cu un set scurt."],
    ["Bună dimineața{n}.", "Cu ce capitol deschidem ziua?"],
    ["Bună dimineața{n}.", "Câteva grile înainte să înceapă ziua."],
    ["Matinal azi{n}.", "Ce vrei să fixezi cât ești odihnit?"],
  ],
  morning: [
    ["Bună dimineața{n}.", "Exact ora de examen. Cu ce capitol începem?"],
    ["Bine ai revenit{n}.", "Care e primul capitol de pe listă azi?"],
    ["Bună dimineața{n}.", "Începem cu câteva grile sau deschidem un capitol?"],
    ["Spor la treabă{n}.", "Nu trebuie totul azi. Doar blocul de acum."],
    ["Dimineață bună{n}.", "De unde reluăm azi?"],
    ["Salut{n}.", "Ce ai în plan pentru azi?"],
    ["Bună dimineața{n}.", "Un capitol clar și un set de grile. Începem?"],
  ],
  afternoon: [
    ["Bună ziua{n}.", "Un set scurt merge bine după prânz."],
    ["Salut{n}.", "Fără grabă. Alegem următorul capitol?"],
    ["Bine ai revenit{n}.", "Ce recapitulăm azi?"],
    ["Bună ziua{n}.", "Gata pentru o sesiune scurtă?"],
    ["Salut{n}.", "Câteva grile acum țin ritmul până seara."],
    ["Bună ziua{n}.", "20 de minute de grile chiar acum?"],
    ["Salut{n}.", "Alege un capitol și vedem ce mai trebuie fixat."],
    ["Hai că merge{n}.", "De unde continuăm?"],
  ],
  evening: [
    ["Bună seara{n}.", "Seara merge bine pentru repetat greșelile."],
    ["Bună seara{n}.", "Un set scurt înainte de pauză?"],
    ["Pe final de zi{n}.", "Câteva praguri sau flashcarduri înainte să închizi?"],
    ["Salut{n}.", "Ce mai punem la punct azi?"],
    ["Bună seara{n}.", "10 minute de recapitulare ușoară?"],
    ["Seară liniștită{n}.", "Mai facem un set mic, fără grabă?"],
    ["Bine ai revenit{n}.", "Încheiem ziua cu câteva grile?"],
    ["Bună seara{n}.", "Cu ce capitol terminăm azi?"],
  ],
  lateNight: [
    ["Încă treaz{n}?", "Facem un set scurt, apoi la somn."],
    ["Tura de noapte{n}.", "Un set mic și clar, fără să te obosești."],
    ["Liniște totală{n}.", "Câteva grile sau flashcarduri, apoi pauză."],
    ["Târziu azi{n}.", "Încă 10 minute de recapitulare?"],
    ["Nu uita de somn{n}.", "Un set rapid acum și gata pe azi."],
  ],
};

const GOAL_REACHED_SUBTITLES = [
  "Ținta de azi ({a}/{t}) e bifată. Ce mai faci acum e în plus.",
  "Ai atins obiectivul zilei ({a} grile). Poți trece prin câteva flashcarduri.",
  "Gata pe azi ({a}/{t} grile). Bine lucrat.",
  "Obiectiv complet ({a} grile azi).",
];

const IN_PROGRESS_SUBTITLES = [
  "Ai făcut deja {a} azi. Continuăm?",
  "Ritm bun: {a} azi.",
  "{a} azi. Mai facem un set?",
  "Până acum: {a} azi. De unde reluăm?",
];

const STREAK_SUBTITLES = [
  "{s} zile la rând. Continuăm azi?",
  "Ziua {s} la rând. Cu ce începem?",
  "Serie de {s} zile. Ce reluăm azi?",
];

let lastGreetingSig = "";

/** Picks a warm, varied, Claude-style Romanian greeting adapting to time of day, name, streak & today's progress. */
export function pickGreeting({ hour = new Date().getHours(), name = null, answeredToday = 0, dailyGoal = 50, streak = 0, random = Math.random } = {}) {
  const slot = hour >= 5 && hour < 9 ? "earlyMorning"
    : hour >= 9 && hour < 12 ? "morning"
    : hour >= 12 && hour < 18 ? "afternoon"
    : hour >= 18 && hour < 23 ? "evening"
    : "lateNight";

  const list = GREETINGS_BY_SLOT[slot];
  let idx = Math.floor(random() * list.length);
  if (list.length > 1 && `${slot}:${idx}` === lastGreetingSig) idx = (idx + 1) % list.length;
  lastGreetingSig = `${slot}:${idx}`;

  const firstName = name ? String(name).trim().split(/[\s._-]+/)[0] : "";
  const cleanName = firstName && firstName.length <= 20 ? `, ${firstName}` : "";
  // Include name roughly half the time so it feels natural, not mechanical
  const useName = cleanName && random() < 0.65 ? cleanName : "";
  const title = list[idx][0].replace("{n}", useName);
  let subtitle = list[idx][1];

  const ansLabel = answeredToday === 1 ? "1 grilă" : `${answeredToday} grile`;
  if (answeredToday >= dailyGoal && dailyGoal > 0) {
    const tpl = GOAL_REACHED_SUBTITLES[Math.floor(random() * GOAL_REACHED_SUBTITLES.length)];
    subtitle = tpl.replace("{a}", String(answeredToday)).replace("{t}", String(dailyGoal));
  } else if (answeredToday > 0 && random() < 0.75) {
    const tpl = IN_PROGRESS_SUBTITLES[Math.floor(random() * IN_PROGRESS_SUBTITLES.length)];
    subtitle = tpl.replace("{a}", ansLabel);
  } else if (streak >= 3 && random() < 0.45) {
    const tpl = STREAK_SUBTITLES[Math.floor(random() * STREAK_SUBTITLES.length)];
    subtitle = tpl.replace("{s}", String(streak));
  }

  return { title, subtitle };
}
