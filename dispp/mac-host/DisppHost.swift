import Foundation
import CoreGraphics
import CoreMedia
import VideoToolbox
import ScreenCaptureKit
import ApplicationServices
import Darwin

// ─────────────────────────────────────────────────────────────────────────────
// DisppHost — Extended Virtual Display + Hardware H.264 60fps + USB S Pen
//   Default:  Extend Display (creates a real 16:10 virtual second monitor)
//   --mirror: Mirror your main MacBook display instead
// ─────────────────────────────────────────────────────────────────────────────

let PORT: UInt16 = UInt16(ProcessInfo.processInfo.environment["PORT"] ?? "3456") ?? 3456
let EXTEND_MODE: Bool = !CommandLine.arguments.contains("--mirror")
let VIRTUAL_W: Int = 2304
let VIRTUAL_H: Int = 1440 // Exact native resolution of Galaxy Tab S9 FE (16:10, 16px aligned)
let MAX_WIDTH: CGFloat = 2304
let TARGET_FPS: Int = 60
let BITRATE: Int = 18_000_000 // 18 Mbps for razor-sharp Retina PDF text

signal(SIGPIPE, SIG_IGN)

// ── Virtual Second Monitor (CGVirtualDisplay) ────────────────────────────────
func createVirtualTabletDisplay() -> CGVirtualDisplay? {
    let desc = CGVirtualDisplayDescriptor()
    desc.name = "Dispp Tablet"
    desc.maxPixelsWide = UInt(VIRTUAL_W)
    desc.maxPixelsHigh = UInt(VIRTUAL_H)
    // ~10.9 inch 16:10 tablet physical dimensions in mm (Galaxy Tab S9 FE)
    desc.sizeInMillimeters = CGSize(width: 235, height: 147)
    desc.productID = 0x1234
    desc.vendorID = 0x5678
    desc.serialNum = 0x0001
    desc.queue = DispatchQueue.global(qos: .userInteractive)

    guard let display = CGVirtualDisplay(descriptor: desc) else {
        return nil
    }

    let settings = CGVirtualDisplaySettings()
    settings.hiDPI = 1
    settings.modes = [
        CGVirtualDisplayMode(width: UInt(VIRTUAL_W / 2), height: UInt(VIRTUAL_H / 2), refreshRate: 60.0),
    ]

    if !display.apply(settings) {
        return nil
    }
    return display
}

// ── Native macOS Cursor / S Pen Input Injection ──────────────────────────────
final class MacInputController {
    var targetDisplayID: CGDirectDisplayID

    init(targetDisplayID: CGDirectDisplayID) {
        self.targetDisplayID = targetDisplayID
    }

    func handlePacket(action: UInt8, x: Float, y: Float, pressure: Float) {
        if action == 5 {
            // Ensure cursor is inside the tablet display so macOS scrolls the tablet's window!
            let bounds = CGDisplayBounds(targetDisplayID)
            let cur = CGEvent(source: nil)?.location ?? CGPoint.zero
            if !bounds.contains(cur) {
                postMouse(.mouseMoved, CGPoint(x: bounds.midX, y: bounds.midY))
            }
            if let ev = CGEvent(
                scrollWheelEvent2Source: nil,
                units: .pixel,
                wheelCount: 2,
                wheel1: Int32(y),
                wheel2: Int32(x),
                wheel3: 0
            ) {
                ev.post(tap: .cghidEventTap)
            }
            return
        }

        if action == 6 {
            switch Int(x) {
            case 1: postKey(124, flags: .maskControl)
            case 2: postKey(123, flags: .maskControl)
            case 3: postKey(126, flags: .maskControl)
            case 4: postKey(125, flags: .maskControl)
            case 5: postKey(6, flags: .maskCommand)
            case 6: postKey(6, flags: [.maskCommand, .maskShift])
            default: break
            }
            return
        }

        // Map normalized tablet coords (0..1, 0..1) -> exact global bounds of targetDisplayID!
        let bounds = CGDisplayBounds(targetDisplayID)
        let nx = max(0.0, min(1.0, Double(x)))
        let ny = max(0.0, min(1.0, Double(y)))
        let pt = CGPoint(
            x: bounds.origin.x + nx * bounds.size.width,
            y: bounds.origin.y + ny * bounds.size.height
        )

        switch action {
        case 0: postMouse(.mouseMoved, pt)
        case 1: postMouse(.leftMouseDown, pt, button: .left, pressure: Double(pressure))
        case 2: postMouse(.leftMouseDragged, pt, button: .left, pressure: Double(pressure))
        case 3: postMouse(.leftMouseUp, pt, button: .left)
        case 4:
            postMouse(.rightMouseDown, pt, button: .right)
            postMouse(.rightMouseUp, pt, button: .right)
        default: break
        }
    }

    private func postMouse(_ type: CGEventType, _ point: CGPoint, button: CGMouseButton = .left, pressure: Double? = nil) {
        guard let ev = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: button) else { return }
        if let p = pressure {
            ev.setDoubleValueField(.tabletEventPointPressure, value: max(0.0, min(1.0, p)))
        }
        ev.post(tap: .cghidEventTap)
    }

    private func postKey(_ keyCode: CGKeyCode, flags: CGEventFlags) {
        guard let down = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: true),
              let up = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: false) else { return }
        down.flags = flags
        up.flags = flags
        down.post(tap: .cghidEventTap)
        up.post(tap: .cghidEventTap)
    }
}

// ── Automatic USB ADB Reverse Tunnel ─────────────────────────────────────────
final class UsbTunnelManager {
    private let port: UInt16
    private let adbPaths = ["/opt/homebrew/bin/adb", "/usr/local/bin/adb", "/usr/bin/adb"]
    private var reversedSerials = Set<String>()
    private var adbPath: String?

    init(port: UInt16) {
        self.port = port
        self.adbPath = adbPaths.first { FileManager.default.isExecutableFile(atPath: $0) }
    }

    func start() {
        guard let adb = adbPath else { return }
        DispatchQueue.global(qos: .utility).async {
            while true {
                self.syncDevices(adb: adb)
                Thread.sleep(forTimeInterval: 2.5)
            }
        }
    }

    private func syncDevices(adb: String) {
        let out = runProcess(adb, ["devices"])
        var active = Set<String>()
        for line in out.split(separator: "\n") {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed.hasPrefix("List of") || trimmed.hasPrefix("*") { continue }
            let parts = trimmed.split(whereSeparator: { $0.isWhitespace })
            guard parts.count >= 2 else { continue }
            let serial = String(parts[0])
            let state = String(parts[1])
            active.insert(serial)
            if state == "device" && !reversedSerials.contains(serial) {
                _ = runProcess(adb, ["-s", serial, "reverse", "tcp:\(port)", "tcp:\(port)"])
                reversedSerials.insert(serial)
                print("[USB] Tablet connected (\(serial)) — USB tunnel active on port \(port)!")
            }
        }
        for s in reversedSerials where !active.contains(s) {
            reversedSerials.remove(s)
            print("[USB] Tablet disconnected (\(s))")
        }
    }

    private func runProcess(_ path: String, _ args: [String]) -> String {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: path)
        proc.arguments = args
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = Pipe()
        do {
            try proc.run()
            proc.waitUntilExit()
            return String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        } catch {
            return ""
        }
    }
}

// ── Raw TCP Server (Zero-Bufferbloat H.264 Stream + 13-byte Input) ───────────
final class TcpServer {
    private let port: UInt16
    private let inputController: MacInputController
    var onClientConnected: (() -> Void)?

    private let lock = NSLock()
    private var clientFd: Int32 = -1
    private let sendQueue = DispatchQueue(label: "dispp.tcp.send", qos: .userInteractive)

    init(port: UInt16, inputController: MacInputController) {
        self.port = port
        self.inputController = inputController
    }

    var hasClient: Bool {
        lock.lock()
        defer { lock.unlock() }
        return clientFd >= 0
    }

    func start() {
        let serverFd = socket(AF_INET, SOCK_STREAM, 0)
        guard serverFd >= 0 else { fatalError("Failed to create TCP socket") }

        var yes: Int32 = 1
        setsockopt(serverFd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr = in_addr(s_addr: INADDR_ANY)

        let bindRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(serverFd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindRes == 0 else { fatalError("Failed to bind port \(port)") }
        guard listen(serverFd, 4) == 0 else { fatalError("Failed to listen") }

        print("[TCP] Listening on port \(port) (H.264 Low-Latency USB TCP)")

        DispatchQueue.global(qos: .userInteractive).async {
            while true {
                var clientAddr = sockaddr_in()
                var len = socklen_t(MemoryLayout<sockaddr_in>.size)
                let fd = withUnsafeMutablePointer(to: &clientAddr) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        accept(serverFd, $0, &len)
                    }
                }
                if fd < 0 { continue }

                var noDelay: Int32 = 1
                setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &noDelay, socklen_t(MemoryLayout<Int32>.size))
                var sendBuf: Int32 = 64 * 1024
                setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sendBuf, socklen_t(MemoryLayout<Int32>.size))

                self.replaceClient(fd)
                print("[TCP] Android tablet app connected!")
                self.onClientConnected?()
                self.readLoop(fd: fd)
            }
        }
    }

    private func replaceClient(_ newFd: Int32) {
        lock.lock()
        if clientFd >= 0 { close(clientFd) }
        clientFd = newFd
        lock.unlock()
    }

    private func disconnectClient(_ fd: Int32) {
        lock.lock()
        if clientFd == fd {
            close(clientFd)
            clientFd = -1
            print("[TCP] Android tablet app disconnected.")
        }
        lock.unlock()
    }

    private func readLoop(fd: Int32) {
        var packet = [UInt8](repeating: 0, count: 13)
        while true {
            var offset = 0
            while offset < 13 {
                let n = recv(fd, &packet[offset], 13 - offset, 0)
                if n <= 0 {
                    disconnectClient(fd)
                    return
                }
                offset += n
            }

            let action = packet[0]
            let xBits = (UInt32(packet[1]) << 24) | (UInt32(packet[2]) << 16) | (UInt32(packet[3]) << 8) | UInt32(packet[4])
            let yBits = (UInt32(packet[5]) << 24) | (UInt32(packet[6]) << 16) | (UInt32(packet[7]) << 8) | UInt32(packet[8])
            let pBits = (UInt32(packet[9]) << 24) | (UInt32(packet[10]) << 16) | (UInt32(packet[11]) << 8) | UInt32(packet[12])

            inputController.handlePacket(
                action: action,
                x: Float(bitPattern: xBits),
                y: Float(bitPattern: yBits),
                pressure: Float(bitPattern: pBits)
            )
        }
    }

    func sendH264Frame(_ data: Data, width: UInt16, height: UInt16) {
        lock.lock()
        let fd = clientFd
        lock.unlock()
        if fd < 0 { return }

        sendQueue.async {
            self.lock.lock()
            let currentFd = self.clientFd
            self.lock.unlock()
            if currentFd != fd || currentFd < 0 { return }

            var header = [UInt8](repeating: 0, count: 12)
            header[0] = 0x44; header[1] = 0x53; header[2] = 0x50; header[3] = 0x48
            header[4] = UInt8((width >> 8) & 0xFF)
            header[5] = UInt8(width & 0xFF)
            header[6] = UInt8((height >> 8) & 0xFF)
            header[7] = UInt8(height & 0xFF)
            let len = UInt32(data.count)
            header[8]  = UInt8((len >> 24) & 0xFF)
            header[9]  = UInt8((len >> 16) & 0xFF)
            header[10] = UInt8((len >> 8) & 0xFF)
            header[11] = UInt8(len & 0xFF)

            if !self.sendAll(fd: fd, bytes: header, count: 12) {
                self.disconnectClient(fd)
                return
            }

            let ok = data.withUnsafeBytes { rawBuf -> Bool in
                guard let base = rawBuf.baseAddress else { return false }
                return self.sendAllRaw(fd: fd, ptr: base, count: data.count)
            }
            if !ok {
                self.disconnectClient(fd)
            }
        }
    }

    private func sendAll(fd: Int32, bytes: [UInt8], count: Int) -> Bool {
        bytes.withUnsafeBytes { rawBuf in
            guard let base = rawBuf.baseAddress else { return false }
            return sendAllRaw(fd: fd, ptr: base, count: count)
        }
    }

    private func sendAllRaw(fd: Int32, ptr: UnsafeRawPointer, count: Int) -> Bool {
        var sent = 0
        while sent < count {
            let n = send(fd, ptr.advanced(by: sent), count - sent, 0)
            if n <= 0 { return false }
            sent += n
        }
        return true
    }
}

// ── Hardware VideoToolbox H.264 Encoder (Zero B-Frames, Real-Time) ───────────
final class H264Encoder {
    private var session: VTCompressionSession?
    private let width: Int32
    private let height: Int32
    private let onEncoded: (Data) -> Void
    private let lock = NSLock()
    private var forceNextKeyframe = true

    init(width: Int32, height: Int32, onEncoded: @escaping (Data) -> Void) {
        self.width = width
        self.height = height
        self.onEncoded = onEncoded
        setupSession()
    }

    func requestKeyframe() {
        lock.lock()
        forceNextKeyframe = true
        lock.unlock()
    }

    private func setupSession() {
        let callback: VTCompressionOutputCallback = { outputCallbackRefCon, _, status, _, sampleBuffer in
            guard status == noErr, let sampleBuffer = sampleBuffer, let refCon = outputCallbackRefCon else { return }
            let encoder = Unmanaged<H264Encoder>.fromOpaque(refCon).takeUnretainedValue()
            encoder.handleSampleBuffer(sampleBuffer)
        }

        let status = VTCompressionSessionCreate(
            allocator: kCFAllocatorDefault,
            width: width,
            height: height,
            codecType: kCMVideoCodecType_H264,
            encoderSpecification: nil,
            imageBufferAttributes: nil,
            compressedDataAllocator: nil,
            outputCallback: callback,
            refcon: Unmanaged.passUnretained(self).toOpaque(),
            compressionSessionOut: &session
        )

        guard status == noErr, let s = session else {
            fatalError("Failed to create VTCompressionSession: \(status)")
        }

        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_ProfileLevel, value: kVTProfileLevel_H264_Main_AutoLevel)
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_AverageBitRate, value: NSNumber(value: BITRATE))
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_ExpectedFrameRate, value: NSNumber(value: TARGET_FPS))
        VTSessionSetProperty(s, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: NSNumber(value: TARGET_FPS * 3))
        VTCompressionSessionPrepareToEncodeFrames(s)
    }

    func encode(pixelBuffer: CVPixelBuffer, pts: CMTime) {
        guard let s = session else { return }
        lock.lock()
        let needKey = forceNextKeyframe
        forceNextKeyframe = false
        lock.unlock()

        var frameProps: CFDictionary? = nil
        if needKey {
            frameProps = [kVTEncodeFrameOptionKey_ForceKeyFrame: kCFBooleanTrue] as CFDictionary
        }

        VTCompressionSessionEncodeFrame(
            s,
            imageBuffer: pixelBuffer,
            presentationTimeStamp: pts,
            duration: CMTime(value: 1, timescale: CMTimeScale(TARGET_FPS)),
            frameProperties: frameProps,
            sourceFrameRefcon: nil,
            infoFlagsOut: nil
        )
    }

    private func handleSampleBuffer(_ sampleBuffer: CMSampleBuffer) {
        guard let dataBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }

        var annexB = Data()
        let startCode: [UInt8] = [0x00, 0x00, 0x00, 0x01]

        let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[CFString: Any]]
        let isKeyframe = !(attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool ?? false)

        if isKeyframe, let formatDesc = CMSampleBufferGetFormatDescription(sampleBuffer) {
            var spsPtr: UnsafePointer<UInt8>?
            var spsLen: Int = 0
            if CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
                formatDesc, parameterSetIndex: 0, parameterSetPointerOut: &spsPtr,
                parameterSetSizeOut: &spsLen, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil
            ) == noErr, let ptr = spsPtr {
                annexB.append(contentsOf: startCode)
                annexB.append(ptr, count: spsLen)
            }

            var ppsPtr: UnsafePointer<UInt8>?
            var ppsLen: Int = 0
            if CMVideoFormatDescriptionGetH264ParameterSetAtIndex(
                formatDesc, parameterSetIndex: 1, parameterSetPointerOut: &ppsPtr,
                parameterSetSizeOut: &ppsLen, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil
            ) == noErr, let ptr = ppsPtr {
                annexB.append(contentsOf: startCode)
                annexB.append(ptr, count: ppsLen)
            }
        }

        var totalLen = 0
        var dataPtr: UnsafeMutablePointer<Int8>?
        guard CMBlockBufferGetDataPointer(dataBuffer, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &totalLen, dataPointerOut: &dataPtr) == kCMBlockBufferNoErr,
              let base = dataPtr else { return }

        var offset = 0
        while offset + 4 <= totalLen {
            var naluLen: UInt32 = 0
            memcpy(&naluLen, base.advanced(by: offset), 4)
            naluLen = CFSwapInt32BigToHost(naluLen)
            offset += 4
            if offset + Int(naluLen) > totalLen { break }

            annexB.append(contentsOf: startCode)
            base.advanced(by: offset).withMemoryRebound(to: UInt8.self, capacity: Int(naluLen)) { u8Ptr in
                annexB.append(u8Ptr, count: Int(naluLen))
            }
            offset += Int(naluLen)
        }

        if !annexB.isEmpty {
            onEncoded(annexB)
        }
    }
}

// ── ScreenCaptureKit 60fps Capture -> VideoToolbox H.264 ─────────────────────
final class ScreenStreamer: NSObject, SCStreamOutput, SCStreamDelegate {
    private let tcpServer: TcpServer
    private let targetDisplayID: CGDirectDisplayID
    private let videoQueue = DispatchQueue(label: "dispp.capture.video", qos: .userInteractive)
    private var stream: SCStream?
    private var encoder: H264Encoder?
    private var encWidth: UInt16 = 0
    private var encHeight: UInt16 = 0

    init(tcpServer: TcpServer, targetDisplayID: CGDirectDisplayID) {
        self.tcpServer = tcpServer
        self.targetDisplayID = targetDisplayID
        super.init()
        tcpServer.onClientConnected = { [weak self] in
            self?.encoder?.requestKeyframe()
        }
    }

    func start() async {
        // Give macOS a moment to register a newly created virtual display in ScreenCaptureKit
        var chosenDisplay: SCDisplay?
        for _ in 0..<10 {
            if let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true) {
                if let match = content.displays.first(where: { $0.displayID == targetDisplayID }) {
                    chosenDisplay = match
                    break
                }
            }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }

        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            guard let display = chosenDisplay ?? content.displays.first else {
                print("[Screen] No display found!")
                return
            }

            let filter = SCContentFilter(display: display, excludingWindows: [])
            let config = SCStreamConfiguration()
            // Match exact display aspect ratio at 2x Retina pixels (capped at MAX_WIDTH) so S Pen hits 1:1
            let rawW = CGFloat(display.width * 2)
            let rawH = CGFloat(display.height * 2)
            let scale = rawW > MAX_WIDTH ? MAX_WIDTH / rawW : 1.0
            let w = Int(rawW * scale) & ~15
            let h = Int(rawH * scale) & ~15
            encWidth = UInt16(w)
            encHeight = UInt16(h)

            config.width = w
            config.height = h
            config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(TARGET_FPS))
            config.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
            config.showsCursor = true
            config.queueDepth = 2

            encoder = H264Encoder(width: Int32(w), height: Int32(h)) { [weak self] annexB in
                guard let self = self else { return }
                self.tcpServer.sendH264Frame(annexB, width: self.encWidth, height: self.encHeight)
            }

            let scStream = SCStream(filter: filter, configuration: config, delegate: self)
            try scStream.addStreamOutput(self, type: .screen, sampleHandlerQueue: videoQueue)
            try await scStream.startCapture()
            self.stream = scStream
            print("[Screen] Hardware H.264 capturing display \(display.displayID) (\(w)x\(h) @ \(TARGET_FPS)fps)")
        } catch {
            print("[Screen] Capture failed: \(error.localizedDescription)")
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, tcpServer.hasClient else { return }
        guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        encoder?.encode(pixelBuffer: pixelBuffer, pts: pts)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        print("[Screen] Stream stopped: \(error.localizedDescription)")
    }
}

// ── Main Entry ───────────────────────────────────────────────────────────────
setbuf(stdout, nil)

print("")
print("  DisppHost — Hardware H.264 60fps Mac Display + USB S Pen")
print("  ─────────────────────────────────────────────────────────")

if AXIsProcessTrusted() {
    print("  [OK] Accessibility permission granted (S Pen cursor control active)")
} else {
    print("  [!!] Accessibility permission NOT granted yet.")
    let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    _ = AXIsProcessTrustedWithOptions(opts)
}

// Keep strong reference to virtual display for lifetime of DisppHost
var virtualDisplay: CGVirtualDisplay? = nil
var targetDisplayID: CGDirectDisplayID = CGMainDisplayID()

if EXTEND_MODE {
    if let vd = createVirtualTabletDisplay() {
        virtualDisplay = vd
        targetDisplayID = vd.displayID
        let b = CGDisplayBounds(targetDisplayID)
        print("  [OK] Extended Virtual Display created! (ID \(targetDisplayID), \(Int(b.width))x\(Int(b.height)) at \(Int(b.origin.x)),\(Int(b.origin.y)))")
        print("       Drag any PDF window onto your tablet screen — or pass --mirror to mirror instead.")
    } else {
        print("  [!!] Could not create virtual display — falling back to Mirror mode.")
    }
} else {
    print("  [OK] Mirror mode (capturing main Mac display)")
}

let inputController = MacInputController(targetDisplayID: targetDisplayID)
let tcpServer = TcpServer(port: PORT, inputController: inputController)
tcpServer.start()

let usbTunnel = UsbTunnelManager(port: PORT)
usbTunnel.start()

let streamer = ScreenStreamer(tcpServer: tcpServer, targetDisplayID: targetDisplayID)
Task {
    await streamer.start()
}

RunLoop.main.run()
