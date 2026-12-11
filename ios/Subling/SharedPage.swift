import Foundation

/// subling://watch?url=<page>: what the share extension (ios/Share) opens. Only web pages.
enum SharedPage {
    static func target(_ url: URL) -> URL? {
        guard url.scheme?.lowercased() == "subling", url.host()?.lowercased() == "watch",
              let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value,
              let page = URL(string: raw), let s = page.scheme?.lowercased(), s == "http" || s == "https", page.host() != nil
        else { return nil }
        return page
    }
}
