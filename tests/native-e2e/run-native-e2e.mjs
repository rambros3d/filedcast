import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AndroidTauriDriver, FedoraTauriDriver, runAdb, sharedHelpers } from './drivers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const FEDORA_BIN = path.join(ROOT, 'src-tauri/target/debug/fieldcast');
const ARTIFACTS_DIR = path.join(ROOT, 'tests/native-e2e/artifacts');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Browser-side DOM helpers injected via eval / evalAsync
function domClickButtonByText(text) {
  const buttons = Array.from(document.querySelectorAll('button'));
  const target = buttons.find((b) => (b.textContent || '').trim().includes(text));
  if (!target) return false;
  target.click();
  return true;
}

function domSetInputValue(selector, value) {
  const el = document.querySelector(selector);
  if (!el) return false;
  const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  proto.set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

async function getNativeCapsInWebview(driver, isFedora) {
  const fn = async () => {
    const invoke = window.__TAURI_INTERNALS__?.invoke;
    if (!invoke) return null;
    return await invoke('get_native_capabilities');
  };
  return isFedora ? driver.evalAsync(fn) : driver.eval(fn);
}

async function evalInDriver(driver, isFedora, fn, ...args) {
  if (isFedora) {
    return driver.eval(fn, args);
  }
  const serializedArgs = args.map((a) => JSON.stringify(a)).join(',');
  return driver.eval(`(${fn.toString()})(${serializedArgs})`);
}

async function waitForAppReady(driver, isFedora, label) {
  let lastErr = '';
  try {
    await sharedHelpers.waitFor(
      async () => {
        try {
          return await evalInDriver(
            driver,
            isFedora,
            () =>
              document.readyState === 'complete' &&
              Boolean(document.querySelector('button')) &&
              Boolean(window.__TAURI_INTERNALS__?.invoke)
          );
        } catch (e) {
          lastErr = e.message;
          return false;
        }
      },
      { timeoutMs: 20000, intervalMs: 400, label: `${label} app ready` }
    );
  } catch (e) {
    throw new Error(`${e.message} (lastErr=${lastErr})`);
  }
}

async function clearWebviewStorage(driver, isFedora, label, reload = false) {
  await waitForAppReady(driver, isFedora, label);
  await evalInDriver(driver, isFedora, (shouldReload) => {
    try {
      sessionStorage.clear();
      localStorage.removeItem('fc_default_role_pref');
    } catch {
      // ignore if origin restricts storage
    }
    if (shouldReload) {
      setTimeout(() => location.reload(), 50);
    }
  }, reload);
  if (reload) {
    await sleep(1500);
    await waitForAppReady(driver, isFedora, `${label} after reload`);
  }
}

async function becomeHostAndEnterStudio(driver, isFedora, name) {
  // Handle new StartupHomeView if shown
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Start as Host');
  await sleep(400);
  // Switch to host if currently in guest mode in GreenRoom
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Host a meeting');
  await sleep(300);
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Enable Camera & Microphone');
  await sleep(600);
  await evalInDriver(driver, isFedora, domSetInputValue, '#fc-display-name', name);
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Enter Studio');

  // Wait for native iroh endpoint + ticket
  const caps = await sharedHelpers.waitFor(
    async () => {
      const c = await getNativeCapsInWebview(driver, isFedora);
      if (c?.iroh?.active && c?.iroh?.ticket && c?.lanServer?.running) return c;
      return null;
    },
    { timeoutMs: 25000, label: `${name} host capabilities (iroh ticket + lan server)` }
  );

  const roomCode = await evalInDriver(driver, isFedora, () => {
    return sessionStorage.getItem('fieldcast_room_code') || '';
  });

  return { caps, roomCode };
}

async function joinAsGuestWithTicket(driver, isFedora, name, ticket) {
  // Handle new StartupHomeView if shown
  const onStartup = await evalInDriver(driver, isFedora, () => {
    const inp = document.querySelector('#startup-guest-input');
    if (!inp) return false;
    const form = inp.closest('form');
    const btn = form?.querySelector('button[type="submit"]');
    if (btn) btn.click();
    return true;
  });
  if (onStartup) {
    await sleep(400);
  }
  // Switch to guest if currently in host mode
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Join as a guest');
  await sleep(300);
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Enable Camera & Microphone');
  await sleep(600);
  await evalInDriver(driver, isFedora, domSetInputValue, '#fc-display-name', name);
  await evalInDriver(driver, isFedora, domSetInputValue, '#fc-guest-room-target', ticket);
  await sleep(200);
  const clicked = await evalInDriver(driver, isFedora, domClickButtonByText, 'Join Studio');
  if (!clicked) {
    throw new Error(`${name}: could not find "Join Studio" button`);
  }
}

async function admitAnyPendingKnock(driver, isFedora) {
  return evalInDriver(driver, isFedora, () => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const admit = buttons.find((b) => {
      const t = (b.textContent || '').trim();
      return t === 'Admit Guest' || t === 'Admit';
    });
    if (admit) {
      admit.click();
      return true;
    }
    return false;
  });
}

async function inspectVideoElements(driver, isFedora) {
  return evalInDriver(driver, isFedora, () => {
    const videos = Array.from(document.querySelectorAll('video:not([data-iroh-receiver])')).map((v) => ({
      readyState: v.readyState,
      videoWidth: v.videoWidth,
      videoHeight: v.videoHeight,
      paused: v.paused,
      hasSrcObject: Boolean(v.srcObject),
    }));
    const mr = typeof MediaRecorder !== 'undefined';
    const caps = {
      mr,
      vp8opus: mr && MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus'),
      vp8: mr && MediaRecorder.isTypeSupported('video/webm;codecs=vp8'),
      mp4: mr && MediaRecorder.isTypeSupported('video/mp4'),
      mse: typeof MediaSource !== 'undefined',
      mseVp8: typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('video/webm;codecs=vp8,opus'),
      cap: typeof document.createElement('video').captureStream === 'function',
    };
    return { videos, caps };
  });
}

async function verifyMcpOnHost(driver, isFedora, hostSide) {
  await evalInDriver(driver, isFedora, domClickButtonByText, 'Automation');
  await sleep(250);
  await evalInDriver(driver, isFedora, () => {
    const sw = document.querySelector('button[role="switch"]');
    if (sw && sw.getAttribute('aria-checked') !== 'true') sw.click();
    const reveal = document.querySelector('button[title="Reveal token"]');
    if (reveal) reveal.click();
  });

  const mcpInfo = await sharedHelpers.waitFor(
    async () => {
      return await evalInDriver(driver, isFedora, () => {
        const bodyText = document.body.innerText || '';
        const tokenEl = document.querySelector('.select-all');
        const token = tokenEl?.textContent?.trim() || '';
        const isReady = bodyText.includes('READY');
        if (isReady && token && !token.includes('•')) {
          return { token };
        }
        return null;
      });
    },
    { timeoutMs: 10000, intervalMs: 300, label: `${hostSide} MCP READY + token` }
  );

  let mcpUrl = 'http://127.0.0.1:47832/mcp';
  if (!isFedora) {
    try {
      runAdb('forward --remove tcp:47833');
    } catch {
      // ignore
    }
    runAdb('forward tcp:47833 tcp:47832');
    mcpUrl = 'http://127.0.0.1:47833/mcp';
  }

  const rpc = async (method, params = {}, id = 1) => {
    const res = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${mcpInfo.token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${await res.text()}`);
    return await res.json();
  };

  const initRes = await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'fieldcast-native-e2e', version: '0.1.3' },
  }, 1);
  if (!initRes.result?.serverInfo) {
    throw new Error(`MCP initialize failed: ${JSON.stringify(initRes)}`);
  }

  const listRes = await rpc('tools/list', {}, 2);
  const tools = listRes.result?.tools || [];
  if (!tools.some((t) => t.name === 'get_studio_state')) {
    throw new Error(`MCP tools/list missing get_studio_state: ${JSON.stringify(tools.map((t) => t.name))}`);
  }

  const stateRes = await rpc('tools/call', { name: 'get_studio_state', arguments: {} }, 3);
  if (stateRes.error || stateRes.result?.isError) {
    throw new Error(`MCP get_studio_state failed: ${JSON.stringify(stateRes)}`);
  }
  console.log(`PASS [${hostSide}-mcp]: tools=${tools.length}, get_studio_state OK`);
  try {
    const txt = stateRes.result?.content?.[0]?.text;
    return txt ? JSON.parse(txt) : null;
  } catch {
    return null;
  }
}

async function runScenario({ hostSide, fedora, android, isSecondScenario = false }) {
  console.log(`\n=== Running Native-to-Native Scenario: ${hostSide.toUpperCase()} as Host ===`);
  const host = hostSide === 'fedora' ? fedora : android;
  const guest = hostSide === 'fedora' ? android : fedora;
  const hostIsFedora = hostSide === 'fedora';
  const guestIsFedora = !hostIsFedora;

  await clearWebviewStorage(host, hostIsFedora, `${hostSide}-host`, isSecondScenario);
  await clearWebviewStorage(guest, guestIsFedora, `${hostSide}-guest`, isSecondScenario);

  const hostCapsBoot = await getNativeCapsInWebview(host, hostIsFedora);
  const guestCapsBoot = await getNativeCapsInWebview(guest, guestIsFedora);
  console.log('Host platform:', hostCapsBoot?.platform, '| Guest platform:', guestCapsBoot?.platform);

  const { caps: hostCaps, roomCode } = await becomeHostAndEnterStudio(
    host,
    hostIsFedora,
    `${hostSide}-host`
  );
  console.log(`Host ready: room=${roomCode}, lan=${hostCaps.lanServer.httpUrl}, ticket=${hostCaps.iroh.ticket.slice(0, 28)}...`);

  await joinAsGuestWithTicket(guest, guestIsFedora, `${hostSide === 'fedora' ? 'android' : 'fedora'}-guest`, hostCaps.iroh.ticket);
  console.log('Guest sent knock via Iroh ticket...');

  // Wait for Host to admit Guest, confirm connectedPeers >= 1 on both sides, AND Guest enters Call view
  const connected = await sharedHelpers.waitFor(
    async () => {
      await admitAnyPendingKnock(host, hostIsFedora);
      const hc = await getNativeCapsInWebview(host, hostIsFedora);
      const gc = await getNativeCapsInWebview(guest, guestIsFedora);
      const guestInCall = await evalInDriver(guest, guestIsFedora, () => {
        const txt = document.body.innerText || '';
        return !txt.includes('Waiting for Host Approval') && !txt.includes('Studio Lobby Check');
      });
      if ((hc?.iroh?.connectedPeers ?? 0) >= 1 && (gc?.iroh?.connectedPeers ?? 0) >= 1 && guestInCall) {
        return { hostPeers: hc.iroh.connectedPeers, guestPeers: gc.iroh.connectedPeers };
      }
      return null;
    },
    { timeoutMs: 35000, intervalMs: 600, label: `${hostSide}-host bidirectional connection & guest admitted` }
  );

  console.log(`PASS [${hostSide}-host]: connectedPeers host=${connected.hostPeers}, guest=${connected.guestPeers}, guest admitted to Call`);

  // Allow media frames to flow for a few seconds, then inspect video/canvas & MCP studio state
  await sleep(3000);
  const hostMedia = await inspectVideoElements(host, hostIsFedora);
  const guestMedia = await inspectVideoElements(guest, guestIsFedora);
  console.log(
    `Media [${hostSide}-host]: host=${JSON.stringify(hostMedia)} | guest=${JSON.stringify(guestMedia)}`
  );

  const studioState = await verifyMcpOnHost(host, hostIsFedora, hostSide);
  console.log(`Studio MCP [${hostSide}-host]: peers=${studioState?.peers?.length ?? 'n/a'}, sources=${studioState?.sources?.length ?? 'n/a'}`);
  await fedora.screenshot(path.join(ARTIFACTS_DIR, `${hostSide}-host-fedora.png`));
  await android.screenshot(path.join(ARTIFACTS_DIR, `${hostSide}-host-android.png`));
}

async function main() {
  const arg = process.argv.find((a) => a.startsWith('--scenario='));
  const scenario = arg ? arg.split('=')[1] : 'all';

  const fedora = new FedoraTauriDriver({ appPath: FEDORA_BIN });
  const android = new AndroidTauriDriver();

  try {
    console.log('Starting Fedora Tauri native app via tauri-driver...');
    await fedora.start();
    console.log('Starting Android Tauri native app via ADB + WebView CDP...');
    await android.start();

    if (scenario === 'fedora-host' || scenario === 'all') {
      await runScenario({ hostSide: 'fedora', fedora, android, isSecondScenario: false });
    }
    if (scenario === 'android-host' || scenario === 'all') {
      await runScenario({ hostSide: 'android', fedora, android, isSecondScenario: scenario === 'all' });
    }

    console.log('\nAll requested native-to-native scenarios PASSED.');
  } finally {
    await fedora.close();
    await android.close();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('\nNative-to-native E2E FAILED:', err);
  process.exit(1);
});
