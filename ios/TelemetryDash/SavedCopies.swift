import Foundation

/// The phone's kept copies. One queue writes them, so the screen never waits on the disk,
/// copies land in the order they arrived, and a read sees every write before it.
nonisolated enum SavedCopies {
    private static let queue = DispatchQueue(label: "TelemetryDash.saved-copies", qos: .utility)

    /// A copy's date is its age, so it is when the data arrived, not when it reached the disk.
    /// The same bytes as are already there aren't written again; only the date moves.
    static func write(_ data: Data, to file: URL, received: Date = .now) {
        queue.async {
            let files = FileManager.default
            if (try? Data(contentsOf: file)) != data {
                try? files.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                guard (try? data.write(to: file, options: .atomic)) != nil else { return }
            }
            try? files.setAttributes([.modificationDate: received], ofItemAtPath: file.path)
        }
    }

    static func read(_ file: URL) -> Data? {
        queue.sync { try? Data(contentsOf: file) }
    }

    /// Waits for every write asked for so far. Call before reading dates, or before moving or
    /// removing a folder that copies are written into.
    static func flush() {
        queue.sync {}
    }
}
