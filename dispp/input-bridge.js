const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

class InputBridge {
  constructor(onStatusChange) {
    this.onStatusChange = onStatusChange || (() => {});
    this.binPath = path.join(__dirname, 'native', 'input-helper');
    this.proc = null;
    this.status = {
      available: false,
      trusted: false,
      screenWidth: 0,
      screenHeight: 0,
    };
    this.enabled = true;
    this.buffer = '';
  }

  start() {
    if (!fs.existsSync(this.binPath)) {
      this.status.available = false;
      this.onStatusChange(this.getStatus());
      return;
    }

    this.proc = spawn(this.binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.status.available = true;

    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString();
      const lines = this.buffer.split('\n');
      this.buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('STATUS ')) {
          const parts = trimmed.split(/\s+/);
          this.status.trusted = parts[1] === '1';
          this.status.screenWidth = parseInt(parts[2] || '0', 10);
          this.status.screenHeight = parseInt(parts[3] || '0', 10);
          this.onStatusChange(this.getStatus());
        }
      }
    });

    this.proc.on('exit', () => {
      this.proc = null;
      this.status.available = false;
      this.onStatusChange(this.getStatus());
    });
  }

  sendRaw(line) {
    if (this.proc && this.proc.stdin && !this.proc.stdin.destroyed) {
      this.proc.stdin.write(line + '\n');
    }
  }

  checkStatus() {
    this.sendRaw('STATUS');
  }

  promptPermission() {
    this.sendRaw('PROMPT');
  }

  openAccessibilitySettings() {
    execFile('open', [
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    ]);
  }

  handleInput(msg) {
    if (!this.enabled || !this.proc) return;
    const { action, x, y, p, dx, dy } = msg;
    switch (action) {
      case 'move':
        if (typeof x === 'number' && typeof y === 'number') {
          this.sendRaw(`MOVE ${x.toFixed(5)} ${y.toFixed(5)}`);
        }
        break;
      case 'down':
        if (typeof x === 'number' && typeof y === 'number') {
          const pr = typeof p === 'number' ? p.toFixed(3) : '0.500';
          this.sendRaw(`DOWN ${x.toFixed(5)} ${y.toFixed(5)} ${pr}`);
        }
        break;
      case 'drag':
        if (typeof x === 'number' && typeof y === 'number') {
          const pr = typeof p === 'number' ? p.toFixed(3) : '0.500';
          this.sendRaw(`DRAG ${x.toFixed(5)} ${y.toFixed(5)} ${pr}`);
        }
        break;
      case 'up':
        if (typeof x === 'number' && typeof y === 'number') {
          this.sendRaw(`UP ${x.toFixed(5)} ${y.toFixed(5)}`);
        }
        break;
      case 'rclick':
        if (typeof x === 'number' && typeof y === 'number') {
          this.sendRaw(`RCLICK ${x.toFixed(5)} ${y.toFixed(5)}`);
        }
        break;
      case 'scroll':
        if (typeof dx === 'number' && typeof dy === 'number') {
          this.sendRaw(`SCROLL ${Math.round(dx)} ${Math.round(dy)}`);
        }
        break;
    }
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
    this.onStatusChange(this.getStatus());
  }

  getStatus() {
    return {
      ...this.status,
      enabled: this.enabled,
    };
  }

  stop() {
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
  }
}

module.exports = { InputBridge };
