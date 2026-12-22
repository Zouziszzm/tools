#!/usr/bin/env bash
set -euo pipefail

exec scrcpy \
  --video-bit-rate 16M \
  --max-fps 60 \
  --no-audio \
  --stay-awake \
  --no-window-aspect-ratio-lock \
  --render-fit=letterbox \
  --shortcut-mod=lsuper,lalt \
  --window-title "Dispp" \
  "$@"
