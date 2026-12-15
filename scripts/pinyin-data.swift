// Writes src/bg/pinyin-data.js: the everyday reading of each Chinese character, from the Unicode
// (ICU) tables built into macOS, and a traditional → simplified map for the characters in the
// word lists of src/bg/pinyin.js. Only needed when those lists gain words written with new characters:
//   swift scripts/pinyin-data.swift
import Foundation

func encodable(_ s: String, _ e: CFStringEncodings) -> [UInt8] {
  let enc = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(e.rawValue)))
  return [UInt8](s.data(using: enc) ?? Data())
}
var bySyllable: [String: String] = [:]
var count = 0
let words = try! String(contentsOfFile: "src/bg/pinyin.js", encoding: .utf8)
let used = Set(words.filter { ("\u{4E00}"..."\u{9FFF}").contains($0) })
var pairs = ""
for u in 0x4E00...0x9FFF {
  let s = String(UnicodeScalar(u)!)
  // The characters of GB 2312 (simplified) and Big5's everyday level (traditional).
  let gb = encodable(s, .EUC_CN), big = encodable(s, .big5)
  let everyday = !gb.isEmpty || (big.count == 2 && big[0] >= 0xA4 && big[0] <= 0xC6)
  guard everyday || used.contains(Character(s)) else { continue }
  guard let r = s.applyingTransform(.mandarinToLatin, reverse: false), r != s else { continue }
  bySyllable[r.precomposedStringWithCanonicalMapping, default: ""] += s
  count += 1
  if let h = s.applyingTransform(StringTransform("Hant-Hans"), reverse: false), h != s, h.count == 1, used.contains(Character(h)) { pairs += s + h }
}
let table = bySyllable.keys.sorted().map { $0 + bySyllable[$0]! }.joined(separator: " ")
let out = """
/* Subling — pinyin of single characters (\(count)), made by scripts/pinyin-data.swift from the
 * Unicode CLDR/ICU tables (Unicode License v3). Don't edit: corrections go into pinyin.js. */
(function (g) {
  const SL = (g.SL = g.SL || {});
  SL.PINYIN_CHARS =
    '\(table)';
  SL.PINYIN_SIMPLIFIED =
    '\(pairs)';
})(typeof self !== 'undefined' ? self : globalThis);

"""
try! out.write(toFile: "src/bg/pinyin-data.js", atomically: true, encoding: .utf8)
print(count, "characters,", pairs.count / 2, "pairs,", out.utf8.count, "bytes")
