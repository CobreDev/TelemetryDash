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

    static func title(_ file: String) -> String {
        file.replacingOccurrences(of: "-", with: " ").capitalized + " map"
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

    /// Downloads the track's newest map and swaps it in whole. A server with none changes nothing.
    static func save(for weekend: RaceWeekend, into root: URL, get: RaceGet, download: RaceDownload) async throws {
        let path = "series/\(Series.imsa.rawValue)/maps"
        let (listing, status) = try await get(path)
        // Older servers have no maps at all.
        if status == 404 { return }
        guard status == 200 else { throw URLError(.badServerResponse) }
        guard let map = newest(for: weekend, in: try JSONDecoder().decode([VenueMap].self, from: listing)) else { return }

        let files = FileManager.default
        let staging = folder(in: root).appending(path: ".staging-\(map.id)", directoryHint: .isDirectory)
        try files.createDirectory(at: staging, withIntermediateDirectories: true)
        let destination = folder(in: root).appending(path: map.id, directoryHint: .isDirectory)
        for name in map.files {
            let tagFile = destination.appending(path: "\(name).tag")
            let old = map.file(name, in: root)
            let held = (try? String(contentsOf: tagFile, encoding: .utf8)).flatMap {
                files.fileExists(atPath: old.path) ? ResumingDownload.Held(tag: $0, file: old) : nil
            }
            let tag = try await download("\(path)/\(map.id)/\(name).pdf", staging.appending(path: "\(name).pdf"),
                                         held) { _ in }
            if let tag { try Data(tag.utf8).write(to: staging.appending(path: "\(name).tag")) }
        }
        try JSONEncoder().encode(map).write(to: staging.appending(path: "map.json"))
        try RaceServer.install(staging, at: destination)
    }
}

struct VenueMapScreen: View {
    let store: RaceStore

    var body: some View {
        let maps = store.savedMaps
        RaceScroll(spacing: 8, margin: 10) {
            if maps.isEmpty {
                EmptyPanel(title: "No map on this phone", symbol: "map",
                           message: "While you have signal, open the weekend in Schedule and tap Save weekend. The server needs the map in its data folder.")
            }
            ForEach(maps) { map in
                PageHeading("\(map.track.replacingOccurrences(of: "-", with: " ").capitalized) · \(String(map.year)) map")
                if let folder = store.server?.folder() {
                    ForEach(map.files, id: \.self) { name in
                        NavigationLink {
                            GuidePDF(url: map.file(name, in: folder))
                                .navigationTitle("\(String(map.year)) \(VenueMap.title(name).lowercased())")
                                .navigationBarTitleDisplayMode(.inline)
                        } label: {
                            Label("\(VenueMap.title(name)), \(String(map.year))", systemImage: "map")
                                .font(.tower(.headline, .bold))
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                .padding(.leading, 17)
                                .padding(.vertical, 6)
                                .panel(edge: RacePalette.line)
                        }
                        .buttonStyle(.plain)
                    }
                }
                NoteLine("This is the \(String(map.year)) map. Gates, parking and fan areas can change from year to year.")
            }
        }
    }
}
