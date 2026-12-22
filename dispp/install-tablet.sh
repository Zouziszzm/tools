#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

APK="android-app/build/Dispp.apk"
if [ ! -f "$APK" ]; then
  echo "Building Dispp.apk..."
  ./android-app/build-apk.sh
fi

echo "Checking for USB-connected Android tablet..."
adb devices
echo ""
echo "Installing Dispp.apk onto your tablet over USB..."
adb install -r "$APK"
echo ""
echo "Done! Dispp is installed on your tablet."
echo "Now run ./start-mac.sh on your Mac and open the Dispp app on your tablet!"
