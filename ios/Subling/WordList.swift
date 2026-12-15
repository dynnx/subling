import Foundation

enum WordList {
    /// One word per line, or the first column of a CSV or TSV: the same reading as the settings page
    /// in the browser (`parseWordList` in src/options/options.js).
    static func parse(_ text: String) -> [String] {
        // (A BOM, and "\r\n", which Swift sees as one character.)
        text.replacingOccurrences(of: "\u{FEFF}", with: "").components(separatedBy: .newlines).compactMap { line in
            let l = line.trimmingCharacters(in: .whitespaces)
            var word = ""
            if l.hasPrefix("\"") {
                // A quoted cell may hold commas, and "" for a quote.
                var rest = l.dropFirst()
                while let c = rest.first {
                    rest = rest.dropFirst()
                    guard c == "\"" else { word.append(c); continue }
                    if rest.first != "\"" { break }
                    word.append("\"")
                    rest = rest.dropFirst()
                }
            } else {
                word = l.split(omittingEmptySubsequences: false) { "\t,;".contains($0) }.first.map(String.init) ?? ""
            }
            word = word.trimmingCharacters(in: .whitespaces)
            return word.isEmpty || word.count >= 60 || word.lowercased() == "word" ? nil : word
        }
    }
}
