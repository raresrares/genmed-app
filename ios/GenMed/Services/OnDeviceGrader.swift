import Foundation
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Model-based recall grading with Apple's on-device language model (iOS 26+). The answer never leaves the
/// device. Available only when Apple Intelligence is on and the model supports Romanian.
enum OnDeviceGrader {
    enum Availability: Equatable {
        case available
        case unavailable(String)
    }

    static func availability() -> Availability {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            let model = SystemLanguageModel.default
            switch model.availability {
            case .available:
                guard model.supportsLocale(Locale(identifier: "ro_RO")) else {
                    return .unavailable("Modelul Apple de pe dispozitiv nu suportă încă limba română.")
                }
                return .available
            case .unavailable(.deviceNotEligible):
                return .unavailable("Dispozitivul nu suportă Apple Intelligence.")
            case .unavailable(.appleIntelligenceNotEnabled):
                return .unavailable("Activează Apple Intelligence în Configurări.")
            case .unavailable(.modelNotReady):
                return .unavailable("Modelul Apple Intelligence se descarcă încă.")
            case .unavailable:
                return .unavailable("Modelul de pe dispozitiv nu este disponibil.")
            }
        }
        return .unavailable("Necesită iOS 26 sau mai nou.")
        #else
        return .unavailable("Necesită iOS 26 sau mai nou.")
        #endif
    }

    static func grade(heading: String, original: String, ideas: [String], answer: String) async throws -> RecallResult {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            return try await ModelGrader.grade(heading: heading, original: original, ideas: ideas, answer: answer)
        }
        #endif
        throw GradingError.unavailable
    }

    enum GradingError: LocalizedError {
        case unavailable
        var errorDescription: String? { "Evaluarea AI pe dispozitiv nu este disponibilă." }
    }
}

#if canImport(FoundationModels)
@available(iOS 26.0, *)
@Generable
struct GeneratedIdeaVerdict {
    @Guide(description: "Ideea esențială, copiată exact din listă")
    var idea: String
    @Guide(description: "covered dacă răspunsul o redă corect, partial dacă doar o atinge, missing dacă lipsește",
           .anyOf(["covered", "partial", "missing"]))
    var status: String
}

@available(iOS 26.0, *)
@Generable
struct GeneratedRecallGrade {
    @Guide(description: "Câte un verdict pentru fiecare idee esențială, în ordine")
    var ideas: [GeneratedIdeaVerdict]
    @Guide(description: "Afirmații din răspunsul studentului care contrazic textul manualului; listă goală dacă nu sunt")
    var errors: [String]
    @Guide(description: "Scor 0–100: cât din conținutul esențial a reprodus corect", .range(0...100))
    var score: Int
    @Guide(description: "2–3 propoziții în română: ce a reținut bine și ce trebuie recitit")
    var feedback: String
}

@available(iOS 26.0, *)
private enum ModelGrader {
    static func grade(heading: String, original: String, ideas: [String], answer: String) async throws -> RecallResult {
        // The on-device model has a small context window: keep the passage and answer short.
        let session = LanguageModelSession(instructions: """
            Ești examinator la rezidențiat. Compari ce a scris un student din memorie cu textul din manual. \
            Judeci doar după textul dat, nu după cunoștințe proprii. Răspunzi în limba română.
            """)
        let prompt = """
            Secțiunea: „\(heading)”

            Textul din manual:
            \(String(original.prefix(3500)))

            Ideile esențiale:
            \(ideas.enumerated().map { "\($0.offset + 1). \($0.element)" }.joined(separator: "\n"))

            Răspunsul studentului:
            \(String(answer.prefix(2500)))
            """
        let response = try await session.respond(to: prompt, generating: GeneratedRecallGrade.self,
                                                  options: GenerationOptions(temperature: 0))
        let g = response.content
        let verdicts = g.ideas.map { IdeaVerdict(idea: $0.idea, status: IdeaStatus(rawValue: $0.status) ?? .missing) }
        return RecallResult(score: max(0, min(100, g.score)), ideas: verdicts, missingTerms: [], foundTerms: [],
                            errors: g.errors, feedback: g.feedback, grader: "on-device:apple", warning: nil)
    }
}
#endif
