import Foundation

/// When the daily reminders come (Reminders.swift): the chosen time of day on each of the next
/// days, in the calendar's time zone. Kept apart from the notification code so the tests can check
/// it with any time zone and clock.
enum ReminderSchedule {
    /// One reminder: its slot (0 = the first day of the week scheduled) and when it fires.
    struct Slot: Equatable {
        let index: Int
        let date: Date
    }

    /// The time of day (minutes after midnight) on `days` days from `now`'s day. A time that has
    /// passed today, or is less than `lead` seconds away, is left out. On the day the clocks go
    /// forward, a time in the skipped hour comes at the first moment after it.
    static func slots(minutes: Int, days: Int, now: Date, calendar: Calendar, lead: TimeInterval = 60) -> [Slot] {
        let m = min(max(minutes, 0), 24 * 60 - 1)
        let hour = m / 60, minute = m % 60
        let today = calendar.startOfDay(for: now)
        var out: [Slot] = []
        for day in 0..<max(days, 0) {
            guard let d = calendar.date(byAdding: .day, value: day, to: today),
                  let fire = calendar.date(bySettingHour: hour, minute: minute, second: 0, of: d),
                  calendar.isDate(fire, inSameDayAs: d),
                  fire > now.addingTimeInterval(lead) else { continue }
            out.append(Slot(index: day, date: fire))
        }
        return out
    }

    /// The trigger's date components: the local wall-clock time, with no time zone, so a reminder
    /// set for 19:00 still comes at 19:00 after the iPhone moves to another time zone.
    static func components(of date: Date, calendar: Calendar) -> DateComponents {
        calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
    }
}
