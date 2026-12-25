import Charts
import SwiftUI

// Lap times side by side, from the server's lap-by-lap view.

struct LapsCard: Codable {
    struct Car: Codable {
        let position: Int
        let carNumber, firstName, lastName: String
        /// Index 0 is lap 1; nil where there is no real time.
        let laps: [Double?]
    }
    let atLap: Int
    /// The flag each lap ran under, index 0 is lap 1.
    let lapFlags: [String]
    let cars: [Car]

    /// Laps this much slower than the car's median are pit, traffic or incident laps.
    static let slowFactor = 1.07

    /// The web's Compare rule: green laps that followed a green lap, without the slow ones.
    func clean(_ car: Car) -> [Double?] {
        let green = car.laps.enumerated().map { index, time -> Double? in
            guard index > 0, index < lapFlags.count, lapFlags[index] == "green", lapFlags[index - 1] == "green"
            else { return nil }
            return time
        }
        let times = green.compactMap { $0 }.sorted()
        let median = times.isEmpty ? 0 : times[times.count / 2]
        return green.map { time in time.flatMap { $0 <= median * Self.slowFactor ? $0 : nil } }
    }

    /// The first lap of the window; zero laps means all of them.
    func first(of window: Int) -> Int { window > 0 ? max(1, atLap - window + 1) : 1 }

    /// Caution stretches inside the window, to shade.
    func cautions(from: Int) -> [ClosedRange<Int>] {
        var out: [ClosedRange<Int>] = []
        for lap in from...max(from, atLap) where lap <= lapFlags.count && lapFlags[lap - 1] != "green" {
            if let last = out.last, last.upperBound == lap - 1 {
                out[out.count - 1] = last.lowerBound...lap
            } else {
                out.append(lap...lap)
            }
        }
        return out
    }

    struct Point: Identifiable {
        let car: String
        /// Changes at every break, so the line doesn't bridge it.
        let run: String
        let lap: Int
        let time: Double
        var id: String { "\(car)/\(lap)" }
    }

    func points(_ car: Car, from: Int) -> [Point] {
        var run = 0
        var last = 0
        return clean(car).enumerated().compactMap { index, time in
            let lap = index + 1
            guard lap >= from, lap <= atLap, let time else { return nil }
            if lap != last + 1 { run += 1 }
            last = lap
            return Point(car: car.carNumber, run: "\(car.carNumber)/\(run)", lap: lap, time: time)
        }
    }

    static func lapTime(_ seconds: Double) -> String {
        guard seconds > 99.999 else { return String(format: "%.3fs", seconds) }
        let rounded = (seconds * 1000).rounded() / 1000
        return String(format: "%d:%06.3f", Int(rounded) / 60, rounded.truncatingRemainder(dividingBy: 60))
    }
}

struct HeadToHeadScreen: View {
    let store: RaceStore
    /// Car numbers by color slot, a driver keeping its color while picked; nil until one is changed.
    @State private var picked: [String?]?
    @State private var window = 20
    @Environment(\.colorScheme) private var colorScheme

    /// The web's chart colors, in slot order.
    private var colors: [Color] {
        let light: [UInt] = [0x2F7FE0, 0xE5484D, 0xF2B33D, 0x30A46C, 0x8E4EC6, 0x12A5B8]
        let dark: [UInt] = [0x2F7FE0, 0xE5484D, 0x12A5B8, 0xC48420, 0x8E4EC6, 0x30A46C]
        return (colorScheme == .dark ? dark : light).map { hex in
            Color(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255)
        }
    }

    var body: some View {
        RaceCardScreen(store: store, title: "Head to head", endpoint: "laps", every: 30) {
            EmptyView()
        } content: { (card: LapsCard, stale) in
            let slots = slots(card)
            let chosen: [(slot: Int, car: LapsCard.Car)] = slots.enumerated().compactMap { slot, number in
                card.cars.first { $0.carNumber == number }.map { (slot, $0) }
            }
            if card.cars.isEmpty {
                NoteLine("No laps yet.")
            } else {
                Picker("Laps shown", selection: $window) {
                    Text("Last 20").tag(20)
                    Text("Last 50").tag(50)
                    Text("All laps").tag(0)
                }
                .pickerStyle(.segmented)
                adder(card, slots: slots, chosen: chosen.count)
                chart(card, chosen)
                ForEach(chosen, id: \.car.carNumber) { slot, car in
                    summary(card, slot: slot, car: car, slots: slots, stale: stale, removable: chosen.count > 1)
                }
                CardNotes(notes: ["Caution, pit, restart and laps 7% off the car's median are hidden. "
                                  + "Shaded bands are cautions; faster plots lower."])
            }
        }
    }

    private func slots(_ card: LapsCard) -> [String?] {
        picked ?? (0..<6).map { $0 < min(3, card.cars.count) ? card.cars[$0].carNumber : nil }
    }

    @ViewBuilder private func adder(_ card: LapsCard, slots: [String?], chosen: Int) -> some View {
        if let free = slots.firstIndex(of: nil) {
            Menu {
                ForEach(card.cars.filter { !slots.contains($0.carNumber) }, id: \.carNumber) { car in
                    Button("P\(car.position) · #\(car.carNumber) \(car.firstName) \(car.lastName)") {
                        var next = slots
                        next[free] = car.carNumber
                        picked = next
                    }
                }
            } label: {
                Label("Add a driver", systemImage: "plus").font(.tower(.headline, .bold)).frame(minHeight: 44)
            }
        } else {
            NoteLine("Up to \(chosen) drivers.")
        }
    }

    private func chart(_ card: LapsCard, _ chosen: [(slot: Int, car: LapsCard.Car)]) -> some View {
        let from = card.first(of: window)
        let series = chosen.map { (slot: $0.slot, points: card.points($0.car, from: from)) }
        let times = series.flatMap { $0.points.map(\.time) }
        let low = times.min() ?? 0
        let high = times.max() ?? 1
        let pad = max(0.2, high - low) * 0.08
        return Chart {
            ForEach(card.cautions(from: from), id: \.lowerBound) { band in
                RectangleMark(xStart: .value("Lap", Double(band.lowerBound) - 0.5),
                              xEnd: .value("Lap", Double(band.upperBound) + 0.5))
                    .foregroundStyle(TowerFlag.amber.opacity(0.2))
                    .accessibilityHidden(true)
            }
            ForEach(series, id: \.slot) { one in
                ForEach(one.points) { point in
                    LineMark(x: .value("Lap", Double(point.lap)), y: .value("Seconds", point.time),
                             series: .value("Run", point.run))
                        .foregroundStyle(colors[one.slot])
                        .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                        .accessibilityLabel("Car \(point.car), lap \(point.lap)")
                        .accessibilityValue(LapsCard.lapTime(point.time))
                }
            }
        }
        .chartXScale(domain: Double(from)...Double(max(from + 1, card.atLap)))
        .chartYScale(domain: (low - pad)...(high + pad))
        .chartXAxisLabel("Lap")
        .chartYAxisLabel("Seconds")
        .frame(height: 240)
        .padding(10)
        .background(RacePalette.panel, in: .rect(cornerRadius: 6))
        .overlay {
            if times.isEmpty { NoteLine("No green-flag laps in this stretch.").padding(12) }
        }
    }

    private func summary(_ card: LapsCard, slot: Int, car: LapsCard.Car, slots: [String?], stale: Bool,
                         removable: Bool) -> some View {
        let times = card.points(car, from: card.first(of: window)).map(\.time)
        let average = times.isEmpty ? "–" : LapsCard.lapTime(times.reduce(0, +) / Double(times.count))
        let best = times.min().map(LapsCard.lapTime) ?? "–"
        let last = car.laps.compactMap { $0 }.last.map(LapsCard.lapTime) ?? "–"
        let name = "\(car.firstName) \(car.lastName)"
        return HStack(spacing: 0) {
            DataRow(number: car.carNumber, name: name, value: average, caption: "avg", stale: stale,
                    spoken: "Car \(car.carNumber), \(name), average \(average), best \(best), last \(last), "
                        + "\(times.count) laps shown", store: store) {
                HStack(spacing: 5) {
                    Capsule().fill(colors[slot]).frame(width: 18, height: 4)
                    RowDetail("Best \(best) · Last \(last) · \(times.count) laps")
                }
            }
            if removable {
                Button("Remove \(name)", systemImage: "xmark.circle") {
                    var next = slots
                    next[slot] = nil
                    picked = next
                }
                .labelStyle(.iconOnly)
                .frame(minWidth: 44, minHeight: 44)
                .buttonStyle(.plain)
                .foregroundStyle(RacePalette.quiet)
            }
        }
    }
}
