import SwiftUI

/// A language's flag in a circle, or its code where the language has no single country.
struct FlagView: View {
    let code: String
    var size: CGFloat = 36

    var body: some View {
        Group {
            if let emoji = Flags.emoji(for: code) {
                // The emoji is wider than tall: oversize it and let the circle crop it.
                Text(verbatim: emoji)
                    .font(.system(size: size * 1.75))
                    .fixedSize()
                    .frame(width: size, height: size)
                    .clipShape(.circle)
            } else {
                Text(verbatim: Flags.code(for: code))
                    .font(.system(size: size * 0.36, weight: .semibold, design: .rounded))
                    .foregroundStyle(.secondary)
                    .minimumScaleFactor(0.6)
                    .frame(width: size, height: size)
                    .background(Color(.tertiarySystemFill), in: .circle)
            }
        }
        .overlay(Circle().strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5))
        .accessibilityHidden(true)
    }
}

#Preview {
    HStack {
        ForEach(["es", "ja", "en", "eo", "zh-TW", "cy"], id: \.self) { FlagView(code: $0, size: 44) }
    }
    .padding()
}
