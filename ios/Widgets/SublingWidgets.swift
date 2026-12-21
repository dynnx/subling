import SwiftUI
import WidgetKit

/// Subling on the Home Screen and the Lock Screen: the little house with today's windows, and a word
/// of the day from your own cards. A tap opens Today. The app writes what is shown (HouseVault);
/// the widget only reads it, and at midnight the windows go dark for the new day.
@main
struct SublingWidgets: WidgetBundle {
    var body: some Widget {
        HouseWidget()
    }
}

struct HouseEntry: TimelineEntry {
    let date: Date
    /// nil until Subling has been opened (or when this build can't share it with the widget).
    let snapshot: HouseSnapshot?
}

struct HouseProvider: TimelineProvider {
    func placeholder(in context: Context) -> HouseEntry { HouseEntry(date: .now, snapshot: .sample) }

    func getSnapshot(in context: Context, completion: @escaping (HouseEntry) -> Void) {
        completion(HouseEntry(date: .now, snapshot: context.isPreview ? (HouseVault.load() ?? .sample) : HouseVault.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<HouseEntry>) -> Void) {
        let now = Date.now
        let saved = HouseVault.load()
        let today = HouseSnapshot.dayKey(now)
        // A snapshot from an earlier day: nothing is done yet today.
        let current = saved.map { $0.day == today ? $0 : $0.freshDay(today) }
        var entries = [HouseEntry(date: now, snapshot: current)]
        let midnight = Calendar.current.startOfDay(for: now.addingTimeInterval(86_400))
        if let current { entries.append(HouseEntry(date: midnight, snapshot: current.freshDay(HouseSnapshot.dayKey(midnight)))) }
        // The sky follows the hour; the app asks for a redraw whenever the windows change.
        completion(Timeline(entries: entries, policy: .after(min(midnight, now.addingTimeInterval(3600)))))
    }
}

struct HouseWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "house", provider: HouseProvider()) { entry in
            HouseWidgetView(entry: entry)
                .widgetURL(URL(string: "subling://today"))
        }
        .configurationDisplayName("Subling House")
        .description("Your little house with today’s steps, and a word of the day from your cards.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
        .contentMarginsDisabled()
    }
}

struct HouseWidgetView: View {
    let entry: HouseEntry
    @Environment(\.widgetFamily) private var family

    private var hour: Int { Calendar.current.component(.hour, from: entry.date) }

    var body: some View {
        switch family {
        case .accessoryInline: inline
        case .accessoryCircular: circular
        case .accessoryRectangular: rectangular
        case .systemMedium: medium
        default: small
        }
    }

    private var extras: HouseExtras {
        guard let s = entry.snapshot else { return .off }
        return HouseExtras(streak: s.streak, month: Calendar.current.component(.month, from: entry.date), on: s.extras)
    }

    private var lights: [Bool] { entry.snapshot?.lights ?? [false, false, false] }

    private var status: String {
        guard let s = entry.snapshot else { return String(localized: "Open Subling to start") }
        if s.stepsLeft == 0 { return String(localized: "All done today") }
        return String(AttributedString(localized: "^[\(s.stepsLeft) step](inflect: true) left").characters)
    }

    // MARK: Home Screen

    private var small: some View {
        ZStack(alignment: .topLeading) {
            HouseScene(lights: lights, hour: hour, extras: extras)
            VStack(alignment: .leading, spacing: 2) {
                Text(status).font(.system(.subheadline, design: .rounded, weight: .semibold))
                if let s = entry.snapshot, s.streak > 1 {
                    Label("\(s.streak)", systemImage: "flame.fill").font(.system(.caption, design: .rounded, weight: .medium)).foregroundStyle(.orange)
                }
            }
            .foregroundStyle(Color.primary.opacity(0.85))
            .padding(12)
        }
        .containerBackground(for: .widget) { Color.clear }
    }

    private var medium: some View {
        HStack(spacing: 0) {
            HouseScene(lights: lights, hour: hour, extras: extras)
                .frame(maxWidth: .infinity)
            VStack(alignment: .leading, spacing: 6) {
                Text(status).font(.system(.caption, design: .rounded, weight: .semibold)).foregroundStyle(.secondary)
                if let s = entry.snapshot, !s.word.isEmpty {
                    Text(s.word).font(.system(.title2, design: .rounded, weight: .bold)).lineLimit(1).minimumScaleFactor(0.6)
                    Text(s.meaning).font(.system(.subheadline, design: .rounded)).foregroundStyle(.secondary).lineLimit(2)
                } else {
                    Text("Word of the Day").font(.system(.headline, design: .rounded))
                    Text("Make a few cards, and one of their words shows up here.").font(.system(.caption, design: .rounded)).foregroundStyle(.secondary)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .background(Color(.systemBackground).opacity(0.92))
        }
        .containerBackground(for: .widget) { Color(.systemBackground) }
    }

    // MARK: Lock Screen

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                Image(systemName: "house.fill")
                Text(status).lineLimit(1)
            }
            .font(.system(.caption, design: .rounded, weight: .semibold))
            if let s = entry.snapshot, !s.word.isEmpty {
                Text(s.word).font(.system(.headline, design: .rounded)).lineLimit(1)
                Text(s.meaning).font(.system(.caption, design: .rounded)).lineLimit(1).foregroundStyle(.secondary)
            } else {
                Windows(lights: lights).frame(height: 14)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .containerBackground(for: .widget) { Color.clear }
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 2) {
                Image(systemName: entry.snapshot?.stepsLeft == 0 ? "house.fill" : "house")
                    .font(.system(size: 18, weight: .semibold))
                Windows(lights: lights).frame(width: 34, height: 8)
            }
        }
        .containerBackground(for: .widget) { Color.clear }
    }

    private var inline: some View {
        Label(entry.snapshot.map { $0.word.isEmpty ? status : "\($0.word) · \($0.meaning)" } ?? status, systemImage: "house.fill")
            .containerBackground(for: .widget) { Color.clear }
    }
}

/// The windows as little squares, for the small Lock Screen spaces.
private struct Windows: View {
    let lights: [Bool]

    var body: some View {
        HStack(spacing: 3) {
            ForEach(Array(lights.enumerated()), id: \.offset) { _, lit in
                RoundedRectangle(cornerRadius: 2, style: .continuous)
                    .fill(lit ? AnyShapeStyle(.primary) : AnyShapeStyle(.primary.opacity(0.25)))
            }
        }
    }
}

extension HouseSnapshot {
    static let sample = HouseSnapshot(day: HouseSnapshot.dayKey(.now), lights: [true, false, false], streak: 4, extras: true,
                                      lang: "es", word: "la cuchara", meaning: "the spoon")
}

#Preview(as: .systemSmall) { HouseWidget() } timeline: { HouseEntry(date: .now, snapshot: .sample) }
#Preview(as: .systemMedium) { HouseWidget() } timeline: { HouseEntry(date: .now, snapshot: .sample) }
#Preview(as: .accessoryRectangular) { HouseWidget() } timeline: { HouseEntry(date: .now, snapshot: .sample) }
