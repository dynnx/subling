import XCTest
@testable import SublingHarbor

final class EarsHintsTests: XCTestCase {
    private let french: Set<String> = ["au", "ski", "qui", "vient", "le", "la", "skyline", "démoli", "du", "je", "de", "bo", "pour", "un", "double", "tape", "est"]
    private func fix(_ hints: [String], _ words: [(String, Double)]) -> [String] {
        let w = words.enumerated().map { EarsHints.Word(text: $1.0, start: Double($0), end: Double($0) + 0.5, sure: $1.1) }
        return EarsHints(hints).fix(w, known: { self.french.contains($0) }).map(\.text)
    }

    func testWhatCountsAsAHint() {
        XCTAssertEqual(EarsHints(nil).words, [])
        XCTAssertEqual(EarsHints("boost").words, [])
        XCTAssertEqual(EarsHints(["  flip \n reset ", "FLIP RESET", 3, "a", "https://x.y", "123", "one two three four five", String(repeating: "x", count: 90)] as [Any]).words, ["flip reset"])
        XCTAssertEqual(EarsHints((0..<300).map { "word\($0)" }).words.count, EarsHints.most)
    }

    func testAWordThatIsNoWordBecomesTheHintItSoundsLike() {
        XCTAssertEqual(fix(["Skyline", "Fennec", "supersonic"], [(" la", 1), (" Scalan.", 0.9), (" Fennex", 0.9), (" supersic,", 0.9)]), [" la", " Skyline.", " Fennec", " supersonic,"])
    }

    func testAnUnsureRecognizerAndASplitName() {
        XCTAssertEqual(fix(["Oski"], [(" Avec", 1), (" au", 0.4), (" ski", 0.8), (" qui", 1)]), [" Avec", " Oski", " qui"])
        XCTAssertEqual(fix(["Oski"], [(" au", 0.95), (" ski", 0.97)]), [" au", " ski"], "sure of it: skiing")
    }

    func testRealWordsStay() {
        XCTAssertEqual(fix(["demo", "Dust"], [(" démoli", 0.5), (" du", 1), (" boost", 1), (" de", 0.3), (" bo.", 0.5)]), [" démoli", " du", " boost", " de", " bo."])
        XCTAssertEqual(fix(["double tap"], [(" double", 0.9), (" tape", 0.9)]), [" double", " tape"])
        XCTAssertEqual(fix([], [(" Scalan", 0.1)]), [" Scalan"])
    }

    func testTimesOfAJoinedName() {
        let w = [EarsHints.Word(text: " au", start: 1, end: 1.2, sure: 0.3), EarsHints.Word(text: " ski,", start: 1.2, end: 1.6, sure: 0.4)]
        XCTAssertEqual(EarsHints(["Oski"]).fix(w, known: { _ in true }), [EarsHints.Word(text: " Oski,", start: 1, end: 1.6, sure: 0.3)])
    }

    func testOtherScriptsAreLeftAlone() {
        XCTAssertEqual(fix(["火箭联盟", "Rocket League"], [("火", 0.2), ("箭", 0.2), ("连", 0.2)]), ["火", "箭", "连"])
    }

    @MainActor func testTheAddressCanOnlyAskToListen() {
        func ok(_ s: String) -> Bool { Quiet.asksToListen(URL(string: s)!) }
        XCTAssertTrue(ok("subling://listen"))
        XCTAssertTrue(ok("subling://listen/"))
        for s in ["subling://open", "subling://listen/x", "subling://listen?page=cards", "subling://listen#x", "subling:listen", "https://listen"] { XCTAssertFalse(ok(s), s) }
    }
}
