import Foundation
import UIKit

// What lets Save weekend finish on a weak signal: tries again, picks a large file up where it
// stopped, and keeps the screen awake while it runs.

/// Puts the file at `path` under /api/v1/ into `destination`, reporting how much of it has arrived.
/// Returns the server's tag for that version; a file still the same as `held` is copied from there.
typealias RaceDownload = (_ path: String, _ destination: URL, _ held: ResumingDownload.Held?,
                          _ progress: @escaping @Sendable (Double) -> Void) async throws -> String?

nonisolated enum Retry {
    static let waits: [Duration] = [.seconds(2), .seconds(5), .seconds(10)]

    /// Runs `work` until it succeeds. It gives up after the last wait, counting from the last
    /// time `reached` got further than before.
    static func run<T>(waits: [Duration] = waits, reached: () -> Int = { 0 },
                       isolation: isolated (any Actor)? = #isolation,
                       _ work: () async throws -> T) async throws -> T {
        var failures = 0
        var best = reached()
        while true {
            do {
                return try await work()
            } catch {
                // What the server says it doesn't have won't appear by asking again.
                if let code = (error as? URLError)?.code, code == .cancelled || code == .fileDoesNotExist { throw error }
                if error is CancellationError { throw error }
                let now = reached()
                if now > best {
                    best = now
                    failures = 0
                }
                guard failures < waits.count else { throw error }
                try await Task.sleep(for: waits[failures])
                failures += 1
            }
        }
    }
}

/// A download that keeps what arrived and asks only for the rest next time. A server without
/// Range support sends the whole file again, which also works. No limit on the total time.
nonisolated enum ResumingDownload {
    /// A copy already on the phone, and the tag the server gave it.
    struct Held {
        let tag: String
        let file: URL
    }

    static func part(_ destination: URL) -> URL { destination.appendingPathExtension("part") }
    /// What identifies the version the part came from.
    static func validator(_ destination: URL) -> URL { destination.appendingPathExtension("validator") }

    static func size(_ file: URL) -> Int {
        (try? FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int) ?? 0
    }

    /// Every file goes through one session, so a save reuses its connections.
    @discardableResult
    static func run(_ url: URL, to destination: URL, unless known: Held? = nil,
                    session: URLSession = RaceServer.downloads,
                    progress: @escaping @Sendable (Double) -> Void = { _ in }) async throws -> String? {
        var request = URLRequest(url: url)
        // Silence for this long ends a try; a slow transfer can take as long as it needs.
        request.timeoutInterval = 60
        request.cachePolicy = .reloadIgnoringLocalCacheData
        // A compressed body would make the byte positions meaningless.
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let part = part(destination)
        var held = size(part)
        if held > 0, let version = try? String(contentsOf: validator(destination), encoding: .utf8) {
            request.setValue("bytes=\(held)-", forHTTPHeaderField: "Range")
            request.setValue(version, forHTTPHeaderField: "If-Range")
        } else {
            held = 0
            // A half-arrived file is finished first; only a fresh request can be answered 304.
            if let known { request.setValue(known.tag, forHTTPHeaderField: "If-None-Match") }
        }

        let receiver = Receiver(destination: destination, held: held, known: held == 0 ? known : nil,
                                progress: progress)
        let task = session.dataTask(with: request)
        task.delegate = receiver
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                receiver.done = continuation
                task.resume()
            }
        } onCancel: {
            task.cancel()
        }
    }

    /// The session calls these one at a time.
    private final class Receiver: NSObject, URLSessionDataDelegate, @unchecked Sendable {
        var done: CheckedContinuation<String?, Error>?
        private let destination: URL
        private let held: Int
        private let known: Held?
        private var unchanged = false
        private var tag: String?
        private let progress: @Sendable (Double) -> Void
        private var file: FileHandle?
        private var written = 0
        private var total: Int?
        private var problem: Error?

        init(destination: URL, held: Int, known: Held?, progress: @escaping @Sendable (Double) -> Void) {
            self.destination = destination
            self.held = held
            self.known = known
            self.progress = progress
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            do {
                try open(response as? HTTPURLResponse)
                completionHandler(.allow)
            } catch {
                problem = error
                completionHandler(.cancel)
            }
        }

        private func open(_ response: HTTPURLResponse?) throws {
            let files = FileManager.default
            let part = ResumingDownload.part(destination)
            let version = ResumingDownload.validator(destination)
            // A weak ETag can't say the bytes are the same.
            tag = response?.value(forHTTPHeaderField: "ETag").flatMap { $0.hasPrefix("W/") ? nil : $0 }
            switch response?.statusCode ?? 0 {
            case 304 where known != nil:
                unchanged = true
                return
            case 206:
                // "bytes 100-199/200"
                let range = response?.value(forHTTPHeaderField: "Content-Range")?
                    .split(whereSeparator: { " -/".contains($0) }) ?? []
                guard range.count == 4, Int(range[1]) == held else {
                    try? files.removeItem(at: part)
                    throw URLError(.cannotParseResponse)
                }
                written = held
                total = Int(range[3])
            case 200:
                // The first try, a changed file, or a server that ignores Range.
                try? files.removeItem(at: version)
                try Data().write(to: part)
                written = 0
                total = response.map { Int($0.expectedContentLength) }.flatMap { $0 > 0 ? $0 : nil }
                if let mark = tag ?? response?.value(forHTTPHeaderField: "Last-Modified") {
                    try Data(mark.utf8).write(to: version)
                }
            case 416:
                try? files.removeItem(at: part)
                throw URLError(.cannotParseResponse)
            case 400..<500:
                throw URLError(.fileDoesNotExist)
            default:
                throw URLError(.badServerResponse)
            }
            file = try FileHandle(forWritingTo: part)
            try file?.seekToEnd()
        }

        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            do {
                try file?.write(contentsOf: data)
                written += data.count
                if let total { progress(min(1, Double(written) / Double(total))) }
            } catch {
                problem = error
                dataTask.cancel()
            }
        }

        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            try? file?.close()
            let result = Result {
                if let problem { throw problem }
                if let error { throw error }
                let files = FileManager.default
                if unchanged, let known {
                    // The held copy may be the one at the destination already.
                    if known.file != destination {
                        try? files.removeItem(at: destination)
                        try files.copyItem(at: known.file, to: destination)
                    }
                    return Optional(known.tag)
                }
                let part = ResumingDownload.part(destination)
                if let total, written != total {
                    if written > total { try? files.removeItem(at: part) }
                    throw URLError(.networkConnectionLost)
                }
                try? files.removeItem(at: destination)
                try files.moveItem(at: part, to: destination)
                try? files.removeItem(at: ResumingDownload.validator(destination))
                return tag
            }
            done?.resume(with: result)
            done = nil
        }
    }
}

extension RaceServer {
    /// A save's small requests: tried again, with no limit on how long a slow one takes.
    func persistentFetch(_ path: String) async throws -> (Data, Int) {
        try await Retry.run {
            let (data, status) = try await fetch(path, download: true)
            if status >= 500 { throw URLError(.badServerResponse) }
            return (data, status)
        }
    }

    func persistentDownload(_ path: String, to destination: URL, unless held: ResumingDownload.Held? = nil,
                            progress: @escaping @Sendable (Double) -> Void) async throws -> String? {
        let url = base.appending(path: "api/v1/" + path)
        return try await Retry.run(reached: { ResumingDownload.size(ResumingDownload.part(destination)) }) {
            try await ResumingDownload.run(url, to: destination, unless: held, progress: progress)
        }
    }
}

/// The screen stays on while anything holds it, so one holder letting go can't cancel another.
@MainActor
enum StayAwake {
    private static var holders: Set<String> = []

    static func set(_ held: Bool, for holder: String) {
        if held { holders.insert(holder) } else { holders.remove(holder) }
        UIApplication.shared.isIdleTimerDisabled = !holders.isEmpty
    }
}

/// Holds the screen on, and asks for a little time if the app is left, while a save runs.
@MainActor
final class SaveAwake {
    private let background = BackgroundTime()
    private let holder = UUID().uuidString

    init() {
        StayAwake.set(true, for: holder)
        background.begin("save")
    }

    func end() {
        StayAwake.set(false, for: holder)
        background.end()
    }
}

/// A little time to finish if the app is left, given back when iOS says it has run out.
@MainActor
final class BackgroundTime {
    private var task = UIBackgroundTaskIdentifier.invalid

    /// Does nothing while time is already held.
    func begin(_ name: String) {
        guard task == .invalid else { return }
        task = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in
            self?.end()
        }
    }

    func end() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }
}
