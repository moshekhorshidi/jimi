import AppKit
import SwiftUI

struct ScanReport: Decodable {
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

enum Scanner {
    static var launcher: URL {
        Bundle.main.bundleURL.appendingPathComponent("Contents/Resources/envdoctor")
    }

    static func run(folder: URL, profile: String) throws -> ScanReport {
        let process = Process()
        process.executableURL = launcher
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
        try process.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        if process.terminationReason == .exit, [0, 1].contains(process.terminationStatus) {
            return try JSONDecoder().decode(ScanReport.self, from: data)
        }
        let message = (try? String(contentsOf: log, encoding: .utf8))?.split(separator: "\n").last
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

@MainActor
final class ScanModel: ObservableObject {
    @Published var folder: URL?
    @Published var profile = ""
    @Published var busy = false
    @Published var report: ScanReport?
    @Published var failure: String?
    @Published var copied = false

    func clear() { report = nil; failure = nil; copied = false }

    func choose() {
        let picker = NSOpenPanel()
        picker.title = "Choose a project to scan"
        picker.canChooseDirectories = true
        picker.canChooseFiles = false
        picker.prompt = "Choose project"
        if picker.runModal() == .OK { clear(); folder = picker.url }
    }

    func scan() {
        guard let folder, !busy else { return }
        clear()
        busy = true
        let selectedProfile = profile.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                self.report = try await Task.detached(priority: .userInitiated) {
                    try Scanner.run(folder: folder, profile: selectedProfile)
                }.value
            } catch { self.failure = error.localizedDescription }
            self.busy = false
        }
    }

}

struct ProjectView: View {
    @ObservedObject var model: ScanModel
    private let accent = Color(red: 0.07, green: 0.51, blue: 0.40)

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Image(systemName: "waveform.path.ecg").font(.largeTitle).foregroundStyle(accent)
                VStack(alignment: .leading) {
                    Text("EnvDoctor").font(.title.bold())
                    Text("Environment configuration scanner").foregroundStyle(.secondary)
                }
                Spacer()
            }
            GroupBox {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Label(model.folder?.lastPathComponent ?? "Select a JS or TS project", systemImage: "folder")
                            .font(.headline)
                        Spacer()
                        Button(model.folder == nil ? "Choose project…" : "Change…", action: model.choose)
                    }
                    if let folder = model.folder {
                        Text(folder.path).font(.caption).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    HStack {
                        TextField("Profile (project default)", text: $model.profile).textFieldStyle(.roundedBorder)
                            .frame(maxWidth: 220).accessibilityLabel("Environment profile")
                            .onChange(of: model.profile) { _ in model.clear() }
                        Spacer()
                        Button("Run EnvDoctor", action: model.scan).keyboardShortcut(.defaultAction)
                            .disabled(model.folder == nil)
                    }
                }.padding(7)
            }.disabled(model.busy)
            if model.busy {
                HStack { ProgressView().controlSize(.small); Text("Running the scanner in Docker…") }
            } else if let failure = model.failure {
                Label("Scan could not finish", systemImage: "exclamationmark.triangle")
                    .font(.headline).foregroundStyle(.orange)
                Text(failure).textSelection(.enabled)
            } else if let report = model.report {
                Text("\(report.profile)  ·  \(report.scannedFiles) source files  ·  \(report.variables.count) variables")
                    .font(.headline)
                if report.scannedFiles == 0 {
                    Text("No JavaScript or TypeScript source files matched this scan. Check the folder and include patterns.")
                }
                if report.diagnostics.isEmpty {
                    Label("No configuration findings", systemImage: "checkmark.circle").foregroundStyle(accent)
                } else {
                    List(Array(report.diagnostics.enumerated()), id: \.offset) { _, d in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(d.severity.uppercased()).foregroundStyle(d.severity == "error" ? Color.red : Color.secondary)
                                Text(d.ruleId).foregroundStyle(.secondary)
                                Text(d.key ?? "").bold()
                            }.font(.system(.caption, design: .monospaced))
                            Text(d.message).font(.headline)
                            if let loc = d.locations.first {
                                Text("\(loc.file):\(loc.line):\(loc.column)").font(.system(.caption, design: .monospaced))
                            }
                            Text(d.suggestion).foregroundStyle(.secondary)
                        }.padding(.vertical, 4).textSelection(.enabled)
                    }.listStyle(.inset)
                }
            } else {
                Text("Choose a project folder to check its environment variables, contracts and source references.")
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            if let folder = model.folder {
                Divider()
                HStack {
                    Text("Run this scan in Terminal").font(.subheadline)
                    Spacer()
                    Button(model.copied ? "Copied" : "Copy command") {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(Scanner.command(folder: folder, profile: model.profile.trimmingCharacters(in: .whitespacesAndNewlines)), forType: .string)
                        model.copied = true
                    }
                }
            }
        }.padding(22).frame(minWidth: 520, minHeight: 350)
    }
}

@main
struct EnvDoctorApp: App {
    private let model = ScanModel()
    var body: some Scene {
        Window("EnvDoctor", id: "project") { ProjectView(model: model) }
            .defaultSize(width: 600, height: 460)
    }
}
