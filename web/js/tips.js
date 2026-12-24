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
    text: "qSOFA are doar 3 criterii clinice: FR ≥ 22/min, alterarea statusului mental (GCS < 15) și TAS ≤ 100 mmHg. Lactatul > 2 mmol/L intră în definiția șocului septic, nu în qSOFA.",
  },
  {
    id: "m2", category: "medicina",
    text: "În insuficiența cardiacă, pragul pentru FEVS redusă (HFrEF) este ≤ 40%, iar beta-blocantele se inițiază doar la pacient stabil hemodinamic, fără congestie acută.",
  },
  {
    id: "m3", category: "medicina",
    text: "Criteriile Light pentru exsudat pleural: proteine lichid/ser > 0,5, LDH lichid/ser > 0,6 sau LDH lichid > 2/3 din limita superioară normală a serului. Ajunge UN singur criteriu.",
  },
  {
    id: "m4", category: "medicina",
    text: "Triada Charcot (colangită acută): febră cu frison, icter, durere în hipocondrul drept. Adaugă hipotensiune + confuzie și obții pentada Reynolds (urgență majoră).",
  },
  {
    id: "m5", category: "medicina",
    text: "Hiperkaliemia cu modificări EKG (unde T înalte, ascuțite, QRS lărgit): primul gest este stabilizarea membranei miocardice cu gluconat de calciu i.v., nu scăderea imediată a K+.",
  },
  {
    id: "m6", category: "medicina",
    text: "Boala Crohn afectează transmural orice segment de la gură la anus (leziuni discontinue, granuloame necazeoase); RCUH afectează continuu mucoasa, pornind obligatoriu din rect.",
  },
  {
    id: "m7", category: "medicina",
    text: "Diagnosticul diabetului zaharat: HbA1c ≥ 6,5% (48 mmol/mol), glicemie à jeun ≥ 126 mg/dL sau glicemie la 2h TTGO ≥ 200 mg/dL. În absența simptomelor clasice, testul se repetă.",
  },
  {
    id: "m8", category: "medicina",
    text: "În pancreatita acută, lipaza serică este mai specifică și rămâne crescută mai mult timp decât amilaza; nivelul enzimelor NU se corelează cu severitatea episodului.",
  },
  {
    id: "m9", category: "medicina",
    text: "Pericardita acută dă supradenivelare ST difuză, concavă în sus, cu subdenivelare PR — spre deosebire de STEMI, unde modificările respectă un teritoriu coronarian cu modificări reciproce.",
  },
  {
    id: "m10", category: "medicina",
    text: "Corecția prea rapidă a hiponatremiei cronice (> 8–10 mmol/L în 24h) riscă sindromul de demielinizare osmotică (mielinoliză pontină centrală).",
  },
  {
    id: "m11", category: "medicina",
    text: "În embolia pulmonară, D-dimerii au valoare predictivă negativă mare doar la probabilitate clinică mică/intermediară; la probabilitate mare se trece direct la angio-CT.",
  },
  {
    id: "m12", category: "medicina",
    text: "Scorul CURB-65 în pneumonia comunitară: Confuzie, Uree > 7 mmol/L, FR ≥ 30/min, TA < 90/60 mmHg, vârstă ≥ 65 ani. Scor ≥ 2 indică în general spitalizare.",
  },

  // --- 2. Învățare inteligentă (Learning Behaviours) ---
  {
    id: "l1", category: "invatare",
    text: "Active Recall bate recititul pasiv: închide manualul după fiecare subcapitol și scrie 5 idei din memorie înainte să treci mai departe.",
  },
  {
    id: "l2", category: "invatare",
    text: "Nu sublinia tot paragraful. Marchează doar pragurile numerice, excepțiile, prima linie de tratament și diferențele dintre două boli asemănătoare.",
  },
  {
    id: "l3", category: "invatare",
    text: "Somnul consolidează memoria declarativă: 7–8 ore de somn după o zi intensă îți salvează mai multe puncte decât o noapte pierdută cu cafea.",
  },
  {
    id: "l4", category: "invatare",
    text: "Când greșești o grilă, întreabă-te DE CE: n-ai știut pragul, ai ratat o negație sau ai bifat prea multe variante? Corectează tiparul, nu doar întrebarea.",
  },
  {
    id: "l5", category: "invatare",
    text: "Alternarea (interleaving): combină 2 capitole diferite în aceeași zi (ex. Cardio + Chirurgie) — creierul face distincții mai clare decât în maratoane monotone.",
  },
  {
    id: "l6", category: "invatare",
    text: "Sesiunile de 50 minute de concentrare profundă + 10 minute pauză fără telefon mențin retenția constantă până seara.",
  },
  {
    id: "l7", category: "invatare",
    text: "Repetă grilele greșite la 1, 3 și 7 zile — exact în momentul în care începi să uiți, reamintirea întărește cel mai mult traseul neuronal.",
  },
  {
    id: "l8", category: "invatare",
    text: "Transformă tabelele grele în flashcarduri scurte (1 întrebare = 1 cifră sau criteriu). Cardurile lungi se amână și se uită.",
  },
  {
    id: "l9", category: "invatare",
    text: "Fă grile chiar din prima trecere prin materie, pe intervalul de pagini citit azi — îți arată instant ce detalii sunt testabile din text.",
  },
  {
    id: "l10", category: "invatare",
    text: "Constanța bate volumul extrem: 50 de grile făcute atent în fiecare zi înseamnă 1.500 de grile pe lună, fără burnout.",
  },
  {
    id: "l11", category: "invatare",
    text: "Explică cu voce tare, în 30 de secunde, un mecanism fiziopatologic ca și cum l-ai preda unui coleg — găsești imediat golurile reale.",
  },
  {
    id: "l12", category: "invatare",
    text: "Verifică periodic capitolele cu cele mai multe puncte pierdute (ADN-ul greșelilor) — acolo ai cel mai mare câștig pe oră investită.",
  },

  // --- 3. Strategie de examen (Rezidențiat) ---
  {
    id: "s1", category: "strategie",
    text: "200 de grile în 4 ore înseamnă ~72 secunde pe grilă. Planifică 25–30 de minute la final strict pentru îmbulinat și verificarea celor marcate.",
  },
  {
    id: "s2", category: "strategie",
    text: "La Complement Multiplu (CM), dacă marchezi doar 1 variantă sau toate 5 primești automat 0 puncte — verifică mereu să ai între 2 și 4 variante bifate.",
  },
  {
    id: "s3", category: "strategie",
    text: "Citește ultima propoziție a enunțului de două ori: cuvinte precum „cu excepția”, „falsă” sau „NU” răstoarnă complet răspunsul.",
  },
  {
    id: "s4", category: "strategie",
    text: "Folosește tăierea variantelor (strike-through): eliminarea a 2 opțiuni sigur false reduce zgomotul vizual și crește acuratețea la CM.",
  },
  {
    id: "s5", category: "strategie",
    text: "La CM, nu bifa o variantă „doar ca să fie 3”. Fiecare opțiune este un mic Adevărat/Fals de 1 punct — bifează doar când ai >50% certitudine.",
  },
  {
    id: "s6", category: "strategie",
    text: "Nu te bloca peste 2 minute la o singură grilă: marcheaz-o cu steguleț și revino cu mintea limpede după ce strângi punctele sigure.",
  },
  {
    id: "s7", category: "strategie",
    text: "În ultimele 2 luni, fă simulările complete dimineața la ora 10:00 — exact intervalul oficial al concursului, ca să-ți antrenezi ritmul biologic.",
  },
  {
    id: "s8", category: "strategie",
    text: "Atenție la absoluți în variante („exclusiv”, „întotdeauna”, „niciodată”) — în medicină sunt frecvent capcane, cu excepția criteriilor obligatorii din manual.",
  },
  {
    id: "s9", category: "strategie",
    text: "Nu schimba primul răspuns ales la final decât dacă identifici un argument concret din manual; schimbările făcute din panică scad frecvent scorul.",
  },
  {
    id: "s10", category: "strategie",
    text: "Atenție la unitățile de măsură din variante (mg/dL vs mmol/L, mL vs L, ore vs zile) — una dintre cele mai subtile capcane de examen.",
  },
  {
    id: "s11", category: "strategie",
    text: "Capitolele scurte și dense (ex. Sepsis, Etică, ATI, Urgențe) au un raport puncte/pagină excelent — nu le lăsa pe ultima săptămână.",
  },
  {
    id: "s12", category: "strategie",
    text: "Ține mereu cont de Erata oficială a Ministerului Sănătății: o singură cifră corectată în erată poate face diferența la specialitatea dorită.",
  },
];

let lastTipIdx = -1;

/** Picks a tip (optionally filtered by category), avoiding immediate repeats. */
export function pickTip(category = null, random = Math.random) {
  const pool = category ? STUDY_TIPS.filter((t) => t.category === category) : STUDY_TIPS;
  if (!pool.length) return STUDY_TIPS[0];
  let idx = Math.floor(random() * pool.length);
  if (!category && pool.length > 1 && idx === lastTipIdx) idx = (idx + 1) % pool.length;
  if (!category) lastTipIdx = idx;
  return pool[idx];
}

export function categoryMeta(id) {
  return TIP_CATEGORIES[id] ?? TIP_CATEGORIES.medicina;
}
