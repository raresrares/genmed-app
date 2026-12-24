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

/// Reusable video-game style loading screen with a pure random Rezidențiat tip (no category exposed).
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

            VStack(alignment: .leading, spacing: 6) {
                Label("Sfat pentru Rezidențiat", systemImage: "sparkles")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.accent)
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

/// Calm, pure random Rezidențiat tip card (no category badges or manual selection).
struct StudyTipCard: View {
    @State private var tip: StudyTip = StudyTips.random()

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Sfat pentru Rezidențiat", systemImage: "sparkles")
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.accent)
            Text(tip.text)
                .font(.subheadline)
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .surface()
        .accessibilityIdentifier("home.tipCard")
    }
}

/// Warm, varied Claude-style Romanian greetings adapting to time of day, name, streak & today's progress.
enum HomeGreetings {
    struct Greeting: Equatable, Sendable {
        let title: String
        let subtitle: String
    }

    private static let earlyMorning: [(String, String)] = [
        ("Bună dimineața{n}.", "Liniștea de la ora asta e aur curat pentru memorie."),
        ("Start matinal{n}.", "20 de minute acum valorează cât o oră seara."),
        ("Cafeaua e gata{n}?", "Hai să încălzim neuronii cu un set scurt."),
        ("Dimineață limpede{n}.", "Cu ce capitol deschidem ziua?"),
        ("Bună dimineața{n}.", "Înainte să înceapă agitația — un pas mic și sigur."),
        ("Ești matinal azi{n}.", "Ce vrei să fixezi cât mintea e proaspătă?"),
    ]

    private static let morning: [(String, String)] = [
        ("Bună dimineața{n}.", "Ești exact în fereastra oficială de examen — ritm perfect."),
        ("Bine ai revenit{n}.", "Care e primul capitol de pe listă azi?"),
        ("Bună dimineața{n}.", "Hai să transformăm dimineața asta în puncte sigure."),
        ("Spor la treabă{n}.", "Nu trebuie să faci totul azi — doar blocul de acum."),
        ("Dimineață bună{n}.", "Fereastra de maximă concentrare e deschisă. De unde reluăm?"),
        ("Salut{n}.", "Pas cu pas spre specialitatea dorită. Începem?"),
        ("Bună dimineața{n}.", "Un capitol clar, câteva grile atente — atât trebuie acum."),
    ]

    private static let afternoon: [(String, String)] = [
        ("Bună ziua{n}.", "O sesiune scurtă rupe perfect oboseala de prânz."),
        ("Salut{n}.", "Fără presiune. Doar următorul capitol, curat și atent."),
        ("Bine ai revenit{n}.", "Ce recapitulăm în după-amiaza asta?"),
        ("Bună ziua{n}.", "Hai să prindem încă un bloc bun de concentrare."),
        ("Jumătatea zilei{n}.", "Câteva grile acum țin ritmul viu până seara."),
        ("Salut{n}.", "Un pic de progres azi bate orice plan perfect amânat."),
        ("Bună ziua{n}.", "Gata pentru 15–20 de minute de concentrare reală?"),
        ("Hai că merge{n}.", "Alege un capitol și vedem imediat unde mai sunt goluri."),
    ]

    private static let evening: [(String, String)] = [
        ("Bună seara{n}.", "Seara e ideală pentru repetat grilele greșite."),
        ("Bună seara{n}.", "Ultimele grile ale zilei se fixează cel mai bine în somn."),
        ("Un final liniștit de zi{n}.", "Câteva praguri sau flashcarduri înainte de pauză?"),
        ("Salut{n}.", "Ce mai punem la punct înainte să închidem manualul?"),
        ("Bună seara{n}.", "Chiar și 10 minute de Active Recall acum fac diferența."),
        ("Seară liniștită{n}.", "Încă o sesiune scurtă, fără grabă?"),
        ("Bine ai revenit{n}.", "Hai să încheiem ziua cu un set curat de grile."),
        ("Bună seara{n}.", "Fiecare seară constantă se adună în noiembrie."),
    ]

    private static let lateNight: [(String, String)] = [
        ("Încă treaz{n}?", "Facem un set scurt, apoi odihnă — somnul fixează materia."),
        ("Tura de noapte{n}.", "Creierul iubește sesiunile scurte și clare la ora asta."),
        ("Liniște totală{n}.", "Câteva grile sau flashcarduri, apoi somn bun."),
        ("Bună seara târziu{n}.", "Încă 10 minute de recapitulare ușoară?"),
        ("Nu uita de somn{n}.", "O sesiune rapidă acum și consolidarea se face la noapte."),
    ]

    private static let goalReached: [String] = [
        "Ținta de azi ({a}/{t}) e bifată. Orice faci acum e bonus curat.",
        "Ai atins obiectivul zilei ({a} grile) — poți trece lejer prin câteva flashcarduri.",
        "Zi bifată ({a}/{t} grile). Consistența asta face toată diferența.",
        "Obiectiv complet ({a} grile azi). Excelent ritm!",
    ]

    private static let inProgress: [String] = [
        "Ești deja pe val — {a} rezolvate azi.",
        "Ritmul e bun: {a} azi. Continuăm?",
        "{a} azi. Încă un pas mic spre obiectiv?",
        "Până acum: {a} azi. Ce reluăm acum?",
    ]

    private static let streakLines: [String] = [
        "{s} zile la rând. Disciplina bate motivația.",
        "Ești la ziua {s} consecutivă — hai să ținem seria aprinsă.",
        "Serie de {s} zile. Cu ce continuăm azi?",
    ]

    static func pick(hour: Int = Calendar.current.component(.hour, from: .now),
                     name: String? = nil, answeredToday: Int = 0, dailyGoal: Int = 50, streak: Int = 0) -> Greeting {
        let pool: [(String, String)] = switch hour {
        case 5..<9: earlyMorning
        case 9..<12: morning
        case 12..<18: afternoon
        case 18..<23: evening
        default: lateNight
        }
        let chosen = pool.randomElement() ?? ("Bună ziua{n}.", "De unde reluăm azi?")
        let first = (name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            .split(whereSeparator: { $0 == " " || $0 == "." || $0 == "_" || $0 == "-" }).first.map(String.init) ?? ""
        let suffix = (!first.isEmpty && first.count <= 20 && Bool.random()) ? ", \(first)" : ""
        let title = chosen.0.replacingOccurrences(of: "{n}", with: suffix)
        var subtitle = chosen.1

        let ansLabel = answeredToday == 1 ? "1 grilă" : "\(answeredToday) grile"
        if answeredToday >= dailyGoal && dailyGoal > 0, let tpl = goalReached.randomElement() {
            subtitle = tpl.replacingOccurrences(of: "{a}", with: "\(answeredToday)")
                .replacingOccurrences(of: "{t}", with: "\(dailyGoal)")
        } else if answeredToday > 0, Int.random(in: 0..<4) < 3, let tpl = inProgress.randomElement() {
            subtitle = tpl.replacingOccurrences(of: "{a}", with: ansLabel)
        } else if streak >= 3, Bool.random(), let tpl = streakLines.randomElement() {
            subtitle = tpl.replacingOccurrences(of: "{s}", with: "\(streak)")
        }
        return Greeting(title: title, subtitle: subtitle)
    }
}
