// Writes src/offscreen/hans.js: traditional → simplified Chinese, sign by sign, for the everyday
// traditional characters (Big5's first level), from the Unicode (ICU) tables built into macOS.
//   swift scripts/hans-data.swift
import Foundation

let big5 = String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(CFStringEncoding(CFStringEncodings.big5.rawValue)))
var pairs = "著着" // ICU leaves this one alone; in speech it is nearly always the 着 of 看着
for u in 0x4E00...0x9FFF {
  let s = String(UnicodeScalar(u)!)
  guard let b = s.data(using: big5), b.count == 2, b[0] >= 0xA4, b[0] <= 0xC6, s != "著" else { continue }
  if let h = s.applyingTransform(StringTransform("Hant-Hans"), reverse: false), h != s, h.unicodeScalars.count == 1 { pairs += s + h }
}
let out = """
/* Subling — traditional → simplified Chinese, sign by sign (\(pairs.count / 2) pairs), made by
 * scripts/hans-data.swift from the Unicode CLDR/ICU tables (Unicode License v3). */
(function (g) {
  const SL = (g.SL = g.SL || {});
  SL.HANS =
    '\(pairs)';
})(typeof globalThis !== 'undefined' ? globalThis : self);

"""
try! out.write(toFile: "src/offscreen/hans.js", atomically: true, encoding: .utf8)
print(pairs.count / 2, "pairs,", out.utf8.count, "bytes")
