import Foundation

/// Text normalisation shared by grading, search and the blank checker.
/// Mirrors `fold`, `words` and `content_stems` in app/server.py so both apps grade identically.
enum TextTools {
    /// Lower-case, compatibility-decomposed, combining marks removed ("Ţesut" -> "tesut").
    static func fold(_ s: String) -> String {
        let decomposed = s.lowercased().decomposedStringWithCompatibilityMapping
        var out = String.UnicodeScalarView()
        for scalar in decomposed.unicodeScalars where scalar.properties.generalCategory != .nonspacingMark {
            out.append(scalar)
        }
        return String(out)
    }

    /// ASCII alphanumeric runs of the folded text.
    static func words(_ s: String) -> [String] {
        var result: [String] = []
        var current = ""
        for ch in fold(s).unicodeScalars {
            if ("a"..."z").contains(ch) || ("0"..."9").contains(ch) {
                current.unicodeScalars.append(ch)
            } else if !current.isEmpty {
                result.append(current)
                current = ""
            }
        }
        if !current.isEmpty { result.append(current) }
        return result
    }

    /// Six-letter stems of the content words (length ≥ 4, not a stop word, not a number).
    static func contentStems(_ s: String, stopwords: Set<String>, length: Int = 6) -> [String] {
        words(s).compactMap { w in
            guard w.count >= 4, !stopwords.contains(w), !w.allSatisfy(\.isNumber) else { return nil }
            return String(w.prefix(length))
        }
    }

    /// Splits on sentence ends followed by an upper-case letter or "(".
    static func sentences(_ text: String) -> [String] {
        let collapsed = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        var out: [String] = []
        var start = collapsed.startIndex
        var i = collapsed.startIndex
        while i < collapsed.endIndex {
            let c = collapsed[i]
            let next = collapsed.index(after: i)
            if ".;!?".contains(c), next < collapsed.endIndex, collapsed[next] == " " {
                let after = collapsed.index(after: next)
                if after < collapsed.endIndex, collapsed[after].isUppercase || collapsed[after] == "(" {
                    out.append(String(collapsed[start...i]))
                    start = after
                    i = after
                    continue
                }
            }
            i = next
        }
        if start < collapsed.endIndex { out.append(String(collapsed[start...])) }
        return out
    }

    /// Accent-insensitive "contains" for search fields.
    static func matches(_ haystack: String, query: String) -> Bool {
        let q = fold(query).trimmingCharacters(in: .whitespaces)
        return q.isEmpty || fold(haystack).contains(q)
    }
}
