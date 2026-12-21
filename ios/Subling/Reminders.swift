import Foundation
import Observation
import UserNotifications

/// A daily nudge: a local notification at the time chosen in Settings (or offered on the first day),
/// with how many cards will be due then (the engine's own queue, asked for that moment). A day
/// without cards gets a gentle "a few new words?" instead, unless today's new words are done
/// already. Scheduled a week ahead and again whenever the app goes to the background, so the counts
/// stay right. Off until turned on, and iOS asks for permission only then. A tap opens Review, or
/// New Words for the gentle one. Created when the app starts, so a tap that launches the app reaches it.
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
    /// Opens what a reminder is about (set by the app). A reminder tapped before it is set opens it then.
    @ObservationIgnored var open: ((AppTab) -> Void)? {
        didSet {
            if let open, let t = openPending {
                openPending = nil
                open(t)
            }
        }
    }
    @ObservationIgnored private var openPending: AppTab?
    /// Today's new words are done (set by the app): no gentle nudge today then.
    @ObservationIgnored var wordsDoneToday: (() -> Bool)?
    /// Counts each reschedule: one that is overtaken (turned off, a new time) stops before adding.
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var running: Task<Void, Never>?

    @ObservationIgnored private let defaults = UserDefaults.standard
    @ObservationIgnored private let center = UNUserNotificationCenter.current()
    @ObservationIgnored private var task: Task<Void, Never>?
    nonisolated private static let prefix = "subling.cards."
    nonisolated private static let days = 7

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
    /// Several can be asked for at once (the app went to the background and came back; the time
    /// changed). They run one after another, and one that is overtaken stops at its next step, so it
    /// never brings back a reminder that was turned off or moved.
    func reschedule(lang: String) async {
        generation += 1
        let run = generation
        let previous = running
        let task = Task {
            await previous?.value
            guard run == self.generation else { return } // a newer one follows
            await self.schedule(lang: lang, run: run)
        }
        running = task
        await task.value
    }

    private func schedule(lang: String, run: Int) async {
        let ids = (0..<Self.days).map { Self.prefix + String($0) }
        center.removePendingNotificationRequests(withIdentifiers: ids)
        next = nil
        guard enabled else { return }
        let settings = await center.notificationSettings()
        guard run == generation else { return }
        denied = settings.authorizationStatus == .denied
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        let cal = Calendar.current
        let name = Language.displayName(lang)
        for slot in ReminderSchedule.slots(minutes: minutes, days: Self.days, now: Date(), calendar: cal) {
            let n = await dueCount(lang: lang, at: slot.date)
            guard run == generation else { return }
            let content = UNMutableNotificationContent()
            if n > 0 {
                content.title = String(localized: "Time for your cards")
                content.body = n == 1
                    ? String(localized: "1 \(name) card is ready to review.")
                    : String(localized: "\(n) \(name) cards are ready to review.")
                content.userInfo = ["open": AppTab.study.rawValue]
            } else {
                if cal.isDateInToday(slot.date), wordsDoneToday?() == true { continue }
                content.title = String(localized: "Your little house is waiting")
                content.body = String(localized: "A few new \(name) words? It only takes a minute.")
                content.userInfo = ["open": AppTab.newWords.rawValue]
            }
            content.sound = .default
            let when = ReminderSchedule.components(of: slot.date, calendar: cal)
            let req = UNNotificationRequest(identifier: Self.prefix + String(slot.index), content: content,
                                            trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false))
            try? await center.add(req)
            if next == nil { next = (slot.date, n) }
            guard run == generation else { return }
        }
    }

    /// Cards due at a moment: reviews and learning cards by then, and that day's new cards.
    private func dueCount(lang: String, at date: Date) async -> Int {
        let q = try? await SublingRuntime.shared.send(["type": "cards.queue", "lang": lang, "now": date.timeIntervalSince1970 * 1000])
        return Int(q?["counts"]?["due"]?.int64Value ?? 0)
    }

    // A reminder tapped: Review, or New Words.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard response.notification.request.identifier.hasPrefix(Self.prefix) else { return }
        let raw = response.notification.request.content.userInfo["open"] as? String
        await MainActor.run {
            let tab = raw.flatMap(AppTab.init(rawValue:)) ?? .study
            if let open = self.open { open(tab) } else { self.openPending = tab }
        }
    }

    // While Subling is open, the reminder stays quiet (the Cards tab shows its badge).
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        []
    }
}
