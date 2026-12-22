# Dispp — Native Mac Screen Share + Native Android S Pen App (USB Wire)

Zero browser. Zero WebSocket. Pure native **Swift Mac Host** + pure native **Android APK** talking directly over a raw TCP socket through your USB cable (`adb reverse`).

## 1. Install the Android App on Your Tablet (One-Time)

1. Enable **USB Debugging** on your Samsung tablet:
   - **Settings → About tablet → Software information** → tap **Build number** 7 times
   - **Settings → Developer options** → turn on **USB debugging**
2. Plug your tablet into your Mac with the USB cable and tap **Allow** on the tablet's USB debugging prompt.
3. Run:
   ```bash
   ./install-tablet.sh
   ```
   *(This installs `android-app/build/Dispp.apk` directly onto your tablet. You can also copy `Dispp.apk` onto your tablet and tap it to install.)*

## 2. Run Dispp on Your Mac & Connect

1. Start the native Mac host:
   ```bash
   ./start-mac.sh
   ```
2. On first run, grant your Terminal two macOS permissions in **System Settings → Privacy & Security**:
   - **Screen & System Audio Recording** (so `DisppHost` can capture your Mac screen at 40fps)
   - **Accessibility** (so your S Pen can move/click/draw with your Mac cursor)
3. Open the **Dispp** app on your Samsung tablet (with the USB cable plugged in) — it connects automatically over USB!
4. Open **Preview, Acrobat, Chrome, GoodNotes, or any PDF viewer** on your Mac, pick its pen/markup tool, and write directly with your S Pen.

## S Pen & Touch Controls in the Android App
- **S Pen Hover:** Moves the Mac cursor live before you touch the screen.
- **S Pen Touch & Drag:** Writes/draws natively on your Mac with hardware pressure.
- **S Pen Side Button + Tap:** Right-click on Mac.
- **Palm Rejection:** Resting your palm on the tablet never draws on your Mac.
- **Top-Right Pill:**
  - `Fingers: Zoom` — Pinch-zoom (up to 4×) & pan on the tablet to write neatly on small PDF text.
  - `Fingers: Scroll` — Slide finger to scroll your Mac PDF viewer.
  - `Fingers: Off` — Ignore all finger/palm touches completely.
  - `100%` — Reset zoom.
  - `⚙` — Hide/show the floating pill.
