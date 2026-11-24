// Deploy dist/G4xG8FastNativeV3.osts and dist/G4xG8ScanOcrV3.osts to SharePoint
// (/sites/ORG-03658-000-000/G4xG8Reader/) via the signed-in Chrome relay (/tmp/ari-sp/relay.json).
//
// Usage:
//   node scripts/deploy-osts.mjs                # deploy BOTH FastNativeV3 + ScanOcrV3
//   node scripts/deploy-osts.mjs --only native  # deploy only G4xG8FastNativeV3.osts
//   node scripts/deploy-osts.mjs --only scan    # deploy only G4xG8ScanOcrV3.osts
//   node scripts/deploy-osts.mjs --dry-run      # back up & verify envelope parity without uploading
//
// Safety steps per script:
//   1. Verifies local .osts exists, schema is valid, and file size is well below Office Scripts' 2 MB ceiling
//   2. Backs up the currently-live SharePoint .osts into gitignored data/backups/
//   3. Verifies .osts JSON envelope key parity (version/description/parameterInfo/apiInfo/body)
//   4. Uploads via SharePoint REST Files/add(..., overwrite=true) preserving ID, UniqueId & version history
//   5. Reads back the live file from SharePoint and verifies exact SHA-256 byte parity

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const backupDir = resolve(pkgRoot, 'data/backups');
const RELAY_STATE = '/tmp/ari-sp/relay.json';
const SP_ORIGIN = 'https://018gc.sharepoint.com';
const SP_SITE = '/sites/ORG-03658-000-000';
const FOLDER_REL = `${SP_SITE}/G4xG8Reader`;
const MAX_OSTS_BYTES = 1_800_000;

const ALL_TARGETS = [
  { key: 'native', fileName: 'G4xG8FastNativeV3.osts', stem: 'G4xG8FastNativeV3' },
  { key: 'scan', fileName: 'G4xG8ScanOcrV3.osts', stem: 'G4xG8ScanOcrV3' },
];

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const onlyIdx = args.indexOf('--only');
const onlyKey = onlyIdx >= 0 ? String(args[onlyIdx + 1] || '').toLowerCase() : '';
const targets = onlyKey ? ALL_TARGETS.filter((t) => t.key === onlyKey) : ALL_TARGETS;
if (targets.length === 0) {
  console.error(`Invalid --only "${onlyKey}". Use "native" or "scan".`);
  process.exit(1);
}

const prepared = targets.map((t) => {
  const distPath = resolve(pkgRoot, 'dist', t.fileName);
  if (!existsSync(distPath)) {
    console.error(`Missing ${distPath}. Run "npm run build" first.`);
    process.exit(1);
  }
  const localBytes = readFileSync(distPath);
  if (localBytes.length > MAX_OSTS_BYTES) {
    throw new Error(
      `${t.fileName} is ${localBytes.length} bytes (exceeds safe ceiling ${MAX_OSTS_BYTES} bytes).`,
    );
  }
  const localSha = createHash('sha256').update(localBytes).digest('hex');
  const localEnv = JSON.parse(localBytes.toString('utf8'));
  if (!localEnv.body || typeof localEnv.body !== 'string' || !localEnv.parameterInfo) {
    throw new Error(`${t.fileName} is missing required body or parameterInfo fields`);
  }
  return { ...t, distPath, localBytes, localSha, localEnv, fileRel: `${FOLDER_REL}/${t.fileName}` };
});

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

const spOrigin = new URL(hit.url).origin;
if (spOrigin !== SP_ORIGIN && spOrigin !== `${SP_ORIGIN}.mcas.ms`) {
  throw new Error(`Unexpected SharePoint tab origin: ${spOrigin}`);
}
// Wake tab if Chrome Memory Saver froze/discarded it
await cdpSend('Target.activateTarget', { targetId: hit.targetId }).catch(() => {});

const { sessionId } = await cdpSend('Target.attachToTarget', { targetId: hit.targetId, flatten: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
mkdirSync(backupDir, { recursive: true });

try {
  for (const item of prepared) {
    console.log(`\n=== ${item.fileName} (${item.localBytes.length} bytes, sha256=${item.localSha.slice(0, 12)}…) ===`);

    // 1. Download backup of currently-live .osts
    const prevB64 = await evalInSession(
      sessionId,
      `(async () => {
        const r = await fetch("${spOrigin}${SP_SITE}/_api/web/GetFileByServerRelativeUrl('${item.fileRel}')/$value", { credentials: "include" });
        if (!r.ok) return "ERR:" + r.status;
        const buf = new Uint8Array(await r.arrayBuffer());
        let bin = "";
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return btoa(bin);
      })()`,
    );
    if (!prevB64 || prevB64.startsWith('ERR:')) {
      throw new Error(`Failed to back up live ${item.fileName}: ${prevB64}`);
    }
    const prevBytes = Buffer.from(prevB64, 'base64');
    const prevEnv = JSON.parse(prevBytes.toString('utf8'));
    const prevKeys = Object.keys(prevEnv).sort().join(',');
    const localKeys = Object.keys(item.localEnv).sort().join(',');
    if (prevKeys !== localKeys) {
      throw new Error(
        `Envelope key mismatch for ${item.fileName}! live=[${prevKeys}] vs local=[${localKeys}]`,
      );
    }
    const backupPath = join(backupDir, `${item.stem}.backup-${stamp}.osts`);
    writeFileSync(backupPath, prevBytes);
    console.log(`  Backed up live ${item.fileName} (${prevBytes.length} bytes) -> ${backupPath}`);

    if (dryRun) {
      console.log(`  [dry-run] Envelope keys match ([${localKeys}]). Skipping upload.`);
      continue;
    }

    // 2. Upload new .osts with fresh X-RequestDigest
    const uploadB64 = item.localBytes.toString('base64');
    const uploadRes = JSON.parse(
      await evalInSession(
        sessionId,
        `(async () => {
          const ctxR = await fetch("${spOrigin}${SP_SITE}/_api/contextinfo", {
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
          const upUrl = "${spOrigin}${SP_SITE}/_api/web/GetFolderByServerRelativeUrl('${FOLDER_REL}')/Files/add(url='${item.fileName}',overwrite=true)";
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
      throw new Error(`SharePoint upload failed for ${item.fileName}: ${JSON.stringify(uploadRes)}`);
    }
    const meta = JSON.parse(uploadRes.body);
    console.log(
      `  Uploaded ${item.fileName}: status=${uploadRes.status} length=${meta.Length} uniqueId=${meta.UniqueId} modified=${meta.TimeLastModified}`,
    );

    // 3. Read back from SharePoint & verify exact SHA-256 parity
    const verifyB64 = await evalInSession(
      sessionId,
      `(async () => {
        const r = await fetch("${spOrigin}${SP_SITE}/_api/web/GetFileByServerRelativeUrl('${item.fileRel}')/$value?t=" + Date.now(), { credentials: "include", cache: "no-store" });
        if (!r.ok) return "ERR:" + r.status;
        const buf = new Uint8Array(await r.arrayBuffer());
        let bin = "";
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        return btoa(bin);
      })()`,
    );
    if (!verifyB64 || verifyB64.startsWith('ERR:')) {
      throw new Error(`Read-back verify failed for ${item.fileName}: ${verifyB64}`);
    }
    const remoteBytes = Buffer.from(verifyB64, 'base64');
    const remoteSha = createHash('sha256').update(remoteBytes).digest('hex');
    if (remoteSha !== item.localSha) {
      throw new Error(
        `SHA-256 mismatch after upload for ${item.fileName}! local=${item.localSha} remote=${remoteSha}`,
      );
    }
    console.log(
      `  Verified SharePoint byte parity: SHA-256=${remoteSha} (${remoteBytes.length} bytes)`,
    );
  }
  console.log(`\nDone (${prepared.length} script${prepared.length === 1 ? '' : 's'} ${dryRun ? 'checked' : 'deployed & verified'}).`);
} finally {
  await cdpSend('Target.detachFromTarget', { sessionId }).catch(() => {});
}
