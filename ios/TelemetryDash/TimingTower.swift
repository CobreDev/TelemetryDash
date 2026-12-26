import SwiftUI

// The pit wall pieces: scoreboard header, tower rows, column and class headings. Screens that
// list cars share these, so a number plate or a flag looks the same everywhere.

extension RaceClass {
    var color: Color {
        switch self {
        // The web's, sampled from the 2026 Petit Le Mans spotter guide's number plates.
        case .gtp: Color(red: 0x23 / 255, green: 0x1F / 255, blue: 0x20 / 255)
        case .lmp2: Color(red: 0x38 / 255, green: 0x53 / 255, blue: 0xA2 / 255)
        case .gtdPro: Color(red: 0xCD / 255, green: 0x36 / 255, blue: 0x3D / 255)
        case .gtd: Color(red: 0x01 / 255, green: 0xAE / 255, blue: 0x43 / 255)
        }
    }

    /// Text on the class color.
    var ink: Color { self == .gtd ? .black : .white }
}

extension Font {
    /// The tower's lettering: the system face, condensed. It follows Dynamic Type.
    static func tower(_ style: Font.TextStyle, _ weight: Font.Weight = .heavy) -> Font {
        .system(style, weight: weight).width(.condensed)
    }
}

enum TowerFlag {
    case green, yellow, red, white, checkered, none

    static let amber = Color(red: 1, green: 0.82, blue: 0)

    /// IMSA's flag words, read as the server's imsaFlag does, and the server's NASCAR ones.
    /// "Checkered" contains "red", so it is tested first.
    init(_ text: String?) {
        let text = text?.lowercased() ?? ""
        if text.contains("check") { self = .checkered }
        else if text.contains("red") { self = .red }
        else if text.contains("stage") || text.contains("yellow") || text.contains("caution")
                    || text.contains("fcy") { self = .yellow }
        else if text.contains("white") { self = .white }
        else if text.contains("green") { self = .green }
        else { self = .none }
    }

    var fill: Color {
        switch self {
        case .green: Color(red: 0.17, green: 0.70, blue: 0.29)
        case .yellow: Self.amber
        case .red: Color(red: 0.80, green: 0, blue: 0.13)
        case .white: .white
        case .checkered, .none: Color(red: 0.23, green: 0.25, blue: 0.29)
        }
    }

    var ink: Color {
        switch self {
        case .green, .yellow, .white: .black
        case .red, .checkered, .none: .white
        }
    }
}

/// The race header: a flag-colored band over one very large figure. Old data swaps the band for
/// gray hatching and dims the figure, so it can't pass for live.
struct ScoreHeader<Extra: View>: View {
    /// "Live", "Last standings", "Final" and so on.
    let label: String
    let title: String
    var flag = TowerFlag.none
    /// What the band says; the flag's name, or why there is none.
    let band: String
    var symbol = "flag.fill"
    var stale = false
    var figure: String?
    var figureLabel: String?
    var details: [String] = []
    @ViewBuilder var extra: Extra

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    /// A closed display on its side is short, so the header gives its height to the rows.
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @ScaledMetric(relativeTo: .largeTitle) private var figureSize: CGFloat = 52

    var body: some View {
        let short = verticalSizeClass == .compact
        return VStack(alignment: .leading, spacing: 0) {
            bandView
            VStack(alignment: .leading, spacing: short ? 2 : 6) {
                Text(title)
                    .font(.tower(.title3))
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if dynamicTypeSize.isAccessibilitySize {
                    VStack(alignment: .leading, spacing: 6) {
                        figureBlock
                        detailBlock(trailing: false)
                    }
                } else if figure != nil {
                    // Details go beside the figure while they get a readable width, otherwise under it.
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .center, spacing: 12) {
                            figureBlock.fixedSize()
                            detailBlock(trailing: true)
                                .frame(idealWidth: 170, maxWidth: .infinity, alignment: .trailing)
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            figureBlock
                            detailBlock(trailing: false)
                        }
                    }
                } else {
                    detailBlock(trailing: false)
                }
                // The panel is dark in both themes, so adaptive colors in it must be too.
                extra.environment(\.colorScheme, .dark)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, short ? 4 : 8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(.white)
        .background(Color(red: 0.055, green: 0.067, blue: 0.086))
        .clipShape(.rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(RacePalette.line) }
    }

    @ViewBuilder private var figureBlock: some View {
        if let figure {
            VStack(alignment: .leading, spacing: -2) {
                Text(figure)
                    .font(.system(size: verticalSizeClass == .compact ? figureSize * 0.7 : figureSize,
                                  weight: .black).width(.condensed))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .foregroundStyle(stale ? Color.white.opacity(0.6) : .white)
                if let figureLabel {
                    Text(figureLabel.uppercased())
                        .font(.tower(.caption, .bold))
                        .foregroundStyle(Color.white.opacity(0.75))
                }
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func detailBlock(trailing: Bool) -> some View {
        VStack(alignment: trailing ? .trailing : .leading, spacing: 2) {
            ForEach(details, id: \.self) { line in
                Text(line)
                    .font(.tower(.subheadline, .semibold))
                    .monospacedDigit()
                    .foregroundStyle(Color.white.opacity(0.85))
                    .multilineTextAlignment(trailing ? .trailing : .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var bandView: some View {
        let ink = stale ? Color.white : flag.ink
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(spacing: 8))
        return layout {
            Label(band.uppercased(), systemImage: stale ? "wifi.slash" : symbol)
                .font(.tower(.subheadline, .black))
            if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 0) }
            if !label.isEmpty { Text(label.uppercased()).font(.tower(.caption, .heavy)) }
        }
        .foregroundStyle(ink)
        .padding(.horizontal, flag == .checkered && !stale ? 8 : 0)
        .padding(.vertical, flag == .checkered && !stale ? 2 : 0)
        // A plate behind the words keeps them readable over the squares.
        .background(flag == .checkered && !stale ? Color.black : .clear, in: .rect(cornerRadius: 3))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.vertical, verticalSizeClass == .compact ? 3 : 7)
        .background {
            if stale {
                Color(white: 0.30).overlay { Hatching().stroke(Color.white.opacity(0.12), lineWidth: 5) }.clipped()
            } else if flag == .checkered {
                Checkers()
            } else {
                flag.fill
            }
        }
        .accessibilityElement(children: .combine)
    }
}

extension ScoreHeader where Extra == EmptyView {
    init(label: String, title: String, flag: TowerFlag = .none, band: String, symbol: String = "flag.fill",
         stale: Bool = false, figure: String? = nil, figureLabel: String? = nil, details: [String] = []) {
        self.init(label: label, title: title, flag: flag, band: band, symbol: symbol, stale: stale,
                  figure: figure, figureLabel: figureLabel, details: details) { EmptyView() }
    }
}

nonisolated struct Hatching: Shape {
    var step: CGFloat = 14

    func path(in rect: CGRect) -> Path {
        Path { path in
            for x in stride(from: rect.minX - rect.height, to: rect.maxX, by: step) {
                path.move(to: CGPoint(x: x, y: rect.maxY))
                path.addLine(to: CGPoint(x: x + rect.height, y: rect.minY))
            }
        }
    }
}

private struct Checkers: View {
    var body: some View {
        Canvas { context, size in
            let side: CGFloat = 8
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(.white))
            for row in 0...Int(size.height / side) {
                for column in 0...Int(size.width / side) where (row + column) % 2 == 0 {
                    context.fill(Path(CGRect(x: CGFloat(column) * side, y: CGFloat(row) * side,
                                             width: side, height: side)), with: .color(.black))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

/// The column labels above a run of rows.
struct TowerHeading: View {
    let title: String
    let value: String
    var symbol: String?

    var body: some View {
        HStack(spacing: 8) {
            if let symbol { Image(systemName: symbol).accessibilityHidden(true) }
            Text(title.uppercased()).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            Text(value.uppercased()).accessibilityHidden(true)
        }
        .font(.tower(.caption, .heavy))
        .foregroundStyle(RacePalette.quiet)
        // Lines the value label up with the gaps, which end before the pin button.
        .padding(.trailing, 48)
        .padding(.leading, 6)
        .padding(.top, 10)
        .padding(.bottom, 4)
    }
}

/// A class section's title bar, with the class leader's plate.
struct ClassHeading: View {
    let raceClass: RaceClass
    let leader: (number: String, name: String)?
    let stale: Bool
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            Text(raceClass.title)
                .font(.tower(.headline, .black))
                .foregroundStyle(raceClass.ink)
                .padding(.horizontal, 10)
                .padding(.vertical, 3)
                .background(raceClass.color, in: .rect(cornerRadius: 3))
            if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 0) }
            if let leader {
                HStack(spacing: 6) {
                    Text(stale ? "LAST SEEN LEADER" : "LEADER")
                        .font(.tower(.caption, .heavy))
                        .foregroundStyle(RacePalette.quiet)
                    NumberPlate(number: leader.number, raceClass: raceClass, style: .caption)
                    Text(leader.name).font(.tower(.subheadline, .bold))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
        .padding(.bottom, 4)
        .overlay(alignment: .bottom) { raceClass.color.frame(height: 2) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(leader.map {
            "\(raceClass.title), \(stale ? "last seen leader" : "leader") car \($0.number), \($0.name)"
        } ?? raceClass.title)
        .accessibilityAddTraits(.isHeader)
    }
}

/// One car: position, plate, name over a second line, a large gap, and the pin.
struct TowerRow<Plate: View, Pin: View>: View {
    let position: String
    /// The class color, or the series' mark, down the leading edge.
    let edge: Color
    /// Fills the position block for a leader.
    var leaderFill: (Color, ink: Color)?
    let name: String
    let detail: String
    var tag: String?
    let value: String
    let caption: String
    var stale = false
    var pinned = false
    var open = false
    let label: String
    let select: () -> Void
    @ViewBuilder let plate: Plate
    @ViewBuilder let pin: Pin

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Counts position changes seen while this row was up, and whether the last was a gain.
    @State private var moves = 0
    @State private var gained = false
    @ScaledMetric(relativeTo: .title2) private var positionWidth: CGFloat = 34
    @ScaledMetric(relativeTo: .headline) private var plateWidth: CGFloat = 46
    @ScaledMetric(relativeTo: .title2) private var valueWidth: CGFloat = 82
    /// The least a name can be read in, beside everything else on one line.
    @ScaledMetric(relativeTo: .headline) private var nameWidth: CGFloat = 115
    @State private var width: CGFloat = 0

    /// A narrow pane puts the figures under the name.
    private var narrow: Bool {
        let pinWidth: CGFloat = 44
        // Everything on the line but the name, with its spacing.
        let taken = pinWidth + positionWidth + plateWidth + valueWidth + 29
        return width > 0 && width - taken < nameWidth
    }

    var body: some View {
        HStack(spacing: 0) {
            Button(action: select) {
                content
                    .contentShape(Rectangle())
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(label)
                    .accessibilityAddTraits(open ? [.isButton, .isSelected] : .isButton)
            }
            .buttonStyle(.plain)
            pin
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .background {
            ZStack {
                RacePalette.panel
                if tag != nil { TowerFlag.amber.opacity(0.09) }
                if open { RacePalette.line.opacity(0.5) }
            }
        }
        .overlay(alignment: .leading) { edge.frame(width: 5).accessibilityHidden(true) }
        .clipShape(.rect(cornerRadius: pinned ? 8 : 0))
        .overlay {
            if pinned { RoundedRectangle(cornerRadius: 8).strokeBorder(Color.primary.opacity(0.55), lineWidth: 1.5) }
        }
        .shadow(color: .black.opacity(pinned ? 0.25 : 0), radius: 5, y: 3)
        .keyframeAnimator(initialValue: 0.0, trigger: moves) { row, strength in
            row.overlay {
                (gained ? TowerFlag.green.fill : TowerFlag.red.fill).opacity(strength).allowsHitTesting(false)
            }
        } keyframes: { _ in
            LinearKeyframe(0.3, duration: 0.2)
            LinearKeyframe(0.3, duration: 0.8)
            LinearKeyframe(0, duration: 0.8)
        }
        .onChange(of: position) { old, new in
            guard !reduceMotion, !stale, let before = Int(old), let after = Int(new) else { return }
            gained = after < before
            moves += 1
        }
        .padding(.bottom, pinned ? 5 : 2)
    }

    @ViewBuilder private var content: some View {
        if dynamicTypeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 10) {
                    if !position.isEmpty { positionBlock.frame(minWidth: positionWidth) }
                    plate
                }
                names
                if !value.isEmpty {
                    Text(value).font(.tower(.title2)).monospacedDigit()
                        .foregroundStyle(stale ? RacePalette.quiet : .primary)
                }
                if !caption.isEmpty { captionText }
            }
            .padding(.leading, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            HStack(spacing: 8) {
                if !position.isEmpty {
                    positionBlock
                        .frame(width: positionWidth)
                        .frame(maxHeight: .infinity)
                        .background(leaderFill?.0 ?? Color.primary.opacity(0.08))
                        .padding(.leading, 5)
                }
                plate.frame(width: plateWidth).padding(.leading, position.isEmpty ? 13 : 0)
                if narrow {
                    VStack(alignment: .leading, spacing: 0) {
                        names
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            figure
                            captionLine
                        }
                        .padding(.bottom, 4)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    names.frame(maxWidth: .infinity, alignment: .leading)
                    if !value.isEmpty {
                        VStack(alignment: .trailing, spacing: 0) {
                            figure
                            captionLine
                        }
                        .frame(width: valueWidth, alignment: .trailing)
                    }
                }
            }
            .frame(minHeight: 50)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var captionLine: some View {
        if !caption.isEmpty { captionText.lineLimit(1).minimumScaleFactor(0.7) }
    }

    private var figure: some View {
        Text(value)
            .font(.tower(.title2))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .foregroundStyle(stale ? RacePalette.quiet : .primary)
    }

    private var positionBlock: some View {
        Text(position)
            .font(.tower(.title2, .black))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .foregroundStyle(leaderFill?.ink ?? (stale ? RacePalette.quiet : .primary))
            .padding(.horizontal, dynamicTypeSize.isAccessibilitySize ? 6 : 0)
            .background(dynamicTypeSize.isAccessibilitySize ? leaderFill?.0 ?? .clear : .clear)
    }

    private var names: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(name)
                .font(.tower(.headline, .bold))
                .fixedSize(horizontal: false, vertical: true)
            if let tag {
                // Side by side while both fit whole, so neither word breaks in the middle.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 5) {
                        tagText(tag)
                        detailText.fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        tagText(tag)
                        detailText
                    }
                }
            } else {
                detailText
            }
        }
        .multilineTextAlignment(.leading)
        .padding(.vertical, 4)
    }

    private func tagText(_ text: String) -> some View {
        Text(text.uppercased())
            .font(.tower(.caption2, .black))
            .foregroundStyle(.black)
            .fixedSize()
            .padding(.horizontal, 4)
            .background(TowerFlag.amber, in: .rect(cornerRadius: 2))
    }

    private var detailText: some View {
        Text(detail)
            .font(.tower(.footnote, .medium))
            .monospacedDigit()
            .foregroundStyle(RacePalette.quiet)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var captionText: some View {
        Text(caption)
            .font(.tower(.footnote, .semibold))
            .monospacedDigit()
            .foregroundStyle(RacePalette.quiet)
    }
}
