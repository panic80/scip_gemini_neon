// Deploy dist/G4xG8FastNativeV3.osts to SharePoint (/sites/ORG-03658-000-000/G4xG8Reader/G4xG8FastNativeV3.osts)
// via the signed-in Chrome relay (/tmp/ari-sp/relay.json).
//
// Safety steps:
//   1. Backs up the currently-live SharePoint .osts into gitignored data/backups/
//   2. Verifies .osts JSON envelope schema parity (version/description/parameterInfo/apiInfo/body)
//   3. Uploads via SharePoint REST Files/add(..., overwrite=true) preserving ID, UniqueId & version history
//   4. Reads back the live file from SharePoint and verifies exact SHA-256 byte parity

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const distPath = resolve(pkgRoot, 'dist/G4xG8FastNativeV3.osts');
const backupDir = resolve(pkgRoot, 'data/backups');
const RELAY_STATE = '/tmp/ari-sp/relay.json';
const SP_ORIGIN = 'https://018gc.sharepoint.com';
const SP_SITE = '/sites/ORG-03658-000-000';
const FOLDER_REL = `${SP_SITE}/G4xG8Reader`;
const FILE_NAME = 'G4xG8FastNativeV3.osts';
const FILE_REL = `${FOLDER_REL}/${FILE_NAME}`;

if (!existsSync(distPath)) {
  console.error(`Missing ${distPath}. Run "npm run build" first.`);
  process.exit(1);
}
if (!existsSync(RELAY_STATE)) {
  console.error('Chrome relay not running (/tmp/ari-sp/relay.json missing).');
  process.exit(3);
}

const localBytes = readFileSync(distPath);
const localSha = createHash('sha256').update(localBytes).digest('hex');
const localEnv = JSON.parse(localBytes.toString('utf8'));
if (!localEnv.body || typeof localEnv.body !== 'string' || !localEnv.parameterInfo) {
  throw new Error('Built .osts is missing required body or parameterInfo fields');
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
async function evalInSession(sessionId, expression, timeoutMs = 120000) {
  const r = await cdpSend(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    sessionId,
    timeoutMs,
  );
  if (r.exceptionDetails) {
    throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails).slice(0, 800)}`);
  }
  return r.result?.value;
}

const { targetInfos } = await cdpSend('Target.getTargets');
const hit = targetInfos.find((t) => t.type === 'page' && t.url.includes('018gc.sharepoint.com'));
if (!hit) throw new Error('No SharePoint tab open in Chrome');

const { sessionId } = await cdpSend('Target.attachToTarget', { targetId: hit.targetId, flatten: true });
try {
  // 1. Download backup of currently-live .osts
  const prevB64 = await evalInSession(
    sessionId,
    `(async () => {
      const r = await fetch("${SP_ORIGIN}${SP_SITE}/_api/web/GetFileByServerRelativeUrl('${FILE_REL}')/$value", { credentials: "include" });
      if (!r.ok) return "ERR:" + r.status;
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(bin);
    })()`,
  );
  if (!prevB64 || prevB64.startsWith('ERR:')) {
    throw new Error(`Failed to back up live .osts: ${prevB64}`);
  }
  const prevBytes = Buffer.from(prevB64, 'base64');
  const prevEnv = JSON.parse(prevBytes.toString('utf8'));
  const prevKeys = Object.keys(prevEnv).sort().join(',');
  const localKeys = Object.keys(localEnv).sort().join(',');
  if (prevKeys !== localKeys) {
    throw new Error(`Envelope key mismatch! live=[${prevKeys}] vs local=[${localKeys}]`);
  }
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupPath = join(backupDir, `G4xG8FastNativeV3.backup-${stamp}.osts`);
  writeFileSync(backupPath, prevBytes);
  console.log(`Backed up live .osts (${prevBytes.length} bytes) -> ${backupPath}`);

  // 2. Upload new .osts with fresh X-RequestDigest
  const uploadB64 = localBytes.toString('base64');
  const uploadRes = JSON.parse(
    await evalInSession(
      sessionId,
      `(async () => {
        const ctxR = await fetch("${SP_ORIGIN}${SP_SITE}/_api/contextinfo", {
          method: "POST",
          headers: { Accept: "application/json;odata=nometadata" },
          credentials: "include",
        });
        if (!ctxR.ok) return JSON.stringify({ error: "contextinfo_" + ctxR.status });
        const ctx = await ctxR.json();
        const digest = ctx.FormDigestValue;
        const bin = atob(${JSON.stringify(uploadB64)});
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const upUrl = "${SP_ORIGIN}${SP_SITE}/_api/web/GetFolderByServerRelativeUrl('${FOLDER_REL}')/Files/add(url='${FILE_NAME}',overwrite=true)";
        const upR = await fetch(upUrl, {
          method: "POST",
          headers: {
            Accept: "application/json;odata=nometadata",
            "X-RequestDigest": digest,
            "Content-Type": "application/octet-stream",
          },
          body: bytes,
          credentials: "include",
        });
        const text = await upR.text();
        return JSON.stringify({ status: upR.status, ok: upR.ok, body: text.slice(0, 1200) });
      })()`,
    ),
  );
  if (!uploadRes.ok) {
    throw new Error(`SharePoint upload failed: ${JSON.stringify(uploadRes)}`);
  }
  const meta = JSON.parse(uploadRes.body);
  console.log(
    `Uploaded ${FILE_NAME}: status=${uploadRes.status} length=${meta.Length} uniqueId=${meta.UniqueId} modified=${meta.TimeLastModified}`,
  );

  // 3. Read back from SharePoint & verify exact SHA-256 parity
  const verifyB64 = await evalInSession(
    sessionId,
    `(async () => {
      const r = await fetch("${SP_ORIGIN}${SP_SITE}/_api/web/GetFileByServerRelativeUrl('${FILE_REL}')/$value?t=" + Date.now(), { credentials: "include", cache: "no-store" });
      if (!r.ok) return "ERR:" + r.status;
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(bin);
    })()`,
  );
  const remoteBytes = Buffer.from(verifyB64, 'base64');
  const remoteSha = createHash('sha256').update(remoteBytes).digest('hex');
  if (remoteSha !== localSha) {
    throw new Error(`SHA-256 mismatch after upload! local=${localSha} remote=${remoteSha}`);
  }
  console.log(`Verified SharePoint byte parity: SHA-256=${remoteSha} (${remoteBytes.length} bytes)`);
} finally {
  await cdpSend('Target.detachFromTarget', { sessionId }).catch(() => {});
}
