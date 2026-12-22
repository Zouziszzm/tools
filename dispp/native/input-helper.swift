import Foundation
import CoreGraphics
import ApplicationServices

// Disable stdout buffering so Node receives responses immediately
setbuf(stdout, nil)

func getMainDisplayBounds() -> CGRect {
    return CGDisplayBounds(CGMainDisplayID())
}

func toScreenPoint(_ nx: Double, _ ny: Double) -> CGPoint {
    let bounds = getMainDisplayBounds()
    let clampedX = max(0.0, min(1.0, nx))
    let clampedY = max(0.0, min(1.0, ny))
    return CGPoint(
        x: bounds.origin.x + clampedX * bounds.size.width,
        y: bounds.origin.y + clampedY * bounds.size.height
    )
}

func postMouse(_ type: CGEventType, _ point: CGPoint, button: CGMouseButton = .left, pressure: Double? = nil) {
    guard let ev = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: button) else {
        return
    }
    if let p = pressure {
        ev.setDoubleValueField(.tabletEventPointPressure, value: max(0.0, min(1.0, p)))
    }
    ev.post(tap: .cghidEventTap)
}

func postScroll(_ dx: Int32, _ dy: Int32) {
    guard let ev = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0) else {
        return
    }
    ev.post(tap: .cghidEventTap)
}

func printStatus() {
    let trusted = AXIsProcessTrusted()
    let bounds = getMainDisplayBounds()
    print("STATUS \(trusted ? 1 : 0) \(Int(bounds.size.width)) \(Int(bounds.size.height))")
}

// Print initial status on startup
printStatus()

while let line = readLine() {
    let parts = line.split(separator: " ")
    guard let cmd = parts.first else { continue }

    switch cmd {
    case "STATUS":
        printStatus()

    case "PROMPT":
        let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(opts)
        printStatus()

    case "MOVE":
        if parts.count >= 3, let nx = Double(parts[1]), let ny = Double(parts[2]) {
            let pt = toScreenPoint(nx, ny)
            postMouse(.mouseMoved, pt)
        }

    case "DOWN":
        if parts.count >= 3, let nx = Double(parts[1]), let ny = Double(parts[2]) {
            let p = parts.count >= 4 ? Double(parts[3]) : nil
            let pt = toScreenPoint(nx, ny)
            postMouse(.leftMouseDown, pt, button: .left, pressure: p)
        }

    case "DRAG":
        if parts.count >= 3, let nx = Double(parts[1]), let ny = Double(parts[2]) {
            let p = parts.count >= 4 ? Double(parts[3]) : nil
            let pt = toScreenPoint(nx, ny)
            postMouse(.leftMouseDragged, pt, button: .left, pressure: p)
        }

    case "UP":
        if parts.count >= 3, let nx = Double(parts[1]), let ny = Double(parts[2]) {
            let pt = toScreenPoint(nx, ny)
            postMouse(.leftMouseUp, pt, button: .left)
        }

    case "RCLICK":
        if parts.count >= 3, let nx = Double(parts[1]), let ny = Double(parts[2]) {
            let pt = toScreenPoint(nx, ny)
            postMouse(.rightMouseDown, pt, button: .right)
            postMouse(.rightMouseUp, pt, button: .right)
        }

    case "SCROLL":
        if parts.count >= 3, let dx = Int32(parts[1]), let dy = Int32(parts[2]) {
            postScroll(dx, dy)
        }

    default:
        break
    }
}
