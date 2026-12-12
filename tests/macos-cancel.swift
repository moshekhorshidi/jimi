import Foundation

// The shell harness supplies a launcher and signals readiness after Docker starts.
@main
struct CancelTest {
    static func main() throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let ready = dir.appendingPathComponent("ready")
        let launcher = dir.appendingPathComponent("envdoctor")
        let session = ScanSession()
        let done = DispatchSemaphore(value: 0)
        DispatchQueue.global().async {
            defer { done.signal() }
            do {
                _ = try Scanner.run(folder: dir, profile: "", executable: launcher, session: session)
                fatalError("Scan unexpectedly completed")
            } catch is CancellationError {
                return
            } catch { fatalError("Unexpected scan error: \(error)") }
        }
        let deadline = Date().addingTimeInterval(30)
        while !FileManager.default.fileExists(atPath: ready.path) && Date() < deadline {
            Thread.sleep(forTimeInterval: 0.05)
        }
        session.cancel()
        precondition(done.wait(timeout: .now() + 10) == .success, "Launcher still running")
        precondition(FileManager.default.fileExists(atPath: ready.path), "Container never started")
        print("Scan cancellation returned successfully.")
    }
}
