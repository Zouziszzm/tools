import Cocoa
import Foundation

// Tiny native macOS launcher for Dispp (zero Electron, zero idle RAM).
// Checks USB tablet via adb, then execs hardware-accelerated scrcpy with
// native macOS fullscreen enabled (--no-window-aspect-ratio-lock + Cmd+F).

let envPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
let adbPaths = ["/opt/homebrew/bin/adb", "/usr/local/bin/adb"]
let scrcpyPaths = ["/opt/homebrew/bin/scrcpy", "/usr/local/bin/scrcpy"]

func findBin(_ candidates: [String]) -> String? {
    candidates.first { FileManager.default.isExecutableFile(atPath: $0) }
}

func hasAuthorizedDevice(adb: String) -> (found: Bool, unauthorized: Bool) {
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: adb)
    proc.arguments = ["devices"]
    let pipe = Pipe()
    proc.standardOutput = pipe
    proc.standardError = Pipe()
    do {
        try proc.run()
        proc.waitUntilExit()
        let out = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        var unauth = false
        for line in out.split(separator: "\n") {
            let t = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if t.isEmpty || t.hasPrefix("List of") || t.hasPrefix("*") { continue }
            let parts = t.split(whereSeparator: { $0.isWhitespace })
            if parts.count >= 2 {
                if parts[1] == "device" { return (true, false) }
                if parts[1] == "unauthorized" { unauth = true }
            }
        }
        return (false, unauth)
    } catch {
        return (false, false)
    }
}

func showAlert(title: String, message: String, retryButton: Bool) -> Bool {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.activate(ignoringOtherApps: true)
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = message
    alert.alertStyle = .informational
    if retryButton {
        alert.addButton(withTitle: "Retry")
        alert.addButton(withTitle: "Quit")
        return alert.runModal() == .alertFirstButtonReturn
    } else {
        alert.addButton(withTitle: "OK")
        alert.runModal()
        return false
    }
}

guard let adb = findBin(adbPaths), let scrcpy = findBin(scrcpyPaths) else {
    _ = showAlert(
        title: "Missing Dependencies",
        message: "Please install scrcpy and adb via Homebrew:\n\nbrew install scrcpy android-platform-tools",
        retryButton: false
    )
    exit(1)
}

while true {
    let status = hasAuthorizedDevice(adb: adb)
    if status.found {
        break
    }
    let msg = status.unauthorized
        ? "Your tablet is plugged in, but needs USB debugging authorization.\n\nTap 'Allow' on your tablet screen, then click Retry."
        : "No Android tablet detected over USB.\n\nPlug in your Samsung tablet with USB Debugging enabled, then click Retry."
    if !showAlert(title: "Connect Your Tablet", message: msg, retryButton: true) {
        exit(0)
    }
}

// Replace this launcher process directly with scrcpy so total RAM is minimal (no wrapper process left in RAM!)
setenv("PATH", envPath, 1)
if let resPath = Bundle.main.resourcePath {
    setenv("SCRCPY_ICON_DIR", resPath, 1)
}

let args: [String] = [
    scrcpy,
    "--video-bit-rate", "16M",
    "--max-fps", "60",
    "--no-audio",
    "--stay-awake",
    "--no-window-aspect-ratio-lock",
    "--render-fit=letterbox",
    "--shortcut-mod=lsuper,lalt",
    "--window-title", "Dispp"
]

var cArgs = args.map { strdup($0) }
cArgs.append(nil)
execv(scrcpy, &cArgs)
exit(1)
