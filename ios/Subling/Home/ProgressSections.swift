import Charts
import SwiftUI

/// How it is going: known words over time and the last seven days in a line.
struct ProgressSections: View {
    let home: HomeModel
    let pickLevel: () -> Void
    let showActivity: () -> Void
    @Environment(AppModel.self) private var model

    var body: some View {
        let lang = model.targetLang
        let known = KnownWords(model.words(in: lang))
        Section {
            if known.total > 0 {
                KnownWordsCard(known: known)
            } else {
                Button(action: pickLevel) {
                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Know some \(Language.displayName(lang)) already?").foregroundStyle(.primary)
                            Text("Pick your level, and its most common words count as known.").font(.subheadline).foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "chart.bar.fill")
                    }
                }
            }
            if home.week.active {
                Button(action: showActivity) {
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Last 7 Days").font(.headline)
                            Text(week).font(.subheadline).foregroundStyle(.secondary).monospacedDigit()
                        }
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("home.activity")
            }
        } header: {
            SectionTitle(title: "Progress")
        }
    }

    /// Only what happened: no row of zeros.
    private var week: String {
        let w = home.week
        return [(w.minutes, String(localized: "\(w.minutes) min watched")), (w.lookups, w.lookups == 1 ? String(localized: "1 lookup") : String(localized: "\(w.lookups) lookups")), (w.cards, w.cards == 1 ? String(localized: "1 card made") : String(localized: "\(w.cards) cards made"))]
            .filter { $0.0 > 0 }.map(\.1).joined(separator: " · ")
    }
}

/// When each known word became known (the words' change times, as in `stats.words`).
struct KnownWords: Equatable {
    let total: Int
    private let byDay: [String: Int]

    init(_ words: [String: WordEntry]) {
        var n = 0
        var days: [String: Int] = [:]
        // Formatting a day is slow next to adding one up: words marked together share a timestamp.
        var keys: [Int64: String] = [:]
        for e in words.values where e.status == WordStatus.known.rawValue {
            n += 1
            guard e.ts > 0 else { continue }
            let hour = e.ts / 3_600_000
            let key = keys[hour] ?? Day.key(Date(timeIntervalSince1970: Double(e.ts) / 1000))
            keys[hour] = key
            days[key, default: 0] += 1
        }
        total = n
        byDay = days
    }

    struct Point: Identifiable, Equatable {
        let date: Date
        let count: Int
        let added: Int
        var id: Date { date }
    }

    /// The running count for each of the last `n` days. Words from before (or without a date) are the start.
    func points(days n: Int) -> [Point] {
        let dates = Day.last(n)
        let added = dates.map { byDay[Day.key($0)] ?? 0 }
        var count = max(0, total - added.reduce(0, +))
        return zip(dates, added).map { date, new in
            count += new
            return Point(date: date, count: count, added: new)
        }
    }
}

private struct KnownWordsCard: View {
    let known: KnownWords
    @State private var range = 30
    @State private var selected: Date?

    var body: some View {
        let points = known.points(days: range)
        let picked = selected.flatMap { d in points.last { $0.date <= d } }
        let gained = points.reduce(0) { $0 + $1.added }
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Known Words").font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                Text(picked?.count ?? known.total, format: .number)
                    .font(.largeTitle.weight(.bold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                Text(picked.map { caption($0) } ?? summary(gained))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            .accessibilityElement(children: .combine)
            chart(points, picked: picked)
                .frame(height: 150)
            Picker("Range", selection: $range) {
                Text("30 Days").tag(30)
                Text("90 Days").tag(90)
                Text("Year").tag(365)
            }
            .pickerStyle(.segmented)
        }
        .padding(.vertical, 8)
        .onChange(of: range) { selected = nil }
    }

    private func chart(_ points: [KnownWords.Point], picked: KnownWords.Point?) -> some View {
        let low = points.first?.count ?? 0
        let high = points.last?.count ?? 0
        // Room under a flat line, and never a scale of fractions of a word.
        let pad = max(2, Int((Double(high - low) * 0.15).rounded()))
        let floor = max(0, low - pad)
        return Chart {
            ForEach(points) { p in
                AreaMark(x: .value("Day", p.date), yStart: .value("Known", floor), yEnd: .value("Known", p.count))
                    .foregroundStyle(.linearGradient(colors: [WordStatus.known.color.opacity(0.28), WordStatus.known.color.opacity(0.02)], startPoint: .top, endPoint: .bottom))
                LineMark(x: .value("Day", p.date), y: .value("Known", p.count))
                    .foregroundStyle(WordStatus.known.color)
                    .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            }
            if let picked {
                RuleMark(x: .value("Day", picked.date)).foregroundStyle(Color(.separator))
                PointMark(x: .value("Day", picked.date), y: .value("Known", picked.count)).foregroundStyle(WordStatus.known.color).symbolSize(70)
            }
        }
        .chartYScale(domain: floor...(high + pad))
        .chartYAxis {
            AxisMarks(values: .automatic(desiredCount: 3)) { _ in
                AxisGridLine()
                AxisValueLabel()
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                AxisValueLabel(format: range > 90 ? .dateTime.month(.abbreviated) : .dateTime.day().month(.abbreviated), collisionResolution: .greedy)
            }
        }
        .chartXSelection(value: $selected)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityLabel(Text("Known words"))
    }

    private func caption(_ p: KnownWords.Point) -> String {
        let day = p.date.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
        return p.added > 0 ? String(localized: "\(day), \(p.added) new") : day
    }

    private func summary(_ gained: Int) -> String {
        let span = range == 365 ? String(localized: "this past year") : String(localized: "in \(range) days")
        return gained > 0 ? String(localized: "\(gained) more \(span)") : String(localized: "No new ones \(span)")
    }
}
