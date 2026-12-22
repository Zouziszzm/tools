const { execFile } = require('child_process');
const os = require('os');

const ADB_CANDIDATES = [
  'adb',
  '/opt/homebrew/bin/adb',
  '/usr/local/bin/adb',
  `${os.homedir()}/Library/Android/sdk/platform-tools/adb`,
];

class UsbBridge {
  constructor(port, onStatusChange) {
    this.port = port;
    this.onStatusChange = onStatusChange || (() => {});
    this.adbPath = null;
    this.devices = []; // [{ serial, state, model, reversed }]
    this.reversedSerials = new Set();
    this.pollTimer = null;
    this.lastStatusJson = '';
  }

  exec(cmd, args, timeout = 4000) {
    return new Promise((resolve, reject) => {
      execFile(cmd, args, { timeout }, (err, stdout, stderr) => {
        if (err) {
          reject(Object.assign(err, { stdout, stderr }));
        } else {
          resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
        }
      });
    });
  }

  async detectAdb() {
    for (const candidate of ADB_CANDIDATES) {
      try {
        await this.exec(candidate, ['version'], 2000);
        this.adbPath = candidate;
        return candidate;
      } catch {
        // try next
      }
    }
    this.adbPath = null;
    return null;
  }

  async refresh() {
    if (!this.adbPath) {
      await this.detectAdb();
    }
    if (!this.adbPath) {
      this.devices = [];
      this.emitIfChanged();
      return this.getStatus();
    }

    try {
      const { stdout } = await this.exec(this.adbPath, ['devices', '-l'], 3000);
      const lines = stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('List of devices') && !l.startsWith('*'));

      const parsed = [];
      const activeSerials = new Set();

      for (const line of lines) {
        const parts = line.split(/\s+/);
        if (parts.length < 2) continue;
        const serial = parts[0];
        const state = parts[1];
        const modelMatch = line.match(/model:(\S+)/);
        const model = modelMatch ? modelMatch[1].replace(/_/g, ' ') : 'Android Device';
        activeSerials.add(serial);

        let reversed = this.reversedSerials.has(serial);
        if (state === 'device' && !reversed) {
          try {
            await this.exec(this.adbPath, [
              '-s',
              serial,
              'reverse',
              `tcp:${this.port}`,
              `tcp:${this.port}`,
            ]);
            this.reversedSerials.add(serial);
            reversed = true;
          } catch {
            reversed = false;
          }
        }
        parsed.push({ serial, state, model, reversed });
      }

      // Clean up disconnected serials
      for (const s of [...this.reversedSerials]) {
        if (!activeSerials.has(s)) {
          this.reversedSerials.delete(s);
        }
      }

      this.devices = parsed;
    } catch {
      this.devices = [];
    }

    this.emitIfChanged();
    return this.getStatus();
  }

  async launchOnTablet(serial) {
    if (!this.adbPath) {
      await this.detectAdb();
    }
    if (!this.adbPath) {
      throw new Error('adb is not installed. Run: brew install android-platform-tools');
    }

    const readyDevices = this.devices.filter((d) => d.state === 'device');
    const target = serial
      ? readyDevices.find((d) => d.serial === serial)
      : readyDevices[0];

    if (!target) {
      throw new Error(
        'No authorized USB Android device found. Plug in your tablet and accept the "Allow USB debugging" prompt.'
      );
    }

    // Ensure reverse tunnel is active
    await this.exec(this.adbPath, [
      '-s',
      target.serial,
      'reverse',
      `tcp:${this.port}`,
      `tcp:${this.port}`,
    ]);
    this.reversedSerials.add(target.serial);
    target.reversed = true;

    const url = `http://localhost:${this.port}/tablet`;
    await this.exec(this.adbPath, [
      '-s',
      target.serial,
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      url,
    ]);

    this.emitIfChanged();
    return { ok: true, serial: target.serial, model: target.model, url };
  }

  getStatus() {
    return {
      adbInstalled: Boolean(this.adbPath),
      adbPath: this.adbPath,
      port: this.port,
      usbUrl: `http://localhost:${this.port}/tablet`,
      devices: this.devices,
    };
  }

  emitIfChanged() {
    const status = this.getStatus();
    const json = JSON.stringify(status);
    if (json !== this.lastStatusJson) {
      this.lastStatusJson = json;
      this.onStatusChange(status);
    }
  }

  startPolling(intervalMs = 3000) {
    this.refresh();
    this.pollTimer = setInterval(() => {
      this.refresh().catch(() => {});
    }, intervalMs);
  }

  stop() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

module.exports = { UsbBridge };
