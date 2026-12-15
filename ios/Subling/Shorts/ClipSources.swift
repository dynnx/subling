import Foundation
import Observation
import UIKit

// The Shorts feed's clips come from more than YouTube: Twitch clips (from the engine, feed.js)
// and TikTok videos (found here, by TikTok's own web page in a hidden web view).
// YouTube clips keep playing in ShortsPlayer; the others in OtherClipPlayer, and their subtitles
// come from TikTok's own caption file or from speech recognition on the iPhone (Transcriber).
//
// CONTRACT (shared by the feed model/UI work and the player/source work, keep it stable):
// - Clip ids: YouTube "<11 chars>", Twitch "tw:<slug>", TikTok "tt:<numeric id>".
// - Channel ids: YouTube "UC…", Twitch "tw:<login>", TikTok "tt:<uniqueId>".
// - Subtitles from Transcriber / TikTok are returned as text the engine's feed.captions already
//   reads: json3 (YouTube's timed-text JSON, with tOffsetMs per word) or WebVTT.

enum ClipSource: String, Codable, Equatable {
    case youtube, twitch, tiktok

    static func of(id: String) -> ClipSource {
        if id.hasPrefix("tw:") { return .twitch }
        if id.hasPrefix("tt:") { return .tiktok }
        return .youtube
    }

    var label: String {
        switch self {
        case .youtube: "YouTube"
        case .twitch: "Twitch"
        case .tiktok: "TikTok"
        }
    }
}

/// A TikTok video found by `TikTokSource`.
struct TikTokItem: Equatable {
    let id: String            // "tt:<numeric id>"
    let author: String        // uniqueId, without "@"
    let authorName: String
    let title: String
    let at: Double            // seconds since 1970
    let topic: String         // the interest it was found for
    /// TikTok's own caption files, by language code (WebVTT URLs).
    let captions: [String: URL]
    /// A direct video address when TikTok gave one (needs TikTok's cookies; may be nil).
    let playURL: URL?
}

/// Finds TikTok videos for the person's interests (creator pages, tags, search), in a hidden
/// web view running TikTok's own page; items are captured from the page's own API answers.
@MainActor
protocol TikTokFinding: AnyObject {
    /// Up to `count` videos for these interests (interest ids, see feed.js INTERESTS) in this
    /// language, not in `exclude`. Throws when TikTok can't be reached.
    func find(interests: [String], lang: String, count: Int, exclude: Set<String>) async throws -> [TikTokItem]
    /// TikTok's caption file for a video, in a language, as WebVTT text; nil when it has none.
    func captions(for item: TikTokItem, lang: String) async -> String?
}

/// Turns a clip's speech into timed subtitles, on the iPhone (Speech framework).
@MainActor
protocol Transcribing: AnyObject {
    /// json3 text (events with segs and tOffsetMs per word) for the audio at `url`, in `lang`;
    /// nil when the language can't be recognized or nothing was said.
    func transcribe(url: URL, lang: String) async -> String?
}

/// Plays Twitch and TikTok clips (YouTube stays in ShortsPlayer). Same shape as ShortsPlayer so the
/// feed can drive either: one shared view, events for time/end/failure.
/// What `OtherClipPlaying` tells the feed (Swift can't nest a type in a protocol, so it lives here;
/// `OtherClipPlaying.Event` names it too).
enum OtherClipEvent {
    case time(Double)
    case ended
    case failed(id: String, message: String)
    /// The clip's subtitles are ready (json3 or WebVTT text).
    case subtitles(id: String, text: String)
    /// There are no subtitles in the language and none could be made.
    case noSubtitles(id: String)
}

@MainActor
protocol OtherClipPlaying: AnyObject {
    typealias Event = OtherClipEvent
    var onEvent: ((Event) -> Void)? { get set }
    var playing: Bool { get }
    var time: Double { get }
    var duration: Double { get }
    /// The view that shows the picture (put where the YouTube web view goes).
    var view: UIView { get }
    /// Starts a clip: id "tw:<slug>" or "tt:<id>". For TikTok, pass the item found.
    func load(_ id: String, tiktok: TikTokItem?, start: Double, language: String)
    func play()
    func pause()
    func stop()
    func seek(_ t: Double)
    var rate: Double { get set }
}
