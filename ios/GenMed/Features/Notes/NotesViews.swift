import SwiftData
import SwiftUI

struct NotesView: View {
    @Environment(\.modelContext) private var context
    @Environment(ContentStore.self) private var content
    @Query(sort: \Note.updatedAt, order: .reverse) private var notes: [Note]
    @State private var search = ""
    @State private var tag: String?
    @State private var editing: Note?
    @State private var adding = false

    var body: some View {
        let tags = Array(Set(notes.flatMap(\.tags))).sorted()
        let shown = notes.filter {
            TextTools.matches($0.title + " " + $0.body + " " + $0.tags.joined(separator: " "), query: search)
                && (tag == nil || $0.tags.contains(tag!))
        }
        List {
            if !tags.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(tags, id: \.self) { t in
                            Button { tag = tag == t ? nil : t } label: {
                                Pill(text: "#" + t, tint: tag == t ? Theme.terracotta : Theme.accent)
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(tag == t ? .isSelected : [])
                        }
                    }
                }
                .listRowBackground(Color.clear)
            }
            ForEach(shown) { note in
                Button { editing = note } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(note.title).font(.rounded(.headline)).foregroundStyle(Theme.textPrimary)
                        Text(note.body).lineLimit(3).font(.subheadline).foregroundStyle(Theme.textSecondary)
                        HStack(spacing: 6) {
                            if let ch = note.chapterID.flatMap(content.chapterInfo) {
                                Label(ch.title, systemImage: "book.closed").lineLimit(1)
                            }
                            Text(DateFormatting.relative(note.updatedAt))
                        }
                        .font(.caption).foregroundStyle(Theme.textSecondary)
                    }
                }
            }
            .onDelete { offsets in
                for i in offsets { context.delete(shown[i]) }
                context.saveOrLog("delete notes")
            }
        }
        .overlay {
            if notes.isEmpty {
                ContentUnavailableView("Nicio notiță", systemImage: "note.text",
                                       description: Text("Scrie una cu + sau selectează text în manual și alege „Notiță”."))
            }
        }
        .searchable(text: $search, prompt: "Caută în notițe")
        .readableColumn()
        .screenBackground()
        .navigationTitle("Notițe")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { adding = true } label: { Image(systemName: "square.and.pencil") }.accessibilityLabel("Notiță nouă")
            }
        }
        .sheet(item: $editing) { NoteEditorSheet(note: $0, preset: nil) }
        .sheet(isPresented: $adding) { NoteEditorSheet(note: nil, preset: nil) }
    }
}

struct NoteDraft {
    var title = ""
    var body = ""
    var chapterID: String?
    var pid: String?
    var page: Int?
}

struct NoteEditorSheet: View {
    let note: Note?
    let preset: NoteDraft?
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Environment(ContentStore.self) private var content
    @State private var title = ""
    @State private var text = ""
    @State private var tags = ""
    @State private var loaded = false
    @State private var showSource = false

    var body: some View {
        NavigationStack {
            Form {
                TextField("Titlu", text: $title)
                Section("Notiță") {
                    TextEditor(text: $text).frame(minHeight: 220).font(.reading())
                }
                Section {
                    TextField("ex. cardio, de recitit", text: $tags)
                        .textInputAutocapitalization(.never)
                } header: {
                    Text("Etichete")
                } footer: {
                    Text("Separate prin virgulă. Nu scrie date care pot identifica un pacient.")
                }
                if let chID = note?.chapterID ?? preset?.chapterID, let ch = content.chapterInfo(chID) {
                    Section("Sursa") {
                        Button {
                            showSource = true
                        } label: {
                            Label(ch.title + ((note?.page ?? preset?.page).map { " · p. \($0)" } ?? ""), systemImage: "book.closed")
                        }
                        .disabled((note?.pid ?? preset?.pid) == nil)
                    }
                    .sheet(isPresented: $showSource) {
                        SourcePassageSheet(citation: content.citation(chapterID: chID, heading: nil, page: note?.page ?? preset?.page,
                                                                      pid: note?.pid ?? preset?.pid, quote: nil))
                    }
                }
            }
            .navigationTitle(note == nil ? "Notiță nouă" : "Notiță")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Anulează") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salvează") { save() }
                        .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .onAppear {
                guard !loaded else { return }
                loaded = true
                title = note?.title ?? preset?.title ?? ""
                text = note?.body ?? preset?.body ?? ""
                tags = (note?.tags ?? []).joined(separator: ", ")
            }
        }
    }

    private func save() {
        let cleanTitle = String(title.trimmingCharacters(in: .whitespaces).prefix(200))
        let tagList = tags.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.prefix(12)
        if let note {
            note.title = cleanTitle.isEmpty ? "Fără titlu" : cleanTitle
            note.body = String(text.prefix(20000))
            note.tags = Array(tagList)
            note.updatedAt = .now
        } else {
            context.insert(Note(title: cleanTitle.isEmpty ? "Fără titlu" : cleanTitle, body: String(text.prefix(20000)),
                                tags: Array(tagList), chapterID: preset?.chapterID, pid: preset?.pid, page: preset?.page))
        }
        context.saveOrLog("note")
        Haptics.tap()
        dismiss()
    }
}
