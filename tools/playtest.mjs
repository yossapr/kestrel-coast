// Fly the game headless and fail if it does not run. Same transport as tools/capture.mjs: Edge or
// Chrome over the DevTools protocol, no dependencies. It starts a run, moves the controls, toggles
// the camera and the pause, and reads the read-only window.__kestrel() state to prove the clock
// advanced and the page threw nothing.
//
//   node tools/playtest.mjs [--url http://127.0.0.1:8080/] [--shot out.jpg] [--port 9334]
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BROWSERS = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].filter((p) => typeof p === 'string' && p.length > 0);

const opts = { url: 'http://127.0.0.1:8080/', shot: null, port: 9334 };
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a === '--url') opts.url = process.argv[++i];
  else if (a === '--shot') opts.shot = process.argv[++i];
  else if (a === '--port') opts.port = Number(process.argv[++i]);
}

const browser = BROWSERS.find((p) => existsSync(p));
if (!browser) { console.error('no browser found: set EDGE_PATH to msedge.exe or chrome.exe'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEYS = {
  Enter: [13, 'Enter'], Space: [32, ' '], KeyW: [87, 'w'], KeyS: [83, 's'], KeyA: [65, 'a'], KeyD: [68, 'd'],
  KeyQ: [81, 'q'], KeyE: [69, 'e'], KeyC: [67, 'c'], KeyP: [80, 'p'], KeyR: [82, 'r'], KeyM: [77, 'm'],
  ShiftLeft: [16, 'Shift'], ControlLeft: [17, 'Control'],
};

async function main() {
  const profile = mkdtempSync(join(tmpdir(), 'kestrel-play-'));
  const edge = spawn(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--force-device-scale-factor=1', '--window-size=1600,900', `--remote-debugging-port=${opts.port}`,
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const errors = [];
  try {
    let page = null;
    for (let i = 0; i < 120 && page === null; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${opts.port}/json/list`)).json();
        page = list.find((t) => t.type === 'page') ?? null;
      } catch {}
      if (page === null) await sleep(250);
    }
    if (page === null) throw new Error('devtools did not come up');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let id = 0;
    const waiting = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && waiting.has(msg.id)) {
        const { res, rej } = waiting.get(msg.id);
        waiting.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push('EXC ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push('ERR ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
      }
    });
    const send = (method, params = {}) => {
      id += 1;
      const n = id;
      ws.send(JSON.stringify({ id: n, method, params }));
      return new Promise((res, rej) => waiting.set(n, { res, rej }));
    };
    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result?.value;
    };
    const key = async (code, down) => {
      const [vk, k] = KEYS[code];
      await send('Input.dispatchKeyEvent', {
        type: down ? 'keyDown' : 'keyUp', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
      });
    };
    const tap = async (code) => { await key(code, true); await sleep(60); await key(code, false); };
    const hold = async (code, ms) => { await key(code, true); await sleep(ms); await key(code, false); };
    const state = () => evalJs('window.__kestrel ? window.__kestrel() : null');

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: opts.url });
    let ready = false;
    for (let i = 0; i < 240 && !ready; i += 1) {
      await sleep(400);
      try { ready = (await evalJs('window.__ready === true')) === true; } catch {}
    }
    if (!ready) throw new Error('page never reported window.__ready');
    const title = await state();
    if (!title || title.mode !== 'title') throw new Error('expected the title screen, got ' + JSON.stringify(title));

    await tap('Enter');
    await sleep(300);
    const start = await state();
    if (!start || start.mode !== 'flying') throw new Error('Enter did not start the run: ' + JSON.stringify(start));

    await hold('KeyS', 700);
    await hold('KeyD', 500);
    await hold('ShiftLeft', 900);
    await hold('Space', 350);
    await hold('KeyQ', 400);
    await sleep(1200);
    const flown = await state();
    if (!flown || flown.mode !== 'flying') throw new Error('the run stopped on its own: ' + JSON.stringify(flown));
    if (!(flown.time > start.time + 1)) throw new Error('the clock did not advance: ' + JSON.stringify({ start, flown }));
    if (flown.crashed) throw new Error('a gentle climb ended in a crash: ' + JSON.stringify(flown));

    await tap('KeyC');
    await sleep(250);
    const cockpit = await state();
    if (cockpit.view !== 'cockpit') throw new Error('C did not switch to the cockpit');
    await tap('KeyC');
    await sleep(250);
    await tap('KeyP');
    await sleep(250);
    const paused = await state();
    if (!paused.paused) throw new Error('P did not pause');
    await sleep(600);
    const still = await state();
    if (still.time !== paused.time) throw new Error('the clock ran on while paused');
    await tap('KeyP');
    await sleep(400);
    const resumed = await state();
    if (resumed.paused || !(resumed.time > paused.time)) throw new Error('P did not resume');

    await tap('KeyR');
    await sleep(400);
    const again = await state();
    if (!(again.time < resumed.time)) throw new Error('R did not restart the run: ' + JSON.stringify(again));

    if (opts.shot) {
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 90, captureBeyondViewport: false });
      writeFileSync(opts.shot, Buffer.from(shot.data, 'base64'));
    }
    ws.close();
    if (errors.length) throw new Error('the page threw:\n' + errors.join('\n'));
    console.log(JSON.stringify({ title: title.mode, start, flown, cockpit: cockpit.view, pausedAt: paused.time, resumed, again }, null, 1));
    console.log('playtest passed: title, start, controls, camera, pause, restart');
  } finally {
    try { edge.kill(); } catch {}
  }
}

try {
  await main();
} catch (err) {
  console.error(String(err && err.message ? err.message : err));
  process.exit(1);
}
