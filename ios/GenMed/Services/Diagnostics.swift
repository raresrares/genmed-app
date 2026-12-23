import Foundation
import MetricKit
import os

/// Logging that persists: every message goes to the unified system log (os.Logger) and to a small rotating
/// file in Application Support that the student can export from Settings › Diagnostic.
/// Nothing is sent anywhere automatically.
enum AppLog {
    static let app = Channel(category: "app")
    static let content = Channel(category: "content")
    static let data = Channel(category: "data")
    static let network = Channel(category: "network")
    static let grading = Channel(category: "grading")

    struct Channel: Sendable {
        let category: String
        private var logger: Logger { Logger(subsystem: AppLog.subsystem, category: category) }

        func info(_ message: String) {
            logger.info("\(message, privacy: .public)")
            LogFile.shared.write(level: "INFO", category: category, message: message)
        }

        func error(_ message: String) {
            logger.error("\(message, privacy: .public)")
            LogFile.shared.write(level: "ERROR", category: category, message: message)
        }

        func fault(_ message: String) {
            logger.fault("\(message, privacy: .public)")
            LogFile.shared.write(level: "FAULT", category: category, message: message)
        }
    }

    static let subsystem = Bundle.main.bundleIdentifier ?? "genMed"
}

/// Append-only log file, rotated at 512 KB (one previous file kept). Thread-safe.
final class LogFile: @unchecked Sendable {
    static let shared = LogFile(directory: Diagnostics.directory(named: "Logs"))

    let url: URL
    private let previous: URL
    private let lock = NSLock()
    private let limit = 512 * 1024
    private let formatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        f.timeZone = TimeZone(identifier: "UTC")
        return f
    }()

    init(directory: URL) {
        url = directory.appendingPathComponent("app.log")
        previous = directory.appendingPathComponent("app.1.log")
    }

    func write(level: String, category: String, message: String) {
        let line = "\(formatter.string(from: .now)) \(level) [\(category)] \(message)\n"
        lock.lock()
        defer { lock.unlock() }
        let fm = FileManager.default
        if let size = (try? fm.attributesOfItem(atPath: url.path)[.size] as? Int), size > limit {
            try? fm.removeItem(at: previous)
            try? fm.moveItem(at: url, to: previous)
        }
        guard let data = line.data(using: .utf8) else { return }
        if let handle = try? FileHandle(forWritingTo: url) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: data)
        } else {
            try? data.write(to: url, options: .atomic)
        }
    }

    /// Both log files, oldest first, for export.
    func files() -> [URL] { [previous, url].filter { FileManager.default.fileExists(atPath: $0.path) } }
}

/// Crash reporting without third parties: MetricKit delivers crash and hang diagnostics from the system
/// (on the next launch); each payload is saved as JSON in Application Support/Diagnostics.
final class Diagnostics: NSObject, MXMetricManagerSubscriber, @unchecked Sendable {
    static let shared = Diagnostics()
    static let reportsDirectory = directory(named: "Diagnostics")

    static func directory(named name: String) -> URL {
        let base = (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                 appropriateFor: nil, create: true))
            ?? FileManager.default.temporaryDirectory
        let dir = base.appendingPathComponent(name, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    func start() {
        MXMetricManager.shared.add(self)
        NSSetUncaughtExceptionHandler { exception in
            AppLog.app.fault("Uncaught exception \(exception.name.rawValue): \(exception.reason ?? "") "
                             + exception.callStackSymbols.prefix(15).joined(separator: " | "))
        }
        let info = Bundle.main.infoDictionary
        AppLog.app.info("Launch \(info?["CFBundleShortVersionString"] ?? "?") (\(info?["CFBundleVersion"] ?? "?"))")
    }

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for payload in payloads {
            let stamp = Int(payload.timeStampEnd.timeIntervalSince1970)
            let url = Self.reportsDirectory.appendingPathComponent("diagnostic-\(stamp).json")
            do {
                try payload.jsonRepresentation().write(to: url, options: .atomic)
                AppLog.app.error("Saved diagnostic report \(url.lastPathComponent): "
                                 + "\(payload.crashDiagnostics?.count ?? 0) crashes, \(payload.hangDiagnostics?.count ?? 0) hangs")
            } catch {
                AppLog.app.error("Could not save diagnostic report: \(error.localizedDescription)")
            }
        }
    }

    func didReceive(_ payloads: [MXMetricPayload]) {}

    static func reports() -> [URL] {
        let files = (try? FileManager.default.contentsOfDirectory(at: reportsDirectory, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "json" }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    }
}
