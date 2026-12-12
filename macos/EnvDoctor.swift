import AppKit
import SwiftUI

@MainActor
final class ScanModel: ObservableObject {
    @Published var folder: URL?
    @Published var profile = ""
    @Published var busy = false
    @Published var report: ScanReport?
    @Published var failure: String?
    @Published var copied = false
    @Published var cancelling = false
    @Published var cancelled = false
    private var session: ScanSession?

    func clear() { report = nil; failure = nil; copied = false; cancelled = false }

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
        let active = ScanSession()
        session = active
        busy = true
        let selectedProfile = profile.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                self.report = try await Task.detached(priority: .userInitiated) {
                    try Scanner.run(folder: folder, profile: selectedProfile, session: active)
                }.value
            } catch is CancellationError { self.cancelled = true }
            catch { self.failure = error.localizedDescription }
            self.session = nil
            self.cancelling = false
            self.busy = false
        }
    }

    func cancel() {
        guard let session else { return }
        cancelling = true
        session.cancel()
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
                HStack {
                    ProgressView().controlSize(.small)
                    Text(model.cancelling ? "Cancelling scan…" : "Running the scanner in Docker…")
                    Spacer()
                    Button("Cancel", action: model.cancel).disabled(model.cancelling)
                }
            } else if model.cancelled {
                Text("Scan cancelled.").foregroundStyle(.secondary)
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
                if report.diagnostics.isEmpty && report.scannedFiles > 0 {
                    Label("No configuration findings", systemImage: "checkmark.circle").foregroundStyle(accent)
                } else if !report.diagnostics.isEmpty {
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
            .onDisappear { model.cancel() }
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
