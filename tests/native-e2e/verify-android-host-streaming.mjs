import { spawn } from 'node:child_process';
import fs from 'node:fs';
import WebSocket from 'ws';
import { AndroidTauriDriver, sharedHelpers } from './drivers.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ChromiumCdpDriver {
  constructor({ port = 9224, url }) {
    this.port = port;
    this.url = url;
    this.proc = null;
    this.ws = null;
    this.msgId = 0;
    this.pending = new Map();
  }

  async start() {
    fs.mkdirSync('/tmp/fc-chrome-profile', { recursive: true });
    this.proc = spawn(
      '/usr/bin/chromium-browser',
      [
        '--headless=new',
        '--no-sandbox',
        `--remote-debugging-port=${this.port}`,
        '--user-data-dir=/tmp/fc-chrome-profile',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--unsafely-treat-insecure-origin-as-secure=${new URL(this.url).origin}`,
        '--autoplay-policy=no-user-gesture-required',
        this.url,
      ],
      { stdio: ['ignore', 'ignore', 'ignore'] }
    );

    let wsUrl = null;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/json/list`);
        const targets = await res.json();
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // retry
      }
      await sleep(300);
    }
    if (!wsUrl) throw new Error('Timed out waiting for Chromium CDP');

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

  async eval(fn) {
    const res = await this.cdp('Runtime.evaluate', {
      expression: `(${fn.toString()})()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Chrome eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async screenshot(outPath) {
    const res = await this.cdp('Page.captureScreenshot', { format: 'png' });
    if (res?.data) {
      fs.writeFileSync(outPath, Buffer.from(res.data, 'base64'));
    }
  }

  async close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.proc) {
      this.proc.kill('SIGKILL');
      this.proc = null;
    }
  }
}

async function main() {
  const android = new AndroidTauriDriver();
  let chrome = null;

  try {
    console.log('1. Starting Android Tauri Host...');
    await android.start();
    await sharedHelpers.waitFor(
      () => android.eval(() => document.readyState === 'complete' && Boolean(document.querySelector('button'))),
      { timeoutMs: 15000, label: 'Android ready' }
    );

    // Click "Start as Host" on StartupHomeView
    await android.eval(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.includes('Start as Host'));
      if (b) b.click();
    });
    await sleep(600);
    // Enable Camera & Mic in GreenRoom
    await android.eval(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.includes('Enable Camera'));
      if (b) b.click();
    });
    await sleep(800);
    // Enter Studio
    await android.eval(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.includes('Enter Studio'));
      if (b) b.click();
    });

    const hostInfo = await sharedHelpers.waitFor(async () => {
      return await android.eval(async () => {
        const caps = await window.__TAURI_INTERNALS__.invoke('get_native_capabilities');
        const room = sessionStorage.getItem('fieldcast_room_code');
        if (caps?.lanServer?.running && room) {
          return { httpUrl: caps.lanServer.httpUrl, room };
        }
        return null;
      });
    }, { timeoutMs: 15000, label: 'Android Host LAN server + room' });

    console.log('Android Host ready:', hostInfo);

    const inviteUrl = `${hostInfo.httpUrl}/?join=${encodeURIComponent(hostInfo.room)}`;
    console.log('2. Launching Fedora Chromium Guest at:', inviteUrl);
    chrome = new ChromiumCdpDriver({ url: inviteUrl });
    await chrome.start();

    await sharedHelpers.waitFor(
      () => chrome.eval(() => document.readyState === 'complete' && Boolean(document.querySelector('button'))),
      { timeoutMs: 15000, label: 'Chrome Guest ready' }
    );

    // Enable Camera & Mic on Chrome Guest, set name, and click Knock
    await chrome.eval(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent.includes('Enable Camera'));
      if (b) b.click();
    });
    await sleep(800);
    await chrome.eval(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) =>
        x.textContent.includes('Request to Join') || x.textContent.includes('Knock')
      );
      if (b) b.click();
    });
    console.log('Chrome Guest sent knock...');

    // Admit on Android Host and wait for Chrome Guest to enter GuestCallView
    await sharedHelpers.waitFor(async () => {
      await android.eval(() => {
        const b = Array.from(document.querySelectorAll('button')).find((x) => {
          const t = (x.textContent || '').trim();
          return t === 'Admit Guest' || t === 'Admit';
        });
        if (b) b.click();
      });
      return await chrome.eval(() => {
        const t = document.body.innerText || '';
        return t.includes('PROGRAM RETURN') || t.includes('Connected to');
      });
    }, { timeoutMs: 20000, label: 'Android Host admits Chrome Guest' });

    console.log('Guest admitted! Waiting 5s for WebRTC media frames...');
    await sleep(5000);

    const hostVideos = await android.eval(() =>
      Array.from(document.querySelectorAll('video:not([data-iroh-receiver])')).map((v) => ({
        readyState: v.readyState,
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        paused: v.paused,
      }))
    );
    const guestVideos = await chrome.eval(() =>
      Array.from(document.querySelectorAll('video')).map((v) => ({
        readyState: v.readyState,
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        paused: v.paused,
      }))
    );

    console.log('Android Host videos:', JSON.stringify(hostVideos));
    console.log('Fedora Chrome Guest videos:', JSON.stringify(guestVideos));

    await android.screenshot('./tests/native-e2e/artifacts/stream-android-host.png');
    await chrome.screenshot('./tests/native-e2e/artifacts/stream-fedora-guest.png');
  } finally {
    if (chrome) await chrome.close();
    await android.close();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
