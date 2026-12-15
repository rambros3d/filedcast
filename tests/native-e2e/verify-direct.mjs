import { spawn, execSync } from 'node:child_process';
import { AndroidTauriDriver, sharedHelpers } from './drivers.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function xdo(cmd) {
  return execSync(`xdotool ${cmd}`, { encoding: 'utf8' }).trim();
}

async function main() {
  try { execSync('killall -9 fieldcast 2>/dev/null || true'); } catch {}

  console.log('1. Launching Fedora ./src-tauri/target/debug/fieldcast directly...');
  const fcProc = spawn('./src-tauri/target/debug/fieldcast', [], {
    env: { ...process.env, GDK_BACKEND: 'x11' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const android = new AndroidTauriDriver();

  try {
    await sharedHelpers.waitFor(async () => {
      try {
        const res = await fetch('http://127.0.0.1:47832/api/health');
        return res.ok;
      } catch {
        return false;
      }
    }, { timeoutMs: 15000, label: 'Fedora /api/health' });

    const wid = xdo('search --name "Fieldcast Studio" | head -n 1');
    xdo(`windowactivate --sync ${wid}`);
    const geom = xdo(`getwindowgeometry --shell ${wid}`);
    const gw = Number(geom.match(/WIDTH=(\d+)/)?.[1] || 1360);
    const gh = Number(geom.match(/HEIGHT=(\d+)/)?.[1] || 860);
    console.log(`Fedora window ${wid} (${gw}x${gh}) ready.`);

    // Click inside Host title input and press Return to submit "Start as Host" form
    await sleep(800);
    xdo(`mousemove --window ${wid} 520 420 click 1`);
    await sleep(200);
    xdo(`key Return`);
    await sleep(1000);

    // Click "Enable Camera & Microphone" in GreenRoom (left preview center)
    xdo(`mousemove --window ${wid} 520 460 click 1`);
    await sleep(1000);

    // Click "Enter Studio" in GreenRoom (right panel primary red button)
    xdo(`mousemove --window ${wid} 1060 640 click 1`);
    await sleep(400);
    xdo(`mousemove --window ${wid} 1060 690 click 1`);

    const health = await sharedHelpers.waitFor(async () => {
      const h = await (await fetch('http://127.0.0.1:47832/api/health')).json();
      return h.activeRooms >= 1 ? h : null;
    }, { timeoutMs: 10000, label: 'Fedora /api/health activeRooms >= 1' });
    console.log('Fedora /api/health after Enter Studio:', health);

    console.log('2. Starting Android Tauri app via ADB + WebView CDP...');
    await android.start();
    await sharedHelpers.waitFor(
      () => android.eval(() => document.readyState === 'complete' && Boolean(document.querySelector('button'))),
      { timeoutMs: 15000, label: 'Android app ready' }
    );

    // Wait for Android to discover Fedora Host on LAN ("Nearby studios on your Wi-Fi") or use Start/Join
    const joined = await sharedHelpers.waitFor(async () => {
      return await android.eval(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const nearby = btns.find((b) => (b.textContent || '').includes('FC-') && (b.textContent || '').includes('Join'));
        if (nearby) {
          nearby.click();
          return 'clicked-nearby';
        }
        return null;
      });
    }, { timeoutMs: 15000, label: 'Android discovers Fedora nearby host' });
    console.log('Android joined via LAN discovery:', joined);
    await sleep(800);

    // Enable Camera & Mic on Android GuestKnockScreen and click Knock / Request to Join
    await android.eval(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const cam = btns.find((b) => (b.textContent || '').includes('Enable Camera'));
      if (cam) cam.click();
    });
    await sleep(800);
    await android.eval(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const knock = btns.find((b) => (b.textContent || '').includes('Knock') || (b.textContent || '').includes('Request to Join') || (b.textContent || '').includes('Join Studio'));
      if (knock) knock.click();
    });
    console.log('Android Guest sent knock...');

    // Wait a moment for KnockBanner on Fedora, then click "Admit Guest" (top-right of banner)
    await sleep(1500);
    xdo(`windowactivate --sync ${wid}`);
    xdo(`mousemove --window ${wid} ${Math.round(gw - 90)} 115 click 1`);
    await sleep(500);
    xdo(`mousemove --window ${wid} ${Math.round(gw - 90)} 135 click 1`);

    // Wait for Android Guest to enter GuestCallView
    await sharedHelpers.waitFor(async () => {
      return await android.eval(() => {
        const t = document.body.innerText || '';
        return t.includes('PROGRAM RETURN') || t.includes('Connected to');
      });
    }, { timeoutMs: 15000, label: 'Android Guest admitted to GuestCallView' });
    console.log('Android Guest admitted! Waiting 4s for media stream...');
    await sleep(4000);

    const androidState = await android.eval(() => {
      const uiVideos = Array.from(document.querySelectorAll('video:not([data-iroh-receiver])')).map((v) => ({
        readyState: v.readyState,
        videoWidth: v.videoWidth,
        videoHeight: v.videoHeight,
        paused: v.paused,
        hasSrcObject: Boolean(v.srcObject),
      }));
      const receivers = Array.from(document.querySelectorAll('video[data-iroh-receiver]')).map((v) => ({
        key: v.getAttribute('data-iroh-receiver'),
        readyState: v.readyState,
        videoWidth: v.videoWidth,
        paused: v.paused,
      }));
      return {
        uiVideos,
        receivers,
        waitingText: (document.body.innerText || '').includes('Waiting for the Host'),
      };
    });
    console.log('ANDROID STREAM STATE:', JSON.stringify(androidState, null, 2));
    await android.screenshot('./tests/native-e2e/artifacts/direct-android-guest.png');
  } finally {
    await android.close();
    fcProc.kill('SIGTERM');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
