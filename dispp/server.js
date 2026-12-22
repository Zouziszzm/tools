const express = require('express');
const http = require('http');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { WebSocketServer } = require('ws');
const { UsbBridge } = require('./usb-bridge');
const { InputBridge } = require('./input-bridge');

const PORT = parseInt(process.env.PORT || '3456', 10);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/tablet', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tablet.html'));
});

function getLocalLanIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

// REST API
app.get('/api/status', async (_req, res) => {
  const ip = getLocalLanIp();
  const wifiUrl = `http://${ip}:${PORT}/tablet`;
  const usbUrl = `http://localhost:${PORT}/tablet`;
  let qrDataUrl = '';
  try {
    qrDataUrl = await QRCode.toDataURL(wifiUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#111827', light: '#ffffff' },
    });
  } catch {
    // ignore
  }
  inputBridge.checkStatus();
  res.json({
    port: PORT,
    wifiUrl,
    usbUrl,
    qrDataUrl,
    usb: usbBridge.getStatus(),
    input: inputBridge.getStatus(),
    clients: getClientSummary(),
    stream: streamState,
  });
});

app.post('/api/usb/refresh', async (_req, res) => {
  const status = await usbBridge.refresh();
  res.json(status);
});

app.post('/api/usb/launch', async (req, res) => {
  try {
    const result = await usbBridge.launchOnTablet(req.body?.serial);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/accessibility/prompt', (_req, res) => {
  inputBridge.promptPermission();
  inputBridge.openAccessibilitySettings();
  setTimeout(() => {
    inputBridge.checkStatus();
    res.json(inputBridge.getStatus());
  }, 400);
});

app.post('/api/accessibility/check', (_req, res) => {
  inputBridge.checkStatus();
  setTimeout(() => res.json(inputBridge.getStatus()), 150);
});

// HTTP + WebSocket Server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 * 1024 });

const clients = new Map(); // ws -> { id, role: 'mac' | 'tablet' }
const streamState = {
  sharing: false,
  width: 0,
  height: 0,
  mode: 'usb-ws', // 'usb-ws' | 'webrtc'
};

function getClientSummary() {
  let mac = 0;
  let tablet = 0;
  for (const meta of clients.values()) {
    if (meta.role === 'tablet') tablet++;
    else mac++;
  }
  return { mac, tablet, total: mac + tablet };
}

function broadcastJson(payload, excludeWs = null, targetRole = null) {
  const data = JSON.stringify(payload);
  for (const [ws, meta] of clients.entries()) {
    if (ws === excludeWs || ws.readyState !== 1) continue;
    if (targetRole && meta.role !== targetRole) continue;
    ws.send(data);
  }
}

wss.on('connection', (ws) => {
  const clientId = crypto.randomBytes(4).toString('hex');
  clients.set(ws, { id: clientId, role: 'mac' });

  ws.send(
    JSON.stringify({
      type: 'init',
      clientId,
      usb: usbBridge.getStatus(),
      input: inputBridge.getStatus(),
      clients: getClientSummary(),
      stream: streamState,
    })
  );

  ws.on('message', (data, isBinary) => {
    const meta = clients.get(ws);

    // Binary frames = live Mac screen capture frames -> relay to tablets with backpressure protection
    if (isBinary) {
      for (const [clientWs, clientMeta] of clients.entries()) {
        if (
          clientWs !== ws &&
          clientMeta.role === 'tablet' &&
          clientWs.readyState === 1 &&
          clientWs.bufferedAmount < 512 * 1024
        ) {
          clientWs.send(data, { binary: true });
        }
      }
      return;
    }

    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'hello': {
        if (meta && (msg.role === 'tablet' || msg.role === 'mac')) {
          meta.role = msg.role;
          broadcastJson({ type: 'clients:update', clients: getClientSummary() });
          // If tablet just connected while Mac is sharing in WebRTC mode, tell Mac to offer
          if (msg.role === 'tablet' && streamState.sharing) {
            broadcastJson({ type: 'tablet:ready', tabletId: clientId }, ws, 'mac');
          }
        }
        break;
      }

      case 'stream:state': {
        streamState.sharing = Boolean(msg.sharing);
        streamState.width = msg.width || 0;
        streamState.height = msg.height || 0;
        streamState.mode = msg.mode || streamState.mode;
        broadcastJson({ type: 'stream:state', stream: streamState }, ws);
        break;
      }

      case 'rtc:offer':
      case 'rtc:answer':
      case 'rtc:ice': {
        // Relay WebRTC signaling between Mac and Tablet
        const target = meta?.role === 'mac' ? 'tablet' : 'mac';
        broadcastJson({ ...msg, senderId: clientId }, ws, target);
        break;
      }

      case 'input': {
        // S Pen / touch remote control from tablet -> native macOS CGEvent
        inputBridge.handleInput(msg);
        break;
      }

      case 'control:toggle': {
        inputBridge.setEnabled(msg.enabled);
        break;
      }
    }
  });

  ws.on('close', () => {
    const meta = clients.get(ws);
    clients.delete(ws);
    if (meta?.role === 'mac' && streamState.sharing) {
      // Check if any mac host remains
      const summary = getClientSummary();
      if (summary.mac === 0) {
        streamState.sharing = false;
        broadcastJson({ type: 'stream:state', stream: streamState });
      }
    }
    broadcastJson({ type: 'clients:update', clients: getClientSummary() });
  });
});

// Start USB Bridge & Native macOS Input Bridge
const usbBridge = new UsbBridge(PORT, (usbStatus) => {
  broadcastJson({ type: 'usb:status', usb: usbStatus });
});
usbBridge.startPolling(3000);

const inputBridge = new InputBridge((inputStatus) => {
  broadcastJson({ type: 'input:status', input: inputStatus });
});
inputBridge.start();

// Re-check Accessibility permission every 5s if not yet granted
setInterval(() => {
  if (!inputBridge.getStatus().trusted) {
    inputBridge.checkStatus();
  }
}, 5000);

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalLanIp();
  console.log('');
  console.log('  Dispp — Mac Screen Share + Tablet S Pen Control');
  console.log('  ────────────────────────────────────────────────');
  console.log(`  Mac host:     http://localhost:${PORT}`);
  console.log(`  Tablet (USB): http://localhost:${PORT}/tablet`);
  console.log(`  Tablet (WiFi):http://${ip}:${PORT}/tablet`);
  console.log('  ────────────────────────────────────────────────');
  console.log('');
});
