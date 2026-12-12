import Foundation

@main
struct ReportTests {
    static func main() throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let launcher = dir.appendingPathComponent("test-launcher")
        func scan(_ script: String) throws -> ScanReport {
            try ("#!/bin/sh\n" + script).write(to: launcher, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: launcher.path)
            return try Scanner.run(folder: dir, profile: "production", executable: launcher)
        }
        func expectError(_ script: String, _ message: String) {
            do {
                _ = try scan(script)
                fatalError("Expected scanner failure")
            } catch {
                precondition(error.localizedDescription.contains(message), error.localizedDescription)
            }
        }
        let json = #"{"schemaVersion":1,"profile":"production","scannedFiles":3,"variables":[],"diagnostics":[]}"#
        for status in [0, 1] {
            let result = try scan("echo '\(json)'\nexit \(status)")
            precondition(result.scannedFiles == 3 && result.profile == "production")
            precondition(result.inputs == nil)
        }
        let withInputs = #"""
        {
            "schemaVersion": 1,
            "profile": "production",
            "scannedFiles": 1,
            "variables": [{"value": "ignored-clipboard-sentinel"}],
            "diagnostics": [{
                "severity": "error", "ruleId": "ED001", "key": "PORT",
                "message": "Missing required variable", "suggestion": "Define the variable in the selected profile.",
                "locations": [{"file": "src/app.ts", "line": 2, "column": 8}]
            }],
            "inputs": {
                "configuration": [{"path": "deploy/runtime.conf", "role": "profile"}],
                "sourceFiles": ["src/app.ts"],
                "profileFiles": ["runtime.conf", "local.conf"]
            }
        }
        """#
        let report = try scan("echo '\(withInputs)'")
        precondition(report.inputs?.configuration.first?.path == "deploy/runtime.conf")
        precondition(report.inputs?.configuration.first?.role == .profile)
        precondition(report.inputs?.sourceFiles == ["src/app.ts"])
        precondition(report.inputs?.profileFiles == ["runtime.conf", "local.conf"])
        let copied = report.plainText(folder: dir)
        for section in [
            dir.path,
            "production",
            "ERROR ED001 PORT",
            "Missing required variable",
            "src/app.ts:2:8",
            "Define the variable in the selected profile.",
            "deploy/runtime.conf (Profile values)",
            "Profile file order (per package, when present)\nruntime.conf\nlocal.conf",
            "Source files read (1)\nsrc/app.ts"
        ] {
            precondition(copied.contains(section), "Missing from copied results: \(section)")
        }
        precondition(!copied.contains("ignored-clipboard-sentinel"))
        expectError("echo 'retry this scan' >&2\nexit 2", "retry this scan")
        expectError("dd if=/dev/zero bs=1048576 count=33 2>/dev/null", "32 MiB")
        let future = json.replacingOccurrences(of: "Version\":1", with: "Version\":2")
        expectError("echo '\(future)'", "Unsupported report version")
        print("Desktop report checks passed.")
    }
}
