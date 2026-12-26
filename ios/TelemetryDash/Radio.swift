import AVFoundation
import MediaPlayer
import UIKit

// IMSA Radio, kept playing on a weak signal. Playing with the screen locked also needs the
// app's Background Modes > Audio capability.

/// One connection to the stream.
@MainActor
protocol RadioLink: AnyObject {
    var state: RadioLinkState { get }
    func close()
}

enum RadioLinkState {
    /// Buffering, or not started yet.
    case waiting
    case playing
    /// Failed, or the stream ended.
    case lost
}

@MainActor
@Observable
final class Radio {
    enum Phase: Equatable {
        case stopped, connecting, playing
        /// Seconds until the next try.
        case waitingToRetry(Int)
        /// Paused from here, the Lock Screen or Control Center.
        case paused
        case headphonesRemoved
        /// A call or another sound took over; iOS says whether to come back.
        case interrupted
    }

    private(set) var phase = Phase.stopped
    /// Tries since the stream last held; also how long to wait before the next.
    private(set) var attempts = 0
    @ObservationIgnored private var stream: URL?
    @ObservationIgnored private var link: (any RadioLink)?
    @ObservationIgnored private var quiet = 0
    @ObservationIgnored private var steady = 0
    @ObservationIgnored private var clock: Task<Void, Never>?
    @ObservationIgnored private let open: @MainActor (URL) -> (any RadioLink)?
    /// Off in tests, which call `tick` themselves and leave the phone's audio alone.
    @ObservationIgnored private let live: Bool
    @ObservationIgnored private var observing = false
    @ObservationIgnored private let background = BackgroundTime()
    /// Whether background time has been asked for and not given back.
    @ObservationIgnored private(set) var holdingTime = false

    init(live: Bool = true, open: @escaping @MainActor (URL) -> (any RadioLink)? = { StreamLink($0) }) {
        self.live = live
        self.open = open
    }

    /// Whether the listener wants sound: the button offers Pause, and a lost stream is retried.
    var isOn: Bool {
        switch phase {
        case .connecting, .playing, .waitingToRetry: true
        case .stopped, .paused, .headphonesRemoved, .interrupted: false
        }
    }

    /// A line under the button: why there is no sound, or whether there's racing to hear.
    /// `sessionOn` is nil when the phone can't tell.
    func note(sessionOn: Bool?) -> String? {
        switch phase {
        case .connecting: attempts == 0 ? "Connecting…" : "Reconnecting…"
        case .waitingToRetry: "Reconnecting…"
        case .headphonesRemoved: "Paused. Headphones disconnected."
        case .interrupted: "Paused by a call or another sound."
        case .playing: sessionOn.map { $0 ? "Live commentary" : "No session on now" }
        case .stopped, .paused: nil
        }
    }

    /// Always a new connection, so it starts at the live point.
    func play(_ url: URL) {
        stream = url
        attempts = 0
        if live {
            observe()
            startClock()
        }
        connect()
    }

    func pause() {
        guard phase != .stopped else { return }
        halt(.paused)
    }

    /// Lets go of the stream and the Lock Screen. Nothing reconnects after this.
    func stop() {
        guard phase != .stopped else { return }
        halt(.stopped)
        stream = nil
        if live { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }

    /// Play: starts again after a pause, or tries at once while no sound is coming.
    func resume() {
        guard let stream else { return }
        if isOn { retryNow() } else { play(stream) }
    }

    /// Back on screen, or Play pressed: don't sit out a stall or the rest of a long wait.
    func retryNow() {
        switch phase {
        case .waitingToRetry: break
        // A stream can take several seconds to start, so a young attempt is left to it.
        case .connecting where quiet < 10: return
        case .connecting, .playing:
            guard quiet > 0, link?.state != .playing else { return }
        case .stopped, .paused, .headphonesRemoved, .interrupted: return
        }
        attempts = 1
        connect()
    }

    func interrupted() {
        if isOn { halt(.interrupted) }
    }

    func interruptionEnded(shouldResume: Bool) {
        if phase == .interrupted, shouldResume { resume() }
    }

    func headphonesRemoved() {
        if isOn || phase == .interrupted { halt(.headphonesRemoved) }
    }

    /// Called once a second while there is something to watch.
    func tick() {
        switch phase {
        case .connecting, .playing:
            let state = link?.state ?? .lost
            if state == .playing {
                quiet = 0
                steady += 1
                // Only a stream that holds for a while earns short waits again.
                if steady >= 30 { attempts = 0 }
                releaseBackgroundTime()
                if phase != .playing {
                    phase = .playing
                    publish()
                }
                return
            }
            steady = 0
            quiet += 1
            // From the first silent second: a locked phone is soon suspended without it.
            if quiet == 1 { holdBackgroundTime() }
            // A new connection gets longer than a stall, which often clears by itself.
            if state == .lost || quiet > (phase == .connecting ? 20 : 12) { lost() }
        case .waitingToRetry(let seconds):
            if seconds > 1 { phase = .waitingToRetry(seconds - 1) } else { connect() }
        case .stopped, .paused, .headphonesRemoved, .interrupted:
            break
        }
    }

    static func delay(after attempts: Int) -> Int {
        [1, 2, 4, 8, 15, 30][min(attempts, 5)]
    }

    private func connect() {
        guard let stream else { return }
        link?.close()
        link = nil
        quiet = 0
        steady = 0
        phase = .connecting
        if live {
            // Refused while a call is on, which is just another lost try.
            do {
                try AVAudioSession.sharedInstance().setCategory(.playback)
                try AVAudioSession.sharedInstance().setActive(true)
            } catch {
                return lost()
            }
        }
        link = open(stream)
        publish()
    }

    private func lost() {
        link?.close()
        link = nil
        phase = .waitingToRetry(Self.delay(after: attempts))
        attempts += 1
        holdBackgroundTime()
        publish()
    }

    private func halt(_ next: Phase) {
        link?.close()
        link = nil
        attempts = 0
        phase = next
        releaseBackgroundTime()
        publish()
        if next == .stopped {
            clock?.cancel()
            clock = nil
        }
    }

    private func startClock() {
        guard clock == nil else { return }
        clock = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if !Task.isCancelled { self?.tick() }
            }
        }
    }

    /// With the screen locked and no sound, iOS would suspend the app before the next try.
    private func holdBackgroundTime() {
        holdingTime = true
        if live { background.begin("radio") }
    }

    private func releaseBackgroundTime() {
        holdingTime = false
        background.end()
    }

    // MARK: - Lock Screen, Control Center and the system's events

    private func publish() {
        guard live else { return }
        let commands = MPRemoteCommandCenter.shared()
        for command in [commands.playCommand, commands.pauseCommand, commands.togglePlayPauseCommand] {
            command.isEnabled = phase != .stopped
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = phase == .stopped ? nil : [
            MPMediaItemPropertyTitle: "IMSA Radio",
            MPNowPlayingInfoPropertyIsLiveStream: true,
            // While reconnecting too, so the button there still pauses.
            MPNowPlayingInfoPropertyPlaybackRate: isOn ? 1.0 : 0.0
        ]
    }

    /// Set up on the first play and kept; `stop` leaves them with nothing to act on.
    private func observe() {
        guard !observing else { return }
        observing = true
        let commands = MPRemoteCommandCenter.shared()
        func on(_ command: MPRemoteCommand, _ action: @escaping @MainActor @Sendable (Radio) -> Void) {
            // The system may call this off the main thread.
            command.addTarget { @Sendable [weak self] _ in
                Task { @MainActor in
                    if let self { action(self) }
                }
                return .success
            }
        }
        on(commands.playCommand) { $0.resume() }
        on(commands.pauseCommand) { $0.pause() }
        on(commands.togglePlayPauseCommand) { $0.isOn ? $0.pause() : $0.resume() }

        let center = NotificationCenter.default
        _ = center.addObserver(forName: AVAudioSession.didBecomeInactiveNotification, object: nil,
                               queue: .main) { @Sendable [weak self] note in
            let context = note.userInfo?[AVAudioSession.deactivationContextKey] as? AVAudioSession.DeactivationContext
            // Our own `stop` also deactivates; only the system's doing is an interruption.
            guard context?.source == .system else { return }
            MainActor.assumeIsolated { self?.interrupted() }
        }
        _ = center.addObserver(forName: AVAudioSession.resumptionRecommendationNotification, object: nil,
                               queue: .main) { @Sendable [weak self] note in
            let context = note.userInfo?[AVAudioSession.resumptionContextKey] as? AVAudioSession.ResumptionContext
            let resume = context?.recommendation == .shouldResume
            MainActor.assumeIsolated { self?.interruptionEnded(shouldResume: resume) }
        }
        _ = center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil,
                               queue: .main) { @Sendable [weak self] note in
            let reason = (note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt)
                .flatMap(AVAudioSession.RouteChangeReason.init)
            guard reason == .oldDeviceUnavailable else { return }
            MainActor.assumeIsolated { self?.headphonesRemoved() }
        }
        _ = center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil,
                               queue: .main) { @Sendable [weak self] _ in
            MainActor.assumeIsolated {
                if self?.isOn == true { self?.connect() }
            }
        }
    }
}

/// The real connection: one AVPlayer, thrown away on every reconnect.
@MainActor
final class StreamLink: RadioLink {
    private let player: AVPlayer
    private var ended = false
    private var observer: (any NSObjectProtocol)?

    init(_ url: URL) {
        player = AVPlayer(url: url)
        observer = NotificationCenter.default.addObserver(
            forName: AVPlayerItem.didPlayToEndTimeNotification, object: player.currentItem,
            queue: .main) { @Sendable [weak self] _ in
                MainActor.assumeIsolated { self?.ended = true }
            }
        player.play()
    }

    var state: RadioLinkState {
        if ended || player.currentItem?.status == .failed { return .lost }
        return player.timeControlStatus == .playing ? .playing : .waiting
    }

    func close() {
        player.pause()
        if let observer { NotificationCenter.default.removeObserver(observer) }
        observer = nil
    }
}
