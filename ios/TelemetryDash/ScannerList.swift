import SwiftUI

// The owner's own scanner channels. They are edited on the web dashboard and only read here,
// from a copy kept on the phone, apart from the published frequencies.

struct ScannerList: Codable, Equatable {
    struct Channel: Codable, Equatable, Identifiable {
        /// The number typed into the scanner.
        let index: Int
        let frequency, modulation, tag: String
        let lockout, priority: Bool
        let tone: String?
        /// As text, because "04" and "4" are different cars.
        let car: String?

        var id: Int { index }
        /// The scanner holds 50 channels to a bank.
        var bank: Int { (index - 1) / 50 + 1 }

        /// The channel in words, for VoiceOver.
        var spoken: String {
            ["Channel \(index)", tag, "\(frequency) megahertz", modulation, tone.map { "tone \($0)" },
             priority ? "priority" : nil, lockout ? "locked out" : nil]
                .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
        }
    }

    struct Bank: Equatable, Identifiable {
        let number: Int
        let channels: [Channel]

        var id: Int { number }
        var title: String { "Bank \(number) · channels \(number * 50 - 49)–\(number * 50)" }
    }

    /// When the owner last changed the list; nil until there is one.
    let updatedAt: String?
    /// 0 until there is a list.
    let revision: Int
    let channels: [Channel]

    var edited: Date? {
        updatedAt.flatMap {
            (try? Date($0, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
                ?? (try? Date($0, strategy: .iso8601))
        }
    }

    /// Exactly this car's channels: "4" never finds "04".
    func channels(for car: String) -> [Channel] {
        channels.filter { $0.car == car }.sorted { $0.index < $1.index }
    }

    /// Channels by car number or name. An exact number wins over the ones it begins.
    func matching(_ typed: String) -> [Channel] {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let number = text.hasPrefix("#") ? String(text.dropFirst()) : text
        guard !number.isEmpty else { return channels }
        let exact = channels(for: number)
        if !exact.isEmpty { return exact }
        guard number.allSatisfy(\.isNumber) else { return channels.filter { $0.tag.localizedStandardContains(number) } }
        // A digit inside another car's name isn't what was asked for.
        return channels.filter { $0.car?.hasPrefix(number) ?? $0.tag.contains(number) }
    }

    static func banks(_ channels: [Channel]) -> [Bank] {
        Dictionary(grouping: channels, by: \.bank).sorted { $0.key < $1.key }.map { number, channels in
            Bank(number: number, channels: channels.sorted { $0.index < $1.index })
        }
    }
}

extension ScannerList.Channel {
    /// Only the number, frequency and name are needed; the rest may be missing.
    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        index = try box.decode(Int.self, forKey: .index)
        frequency = try box.decode(String.self, forKey: .frequency)
        tag = try box.decode(String.self, forKey: .tag)
        modulation = try box.decodeIfPresent(String.self, forKey: .modulation) ?? ""
        lockout = try box.decodeIfPresent(Bool.self, forKey: .lockout) ?? false
        priority = try box.decodeIfPresent(Bool.self, forKey: .priority) ?? false
        // A tone is a name or a number.
        tone = (try? box.decode(String.self, forKey: .tone))
            ?? (try? box.decode(Decimal.self, forKey: .tone)).map { "\($0)" }
        car = try box.decodeIfPresent(String.self, forKey: .car)
    }
}

extension RaceServer {
    /// Reads the list over the one held. Any failure keeps it, and so does a server that has lost
    /// its list: the phone may then have the only copy.
    static func scanner(after held: RaceCard<ScannerList>, get: RaceGet) async -> RaceCard<ScannerList> {
        let next = await card("scanner", after: held, race: nil, get: get)
        guard next.problem == nil, next.value?.revision == 0, held.value?.channels.isEmpty == false else { return next }
        var kept = held
        kept.problem = "The server has no list now."
        return kept
    }
}

extension RaceStore {
    var scanner: RaceCard<ScannerList> { card("scanner") }

    func loadScanner() async {
        guard let server else { return }
        let next = await RaceServer.scanner(after: scanner) { try await server.fetch($0) }
        // A screen that was left cancels its read; that isn't a lost signal.
        guard server == self.server, !Task.isCancelled else { return }
        keepCard(next, "scanner")
    }

    /// Save weekend's read of the list. False when it couldn't be read; a server too old to have
    /// one isn't a failure.
    func saveScanner(from server: RaceServer) async -> Bool {
        var missing = false
        let next = await RaceServer.scanner(after: scanner) { path in
            let answer = try await server.persistentFetch(path)
            missing = answer.1 == 404
            return answer
        }
        guard server == self.server else { return true }
        keepCard(next, "scanner")
        return next.problem == nil || missing
    }
}

/// One channel, with its number large enough to read off while typing it into the scanner.
struct ScannerChannelRow: View {
    let channel: ScannerList.Channel
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .largeTitle) private var numberWidth: CGFloat = 66

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 12))
        layout {
            VStack(alignment: .leading, spacing: 0) {
                Text("Channel").font(.tower(.caption2, .heavy)).foregroundStyle(RacePalette.quiet)
                Text("\(channel.index)")
                    .font(.tower(.largeTitle, .black))
                    .monospacedDigit()
                    .foregroundStyle(channel.lockout ? RacePalette.quiet : .primary)
            }
            .fixedSize()
            .frame(minWidth: large ? nil : numberWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text(channel.tag).font(.tower(.headline, .bold))
                Text(["\(channel.frequency) MHz", channel.modulation, channel.tone ?? ""]
                    .filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.tower(.subheadline, .semibold))
                    .monospacedDigit()
                if channel.priority { mark("Priority", "arrow.up.circle.fill") }
                if channel.lockout { mark("Locked out", "lock.fill") }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(channel.spoken)
    }

    private func mark(_ title: String, _ symbol: String) -> some View {
        Label(title, systemImage: symbol)
            .font(.tower(.footnote, .bold))
            .foregroundStyle(RacePalette.quiet)
    }
}

/// How old the phone's copy is, and why it couldn't be replaced.
struct ScannerAge: View {
    let card: RaceCard<ScannerList>

    var body: some View {
        // "Saved" and not "updated", which reads like the owner's own edit beside it.
        Label([card.checked.map { "Saved on this phone \(Stamp.text($0))." }, card.problem]
                .compactMap { $0 }.joined(separator: " "),
              systemImage: card.problem == nil ? "clock" : "wifi.slash")
            .font(.footnote)
            .foregroundStyle(RacePalette.quiet)
    }
}

/// The owner's list by bank, or why there is none.
struct ScannerListSection: View {
    let store: RaceStore
    @Binding var query: String

    var body: some View {
        let card = store.scanner
        if store.server == nil {
            EmptyPanel(title: "No server", symbol: "network.slash",
                       message: "Add your server in Settings to see your list.")
        } else if let list = card.value, !list.channels.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text("Your own list, not published frequencies. Edit it on the web dashboard.")
                Text(["\(list.channels.count) \(list.channels.count == 1 ? "channel" : "channels")",
                      list.edited.map { "last edited \(Stamp.text($0))" }].compactMap { $0 }.joined(separator: ", "))
                ScannerAge(card: card)
            }
            .font(.footnote)
            .foregroundStyle(RacePalette.quiet)
            SearchField(prompt: "Car number or name", text: $query, identifier: "scanner-search")
                .keyboardType(.numbersAndPunctuation)
            let found = list.matching(query)
            if found.isEmpty { NoteLine("Nothing on your list for “\(query)”.") }
            ForEach(ScannerList.banks(found)) { bank in
                PageHeading(bank.title)
                ForEach(bank.channels) { channel in
                    ScannerChannelRow(channel: channel)
                        .padding(.leading, 17)
                        .padding(.trailing, 12)
                        .padding(.vertical, 8)
                        .panel(edge: RacePalette.line)
                }
            }
        } else if card.value != nil {
            EmptyPanel(title: "No list yet", symbol: "antenna.radiowaves.left.and.right",
                       message: "Add your channels on the web dashboard and they show here.")
        } else if let problem = card.problem {
            EmptyPanel(title: "No list on this phone", symbol: "wifi.slash", message: problem)
        } else {
            ProgressView("Loading…").frame(maxWidth: .infinity)
        }
    }
}
