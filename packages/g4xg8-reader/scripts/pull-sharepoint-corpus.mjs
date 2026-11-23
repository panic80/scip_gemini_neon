// Pull real labeled documents from SharePoint (G4xG8 Request Documents + G4xG8 ARI Receipts)
// via the signed-in Chrome relay (/tmp/ari-sp/relay.json) into gitignored data/corpus/<class>/
//
// Usage:
//   node scripts/pull-sharepoint-corpus.mjs --audit-only
//   node scripts/pull-sharepoint-corpus.mjs --limit 25 --include-test

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const corpusDir = resolve(pkgRoot, 'data/corpus');
const RELAY_STATE = '/tmp/ari-sp/relay.json';
const SP_ORIGIN = 'https://018gc.sharepoint.com';
const SP_SITE = '/sites/ORG-03658-000-000';

const args = process.argv.slice(2);
const auditOnly = args.includes('--audit-only');
const includeTest = args.includes('--include-test');
const limitIdx = args.indexOf('--limit');
const perClassLimit = limitIdx >= 0 && args[limitIdx + 1] ? Math.max(1, +args[limitIdx + 1]) : 40;

if (!existsSync(RELAY_STATE)) {
  console.error('Chrome relay is not running (/tmp/ari-sp/relay.json missing).');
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

async function ensureSharePointTab() {
  const { targetInfos } = await cdpSend('Target.getTargets');
  const pages = targetInfos.filter((t) => t.type === 'page');
  const hit = pages.find((t) => t.url.includes('018gc.sharepoint.com/sites/ORG-03658-000-000'));
  if (hit) return hit.targetId;
  const { targetId } = await cdpSend('Target.createTarget', {
    url: `${SP_ORIGIN}${SP_SITE}`,
    background: true,
  });
  const start = Date.now();
  while (Date.now() - start < 15000) {
    await new Promise((r) => setTimeout(r, 1500));
    const { targetInfo } = await cdpSend('Target.getTargetInfo', { targetId });
    if (targetInfo.url.includes('018gc.sharepoint.com/sites/ORG-03658-000-000')) break;
  }
  return targetId;
}

async function evalInSession(sessionId, expression, timeoutMs = 120000) {
  const r = await cdpSend(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    sessionId,
    timeoutMs,
  );
  if (r.exceptionDetails) {
    throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails).slice(0, 600)}`);
  }
  return r.result?.value;
}

function mapToMlClass(row, ariByDocId) {
  const fileName = String(row.FileLeafRef || '');
  const raw = `${row.DocKind || ''} ${row.DocType || ''} ${fileName}`.toLowerCase();
  const ari = ariByDocId.get(row.ID);

  // Skip synthetic smoke-test files explicitly named TEST
  if (/\btest\b/i.test(fileName) && !/invoice|645|111|942/i.test(fileName)) {
    return '_skip_test';
  }
  // Known real filename patterns
  if (/\d{10,}\.\d{4}-\d{2}-\d{2}|bank.*statement|bmo/i.test(fileName)) return 'statement';
  if (/mbill|holman|ari\s*-\s*m\d+/i.test(fileName)) {
    if (/mbill|invoice/i.test(fileName) || /ari invoice/i.test(row.DocType || '')) return 'ari_invoice';
  }
  if (/s34-sheet|4s23-national defence|pack-00-sheet/i.test(fileName)) return 'ari_sheet';
  if (/ari activity sheet/i.test(row.DocType || '')) return 'ari_sheet';
  if (/ari invoice/i.test(row.DocType || '')) return 'ari_invoice';
  if (/cfmws monthly recap/i.test(fileName)) return 'statement';

  if (ari && ari.length > 0) {
    const kinds = new Set(ari.map((x) => String(x.Kind || '').toLowerCase()).filter(Boolean));
    if (kinds.has('sheet') && kinds.size === 1) return 'ari_sheet';
    if (kinds.has('declaration') && !kinds.has('receipt')) return 'declaration';
    if (kinds.has('receipt') && !kinds.has('sheet')) return 'gas_receipt';
  }

  if (/dnd[\s_-]?645|\b645\b|\bmse\b/i.test(raw)) return 'dnd645';
  if (/gc[\s_-]?111|\b111\b|\blpo\b|purchase[\s_-]?order/i.test(raw)) return 'gc111';
  if (/(?:cf|fc|pwgsc|tpsgc)[\s_-]?942|\b942\b|call[\s_-]?up|\bsoa\b|standing[\s_-]?offer/i.test(raw)) return 'cf942';
  if (/ari[\s_-]?sheet|activity[\s_-]?sheet|service[\s_-]?card/i.test(raw)) return 'ari_sheet';
  if (/ari[\s_-]?inv|mbill|holman/i.test(raw)) return 'ari_invoice';
  if (/decl(?:aration)?|lost[\s_-]?receipt|stat[\s_-]?dec/i.test(raw)) return 'declaration';
  if (/statement|bank|chequing|relev/i.test(raw)) return 'statement';
  if (/gas[\s_-]?receipt|fuel[\s_-]?receipt|essence|esso|petro|shell|ultramar|irving|smpg/i.test(raw)) return 'gas_receipt';
  if (/\bquote\b|quotation|estimate|soumission|devis/i.test(raw)) return 'quote';
  if (/\binvoice\b|facture/i.test(raw)) return 'invoice';
  if (/\breceipt\b|recu/i.test(raw)) return 'receipt';
  return '_review';
}

const targetId = await ensureSharePointTab();
const { sessionId } = await cdpSend('Target.attachToTarget', { targetId, flatten: true });

try {
  const inventoryRaw = await evalInSession(
    sessionId,
    `(async () => {
      const o = location.origin, site = '${SP_SITE}';
      const hdrs = { Accept: 'application/json;odata=nometadata' };
      const getAll = async (url) => {
        const out = [];
        let next = o + site + url;
        while (next && out.length < 3000) {
          const r = await fetch(next, { headers: hdrs, credentials: 'include' });
          if (!r.ok) return { error: r.status, url: next };
          const j = await r.json();
          out.push(...(j.value || []));
          next = j['odata.nextLink'] || j['@odata.nextLink'] || null;
        }
        return out;
      };
      const [docs, receipts, lists] = await Promise.all([
        getAll("/_api/web/lists/getbytitle('G4xG8 Request Documents')/items?$select=ID,FileLeafRef,FileRef,DocType,DocKind,Stage,Vendor,Amount,DocNumber,ReadEdited,ConfirmedAt,IsTest,File/Length&$expand=File&$top=500"),
        getAll("/_api/web/lists/getbytitle('G4xG8 ARI Receipts')/items?$select=ID,FileName,Kind,Status,DocId,RDate,RTotal,RLitres,RStation,IsTest&$top=500"),
        getAll("/_api/web/lists?$filter=Hidden eq false&$select=Title,BaseTemplate,ItemCount"),
      ]);
      return JSON.stringify({ docs, receipts, lists });
    })()`,
  );

  const parsed = JSON.parse(inventoryRaw);
  if (parsed.docs?.error) throw new Error(`SharePoint docs query failed: ${JSON.stringify(parsed.docs)}`);

  const allFilesRaw = (parsed.docs || []).filter((d) => Number(d.File?.Length || 0) > 0);
  const allReceiptsRaw = Array.isArray(parsed.receipts) ? parsed.receipts : [];
  const docLibraries = (parsed.lists || []).filter((l) => l.BaseTemplate === 101 && l.ItemCount > 0);

  console.log('=== SharePoint Document Libraries on ORG-03658-000-000 ===');
  for (const lib of docLibraries) {
    console.log(`  ${lib.Title.padEnd(36)} items=${lib.ItemCount}`);
  }

  const realCountAll = allFilesRaw.filter((d) => !d.IsTest).length;
  const testCountAll = allFilesRaw.filter((d) => d.IsTest).length;
  console.log(`\nG4xG8 Request Documents: ${allFilesRaw.length} files (${realCountAll} non-test, ${testCountAll} IsTest=true)`);
  console.log(`G4xG8 ARI Receipts:      ${allReceiptsRaw.length} rows`);

  const allDocs = allFilesRaw.filter(
    (d) => Number(d.File?.Length || 0) < 20 * 1024 * 1024 && (includeTest || !d.IsTest),
  );
  const ariByDocId = new Map();
  for (const r of allReceiptsRaw) {
    if (!r.DocId) continue;
    if (!ariByDocId.has(r.DocId)) ariByDocId.set(r.DocId, []);
    ariByDocId.get(r.DocId).push(r);
  }

  // Show breakdown by raw DocType / DocKind as well
  const byDocType = new Map();
  const byDocKind = new Map();
  for (const d of allFilesRaw) {
    const dt = d.DocType || '(blank)';
    const dk = d.DocKind || '(blank)';
    byDocType.set(dt, (byDocType.get(dt) || 0) + 1);
    byDocKind.set(dk, (byDocKind.get(dk) || 0) + 1);
  }
  console.log('\nBy SharePoint DocType (all files):');
  for (const [k, v] of [...byDocType.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(34)} ${v}`);
  }
  console.log('\nBy SharePoint DocKind (all files):');
  for (const [k, v] of [...byDocKind.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(34)} ${v}`);
  }

  const buckets = new Map();
  for (const d of allDocs) {
    const ext = extname(d.FileLeafRef || '').toLowerCase();
    if (!['.pdf', '.png', '.jpg', '.jpeg', '.webp'].includes(ext)) continue;
    const cls = mapToMlClass(d, ariByDocId);
    if (!buckets.has(cls)) buckets.set(cls, []);
    buckets.get(cls).push(d);
  }

  console.log(`\nMapped ML buckets (${includeTest ? 'including IsTest=true' : 'non-test only'}):`);
  for (const [cls, list] of [...buckets.entries()].sort()) {
    const confirmed = list.filter((x) => x.ConfirmedAt || x.Vendor || x.Amount).length;
    console.log(`  ${cls.padEnd(14)} ${String(list.length).padStart(4)} files (${confirmed} confirmed/extracted)`);
    for (const sample of list.slice(0, 4)) {
      console.log(`      ID=${sample.ID} [${sample.DocType || '-'} / ${sample.DocKind || '-'}] ${sample.FileLeafRef}`);
    }
  }

  if (auditOnly) {
    process.exit(0);
  }

  mkdirSync(corpusDir, { recursive: true });
  const manifestPath = join(corpusDir, 'manifest.json');
  const existingManifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8'))
    : { documents: [] };
  const byId = new Map(existingManifest.documents.map((d) => [d.id, d]));

  let downloaded = 0;
  let skipped = 0;
  for (const [cls, list] of buckets.entries()) {
    if (cls.startsWith('_')) continue;
    const classDir = join(corpusDir, cls);
    mkdirSync(classDir, { recursive: true });
    const sorted = [...list].sort(
      (a, b) =>
        Number(Boolean(b.ConfirmedAt)) - Number(Boolean(a.ConfirmedAt)) ||
        Number(Boolean(b.ReadEdited)) - Number(Boolean(a.ReadEdited)) ||
        (b.ID || 0) - (a.ID || 0),
    );
    for (const row of sorted.slice(0, perClassLimit)) {
      const id = `sp-doc-${row.ID}`;
      const ext = extname(row.FileLeafRef || '.pdf').toLowerCase() || '.pdf';
      const relFile = `${cls}/${id}${ext}`;
      const absFile = join(corpusDir, relFile);
      if (existsSync(absFile) && byId.has(id)) {
        skipped++;
        continue;
      }
      const b64 = await evalInSession(
        sessionId,
        `(async () => {
          const u = location.origin + "${SP_SITE}/_api/web/GetFileByServerRelativeUrl('" + ${JSON.stringify(row.FileRef)}.replace(/'/g, "''") + "')/$value";
          const r = await fetch(u, { credentials: 'include' });
          if (!r.ok) return 'ERR:' + r.status;
          const buf = new Uint8Array(await r.arrayBuffer());
          let bin = '';
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
          }
          return btoa(bin);
        })()`,
        90000,
      );
      if (!b64 || b64.startsWith('ERR:')) {
        console.warn(`  Failed download ID=${row.ID}: ${b64}`);
        continue;
      }
      const bytes = Buffer.from(b64, 'base64');
      const sha = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
      writeFileSync(absFile, bytes);
      byId.set(id, {
        id,
        file: relFile,
        label: cls,
        sha256: sha,
        spDocId: row.ID,
        spDocType: row.DocType || '',
        spDocKind: row.DocKind || '',
        confirmed: Boolean(row.ConfirmedAt),
      });
      downloaded++;
    }
  }

  writeFileSync(
    manifestPath,
    JSON.stringify({ updatedAt: new Date().toISOString(), documents: [...byId.values()] }, null, 2) + '\n',
    'utf8',
  );
  console.log(`\nSaved corpus to ${corpusDir}: ${downloaded} downloaded, ${skipped} cached, ${byId.size} total in manifest.`);
} finally {
  await cdpSend('Target.detachFromTarget', { sessionId }).catch(() => {});
}
