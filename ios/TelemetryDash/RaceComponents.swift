import PDFKit
import SwiftUI

enum RacePalette {
    /// Warnings only. A screen's accent is its series color.
    static let critical = adaptive(UIColor(red: 0.68, green: 0.09, blue: 0.13, alpha: 1),
                                   UIColor(red: 1, green: 0.52, blue: 0.54, alpha: 1))
    static let background = adaptive(UIColor(white: 0.96, alpha: 1),
                                     UIColor(red: 0.035, green: 0.043, blue: 0.055, alpha: 1))
    static let panel = adaptive(.white, UIColor(red: 0.082, green: 0.098, blue: 0.118, alpha: 1))
    static let quiet = adaptive(UIColor(red: 0.31, green: 0.34, blue: 0.38, alpha: 1),
                                UIColor(red: 0.70, green: 0.72, blue: 0.75, alpha: 1))
    static let line = Color(uiColor: .separator)
    static func adaptive(_ light: UIColor, _ dark: UIColor) -> Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }
}

/// Keeps a list's place for the moments the layout changes, without ever holding the list to a
/// row: the rows only report which one is at the top. A plain class, so reporting redraws nothing.
final class ScrollPlace {
    var remember: Binding<String?>?
    private var width: CGFloat?
    private var restoring = false
    private var write: Task<Void, Never>?
    private var restore: Task<Void, Never>?

    /// A row reached the top of the list; nil means the list is back at its start. It is written
    /// after a moment, so what a fold pushes to the top is dropped by `resized` first.
    func saw(_ row: String?) {
        write?.cancel()
        guard !restoring, let remember else { return }
        write = Task {
            try? await Task.sleep(for: .milliseconds(300))
            if !Task.isCancelled { remember.wrappedValue = row }
        }
    }

    /// A new width is a new list, a fold or a rotation: go back to the remembered row once it has
    /// settled. Coming back from a detail page keeps the width, so the list is left alone.
    func resized(to width: CGFloat, scroll: @escaping (String) async -> Void) {
        guard width != self.width else { return }
        self.width = width
        write?.cancel()
        restore?.cancel()
        restoring = true
        restore = Task {
            try? await Task.sleep(for: .milliseconds(350))
            if Task.isCancelled { return }
            if let row = remember?.wrappedValue { await scroll(row) }
            // The rows report again while the list moves there.
            try? await Task.sleep(for: .milliseconds(150))
            if !Task.isCancelled { restoring = false }
        }
    }
}

extension EnvironmentValues {
    @Entry var scrollPlace: ScrollPlace?
}

private struct KeepsPlace: ViewModifier {
    let row: String
    @Environment(\.scrollPlace) private var place

    func body(content: Content) -> some View {
        content.onGeometryChange(for: Bool.self) { proxy in
            let frame = proxy.frame(in: .scrollView)
            return frame.minY <= 1 && frame.maxY > 1
        } action: { atTop in
            if atTop { place?.saw(row) }
        }
    }
}

extension View {
    /// A row a `RaceScroll` can return to. `row` must be the id its `ForEach` gives it.
    func keepsPlace(_ row: String) -> some View { modifier(KeepsPlace(row: row)) }
}

struct RaceScroll<Content: View>: View {
    var spacing: CGFloat = 14
    var margin: CGFloat = 16
    /// Where this list was, so it returns there when folding or rotating rebuilds it.
    var remember: Binding<String?>?
    /// The part of the list holding a row, for rows in a grid the list has not built yet.
    var section: (String) -> RaceClass? = { _ in nil }
    @ViewBuilder let content: Content
    @State private var place = ScrollPlace()

    var body: some View {
        place.remember = remember
        return ScrollViewReader { scroller in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: spacing) {
                    content
                }
                .frame(maxWidth: 690, alignment: .leading)
                .padding(.horizontal, margin)
                .padding(.vertical, 16)
                .frame(maxWidth: .infinity)
            }
            .background(RacePalette.background)
            .scrollDismissesKeyboard(.interactively)
            .environment(\.scrollPlace, place)
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentOffset.y + geometry.contentInsets.top <= 8
            } action: { _, atStart in
                if atStart { place.saw(nil) }
            }
            .onGeometryChange(for: CGFloat.self, of: \.size.width) { width in
                place.resized(to: width) { row in
                    if let section = section(row) {
                        scroller.scrollTo(section, anchor: .top)
                        try? await Task.sleep(for: .milliseconds(50))
                    }
                    scroller.scrollTo(row, anchor: .top)
                }
            }
        }
    }
}

struct ClassFilters: View {
    @Environment(\.shownSeries) private var shown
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
                        Rectangle().fill(shown.accent).frame(height: 2)
                    }
                }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(raceClass == value ? .isSelected : [])
    }
}

struct NumberPlate: View {
    let number: String
    let raceClass: RaceClass
    var style = Font.TextStyle.headline

    var body: some View {
        Text("#" + number)
            .font(.tower(style, .black))
            .monospacedDigit()
            .foregroundStyle(raceClass.ink)
            .padding(.horizontal, 6)
            .padding(.vertical, 3)
            .background(raceClass.color, in: .rect(cornerRadius: 3))
            .fixedSize()
            .accessibilityLabel("Car \(number)")
    }
}

extension NumberPlate {
    init(car: CarEntry) {
        self.init(number: car.number, raceClass: car.classId)
    }
}

struct FavoriteButton: View {
    let car: CarEntry
    let store: RaceStore

    var body: some View {
        StarButton(number: car.number, pinned: store.favorites.contains(car.number)) { store.toggleFavorite(car) }
    }
}

struct StarButton: View {
    @Environment(\.shownSeries) private var shown
    let number: String
    let pinned: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            Image(systemName: pinned ? "star.fill" : "star")
                .foregroundStyle(pinned ? shown.accent : RacePalette.quiet)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(pinned ? "Unpin car \(number)" : "Pin car \(number)")
    }
}

/// A cache that drops its oldest past `bytes`.
nonisolated func limitedCache<Key: AnyObject, Value: AnyObject>(_ bytes: Int) -> NSCache<Key, Value> {
    let cache = NSCache<Key, Value>()
    cache.totalCostLimit = bytes
    return cache
}

private extension UIImage {
    /// What it takes up once decoded.
    var byteCost: Int { Int(size.width * scale * size.height * scale) * 4 }
}

/// The guide art scaled down for the grid, cached so scrolling doesn't re-read the files.
struct LiveryThumbnail: View {
    let car: CarEntry
    let weekend: RaceWeekend
    let archive: RaceWeekend?
    /// Changes when files are saved, so the picture is looked for again.
    var revision = 0
    /// Room for a full grid's worth; the oldest go first.
    static let cache: NSCache<NSString, UIImage> = limitedCache(40_000_000)

    var body: some View {
        // The guide draws its art on white, about three times as wide as it is tall.
        Color.white
            .aspectRatio(3, contentMode: .fit)
            .overlay {
                if let image = thumbnail {
                    Image(uiImage: image).resizable().scaledToFit().padding(3)
                } else {
                    ZStack {
                        car.classId.color.opacity(0.25)
                        Image(systemName: "car.side").font(.title2).foregroundStyle(.black.opacity(0.5))
                    }
                }
            }
            .clipShape(.rect(cornerRadius: 4))
            .accessibilityHidden(true)
    }

    private var thumbnail: UIImage? {
        let key = "\(weekend.id)/\(car.number)" as NSString
        if let cached = Self.cache.object(forKey: key) { return cached }
        guard let full = GuideAssets.image(for: car, weekend: weekend, archive: archive, keep: false)?.image,
              full.size.width > 0 else { return nil }
        let size = CGSize(width: 600, height: 600 * full.size.height / full.size.width)
        guard let small = full.preparingThumbnail(of: size) else { return full }
        Self.cache.setObject(small, forKey: key, cost: small.byteCost)
        return small
    }
}

/// Guide art comes from a saved download first, then from the copy built into the app.
@MainActor
enum GuideAssets {
    /// The current server's saved files.
    static var savedFolder: URL?
    /// The current server's automatic pictures; a copy the user saved comes first.
    static var artFolder: URL?
    private static var folders: [URL] { [savedFolder, artFolder].compactMap(\.self) }

    /// Full car pictures and saved entry lists, so a screen redrawn each second doesn't re-read them.
    private static let pictures: NSCache<NSString, UIImage> = limitedCache(40_000_000)
    private static var rosters: [String: [CarEntry]] = [:]
    private static var newestFirst: [String: [URL]] = [:]

    static func clearCache() {
        LiveryThumbnail.cache.removeAllObjects()
        pictures.removeAllObjects()
        rosters = [:]
        newestFirst = [:]
    }

    private static func picture(_ url: URL, keep: Bool) -> UIImage? {
        if let held = pictures.object(forKey: url.path as NSString) { return held }
        guard let image = UIImage(contentsOfFile: url.path) else { return nil }
        if keep { pictures.setObject(image, forKey: url.path as NSString, cost: image.byteCost) }
        return image
    }

    /// The folders holding a copy of a guide, the most recently saved first. Its list, pictures
    /// and name all come from the first, so a number can't get another copy's car.
    private static func copies(_ guide: String) -> [URL] {
        let key = folders.map(\.path).joined(separator: "|") + "|" + guide
        if let held = newestFirst[key] { return held }
        let found = folders
            .filter { FileManager.default.fileExists(atPath: $0.appending(path: "guides/\(guide)").path) }
            .map { ($0, GuideDownload.saved(guide, in: $0)?.savedAt ?? .distantPast) }
            .sorted { $0.1 > $1.1 }
            .map(\.0)
        newestFirst[key] = found
        return found
    }

    private static func savedEntries(_ guide: String, in folder: URL?) -> [CarEntry] {
        guard let folder else { return [] }
        let key = "\(folder.path)/\(guide)"
        if let held = rosters[key] { return held }
        let entries = GuideDownload.entries(guide, in: folder)
        rosters[key] = entries
        return entries
    }

    /// The newest finished race's guide saved from the server, whose art stands in as on the web.
    static var latestRace: String?

    /// The weekend's own guide, then newer to older ones listing the same number, team and car.
    static func sources(for car: CarEntry, weekend: RaceWeekend, archive: RaceWeekend?) -> [String] {
        // As the web compares them: no accents, case or punctuation.
        func key(_ text: String) -> [Substring] {
            text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
                .split { !$0.isLetter && !$0.isNumber }
        }
        var guides = [weekend.id]
        for guide in [latestRace, "daytona-2026"].compactMap(\.self) where !guides.contains(guide) {
            let entries = guide == "daytona-2026"
                ? archive?.entries ?? [] : savedEntries(guide, in: copies(guide).first)
            if entries.contains(where: {
                $0.number == car.number && key($0.team) == key(car.team) && key($0.vehicle) == key(car.vehicle)
            }) { guides.append(guide) }
        }
        return guides
    }

    /// What to call a guide that stands in for the weekend's own.
    static func label(_ guide: String, archive: RaceWeekend?) -> String {
        if guide == "daytona-2026" { return archive?.name ?? "Earlier" }
        return copies(guide).first.flatMap { GuideDownload.saved(guide, in: $0) }?.label ?? "Earlier"
    }

    private static func file(_ name: String, guide: String) -> URL? {
        // A picture only from the newest copy; the PDF from any, since automatic copies have none.
        let folders = name == "guide.pdf" ? copies(guide) : Array(copies(guide).prefix(1))
        for folder in folders {
            let saved = folder.appending(path: "guides/\(guide)/\(name)")
            if FileManager.default.fileExists(atPath: saved.path) { return saved }
        }
        guard guide == "daytona-2026" else { return nil }
        let parts = name.split(separator: "/").last!.split(separator: ".")
        return Bundle.main.url(forResource: String(parts[0]), withExtension: String(parts[1]),
                               subdirectory: "GuideAssets")
    }

    /// `keep` is false where the full picture is only read once, to be scaled down.
    static func image(for car: CarEntry, weekend: RaceWeekend,
                      archive: RaceWeekend?, keep: Bool = true) -> (image: UIImage, guide: String)? {
        for guide in sources(for: car, weekend: weekend, archive: archive) {
            if let url = file("cars/\(car.number).jpg", guide: guide),
               let image = picture(url, keep: keep) { return (image, guide) }
        }
        return nil
    }

    /// The guide PDF, with the car's page when the guide is this weekend's own.
    static func pdf(for car: CarEntry, weekend: RaceWeekend,
                    archive: RaceWeekend?) -> (url: URL, page: Int?)? {
        for guide in sources(for: car, weekend: weekend, archive: archive) {
            if let url = file("guide.pdf", guide: guide) {
                // Page numbers come from the copy the PDF is in.
                let holder = copies(guide).first { url.path.hasPrefix($0.path + "/") }
                let entries = savedEntries(guide, in: holder)
                    + (guide == weekend.id ? weekend.entries : guide == "daytona-2026" ? archive?.entries ?? [] : [])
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
    var standing: TimedStanding?
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        RaceScroll {
            let _ = store.savedRevision
            CarHero(car: car, store: store,
                    art: GuideAssets.image(for: car, weekend: weekend, archive: store.archive).map {
                        ($0.image, $0.guide == weekend.id ? weekend.name : GuideAssets.label($0.guide, archive: store.archive))
                    })

            if let standing {
                // Redrawn each second so old figures are marked along with the header.
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    let stale = store.live?.live.map { store.isStale($0, at: context.date) }
                        ?? true
                    VStack(alignment: .leading, spacing: 10) {
                        if stale { StaleBanner(detail: timingNote(at: context.date)) }
                        Figures(items: figures(standing), stale: stale)
                        if !stale {
                            Text(timingNote(at: context.date))
                                .font(.caption)
                                .foregroundStyle(RacePalette.quiet)
                        }
                        if let live = standing.live, let session = store.live?.live {
                            StintSections(car: car, driver: standing.driver,
                                          position: standing.position > 0 ? standing.position : nil,
                                          battle: live.battle, pit: live.pit, stale: stale,
                                          fetched: store.carHistory[car.number].flatMap { $0.belongs(to: session) ? $0 : nil },
                                          updatedAt: session.updatedAt, finished: session.isFinished)
                        }
                    }
                }
            }

            PageHeading("Drivers")
            VStack(spacing: 2) {
                ForEach(car.drivers, id: \.self) { driver in
                    Text(driver)
                        .font(.tower(.headline, .bold))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(RacePalette.panel)
                        .overlay(alignment: .leading) { car.classId.color.frame(width: 5).accessibilityHidden(true) }
                }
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
        guard let session = store.live?.live else { return "" }
        if session.isFinished { return "Final · updated \(Stamp.text(session.updated, now: now))" }
        let stale = store.isStale(session, at: now)
        return stale ? Stamp.updated(session.updated, now: now)
            : "Live · updated \(session.updated.formatted(date: .omitted, time: .standard))"
    }

    private func figures(_ standing: TimedStanding) -> [(label: String, value: String)] {
        var figures = [(label: "Class position", value: standing.position > 0 ? "P\(standing.position)" : "—")]
        if let overall = standing.live?.position { figures.append((label: "Overall position", value: "P\(overall)")) }
        figures.append((label: "Class gap", value: standing.gap))
        figures.append((label: "Last lap", value: standing.lastLap))
        return figures
    }
}

struct GuidePDF: UIViewRepresentable {
    let url: URL
    var page: Int?
    /// One page at a time, swiped sideways: for maps, where each page is a large photo.
    var paged = false

    func makeUIView(context: Context) -> PDFView {
        let view = paged ? PagedPDFView() : PDFView()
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

private final class PagedPDFView: PDFView {
    private var fitted = CGSize.zero

    override init(frame: CGRect) {
        super.init(frame: frame)
        displayMode = .singlePage
        displayDirection = .horizontal
        usePageViewController(true)
    }

    required init?(coder: NSCoder) { fatalError("Not used from a storyboard.") }

    /// Shown a page at a time, PDFKit doesn't fit the page again after a rotation.
    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.size != fitted, bounds.width > 0, scaleFactorForSizeToFit > 0 else { return }
        fitted = bounds.size
        minScaleFactor = scaleFactorForSizeToFit
        scaleFactor = scaleFactorForSizeToFit
        autoScales = true
    }
}

extension Series {
    /// The web dashboard's color for each series. IMSA in dark mode takes its header red,
    /// because the web's link color there reads as pink.
    var accent: Color {
        let (light, dark): (Int, Int) = switch self {
        case .imsa: (0xB31820, 0xE51E25)
        case .cup: (0x8F6B00, 0xFFD100)
        case .oreilly: (0x00843D, 0x007A38)
        case .truck: (0xD2232A, 0xB81E24)
        }
        return RacePalette.adaptive(UIColor(hex: light), UIColor(hex: dark))
    }

    /// Text on a button filled with the accent: white can't be read on Cup's yellow.
    var onAccent: Color {
        self == .cup ? RacePalette.adaptive(.white, .black) : .white
    }
}

private extension UIColor {
    convenience init(hex: Int) {
        self.init(red: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255,
                  blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

extension EnvironmentValues {
    /// The series on screen, for views that draw in its color.
    @Entry var shownSeries = Series.imsa
}
