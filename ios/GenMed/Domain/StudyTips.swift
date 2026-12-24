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
        StudyTip(id: "m1", category: .medicina, text: "qSOFA are 3 criterii: FR ≥ 22/min, GCS < 15 și TAS ≤ 100 mmHg. Lactatul > 2 mmol/L intră la șoc septic, nu în qSOFA."),
        StudyTip(id: "m2", category: .medicina, text: "În insuficiența cardiacă, HFrEF înseamnă FEVS ≤ 40%. Beta-blocantele se pornesc doar la pacient stabil, fără congestie acută."),
        StudyTip(id: "m3", category: .medicina, text: "Criterii Light pentru exsudat pleural: proteine lichid/ser > 0,5, LDH lichid/ser > 0,6 sau LDH lichid > 2/3 din limita normală a serului. Ajunge un singur criteriu."),
        StudyTip(id: "m4", category: .medicina, text: "Triada Charcot (colangită acută): febră cu frison, icter și durere în hipocondrul drept. Cu hipotensiune și confuzie devine pentada Reynolds."),
        StudyTip(id: "m5", category: .medicina, text: "Hiperkaliemie cu modificări EKG (unde T înalte, QRS lărgit): primul gest este gluconatul de calciu i.v. pentru stabilizarea membranei, nu scăderea K+."),
        StudyTip(id: "m6", category: .medicina, text: "Boala Crohn prinde transmural orice segment din tractul digestiv, discontinuu. RCUH afectează doar mucoasa, continuu, pornind din rect."),
        StudyTip(id: "m7", category: .medicina, text: "Diagnostic diabet zaharat: HbA1c ≥ 6,5% (48 mmol/mol), glicemie à jeun ≥ 126 mg/dL sau la 2h TTGO ≥ 200 mg/dL. Fără simptome tipice, testul se repetă."),
        StudyTip(id: "m8", category: .medicina, text: "În pancreatita acută, lipaza e mai specifică și rămâne crescută mai mult decât amilaza. Valoarea enzimelor nu arată severitatea."),
        StudyTip(id: "m9", category: .medicina, text: "Pericardita acută dă supradenivelare ST difuză, concavă în sus, cu subdenivelare PR. În STEMI, modificările urmează un teritoriu coronarian și au imagini în oglindă."),
        StudyTip(id: "m10", category: .medicina, text: "Corectarea prea rapidă a hiponatremiei cronice (> 8-10 mmol/L în 24h) poate duce la demielinizare osmotică."),
        StudyTip(id: "m11", category: .medicina, text: "În embolia pulmonară, D-dimerii exclud diagnosticul doar la probabilitate mică sau medie. La probabilitate mare se face direct angio-CT."),
        StudyTip(id: "m12", category: .medicina, text: "CURB-65 în pneumonia comunitară: Confuzie, Uree > 7 mmol/L, FR ≥ 30/min, TA < 90/60 mmHg, vârstă ≥ 65 ani. De la 2 puncte în sus se ia în calcul internarea."),

        // 2. Învățare
        StudyTip(id: "l1", category: .invatare, text: "Închide manualul după fiecare subcapitol și scrie 5 idei din memorie. Retenția e mult mai bună decât la recitit."),
        StudyTip(id: "l2", category: .invatare, text: "Nu sublinia pagini întregi. Marchează doar pragurile numerice, excepțiile, prima linie de tratament și diferențele dintre boli apropiate."),
        StudyTip(id: "l3", category: .invatare, text: "7-8 ore de somn după o zi de învățat valorează mai mult decât o noapte trasă cu cafea."),
        StudyTip(id: "l4", category: .invatare, text: "Când greșești o grilă, notează de ce: ai uitat un prag, ai sărit o negație sau ai bifat prea multe variante? Corectează greșeala, nu doar grila."),
        StudyTip(id: "l5", category: .invatare, text: "Combină 2 capitole diferite în aceeași zi (de exemplu Cardio și Chirurgie). Rămâi mai atent decât la ore întregi din același subiect."),
        StudyTip(id: "l6", category: .invatare, text: "50 de minute de concentrare cu telefonul în altă cameră, apoi 10 minute pauză. Ritmul ține mai ușor până seara."),
        StudyTip(id: "l7", category: .invatare, text: "Repetă grilele greșite la 1, 3 și 7 zile. Reamintirea chiar înainte să uiți fixează cel mai bine informația."),
        StudyTip(id: "l8", category: .invatare, text: "Fă flashcarduri scurte: o întrebare, o cifră sau un criteriu. Cardurile lungi ajung să fie sărite."),
        StudyTip(id: "l9", category: .invatare, text: "Fă grile încă din prima trecere, pe paginile citite azi. Vezi imediat ce detalii chiar se dau la examen."),
        StudyTip(id: "l10", category: .invatare, text: "50 de grile făcute atent pe zi înseamnă 1.500 pe lună. Ritmul constant bate maratoanele de weekend."),
        StudyTip(id: "l11", category: .invatare, text: "Încearcă să explici un mecanism cu voce tare, în 30 de secunde. Unde te blochezi, acolo mai trebuie citit."),
        StudyTip(id: "l12", category: .invatare, text: "Uită-te din când în când la capitolele unde pierzi cele mai multe puncte. Acolo recuperezi cel mai repede."),

        // 3. Strategie de examen
        StudyTip(id: "s1", category: .strategie, text: "200 de grile în 4 ore înseamnă cam 72 de secunde pe grilă. Lasă 25-30 de minute la final pentru îmbulinat și verificat."),
        StudyTip(id: "s2", category: .strategie, text: "La Complement Multiplu (CM), dacă bifezi 1 variantă sau toate 5 primești 0 puncte. Verifică să ai mereu între 2 și 4 bife."),
        StudyTip(id: "s3", category: .strategie, text: "Citește de două ori finalul enunțului. Cuvinte ca „cu excepția”, „falsă” sau „NU” schimbă tot răspunsul."),
        StudyTip(id: "s4", category: .strategie, text: "Taie variantele sigur false pe măsură ce citești. La CM e mult mai ușor să decizi când rămân 2-3 opțiuni."),
        StudyTip(id: "s5", category: .strategie, text: "La CM nu bifa o variantă doar ca să iasă 3. Fiecare literă e un Adevărat/Fals de 1 punct: bifează doar dacă ești destul de sigur."),
        StudyTip(id: "s6", category: .strategie, text: "Nu sta mai mult de 2 minute pe o grilă. Pune steguleț și revino după ce iei punctele ușoare."),
        StudyTip(id: "s7", category: .strategie, text: "În ultimele 2 luni, dă simulările dimineața la ora 10:00, la fel ca în ziua examenului."),
        StudyTip(id: "s8", category: .strategie, text: "Ai grijă la cuvinte absolute („exclusiv”, „întotdeauna”, „niciodată”). De multe ori sunt capcane, cu excepția criteriilor fixe din manual."),
        StudyTip(id: "s9", category: .strategie, text: "Nu schimba primul răspuns la final decât dacă îți amintești clar regula din manual. Schimbările făcute pe grabă strică des scorul."),
        StudyTip(id: "s10", category: .strategie, text: "Verifică unitățile de măsură din variante (mg/dL vs mmol/L, mL vs L, ore vs zile). Acolo se pierd puncte ușor."),
        StudyTip(id: "s11", category: .strategie, text: "Capitolele scurte și dense (Sepsis, ATI, Urgențe) aduc multe puncte raportat la pagini. Nu le lăsa pe ultima săptămână."),
        StudyTip(id: "s12", category: .strategie, text: "Verifică și Erata oficială a Ministerului Sănătății. O singură cifră corectată acolo poate schimba o grilă."),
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
        ("Bună dimineața{n}.", "E liniște la ora asta. De unde începem?"),
        ("De dimineață{n}.", "20 de minute acum fac cât o oră mai târziu."),
        ("Cafeaua e gata{n}?", "Începem ușor cu un set scurt."),
        ("Bună dimineața{n}.", "Cu ce capitol deschidem ziua?"),
        ("Bună dimineața{n}.", "Câteva grile înainte să înceapă ziua."),
        ("Matinal azi{n}.", "Ce vrei să fixezi cât ești odihnit?"),
    ]

    private static let morning: [(String, String)] = [
        ("Bună dimineața{n}.", "Exact ora de examen. Cu ce capitol începem?"),
        ("Bine ai revenit{n}.", "Care e primul capitol de pe listă azi?"),
        ("Bună dimineața{n}.", "Începem cu câteva grile sau deschidem un capitol?"),
        ("Spor la treabă{n}.", "Nu trebuie totul azi. Doar blocul de acum."),
        ("Dimineață bună{n}.", "De unde reluăm azi?"),
        ("Salut{n}.", "Ce ai în plan pentru azi?"),
        ("Bună dimineața{n}.", "Un capitol clar și un set de grile. Începem?"),
    ]

    private static let afternoon: [(String, String)] = [
        ("Bună ziua{n}.", "Un set scurt merge bine după prânz."),
        ("Salut{n}.", "Fără grabă. Alegem următorul capitol?"),
        ("Bine ai revenit{n}.", "Ce recapitulăm azi?"),
        ("Bună ziua{n}.", "Gata pentru o sesiune scurtă?"),
        ("Salut{n}.", "Câteva grile acum țin ritmul până seara."),
        ("Bună ziua{n}.", "20 de minute de grile chiar acum?"),
        ("Salut{n}.", "Alege un capitol și vedem ce mai trebuie fixat."),
        ("Hai că merge{n}.", "De unde continuăm?"),
    ]

    private static let evening: [(String, String)] = [
        ("Bună seara{n}.", "Seara merge bine pentru repetat greșelile."),
        ("Bună seara{n}.", "Un set scurt înainte de pauză?"),
        ("Pe final de zi{n}.", "Câteva praguri sau flashcarduri înainte să închizi?"),
        ("Salut{n}.", "Ce mai punem la punct azi?"),
        ("Bună seara{n}.", "10 minute de recapitulare ușoară?"),
        ("Seară liniștită{n}.", "Mai facem un set mic, fără grabă?"),
        ("Bine ai revenit{n}.", "Încheiem ziua cu câteva grile?"),
        ("Bună seara{n}.", "Cu ce capitol terminăm azi?"),
    ]

    private static let lateNight: [(String, String)] = [
        ("Încă treaz{n}?", "Facem un set scurt, apoi la somn."),
        ("Tura de noapte{n}.", "Un set mic și clar, fără să te obosești."),
        ("Liniște totală{n}.", "Câteva grile sau flashcarduri, apoi pauză."),
        ("Târziu azi{n}.", "Încă 10 minute de recapitulare?"),
        ("Nu uita de somn{n}.", "Un set rapid acum și gata pe azi."),
    ]

    private static let goalReached: [String] = [
        "Ținta de azi ({a}/{t}) e bifată. Ce mai faci acum e în plus.",
        "Ai atins obiectivul zilei ({a} grile). Poți trece prin câteva flashcarduri.",
        "Gata pe azi ({a}/{t} grile). Bine lucrat.",
        "Obiectiv complet ({a} grile azi).",
    ]

    private static let inProgress: [String] = [
        "Ai făcut deja {a} azi. Continuăm?",
        "Ritm bun: {a} azi.",
        "{a} azi. Mai facem un set?",
        "Până acum: {a} azi. De unde reluăm?",
    ]

    private static let streakLines: [String] = [
        "{s} zile la rând. Continuăm azi?",
        "Ziua {s} la rând. Cu ce începem?",
        "Serie de {s} zile. Ce reluăm azi?",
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
