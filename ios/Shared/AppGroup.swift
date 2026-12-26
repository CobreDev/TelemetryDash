import Foundation

/// The folder the app and its widgets share. A re-signed copy gets whatever group its signer's
/// profile allows, so the name is read from that profile, with the project's own as a fallback.
/// Both targets run this same search and so arrive at the same group.
nonisolated enum AppGroup {
    static let container: URL? = candidates(
        profile: Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision")
            .flatMap { try? Data(contentsOf: $0) },
        built: Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String)
        .lazy.compactMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
        .first

    /// The profile is a signed wrapper around a property list in plain text.
    static func candidates(profile: Data?, built: String?) -> [String] {
        var groups: [String] = []
        if let profile,
           let start = profile.range(of: Data("<?xml".utf8)),
           let end = profile.range(of: Data("</plist>".utf8), in: start.lowerBound..<profile.endIndex),
           let plist = try? PropertyListSerialization.propertyList(
               from: profile[start.lowerBound..<end.upperBound], format: nil) as? [String: Any],
           let entitlements = plist["Entitlements"] as? [String: Any],
           let listed = entitlements["com.apple.security.application-groups"] as? [String] {
            groups = listed.filter { !$0.contains("*") }.sorted()
        }
        if let built, !groups.contains(built) { groups.append(built) }
        return groups
    }

    private static var file: URL? { container?.appending(path: "telemetrydash-snapshot.json") }

    static func read() -> RaceSnapshot? {
        file.flatMap { try? Data(contentsOf: $0) }
            .flatMap { try? JSONDecoder().decode(RaceSnapshot.self, from: $0) }
    }

    /// Nil clears what the widgets show.
    static func write(_ snapshot: RaceSnapshot?) {
        guard let file else { return }
        guard let snapshot else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        // Read by widgets while the phone is locked.
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
