import MapKit
import SwiftUI

/// The panels that open track weather and where to watch, or a quiet line while there's neither.
struct ConditionsRows: View {
    let store: RaceStore
    let path: [String]
    let mode: RacePaneLayout.Mode
    let select: (String) -> Void
    /// Between seasons there is nothing to wait for, so what is missing is left unsaid.
    var hidesMissing = false

    var body: some View {
        if store.server != nil {
            let held = store.conditions[store.series] ?? TrackConditions()
            TimelineView(.periodic(from: .now, by: 30)) { context in
                VStack(alignment: .leading, spacing: 8) {
                    if let weather = held.weather {
                        let old = held.weatherIsOld(at: context.date)
                        LinkPanel(edge: WeatherScreen.rainColor, open: isOpen("weather"), action: { select("weather") }) {
                            Text("Track weather".uppercased())
                                .font(.tower(.caption, .heavy))
                                .foregroundStyle(RacePalette.quiet)
                                .accessibilityLabel("Track weather")
                            if old {
                                Text("\(weather.track) · last forecast").font(.tower(.headline, .bold))
                            } else {
                                HStack(alignment: .firstTextBaseline, spacing: 10) {
                                    Text(weather.current.temperature)
                                        .font(.tower(.largeTitle, .black))
                                        .monospacedDigit()
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(weather.current.conditions).font(.tower(.headline, .bold))
                                        Text(weather.rain.text)
                                            .font(.tower(.footnote, .medium))
                                            .foregroundStyle(RacePalette.quiet)
                                            .fixedSize(horizontal: false, vertical: true)
                                    }
                                }
                            }
                            AgeNote(what: "Weather", date: held.weatherAsOf, failed: old)
                        }
                    } else if !hidesMissing {
                        quiet("Track weather", none: "No weather yet",
                              checked: held.weatherChecked, failed: held.weatherFailed)
                    }
                    if held.watch != nil {
                        LinkPanel(edge: RacePalette.line, open: isOpen("watch"), action: { select("watch") }) {
                            Label("Where to watch", systemImage: "tv").font(.tower(.headline, .bold))
                            AgeNote(what: "Coverage", date: held.watchChecked, failed: held.watchFailed)
                        }
                    } else if !hidesMissing {
                        quiet("Where to watch", none: "No coverage listed yet",
                              checked: held.watchChecked, failed: held.watchFailed)
                    }
                }
            }
        }
    }

    private func isOpen(_ id: String) -> Bool { path.last == id && mode != .single }

    private func quiet(_ what: String, none: String, checked: Date?, failed: Bool) -> some View {
        Text(failed ? "\(what) couldn't be loaded." : checked == nil ? "\(what) loading…" : none)
            .font(.subheadline)
            .foregroundStyle(RacePalette.quiet)
    }
}

struct WeatherScreen: View {
    let store: RaceStore
    static let rainColor = Color(red: 0.16, green: 0.47, blue: 0.86)

    var body: some View {
        let held = store.conditions[store.series] ?? TrackConditions()
        RaceScroll(spacing: 8, margin: 10) {
            if let weather = held.weather {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    forecast(weather, held: held, at: context.date)
                }
                PageHeading("Radar")
                RadarSection(weather: weather)
                TimelineView(.periodic(from: .now, by: 60)) { context in
                    hours(weather, old: held.weatherIsOld(at: context.date), at: context.date)
                }
                Link(destination: weather.attribution.url) {
                    Label(weather.attribution.text, systemImage: "arrow.up.right").font(.subheadline)
                }
                .frame(minHeight: 44)
            } else {
                EmptyPanel(title: "No weather yet", symbol: "cloud.sun")
            }
        }
        .refreshable { await store.loadConditions(store.series, forced: true) }
    }

    @ViewBuilder private func forecast(_ weather: WeatherReport, held: TrackConditions, at now: Date) -> some View {
        let old = held.weatherIsOld(at: now)
        VStack(alignment: .leading, spacing: 2) {
            ScoreHeader(label: "", title: weather.eventName,
                        band: old ? "Out of date forecast" : "Track weather", symbol: "cloud.sun.fill", stale: old,
                        figure: weather.current.temperature, figureLabel: weather.current.conditions,
                        details: [weather.track, "Wind \(weather.current.wind)", "Gusts \(weather.current.gusts)"]) {
                if let note = weather.note {
                    Text(note).font(.footnote)
                }
                AgeNote(what: "Weather", date: held.weatherAsOf, failed: old, marked: true)
            }
            .padding(.bottom, 6)
            fact("Rain", old ? "As of that forecast: \(weather.rain.text)" : weather.rain.text, symbol: "cloud.rain")
            if let sunset = weather.sunset, sunset.at / 1000 > now.timeIntervalSince1970 {
                fact("Sunset", sunset.text, symbol: "sunset")
            }
            if let low = weather.overnightLow, low.at / 1000 > now.timeIntervalSince1970 - 3600 {
                fact("Overnight low", low.text, symbol: "thermometer.low")
            }
        }
    }

    private func fact(_ title: String, _ value: String, symbol: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: symbol).foregroundStyle(RacePalette.quiet).frame(minWidth: 26)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                Text(title.uppercased()).font(.tower(.caption, .heavy)).foregroundStyle(RacePalette.quiet)
                Text(value).font(.tower(.headline, .bold)).monospacedDigit()
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .panel()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title), \(value)")
    }

    @ViewBuilder private func hours(_ weather: WeatherReport, old: Bool, at now: Date) -> some View {
        let hours = weather.hours(after: now)
        VStack(alignment: .leading, spacing: 2) {
            PageHeading("By the hour, track time")
            if hours.isEmpty {
                Text("The hours in this forecast have passed.").foregroundStyle(RacePalette.quiet)
            } else {
                Text("Bars show the chance of rain.").font(.caption).foregroundStyle(RacePalette.quiet)
                    .padding(.bottom, 4)
            }
            ForEach(hours, id: \.at) { hour in
                HourRow(hour: hour, muted: old)
                // Sunset sits on the line where it falls.
                if let sunset = weather.sunset, sunset.at >= hour.at, sunset.at < hour.at + 3_600_000 {
                    Label("Sunset \(sunset.text)", systemImage: "sunset.fill")
                        .font(.tower(.subheadline, .heavy))
                        .foregroundStyle(.black)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .background(TowerFlag.amber, in: .rect(cornerRadius: 3))
                }
            }
        }
    }
}

/// One forecast hour with its chance of rain as a bar.
private struct HourRow: View {
    let hour: WeatherReport.Hour
    let muted: Bool
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .headline) private var labelWidth: CGFloat = 52

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        VStack(alignment: .leading, spacing: 3) {
            layout {
                Text(hour.label).font(.tower(.headline, .black)).frame(width: large ? nil : labelWidth, alignment: .leading)
                Text(hour.temperature).font(.tower(.headline, .bold)).frame(width: large ? nil : labelWidth, alignment: .leading)
                GeometryReader { geometry in
                    ZStack(alignment: .leading) {
                        Color.primary.opacity(0.1)
                        WeatherScreen.rainColor.opacity(muted ? 0.45 : 1)
                            .frame(width: geometry.size.width * share)
                    }
                }
                .frame(height: 10)
                .clipShape(.rect(cornerRadius: 3))
                Text(hour.rainChanceText)
                    .font(.tower(.subheadline, .heavy))
                    .frame(width: large ? nil : labelWidth, alignment: .trailing)
            }
            .monospacedDigit()
            Text("\(hour.conditions) · Wind \(hour.wind)")
                .font(.tower(.footnote, .medium))
                .foregroundStyle(RacePalette.quiet)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .panel()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(hour.label), \(hour.temperature), \(hour.conditions), "
                            + "chance of rain \(share > 0 || hour.rainChanceText == "0%" ? hour.rainChanceText : "not known"), "
                            + "wind \(hour.wind)")
    }

    /// The server words the chance as "40%", or a dash when there is none.
    private var share: Double {
        min(1, (Double(hour.rainChanceText.filter(\.isNumber)) ?? 0) / 100)
    }
}

struct WatchScreen: View {
    let store: RaceStore

    var body: some View {
        let held = store.conditions[store.series] ?? TrackConditions()
        RaceScroll(spacing: 8, margin: 10) {
            if let guide = held.watch {
                Text("Where to watch").font(.tower(.title2, .black)).accessibilityAddTraits(.isHeader)
                AgeNote(what: "Coverage", date: held.watchChecked, failed: held.watchFailed)
                ForEach(upcoming(guide.events), id: \.eventId) { event in
                    VStack(alignment: .leading, spacing: 2) {
                        PageHeading(event.name)
                        Text(event.track).font(.tower(.footnote, .medium)).foregroundStyle(RacePalette.quiet)
                            .padding(.bottom, 2)
                        ForEach(Array(event.broadcasts.enumerated()), id: \.offset) { _, show in
                            CoverageRow(title: show.title, when: show.when, watch: show.watch)
                        }
                        ForEach(Array(event.sessions.enumerated()), id: \.offset) { _, session in
                            CoverageRow(title: session.name, watch: session.watch)
                        }
                        if let note = event.note {
                            Text(note).font(.caption).foregroundStyle(RacePalette.quiet)
                        }
                    }
                }
                Link(destination: guide.source.url) {
                    Label(guide.source.label, systemImage: "arrow.up.right").font(.subheadline)
                }
                .frame(minHeight: 44)
            } else {
                EmptyPanel(title: "No coverage listed yet", symbol: "tv")
            }
        }
        .refreshable { await store.loadConditions(store.series, forced: true) }
    }

    /// The server lists the whole IMSA season; finished weekends are left out.
    private func upcoming(_ events: [WatchGuide.Event]) -> [WatchGuide.Event] {
        guard store.series == .imsa else { return events }
        return events.filter { event in
            store.weekends.first { $0.id == event.eventId }.map { $0.ends > .now } ?? true
        }
    }
}

// MARK: - Radar

/// RainViewer's free map list. Its tiles stop at zoom 7.
struct RainViewerMaps: Decodable {
    struct Radar: Decodable {
        struct Frame: Decodable {
            /// Epoch seconds.
            let time: Double
            let path: String
        }
        let past: [Frame]
    }
    let host: String
    let radar: Radar

    static let list = URL(string: "https://api.rainviewer.com/public/weather-maps.json")!

    var latest: RadarFrame? {
        guard let frame = radar.past.last, host.hasPrefix("https://") else { return nil }
        return RadarFrame(base: host + frame.path, time: Date(timeIntervalSince1970: frame.time))
    }
}

struct RadarFrame: Equatable {
    let base: String
    let time: Date
}

/// A tile the map asked for.
nonisolated struct RadarTile: Hashable, Sendable {
    let x, y, z: Int
}

/// The radar picture on the map and how much of it arrived.
@MainActor
@Observable
final class RadarPicture {
    typealias Load = @Sendable (_ base: String, _ tile: RadarTile) async throws -> Void

    private(set) var frame: RadarFrame?
    /// Bumped when tiles that had failed have arrived, so the map draws them.
    private(set) var revision = 0
    private var good: Set<RadarTile> = []
    private var bad: Set<RadarTile> = []
    @ObservationIgnored private let load: Load

    init(load: @escaping Load = { _ = try await RadarTiles.data(base: $0, tile: $1) }) {
        self.load = load
    }

    /// Nothing has come back yet, so an empty map means nothing.
    var waiting: Bool { good.isEmpty && bad.isEmpty }
    /// Every tile failed: an empty map would look like clear skies.
    var blank: Bool { good.isEmpty && !bad.isEmpty }
    var partial: Bool { !good.isEmpty && !bad.isEmpty }
    var missing: Bool { !bad.isEmpty }

    func record(_ tile: RadarTile, of shown: RadarFrame, arrived: Bool) {
        guard shown == frame else { return }
        if arrived {
            bad.remove(tile)
            good.insert(tile)
        } else {
            // Even one that arrived before: the map is asking again because it no longer has it.
            good.remove(tile)
            bad.insert(tile)
        }
    }

    /// Moves to `latest` once every tile the map is using has arrived for it, keeping the last
    /// good picture until then. With no good picture to keep, it moves straight away.
    func take(_ latest: RadarFrame) async -> Bool {
        guard latest != frame else { return true }
        let wanted = good.union(bad)
        guard !good.isEmpty else {
            frame = latest
            good = []
            bad = []
            return true
        }
        guard await arrived(of: wanted, base: latest.base).count == wanted.count else { return false }
        frame = latest
        good = wanted
        bad = []
        return true
    }

    /// Asks again for the tiles that failed.
    func retry() async {
        guard let frame, !bad.isEmpty else { return }
        let back = await arrived(of: bad, base: frame.base)
        guard frame == self.frame, !back.isEmpty else { return }
        bad.subtract(back)
        good.formUnion(back)
        revision += 1
    }

    private func arrived(of tiles: Set<RadarTile>, base: String) async -> Set<RadarTile> {
        let load = load
        return await withTaskGroup(of: RadarTile?.self) { group in
            for tile in tiles {
                group.addTask { (try? await load(base, tile)) == nil ? nil : tile }
            }
            var arrived: Set<RadarTile> = []
            for await tile in group {
                if let tile { arrived.insert(tile) }
            }
            return arrived
        }
    }
}

/// The newest radar picture over the track. Radar is never kept: without a signal there is none.
private struct RadarSection: View {
    let weather: WeatherReport
    @State private var picture = RadarPicture()
    @State private var failed = false
    @State private var attempt = 0
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let coordinate = weather.coordinate {
                if let frame = picture.frame {
                    TimelineView(.periodic(from: .now, by: 30)) { context in
                        let old = failed || context.date.timeIntervalSince(frame.time) > 30 * 60
                        AgeNote(what: old ? "Old radar picture" : "Radar", date: frame.time, failed: failed)
                    }
                    if picture.partial {
                        Label("Part of the radar didn't load. A blank area may not be clear.",
                              systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline)
                    }
                    RadarMap(latitude: coordinate.latitude, longitude: coordinate.longitude,
                             frame: frame, revision: picture.revision) { tile, arrived in
                        picture.record(tile, of: frame, arrived: arrived)
                    }
                    .frame(height: 300)
                    .accessibilityElement()
                    .accessibilityLabel("Rain radar map around \(weather.track)")
                    .accessibilityHidden(picture.blank || picture.waiting)
                    // Covered rather than removed: the map is what asks for the tiles.
                    .overlay {
                        if picture.blank {
                            cover {
                                Label("Radar didn't load.", systemImage: "wifi.slash").font(.headline)
                                tryAgain
                            }
                        } else if picture.waiting {
                            cover { ProgressView("Loading radar…") }
                        }
                    }
                    .clipShape(.rect(cornerRadius: 12))
                } else if failed {
                    Label("Radar needs a signal.", systemImage: "wifi.slash").font(.subheadline)
                    tryAgain
                } else {
                    ProgressView("Loading radar…")
                }
            }
            Link(destination: weather.radarUrl) {
                Label("Open radar in browser", systemImage: "arrow.up.right").font(.subheadline)
            }
            .frame(minHeight: 44)
            Link(destination: URL(string: "https://www.rainviewer.com/")!) {
                Text("Radar by RainViewer").font(.caption)
            }
            .frame(minHeight: 44)
        }
        // Only on screen: the radio keeps a locked phone awake, and this mustn't go on with it.
        .task(id: "\(attempt) \(scenePhase == .active)") {
            while scenePhase == .active, !Task.isCancelled {
                await load()
                // Sooner while something is missing.
                try? await Task.sleep(for: .seconds(failed || picture.missing ? 30 : 300))
            }
        }
    }

    private var tryAgain: some View {
        Button("Try again", systemImage: "arrow.clockwise") {
            failed = false
            attempt += 1
        }
        .frame(minHeight: 44)
    }

    private func cover(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(spacing: 8, content: content)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(RacePalette.panel)
    }

    private func load() async {
        await picture.retry()
        var request = URLRequest(url: RainViewerMaps.list)
        request.timeoutInterval = 15
        request.cachePolicy = .reloadIgnoringLocalCacheData
        do {
            let (data, _) = try await URLSession.shared.data(for: request)
            guard let latest = try JSONDecoder().decode(RainViewerMaps.self, from: data).latest else {
                throw URLError(.badServerResponse)
            }
            failed = !(await picture.take(latest))
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}

private struct RadarMap: UIViewRepresentable {
    let latitude, longitude: Double
    let frame: RadarFrame
    let revision: Int
    let arrived: @MainActor (RadarTile, Bool) -> Void

    func makeUIView(context: Context) -> MKMapView {
        let map = MKMapView()
        map.delegate = context.coordinator
        // One finger scrolls the page, not the map; two fingers still zoom around the track.
        map.isScrollEnabled = false
        map.isRotateEnabled = false
        map.isPitchEnabled = false
        // Closer than this the radar is only a blur.
        map.cameraZoomRange = MKMapView.CameraZoomRange(minCenterCoordinateDistance: 250_000,
                                                        maxCenterCoordinateDistance: 6_000_000)
        return map
    }

    func updateUIView(_ map: MKMapView, context: Context) {
        let track = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        if context.coordinator.track?.latitude != latitude || context.coordinator.track?.longitude != longitude {
            context.coordinator.track = track
            // A camera, unlike a region, centres correctly before the view has a size.
            map.camera = MKMapCamera(lookingAtCenter: track, fromDistance: 900_000, pitch: 0, heading: 0)
            map.removeAnnotations(map.annotations)
            let pin = MKPointAnnotation()
            pin.coordinate = track
            map.addAnnotation(pin)
        }
        if context.coordinator.frame != frame || context.coordinator.revision != revision {
            context.coordinator.frame = frame
            context.coordinator.revision = revision
            let arrived = arrived
            let tiles = RadarTiles(base: frame.base) { tile, ok in
                Task { @MainActor in arrived(tile, ok) }
            }
            // The new tiles go on before the old come off; they are already in memory.
            let old = map.overlays
            map.addOverlay(tiles, level: .aboveRoads)
            map.removeOverlays(old)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var frame: RadarFrame?
        var revision = 0
        var track: CLLocationCoordinate2D?

        func mapView(_ mapView: MKMapView, rendererFor overlay: any MKOverlay) -> MKOverlayRenderer {
            guard let tiles = overlay as? MKTileOverlay else { return MKOverlayRenderer(overlay: overlay) }
            let renderer = MKTileOverlayRenderer(tileOverlay: tiles)
            renderer.alpha = 0.7
            return renderer
        }
    }
}

/// Past zoom 7 a tile is cut from its zoom 7 parent and scaled up.
nonisolated final class RadarTiles: MKTileOverlay, @unchecked Sendable {
    static let deepest = 7
    /// Tiles held in memory only, so the next picture can be fetched before it replaces this one.
    nonisolated(unsafe) static let held = RadarTiles.limited(NSString.self)

    /// Far more than the tiles on screen, so only old pictures are dropped.
    static func limited<Key: AnyObject>(_: Key.Type) -> NSCache<Key, NSData> {
        let cache = NSCache<Key, NSData>()
        cache.totalCostLimit = 16_000_000
        return cache
    }
    private let base: String
    private let report: @Sendable (RadarTile, Bool) -> Void

    init(base: String, report: @escaping @Sendable (RadarTile, Bool) -> Void = { _, _ in }) {
        self.base = base
        self.report = report
        super.init(urlTemplate: nil)
        canReplaceMapContent = false
    }

    /// The tile to ask for, and which part of it covers the one wanted (in fractions of its side).
    static func parent(x: Int, y: Int, z: Int) -> (x: Int, y: Int, z: Int, part: CGRect) {
        let steps = max(0, z - deepest)
        let across = 1 << steps
        let side = 1 / CGFloat(across)
        return (x >> steps, y >> steps, z - steps,
                CGRect(x: CGFloat(x % across) * side, y: CGFloat(y % across) * side, width: side, height: side))
    }

    override func loadTile(at path: MKTileOverlayPath, result: @escaping @Sendable (Data?, (any Error)?) -> Void) {
        let tile = RadarTile(x: path.x, y: path.y, z: path.z)
        let base = base, report = report
        Task.detached {
            do {
                let data = try await Self.data(base: base, tile: tile)
                report(tile, true)
                result(data, nil)
            } catch {
                report(tile, false)
                result(nil, error)
            }
        }
    }

    /// The picture for one map tile, from memory or RainViewer.
    static func data(base: String, tile wanted: RadarTile,
                     downloads: RadarDownloads = .shared) async throws -> Data {
        let key = "\(base)/\(wanted.z)/\(wanted.x)/\(wanted.y)" as NSString
        if let data = held.object(forKey: key) { return data as Data }
        let tile = parent(x: wanted.x, y: wanted.y, z: wanted.z)
        // 2 is RainViewer's blue scheme; 1_1 smooths and shows snow.
        guard let url = URL(string: "\(base)/512/\(tile.z)/\(tile.x)/\(tile.y)/2/1_1.png") else {
            throw URLError(.badURL)
        }
        var data = try await downloads.data(url)
        if tile.part.width < 1 {
            guard let image = UIImage(data: data)?.cgImage, let cut = image.cropping(to: CGRect(
                x: tile.part.minX * CGFloat(image.width), y: tile.part.minY * CGFloat(image.height),
                width: max(1, tile.part.width * CGFloat(image.width)),
                height: max(1, tile.part.height * CGFloat(image.height)))) else {
                throw URLError(.cannotDecodeContentData)
            }
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let size = CGSize(width: 256, height: 256)
            data = UIGraphicsImageRenderer(size: size, format: format).pngData { _ in
                UIImage(cgImage: cut).draw(in: CGRect(origin: .zero, size: size))
            }
            held.setObject(data as NSData, forKey: key, cost: data.count)
        }
        return data
    }
}

/// RainViewer's pictures, held in memory and each asked for once: past zoom 7 many map tiles are
/// cut from the same one, and the map wants them all together.
actor RadarDownloads {
    typealias Fetch = @Sendable (URL) async throws -> Data

    static let shared = RadarDownloads()

    private let fetch: Fetch
    private let held = RadarTiles.limited(NSURL.self)
    private var running: [URL: Task<Data, any Error>] = [:]

    init(fetch: @escaping Fetch = RadarDownloads.download) {
        self.fetch = fetch
    }

    func data(_ url: URL) async throws -> Data {
        if let data = held.object(forKey: url as NSURL) { return data as Data }
        if let task = running[url] { return try await task.value }
        let fetch = fetch
        let task = Task { try await fetch(url) }
        running[url] = task
        // A failure is forgotten, so the next ask tries again.
        defer { running[url] = nil }
        let data = try await task.value
        held.setObject(data as NSData, forKey: url as NSURL, cost: data.count)
        return data
    }

    @concurrent static func download(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url)
        request.timeoutInterval = 15
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        guard UIImage(data: data)?.cgImage != nil else { throw URLError(.cannotDecodeContentData) }
        return data
    }
}
