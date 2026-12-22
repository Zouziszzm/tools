// Register service worker for fullscreen PWA installation
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

const els = {
  stage: document.getElementById('tablet-stage'),
  transform: document.getElementById('mirror-transform'),
  canvas: document.getElementById('mirror-canvas'),
  video: document.getElementById('mirror-video'),
  waiting: document.getElementById('waiting-overlay'),
  waitingTitle: document.getElementById('waiting-title'),
  connBadge: document.getElementById('tablet-conn-badge'),
  connText: document.getElementById('tablet-conn-text'),
  hudToggle: document.getElementById('hud-toggle'),
  hudItems: document.getElementById('hud-items'),
  fingerMode: document.getElementById('finger-mode'),
  btnResetZoom: document.getElementById('btn-reset-zoom'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  hudFps: document.getElementById('hud-fps'),
  toast: document.getElementById('toast'),
};

const ctx = els.canvas.getContext('2d', { alpha: false });

let ws = null;
let pc = null;
let streamMode = 'usb-ws';
let isSharing = false;
let framesReceived = 0;
let renderingFrame = false;

// Local tablet zoom/pan transform (so you can pinch-zoom in on your Mac screen to write neatly!)
let viewScale = 1;
let viewX = 0;
let viewY = 0;

function applyTransform() {
  els.transform.style.transform = `translate(${viewX}px, ${viewY}px) scale(${viewScale})`;
  els.btnResetZoom.textContent = `${Math.round(viewScale * 100)}%`;
}

function resetView() {
  viewScale = 1;
  viewX = 0;
  viewY = 0;
  applyTransform();
}

let toastTimer = null;
function showToast(msg, ms = 2200) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

// FPS counter
setInterval(() => {
  els.hudFps.textContent = `${framesReceived} fps`;
  framesReceived = 0;
}, 1000);

// ── WebSocket ────────────────────────────────────────────────────────────────
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);
  ws.binaryType = 'blob';

  ws.addEventListener('open', () => {
    wsSend({ type: 'hello', role: 'tablet' });
    els.connBadge.classList.add('connected');
    els.connText.textContent = 'Connected to Mac';
  });

  ws.addEventListener('close', () => {
    els.connBadge.classList.remove('connected');
    els.connText.textContent = 'Reconnecting…';
    setTimeout(connectWS, 1200);
  });

  ws.addEventListener('message', async (ev) => {
    // Binary frame = live Mac screen JPEG
    if (ev.data instanceof Blob) {
      if (renderingFrame) return; // drop stale frame if still decoding
      renderingFrame = true;
      try {
        const bitmap = await createImageBitmap(ev.data);
        if (els.canvas.width !== bitmap.width || els.canvas.height !== bitmap.height) {
          els.canvas.width = bitmap.width;
          els.canvas.height = bitmap.height;
        }
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        framesReceived++;
        if (!isSharing) setSharingUI(true, 'usb-ws');
      } catch {
        // ignore decode error
      } finally {
        renderingFrame = false;
      }
      return;
    }

    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    switch (msg.type) {
      case 'init':
      case 'stream:state': {
        const st = msg.stream;
        if (st) setSharingUI(st.sharing, st.mode);
        break;
      }
      case 'rtc:offer':
        await handleRtcOffer(msg.sdp);
        break;
      case 'rtc:ice':
        if (pc && msg.candidate) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {}
        }
        break;
    }
  });
}

function wsSend(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function setSharingUI(sharing, mode) {
  isSharing = Boolean(sharing);
  streamMode = mode || streamMode;
  els.waiting.style.display = isSharing ? 'none' : 'flex';
  if (streamMode === 'webrtc') {
    els.canvas.style.display = 'none';
    els.video.style.display = 'block';
  } else {
    els.video.style.display = 'none';
    els.canvas.style.display = 'block';
  }
}

async function handleRtcOffer(sdp) {
  if (pc) pc.close();
  pc = new RTCPeerConnection({ iceServers: [] });
  pc.ontrack = (e) => {
    els.video.srcObject = e.streams[0];
    setSharingUI(true, 'webrtc');
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) {
      wsSend({ type: 'rtc:ice', candidate: e.candidate });
    }
  };
  await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  wsSend({ type: 'rtc:answer', sdp: pc.localDescription });
}

// ── Pixel-Accurate Coordinate Mapping (Tablet -> Mac Screen 0..1) ────────────
function getActiveMediaRect() {
  const el = streamMode === 'webrtc' ? els.video : els.canvas;
  const rect = el.getBoundingClientRect();
  const intrinsicW = streamMode === 'webrtc' ? els.video.videoWidth : els.canvas.width;
  const intrinsicH = streamMode === 'webrtc' ? els.video.videoHeight : els.canvas.height;
  if (!intrinsicW || !intrinsicH || !rect.width || !rect.height) return null;

  // object-fit: contain letterboxing math
  const mediaAspect = intrinsicW / intrinsicH;
  const boxAspect = rect.width / rect.height;

  let drawW, drawH, offsetX, offsetY;
  if (boxAspect > mediaAspect) {
    drawH = rect.height;
    drawW = drawH * mediaAspect;
    offsetX = (rect.width - drawW) / 2;
    offsetY = 0;
  } else {
    drawW = rect.width;
    drawH = drawW / mediaAspect;
    offsetX = 0;
    offsetY = (rect.height - drawH) / 2;
  }

  return {
    left: rect.left + offsetX,
    top: rect.top + offsetY,
    width: drawW,
    height: drawH,
  };
}

function clientToNormalizedMac(clientX, clientY) {
  const r = getActiveMediaRect();
  if (!r) return null;
  const x = (clientX - r.left) / r.width;
  const y = (clientY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

// ── S Pen & Multi-Touch Handling ─────────────────────────────────────────────
let penPointerId = null;
let lastMoveSent = 0;
const activeTouches = new Map(); // pointerId -> { x, y }
let pinchStartDist = 0;
let pinchStartScale = 1;
let lastPanMid = null;
let lastScrollY = null;
let lastScrollX = null;

function sendInput(payload) {
  wsSend({ type: 'input', ...payload });
}

els.stage.addEventListener('pointerdown', (e) => {
  // Ignore taps on the floating HUD
  if (e.target.closest('#floating-hud')) return;
  if (!isSharing) return;

  const isPen = e.pointerType === 'pen';
  const mode = els.fingerMode.value;

  // 1. S Pen (or mouse/touch when in touch-click mode) -> controls Mac cursor directly!
  if (isPen || e.pointerType === 'mouse' || mode === 'touch-click') {
    e.preventDefault();
    const pt = clientToNormalizedMac(e.clientX, e.clientY);
    if (!pt) return;

    penPointerId = e.pointerId;
    els.stage.setPointerCapture(e.pointerId);

    // S Pen side button (barrel button) -> Right click on Mac
    const isBarrel = isPen && ((e.buttons & 32) !== 0 || e.button === 5);
    if (isBarrel || e.button === 2) {
      sendInput({ action: 'rclick', x: pt.x, y: pt.y });
      penPointerId = null;
      return;
    }

    const pressure = isPen && e.pressure > 0 ? e.pressure : 0.5;
    sendInput({ action: 'down', x: pt.x, y: pt.y, p: pressure });
    return;
  }

  // 2. Touch (fingers) -> Palm rejection / Pinch-Zoom / Mac Scroll
  if (e.pointerType === 'touch') {
    if (mode === 'ignore') return;
    e.preventDefault();
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (mode === 'zoom') {
      if (activeTouches.size === 2) {
        const pts = [...activeTouches.values()];
        pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStartScale = viewScale;
        lastPanMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      } else if (activeTouches.size === 1) {
        lastPanMid = { x: e.clientX, y: e.clientY };
      }
    } else if (mode === 'scroll') {
      lastScrollX = e.clientX;
      lastScrollY = e.clientY;
    }
  }
});

els.stage.addEventListener('pointermove', (e) => {
  if (!isSharing) return;

  // S Pen Hover (not touching screen) -> moves Mac cursor live!
  if (e.pointerType === 'pen' && penPointerId === null && e.buttons === 0) {
    const now = performance.now();
    if (now - lastMoveSent < 12) return;
    lastMoveSent = now;
    const pt = clientToNormalizedMac(e.clientX, e.clientY);
    if (pt) sendInput({ action: 'move', x: pt.x, y: pt.y });
    return;
  }

  // Active S Pen / Mouse drag -> draws on Mac!
  if (e.pointerId === penPointerId) {
    e.preventDefault();
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const lastEv = events[events.length - 1];
    const pt = clientToNormalizedMac(lastEv.clientX, lastEv.clientY);
    if (pt) {
      const pressure = e.pointerType === 'pen' && lastEv.pressure > 0 ? lastEv.pressure : 0.5;
      sendInput({ action: 'drag', x: pt.x, y: pt.y, p: pressure });
    }
    return;
  }

  // Touch gestures (Zoom/Pan tablet view OR Scroll Mac)
  if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
    e.preventDefault();
    const mode = els.fingerMode.value;
    activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (mode === 'zoom') {
      if (activeTouches.size === 2) {
        const pts = [...activeTouches.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        if (pinchStartDist > 0) {
          viewScale = Math.max(1, Math.min(4, pinchStartScale * (dist / pinchStartDist)));
        }
        if (lastPanMid) {
          viewX += mid.x - lastPanMid.x;
          viewY += mid.y - lastPanMid.y;
        }
        lastPanMid = mid;
        if (viewScale <= 1.02) {
          viewScale = 1;
          viewX = 0;
          viewY = 0;
        }
        applyTransform();
      } else if (activeTouches.size === 1 && viewScale > 1 && lastPanMid) {
        viewX += e.clientX - lastPanMid.x;
        viewY += e.clientY - lastPanMid.y;
        lastPanMid = { x: e.clientX, y: e.clientY };
        applyTransform();
      }
    } else if (mode === 'scroll' && lastScrollY !== null) {
      const dx = (e.clientX - lastScrollX) * 1.6;
      const dy = (e.clientY - lastScrollY) * 1.6;
      lastScrollX = e.clientX;
      lastScrollY = e.clientY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        sendInput({ action: 'scroll', dx, dy });
      }
    }
  }
});

function handlePointerEnd(e) {
  if (e.pointerId === penPointerId) {
    penPointerId = null;
    const pt = clientToNormalizedMac(e.clientX, e.clientY);
    if (pt) sendInput({ action: 'up', x: pt.x, y: pt.y });
    else sendInput({ action: 'up', x: 0.5, y: 0.5 });
  }
  if (activeTouches.has(e.pointerId)) {
    activeTouches.delete(e.pointerId);
    if (activeTouches.size === 0) {
      lastPanMid = null;
      lastScrollX = null;
      lastScrollY = null;
      pinchStartDist = 0;
    }
  }
}

els.stage.addEventListener('pointerup', handlePointerEnd);
els.stage.addEventListener('pointercancel', handlePointerEnd);
els.stage.addEventListener('contextmenu', (e) => e.preventDefault());

// ── HUD Controls ─────────────────────────────────────────────────────────────
els.hudToggle.addEventListener('click', () => {
  els.hudItems.classList.toggle('collapsed');
});

els.btnResetZoom.addEventListener('click', () => {
  resetView();
  showToast('Zoom reset to 100%');
});

els.btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

connectWS();
