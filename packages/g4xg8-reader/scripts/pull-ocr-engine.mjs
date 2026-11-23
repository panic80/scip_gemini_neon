// Pull live SharePoint Tesseract SIMD WASM assets from /sites/ORG-03658-000-000/G4xG8Reader/
// into gitignored packages/g4xg8-reader/data/engine/ so local tests and Lab run the exact
// bit-for-bit Office Scripts WASM OCR engine.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const engineDir = resolve(pkgRoot, 'data/engine');
const RELAY_STATE = '/tmp/ari-sp/relay.json';
const SP_ORIGIN = 'https://018gc.sharepoint.com';
const SP_SITE = '/sites/ORG-03658-000-000';

const FILES = [
  { name: 'tesseract-core-simd-lstm.js.gz', path: `${SP_SITE}/G4xG8Reader/engine/tesseract-core-simd-lstm.js.gz` },
  { name: 'tesseract-core-simd-lstm.wasm.gz', path: `${SP_SITE}/G4xG8Reader/engine/tesseract-core-simd-lstm.wasm.gz` },
  { name: 'eng.fast.traineddata.gz', path: `${SP_SITE}/G4xG8Reader/eng.fast.traineddata.gz` },
  { name: 'fra.fast.traineddata.gz', path: `${SP_SITE}/G4xG8Reader/fra.fast.traineddata.gz` },
];

if (!existsSync(RELAY_STATE)) {
  console.error('Chrome relay not running (/tmp/ari-sp/relay.json missing).');
  process.exit(3);
}
const { port, token } = JSON.parse(readFileSync(RELAY_STATE, 'utf8'));

async function cdpSend(method, params = {}, sessionId, timeoutMs = 120000) {
  const r = await fetch(`http://127.0.0.1:${port}/send`, {
    method: 'POST',
    headers: { 'x-relay-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ method, params, sessionId, timeoutMs }),
  });
  const d = await r.json();
  if (d.error) throw new Error(`${method}: ${d.error}`);
  return d.result;
}

mkdirSync(engineDir, { recursive: true });
const { targetInfos } = await cdpSend('Target.getTargets');
const hit = targetInfos.find((t) => t.type === 'page' && t.url.includes('018gc.sharepoint.com'));
if (!hit) throw new Error('No SharePoint tab open in Chrome');

const { sessionId } = await cdpSend('Target.attachToTarget', { targetId: hit.targetId, flatten: true });
try {
  for (const f of FILES) {
    const dest = join(engineDir, f.name);
    if (existsSync(dest)) {
      console.log(`Cached: ${f.name} (${readFileSync(dest).length} bytes)`);
      continue;
    }
    const r = await cdpSend(
      'Runtime.evaluate',
      {
        expression: `(async () => {
          const res = await fetch("${SP_ORIGIN}${SP_SITE}/_api/web/GetFileByServerRelativeUrl('${f.path}')/$value", { credentials: "include" });
          if (!res.ok) return "ERR:" + res.status;
          const buf = new Uint8Array(await res.arrayBuffer());
          let bin = "";
          for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          return btoa(bin);
        })()`,
        returnByValue: true,
        awaitPromise: true,
      },
      sessionId,
      120000,
    );
    const b64 = r.result?.value;
    if (!b64 || String(b64).startsWith('ERR:')) {
      throw new Error(`Failed downloading ${f.name}: ${b64}`);
    }
    const bytes = Buffer.from(b64, 'base64');
    writeFileSync(dest, bytes);
    console.log(`Downloaded: ${f.name} (${bytes.length} bytes)`);
  }
} finally {
  await cdpSend('Target.detachFromTarget', { sessionId }).catch(() => {});
}
console.log(`All OCR engine assets ready in ${engineDir}`);
