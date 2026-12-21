import Charts
import SwiftUI

/// Known words over time, minutes per day against the goal, the streaks, and the past year a square a day.
struct ActivityView: View {
    let home: HomeModel
    @Environment(AppModel.self) private var model

    var body: some View {
        WideList {
            KnownWordsSection()
            Section {
                MinutesChart(days: home.days, goal: model.goalMinutes)
                GoalPicker()
            }
            Section {
                row("Current Streak", home.streak, symbol: "flame.fill", color: .orange)
                row("Longest Streak", max(home.best, home.streak), symbol: "trophy.fill", color: .yellow)
            } footer: {
                Text("Any day you watch, look something up or review cards counts.")
            }
            if home.days.values.contains(where: \.active) {
                Section {
                    YearGrid(days: home.days)
                        .listRowInsets(EdgeInsets(top: 14, leading: 0, bottom: 14, trailing: 0))
                } header: {
                    Text("Past Year")
                } footer: {
                    Text("^[\(home.days.values.filter(\.active).count) day](inflect: true) active")
                }
            }
            let w = home.week
            if w.active {
                Section("Last 7 Days") {
                    count("Watched", w.minutes, text: Duration.seconds(w.minutes * 60).formatted(.units(allowed: [.hours, .minutes], width: .abbreviated)))
                    count("Lookups", w.lookups)
                    count("Words Marked Known", w.known)
                    count("Cards Made", w.cards)
                    count("Cards Reviewed", w.reviews)
                }
                .monospacedDigit()
            }
        }
        .navigationTitle("Your Progress")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func row(_ title: LocalizedStringKey, _ days: Int, symbol: String, color: Color) -> some View {
        LabeledContent {
            Text("^[\(days) day](inflect: true)").monospacedDigit()
        } label: {
            Label { Text(title) } icon: { Image(systemName: symbol).foregroundStyle(color) }
        }
    }

    @ViewBuilder private func count(_ title: LocalizedStringKey, _ n: Int, text: String? = nil) -> some View {
        if n > 0 { LabeledContent(title, value: text ?? n.formatted()) }
    }
}

private struct MinutesChart: View {
    let days: [String: HomeModel.Counts]
    let goal: Int
    @State private var selected: Date?

    private struct Bar: Identifiable {
        let date: Date
        let minutes: Double
        var id: Date { date }
    }

    var body: some View {
        let bars = Day.last(14).map { Bar(date: $0, minutes: (days[Day.key($0)]?.watch ?? 0) / 60) }
        let picked = selected.flatMap { d in bars.last { $0.date <= d } }
        let average = Int((bars.reduce(0) { $0 + $1.minutes } / Double(bars.count)).rounded())
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Minutes Watched").font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                Text("\(picked.map { Int($0.minutes) } ?? average) min")
                    .font(.title.weight(.bold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                Text(picked.map { $0.date.formatted(.dateTime.weekday(.wide).day().month()) } ?? String(localized: "A day on average, last 14 days"))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .combine)
            Chart {
                ForEach(bars) { b in
                    BarMark(x: .value("Day", b.date, unit: .day), y: .value("Minutes", b.minutes), width: .ratio(0.62))
                        .foregroundStyle(goal > 0 && b.minutes >= Double(goal) ? WordStatus.known.color : Color.accentColor)
                        .opacity(picked == nil || picked?.date == b.date ? 1 : 0.35)
                        .cornerRadius(4)
                }
                if goal > 0 {
                    RuleMark(y: .value("Goal", goal))
                        .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                        .foregroundStyle(.secondary)
                        .annotation(position: .top, alignment: .leading, spacing: 2) {
                            Text("Goal").font(.caption2).foregroundStyle(.secondary)
                        }
                }
            }
            .chartYScale(domain: 0...max(Double(goal) * 1.3, (bars.map(\.minutes).max() ?? 0) * 1.1, 10))
            .chartYAxis { AxisMarks(values: .automatic(desiredCount: 3)) }
            .chartXAxis {
                AxisMarks(values: .stride(by: .day, count: 2)) { _ in
                    AxisValueLabel(format: .dateTime.weekday(.narrow), centered: true)
                }
            }
            .chartXSelection(value: $selected)
            .frame(height: 170)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .accessibilityLabel(Text("Minutes watched per day"))
        }
        .padding(.vertical, 8)
    }
}

/// A square a day, a column a week, like the extension's: the more that happened, the stronger its colour.
private struct YearGrid: View {
    let days: [String: HomeModel.Counts]

    private static let cell: CGFloat = 13
    private static let gap: CGFloat = 3

    private struct Week: Identifiable {
        let id: Int
        let start: Date
        let levels: [Int?]
        let month: String?
    }

    private var weeks: [Week] {
        let cal = Calendar.current
        let all = Day.last(364)
        guard let first = all.first else { return [] }
        // Whole weeks, from the day the person's calendar starts them on.
        let lead = (cal.component(.weekday, from: first) - cal.firstWeekday + 7) % 7
        let scores = all.map { days[Day.key($0)]?.score ?? 0 }
        let some = scores.filter { $0 > 0 }.sorted()
        func quarter(_ p: Double) -> Int { some.isEmpty ? 0 : some[min(some.count - 1, Int(p * Double(some.count)))] }
        let steps = [quarter(0.25), quarter(0.5), quarter(0.75)]
        func level(_ s: Int) -> Int { s == 0 ? 0 : 1 + steps.filter { s > $0 }.count }
        let cells: [Int?] = Array(repeating: nil, count: lead) + scores.map { level($0) }
        var out: [Week] = []
        var shown = -1
        for i in stride(from: 0, to: cells.count, by: 7) {
            let start = all[max(0, i - lead)]
            let month = cal.component(.month, from: start)
            // A month's name over its first whole week, with room for it.
            let new = month != shown && cal.component(.day, from: start) <= 7
            if new { shown = month }
            out.append(Week(id: i / 7, start: start, levels: Array(cells[i..<min(i + 7, cells.count)]), month: new ? start.formatted(.dateTime.month(.abbreviated)) : nil))
        }
        return out
    }

    var body: some View {
        ScrollView(.horizontal) {
            HStack(alignment: .top, spacing: Self.gap) {
                ForEach(weeks) { w in
                    VStack(alignment: .leading, spacing: Self.gap) {
                        Text(w.month ?? " ")
                            .font(.system(size: 10))
                            .foregroundStyle(.secondary)
                            .fixedSize()
                            .frame(width: Self.cell, height: 14, alignment: .leading)
                        ForEach(0..<w.levels.count, id: \.self) { i in
                            RoundedRectangle(cornerRadius: 3, style: .continuous)
                                .fill(color(w.levels[i]))
                                .frame(width: Self.cell, height: Self.cell)
                        }
                    }
                }
            }
            .padding(.horizontal, 20)
        }
        .scrollIndicators(.hidden)
        .defaultScrollAnchor(.trailing)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(days.values.filter(\.active).count) days active in the past year"))
    }

    private func color(_ level: Int?) -> Color {
        switch level {
        case nil: .clear
        case 0: Color(.tertiarySystemFill)
        case let l?: Color.accentColor.opacity([0.3, 0.5, 0.75, 1][min(3, l - 1)])
        }
    }
}
