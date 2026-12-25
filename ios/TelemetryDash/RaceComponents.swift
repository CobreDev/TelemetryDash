import PDFKit
import SwiftUI

enum RacePalette {
    static let critical = adaptive(UIColor(red: 0.68, green: 0.09, blue: 0.13, alpha: 1),
                                   UIColor(red: 1, green: 0.52, blue: 0.54, alpha: 1))
    static let background = adaptive(UIColor(white: 0.96, alpha: 1),
                                     UIColor(red: 0.035, green: 0.043, blue: 0.055, alpha: 1))
    static let panel = adaptive(.white, UIColor(red: 0.082, green: 0.098, blue: 0.118, alpha: 1))
    static let quiet = adaptive(UIColor(red: 0.31, green: 0.34, blue: 0.38, alpha: 1),
                                UIColor(red: 0.70, green: 0.72, blue: 0.75, alpha: 1))
    static let line = Color(uiColor: .separator)
    /// Fixed red behind white button text; the adaptive red is too pale for it in dark mode.
    static let action = Color(red: 0.72, green: 0.094, blue: 0.129)

    private static func adaptive(_ light: UIColor, _ dark: UIColor) -> Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }
}

struct RaceScroll<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                content
            }
            .frame(maxWidth: 690, alignment: .leading)
            .padding(16)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

struct EventHeader<Status: View>: View {
    let label: String
    let title: String
    @ViewBuilder let status: Status

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label.uppercased())
                .font(.caption.weight(.bold))
                .tracking(0.8)
                .foregroundStyle(RacePalette.quiet)
            Text(title)
                .font(.title.bold())
                .accessibilityAddTraits(.isHeader)
            status
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(alignment: .top) {
            RoundedRectangle(cornerRadius: 15)
                .fill(RacePalette.panel)
                .strokeBorder(RacePalette.line)
        }
        .overlay(alignment: .top) {
            Capsule()
                .fill(RacePalette.critical)
                .frame(height: 3)
                .padding(.horizontal, 14)
                .accessibilityHidden(true)
        }
    }
}

struct ClassFilters: View {
    @Binding var raceClass: RaceClass?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 0) {
                filter(nil, title: "All")
                ForEach(RaceClass.allCases, id: \.self) { value in
                    filter(value, title: value.title)
                }
            }
        }
        .scrollIndicators(.hidden)
        .overlay(alignment: .bottom) { Divider() }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Filter by class")
    }

    private func filter(_ value: RaceClass?, title: String) -> some View {
        Button {
            raceClass = value
        } label: {
            Text(title)
                .font(.subheadline.weight(raceClass == value ? .bold : .medium))
                .fixedSize()
                .foregroundStyle(raceClass == value ? Color.primary : RacePalette.quiet)
                .padding(.horizontal, 11)
                .frame(minHeight: 44)
                .overlay(alignment: .bottom) {
                    if raceClass == value {
                        Rectangle().fill(RacePalette.critical).frame(height: 2)
                    }
                }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(raceClass == value ? .isSelected : [])
    }
}

struct NumberPlate: View {
    let car: CarEntry

    var body: some View {
        Text("#" + car.number)
            .font(.subheadline.weight(.heavy).monospacedDigit())
            .foregroundStyle(car.classId == .gtd ? Color.black : Color.white)
            .padding(.horizontal, 7)
            .padding(.vertical, 4)
            .background(color, in: .rect(cornerRadius: 5))
            .fixedSize()
            .accessibilityLabel("Car \(car.number)")
    }

    private var color: Color {
        switch car.classId {
        case .gtp: Color(red: 0.71, green: 0.15, blue: 0.21)
        case .lmp2: Color(red: 0.17, green: 0.36, blue: 0.66)
        case .gtdPro: Color(red: 0.60, green: 0.26, blue: 0.11)
        case .gtd: Color(red: 0.45, green: 0.80, blue: 0.58)
        }
    }
}

struct FavoriteButton: View {
    let car: CarEntry
    let store: RaceStore

    var body: some View {
        let pinned = store.favorites.contains(car.number)
        Button {
            store.toggleFavorite(car)
        } label: {
            Image(systemName: pinned ? "star.fill" : "star")
                .foregroundStyle(pinned ? RacePalette.critical : RacePalette.quiet)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(pinned ? "Unpin car \(car.number)" : "Pin car \(car.number)")
    }
}

/// Number plate and name, stacked at accessibility text sizes so names don't break mid-word.
struct CarTitle: View {
    let car: CarEntry
    let name: String
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 8))
        layout {
            NumberPlate(car: car)
            Text(name).font(.headline)
        }
    }
}

/// Number plate beside the guide art, stacked at accessibility text sizes.
struct CarArtTitle: View {
    let car: CarEntry
    let weekend: RaceWeekend
    let archive: RaceWeekend?
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(spacing: 10))
        layout {
            NumberPlate(car: car)
            LiveryThumbnail(car: car, weekend: weekend, archive: archive)
        }
    }
}

/// The guide art scaled down for list rows, cached so scrolling doesn't re-read the files.
struct LiveryThumbnail: View {
    let car: CarEntry
    let weekend: RaceWeekend
    let archive: RaceWeekend?
    static let cache = NSCache<NSString, UIImage>()

    var body: some View {
        if let image = thumbnail {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .frame(width: 96)
                .accessibilityHidden(true)
        }
    }

    private var thumbnail: UIImage? {
        let key = "\(weekend.id)/\(car.number)" as NSString
        if let cached = Self.cache.object(forKey: key) { return cached }
        guard let full = GuideAssets.image(for: car, weekend: weekend, archive: archive)?.image,
              full.size.width > 0 else { return nil }
        let size = CGSize(width: 96, height: 96 * full.size.height / full.size.width)
        guard let small = full.preparingThumbnail(of: CGSize(width: size.width * 3, height: size.height * 3))
        else { return full }
        Self.cache.setObject(small, forKey: key)
        return small
    }
}

/// Guide art comes from a saved download first, then from the copy built into the app.
@MainActor
enum GuideAssets {
    /// The current server's saved files.
    static var savedFolder: URL?

    static func clearCache() {
        LiveryThumbnail.cache.removeAllObjects()
    }

    /// Last year's art stands in only for the same number run by the same team.
    static func sources(for car: CarEntry, weekend: RaceWeekend, archive: RaceWeekend?) -> [String] {
        guard weekend.id != "daytona-2026",
              archive?.entries.contains(where: {
                  $0.number == car.number && $0.team.caseInsensitiveCompare(car.team) == .orderedSame
              }) == true
        else { return [weekend.id] }
        return [weekend.id, "daytona-2026"]
    }

    private static func file(_ name: String, guide: String) -> URL? {
        if let saved = savedFolder?.appending(path: "guides/\(guide)/\(name)"),
           FileManager.default.fileExists(atPath: saved.path) { return saved }
        guard guide == "daytona-2026" else { return nil }
        let parts = name.split(separator: "/").last!.split(separator: ".")
        return Bundle.main.url(forResource: String(parts[0]), withExtension: String(parts[1]),
                               subdirectory: "GuideAssets")
    }

    static func image(for car: CarEntry, weekend: RaceWeekend,
                      archive: RaceWeekend?) -> (image: UIImage, guide: String)? {
        for guide in sources(for: car, weekend: weekend, archive: archive) {
            if let url = file("cars/\(car.number).jpg", guide: guide),
               let image = UIImage(contentsOfFile: url.path) { return (image, guide) }
        }
        return nil
    }

    /// The guide PDF, with the car's page when the guide is this weekend's own.
    static func pdf(for car: CarEntry, weekend: RaceWeekend,
                    archive: RaceWeekend?) -> (url: URL, page: Int?)? {
        for guide in sources(for: car, weekend: weekend, archive: archive) {
            if let url = file("guide.pdf", guide: guide) {
                let saved = savedFolder.map { GuideDownload.entries(guide, in: $0) } ?? []
                let entries = saved + (guide == weekend.id ? weekend.entries : archive?.entries ?? [])
                return (url, entries.first { $0.number == car.number && $0.guidePage != nil }?.guidePage)
            }
        }
        return nil
    }
}

struct CarDetail: View {
    let car: CarEntry
    let weekend: RaceWeekend
    let store: RaceStore
    var standing: SampleStanding?
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        RaceScroll {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 6) {
                    NumberPlate(car: car)
                    Text(car.team).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Text("\(car.classId.title) · \(car.vehicle)").foregroundStyle(RacePalette.quiet)
                }
                Spacer(minLength: 0)
                FavoriteButton(car: car, store: store)
            }

            let _ = store.savedRevision
            if let art = GuideAssets.image(for: car, weekend: weekend, archive: store.archive) {
                Image(uiImage: art.image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("Livery for car \(car.number)")
                Text("\(art.guide == weekend.id ? weekend.name : store.archive?.name ?? "Earlier") spotter guide")
                    .font(.caption)
                    .foregroundStyle(RacePalette.quiet)
            } else {
                Label("Livery image unavailable", systemImage: "photo")
                    .foregroundStyle(RacePalette.quiet)
            }

            if let standing {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 18) { timingStats(standing) }
                        .fixedSize(horizontal: true, vertical: false)
                    VStack(alignment: .leading, spacing: 10) { timingStats(standing) }
                }
                .accessibilityElement(children: .contain)
                // Redrawn each second so the note turns stale along with the header.
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(timingNote(at: context.date))
                }
                .font(.caption)
                    .foregroundStyle(RacePalette.quiet)

                if let live = standing.live, let session = store.live?.live {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        StintSections(battle: live.battle, pit: live.pit,
                                      stale: store.isStale(session, at: context.date),
                                      fetched: store.carHistory[car.number].flatMap { $0.belongs(to: session) ? $0 : nil },
                                      updatedAt: session.updatedAt)
                    }
                }
            }

            Text("Drivers").font(.headline).accessibilityAddTraits(.isHeader)
            ForEach(car.drivers, id: \.self) { driver in
                Text(driver)
                Divider()
            }

            if let guide = GuideAssets.pdf(for: car, weekend: weekend, archive: store.archive) {
                Button("Open spotter guide PDF", systemImage: "doc.richtext") {
                    store.guide = guide
                    store.showsGuide = true
                }
                .frame(minHeight: 44)
            } else if let guide = weekend.guide {
                Link(destination: guide) { Label("Published spotter guide", systemImage: "arrow.up.right") }
                    .frame(minHeight: 44)
            }
        }
        // Read again when the car stops or changes driver, and twice a minute for the running stint.
        .task(id: "\(car.number) \(scenePhase == .active) \(standing?.live?.pit?.stops ?? -1) \(standing?.driver ?? "")") {
            while scenePhase == .active, standing?.live?.pit != nil, !Task.isCancelled {
                await store.loadCarHistory(car.number)
                try? await Task.sleep(for: .seconds(30))
            }
        }
    }

    private func timingNote(at now: Date) -> String {
        if let session = store.live?.live {
            let stale = store.isStale(session, at: now)
            return "\(stale ? "Offline or stale · last" : "Live · updated") \(session.updated.formatted(date: stale ? .abbreviated : .omitted, time: .standard))"
        }
        return store.timingConnected ? "Demo timing" : "Demo timing · \(SampleStanding.offlineNote)"
    }

    @ViewBuilder private func timingStats(_ standing: SampleStanding) -> some View {
        stat("Class position", value: "P\(standing.position)")
        stat("Class gap", value: standing.gap)
        stat("Last lap", value: standing.lastLap)
    }

    private func stat(_ title: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(RacePalette.quiet)
            Text(value).font(.headline.monospacedDigit())
        }
        .accessibilityElement(children: .combine)
    }
}

struct GuidePDF: UIViewRepresentable {
    let url: URL
    var page: Int?

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.document = PDFDocument(url: url)
        if let page, let target = view.document?.page(at: page - 1) {
            // The view has no size yet, so scroll once it has been laid out.
            Task { @MainActor in view.go(to: target) }
        }
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {}
}
