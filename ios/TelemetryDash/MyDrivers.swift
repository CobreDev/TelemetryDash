import SwiftUI

// Drivers followed across the three NASCAR series and IMSA. The phone keeps the list; the server
// gives each one's figures, and the last it gave are kept with their age for no signal.

struct DriverSummary: Codable, Identifiable {
    struct Entry: Codable {
        let seriesId: String
        let number: String?
    }
    let id, name: String
    let series: [Entry]

    /// By name, ignoring accents and stops, or by car number.
    func matches(_ query: String) -> Bool {
        let fold = { (text: String) in
            text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
                .filter { !".'’".contains($0) }
        }
        let search = fold(query.trimmingCharacters(in: .whitespacesAndNewlines))
        let number = search.hasPrefix("#") ? String(search.dropFirst()) : search
        return !search.isEmpty && (fold(name).contains(search) || series.contains { $0.number == number })
    }
}

struct DriverList: Codable {
    let drivers: [DriverSummary]
    /// Series whose data couldn't be read.
    let unavailable: [String]
}

struct FollowedDriver: Codable {
    struct Standing: Codable {
        let position: Int
        let points: Double
        let after, date: String
    }
    struct Last: Codable {
        let race, date: String
        /// In class for IMSA.
        let position: Int
        let classId, status: String?
        let official: Bool
    }
    struct Next: Codable {
        let name, venue, date: String
        let startsAt: Double?
        /// Nil when no entry list is published.
        let entered: Bool?
    }
    struct InSeries: Codable {
        let seriesId, label: String
        let number, team: String?
        let standing: Standing?
        let last: Last?
        let next: Next?
        /// Set by the phone on a block kept from an earlier answer.
        var keptFrom: Date?
    }
    let id, name: String
    var series: [InSeries]

    /// The server's id for a name, as in src/data/drivers.ts.
    static func id(for name: String) -> String {
        name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
            .lowercased()
            .filter { !".'’".contains($0) }
            .split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }
            .joined(separator: "-")
    }
}

struct FollowedAnswer: Codable {
    let drivers: [FollowedDriver]
    let unknown: [String]
    let unavailable: [String]
}

/// What the server last said about each followed driver.
struct DriverBook: Codable {
    struct Held: Codable {
        var driver: FollowedDriver
        var checked: Date
    }
    var held: [String: Held] = [:]
    var unavailable: [String] = []
    /// Followed ids no source has.
    var unknown: [String] = []

    /// A series the server couldn't read keeps its earlier block and that block's date, and a
    /// driver it couldn't place for that reason isn't forgotten.
    mutating func take(_ answer: FollowedAnswer, at date: Date) {
        let down = Set(answer.unavailable)
        unavailable = answer.unavailable
        unknown = down.isEmpty ? answer.unknown : []
        for var driver in answer.drivers {
            if let before = held[driver.id] {
                driver.series += before.driver.series.compactMap { old in
                    guard down.contains(old.seriesId),
                          !driver.series.contains(where: { $0.seriesId == old.seriesId }) else { return nil }
                    var block = old
                    block.keptFrom = old.keptFrom ?? before.checked
                    return block
                }
            }
            held[driver.id] = Held(driver: driver, checked: date)
        }
        if down.isEmpty {
            for id in answer.unknown { held[id] = nil }
        }
    }
}

extension RaceServer {
    var driverBookFile: URL { folder().appending(path: "drivers/followed.json") }
    var driverListFile: URL { folder().appending(path: "drivers/list.json") }
}

extension RaceStore {
    /// As many as the server answers for at once.
    static let followLimit = 30

    func toggleFollowing(_ id: String) {
        if let index = followed.firstIndex(of: id) {
            followed.remove(at: index)
        } else if followed.count < Self.followLimit {
            followed.append(id)
        }
    }

    /// The copies on the phone, before the server answers.
    func readKeptDrivers() {
        guard let server else { return }
        if driverBook == nil {
            driverBook = SavedCopies.read(server.driverBookFile)
                .flatMap { try? JSONDecoder().decode(DriverBook.self, from: $0) }
        }
        if driverList == nil {
            driverList = SavedCopies.read(server.driverListFile)
                .flatMap { try? JSONDecoder().decode(DriverList.self, from: $0) }
        }
    }

    func loadDrivers() async {
        guard let server else { return }
        readKeptDrivers()
        do {
            let (data, status) = try await server.fetch("drivers", download: true)
            guard status == 200 else { throw URLError(.badServerResponse) }
            let list = try JSONDecoder().decode(DriverList.self, from: data)
            guard server == self.server, !Task.isCancelled else { return }
            driverList = list
            server.keep(data, at: server.driverListFile)
            driverProblem = nil
            guard !followed.isEmpty else { return }
            let ids = followed.joined(separator: ",")
            let (body, found) = try await server.fetch("drivers/follow", query: [URLQueryItem(name: "ids", value: ids)])
            guard found == 200 else { throw URLError(.badServerResponse) }
            let answer = try JSONDecoder().decode(FollowedAnswer.self, from: body)
            guard server == self.server, !Task.isCancelled else { return }
            var book = driverBook ?? DriverBook()
            book.take(answer, at: .now)
            driverBook = book
            server.keepJSON(book, at: server.driverBookFile)
        } catch {
            guard server == self.server, !Task.isCancelled else { return }
            driverProblem = RaceServer.problem(reading: error)
        }
    }
}

/// The way in from either sport's Cars or Drivers.
struct MyDriversRow: View {
    let store: RaceStore
    let open: Bool
    let select: () -> Void

    var body: some View {
        if store.server != nil {
            LinkPanel(edge: TowerFlag.amber, open: open, action: select) {
                Label("My drivers", systemImage: "person.2").font(.tower(.headline, .bold))
                Text(store.followed.isEmpty ? "Follow drivers across NASCAR and IMSA"
                                            : "\(store.followed.count) followed, across NASCAR and IMSA")
                    .font(.tower(.footnote, .medium))
                    .foregroundStyle(RacePalette.quiet)
            }
        }
    }
}

struct MyDriversScreen: View {
    let store: RaceStore
    @State private var query = ""
    @Environment(\.scenePhase) private var scenePhase
    /// Matches listed while searching.
    private static let shown = 12

    var body: some View {
        RaceScroll(spacing: 8, margin: 10) {
            PageHeading("My drivers")
            if store.server == nil {
                EmptyPanel(title: "No server", symbol: "network.slash",
                           message: "Add your server in Settings to follow drivers.")
            } else {
                content
            }
        }
        .refreshable { await store.loadDrivers() }
        .task(id: "\(scenePhase == .active) \(store.server?.base.absoluteString ?? "") \(store.followed.joined(separator: ","))") {
            while scenePhase == .active, store.server != nil, !Task.isCancelled {
                await store.loadDrivers()
                try? await Task.sleep(for: .seconds(store.driverProblem == nil ? 300 : 20))
            }
        }
    }

    @ViewBuilder private var content: some View {
        SearchField(prompt: "Follow a driver by name or number", text: $query, identifier: "follow-search")
        if let problem = store.driverProblem {
            NoteLine(problem)
        }
        if let list = store.driverList, !query.trimmingCharacters(in: .whitespaces).isEmpty {
            matches(list)
        } else if store.followed.isEmpty {
            NoteLine("Search for a driver to follow.")
        }
        ForEach(store.followed, id: \.self) { id in
            TimelineView(.periodic(from: .now, by: 60)) { context in
                if let held = store.driverBook?.held[id] {
                    card(held, at: context.date)
                } else {
                    waiting(id)
                }
            }
        }
        if let down = store.driverBook?.unavailable, !down.isEmpty {
            NoteLine("Unavailable: \(down.map(SeasonCalendar.title).joined(separator: ", ")).")
        }
        Text("Following a driver shows them here. Pinning a car on a timing screen keeps it at the top of that race.")
            .font(.caption)
            .foregroundStyle(RacePalette.quiet)
    }

    @ViewBuilder private func matches(_ list: DriverList) -> some View {
        let found = list.drivers.filter { $0.matches(query) }
        if found.isEmpty { NoteLine("No driver found.") }
        VStack(spacing: 2) {
            ForEach(found.prefix(Self.shown)) { driver in
                let on = store.followed.contains(driver.id)
                let detail = driver.series.map {
                    SeasonCalendar.title($0.seriesId) + ($0.number.map { " #\($0)" } ?? "")
                }.joined(separator: " · ")
                Button { store.toggleFollowing(driver.id) } label: {
                    HStack(spacing: 10) {
                        Image(systemName: on ? "star.fill" : "star")
                            .foregroundStyle(on ? RacePalette.critical : RacePalette.quiet)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(driver.name).font(.tower(.headline, .bold))
                            RowDetail(detail)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.leading, 17)
                    .padding(.trailing, 12)
                    .padding(.vertical, 8)
                    .frame(minHeight: 44)
                    .panel(edge: RacePalette.line)
                    .contentShape(Rectangle())
                    .accessibilityElement(children: .combine)
                }
                .buttonStyle(.plain)
                .disabled(!on && store.followed.count >= RaceStore.followLimit)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        if found.count > Self.shown { NoteLine("\(found.count - Self.shown) more. Type more of the name.") }
        if store.followed.count >= RaceStore.followLimit {
            NoteLine("You follow \(RaceStore.followLimit), the most there is room for.")
        }
    }

    private func name(_ id: String) -> String {
        store.driverList?.drivers.first { $0.id == id }?.name ?? id.replacingOccurrences(of: "-", with: " ").capitalized
    }

    private func waiting(_ id: String) -> some View {
        let none = store.driverBook?.unknown.contains(id) == true
        return HStack {
            NoteLine(none ? "No current data for \(name(id))." : "\(name(id)): \(store.driverProblem == nil ? "loading…" : "not read yet")")
            unfollow(id)
        }
    }

    private func unfollow(_ id: String) -> some View {
        Button("Stop following \(name(id))", systemImage: "star.fill") { store.toggleFollowing(id) }
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .foregroundStyle(RacePalette.critical)
            .frame(minWidth: 44, minHeight: 44)
    }

    private func card(_ held: DriverBook.Held, at now: Date) -> some View {
        // A failed read, or figures older than the screen would let them get, aren't current.
        let old = store.driverProblem != nil || now.timeIntervalSince(held.checked) > 900
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(held.driver.name).font(.tower(.title2, .black)).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                unfollow(held.driver.id)
            }
            AgeNote(what: "Figures", date: held.checked, failed: old)
            ForEach(held.driver.series, id: \.seriesId) { series in
                DriverFigures(series: series)
                    .padding(.top, 4)
                    .overlay(alignment: .top) { Divider() }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 8)
        .padding(.vertical, 8)
        .panel(edge: TowerFlag.amber)
    }
}

/// Where a driver stands in one series: standing, last finish and next race.
struct DriverFigures: View {
    let series: FollowedDriver.InSeries

    var body: some View {
        let title = [series.label, series.number.map { "#\($0)" }, series.team].compactMap { $0 }.joined(separator: " · ")
        let standing = series.standing.map {
            (value: "P\($0.position) · \($0.points.formatted()) pts",
             note: "After the \($0.after), \(RaceDayText.day($0.date))")
        }
        let last = series.last.map { last in
            let place = "P\(last.position)" + (last.classId.map { " in \(RaceClass(rawValue: $0)?.title ?? $0)" } ?? "")
            return (value: [place, last.status].compactMap { $0 }.joined(separator: " · "),
                    note: "\(last.race), \(RaceDayText.day(last.date))\(last.official ? "" : " · Unofficial")")
        }
        let next = series.next.map { next in
            let entry = next.entered.map { $0 ? "On the entry list" : "Not on the entry list" }
            return (value: next.name,
                    note: [RaceDayText.start(next.date, next.startsAt), next.venue, entry]
                        .compactMap { $0 }.joined(separator: " · "))
        }
        return VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.tower(.headline, .bold)).fixedSize(horizontal: false, vertical: true)
            if let keptFrom = series.keptFrom {
                AgeNote(what: series.label, date: keptFrom, failed: true)
            }
            fact("Standing", standing, none: series.seriesId == Series.imsa.rawValue
                 ? "No IMSA points here" : "Not in the points")
            fact("Last finish", last, none: "None found")
            fact(series.next?.entered == true ? "Next race" : "Series' next race", next, none: "Not published")
        }
    }

    private func fact(_ label: String, _ found: (value: String, note: String)?, none: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label.uppercased()).font(.tower(.caption, .heavy)).foregroundStyle(RacePalette.quiet)
            Text(found?.value ?? none)
                .font(.tower(.subheadline, found == nil ? .medium : .bold))
                .monospacedDigit()
                .fixedSize(horizontal: false, vertical: true)
            if let found { RowDetail(found.note) }
        }
        .accessibilityElement(children: .combine)
    }
}
