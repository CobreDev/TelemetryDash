import SwiftUI

// The battle finder: the server's closest fights on track now. Gaps are never worked out here.

struct BattlesView: Decodable {
    struct Car: Decodable {
        let number: String
        let driver: String?
        /// Running position; IMSA: in class.
        let position: Int
    }
    struct Battle: Decodable, Identifiable {
        /// IMSA's class; empty for NASCAR.
        let classId: String
        let ahead, behind: Car
        let gap: Double
        let text: String

        var id: String { "\(classId)/\(ahead.number)/\(behind.number)" }
    }
    struct Board: Decodable {
        let seriesId: String
        let event: String
        /// "not-green", "old-timing" or nil.
        let paused: String?
        let battles: [Battle]
    }

    /// Seconds apart at most.
    let within: Double
    /// Nil when that sport has no race running.
    let nascar, imsa: Board?
}

/// The last answer and when it arrived. These are the fights "now", so it is never kept for no
/// signal and goes once it is older than a couple of missed polls.
struct BattlesFeed {
    static let shownFor: TimeInterval = 25

    let view: BattlesView
    let received: Date

    func board(for series: Series, at now: Date) -> BattlesView.Board? {
        guard now.timeIntervalSince(received) <= Self.shownFor,
              let board = series == .imsa ? view.imsa : view.nascar,
              board.seriesId == series.rawValue else { return nil }
        return board
    }
}

extension RaceStore {
    /// Seconds to the next ask: quick while there is a race to watch or after one lost answer.
    func loadBattles() async -> Int {
        guard let server else { return 60 }
        let asked = Date.now
        guard let (data, status) = try? await request(server, "battles", false) else { return missedBattles() }
        // A server without this view has nothing to show.
        guard status == 200, let view = try? JSONDecoder().decode(BattlesView.self, from: data) else {
            return status == 404 ? 60 : missedBattles()
        }
        guard server == self.server else { return 60 }
        battles = BattlesFeed(view: view, received: asked)
        battleMisses = 0
        return view.nascar != nil || view.imsa != nil ? 10 : 60
    }

    private func missedBattles() -> Int {
        battleMisses += 1
        return battleMisses == 1 ? 10 : 60
    }
}

/// Above the running order: the closest fight, and the rest on a tap. Nothing with no race on.
struct BattlesPanel: View {
    @Environment(\.shownSeries) private var shown
    let store: RaceStore
    /// IMSA's class filter.
    var raceClass: RaceClass?
    @State private var all = false

    var body: some View {
        TimelineView(.periodic(from: .now, by: 5)) { context in
            if let feed = store.battles, let board = feed.board(for: store.series, at: context.date) {
                panel(board, within: feed.view.within)
            }
        }
    }

    private func panel(_ board: BattlesView.Board, within: Double) -> some View {
        let battles = board.battles.filter { raceClass == nil || $0.classId == raceClass?.rawValue }
        let quiet = board.paused == "not-green" ? "Listed under green only."
            : board.paused != nil ? "Timing is out of date."
            : battles.isEmpty ? "No two cars within \(within.formatted()) second." : nil
        return VStack(alignment: .leading, spacing: 4) {
            Text("CLOSEST BATTLES")
                .font(.tower(.caption, .heavy))
                .foregroundStyle(RacePalette.quiet)
                .accessibilityLabel("Closest battles")
                .accessibilityAddTraits(.isHeader)
            if let quiet {
                Text(quiet).font(.tower(.subheadline, .semibold)).foregroundStyle(RacePalette.quiet)
            } else {
                ForEach(all ? battles : Array(battles.prefix(1))) { row($0) }
                if battles.count > 1 {
                    Button(all ? "Show the closest only" : "Show \(battles.count - 1) more",
                           systemImage: all ? "chevron.up" : "chevron.down") { all.toggle() }
                        .font(.tower(.subheadline, .bold))
                        .buttonStyle(.plain)
                        .frame(minHeight: 44)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 17)
        .padding(.trailing, 12)
        .padding(.vertical, 8)
        .panel(edge: shown.accent)
        .padding(.vertical, 4)
    }

    private func row(_ battle: BattlesView.Battle) -> some View {
        let raceClass = RaceClass(rawValue: battle.classId)
        let place = [raceClass?.title, "for P\(battle.ahead.position)"].compactMap { $0 }.joined(separator: " ")
        let name = { (car: BattlesView.Car) in "#\(car.number) \(car.driver ?? "")" }
        return HStack(alignment: .firstTextBaseline, spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(place.uppercased())
                    .font(.tower(.caption, .heavy))
                    .foregroundStyle(RacePalette.quiet)
                Text("\(name(battle.ahead)) ahead of \(name(battle.behind))")
                    .font(.tower(.subheadline, .bold))
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(battle.text).font(.tower(.title3, .black)).monospacedDigit().fixedSize()
        }
        .padding(.leading, raceClass == nil ? 0 : 9)
        .overlay(alignment: .leading) { raceClass?.color.frame(width: 4) }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(place), car \(name(battle.ahead)) ahead of car \(name(battle.behind)), \(battle.text)")
    }
}
