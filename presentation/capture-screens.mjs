// Takes the dashboard screenshots used in the deck.
//
// Input:  a standalone preview HTML exported by the pa-preview tool (export_html) using
//         presentation/fixtures.deck.json, so every record on screen is made up.
// Output: presentation/assets/<name>.png at 2x resolution, cropped to the app canvas.
//
// Usage:  node capture-screens.mjs /path/to/export.html [shotName ...]
//
// It drives its own headless Chrome with a throwaway profile. It never touches the
// signed-in browser and makes no network requests (the HTML is self-contained).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CANVAS = { width: 1366, height: 768 };

// The previewer hardcodes its signed-in user. Swap in the made-up persona everywhere.
const PERSONA = [
  ['WO Albert Kim', 'WO J. Bloggins'],
  ['Albert Kim', 'J. Bloggins'],
  ['albert.kim@', 'j.bloggins@'],
  ['KIM_A', 'BLOGGINS_J'],
];

// name -> screen, plus optional JavaScript to run in the page before the shot.
export const SHOTS = {
  welcome: { screen: 'scrWelcome' },
  overview: { screen: 'scrOverview' },
  'io-detail': { screen: 'scrIODetail' },
  'fin-requests': { screen: 'scrFinRequests' },
  'fin-new': { screen: 'scrFCRNew' },
  'who-can-sign': { screen: 'scrWhoCanSign' },
  'view-doas': { screen: 'scrViewDOAs' },
  'doa-holders': { screen: 'scrDOAHolders' },
  ari: { screen: 'scrAri' },
  'ari-b': { screen: 'scrAriB' },
  'ari-test': { screen: 'scrAriTest' },
  'ari-test2': { screen: 'scrAriTest2' },
  'ari-upload': { screen: 'scrAriTest2_1' },
  repository: { screen: 'scrRepository' },
  'upload-lab': { screen: 'scrUploadLab' },
  admin: { screen: 'scrAdmin' },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const [exportPath, ...only] = process.argv.slice(2);
  if (!exportPath || !existsSync(exportPath)) {
    console.error('Usage: node capture-screens.mjs /path/to/export.html [shotName ...]');
    process.exit(2);
  }
  const work = mkdtempSync(join(tmpdir(), 'g4deck-shots-'));
  let html = readFileSync(exportPath, 'utf8');
  for (const [from, to] of PERSONA) html = html.split(from).join(to);
  // Hide the previewer's own toolbar so the page is only the app canvas at 100%.
  html = html.replace(
    '</head>',
    `<style>.studio-bar,.inspector{display:none!important}
     .canvas-area{padding:0!important;background:#fff!important;justify-content:flex-start!important;overflow:hidden!important}
     .canvas-scale-wrapper{box-shadow:none!important;border-radius:0!important}</style></head>`,
  );
  const page = join(work, 'app.html');
  writeFileSync(page, html);
  const left = html.match(/Albert|albert\.kim/g);
  if (left) throw new Error(`persona swap incomplete: ${left.length} leftover match(es)`);

  const profile = join(work, 'profile');
  // Window is canvas + 40px so the previewer's "fit" zoom resolves to exactly 100%.
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--hide-scrollbars',
      '--no-first-run',
      '--disable-extensions',
      `--window-size=${CANVAS.width + 40},${CANVAS.height + 40}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  try {
    const portFile = join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
    const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
    const outDir = resolve(here, 'assets');
    mkdirSync(outDir, { recursive: true });

    for (const [name, shot] of Object.entries(SHOTS)) {
      if (only.length && !only.includes(name)) continue;
      const url = `${pathToFileURL(page).href}?screen=${shot.screen}`;
      const tab = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json());
      const ws = new WebSocket(tab.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('devtools socket failed')); });
      let id = 0;
      const pending = new Map();
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
      };
      const send = (method, params = {}) => new Promise((res, rej) => {
        const i = ++id;
        pending.set(i, (d) => (d.error ? rej(new Error(`${method}: ${d.error.message}`)) : res(d.result)));
        ws.send(JSON.stringify({ id: i, method, params }));
      });
      const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
        return r.result.value;
      };
      await send('Emulation.setDeviceMetricsOverride', { width: CANVAS.width + 40, height: CANVAS.height + 40, deviceScaleFactor: 2, mobile: false });
      for (let i = 0; i < 60; i++) {
        if (await evaluate('!!document.querySelector(".pa-canvas-frame") && document.querySelectorAll(".pa-ctrl").length > 3')) break;
        await sleep(150);
      }
      // Switch screens through the previewer's own screen picker (hidden by the CSS above).
      const picked = await evaluate(
        `(() => { const s = document.getElementById('selScreen'); if (!s) return 'no picker';
          if (![...s.options].some((o) => o.value === ${JSON.stringify(shot.screen)})) return 'unknown screen';
          s.value = ${JSON.stringify(shot.screen)}; s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`,
      );
      if (picked !== 'ok') throw new Error(`${name}: could not open ${shot.screen} (${picked})`);
      await sleep(900);
      if (shot.before) { await evaluate(shot.before); await sleep(700); }
      const box = await evaluate(
        '(() => { const r = document.querySelector(".pa-canvas-frame").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, active: document.getElementById("selScreen")?.value, n: document.querySelectorAll(".pa-ctrl").length }; })()',
      );
      const png = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: box.x, y: box.y, width: Math.round(box.w), height: Math.round(box.h), scale: 1 },
        captureBeyondViewport: false,
      });
      writeFileSync(join(outDir, `${name}.png`), Buffer.from(png.data, 'base64'));
      console.log(`${name}.png  ${Math.round(box.w)}x${Math.round(box.h)} @2x  controls=${box.n}  (${box.active})`);
      ws.close();
      await fetch(`http://127.0.0.1:${port}/json/close/${tab.id}`).catch(() => {});
    }
  } finally {
    chrome.kill();
    await sleep(300);
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
