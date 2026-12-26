import SwiftUI

// A finished race, lap by lap. The server sends one whole, so scrubbing asks it nothing more, and
// the copy on the phone plays with no signal.

nonisolated struct ReplayList: Codable {
    struct Race: Codable, Identifiable {
        let id, name: String
        let venue: String?
        /// "2026-11-08"
        let date: String
    }
    let races: [Race]
}

nonisolated struct Replay: Decodable {
    struct Car: Decodable {
        let number: String
        /// NASCAR: the driver. IMSA: the team.
        let name: String
        let classId: String?
    }
    struct Row: Decodable {
        /// Index into `cars`.
        let car: Int
        /// Nil for a car that didn't complete this lap.
        let pos, classPos: Int?
        let laps: Int
        let time, gap, driver: String?
        let pit: Bool?
        let stops: Int?
        let status: String?
    }
    struct Frame: Decodable {
        let lap: Int
        let flag: String
        let elapsed: String?
        /// In running order.
        let rows: [Row]
    }
    /// "nascar-laps" or "imsa-recording".
    let source: String
    let official: Bool
    let cars: [Car]
    let frames: [Frame]
    let notes: [String]

    var isImsa: Bool { source == "imsa-recording" }

    /// The first step with a lap run; before it there is only the grid.
    var openingStep: Int { frames.firstIndex { $0.lap >= 1 } ?? 0 }

    /// Where play goes next; nil stops it, at the last step.
    static func playStep(after step: Int, last: Int) -> Int? { step < last ? step + 1 : nil }

    /// The order on one step, for one class or all. A row naming no car is left out.
    func order(_ step: Int, classId: String?) -> [(car: Car, row: Row, position: Int?)] {
        guard frames.indices.contains(step) else { return [] }
        return frames[step].rows.compactMap { row in
            guard cars.indices.contains(row.car) else { return nil }
            let car = cars[row.car]
            if let classId, car.classId != classId { return nil }
            return (car, row, classId == nil ? row.pos : row.classPos)
        }
    }

    @concurrent static func decode(_ data: Data) async -> Replay? {
        try? JSONDecoder().decode(Replay.self, from: data)
    }
}

extension RaceServer {
    /// Replays are large, so only the last few opened stay on the phone.
    private static let replaysKept = 4

    func replayFile(_ series: Series, _ race: String, in root: URL = URL.applicationSupportDirectory) -> URL? {
        guard Self.isSafeID(race) else { return nil }
        return replayFolder(series, in: root).appending(path: "\(race).json")
    }

    func replayFolder(_ series: Series, in root: URL = URL.applicationSupportDirectory) -> URL {
        folder(in: root).appending(path: "replays/\(series.rawValue)", directoryHint: .isDirectory)
    }

    /// The saved replays as picker rows, newest race first: a race can drop off the server's list
    /// while its copy is still here.
    @concurrent static func keptRaces(in folder: URL) async -> [ReplayList.Race] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files.compactMap { file in
            SavedCopies.read(file).flatMap { try? JSONDecoder().decode(ReplayList.Race.self, from: $0) }
        }
        .sorted { $0.date > $1.date }
    }

    /// The copy on the phone, with the day it arrived.
    static func keptReplay(_ file: URL) async -> (replay: Replay, date: Date)? {
        guard let data = SavedCopies.read(file), let replay = await Replay.decode(data) else { return nil }
        let date = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        return (replay, date ?? .distantPast)
    }

    /// The server's copy, kept at `file`. Throws with nothing written when it can't be read.
    static func readReplay(_ path: String, to file: URL, get: RaceGet) async throws -> Replay {
        let (data, status) = try await get(path)
        guard status == 200 else { throw URLError(.badServerResponse) }
        guard let replay = await Replay.decode(data), !replay.frames.isEmpty else {
            throw URLError(.cannotParseResponse)
        }
        SavedCopies.write(data, to: file)
        SavedCopies.flush()
        let folder = file.deletingLastPathComponent()
        let kept = (try? FileManager.default.contentsOfDirectory(at: folder,
                                                                 includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        let age = { (url: URL) in
            (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
        }
        for old in kept.sorted(by: { age($0) > age($1) }).dropFirst(replaysKept) {
            try? FileManager.default.removeItem(at: old)
        }
        return replay
    }
}

struct ReplayScreen: View {
    let store: RaceStore
    @State private var choice: String?
    /// The replays saved on the phone, by series.
    @State private var kept: [Series: [ReplayList.Race]] = [:]
    @Environment(\.scenePhase) private var scenePhase

    private var listPath: String { "series/\(store.series.rawValue)/replays" }

    var body: some View {
        let card = store.card(listPath, as: ReplayList.self)
        let listed = card.value?.races ?? []
        let races = listed + (kept[store.series] ?? []).filter { saved in !listed.contains { $0.id == saved.id } }
        Group {
            if let race = races.first(where: { $0.id == choice }) ?? races.first {
                ReplayPlayer(store: store, race: race, races: races, listCard: card, choice: $choice,
                             saved: { await rescan() })
                    // A new race starts at its first lap.
                    .id("\(store.series.rawValue)/\(race.id)")
            } else {
                RaceScroll(spacing: 8, margin: 10) {
                    PageHeading("Race replay")
                    if store.server == nil {
                        EmptyPanel(title: "No server", symbol: "network.slash",
                                   message: "Add your server in Settings to see replays.")
                    } else if card.value != nil {
                        EmptyPanel(title: "No replays yet", symbol: "flag.slash",
                                   message: store.series == .imsa
                                       ? "Your server hasn't recorded a race to its finish yet."
                                       : "No finished race yet.")
                        if card.isKept(at: .now) {
                            AgeNote(what: "Race list", date: card.checked, failed: true, reason: card.problem)
                        }
                    } else if let problem = card.problem {
                        EmptyPanel(title: "Not read yet", symbol: "wifi.slash", message: problem)
                    } else {
                        ProgressView("Loading…").frame(maxWidth: .infinity)
                    }
                }
                .refreshable { await load() }
            }
        }
        .task(id: "\(scenePhase == .active) \(store.server?.base.absoluteString ?? "") \(listPath)") {
            if scenePhase == .active { await load() }
        }
    }

    private func load() async {
        await rescan()
        await store.loadCard(listPath, as: ReplayList.self, race: nil)
    }

    /// Saving one replay can drop another, so the phone's list is read again after each.
    private func rescan() async {
        let series = store.series
        if let server = store.server {
            kept[series] = await RaceServer.keptRaces(in: server.replayFolder(series))
        }
    }
}

private struct ReplayPlayer: View {
    let store: RaceStore
    let race: ReplayList.Race
    let races: [ReplayList.Race]
    let listCard: RaceCard<ReplayList>
    @Binding var choice: String?
    /// A replay was just written to the phone.
    let saved: () async -> Void

    @State private var replay: Replay?
    /// When the replay on screen was read; nil once the server has answered this time.
    @State private var savedFrom: Date?
    @State private var problem: String?
    @State private var step = 0.0
    @State private var raceClass: RaceClass?
    @State private var attempt = 0
    @State private var playing = false
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        // The slider stays put while the order scrolls, except where large text leaves no room.
        let pinned = !dynamicTypeSize.isAccessibilitySize
        VStack(spacing: 0) {
            if pinned, let replay {
                scrubber(replay)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .frame(maxWidth: 690)
                    .frame(maxWidth: .infinity)
                    .background(RacePalette.background)
                Divider()
            }
            RaceScroll(spacing: 2, margin: 10) {
                header
                if let replay {
                    if !pinned { scrubber(replay) }
                    if replay.isImsa { ClassFilters(raceClass: $raceClass) }
                    let current = min(Int(step), replay.frames.count - 1)
                    ForEach(replay.order(current, classId: raceClass?.rawValue), id: \.row.car) { line in
                        row(line.car, line.row, position: line.position, imsa: replay.isImsa)
                    }
                    CardNotes(notes: replay.notes).padding(.top, 8)
                } else if let problem {
                    EmptyPanel(title: "Laps not read", symbol: "wifi.slash", message: problem)
                    Button("Try again", systemImage: "arrow.clockwise") { attempt += 1 }
                        .frame(minHeight: 44)
                } else {
                    ProgressView("Loading laps…").frame(maxWidth: .infinity)
                }
            }
            .refreshable { await load() }
        }
        .background(RacePalette.background)
        .task(id: attempt) { await load() }
        // One lap a second, while the screen is up and the app is in use.
        .task(id: playing) {
            while playing, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled, let replay else { return }
                let last = replay.frames.count - 1
                if let next = Replay.playStep(after: Int(step), last: last) { step = Double(next) }
                // Stops on reaching the end, so the button doesn't offer Pause there.
                if Replay.playStep(after: Int(step), last: last) == nil { playing = false }
            }
        }
        .onChange(of: scenePhase) { if scenePhase != .active { playing = false } }
        .onDisappear { playing = false }
    }

    @ViewBuilder private var header: some View {
        PageHeading("Race replay")
        Picker("Race", selection: Binding(get: { race.id }, set: { choice = $0 })) {
            ForEach(races) { Text("\(RaceDayText.day($0.date)) · \($0.name)").tag($0.id) }
        }
        .frame(minHeight: 44)
        // The saved replay's own note says the same when both are old.
        if savedFrom == nil, listCard.isKept(at: .now) {
            AgeNote(what: "Race list", date: listCard.checked, failed: true, reason: listCard.problem)
        }
        if replay != nil {
            if let savedFrom {
                AgeNote(what: "Saved replay", date: savedFrom, failed: problem != nil, reason: problem)
            }
            if replay?.official == false { NoteLine("Unofficial") }
        }
    }

    private func scrubber(_ replay: Replay) -> some View {
        let last = replay.frames.count - 1
        let current = min(Int(step), last)
        let frame = replay.frames[current]
        let flag = TowerFlag(frame.flag)
        return VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Lap \(frame.lap)").font(.tower(.title2, .black)).monospacedDigit()
                Text("of \(replay.frames[last].lap)")
                    .font(.tower(.subheadline, .semibold))
                    .foregroundStyle(RacePalette.quiet)
                Spacer(minLength: 0)
                if let elapsed = frame.elapsed {
                    Text("\(elapsed) elapsed").font(.tower(.footnote, .medium)).monospacedDigit()
                        .foregroundStyle(RacePalette.quiet)
                }
                if flag != .none {
                    Text(frame.flag.uppercased())
                        .font(.tower(.caption, .black))
                        .foregroundStyle(flag.ink)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(flag.fill, in: .rect(cornerRadius: 3))
                        .accessibilityLabel("\(frame.flag) flag")
                }
            }
            HStack(spacing: 4) {
                if last > 0 {
                    Button(playing ? "Pause replay" : "Play replay", systemImage: playing ? "pause.fill" : "play.fill") {
                        // From the end it starts again.
                        if !playing, current == last { step = Double(replay.openingStep) }
                        playing.toggle()
                    }
                    .frame(minWidth: 44, minHeight: 44)
                }
                Button("Previous lap", systemImage: "chevron.backward") { step = Double(current - 1) }
                    .disabled(current == 0)
                    .frame(minWidth: 44, minHeight: 44)
                if last > 0 {
                    // Rounded here: a stepped slider draws a tick for each of hundreds of laps.
                    Slider(value: Binding(get: { step }, set: { step = $0.rounded() }), in: 0...Double(last)) {
                        Text("Lap")
                    }
                        .accessibilityValue("Lap \(frame.lap)")
                } else {
                    Spacer()
                }
                Button("Next lap", systemImage: "chevron.forward") { step = Double(current + 1) }
                    .disabled(current == last)
                    .frame(minWidth: 44, minHeight: 44)
            }
            .labelStyle(.iconOnly)
        }
    }

    private func row(_ car: Replay.Car, _ row: Replay.Row, position: Int?, imsa: Bool) -> some View {
        let carClass = car.classId.flatMap(RaceClass.init(rawValue:))
        let name = imsa ? row.driver ?? car.name : car.name
        let pit = row.pit == true ? (imsa ? "In pit" : "Pit") : nil
        let detail = [pit, row.status, imsa && row.driver != nil ? car.name : nil,
                      row.gap.map { $0 == "Leader" ? "Class leader" : "Class gap \($0)" },
                      row.stops.map { $0 == 1 ? "1 stop" : "\($0) stops" }]
            .compactMap { $0 }.joined(separator: " · ")
        let laps = row.laps == 1 ? "1 lap" : "\(row.laps) laps"
        let spoken = [position.map { "Position \($0)" } ?? "Not running on this lap", "car \(car.number)", name,
                      detail, row.time.map { "lap time \($0)" }, laps]
            .compactMap { $0 }.joined(separator: ", ")
        return HStack(spacing: 8) {
            Text(position.map(String.init) ?? "—")
                .font(.tower(.title3, .black))
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(minWidth: 30)
            if let carClass {
                NumberPlate(number: car.number, raceClass: carClass, style: .subheadline)
                    .frame(minWidth: 46)
            } else {
                ArtPlate(number: car.number, store: store).frame(width: 46)
            }
            VStack(alignment: .leading, spacing: 1) {
                Text(name).font(.tower(.headline, .bold)).fixedSize(horizontal: false, vertical: true)
                RowDetail(detail)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 0) {
                Text(row.time ?? "—").font(.tower(.headline, .black)).monospacedDigit()
                Text(laps).font(.tower(.footnote, .medium)).monospacedDigit()
                    .foregroundStyle(RacePalette.quiet)
            }
            .fixedSize()
        }
        .padding(.leading, 13)
        .padding(.trailing, 10)
        .padding(.vertical, 6)
        .panel(edge: carClass?.color ?? RacePalette.line)
        .opacity(row.pos == nil ? 0.55 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
    }

    private func load() async {
        guard let server = store.server, let file = server.replayFile(store.series, race.id) else { return }
        if replay == nil, let kept = await RaceServer.keptReplay(file) {
            replay = kept.replay
            step = Double(kept.replay.openingStep)
            savedFrom = kept.date
        }
        problem = nil
        do {
            let fresh = try await RaceServer.readReplay("series/\(store.series.rawValue)/replays/\(race.id)", to: file) {
                try await server.fetch($0, download: true)
            }
            guard !Task.isCancelled else { return }
            // The place already reached stays when the server's copy replaces the phone's.
            if replay == nil { step = Double(fresh.openingStep) }
            replay = fresh
            savedFrom = nil
            await saved()
        } catch {
            if !Task.isCancelled { problem = RaceServer.problem(reading: error) }
        }
    }
}
