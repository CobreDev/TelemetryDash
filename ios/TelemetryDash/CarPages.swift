import SwiftUI

// The car pages' pieces, shared by IMSA cars and NASCAR drivers: a hero on the class or series
// color, key figures as big numbers, the class battle and the stint timeline.

extension Series {
    /// Behind a driver's hero, with white text.
    var color: Color {
        switch self {
        case .imsa, .cup: Color(red: 0.055, green: 0.067, blue: 0.086)
        case .oreilly: Color(red: 0, green: 0.49, blue: 0.23)
        case .truck: Color(red: 0.77, green: 0.12, blue: 0.16)
        }
    }
}

/// The number, very large, over the team and the guide art, on the class color.
struct CarHero: View {
    let car: CarEntry
    let store: RaceStore
    /// The guide picture and the weekend it came from, if there is one.
    let art: (image: UIImage, source: String)?
    @ScaledMetric(relativeTo: .largeTitle) private var numberSize: CGFloat = 64
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        // On a short display the picture sits beside the number, so both are in view.
        let short = verticalSizeClass == .compact && !dynamicTypeSize.isAccessibilitySize
        let layout = short
            ? AnyLayout(HStackLayout(alignment: .top, spacing: 12))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
        layout {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .top, spacing: 10) {
                    VStack(alignment: .leading, spacing: -4) {
                        Text("#" + car.number)
                            .font(.system(size: numberSize, weight: .black).width(.condensed))
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.5)
                            .accessibilityLabel("Car \(car.number)")
                        Text(car.classId.title).font(.tower(.headline, .black))
                    }
                    Spacer(minLength: 0)
                    FavoriteButton(car: car, store: store)
                        .background(RacePalette.panel, in: .circle)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(car.team)
                        .font(.tower(.title2))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    Text(car.vehicle)
                        .font(.tower(.subheadline, .semibold))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: short ? 220 : .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 8) {
                if let art {
                    Image(uiImage: art.image)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity)
                        .padding(6)
                        // The guide draws its art on white.
                        .background(.white, in: .rect(cornerRadius: 6))
                        .accessibilityLabel("Livery for car \(car.number)")
                    Text("\(art.source) spotter guide").font(.caption)
                } else {
                    Label("Livery image unavailable", systemImage: "photo").font(.subheadline)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .foregroundStyle(car.classId.ink)
        .background(car.classId.color, in: .rect(cornerRadius: 8))
    }
}

/// Key figures as big numbers, side by side where they fit.
struct Figures: View {
    let items: [(label: String, value: String)]
    var stale = false
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title) private var minWidth: CGFloat = 140

    var body: some View {
        let columns = dynamicTypeSize.isAccessibilitySize
            ? [GridItem(.flexible())]
            : [GridItem(.adaptive(minimum: minWidth), spacing: 2)]
        LazyVGrid(columns: columns, spacing: 2) {
            ForEach(items, id: \.label) { item in
                VStack(alignment: .leading, spacing: 0) {
                    Text(item.label.uppercased())
                        .font(.tower(.caption, .heavy))
                        .foregroundStyle(RacePalette.quiet)
                    Text(item.value)
                        .font(.tower(.title, .black))
                        .monospacedDigit()
                        .lineLimit(2)
                        .minimumScaleFactor(0.6)
                        .foregroundStyle(stale ? RacePalette.quiet : .primary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(RacePalette.panel)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(item.label), \(item.value)")
            }
        }
        .clipShape(.rect(cornerRadius: 8))
    }
}

/// A heading on a car page.
struct PageHeading: View {
    let title: String

    init(_ title: String) { self.title = title }

    var body: some View {
        Text(title.uppercased())
            .font(.tower(.subheadline, .black))
            .accessibilityLabel(title)
            .accessibilityAddTraits(.isHeader)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 4)
    }
}

/// The class battle: the car ahead, this car, the car behind.
struct ClassBattle: View {
    let battle: ImsaBattles
    let car: CarEntry
    let driver: String?
    let position: Int?
    let stale: Bool

    var body: some View {
        VStack(spacing: 2) {
            rival("Ahead", battle.ahead, none: ImsaBattles.noneAhead(position: position))
            BattleRow(title: "This car", number: car.number, raceClass: car.classId, name: driver,
                      value: position.map { "P\($0)" } ?? "—", stale: stale, highlighted: true)
            rival("Behind", battle.behind, none: battle.noneBehind)
        }
    }

    @ViewBuilder private func rival(_ title: String, _ rival: ImsaBattles.Rival?, none: String) -> some View {
        if let rival {
            BattleRow(title: title, number: rival.number, raceClass: car.classId, name: rival.driver,
                      value: rival.text, inPit: rival.inPit, stale: stale)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                Text(title.uppercased()).font(.tower(.caption, .heavy))
                Text(none).font(.tower(.subheadline, .semibold))
            }
            .foregroundStyle(RacePalette.quiet)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
            .background(RacePalette.panel)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct BattleRow: View {
    let title: String
    let number: String
    let raceClass: RaceClass
    let name: String?
    let value: String
    var inPit = false
    let stale: Bool
    var highlighted = false
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 10))
        layout {
            NumberPlate(number: number, raceClass: raceClass)
            VStack(alignment: .leading, spacing: 0) {
                Text(title.uppercased() + (inPit ? " · IN PIT" : ""))
                    .font(.tower(.caption, .heavy))
                    .foregroundStyle(RacePalette.quiet)
                if let name {
                    Text(name).font(.tower(.headline, .bold))
                }
            }
            if !large { Spacer(minLength: 0) }
            Text(value)
                .font(.tower(.title2, .black))
                .monospacedDigit()
                .foregroundStyle(stale ? RacePalette.quiet : .primary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background {
            ZStack {
                RacePalette.panel
                if highlighted { raceClass.color.opacity(0.18) }
            }
        }
        .overlay(alignment: .leading) {
            if highlighted { raceClass.color.frame(width: 5) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([title, "car \(number)", name, value, inPit ? "in pit" : nil]
            .compactMap { $0 }.joined(separator: ", "))
    }
}

/// One block of the stint bar. A block without a length is one the data can't time.
struct StintBlock: Equatable {
    let number: Int
    let driver: String?
    let seconds: Double?
    var current = false
    /// The server never saw this stint at all.
    var missed = false

    /// The history in order, with a block for every stint number it skips.
    static func blocks(_ history: [ImsaPit.Stint]) -> [StintBlock] {
        var blocks: [StintBlock] = []
        var next = 1
        for stint in history.sorted(by: { $0.number < $1.number }) {
            while next < stint.number {
                blocks.append(StintBlock(number: next, driver: nil, seconds: nil, missed: true))
                next += 1
            }
            blocks.append(StintBlock(number: stint.number, driver: stint.driver, seconds: stint.seconds,
                                     current: stint.current))
            next = stint.number + 1
        }
        return blocks
    }

    /// Timed blocks share the bar by their length; the rest get one fixed width, which says nothing
    /// about time and never takes more than 40% of the bar while any block is timed.
    static func widths(_ blocks: [StintBlock], in total: Double, spacing: Double = 2) -> [Double] {
        let room = max(0, total - spacing * Double(max(0, blocks.count - 1)))
        let unknown = blocks.filter { $0.seconds == nil }.count
        let time = blocks.compactMap(\.seconds).reduce(0, +)
        guard time > 0 else { return blocks.map { _ in room / Double(max(1, blocks.count)) } }
        let fixed = unknown > 0 ? min(24, room * 0.4 / Double(unknown)) : 0
        let shared = room - fixed * Double(unknown)
        return blocks.map { block in block.seconds.map { shared * $0 / time } ?? fixed }
    }

    static let colors: [Color] = [
        Color(red: 0.10, green: 0.42, blue: 0.75), Color(red: 0.68, green: 0.36, blue: 0.04),
        Color(red: 0.45, green: 0.27, blue: 0.75), Color(red: 0.03, green: 0.47, blue: 0.43),
        Color(red: 0.70, green: 0.16, blue: 0.45), Color(red: 0.42, green: 0.33, blue: 0.24)
    ]

    /// A color for each driver, in the order they first drove.
    static func color(_ driver: String?, in blocks: [StintBlock]) -> Color {
        var names: [String] = []
        for name in blocks.compactMap(\.driver) where !names.contains(name) { names.append(name) }
        guard let driver, let index = names.firstIndex(of: driver) else { return Color(white: 0.38) }
        return colors[index % colors.count]
    }
}

/// Stints left to right. The list under it says the same in words.
struct StintTimeline: View {
    let blocks: [StintBlock]
    /// The text of each stint as the server worded it.
    let texts: [Int: String]
    let stale: Bool
    @ScaledMetric(relativeTo: .caption) private var height: CGFloat = 30

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            GeometryReader { geometry in
                let widths = StintBlock.widths(blocks, in: geometry.size.width)
                HStack(spacing: 2) {
                    ForEach(Array(zip(blocks, widths)), id: \.0.number) { block, width in
                        segment(block, width: width)
                    }
                }
            }
            .frame(height: height)
            .clipShape(.rect(cornerRadius: 4))
            HStack {
                Text("Stint \(blocks.first?.number ?? 1)")
                Spacer(minLength: 8)
                if let last = blocks.last {
                    Text(last.current && !stale ? "Now" : "Stint \(last.number)")
                }
            }
            .font(.tower(.caption, .heavy))
            if blocks.contains(where: { $0.seconds == nil }) {
                Text("Hatched: length not known, not to scale.").font(.caption)
            }
        }
        .foregroundStyle(RacePalette.quiet)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Stint timeline")
        .accessibilityValue(spoken)
    }

    private var spoken: String {
        blocks.map { block in
            let parts: [String?] = [
                "Stint \(block.number)",
                block.current ? stale ? "running at last update" : "now" : nil,
                block.missed ? nil : block.driver ?? "driver not named",
                block.missed ? "not seen" : texts[block.number],
                block.seconds == nil && !block.missed ? "length not known" : nil
            ]
            return parts.compactMap { $0 }.joined(separator: ", ")
        }
        .joined(separator: ". ")
    }

    @ViewBuilder private func segment(_ block: StintBlock, width: Double) -> some View {
        let color = StintBlock.color(block.driver, in: blocks)
        ZStack {
            if block.seconds == nil {
                color.opacity(block.missed ? 0.12 : 0.3)
                Hatching(step: 7).stroke(Color.primary.opacity(0.45), lineWidth: 2).clipped()
            } else {
                color
            }
            if width >= 20 {
                Text("\(block.number)")
                    .font(.tower(.caption, .black))
                    .foregroundStyle(block.seconds == nil ? Color.primary : .white)
                    .minimumScaleFactor(0.5)
                    .lineLimit(1)
            }
        }
        .frame(width: max(0, width))
        .overlay {
            if block.current { Rectangle().strokeBorder(Color.primary, lineWidth: 2) }
        }
    }
}
