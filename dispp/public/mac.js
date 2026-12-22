const els = {
  pillTablet: document.getElementById('pill-tablet'),
  pillTabletLabel: document.getElementById('pill-tablet-label'),
  pillAccess: document.getElementById('pill-access'),
  pillAccessLabel: document.getElementById('pill-access-label'),
  streamMode: document.getElementById('stream-mode'),
  streamQuality: document.getElementById('stream-quality'),
  previewVideo: document.getElementById('preview-video'),
  previewPlaceholder: document.getElementById('preview-placeholder'),
  btnShareBig: document.getElementById('btn-share-big'),
  btnShare: document.getElementById('btn-share'),
  btnStop: document.getElementById('btn-stop'),
  chkControl: document.getElementById('chk-control'),
  streamStats: document.getElementById('stream-stats'),
  accessCard: document.getElementById('access-card'),
  accessStatusText: document.getElementById('access-status-text'),
  btnAccessOpen: document.getElementById('btn-access-open'),
  btnAccessCheck: document.getElementById('btn-access-check'),
  usbStatusArea: document.getElementById('usb-status-area'),
  usbUrlBox: document.getElementById('usb-url-box'),
  btnUsbLaunch: document.getElementById('btn-usb-launch'),
  btnUsbRefresh: document.getElementById('btn-usb-refresh'),
  usbHelp: document.getElementById('usb-help'),
  wifiQr: document.getElementById('wifi-qr'),
  wifiUrlBox: document.getElementById('wifi-url-box'),
  toast: document.getElementById('toast'),
};

let ws = null;
let mediaStream = null;
let captureRunning = false;
let captureCanvas = document.createElement('canvas');
let captureCtx = captureCanvas.getContext('2d', { alpha: false });
let pc = null;
let framesSent = 0;
let fpsInterval = null;
let tabletCount = 0;

let toastTimer = null;
function showToast(msg, ms = 2800) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

// ── WebSocket ────────────────────────────────────────────────────────────────
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}`);

  ws.addEventListener('open', () => {
    wsSend({ type: 'hello', role: 'mac' });
    if (mediaStream) announceStream(true);
  });

  ws.addEventListener('close', () => {
    setTimeout(connectWS, 1500);
  });

  ws.addEventListener('message', async (ev) => {
    if (typeof ev.data !== 'string') return;
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    switch (msg.type) {
      case 'init':
        updateClients(msg.clients);
        renderUsbStatus(msg.usb);
        renderInputStatus(msg.input);
        break;
      case 'clients:update':
        updateClients(msg.clients);
        break;
      case 'usb:status':
        renderUsbStatus(msg.usb);
        break;
      case 'input:status':
        renderInputStatus(msg.input);
        break;
      case 'tablet:ready':
        if (mediaStream && els.streamMode.value === 'webrtc') {
          startWebRTCOffer();
        }
        break;
      case 'rtc:answer':
        if (pc && msg.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        }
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

function updateClients(clients) {
  tabletCount = clients?.tablet || 0;
  els.pillTablet.classList.toggle('connected', tabletCount > 0);
  els.pillTabletLabel.textContent =
    tabletCount > 0 ? `Tablet Connected (${tabletCount})` : 'Waiting for tablet…';
}

function renderInputStatus(input) {
  if (!input) return;
  if (input.trusted) {
    els.pillAccess.classList.add('connected');
    els.pillAccessLabel.textContent = 'S Pen Control Ready';
    els.accessStatusText.innerHTML = `<span style="color:var(--success)">✓ Accessibility granted</span> (${input.screenWidth}×${input.screenHeight}). Your tablet S Pen can move & draw on your Mac!`;
    els.btnAccessOpen.style.display = 'none';
  } else {
    els.pillAccess.classList.remove('connected');
    els.pillAccessLabel.textContent = 'Accessibility Needed';
    els.accessStatusText.innerHTML = `<span style="color:var(--warn)">⚠️ Permission needed</span> so your tablet S Pen can move/click your Mac cursor. Click <b>Enable Accessibility</b> and toggle on your Terminal / Node app in System Settings.`;
    els.btnAccessOpen.style.display = 'inline-flex';
  }
}

function renderUsbStatus(usb) {
  if (!usb) return;
  els.usbUrlBox.textContent = usb.usbUrl || `http://localhost:${location.port || 3456}/tablet`;

  if (!usb.adbInstalled) {
    els.btnUsbLaunch.disabled = true;
    els.usbStatusArea.innerHTML = `<span style="color:var(--warn)">⚠️ adb not found.</span> Run <code>brew install android-platform-tools</code>`;
    return;
  }

  const ready = (usb.devices || []).filter((d) => d.state === 'device');
  const unauth = (usb.devices || []).filter((d) => d.state === 'unauthorized');

  if (ready.length > 0) {
    els.btnUsbLaunch.disabled = false;
    els.usbStatusArea.innerHTML = ready
      .map(
        (d) =>
          `<div class="device-item"><span>📱 <b>${d.model}</b></span><span style="color:var(--success)">● USB Ready</span></div>`
      )
      .join('');
    els.usbHelp.textContent =
      'USB tunnel active! Click "Open on USB Tablet" to launch the mirror on your tablet.';
  } else if (unauth.length > 0) {
    els.btnUsbLaunch.disabled = true;
    els.usbStatusArea.innerHTML = `<span style="color:var(--warn)">🔒 Tap <b>Allow USB debugging</b> on your tablet, then click Refresh.</span>`;
    els.usbHelp.textContent = '';
  } else {
    els.btnUsbLaunch.disabled = true;
    els.usbStatusArea.innerHTML = `<span class="muted">Plug in your Samsung tablet with a USB cable (with USB Debugging enabled).</span>`;
    els.usbHelp.textContent = '';
  }
}

async function fetchInitialStatus() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    els.wifiUrlBox.textContent = data.wifiUrl;
    if (data.qrDataUrl) els.wifiQr.src = data.qrDataUrl;
    renderUsbStatus(data.usb);
    renderInputStatus(data.input);
    updateClients(data.clients);
  } catch {}
}

// ── Screen Capture & Streaming ───────────────────────────────────────────────
function getQualitySettings() {
  const q = els.streamQuality.value;
  if (q === 'ultra') return { maxWidth: 1920, jpegQuality: 0.86, targetFps: 30 };
  if (q === 'balanced') return { maxWidth: 1280, jpegQuality: 0.70, targetFps: 40 };
  return { maxWidth: 1600, jpegQuality: 0.80, targetFps: 35 }; // high (crisp text)
}

function announceStream(sharing) {
  const track = mediaStream?.getVideoTracks?.()[0];
  const settings = track?.getSettings?.() || {};
  wsSend({
    type: 'stream:state',
    sharing,
    width: settings.width || els.previewVideo.videoWidth || 0,
    height: settings.height || els.previewVideo.videoHeight || 0,
    mode: els.streamMode.value,
  });
}

async function startScreenShare() {
  try {
    mediaStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 60, max: 60 },
        cursor: 'always',
      },
      audio: false,
    });
  } catch (err) {
    showToast('Screen share cancelled');
    return;
  }

  const videoTrack = mediaStream.getVideoTracks()[0];
  videoTrack.addEventListener('ended', stopScreenShare);

  els.previewVideo.srcObject = mediaStream;
  els.previewVideo.style.display = 'block';
  els.previewPlaceholder.style.display = 'none';
  els.btnShare.style.display = 'none';
  els.btnStop.style.display = 'inline-flex';

  await new Promise((resolve) => {
    if (els.previewVideo.videoWidth > 0) return resolve();
    els.previewVideo.onloadedmetadata = resolve;
  });

  announceStream(true);
  startActiveTransport();
  showToast('Mac screen sharing started!');
}

function stopScreenShare() {
  captureRunning = false;
  if (fpsInterval) {
    clearInterval(fpsInterval);
    fpsInterval = null;
  }
  if (pc) {
    pc.close();
    pc = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  els.previewVideo.srcObject = null;
  els.previewVideo.style.display = 'none';
  els.previewPlaceholder.style.display = 'flex';
  els.btnShare.style.display = 'inline-flex';
  els.btnStop.style.display = 'none';
  els.streamStats.textContent = 'Idle';
  announceStream(false);
}

function startActiveTransport() {
  captureRunning = false;
  if (pc) {
    pc.close();
    pc = null;
  }
  if (fpsInterval) {
    clearInterval(fpsInterval);
    fpsInterval = null;
  }

  if (!mediaStream) return;
  announceStream(true);

  if (els.streamMode.value === 'webrtc') {
    els.streamStats.textContent = 'WebRTC 60fps ready (waiting for tablet)…';
    if (tabletCount > 0) startWebRTCOffer();
  } else {
    startUsbFrameLoop();
  }
}

function startUsbFrameLoop() {
  captureRunning = true;
  framesSent = 0;

  fpsInterval = setInterval(() => {
    const v = els.previewVideo;
    els.streamStats.textContent = `USB Direct • ${framesSent} fps • ${v.videoWidth}×${v.videoHeight}`;
    framesSent = 0;
  }, 1000);

  let encoding = false;
  const tick = () => {
    if (!captureRunning || !mediaStream) return;
    const { maxWidth, jpegQuality, targetFps } = getQualitySettings();
    const intervalMs = Math.round(1000 / targetFps);

    if (
      !encoding &&
      tabletCount > 0 &&
      ws &&
      ws.readyState === WebSocket.OPEN &&
      ws.bufferedAmount < 400 * 1024 &&
      els.previewVideo.videoWidth > 0
    ) {
      encoding = true;
      const vw = els.previewVideo.videoWidth;
      const vh = els.previewVideo.videoHeight;
      const scale = vw > maxWidth ? maxWidth / vw : 1;
      const cw = Math.round(vw * scale);
      const ch = Math.round(vh * scale);

      if (captureCanvas.width !== cw || captureCanvas.height !== ch) {
        captureCanvas.width = cw;
        captureCanvas.height = ch;
      }

      captureCtx.drawImage(els.previewVideo, 0, 0, cw, ch);
      captureCanvas.toBlob(
        (blob) => {
          encoding = false;
          if (blob && captureRunning && ws && ws.readyState === WebSocket.OPEN) {
            ws.send(blob);
            framesSent++;
          }
        },
        'image/jpeg',
        jpegQuality
      );
    }

    setTimeout(tick, intervalMs);
  };

  tick();
}

async function startWebRTCOffer() {
  if (!mediaStream) return;
  if (pc) pc.close();
  pc = new RTCPeerConnection({ iceServers: [] });

  mediaStream.getTracks().forEach((track) => pc.addTrack(track, mediaStream));

  pc.onicecandidate = (e) => {
    if (e.candidate) {
      wsSend({ type: 'rtc:ice', candidate: e.candidate });
    }
  };

  pc.onconnectionstatechange = () => {
    els.streamStats.textContent = `WebRTC • ${pc.connectionState}`;
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  wsSend({ type: 'rtc:offer', sdp: pc.localDescription });
}

// ── UI Event Wiring ──────────────────────────────────────────────────────────
els.btnShare.addEventListener('click', startScreenShare);
els.btnShareBig.addEventListener('click', startScreenShare);
els.btnStop.addEventListener('click', stopScreenShare);

els.streamMode.addEventListener('change', () => {
  if (mediaStream) startActiveTransport();
});

els.chkControl.addEventListener('change', () => {
  wsSend({ type: 'control:toggle', enabled: els.chkControl.checked });
});

els.btnAccessOpen.addEventListener('click', async () => {
  const res = await fetch('/api/accessibility/prompt', { method: 'POST' });
  const data = await res.json();
  renderInputStatus(data);
  showToast('Opened macOS Accessibility settings');
});

els.btnAccessCheck.addEventListener('click', async () => {
  const res = await fetch('/api/accessibility/check', { method: 'POST' });
  const data = await res.json();
  renderInputStatus(data);
  showToast(data.trusted ? 'Accessibility permission active!' : 'Not granted yet');
});

els.btnUsbRefresh.addEventListener('click', async () => {
  const res = await fetch('/api/usb/refresh', { method: 'POST' });
  const usb = await res.json();
  renderUsbStatus(usb);
  showToast('USB devices refreshed');
});

els.btnUsbLaunch.addEventListener('click', async () => {
  try {
    const res = await fetch('/api/usb/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not launch on tablet');
    showToast(`Opened Dispp on ${data.model}!`);
  } catch (err) {
    showToast(err.message, 4000);
  }
});

fetchInitialStatus();
connectWS();
