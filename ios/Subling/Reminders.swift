import Foundation
import Observation
import UserNotifications

/// A daily reminder to study the cards: a local notification at the time chosen in Settings, with
/// how many cards will be due then (the engine's own queue, asked for that moment). Scheduled a
/// week ahead and again whenever the app goes to the background, so the counts stay right; a day
/// with nothing due gets no reminder. Off until turned on, and iOS asks for permission only then.
/// A tap on the reminder opens the Cards tab.
@MainActor
@Observable
final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Reminders()

    /// The reminder is on (kept on this iPhone only).
    private(set) var enabled: Bool
    /// The time of day it comes, as minutes after midnight.
    private(set) var minutes: Int
    /// The next reminder scheduled, with its card count; nil when none is.
    private(set) var next: (date: Date, count: Int)?
    /// Notifications are turned off for Subling in iOS Settings.
    private(set) var denied = false
    /// Opens the Cards tab (set by the app).
    @ObservationIgnored var openCards: (() -> Void)?

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private let center = UNUserNotificationCenter.current()
    @ObservationIgnored private var task: Task<Void, Never>?
    private static let prefix = "subling.cards."
    private static let days = 7

    override private init() {
        enabled = defaults.bool(forKey: "reminder.on")
        minutes = defaults.object(forKey: "reminder.minutes") as? Int ?? 19 * 60
        super.init()
        center.delegate = self
    }

    /// The time as a date today (for a time picker).
    var time: Date {
        Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: Date()) ?? Date()
    }

    /// Turn the reminder on or off. On asks iOS for permission first; refused, it stays off.
    func setEnabled(_ on: Bool, lang: String) async {
        if on {
            let ok = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            denied = !ok
            guard ok else {
                enabled = false
                defaults.set(false, forKey: "reminder.on")
                return
            }
        }
        enabled = on
        defaults.set(on, forKey: "reminder.on")
        await reschedule(lang: lang)
    }

    func setTime(_ date: Date, lang: String) {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        minutes = (c.hour ?? 19) * 60 + (c.minute ?? 0)
        defaults.set(minutes, forKey: "reminder.minutes")
        task?.cancel()
        task = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(400)) // the wheel settles first
            guard let self, !Task.isCancelled else { return }
            await self.reschedule(lang: lang)
        }
    }

    /// Replace the pending reminders with the next week's, each with the cards due at its time.
    func reschedule(lang: String) async {
        let ids = (0..<Self.days).map { Self.prefix + String($0) }
        center.removePendingNotificationRequests(withIdentifiers: ids)
        next = nil
        guard enabled else { return }
        let settings = await center.notificationSettings()
        denied = settings.authorizationStatus == .denied
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        let cal = Calendar.current
        let now = Date()
        let name = Language.displayName(lang)
        for day in 0..<Self.days {
            guard let d = cal.date(byAdding: .day, value: day, to: now),
                  let fire = cal.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: d),
                  fire > now.addingTimeInterval(60) else { continue }
            let n = await dueCount(lang: lang, at: fire)
            guard n > 0 else { continue }
            let content = UNMutableNotificationContent()
            content.title = String(localized: "Time for your cards")
            content.body = n == 1
                ? String(localized: "1 \(name) card is ready to review.")
                : String(localized: "\(n) \(name) cards are ready to review.")
            content.sound = .default
            let when = cal.dateComponents([.year, .month, .day, .hour, .minute], from: fire)
            let req = UNNotificationRequest(identifier: Self.prefix + String(day), content: content, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false))
            try? await center.add(req)
            if next == nil { next = (fire, n) }
        }
    }

    /// Cards due at a moment: reviews and learning cards by then, and that day's new cards.
    private func dueCount(lang: String, at date: Date) async -> Int {
        let q = try? await SublingRuntime.shared.send(["type": "cards.queue", "lang": lang, "now": date.timeIntervalSince1970 * 1000])
        return Int(q?["counts"]?["due"]?.int64Value ?? 0)
    }

    // A reminder tapped: the Cards tab.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard response.notification.request.identifier.hasPrefix(Self.prefix) else { return }
        await MainActor.run { self.openCards?() }
    }

    // While Subling is open, the reminder stays quiet (the Cards tab shows its badge).
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        []
    }
}
