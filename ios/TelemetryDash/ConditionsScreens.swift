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
        .refreshable { await store.loadConditions(store.series) }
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
        .refreshable { await store.loadConditions(store.series) }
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

/// The newest radar picture over the track. Radar is never kept: without a signal there is none.
private struct RadarSection: View {
    let weather: WeatherReport
    @State private var frame: RadarFrame?
    @State private var failed = false
    @State private var attempt = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let coordinate = weather.coordinate {
                if let frame {
                    TimelineView(.periodic(from: .now, by: 30)) { context in
                        let old = failed || context.date.timeIntervalSince(frame.time) > 30 * 60
                        AgeNote(what: old ? "Old radar picture" : "Radar", date: frame.time, failed: failed)
                    }
                    RadarMap(latitude: coordinate.latitude, longitude: coordinate.longitude, frame: frame)
                        .frame(height: 300)
                        .clipShape(.rect(cornerRadius: 12))
                        .accessibilityElement()
                        .accessibilityLabel("Rain radar map around \(weather.track)")
                } else if failed {
                    Label("Radar needs a signal.", systemImage: "wifi.slash").font(.subheadline)
                    Button("Try again", systemImage: "arrow.clockwise") {
                        failed = false
                        attempt += 1
                    }
                    .frame(minHeight: 44)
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
        .task(id: attempt) {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(300))
            }
        }
    }

    private func load() async {
        var request = URLRequest(url: RainViewerMaps.list)
        request.timeoutInterval = 15
        request.cachePolicy = .reloadIgnoringLocalCacheData
        do {
            let (data, _) = try await URLSession.shared.data(for: request)
            guard let latest = try JSONDecoder().decode(RainViewerMaps.self, from: data).latest else {
                throw URLError(.badServerResponse)
            }
            frame = latest
            failed = false
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}

private struct RadarMap: UIViewRepresentable {
    let latitude, longitude: Double
    let frame: RadarFrame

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
        if context.coordinator.frame != frame {
            context.coordinator.frame = frame
            map.removeOverlays(map.overlays)
            map.addOverlay(RadarTiles(base: frame.base), level: .aboveRoads)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, MKMapViewDelegate {
        var frame: RadarFrame?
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
    private let base: String

    init(base: String) {
        self.base = base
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
        let tile = Self.parent(x: path.x, y: path.y, z: path.z)
        // 2 is RainViewer's blue scheme; 1_1 smooths and shows snow.
        guard let url = URL(string: "\(base)/512/\(tile.z)/\(tile.x)/\(tile.y)/2/1_1.png") else {
            return result(nil, URLError(.badURL))
        }
        URLSession.shared.dataTask(with: url) { data, response, error in
            guard let data, (response as? HTTPURLResponse)?.statusCode == 200 else {
                return result(nil, error ?? URLError(.badServerResponse))
            }
            guard tile.part.width < 1 else { return result(data, nil) }
            guard let image = UIImage(data: data)?.cgImage,
                  let cut = image.cropping(to: CGRect(
                    x: tile.part.minX * CGFloat(image.width), y: tile.part.minY * CGFloat(image.height),
                    width: max(1, tile.part.width * CGFloat(image.width)),
                    height: max(1, tile.part.height * CGFloat(image.height)))) else {
                return result(nil, URLError(.cannotDecodeContentData))
            }
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let size = CGSize(width: 256, height: 256)
            result(UIGraphicsImageRenderer(size: size, format: format).pngData { _ in
                UIImage(cgImage: cut).draw(in: CGRect(origin: .zero, size: size))
            }, nil)
        }.resume()
    }
}
