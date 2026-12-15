import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function runAdb(args, opts = {}) {
  return execSync(`adb ${args}`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts,
  }).trim();
}

export class FedoraTauriDriver {
  constructor({ appPath, port = 4444 }) {
    this.appPath = appPath;
    this.port = port;
    this.baseUrl = `http://127.0.0.1:${port}`;
    this.driverProc = null;
    this.sessionId = null;
  }

  async start() {
    this.driverProc = spawn('tauri-driver', ['--port', String(this.port)], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.driverProc.stderr.on('data', (d) => {
      const msg = d.toString().trim();
      if (msg) console.error(`[tauri-driver] ${msg}`);
    });

    // Wait for tauri-driver HTTP server to listen
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${this.baseUrl}/status`);
        if (res.ok) break;
      } catch {
        // retry
      }
      await sleep(250);
    }

    const res = await fetch(`${this.baseUrl}/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        capabilities: {
          alwaysMatch: {
            'tauri:options': {
              application: this.appPath,
            },
          },
        },
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.value?.sessionId) {
      throw new Error(`Failed to create tauri-driver session: ${JSON.stringify(json)}`);
    }
    this.sessionId = json.value.sessionId;
    await sleep(3000);
  }

  async eval(fnBodyOrExpr, args = []) {
    const script =
      typeof fnBodyOrExpr === 'function'
        ? `return (${fnBodyOrExpr.toString()}).apply(null, arguments);`
        : fnBodyOrExpr;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(`${this.baseUrl}/session/${this.sessionId}/execute/sync`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ script, args }),
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok || json.value?.error) {
        throw new Error(`Fedora eval failed: ${JSON.stringify(json)}`);
      }
      return json.value;
    } finally {
      clearTimeout(t);
    }
  }

  async evalAsync(asyncFnBody, args = []) {
    const script = `
      const done = arguments[arguments.length - 1];
      const fnArgs = Array.prototype.slice.call(arguments, 0, -1);
      Promise.resolve((${asyncFnBody.toString()}).apply(null, fnArgs))
        .then((val) => done({ ok: true, value: val }))
        .catch((err) => done({ ok: false, error: String(err && err.stack ? err.stack : err) }));
    `;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(`${this.baseUrl}/session/${this.sessionId}/execute/async`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ script, args }),
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok || !json.value?.ok) {
        throw new Error(`Fedora evalAsync failed: ${JSON.stringify(json)}`);
      }
      return json.value.value;
    } finally {
      clearTimeout(t);
    }
  }

  async screenshot(outPath) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${this.baseUrl}/session/${this.sessionId}/screenshot`, {
        signal: controller.signal,
      });
      const json = await res.json();
      if (json.value) {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, Buffer.from(json.value, 'base64'));
      }
    } catch {
      // ignore screenshot timeout
    } finally {
      clearTimeout(t);
    }
  }

  async close() {
    if (this.sessionId) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3000);
      await fetch(`${this.baseUrl}/session/${this.sessionId}`, {
        method: 'DELETE',
        signal: controller.signal,
      }).catch(() => {});
      clearTimeout(t);
      this.sessionId = null;
    }
    if (this.driverProc) {
      this.driverProc.kill('SIGTERM');
      await sleep(300);
      try {
        this.driverProc.kill('SIGKILL');
      } catch {
        // already exited
      }
      this.driverProc = null;
    }
  }
}

export class AndroidTauriDriver {
  constructor({
    packageName = 'com.fieldcast.studio',
    activity = '.MainActivity',
    cdpPort = 9222,
  } = {}) {
    this.packageName = packageName;
    this.activity = activity;
    this.cdpPort = cdpPort;
    this.ws = null;
    this.msgId = 0;
    this.pending = new Map();
  }

  async start({ clearState = false } = {}) {
    for (const perm of ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO']) {
      try {
        runAdb(`shell pm grant ${this.packageName} ${perm}`);
      } catch {
        // ignore if already granted or restricted
      }
    }

    runAdb(`shell am force-stop ${this.packageName}`);
    if (clearState) {
      // Clear only WebView localStorage/sessionStorage via JS after attach; avoid pm clear which wipes permissions
    }
    runAdb(`shell am start -n ${this.packageName}/${this.activity}`);

    // Wait for PID and WebView DevTools socket
    let pid = '';
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      try {
        pid = runAdb(`shell pidof ${this.packageName}`);
        if (pid) break;
      } catch {
        // retry
      }
      await sleep(300);
    }
    if (!pid) {
      throw new Error(`Timed out waiting for ${this.packageName} PID`);
    }
    pid = pid.split(/\s+/)[0];

    // Forward CDP port
    try {
      runAdb(`forward --remove tcp:${this.cdpPort}`);
    } catch {
      // ignore
    }

    let wsUrl = null;
    while (Date.now() < deadline) {
      try {
        runAdb(`forward tcp:${this.cdpPort} localabstract:webview_devtools_remote_${pid}`);
        const res = await fetch(`http://127.0.0.1:${this.cdpPort}/json/list`);
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // retry
      }
      await sleep(400);
    }

    if (!wsUrl) {
      throw new Error(
        `Could not attach to Android WebView CDP on pid ${pid}. Ensure debug APK (isDebuggable=true) is installed.`
      );
    }

    await new Promise((resolve, reject) => {
      this.ws = new WebSocket(wsUrl);
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
      this.ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else res(msg.result);
        }
      });
    });

    await this.cdp('Runtime.enable');
    await this.cdp('Page.enable');
  }

  cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.msgId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(fnOrExpr) {
    const expression =
      typeof fnOrExpr === 'function' ? `(${fnOrExpr.toString()})()` : fnOrExpr;
    const res = await this.cdp('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Android eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async screenshot(outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    runAdb(`exec-out screencap -p > "${outPath}"`, { shell: '/bin/bash' });
  }

  async close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    try {
      runAdb(`forward --remove tcp:${this.cdpPort}`);
    } catch {
      // ignore
    }
  }
}

export const sharedHelpers = {
  async waitFor(fn, { timeoutMs = 20000, intervalMs = 400, label = 'condition' } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const val = await fn();
        if (val) return val;
      } catch (e) {
        lastErr = e;
      }
      await sleep(intervalMs);
    }
    throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
  },
};
