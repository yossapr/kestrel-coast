// Capture the entry's screenshots with a real browser: start Edge headless with the DevTools
// protocol, set a 1600x900 viewport, wait until the page reports window.__ready, then ask the page
// for its pixels. No playwright, no dependencies: fetch and the WebSocket built into Node 22.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const [url, out, width = '1600', height = '900'] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node tools/capture.mjs <url> <out.png|out.jpg> [w] [h]');
  process.exit(2);
}
const W = Number(width), H = Number(height);
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'kestrel-shot-'));
const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--force-device-scale-factor=1', `--window-size=${W},${H}`, `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('devtools did not come up');
}

const page = await target();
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
function send(method, params = {}) {
  id += 1;
  const n = id;
  ws.send(JSON.stringify({ id: n, method, params }));
  return new Promise((res, rej) => waiting.set(n, { res, rej }));
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });

let ready = false;
for (let i = 0; i < 240; i += 1) {
  await sleep(500);
  try {
    const r = await send('Runtime.evaluate', { expression: 'window.__ready === true', returnByValue: true });
    if (r.result?.value === true) { ready = true; break; }
  } catch {}
}
if (!ready) {
  const e = await send('Runtime.evaluate', { expression: 'String(window.__err || document.body.innerText.slice(0,300))', returnByValue: true });
  console.error('not ready;', e.result?.value);
  console.error(logs.join('\n'));
  edge.kill();
  process.exit(1);
}
await sleep(1200);
const jpeg = /\.jpe?g$/i.test(out);
const shot = await send('Page.captureScreenshot', jpeg
  ? { format: 'jpeg', quality: 92, captureBeyondViewport: false }
  : { format: 'png', captureBeyondViewport: false });
writeFileSync(out, Buffer.from(shot.data, 'base64'));
if (logs.length) console.error(logs.join('\n'));
console.log('wrote', out, Buffer.from(shot.data, 'base64').length, 'bytes');
ws.close();
edge.kill();
process.exit(0);
