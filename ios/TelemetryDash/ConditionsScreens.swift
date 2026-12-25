import MapKit
import SwiftUI

/// The two rows that open track weather and where to watch, or a quiet line while there's neither.
struct ConditionsRows: View {
    let store: RaceStore
    let path: [String]
    let mode: RacePaneLayout.Mode
    let select: (String) -> Void

    var body: some View {
        if store.server != nil {
            let held = store.conditions[store.series] ?? TrackConditions()
            TimelineView(.periodic(from: .now, by: 30)) { context in
                VStack(alignment: .leading, spacing: 14) {
                    if let weather = held.weather {
                        let old = held.weatherIsOld(at: context.date)
                        row("weather") {
                            Text("Track weather").font(.headline)
                            Text(old ? "\(weather.track) · last forecast"
                                 : "\(weather.current.temperature) · \(weather.current.conditions) · \(weather.rain.text)")
                                .font(.subheadline)
                                .foregroundStyle(RacePalette.quiet)
                            AgeNote(what: "Weather", date: held.weatherAsOf, failed: held.weatherFailed)
                        }
                    } else {
                        quiet("Track weather", checked: held.weatherChecked, failed: held.weatherFailed)
                    }
                    if held.watch != nil {
                        row("watch") {
                            Text("Where to watch").font(.headline)
                            AgeNote(what: "Coverage", date: held.watchChecked, failed: held.watchFailed)
                        }
                    } else {
                        quiet("Where to watch", checked: held.watchChecked, failed: held.watchFailed)
                    }
                }
            }
        }
    }

    @ViewBuilder private func row(_ id: String, @ViewBuilder content: () -> some View) -> some View {
        Button {
            select(id)
        } label: {
            RaceRow { content() }
        }
        .buttonStyle(.plain)
        .openRow(path.last == id, in: mode)
        Divider()
    }

    private func quiet(_ what: String, checked: Date?, failed: Bool) -> some View {
        Text(failed ? "\(what) couldn't be loaded." : checked == nil ? "\(what) loading…" : "\(what) isn't available yet.")
            .font(.subheadline)
            .foregroundStyle(RacePalette.quiet)
    }
}

struct WeatherScreen: View {
    let store: RaceStore

    var body: some View {
        let held = store.conditions[store.series] ?? TrackConditions()
        RaceScroll {
            if let weather = held.weather {
                TimelineView(.periodic(from: .now, by: 30)) { context in
                    forecast(weather, held: held, at: context.date)
                }
                Text("Radar").font(.headline).accessibilityAddTraits(.isHeader)
                RadarSection(weather: weather)
                TimelineView(.periodic(from: .now, by: 60)) { context in
                    hours(weather.hours(after: context.date))
                }
                Link(destination: weather.attribution.url) {
                    Label(weather.attribution.text, systemImage: "arrow.up.right").font(.subheadline)
                }
                .frame(minHeight: 44)
            } else {
                ContentUnavailableView("No weather yet", systemImage: "cloud.sun")
            }
        }
        .refreshable { await store.loadConditions(store.series) }
    }

    @ViewBuilder private func forecast(_ weather: WeatherReport, held: TrackConditions, at now: Date) -> some View {
        let old = held.weatherIsOld(at: now)
        VStack(alignment: .leading, spacing: 14) {
            EventHeader(label: weather.track, title: weather.eventName) {
                if let note = weather.note {
                    Text(note).font(.subheadline)
                }
                Text(old ? "Forecast conditions, not current" : "Now")
                    .font(.subheadline.bold())
                Text("\(weather.current.temperature) · \(weather.current.conditions)")
                    .font(.title2.bold().monospacedDigit())
                Text("Wind \(weather.current.wind), gusts \(weather.current.gusts)")
                    .font(.subheadline.monospacedDigit())
                AgeNote(what: "Weather", date: held.weatherAsOf, failed: held.weatherFailed)
                if old {
                    Label("Out of date", systemImage: "exclamationmark.triangle").font(.subheadline.bold())
                }
            }
            fact("Rain", old ? "As of that forecast: \(weather.rain.text)" : weather.rain.text)
            if let sunset = weather.sunset, sunset.at / 1000 > now.timeIntervalSince1970 {
                fact("Sunset", sunset.text)
            }
            if let low = weather.overnightLow, low.at / 1000 > now.timeIntervalSince1970 - 3600 {
                fact("Overnight low", low.text)
            }
        }
    }

    private func fact(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(RacePalette.quiet)
            Text(value).font(.headline.monospacedDigit())
            Divider()
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private func hours(_ hours: [WeatherReport.Hour]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("By the hour, track time").font(.headline).accessibilityAddTraits(.isHeader)
            if hours.isEmpty {
                Text("The hours in this forecast have passed.").foregroundStyle(RacePalette.quiet)
            }
            ForEach(hours, id: \.at) { hour in
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(hour.label) · \(hour.temperature) · \(hour.conditions)")
                        .font(.subheadline.weight(.semibold).monospacedDigit())
                    Text("Rain \(hour.rainChanceText) · Wind \(hour.wind)")
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(RacePalette.quiet)
                    Divider()
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

struct WatchScreen: View {
    let store: RaceStore

    var body: some View {
        let held = store.conditions[store.series] ?? TrackConditions()
        RaceScroll {
            if let guide = held.watch {
                Text("Where to watch").font(.title2.bold()).accessibilityAddTraits(.isHeader)
                AgeNote(what: "Coverage", date: held.watchChecked, failed: held.watchFailed)
                ForEach(upcoming(guide.events), id: \.eventId) { event in
                    EventHeader(label: event.track, title: event.name) {
                        ForEach(Array(event.broadcasts.enumerated()), id: \.offset) { _, show in
                            line(show.title, [show.when, show.watch].filter { !$0.isEmpty }.joined(separator: " · "))
                        }
                        if !event.broadcasts.isEmpty { Divider() }
                        ForEach(Array(event.sessions.enumerated()), id: \.offset) { _, session in
                            line(session.name, session.watch)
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
                ContentUnavailableView("No coverage listed yet", systemImage: "tv")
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

    private func line(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.subheadline.weight(.semibold))
            Text(value).font(.subheadline).foregroundStyle(RacePalette.quiet)
        }
        .accessibilityElement(children: .combine)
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
