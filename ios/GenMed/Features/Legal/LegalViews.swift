import SwiftUI

/// "Referințe și surse": the bibliography every learning item cites, and how the content was produced.
struct SourcesView: View {
    @Environment(ContentStore.self) private var content

    var body: some View {
        List {
            Section {
                Text("Fiecare grilă, flashcard creat din manual, rezumat și hartă mentală indică sursa: manualul, capitolul, pagina și, la grile, citatul exact pe care se bazează fiecare variantă. Atinge „Sursa” oriunde apare ca să deschizi pasajul original.")
                    .font(.callout)
            }
            Section("Bibliografie") {
                ForEach(content.books) { book in
                    NavigationLink(value: Route.book(book.id)) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(book.title).font(.rounded(.headline))
                            Text("\(book.field) · \(content.chapters(inBook: book.id).count) capitole")
                                .font(.footnote).foregroundStyle(Theme.textSecondary)
                        }
                    }
                }
                Text("Paginile citate sunt paginile din fișierul fiecărui capitol, așa cum a fost împărțit manualul.")
                    .font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            Section("Cum a fost creat conținutul") {
                info("Grile", "Câte o grilă cu 5 variante pentru un paragraf din manual, scrisă de \(content.index?.questionModel ?? "un model local"). Pentru fiecare variantă modelul a citat textul din manual care o confirmă sau o infirmă; grilele fără citat exact, cele ambigue și cele prea apropiate de subiectele reale de examen au fost eliminate automat.")
                info("Rezumate, hărți, idei cheie, fraze de completat", "Scrise de \(content.index?.studyModel ?? "un model local") doar din textul capitolului. Frazele și termenii de completat sunt păstrați numai dacă apar cuvânt cu cuvânt în manual.")
                info("Limite", "Verificarea a fost automată, nu făcută de un medic. Cifrele, dozele și criteriile trebuie verificate în manual înainte de a fi învățate.")
            }
            Section("Versiunea conținutului") {
                LabeledContent("Versiune", value: content.index?.version ?? "–")
                LabeledContent("Generat", value: content.index.flatMap { DateFormatting.isoToLocal($0.builtAt) } ?? "–")
                LabeledContent("Grile", value: "\(content.questions.count)")
                if content.droppedQuestions > 0 {
                    LabeledContent("Grile excluse (format invalid)", value: "\(content.droppedQuestions)")
                }
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Referințe și surse")
    }

    private func info(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.rounded(.subheadline))
            Text(text).font(.footnote).foregroundStyle(Theme.textSecondary)
        }
        .padding(.vertical, 2)
    }
}

struct PrivacyPolicyView: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                section("Pe scurt", "genMed nu colectează date personale de sănătate (PHI), nu are reclame, nu folosește instrumente de analiză sau urmărire de la terți și nu vinde date.")
                section("Ce se păstrează pe dispozitiv", "Testele, răspunsurile, notițele, flashcardurile, grilele tale și încercările de active recall sunt salvate local, în baza de date a aplicației. Le poți exporta sau șterge oricând din Setări › Datele mele.")
                section("Comunitatea (opțional)", "Doar dacă îți creezi un cont pe un server al comunității și marchezi o grilă ca „partajată”, acea grilă și numele tău de utilizator sunt trimise serverului ales de tine, ca să le vadă ceilalți studenți. Grilele private nu părăsesc dispozitivul. Parola nu este salvată; sesiunea este păstrată în Keychain.")
                section("Evaluarea AI", "Evaluarea automată și cea cu modelul Apple de pe dispozitiv rulează integral pe dispozitiv. Dacă alegi evaluarea pe server, răspunsul tău la active recall este trimis serverului comunității la care ești conectat.")
                section("Diagnostic", "Rapoartele de erori (MetricKit) și jurnalul aplicației rămân pe dispozitiv. Le trimiți doar dacă alegi tu să le partajezi din Setări › Diagnostic.")
                section("Nu introduce date despre pacienți", "Nu scrie în notițe sau grile informații care pot identifica un pacient.")
            }
            .padding(20)
            .readableColumn(ReadableWidth.reading)
        }
        .screenBackground()
        .navigationTitle("Confidențialitate")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func section(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.rounded(.headline))
            Text(text).font(.body).foregroundStyle(Theme.textSecondary).fixedSize(horizontal: false, vertical: true)
        }
        .surface()
    }
}

/// Formats stored UTC instants for display in the user's locale and time zone.
enum DateFormatting {
    static let locale = Locale(identifier: "ro_RO")

    static func short(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(date: .abbreviated, time: .shortened).locale(locale))
    }

    static func day(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(date: .abbreviated, time: .omitted).locale(locale))
    }

    static func relative(_ date: Date, now: Date = .now) -> String {
        date.formatted(Date.RelativeFormatStyle(presentation: .named).locale(locale))
    }

    static func isoToLocal(_ iso: String) -> String? {
        (try? Date(iso, strategy: .iso8601)).map(short)
    }

    static func number(_ n: Int) -> String { n.formatted(.number.locale(locale)) }

    /// "37%", "0,4%", "<0,1%": small shares keep a decimal so early progress is visible.
    static func percent(_ part: Int, of whole: Int) -> String {
        guard whole > 0, part > 0 else { return "0%" }
        let p = 100 * Double(part) / Double(whole)
        if p < 0.1 { return "<" + 0.1.formatted(.number.precision(.fractionLength(1)).locale(locale)) + "%" }
        if p < 1 { return p.formatted(.number.precision(.fractionLength(1)).locale(locale)) + "%" }
        return "\(Int(p.rounded()))%"
    }

    /// Romanian plural for counted nouns: 1 grilă, 2 grile, 20 de grile.
    static func count(_ n: Int, _ one: String, _ few: String) -> String {
        let rem = n % 100
        if n == 1 { return "1 \(one)" }
        if n == 0 || (1...19).contains(rem) { return "\(number(n)) \(few)" }
        return "\(number(n)) de \(few)"
    }

    static func duration(_ seconds: Int) -> String {
        let h = seconds / 3600, m = (seconds % 3600) / 60, s = seconds % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
    }
}
