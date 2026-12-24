import Foundation
import SwiftUI

/// Video-game style Rezidențiat loading & study tips across 3 categories (mirrors web `js/tips.js`).
enum TipCategory: String, CaseIterable, Identifiable, Sendable {
    case medicina
    case invatare
    case strategie

    var id: String { rawValue }

    var label: String {
        switch self {
        case .medicina: "Medicină"
        case .invatare: "Învățare"
        case .strategie: "Strategie examen"
        }
    }

    var systemImage: String {
        switch self {
        case .medicina: "stethoscope"
        case .invatare: "brain.head.profile"
        case .strategie: "flag.checkered"
        }
    }

    var tint: Color {
        switch self {
        case .medicina: Theme.accent
        case .invatare: Theme.terracotta
        case .strategie: Theme.success
        }
    }
}

struct StudyTip: Identifiable, Equatable, Sendable {
    let id: String
    let category: TipCategory
    let text: String
}

enum StudyTips {
    static let all: [StudyTip] = [
        // 1. Medicină (High-Yield)
        StudyTip(id: "m1", category: .medicina, text: "qSOFA are doar 3 criterii clinice: FR ≥ 22/min, alterarea statusului mental (GCS < 15) și TAS ≤ 100 mmHg. Lactatul > 2 mmol/L intră în definiția șocului septic, nu în qSOFA."),
        StudyTip(id: "m2", category: .medicina, text: "În insuficiența cardiacă, pragul pentru FEVS redusă (HFrEF) este ≤ 40%, iar beta-blocantele se inițiază doar la pacient stabil hemodinamic, fără congestie acută."),
        StudyTip(id: "m3", category: .medicina, text: "Criteriile Light pentru exsudat pleural: proteine lichid/ser > 0,5, LDH lichid/ser > 0,6 sau LDH lichid > 2/3 din limita superioară normală a serului. Ajunge UN singur criteriu."),
        StudyTip(id: "m4", category: .medicina, text: "Triada Charcot (colangită acută): febră cu frison, icter, durere în hipocondrul drept. Adaugă hipotensiune + confuzie și obții pentada Reynolds (urgență majoră)."),
        StudyTip(id: "m5", category: .medicina, text: "Hiperkaliemia cu modificări EKG (unde T înalte, ascuțite, QRS lărgit): primul gest este stabilizarea membranei miocardice cu gluconat de calciu i.v., nu scăderea imediată a K+."),
        StudyTip(id: "m6", category: .medicina, text: "Boala Crohn afectează transmural orice segment de la gură la anus (leziuni discontinue, granuloame necazeoase); RCUH afectează continuu mucoasa, pornind obligatoriu din rect."),
        StudyTip(id: "m7", category: .medicina, text: "Diagnosticul diabetului zaharat: HbA1c ≥ 6,5% (48 mmol/mol), glicemie à jeun ≥ 126 mg/dL sau glicemie la 2h TTGO ≥ 200 mg/dL. În absența simptomelor clasice, testul se repetă."),
        StudyTip(id: "m8", category: .medicina, text: "În pancreatita acută, lipaza serică este mai specifică și rămâne crescută mai mult timp decât amilaza; nivelul enzimelor NU se corelează cu severitatea episodului."),
        StudyTip(id: "m9", category: .medicina, text: "Pericardita acută dă supradenivelare ST difuză, concavă în sus, cu subdenivelare PR — spre deosebire de STEMI, unde modificările respectă un teritoriu coronarian cu modificări reciproce."),
        StudyTip(id: "m10", category: .medicina, text: "Corecția prea rapidă a hiponatremiei cronice (> 8–10 mmol/L în 24h) riscă sindromul de demielinizare osmotică (mielinoliză pontină centrală)."),
        StudyTip(id: "m11", category: .medicina, text: "În embolia pulmonară, D-dimerii au valoare predictivă negativă mare doar la probabilitate clinică mică/intermediară; la probabilitate mare se trece direct la angio-CT."),
        StudyTip(id: "m12", category: .medicina, text: "Scorul CURB-65 în pneumonia comunitară: Confuzie, Uree > 7 mmol/L, FR ≥ 30/min, TA < 90/60 mmHg, vârstă ≥ 65 ani. Scor ≥ 2 indică în general spitalizare."),

        // 2. Învățare inteligentă
        StudyTip(id: "l1", category: .invatare, text: "Active Recall bate recititul pasiv: închide manualul după fiecare subcapitol și scrie 5 idei din memorie înainte să treci mai departe."),
        StudyTip(id: "l2", category: .invatare, text: "Nu sublinia tot paragraful. Marchează doar pragurile numerice, excepțiile, prima linie de tratament și diferențele dintre două boli asemănătoare."),
        StudyTip(id: "l3", category: .invatare, text: "Somnul consolidează memoria declarativă: 7–8 ore de somn după o zi intensă îți salvează mai multe puncte decât o noapte pierdută cu cafea."),
        StudyTip(id: "l4", category: .invatare, text: "Când greșești o grilă, întreabă-te DE CE: n-ai știut pragul, ai ratat o negație sau ai bifat prea multe variante? Corectează tiparul, nu doar întrebarea."),
        StudyTip(id: "l5", category: .invatare, text: "Alternarea (interleaving): combină 2 capitole diferite în aceeași zi (ex. Cardio + Chirurgie) — creierul face distincții mai clare decât în maratoane monotone."),
        StudyTip(id: "l6", category: .invatare, text: "Sesiunile de 50 minute de concentrare profundă + 10 minute pauză fără telefon mențin retenția constantă până seara."),
        StudyTip(id: "l7", category: .invatare, text: "Repetă grilele greșite la 1, 3 și 7 zile — exact în momentul în care începi să uiți, reamintirea întărește cel mai mult traseul neuronal."),
        StudyTip(id: "l8", category: .invatare, text: "Transformă tabelele grele în flashcarduri scurte (1 întrebare = 1 cifră sau criteriu). Cardurile lungi se amână și se uită."),
        StudyTip(id: "l9", category: .invatare, text: "Fă grile chiar din prima trecere prin materie, pe intervalul de pagini citit azi — îți arată instant ce detalii sunt testabile din text."),
        StudyTip(id: "l10", category: .invatare, text: "Constanța bate volumul extrem: 50 de grile făcute atent în fiecare zi înseamnă 1.500 de grile pe lună, fără burnout."),
        StudyTip(id: "l11", category: .invatare, text: "Explică cu voce tare, în 30 de secunde, un mecanism fiziopatologic ca și cum l-ai preda unui coleg — găsești imediat golurile reale."),
        StudyTip(id: "l12", category: .invatare, text: "Verifică periodic capitolele cu cele mai multe puncte pierdute (ADN-ul greșelilor) — acolo ai cel mai mare câștig pe oră investită."),

        // 3. Strategie de examen
        StudyTip(id: "s1", category: .strategie, text: "200 de grile în 4 ore înseamnă ~72 secunde pe grilă. Planifică 25–30 de minute la final strict pentru îmbulinat și verificarea celor marcate."),
        StudyTip(id: "s2", category: .strategie, text: "La Complement Multiplu (CM), dacă marchezi doar 1 variantă sau toate 5 primești automat 0 puncte — verifică mereu să ai între 2 și 4 variante bifate."),
        StudyTip(id: "s3", category: .strategie, text: "Citește ultima propoziție a enunțului de două ori: cuvinte precum „cu excepția”, „falsă” sau „NU” răstoarnă complet răspunsul."),
        StudyTip(id: "s4", category: .strategie, text: "Folosește tăierea variantelor (strike-through): eliminarea a 2 opțiuni sigur false reduce zgomotul vizual și crește acuratețea la CM."),
        StudyTip(id: "s5", category: .strategie, text: "La CM, nu bifa o variantă „doar ca să fie 3”. Fiecare opțiune este un mic Adevărat/Fals de 1 punct — bifează doar când ai >50% certitudine."),
        StudyTip(id: "s6", category: .strategie, text: "Nu te bloca peste 2 minute la o singură grilă: marcheaz-o cu steguleț și revino cu mintea limpede după ce strângi punctele sigure."),
        StudyTip(id: "s7", category: .strategie, text: "În ultimele 2 luni, fă simulările complete dimineața la ora 10:00 — exact intervalul oficial al concursului, ca să-ți antrenezi ritmul biologic."),
        StudyTip(id: "s8", category: .strategie, text: "Atenție la absoluți în variante („exclusiv”, „întotdeauna”, „niciodată”) — în medicină sunt frecvent capcane, cu excepția criteriilor obligatorii din manual."),
        StudyTip(id: "s9", category: .strategie, text: "Nu schimba primul răspuns ales la final decât dacă identifici un argument concret din manual; schimbările făcute din panică scad frecvent scorul."),
        StudyTip(id: "s10", category: .strategie, text: "Atenție la unitățile de măsură din variante (mg/dL vs mmol/L, mL vs L, ore vs zile) — una dintre cele mai subtile capcane de examen."),
        StudyTip(id: "s11", category: .strategie, text: "Capitolele scurte și dense (ex. Sepsis, Etică, ATI, Urgențe) au un raport puncte/pagină excelent — nu le lăsa pe ultima săptămână."),
        StudyTip(id: "s12", category: .strategie, text: "Ține mereu cont de Erata oficială a Ministerului Sănătății: o singură cifră corectată în erată poate face diferența la specialitatea dorită."),
    ]

    static func random(category: TipCategory? = nil, excluding previousID: String? = nil) -> StudyTip {
        let base = category.map { cat in all.filter { $0.category == cat } } ?? all
        let pool = base.count > 1 ? base.filter { $0.id != previousID } : base
        return pool.randomElement() ?? all[0]
    }
}

/// Reusable video-game style loading screen with Rezidențiat tips across Medicină, Învățare & Strategie.
struct LoadingTipView: View {
    var message: String = "Se încarcă…"
    @State private var tip: StudyTip = StudyTips.random()

    var body: some View {
        VStack(spacing: 18) {
            ProgressView()
                .controlSize(.regular)
            Text(message)
                .font(.footnote)
                .foregroundStyle(Theme.textSecondary)

            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Pill(text: tip.category.label, systemImage: tip.category.systemImage, tint: tip.category.tint)
                    Spacer()
                    Button("Alt sfat") {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            tip = StudyTips.random(excluding: tip.id)
                        }
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                }
                Text(tip.text)
                    .font(.callout)
                    .foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .surface()
            .frame(maxWidth: 460)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Compact interactive Rezidențiat tip card with category filter pills (used on Home).
struct StudyTipCard: View {
    @State private var filter: TipCategory? = nil
    @State private var tip: StudyTip = StudyTips.random()

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Pill(text: tip.category.label, systemImage: tip.category.systemImage, tint: tip.category.tint)
                Spacer()
                Button("Alt sfat") {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        tip = StudyTips.random(category: filter, excluding: tip.id)
                    }
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.accent)
            }
            Text(tip.text)
                .font(.subheadline)
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 6) {
                catChip(nil, "Toate")
                ForEach(TipCategory.allCases) { cat in
                    catChip(cat, cat.label)
                }
            }
        }
        .surface()
        .accessibilityIdentifier("home.tipCard")
    }

    private func catChip(_ cat: TipCategory?, _ label: String) -> some View {
        let active = filter == cat
        return Button(label) {
            filter = cat
            tip = StudyTips.random(category: cat, excluding: tip.id)
        }
        .font(.caption2.weight(active ? .semibold : .regular))
        .padding(.horizontal, 9)
        .padding(.vertical, 5)
        .background(active ? Theme.accent.opacity(0.14) : Theme.surfaceMuted, in: Capsule())
        .foregroundStyle(active ? Theme.accent : Theme.textSecondary)
        .buttonStyle(.plain)
    }
}
