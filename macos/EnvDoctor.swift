import AppKit
import SwiftUI

@MainActor
final class ScanModel: ObservableObject {
    enum ClipboardItem { case results, command }

    @Published var folder: URL?
    @Published var profile = ""
    @Published var busy = false
    @Published var report: ScanReport?
    @Published var failure: String?
    @Published private(set) var copied: ClipboardItem?
    @Published var cancelling = false
    @Published var cancelled = false
    @Published var showFiles = false
    private var session: ScanSession?

    func clear() { report = nil; failure = nil; copied = nil; cancelled = false }

    var hasResults: Bool { report != nil || failure != nil || cancelled }

    func copy(_ item: ClipboardItem) {
        guard let folder else { return }
        let text: String
        switch item {
        case .command:
            text = Scanner.command(folder: folder, profile: profile.trimmingCharacters(in: .whitespacesAndNewlines))
        case .results:
            if let report {
                text = report.plainText(folder: folder)
            } else if let failure {
                text = "EnvDoctor\n\(folder.path)\nScan could not finish\n\(failure)"
            } else if cancelled {
                text = "EnvDoctor\n\(folder.path)\nScan cancelled."
            } else {
                return
            }
        }
        let clipboard = NSPasteboard.general
        clipboard.clearContents()
        copied = clipboard.setString(text, forType: .string) ? item : nil
    }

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

private struct ProfileField: NSViewRepresentable {
    @Binding var text: String
    @Environment(\.isEnabled) private var isEnabled

    func makeNSView(context: Context) -> NSComboBox {
        let field = NSComboBox()
        field.placeholderString = "Profile (project default)"
        field.toolTip = "Choose a profile, or type or paste a name. Leave blank to use the project default."
        field.setAccessibilityLabel("Environment profile")
        field.addItems(withObjectValues: ["development", "production", "testing"])
        field.numberOfVisibleItems = field.numberOfItems
        field.delegate = context.coordinator
        return field
    }

    func updateNSView(_ field: NSComboBox, context: Context) {
        context.coordinator.text = $text
        field.isEnabled = isEnabled
        if (field.currentEditor()?.string ?? field.stringValue) != text {
            field.stringValue = text
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator(text: $text) }

    final class Coordinator: NSObject, NSComboBoxDelegate {
        var text: Binding<String>

        init(text: Binding<String>) { self.text = text }

        func controlTextDidChange(_ notification: Notification) {
            guard let field = notification.object as? NSComboBox else { return }
            text.wrappedValue = field.currentEditor()?.string ?? field.stringValue
        }

        func comboBoxSelectionDidChange(_ notification: Notification) {
            guard let field = notification.object as? NSComboBox,
                  let selection = field.objectValueOfSelectedItem as? String else { return }
            text.wrappedValue = selection
        }

        func comboBoxWillDismiss(_ notification: Notification) {
            guard let field = notification.object as? NSComboBox else { return }
            // Wait for AppKit to commit the choice and select the field text.
            DispatchQueue.main.async { [weak field] in
                guard let editor = field?.currentEditor() else { return }
                let end = editor.string.utf16.count
                editor.selectedRange = NSRange(location: end, length: 0)
            }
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
                        Label(model.folder?.lastPathComponent ?? "Select a project", systemImage: "folder")
                            .font(.headline)
                        Spacer()
                        Button(model.folder == nil ? "Choose project…" : "Change…", action: model.choose)
                    }
                    if let folder = model.folder {
                        Text(folder.path).font(.caption).foregroundStyle(.secondary)
                    }
                    HStack {
                        ProfileField(text: $model.profile)
                            .frame(width: 220, height: 26)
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
                Text(failure)
            } else if let report = model.report {
                Text(report.summary).font(.headline)
                if report.inputs != nil {
                    Picker("Scan results", selection: $model.showFiles) {
                        Text("Findings (\(report.diagnostics.count))").tag(false)
                        Text("Files").tag(true)
                    }.pickerStyle(.segmented).labelsHidden()
                }
                if model.showFiles, let inputs = report.inputs {
                    fileList(inputs, note: report.profileFilesNote)
                } else {
                    findings(report)
                }
            } else {
                Text("Choose a project folder to check its environment variables, contracts and source references.")
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            if model.folder != nil {
                Divider()
                HStack {
                    if model.hasResults {
                        Button(model.copied == .results ? "Results copied" : "Copy results") {
                            model.copy(.results)
                        }
                    }
                    Spacer()
                    Text("Run this scan in Terminal").font(.subheadline)
                    Button(model.copied == .command ? "Command copied" : "Copy command") {
                        model.copy(.command)
                    }
                }
            }
        }.padding(22).frame(minWidth: 520, minHeight: 350)
            .textSelection(.enabled)
            .onDisappear { model.cancel() }
    }

    private func fileList(_ inputs: ScanReport.Inputs, note: String?) -> some View {
        List {
            Section("Configuration files read") {
                ForEach(Array(inputs.configuration.enumerated()), id: \.offset) { _, file in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(file.path).font(.system(.body, design: .monospaced))
                        Text(file.role.label).font(.caption).foregroundStyle(.secondary)
                    }
                }
                if inputs.configuration.isEmpty {
                    Text("No configuration files read.").foregroundStyle(.secondary)
                }
                if let note { Text(note).foregroundStyle(.secondary) }
            }
            if !inputs.profileFiles.isEmpty {
                Section("Profile file order (per package, when present)") {
                    ForEach(Array(inputs.profileFiles.enumerated()), id: \.offset) { _, file in
                        Text(file).font(.system(.body, design: .monospaced))
                    }
                }
            }
            Section("Source files read (\(inputs.sourceFiles.count))") {
                if inputs.sourceFiles.isEmpty {
                    Text("No supported source files matched.").foregroundStyle(.secondary)
                }
                ForEach(inputs.sourceFiles, id: \.self) { file in
                    Text(file).font(.system(.body, design: .monospaced))
                }
            }
        }.listStyle(.inset)
    }

    @ViewBuilder
    private func findings(_ report: ScanReport) -> some View {
        if report.scannedFiles == 0 {
            Text("No supported source files matched this scan. Check the folder and include patterns.")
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
                        Text(loc.label).font(.system(.caption, design: .monospaced))
                    }
                    Text(d.suggestion).foregroundStyle(.secondary)
                }.padding(.vertical, 4)
            }.listStyle(.inset)
        }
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
