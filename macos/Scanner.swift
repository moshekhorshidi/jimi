import Foundation
import Darwin

struct ScanReport: Decodable {
    let schemaVersion: Int
    struct Variable: Decodable {}
    struct Finding: Decodable {
        struct Location: Decodable { let file: String; let line: Int; let column: Int }
        let severity: String
        let ruleId: String
        let key: String?
        let message: String
        let suggestion: String
        let locations: [Location]
    }
    let profile: String
    let scannedFiles: Int
    let variables: [Variable]
    let diagnostics: [Finding]
}

// Each invocation owns one launcher process group, including its Docker CLI children.
final class ScanSession: @unchecked Sendable {
    private let lock = NSLock()
    private var process: Process?
    private var cancelled = false

    func start(_ launcher: Process) throws {
        lock.lock()
        defer { lock.unlock() }
        if cancelled { throw CancellationError() }
        try launcher.run()
        process = launcher
    }

    func finish() throws {
        lock.lock()
        defer { lock.unlock() }
        let cleanupUnconfirmed = process?.terminationStatus == 74 ||
            (process?.terminationReason == .uncaughtSignal && process?.terminationStatus == SIGKILL)
        process = nil
        if cancelled && cleanupUnconfirmed {
            throw NSError(domain: "EnvDoctor", code: 74, userInfo: [NSLocalizedDescriptionKey:
                "Scan stopped. Docker could not confirm cleanup. Check running envdoctor-scan containers in Docker."])
        }
        if cancelled { throw CancellationError() }
    }

    func cancel() {
        lock.lock()
        defer { lock.unlock() }
        guard !cancelled else { return }
        cancelled = true
        signalGroup(SIGTERM)
        // Bound the wait for an unresponsive Docker client during shutdown.
        DispatchQueue.global().asyncAfter(deadline: .now() + 5) { [self] in
            lock.lock()
            defer { lock.unlock() }
            signalGroup(SIGKILL)
        }
    }

    private func signalGroup(_ signal: Int32) {
        guard let process, process.isRunning else { return }
        let pid = process.processIdentifier
        if getpgid(pid) == pid {
            killpg(pid, signal)
        } else {
            kill(pid, signal)
        }
    }
}

enum Scanner {
    static var launcher: URL {
        Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/envdoctor")
    }

    static func run(folder: URL, profile: String, executable: URL = launcher, session: ScanSession = ScanSession()) throws -> ScanReport {
        let process = Process()
        process.executableURL = executable
        process.arguments = ["scan", "--path", folder.path, "--format", "json"]
        if !profile.isEmpty { process.arguments! += ["--profile", profile] }
        let output = Pipe()
        process.standardOutput = output
        // Keep build logs separate from JSON; use a private temporary directory
        // so a verbose first build can never block on a full stderr pipe.
        let fm = FileManager.default
        let temp = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try fm.createDirectory(at: temp, withIntermediateDirectories: false,
                               attributes: [.posixPermissions: 0o700])
        defer { try? fm.removeItem(at: temp) }
        let log = temp.appendingPathComponent("engine.log")
        guard fm.createFile(atPath: log.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) }
        let handle = try FileHandle(forWritingTo: log)
        defer { try? handle.close() }
        process.standardError = handle
        try session.start(process)
        // Drain stdout even after crossing the limit so the child can finish and clean up.
        let limit = 32 * 1024 * 1024
        var data = Data()
        var oversized = false
        while let chunk = try output.fileHandleForReading.read(upToCount: 64 * 1024), !chunk.isEmpty {
            if data.count + chunk.count > limit { oversized = true }
            if !oversized { data.append(chunk) }
        }
        process.waitUntilExit()
        try session.finish()
        if process.terminationReason == .exit, [0, 1].contains(process.terminationStatus) {
            guard !oversized else {
                throw NSError(domain: "EnvDoctor", code: 2, userInfo: [NSLocalizedDescriptionKey:
                    "Report exceeds the 32 MiB desktop limit. Use Copy command and append --format json > report.json in Terminal."])
            }
            let report = try JSONDecoder().decode(ScanReport.self, from: data)
            guard report.schemaVersion == 1 else {
                throw NSError(domain: "EnvDoctor", code: 2, userInfo: [NSLocalizedDescriptionKey:
                    "Unsupported report version. Update EnvDoctor and retry."])
            }
            return report
        }
        let reader = try FileHandle(forReadingFrom: log)
        defer { try? reader.close() }
        let end = try reader.seekToEnd()
        try reader.seek(toOffset: end - min(end, 8192))
        let tail = try reader.read(upToCount: 8192) ?? Data()
        let message = String(decoding: tail, as: UTF8.self).split(separator: "\n").last
        throw NSError(domain: "EnvDoctor", code: Int(process.terminationStatus), userInfo: [
            NSLocalizedDescriptionKey: message.map(String.init) ?? "The engine stopped before it returned a report."
        ])
    }

    static func quote(_ text: String) -> String {
        "'" + text.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    static func command(folder: URL, profile: String) -> String {
        let local = launcher.path
        let installed = ["/opt/homebrew/bin/envdoctor", "/usr/local/bin/envdoctor"]
            .contains { FileManager.default.isExecutableFile(atPath: $0) }
        let executable = installed ? "envdoctor" : quote(local)
        return executable + " scan --path " + quote(folder.path)
            + (profile.isEmpty ? "" : " --profile " + quote(profile))
    }
}
