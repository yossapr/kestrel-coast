// Capture the entry's screenshots with a real browser: start Edge (or Chrome) headless with the
// DevTools protocol, set a 1600x900 viewport, wait until the page reports window.__ready, then ask
// the page for its pixels. No playwright, no dependencies: fetch and the WebSocket built into Node 22.
//
//   node tools/capture.mjs http://localhost:8080/?shot=1 screenshots/1-cover.jpg
//   node tools/capture.mjs <url> <out.jpg> [w] [h] [--quality 92] [--wait 1200] [--port 9333]
//
// The URL query picks the scene (game/src/shots.js: 1 coast run, 2 cockpit, 3 fjord, 4 approach).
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

function usage(code) {
  console.error('usage: node tools/capture.mjs <url> <out.png|out.jpg> [w] [h] [--quality 92] [--wait 1200] [--port 9333]');
  process.exit(code);
}

function options(argv) {
  const rest = [];
  const flags = { quality: 92, wait: 1200, port: 9333 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--quality') flags.quality = Number(argv[++i]);
    else if (arg === '--wait') flags.wait = Number(argv[++i]);
    else if (arg === '--port') flags.port = Number(argv[++i]);
    else rest.push(arg);
  }
  return { rest, flags };
}

const { rest, flags } = options(process.argv.slice(2));
const [url, out, width = '1600', height = '900'] = rest;
if (!url || !out) usage(2);
const browser = BROWSERS.find((p) => existsSync(p));
if (!browser) {
  console.error('no browser found: set EDGE_PATH to msedge.exe or chrome.exe');
  process.exit(2);
}

const W = Number(width);
const H = Number(height);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function capture() {
  const profile = mkdtempSync(join(tmpdir(), 'kestrel-shot-'));
  const edge = spawn(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--force-device-scale-factor=1', `--window-size=${W},${H}`, `--remote-debugging-port=${flags.port}`,
    `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });

  const shutdown = () => { try { edge.kill(); } catch {} };
  try {
    let page = null;
    for (let i = 0; i < 120 && page === null; i += 1) {
      try {
        const r = await fetch(`http://127.0.0.1:${flags.port}/json/list`);
        const list = await r.json();
        page = list.find((t) => t.type === 'page') ?? null;
      } catch {}
      if (page === null) await sleep(250);
    }
    if (page === null) throw new Error('devtools did not come up');

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let id = 0;
    const waiting = new Map();
    const logs = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && waiting.has(msg.id)) {
        const { res, rej } = waiting.get(msg.id);
        waiting.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        logs.push('EXC ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        logs.push('ERR ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
      }
    });
    const send = (method, params = {}) => {
      id += 1;
      const n = id;
      ws.send(JSON.stringify({ id: n, method, params }));
      return new Promise((res, rej) => waiting.set(n, { res, rej }));
    };

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });

    let ready = false;
    for (let i = 0; i < 240 && !ready; i += 1) {
      await sleep(500);
      try {
        const r = await send('Runtime.evaluate', { expression: 'window.__ready === true', returnByValue: true });
        ready = r.result?.value === true;
      } catch {}
    }
    if (!ready) {
      const e = await send('Runtime.evaluate', { expression: 'String(window.__err || document.body.innerText.slice(0,300))', returnByValue: true });
      throw new Error('not ready; ' + String(e.result?.value ?? '') + (logs.length ? '\n' + logs.join('\n') : ''));
    }
    await sleep(flags.wait);
    const jpeg = /\.jpe?g$/i.test(out);
    const shot = await send('Page.captureScreenshot', jpeg
      ? { format: 'jpeg', quality: flags.quality, captureBeyondViewport: false }
      : { format: 'png', captureBeyondViewport: false });
    const bytes = Buffer.from(shot.data, 'base64');
    writeFileSync(out, bytes);
    ws.close();
    if (logs.length) console.error(logs.join('\n'));
    console.log('wrote', out, bytes.length, 'bytes');
  } finally {
    shutdown();
  }
}

try {
  await capture();
} catch (err) {
  console.error(String(err && err.message ? err.message : err));
  process.exit(1);
}
process.exit(0);