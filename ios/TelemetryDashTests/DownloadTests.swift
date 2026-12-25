import Testing
import Foundation
@testable import TelemetryDash

/// Answers downloads from a script, and notes what was asked for.
private nonisolated final class Stub: URLProtocol, @unchecked Sendable {
    struct Answer {
        var status = 200
        var headers: [String: String] = [:]
        var body = ""
        /// Cuts the connection after the body.
        var drops = false
    }
    nonisolated(unsafe) static var answers: [Answer] = []
    nonisolated(unsafe) static var asked: [URLRequest] = []

    static var configuration: URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [Stub.self]
        return configuration
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        Self.asked.append(request)
        let answer = Self.answers.removeFirst()
        let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: "HTTP/1.1",
                                       // Without a type URLSession holds the first bytes back to guess one.
                                       headerFields: answer.headers.merging(["Content-Type": "application/pdf"]) { old, _ in old })!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(answer.body.utf8))
        if answer.drops {
            // Given a moment, or the failure can overtake the bytes before it.
            Thread.sleep(forTimeInterval: 0.2)
            client?.urlProtocol(self, didFailWithError: URLError(.networkConnectionLost))
        } else {
            client?.urlProtocolDidFinishLoading(self)
        }
    }
}

@Suite(.serialized) struct DownloadTests {
    private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    private let url = URL(string: "http://download.test/guide.pdf")!
    private var file: URL { folder.appending(path: "guide.pdf") }

    init() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        Stub.answers = []
        Stub.asked = []
    }

    private func get() async throws {
        try await ResumingDownload.run(url, to: file, session: URLSession(configuration: Stub.configuration))
    }

    private func text() throws -> String { try String(contentsOf: file, encoding: .utf8) }

    private func dropHalfway() async {
        Stub.answers = [.init(headers: ["ETag": "\"v1\"", "Content-Length": "10"], body: "01234", drops: true)]
        await #expect(throws: URLError.self) { try await get() }
        #expect(!FileManager.default.fileExists(atPath: file.path))
        #expect(ResumingDownload.size(ResumingDownload.part(file)) == 5)
    }

    @Test func aDroppedDownloadAsksOnlyForTheRest() async throws {
        await dropHalfway()
        Stub.answers = [.init(status: 206, headers: ["Content-Range": "bytes 5-9/10"], body: "56789")]
        try await get()
        #expect(try text() == "0123456789")
        #expect(Stub.asked.last?.value(forHTTPHeaderField: "Range") == "bytes=5-")
        #expect(Stub.asked.last?.value(forHTTPHeaderField: "If-Range") == "\"v1\"")
    }

    @Test func aServerWithoutRangeSendsItAllAgain() async throws {
        await dropHalfway()
        Stub.answers = [.init(body: "abcdefghij")]
        try await get()
        #expect(try text() == "abcdefghij")
    }

    @Test func aRefusedRangeStartsOver() async throws {
        await dropHalfway()
        Stub.answers = [.init(status: 416)]
        await #expect(throws: URLError.self) { try await get() }
        #expect(ResumingDownload.size(ResumingDownload.part(file)) == 0)
        Stub.answers = [.init(body: "new")]
        try await get()
        #expect(try text() == "new")
        #expect(Stub.asked.last?.value(forHTTPHeaderField: "Range") == nil)
    }

    @Test func triesAreCountedFromTheLastProgress() async throws {
        var tries = 0
        var reached = 0
        try await Retry.run(waits: [.zero, .zero], reached: { reached }) {
            tries += 1
            if tries < 6 {
                reached += tries % 2
                throw URLError(.timedOut)
            }
        }
        #expect(tries == 6)
        tries = 0
        await #expect(throws: URLError.self) {
            try await Retry.run(waits: [.zero, .zero]) {
                tries += 1
                throw URLError(.timedOut)
            }
        }
        #expect(tries == 3)
        tries = 0
        await #expect(throws: URLError.self) {
            try await Retry.run(waits: [.zero]) {
                tries += 1
                throw URLError(.fileDoesNotExist)
            }
        }
        #expect(tries == 1)
    }

    @Test func anUnchangedFileIsCopiedFromTheHeldOne() async throws {
        let old = folder.appending(path: "old.pdf")
        try Data("held".utf8).write(to: old)
        Stub.answers = [.init(status: 304, headers: ["ETag": "\"v1\""])]
        let tag = try await ResumingDownload.run(url, to: file, unless: .init(tag: "\"v1\"", file: old),
                                                 session: URLSession(configuration: Stub.configuration))
        #expect(tag == "\"v1\"")
        #expect(try text() == "held")
        #expect(Stub.asked.last?.value(forHTTPHeaderField: "If-None-Match") == "\"v1\"")
    }

    @Test @MainActor func anUpdateFetchesOnlyWhatChangedAndAFailedOneChangesNothing() async throws {
        let server = try #require(RaceServer("guide.local"))
        var versions = ["5.jpg": "a", "7.jpg": "b", "guide.pdf": "c"]
        var fetched: [String] = []
        var down = ""
        func save() async throws {
            _ = try await GuideDownload.save(
                for: "x-2027", from: server, in: folder,
                get: { _ in (Data(#"[{"id":"x-2027","label":"X","cars":["5","7"],"pdf":true}]"#.utf8), 200) },
                download: { path, destination, held, _ in
                    let name = destination.lastPathComponent
                    if name == down { throw URLError(.notConnectedToInternet) }
                    let version = versions[name]!
                    if let held, held.tag == version {
                        try FileManager.default.copyItem(at: held.file, to: destination)
                    } else {
                        fetched.append(name)
                        try Data(version.utf8).write(to: destination)
                    }
                    return version
                },
                progress: { _ in })
        }
        func installed(_ name: String) -> String? {
            try? String(contentsOf: server.folder(in: folder).appending(path: "guides/x-2027/\(name)"), encoding: .utf8)
        }

        try await save()
        #expect(fetched == ["5.jpg", "7.jpg", "guide.pdf"])

        versions["5.jpg"] = "new"
        fetched = []
        down = "guide.pdf"
        await #expect(throws: URLError.self) { try await save() }
        #expect(fetched == ["5.jpg"])
        #expect(installed("cars/5.jpg") == "a" && installed("guide.pdf") == "c")

        down = ""
        fetched = []
        try await save()
        #expect(fetched.isEmpty)
        #expect(installed("cars/5.jpg") == "new" && installed("cars/7.jpg") == "b" && installed("guide.pdf") == "c")
    }

    @Test @MainActor func aHalfSaveKeepsItsFilesAndTheEarlierCopy() async throws {
        let server = try #require(RaceServer("guide.local"))
        var label = "Daytona"
        var fetched: [String] = []
        var down = ""
        func save() async throws -> String? {
            try await GuideDownload.save(
                for: "x-2027", from: server, in: folder,
                get: { _ in
                    (Data(#"[{"id":"x-2027","label":"\#(label)","cars":["5","7"],"pdf":true}]"#.utf8), 200)
                },
                download: { path, destination, _, _ in
                    if !down.isEmpty, path.hasSuffix(down) { throw URLError(.notConnectedToInternet) }
                    fetched.append(destination.lastPathComponent)
                    try Data(label.utf8).write(to: destination)
                    return nil
                },
                progress: { _ in })
        }
        func saved() -> String? { GuideDownload.saved("x-2027", in: server.folder(in: folder))?.label }

        down = "guide.pdf"
        await #expect(throws: URLError.self) { try await save() }
        #expect(saved() == nil && fetched == ["5.jpg", "7.jpg"])
        down = ""
        fetched = []
        _ = try await save()
        #expect(saved() == "Daytona" && fetched == ["guide.pdf"])

        // A changed guide starts over, and a drop leaves the good copy alone.
        label = "Sebring"
        fetched = []
        down = "7.jpg"
        await #expect(throws: URLError.self) { try await save() }
        #expect(saved() == "Daytona" && fetched == ["5.jpg"])
        down = ""
        fetched = []
        _ = try await save()
        #expect(saved() == "Sebring" && fetched == ["7.jpg", "guide.pdf"])
    }
}
