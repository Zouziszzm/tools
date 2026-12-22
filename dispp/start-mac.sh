#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x "mac-host/DisppHost" ]; then
  echo "Compiling native Swift Mac host..."
  swiftc -O -module-cache-path /tmp/swift-cache \
    -import-objc-header mac-host/CGVirtualDisplay.h \
    -framework ScreenCaptureKit \
    -framework VideoToolbox \
    -framework CoreMedia \
    -framework CoreGraphics \
    -framework ApplicationServices \
    mac-host/DisppHost.swift -o mac-host/DisppHost
fi

exec ./mac-host/DisppHost "$@"
