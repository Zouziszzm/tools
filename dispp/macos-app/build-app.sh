#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT_DIR/Dispp.app"
CONTENTS="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS/MacOS"
RES_DIR="$CONTENTS/Resources"

rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RES_DIR"

echo "1/3 Compiling native Swift launcher..."
swiftc -O -module-cache-path /tmp/swift-cache \
  -framework Cocoa \
  "$ROOT_DIR/macos-app/DisppLauncher.swift" \
  -o "$MACOS_DIR/Dispp"

echo "2/3 Generating macOS AppIcon.icns with crisp 'D'..."
swift -module-cache-path /tmp/swift-cache - "$RES_DIR/AppIcon.icns" <<'SWIFT'
import Cocoa
import Foundation

func renderPNG(size: Int) -> Data {
    let s = CGFloat(size)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: size,
        pixelsHigh: size,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

    // macOS-style rounded squircle background with subtle dark-navy gradient
    let inset = s * 0.08
    let rect = NSRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let radius = rect.width * 0.225
    let bgPath = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)

    let gradient = NSGradient(
        starting: NSColor(calibratedRed: 0.07, green: 0.10, blue: 0.17, alpha: 1.0),
        ending: NSColor(calibratedRed: 0.13, green: 0.18, blue: 0.29, alpha: 1.0)
    )!
    gradient.draw(in: bgPath, angle: 90)

    // Subtle cyan border highlight
    NSColor(calibratedRed: 0.22, green: 0.74, blue: 0.97, alpha: 0.55).setStroke()
    bgPath.lineWidth = max(1.5, s * 0.02)
    bgPath.stroke()

    // Crisp bold "D" centered
    let font = NSFont.systemFont(ofSize: s * 0.58, weight: .bold)
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: NSColor(calibratedRed: 0.22, green: 0.78, blue: 0.99, alpha: 1.0),
    ]
    let str = NSAttributedString(string: "D", attributes: attrs)
    let strSize = str.size()
    let drawPoint = NSPoint(
        x: (s - strSize.width) / 2.0,
        y: (s - strSize.height) / 2.0 - s * 0.015
    )
    str.draw(at: drawPoint)

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

var body = Data()
let entries: [(String, Int)] = [("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024)]
for (tag, sz) in entries {
    let png = renderPNG(size: sz)
    body.append(tag.data(using: .ascii)!)
    var len = UInt32(8 + png.count).bigEndian
    body.append(Data(bytes: &len, count: 4))
    body.append(png)
}

var icns = Data("icns".utf8)
var totalLen = UInt32(8 + body.count).bigEndian
icns.append(Data(bytes: &totalLen, count: 4))
icns.append(body)

try icns.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))

// Also save scrcpy.png and disconnected.png for SCRCPY_ICON_DIR so the running Dock icon shows "D"!
let resDir = URL(fileURLWithPath: CommandLine.arguments[1]).deletingLastPathComponent()
let png256 = renderPNG(size: 256)
try png256.write(to: resDir.appendingPathComponent("scrcpy.png"))
try png256.write(to: resDir.appendingPathComponent("disconnected.png"))
SWIFT

echo "3/3 Writing Info.plist..."
cat > "$CONTENTS/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Dispp</string>
  <key>CFBundleDisplayName</key>
  <string>Dispp</string>
  <key>CFBundleIdentifier</key>
  <string>com.dispp.mac</string>
  <key>CFBundleVersion</key>
  <string>1.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
  <key>CFBundleExecutable</key>
  <string>Dispp</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
</dict>
</plist>
PLIST

echo "SUCCESS! Built $APP_DIR"
