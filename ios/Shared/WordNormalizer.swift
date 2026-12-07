import Foundation

/// Same as SL.normWord in the extension: NFC, no punctuation/symbols/spaces at either end, lower case.
enum WordNormalizer {
    private static let edge = CharacterSet.punctuationCharacters.union(.symbols).union(.whitespacesAndNewlines)

    static func normalize(_ word: String, lang: String) -> String {
        let s = word.precomposedStringWithCanonicalMapping.trimmingCharacters(in: edge)
        return s.lowercased(with: Locale(identifier: lang))
    }
}
