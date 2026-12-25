import AVFoundation
import AudioToolbox
import SwiftUI
import UIKit

/// Rings once for each red flag. No reading (lost, old or unknown) isn't a cleared flag, and a
/// red still out after a break may be a second one, which only the server's flag history can say.
struct RedFlagWatch {
    struct Reading: Equatable {
        var red: Bool
        /// The session, and when the server last heard this flag by its clock, in epoch
        /// milliseconds. Empty and zero for NASCAR, which has no history to ask.
        var session = ""
        var heard = 0.0
    }
    /// The red flag last known to be out; nil once another flag is seen.
    private var red: Reading?
    private var latest: Reading?
    private var lapsed = false
    /// A break in the readings during a red, not yet settled by the history.
    private(set) var unsure = false

    /// A red flag already out when the screen opens has been seen.
    init(_ reading: Reading?) {
        if reading?.red == true { red = reading }
    }

    mutating func saw(_ reading: Reading?) -> Bool {
        guard let reading else {
            lapsed = true
            return false
        }
        defer { lapsed = false }
        guard reading.red else {
            red = nil
            unsure = false
            return false
        }
        latest = reading
        guard let held = red, held.session == reading.session else {
            red = reading
            unsure = false
            return true
        }
        // The server asks IMSA at least each minute, so a longer step is a break too.
        if !reading.session.isEmpty, lapsed || reading.heard - held.heard > 90_000 { unsure = true }
        if !unsure { red = reading }
        return false
    }

    /// True if the server saw another flag since the red last known here: the one out now is new.
    /// A server that restarted or lost its history saw none, so the same red stays quiet.
    mutating func confirm(_ history: FlagHistory) -> Bool {
        guard unsure, let held = red, let latest, let session = history.live,
              "\(session.event) · \(session.session)" == latest.session,
              session.periods.last?.flag == "red" else { return false }
        red = latest
        unsure = false
        return session.periods.contains { $0.flag != "red" && ($0.to ?? .infinity) > held.heard }
    }
}

extension RaceStore {
    /// The last time the server answered about the sport on screen.
    var overnightAnswered: Date? {
        if series == .imsa { return liveChecked }
        guard let timing = nascarTiming[series], timing.problem == nil, timing.cached != true else { return nil }
        return timing.checked
    }

    /// A session that hasn't finished is on screen, so a red flag could come.
    var overnightSession: Bool {
        if series == .imsa { return live?.live.map { !$0.isFinished } ?? false }
        return nascarTiming[series]?.status.map { !$0.final } ?? false
    }

    /// The red flag as the alarm follows it, or nil if nothing recent enough can say.
    func redReading(at now: Date) -> RedFlagWatch.Reading? {
        guard let red = redFlag(at: now) else { return nil }
        guard series == .imsa, let session = live?.live else { return .init(red: red) }
        return .init(red: red, session: "\(session.event) · \(session.session)",
                     heard: session.flagHeardAt ?? live?.now ?? 0)
    }

    /// The flags the server saw in this IMSA session, or nil if it can't be asked.
    func flagHistory() async -> FlagHistory? {
        guard let server, let answer = try? await server.fetch("series/weathertech/flags"), answer.1 == 200 else {
            return nil
        }
        return try? JSONDecoder().decode(FlagHistory.self, from: answer.0)
    }

    /// Whether a red flag is out, or nil if nothing recent enough can say.
    func redFlag(at now: Date) -> Bool? {
        guard let answered = overnightAnswered, now.timeIntervalSince(answered) < 30 else { return nil }
        if series == .imsa {
            // No session, as from a server just restarted, is not a cleared flag.
            guard let session = live?.live else { return nil }
            if session.isFinished { return false }
            let flag = TowerFlag(session.flag)
            guard flag != TowerFlag.none else { return nil }
            // The server asks IMSA each minute at least, so longer unheard means IMSA is out of reach.
            if let heard = session.heard, now.timeIntervalSince(heard) > 150 { return nil }
            // The leaderboard can lag behind a change of flag, so the flag and clock file counts too.
            let unchanged = now.timeIntervalSince(max(session.updated, session.changed ?? session.updated))
            // IMSA's file can stand still under a red. An older server can't say it still hears it.
            if flag == .red { return session.heard == nil && unchanged > 600 ? nil : true }
            // Under any other flag cars keep crossing the line or the clock runs, so a still feed is an old one.
            return unchanged > 180 ? nil : false
        }
        guard let timing = nascarTiming[series], timing.feedAge + now.timeIntervalSince(timing.checked) < 90 else {
            return nil
        }
        return timing.status.map { $0.flag == "red" && !$0.final }
    }
}

/// Turns the screen down and back. The level to go back to is also kept on disk, so a copy of
/// the app that was closed while dimmed puts it back the next time it opens.
@MainActor
enum ScreenDim {
    private static let key = "brightnessBeforeOvernight"

    private static var screen: UIScreen? {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.screen }.first
    }

    static func set(_ level: CGFloat) {
        guard let screen else { return }
        if UserDefaults.standard.object(forKey: key) == nil {
            UserDefaults.standard.set(Double(screen.brightness), forKey: key)
        }
        screen.brightness = level
        StayAwake.set(true, for: key)
    }

    static func restore() {
        StayAwake.set(false, for: key)
        guard let screen, let level = UserDefaults.standard.object(forKey: key) as? Double else { return }
        screen.brightness = level
        UserDefaults.standard.removeObject(forKey: key)
    }
}

/// A two-tone siren made here, played as media so the ring/silent switch doesn't mute it.
@MainActor
final class Alarm {
    private var player: AVAudioPlayer?
    private var beats = 0

    var isRinging: Bool { player != nil }

    func start() {
        guard player == nil else { return }
        player = try? AVAudioPlayer(data: Self.siren)
        player?.numberOfLoops = -1
        beats = 0
        keepRinging()
    }

    /// Called each second while ringing: a call or another sound may have stopped it.
    func keepRinging() {
        guard let player else { return }
        if !player.isPlaying {
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            try? AVAudioSession.sharedInstance().setActive(true)
            player.play()
        }
        if beats % 2 == 0 { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
        beats += 1
    }

    func stop(keepSession: Bool) {
        guard player != nil else { return }
        player?.stop()
        player = nil
        if !keepSession {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    /// One second of 16-bit mono WAV, alternating two pitches four times.
    static let siren: Data = {
        let rate = 22_050
        var samples = Data(capacity: rate * 2)
        for index in 0..<rate {
            let pitch: Double = (index * 4 / rate) % 2 == 0 ? 880 : 1320
            let wave = sin(2 * .pi * pitch * Double(index) / Double(rate))
            // Squared off, which sounds much louder than a pure tone.
            let value = Int16(max(-1, min(1, wave * 4)) * 30_000)
            withUnsafeBytes(of: value.littleEndian) { samples.append(contentsOf: $0) }
        }
        var file = Data("RIFF".utf8)
        func add(_ value: UInt32) { withUnsafeBytes(of: value.littleEndian) { file.append(contentsOf: $0) } }
        func add(_ value: UInt16) { withUnsafeBytes(of: value.littleEndian) { file.append(contentsOf: $0) } }
        add(UInt32(36 + samples.count))
        file.append(contentsOf: "WAVEfmt ".utf8)
        add(UInt32(16)); add(UInt16(1)); add(UInt16(1)); add(UInt32(rate)); add(UInt32(rate * 2))
        add(UInt16(2)); add(UInt16(16))
        file.append(contentsOf: "data".utf8)
        add(UInt32(samples.count))
        file.append(samples)
        return file
    }()
}

/// A dim screen to leave on overnight, which rings for a red flag.
struct OvernightScreen: View {
    let store: RaceStore
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dismiss) private var dismiss
    @State private var alarm = Alarm()
    @State private var watch = RedFlagWatch(nil)
    /// What the ringing is for; nil while quiet.
    @State private var ringing: String?
    @State private var now = Date.now
    @State private var opened = Date.now
    @State private var warnings: [String] = []
    @State private var flashing = false

    private static let dimmed: CGFloat = 0.12
    private static let ink = Color(red: 0.85, green: 0.62, blue: 0.45)

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let ringing { alarmFace(ringing) } else { quietFace }
        }
        .foregroundStyle(Self.ink)
        .preferredColorScheme(.dark)
        .persistentSystemOverlays(.hidden)
        .onAppear {
            watch = RedFlagWatch(store.redReading(at: .now))
            opened = .now
            ScreenDim.set(Self.dimmed)
            UIDevice.current.isBatteryMonitoringEnabled = true
        }
        .onDisappear { leave() }
        .onChange(of: scenePhase) {
            if scenePhase == .active {
                ScreenDim.set(ringing == nil ? Self.dimmed : 1)
            } else {
                ScreenDim.restore()
                // The side button silences it, as with an alarm clock.
                if scenePhase == .background { quiet() }
            }
        }
        .onChange(of: store.series) { watch = RedFlagWatch(store.redReading(at: .now)) }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willTerminateNotification)) { _ in
            ScreenDim.restore()
        }
        // Asked every ten seconds whatever the other screens are doing. These loops outlive the
        // view value that started them, so they ask iOS, not `scenePhase`, whether it is on screen.
        .task {
            while !Task.isCancelled {
                if UIApplication.shared.applicationState != .background {
                    if store.series == .imsa { await store.pollLive() } else { await store.loadNascarTiming(store.series) }
                    await checkRed()
                }
                try? await Task.sleep(for: .seconds(10))
            }
        }
        .task {
            while !Task.isCancelled {
                tick()
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    private func tick() {
        now = .now
        let state = UIApplication.shared.applicationState
        guard state != .background else { return }
        if watch.saw(store.redReading(at: now)) { ring("Red flag") }
        if ringing != nil { alarm.keepRinging() }
        flashing.toggle()
        var found: [String] = []
        if UIDevice.current.batteryState == .unplugged { found.append("Not charging. Plug the phone in.") }
        let session = AVAudioSession.sharedInstance()
        if session.outputVolume < 0.6 {
            found.append("Volume is at \(Int(session.outputVolume * 100))%. Turn it up with the side buttons.")
        }
        if let output = session.currentRoute.outputs.first, output.portType != .builtInSpeaker {
            found.append("Sound goes to \(output.portName), not the phone's speaker.")
        }
        warnings = found
    }

    /// Right after a poll: a red still out after a break is checked against the flag history.
    private func checkRed() async {
        if watch.saw(store.redReading(at: .now)) { ring("Red flag") }
        guard watch.unsure, let history = await store.flagHistory() else { return }
        if watch.confirm(history) { ring("Red flag") }
    }

    private func ring(_ reason: String) {
        ringing = "\(reason) · \(Date.now.formatted(date: .omitted, time: .shortened))"
        if UIApplication.shared.applicationState == .active { ScreenDim.set(1) }
        alarm.start()
    }

    private func quiet() {
        guard ringing != nil else { return }
        ringing = nil
        alarm.stop(keepSession: store.radio.isOn)
        if scenePhase == .active { ScreenDim.set(Self.dimmed) }
    }

    private func leave() {
        alarm.stop(keepSession: store.radio.isOn)
        ScreenDim.restore()
        UIDevice.current.isBatteryMonitoringEnabled = false
    }

    private func alarmFace(_ reason: String) -> some View {
        VStack(spacing: 24) {
            Spacer()
            Image(systemName: "flag.fill").font(.system(size: 90))
            Text(reason)
                .font(.system(size: 44, weight: .black).width(.condensed))
                .multilineTextAlignment(.center)
            Spacer()
            Button(action: quiet) {
                Text("Stop alarm")
                    .font(.tower(.title, .black))
                    .frame(maxWidth: .infinity, minHeight: 96)
                    .foregroundStyle(.black)
                    .background(.white, in: .rect(cornerRadius: 12))
            }
            .buttonStyle(.plain)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
        .foregroundStyle(.white)
        .background((flashing ? Color(red: 0.8, green: 0, blue: 0.13) : .black).ignoresSafeArea())
    }

    private var quietFace: some View {
        let snapshot = RaceSnapshot(store)
        let answered = store.overnightAnswered
        let lost = store.server == nil || answered.map { now.timeIntervalSince($0) > 30 } ?? true
        let connecting = store.server != nil && lost && now.timeIntervalSince(opened) < 15
        // The app's own rules for old timing.
        let old = snapshot.map { !$0.finished && ($0.stale || now.timeIntervalSince($0.asOf) > 90) } ?? false
        let red = store.redFlag(at: now)
        let unknown = !lost && store.overnightSession && red == nil
        return ScrollView {
            VStack(spacing: 14) {
                HStack {
                    Text("Overnight").font(.tower(.headline, .bold))
                    Spacer()
                    Button("Exit", systemImage: "xmark") { dismiss() }
                        .frame(minWidth: 44, minHeight: 44)
                }
                Text(now.formatted(date: .omitted, time: .shortened))
                    .font(.system(size: 64, weight: .thin))
                    .monospacedDigit()
                if connecting {
                    Text("Connecting…")
                } else if lost {
                    VStack(spacing: 4) {
                        Label("LOST THE SERVER", systemImage: "wifi.slash").font(.tower(.title2, .black))
                        Text("A red flag would not wake you."
                             + (answered.map { " Last answer \(Stamp.age($0, now: now))." } ?? ""))
                            .font(.footnote)
                    }
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
                    .accessibilityElement(children: .combine)
                } else if unknown {
                    VStack(spacing: 4) {
                        Label("FLAG UNKNOWN", systemImage: "questionmark.circle.fill").font(.tower(.title2, .black))
                        Text("A red flag would not wake you. No recent word on the flag.")
                            .font(.footnote)
                    }
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
                    .accessibilityElement(children: .combine)
                }
                if let snapshot {
                    // A red the server still hears is current however long the timing has stood.
                    let faded = lost || unknown || (old && red != true)
                    Text(snapshot.series + " · " + snapshot.event)
                        .font(.footnote)
                        .multilineTextAlignment(.center)
                    Text((faded ? "Last: \(snapshot.flagText)" : snapshot.flagText).uppercased())
                        .font(.system(size: 40, weight: .black).width(.condensed))
                        .foregroundStyle(faded ? Color.gray : snapshot.flag == .none ? Self.ink
                                         : snapshot.flag.color.opacity(0.8))
                        .multilineTextAlignment(.center)
                    if let left = snapshot.left {
                        Text(left).font(.tower(.title, .bold)).monospacedDigit()
                            .foregroundStyle(faded ? Color.gray : Self.ink)
                    }
                    ForEach(snapshot.cars.prefix(5), id: \.number) { car in
                        Text(["#\(car.number)", car.place, car.gap].filter { !$0.isEmpty }.joined(separator: "  "))
                            .font(.tower(.title3, .semibold))
                            .monospacedDigit()
                            .foregroundStyle(faded ? Color.gray : Self.ink)
                    }
                    Text(old ? "Timing is old. Updated \(Stamp.age(snapshot.asOf, now: now))."
                         : snapshot.age(at: now, old: false))
                        .font(.footnote.weight(old ? .bold : .regular))
                } else if !lost {
                    Text("Nothing on track")
                }
                ForEach(warnings, id: \.self) { warning in
                    Label(warning, systemImage: "exclamationmark.triangle.fill")
                        .font(.footnote.bold())
                        .multilineTextAlignment(.center)
                }
                Button("Test alarm", systemImage: "bell.and.waves.left.and.right") { ring("Test alarm") }
                    .font(.tower(.headline, .bold))
                    .buttonStyle(.bordered)
                    .tint(Self.ink)
                    .controlSize(.large)
                Text("The loud alarm works only while this screen is open. If the app is closed or the phone "
                     + "is locked, only ntfy can alert you. Keep it on power with a signal.")
                    .font(.caption)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Self.ink.opacity(0.75))
            }
            .padding(20)
            .frame(maxWidth: .infinity)
        }
    }
}

private extension RaceSnapshot.Flag {
    var color: Color {
        switch self {
        case .green: TowerFlag.green.fill
        case .yellow: TowerFlag.yellow.fill
        case .red: TowerFlag.red.fill
        case .white, .checkered, .none: .white
        }
    }
}
