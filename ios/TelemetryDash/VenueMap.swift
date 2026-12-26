import PDFKit
import SwiftUI

// The venue's own map PDFs. The server has them in its data folder, and Save weekend puts them
// on the phone; they are never built into the app.

struct VenueMap: Codable, Equatable, Identifiable {
    let id, track: String
    /// The map's year, which may not be this race's.
    let year: Int
    let files: [String]

    var isSafe: Bool { RaceServer.isSafeID(id) && !files.isEmpty && files.allSatisfy(RaceServer.isSafeID) }

    func covers(_ weekend: RaceWeekend) -> Bool {
        weekend.track.localizedCaseInsensitiveContains(track.replacingOccurrences(of: "-", with: " "))
    }

    /// "facility" is "Facility map"; "team-maps" says what it is already.
    static func title(_ file: String) -> String {
        let words = file.split(separator: "-").joined(separator: " ")
        let named = ["map", "maps"].contains(words.components(separatedBy: " ").last)
        return words.prefix(1).uppercased() + words.dropFirst() + (named ? "" : " map")
    }

    /// The latest map of the weekend's track.
    static func newest(for weekend: RaceWeekend, in maps: [VenueMap]) -> VenueMap? {
        maps.filter { $0.isSafe && $0.covers(weekend) }.max { $0.year < $1.year }
    }

    static func folder(in root: URL) -> URL { root.appending(path: "maps", directoryHint: .isDirectory) }

    func file(_ name: String, in root: URL) -> URL { Self.folder(in: root).appending(path: "\(id)/\(name).pdf") }

    /// What is on the phone, newest first.
    static func saved(in root: URL) -> [VenueMap] {
        let folders = (try? FileManager.default.contentsOfDirectory(atPath: folder(in: root).path)) ?? []
        return folders.filter(RaceServer.isSafeID).compactMap { id in
            let note = folder(in: root).appending(path: "\(id)/map.json")
            return (try? Data(contentsOf: note)).flatMap { try? JSONDecoder().decode(VenueMap.self, from: $0) }
        }
        .filter(\.isSafe)
        .sorted { ($0.year, $0.id) > ($1.year, $1.id) }
    }

    private static func copy(_ file: URL, taggedBy tag: URL) -> ResumingDownload.Held? {
        guard FileManager.default.fileExists(atPath: file.path),
              let tag = try? String(contentsOf: tag, encoding: .utf8) else { return nil }
        return ResumingDownload.Held(tag: tag, file: file)
    }

    /// What the server has; a server from before maps has none.
    static func listing(get: RaceGet) async throws -> [VenueMap] {
        let (data, status) = try await get("series/\(Series.imsa.rawValue)/maps")
        if status == 404 { return [] }
        guard status == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode([VenueMap].self, from: data)
    }

    /// Downloads the track's newest map and swaps it in whole. A server with none changes nothing.
    static func save(for weekend: RaceWeekend, into root: URL, get: RaceGet, download: RaceDownload,
                     progress: @escaping @MainActor (Double) -> Void = { _ in }) async throws {
        let path = "series/\(Series.imsa.rawValue)/maps"
        guard let map = newest(for: weekend, in: try await listing(get: get)) else { return }

        let files = FileManager.default
        let staging = folder(in: root).appending(path: ".staging-\(map.id)", directoryHint: .isDirectory)
        try files.createDirectory(at: staging, withIntermediateDirectories: true)
        let destination = folder(in: root).appending(path: map.id, directoryHint: .isDirectory)
        let count = Double(map.files.count)
        for (index, name) in map.files.enumerated() {
            // One finished on an earlier try is asked about too: the map may have been replaced.
            let arrived = staging.appending(path: "\(name).pdf")
            let arrivedTag = staging.appending(path: "\(name).tag")
            let held = copy(arrived, taggedBy: arrivedTag)
                ?? copy(map.file(name, in: root), taggedBy: destination.appendingPathComponent("\(name).tag"))
            let tag = try await download("\(path)/\(map.id)/\(name).pdf", staging.appending(path: "\(name).pdf"),
                                         held) { part in
                Task { @MainActor in progress((Double(index) + part) / count) }
            }
            // Cut short on the server or on the way: dropped, so the next try asks afresh.
            guard GuideDownload.isReadable(arrived) else {
                try? files.removeItem(at: arrived)
                try? files.removeItem(at: arrivedTag)
                throw URLError(.cannotDecodeContentData)
            }
            if let tag { try Data(tag.utf8).write(to: arrivedTag) } else { try? files.removeItem(at: arrivedTag) }
        }
        try JSONEncoder().encode(map).write(to: staging.appending(path: "map.json"))
        try RaceServer.install(staging, at: destination)
    }
}

/// A page the PDF names itself: the one headed "» SPOTTER ROUTE" is "Spotter route".
nonisolated struct MapPage: Identifiable, Equatable {
    /// Counted from 1, as PDF viewers do.
    let number: Int
    let title: String

    var id: Int { number }

    /// The titled pages, in order. Reads the text only, so no photo is loaded.
    @concurrent static func contents(of file: URL) async -> [MapPage] {
        guard let document = PDFDocument(url: file) else { return [] }
        return (0..<document.pageCount).compactMap { index in
            autoreleasepool {
                document.page(at: index)?.string.flatMap(title(in:)).map { MapPage(number: index + 1, title: $0) }
            }
        }
    }

    /// The line that starts with "»", or nil.
    static func title(in text: String) -> String? {
        // PDFKit puts U+FFFC where a picture is, sometimes on the title's own line.
        let blank = CharacterSet.whitespaces.union(CharacterSet(charactersIn: "\u{FFFC}"))
        for line in text.components(separatedBy: .newlines) {
            let line = line.trimmingCharacters(in: blank)
            guard line.hasPrefix("»") else { continue }
            let title = line.dropFirst().trimmingCharacters(in: blank)
            if !title.isEmpty { return sentenceCase(title) }
        }
        return nil
    }

    private static let names = ["IMSA", "DIS", "MX-5", "Mazda", "Cup", "WeatherTech", "Rolex", "Daytona",
                                "Apex Café", "Bill France Blvd", "Williamson Blvd", "Lot 4", "Lot 6"]

    /// Only a title all in capitals is changed.
    static func sentenceCase(_ title: String) -> String {
        guard title == title.uppercased() else { return title }
        let lower = title.lowercased()
        return names.reduce(lower.prefix(1).uppercased() + lower.dropFirst()) { text, name in
            text.replacingOccurrences(of: "\\b\(name)\\b", with: name, options: [.regularExpression, .caseInsensitive])
        }
    }
}

struct VenueMapScreen: View {
    let store: RaceStore
    /// By file, for the maps whose PDF names its pages.
    @State private var contents: [URL: [MapPage]] = [:]

    var body: some View {
        let maps = store.savedMaps
        RaceScroll(spacing: 8, margin: 10) {
            if maps.isEmpty {
                EmptyPanel(title: "No map for this track yet", symbol: "map",
                           message: "While you have signal, open the weekend in Schedule and tap Save weekend to bring along any map your server has.")
            }
            ForEach(maps) { map in
                PageHeading("\(map.track.replacingOccurrences(of: "-", with: " ").capitalized) · \(String(map.year)) map")
                NoteLine("This is the \(String(map.year)) map, and any dates on it are for \(String(map.year)). Gates, parking and fan areas can change from year to year.")
                if let folder = store.server?.folder() {
                    ForEach(map.files, id: \.self) { name in
                        let file = map.file(name, in: folder)
                        link(map, name, file: file) {
                            Label("\(VenueMap.title(name)), \(String(map.year))", systemImage: "map")
                                .font(.tower(.headline, .bold))
                        }
                        let pages = contents[file] ?? []
                        if !pages.isEmpty {
                            VStack(spacing: 2) {
                                ForEach(pages) { page in
                                    link(map, name, file: file, page: page.number) {
                                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                                            Text(page.title)
                                                .font(.tower(.subheadline, .semibold))
                                                .multilineTextAlignment(.leading)
                                                .frame(maxWidth: .infinity, alignment: .leading)
                                            Text("\(page.number)")
                                                .font(.tower(.subheadline, .bold))
                                                .monospacedDigit()
                                                .foregroundStyle(RacePalette.quiet)
                                                .accessibilityLabel("Page \(page.number)")
                                        }
                                        .padding(.trailing, 12)
                                    }
                                }
                            }
                            .accessibilityElement(children: .contain)
                            .accessibilityLabel("Contents")
                        }
                    }
                }
            }
        }
        // Read again after a save, which can replace the files.
        .task(id: store.savedRevision) {
            guard let folder = store.server?.folder() else { return }
            for map in store.savedMaps {
                for name in map.files {
                    let file = map.file(name, in: folder)
                    contents[file] = await MapPage.contents(of: file)
                }
            }
        }
    }

    private func link(_ map: VenueMap, _ name: String, file: URL, page: Int? = nil,
                      @ViewBuilder label: () -> some View) -> some View {
        NavigationLink {
            GuidePDF(url: file, page: page, paged: true)
                .ignoresSafeArea(edges: [.horizontal, .bottom])
                .navigationTitle("\(String(map.year)) \(VenueMap.title(name).lowercased())")
                .navigationBarTitleDisplayMode(.inline)
        } label: {
            label()
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .padding(.leading, 17)
                .padding(.vertical, 4)
                .panel(edge: RacePalette.line)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
