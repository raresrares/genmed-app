import SwiftData
import SwiftUI

struct DecksView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Deck.createdAt) private var decks: [Deck]
    @State private var newDeckName = ""
    @State private var askName = false

    var body: some View {
        List {
            let due = decks.reduce(0) { $0 + $1.cards.filter { $0.due <= .now }.count }
            Section {
                NavigationLink(value: Route.study(deck: nil)) {
                    Label(due > 0 ? "Repetă toate cardurile scadente (\(due))" : "Niciun card scadent acum",
                          systemImage: "play.rectangle.on.rectangle")
                        .font(.rounded(.headline))
                }
                .disabled(due == 0)
            } footer: {
                Text("Cardurile revin după un interval care crește cu fiecare răspuns bun (repetiție spațiată SM-2). Creează carduri din orice text al manualului: selectează-l și alege „Flashcard”.")
            }
            Section("Seturi") {
                ForEach(decks) { deck in
                    NavigationLink(value: Route.deck(deck.id)) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(deck.name).font(.rounded(.headline))
                            let d = deck.cards.filter { $0.due <= .now }.count
                            let n = deck.cards.filter { $0.reps == 0 }.count
                            Text(DateFormatting.count(deck.cards.count, "card", "carduri") + " · \(d) de repetat · " + DateFormatting.count(n, "nou", "noi")).font(.footnote).foregroundStyle(Theme.textSecondary)
                        }
                    }
                }
                .onDelete { offsets in
                    for i in offsets { context.delete(decks[i]) }
                    context.saveOrLog("delete deck")
                }
            }
        }
        .readableColumn()
        .screenBackground()
        .navigationTitle("Flashcarduri")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { askName = true } label: { Image(systemName: "folder.badge.plus") }
                    .accessibilityLabel("Set nou")
            }
        }
        .alert("Set nou", isPresented: $askName) {
            TextField("Nume", text: $newDeckName)
            Button("Creează") {
                let name = newDeckName.trimmingCharacters(in: .whitespaces)
                if !name.isEmpty { context.insert(Deck(name: String(name.prefix(100)))); context.saveOrLog("new deck") }
                newDeckName = ""
            }
            Button("Anulează", role: .cancel) { newDeckName = "" }
        }
        .onAppear {
            if decks.isEmpty { _ = context.defaultDeck(); context.saveOrLog("default deck") }
        }
    }
}

struct DeckDetailView: View {
    let deckID: UUID
    @Environment(\.modelContext) private var context
    @Query private var decks: [Deck]
    @State private var editing: Card?
    @State private var adding = false
    @State private var search = ""

    init(deckID: UUID) {
        self.deckID = deckID
        _decks = Query(filter: #Predicate<Deck> { $0.id == deckID })
    }

    var body: some View {
        if let deck = decks.first {
            let cards = deck.cards.sorted { $0.createdAt > $1.createdAt }
                .filter { TextTools.matches($0.front + " " + $0.back, query: search) }
            List {
                Section {
                    NavigationLink(value: Route.study(deck: deck.id)) {
                        Label("Repetă (" + DateFormatting.count(deck.cards.filter { $0.due <= .now }.count, "scadent", "scadente") + ")", systemImage: "play.fill")
                    }
                    .disabled(deck.cards.isEmpty)
                }
                Section(DateFormatting.count(deck.cards.count, "card", "carduri")) {
                    ForEach(cards) { card in
                        Button { editing = card } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(card.front.isEmpty ? "(fără față)" : card.front).lineLimit(2).foregroundStyle(Theme.textPrimary)
                                Text(card.back).lineLimit(2).font(.footnote).foregroundStyle(Theme.textSecondary)
                                Text(card.reps == 0 ? "nou" : "următoarea: \(DateFormatting.day(card.due))")
                                    .font(.caption2).foregroundStyle(Theme.textSecondary)
                            }
                        }
                    }
                    .onDelete { offsets in
                        for i in offsets { context.delete(cards[i]) }
                        context.saveOrLog("delete cards")
                    }
                }
            }
            .searchable(text: $search, prompt: "Caută în carduri")
            .readableColumn()
            .screenBackground()
            .navigationTitle(deck.name)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { adding = true } label: { Image(systemName: "plus") }.accessibilityLabel("Card nou")
                }
            }
            .sheet(item: $editing) { CardEditorSheet(card: $0, preset: nil) }
            .sheet(isPresented: $adding) { CardEditorSheet(card: nil, preset: CardDraft(deckID: deck.id)) }
        } else {
            ContentUnavailableView("Setul nu mai există", systemImage: "rectangle.on.rectangle.slash")
        }
    }
}

/// Values to pre-fill a new card with (e.g. a selected passage and its source).
struct CardDraft {
    var front = ""
    var back = ""
    var chapterID: String?
    var pid: String?
    var page: Int?
    var deckID: UUID?
}

struct CardEditorSheet: View {
    let card: Card?
    let preset: CardDraft?
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Environment(ContentStore.self) private var content
    @Query(sort: \Deck.createdAt) private var decks: [Deck]
    @State private var front = ""
    @State private var back = ""
    @State private var deckID: UUID?
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Față (întrebarea)") {
                    TextField("Ce vrei să-ți amintești?", text: $front, axis: .vertical).lineLimit(2...8).autocorrectionDisabled()
                }
                Section("Spate (răspunsul)") {
                    TextField("Răspuns", text: $back, axis: .vertical).lineLimit(3...14).autocorrectionDisabled()
                }
                if card == nil && decks.count > 1 {
                    Picker("Set", selection: $deckID) {
                        ForEach(decks) { Text($0.name).tag(Optional($0.id)) }
                    }
                }
                if let ch = (card?.chapterID ?? preset?.chapterID).flatMap(content.chapterInfo) {
                    Section("Sursa") {
                        Text(ch.title + ((card?.page ?? preset?.page).map { " · p. \($0)" } ?? "")).font(.footnote)
                    }
                }
            }
            .navigationTitle(card == nil ? "Card nou" : "Editează cardul")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Anulează") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salvează") { save() }
                        .disabled(front.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                  || back.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .onAppear {
                guard !loaded else { return }
                loaded = true
                front = card?.front ?? preset?.front ?? ""
                back = card?.back ?? preset?.back ?? ""
                deckID = preset?.deckID ?? decks.first?.id
            }
        }
    }

    private func save() {
        let f = String(front.prefix(4000)), b = String(back.prefix(8000))
        if let card {
            card.front = f
            card.back = b
        } else {
            let deck = decks.first { $0.id == deckID } ?? context.defaultDeck()
            let c = Card(front: f, back: b, chapterID: preset?.chapterID, pid: preset?.pid, page: preset?.page)
            c.deck = deck
            context.insert(c)
        }
        context.saveOrLog("card")
        Haptics.tap()
        dismiss()
    }
}

/// Review session: flip, then rate. Ratings reschedule the card with SM-2.
struct CardStudyView: View {
    let deckID: UUID?
    @Environment(\.modelContext) private var context
    @Environment(ContentStore.self) private var content
    @State private var queue: [Card] = []
    @State private var flipped = false
    @State private var reviewed = 0
    @State private var loaded = false
    @State private var showSource = false

    var body: some View {
        VStack(spacing: 20) {
            if let card = queue.first {
                Text(DateFormatting.count(reviewed, "repetat", "repetate") + " · " + DateFormatting.count(queue.count, "rămas", "rămase")).font(.rounded(.footnote)).foregroundStyle(Theme.textSecondary)
                cardFace(card)
                    .onTapGesture { flip() }
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint(flipped ? "" : "Atinge pentru a vedea răspunsul")
                if flipped {
                    HStack(spacing: 8) {
                        ForEach(ReviewGrade.allCases) { g in
                            Button { rate(card, g) } label: {
                                VStack(spacing: 2) {
                                    Text(g.label).font(.rounded(.subheadline, weight: .semibold))
                                    Text(SM2.preview(card.schedule, grade: g, now: .now)).font(.caption2)
                                }
                                .frame(maxWidth: .infinity, minHeight: 52)
                                .foregroundStyle(g == .again ? Theme.danger : Theme.textPrimary)
                                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
                                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(g == .good ? Theme.accent : Theme.border,
                                                                                         lineWidth: g == .good ? 2 : 1))
                            }
                            .buttonStyle(.plain)
                            .keyboardShortcut(KeyEquivalent(Character("\(g.rawValue + 1)")), modifiers: [])
                        }
                    }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                } else {
                    Button("Arată răspunsul") { flip() }.buttonStyle(.primary).keyboardShortcut(.space, modifiers: [])
                }
            } else if loaded {
                ContentUnavailableView {
                    Label(reviewed > 0 ? "Gata pentru azi" : "Niciun card de repetat", systemImage: "checkmark.seal")
                } description: {
                    Text(reviewed > 0 ? "Ai repetat " + DateFormatting.count(reviewed, "card", "carduri") + "." : "Cardurile noi și cele scadente apar aici.")
                } actions: {
                    if reviewed == 0 { Button("Repetă toate cardurile oricum") { loadQueue(all: true) } }
                }
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .readableColumn(640)
        .animation(.spring(response: 0.4, dampingFraction: 0.8), value: flipped)
        .screenBackground()
        .navigationTitle("Repetiție")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if !loaded { loadQueue(all: false) } }
    }

    private func cardFace(_ card: Card) -> some View {
        ZStack {
            face(card.front, label: "Întrebare", sourceCard: nil).opacity(flipped ? 0 : 1)
            face(card.back, label: "Răspuns", sourceCard: card)
                .rotation3DEffect(.degrees(180), axis: (x: 0, y: 1, z: 0))
                .opacity(flipped ? 1 : 0)
        }
        .rotation3DEffect(.degrees(flipped ? 180 : 0), axis: (x: 0, y: 1, z: 0), perspective: 0.5)
        .frame(maxWidth: .infinity, minHeight: 320, maxHeight: 520)
    }

    private func face(_ text: String, label: String, sourceCard: Card?) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(label).font(.rounded(.caption)).foregroundStyle(Theme.textSecondary)
            ScrollView {
                Text(text).font(.reading(.title3)).foregroundStyle(Theme.textPrimary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let c = sourceCard, let ch = c.chapterID, let pid = c.pid {
                Button { showSource = true } label: {
                    Label(content.chapterInfo(ch).map { $0.title + (c.page.map { " · p. \($0)" } ?? "") } ?? "Sursa", systemImage: "book.closed")
                        .font(.footnote)
                }
                .sheet(isPresented: $showSource) {
                    SourcePassageSheet(citation: content.citation(chapterID: ch, heading: nil, page: c.page, pid: pid, quote: nil))
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, minHeight: 320, maxHeight: 520, alignment: .topLeading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.border))
        .shadow(color: .black.opacity(0.06), radius: 10, y: 4)
    }

    private func flip() {
        guard !flipped else { return }
        flipped = true
        Haptics.flip()
    }

    private func rate(_ card: Card, _ grade: ReviewGrade) {
        card.schedule = SM2.review(card.schedule, grade: grade, now: .now)
        context.recordActivity(.card)
        context.saveOrLog("card review")
        Haptics.tap()
        reviewed += 1
        flipped = false
        queue.removeFirst()
        // "Again" cards come back in this session once the others are done.
        if grade == .again { queue.append(card) }
    }

    private func loadQueue(all: Bool) {
        loaded = true
        let now = Date.now
        let cards = (try? context.fetch(FetchDescriptor<Card>(sortBy: [SortDescriptor(\.due)]))) ?? []
        let inDeck = cards.filter { deckID == nil || $0.deck?.id == deckID }
        queue = all ? inDeck.shuffled() : inDeck.filter { $0.due <= now }
    }
}
