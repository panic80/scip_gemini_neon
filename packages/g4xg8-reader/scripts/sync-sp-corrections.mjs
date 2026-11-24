// SharePoint Human-Correction Continual Learning Sync (Task 12)
//
// Queries confirmed & user-edited rows (ConfirmedAt != null || ReadEdited === true)
// from SharePoint `G4xG8 Request Documents` and `G4xG8 ARI Receipts` via the
// signed-in Chrome relay (/tmp/ari-sp/relay.json), downloads any new files into
// gitignored `data/corpus/<class>/` (SHA-256 deduped), and merges confirmed
// Vendor / Amount / TaxTotal / DocNumber / DocDate ground-truth labels into
// gitignored `data/corpus/field-labels.json` WITHOUT wiping manual Lab additions.
//
// Usage:
//   node scripts/sync-sp-corrections.mjs                # live sync from SharePoint
//   node scripts/sync-sp-corrections.mjs --dry-run      # audit what would be synced (0 writes)
//   node scripts/sync-sp-corrections.mjs --include-test # also include IsTest=true rows
//   node scripts/sync-sp-corrections.mjs --input-json <fixture.json> --corpus-dir <dir> [--dry-run]

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const DEFAULT_CORPUS_DIR = resolve(PKG_ROOT, 'data/corpus');
const RELAY_STATE = '/tmp/ari-sp/relay.json';
const SP_ORIGIN = 'https://018gc.sharepoint.com';
const SP_SITE = '/sites/ORG-03658-000-000';

export const ALLOWED_CLASSES = [
  'dnd645',
  'gc111',
  'cf942',
  'invoice',
  'quote',
  'receipt',
  'gas_receipt',
  'ari_sheet',
  'ari_invoice',
  'declaration',
  'statement',
];
const ALLOWED_CLASS_SET = new Set(ALLOWED_CLASSES);
const ALLOWED_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg']);

export function sanitizeSpFileName(name) {
  const base = basename(String(name || 'document.pdf')).replace(/[^A-Za-z0-9._-]/g, '_');
  const trimmed = base.replace(/^\.+/, '').slice(0, 120);
  return trimmed || 'document.pdf';
}

export function mapSpRowToClass(row, ariByDocId = new Map(), includeTest = false) {
  const fileName = String(row.FileLeafRef || row.fileName || '');
  const raw = `${row.DocKind || ''} ${row.DocType || ''} ${fileName}`.toLowerCase();
  const ari = ariByDocId.get(row.ID);

  if (!includeTest && /\btest\b/i.test(fileName) && !/invoice|645|111|942|quote|receipt/i.test(fileName)) {
    return '_skip_test';
  }
  if (/\d{10,}\.\d{4}-\d{2}-\d{2}|bank.*statement|bmo|cfmws monthly recap/i.test(fileName)) {
    return 'statement';
  }
  if (/ari activity sheet|s34-sheet|4s23-national defence|pack-00-sheet/i.test(`${row.DocType || ''} ${fileName}`)) {
    return 'ari_sheet';
  }
  if (/ari invoice|mbill|holman/i.test(`${row.DocType || ''} ${fileName}`)) {
    return 'ari_invoice';
  }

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
  if (/gas[\s_-]?receipt|fuel[\s_-]?receipt|essence|esso|petro|shell|ultramar|irving/i.test(raw)) return 'gas_receipt';
  if (/\bquote\b|quotation|estimate|soumission|devis/i.test(raw)) return 'quote';
  if (/\binvoice\b|facture/i.test(raw)) return 'invoice';
  if (/\breceipt\b|recu/i.test(raw)) return 'receipt';
  return '_unknown';
}

export function normalizeIsoDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (iso) return iso[1];
  const d = new Date(s);
  if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100) {
    return d.toISOString().slice(0, 10);
  }
  return '';
}

function toMoneyOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * Filters SharePoint Request Documents to rows with human verification or manual edits
 * (`ConfirmedAt != null || ReadEdited === true`), plus optionally linked confirmed ARI Receipts.
 */
export function filterConfirmedSpRows(docs, receipts = [], opts = {}) {
  const includeTest = Boolean(opts.includeTest);
  const ariByDocId = new Map();
  for (const r of receipts || []) {
    if (!r || !r.DocId) continue;
    if (!includeTest && r.IsTest) continue;
    if (!ariByDocId.has(r.DocId)) ariByDocId.set(r.DocId, []);
    ariByDocId.get(r.DocId).push(r);
  }

  const eligible = [];
  for (const row of docs || []) {
    if (!row) continue;
    if (!includeTest && row.IsTest) continue;
    const len = Number(row.File?.Length ?? row.fileLength ?? 0);
    if (len > 20 * 1024 * 1024) continue;
    const fileName = String(row.FileLeafRef || row.fileName || '');
    const ext = extname(fileName).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) continue;

    const linkedAri = ariByDocId.get(row.ID) || [];
    const hasConfirmedAri = linkedAri.some(
      (r) =>
        /confirmed|approved|verified|matched/i.test(String(r.Status || '')) ||
        Boolean(r.ReadEdited) ||
        (r.RTotal !== null && r.RTotal !== undefined && Number(r.RTotal) > 0 && Boolean(r.RStation)),
    );
    const isConfirmedOrEdited =
      Boolean(row.ConfirmedAt) || row.ReadEdited === true || hasConfirmedAri;
    if (!isConfirmedOrEdited) continue;

    const docClass = mapSpRowToClass(row, ariByDocId, includeTest);
    if (!ALLOWED_CLASS_SET.has(docClass)) continue;

    eligible.push({ row, docClass, linkedAri });
  }
  return { eligible, ariByDocId };
}

/**
 * Converts a confirmed SharePoint row (plus any linked ARI Receipt row) into the exact
 * `field-labels.json` record schema consumed by `scripts/train-fields.mjs` and `lab-server.mjs`.
 */
export function buildFieldLabelFromSpRow(row, docClass, sha256, relFile, linkedAri = []) {
  const cleanName = sanitizeSpFileName(row.FileLeafRef || row.fileName || 'document.pdf');
  const primaryAri =
    linkedAri.find((r) => r.RTotal !== null && r.RTotal !== undefined) || linkedAri[0] || null;

  const vendor = String(row.Vendor || primaryAri?.RStation || '').trim();
  const total = toMoneyOrNull(row.Amount ?? primaryAri?.RTotal);
  const tax = toMoneyOrNull(row.TaxTotal ?? row.Tax ?? primaryAri?.RHst ?? primaryAri?.RTax);
  const docNo = String(row.DocNumber || row.PONumber || '').trim();
  const docDate = normalizeIsoDate(row.DocDate || row.InvoiceDate || primaryAri?.RDate || '');

  return {
    sha256,
    docClass,
    fileName: cleanName,
    relFile,
    vendor,
    total,
    tax,
    docNo,
    docDate,
    notes: row.ReadEdited ? 'SharePoint ReadEdited=true' : 'SharePoint Confirmed',
    source: 'sharepoint',
    spDocId: row.ID ?? null,
    confirmedAt: row.ConfirmedAt || null,
    readEdited: Boolean(row.ReadEdited),
    savedAt: new Date().toISOString(),
  };
}

function indexExistingCorpusSha(corpusDir) {
  const bySha = new Map();
  if (!existsSync(corpusDir)) return bySha;
  for (const cls of ALLOWED_CLASSES) {
    const classDir = resolve(corpusDir, cls);
    if (!existsSync(classDir)) continue;
    for (const f of readdirSync(classDir)) {
      if (!ALLOWED_EXTS.has(extname(f).toLowerCase())) continue;
      const abs = resolve(classDir, f);
      try {
        const sha = createHash('sha256').update(readFileSync(abs)).digest('hex');
        bySha.set(sha, `${cls}/${f}`);
      } catch {
        /* ignore unreadable */
      }
    }
  }
  return bySha;
}

/**
 * Merges confirmed/edited SharePoint rows & bytes into `corpusDir` non-destructively:
 * - SHA-256 deduplicates files across existing corpus & label records
 * - Never overwrites or wipes existing manual Lab entries in `field-labels.json`
 * - Supports `dryRun: true` (zero filesystem mutations)
 * - Strictly guards against path traversal outside `corpusDir`
 */
export async function mergeSpCorrectionsIntoCorpus({
  corpusDir = DEFAULT_CORPUS_DIR,
  docs = [],
  receipts = [],
  fetchFileBytes,
  dryRun = false,
  includeTest = false,
}) {
  const absCorpus = resolve(corpusDir);
  const labelsPath = resolve(absCorpus, 'field-labels.json');
  let labels = {};
  if (existsSync(labelsPath)) {
    try {
      labels = JSON.parse(readFileSync(labelsPath, 'utf8'));
    } catch {
      labels = {};
    }
  }

  const existingBySha = indexExistingCorpusSha(absCorpus);
  const existingBySpId = new Map();
  for (const [sha, rec] of Object.entries(labels)) {
    if (rec && typeof rec === 'object' && rec.spDocId !== undefined && rec.spDocId !== null) {
      existingBySpId.set(String(rec.spDocId), { sha, rec });
    }
  }

  const { eligible } = filterConfirmedSpRows(docs, receipts, { includeTest });
  const stats = {
    scannedDocs: (docs || []).length,
    eligibleRows: eligible.length,
    downloadedFiles: 0,
    deduplicatedFiles: 0,
    labelsAdded: 0,
    labelsUpdated: 0,
    manualLabPreserved: 0,
    skippedDownloadErrors: 0,
    dryRun: Boolean(dryRun),
    actions: [],
  };

  for (const { row, docClass, linkedAri } of eligible) {
    const cleanName = sanitizeSpFileName(row.FileLeafRef || row.fileName || 'document.pdf');
    let bytes = null;
    let sha256 = '';
    let relFile = '';

    // Fast-path: if already synced by spDocId and file exists on disk, avoid re-downloading
    const cachedSp = row.ID !== undefined && row.ID !== null ? existingBySpId.get(String(row.ID)) : null;
    if (cachedSp && cachedSp.rec.relFile && existsSync(resolve(absCorpus, cachedSp.rec.relFile))) {
      sha256 = cachedSp.sha;
      relFile = cachedSp.rec.relFile;
      stats.deduplicatedFiles++;
    } else {
      if (typeof fetchFileBytes === 'function') {
        bytes = await fetchFileBytes(row);
      } else if (row.base64) {
        bytes = Buffer.from(String(row.base64), 'base64');
      }
      if (!bytes || bytes.length === 0) {
        stats.skippedDownloadErrors++;
        continue;
      }
      sha256 = createHash('sha256').update(bytes).digest('hex');

      if (existingBySha.has(sha256)) {
        relFile = existingBySha.get(sha256);
        stats.deduplicatedFiles++;
      } else {
        const targetFile = `${sha256.slice(0, 12)}-${cleanName}`;
        const classDir = resolve(absCorpus, docClass);
        const targetPath = resolve(classDir, targetFile);
        if (!targetPath.startsWith(absCorpus + sep)) {
          throw new Error(`Refusing to write outside corpusDir: ${targetPath}`);
        }
        relFile = `${docClass}/${targetFile}`;
        if (!dryRun) {
          mkdirSync(classDir, { recursive: true });
          writeFileSync(targetPath, bytes);
        }
        existingBySha.set(sha256, relFile);
        stats.downloadedFiles++;
        stats.actions.push({ type: 'download', docClass, relFile, spDocId: row.ID ?? null });
      }
    }

    const incoming = buildFieldLabelFromSpRow(row, docClass, sha256, relFile, linkedAri);
    const prev = labels[sha256];
    if (!prev) {
      labels[sha256] = incoming;
      stats.labelsAdded++;
      stats.actions.push({ type: 'label_add', docClass, sha256: sha256.slice(0, 12), spDocId: row.ID ?? null });
    } else if (prev.source !== 'sharepoint') {
      // Preserve manual Lab ground-truth labels untouched!
      stats.manualLabPreserved++;
      stats.actions.push({ type: 'preserve_manual', sha256: sha256.slice(0, 12) });
    } else {
      // Non-destructively fill any previously blank fields or newer SharePoint edits
      let changed = false;
      const merged = { ...prev };
      for (const k of ['vendor', 'docNo', 'docDate']) {
        if (incoming[k] && (!merged[k] || incoming.readEdited)) {
          if (merged[k] !== incoming[k]) {
            merged[k] = incoming[k];
            changed = true;
          }
        }
      }
      for (const k of ['total', 'tax']) {
        if (incoming[k] !== null && (merged[k] === null || merged[k] === undefined || incoming.readEdited)) {
          if (merged[k] !== incoming[k]) {
            merged[k] = incoming[k];
            changed = true;
          }
        }
      }
      if (changed) {
        merged.confirmedAt = incoming.confirmedAt || merged.confirmedAt;
        merged.readEdited = Boolean(merged.readEdited || incoming.readEdited);
        merged.savedAt = incoming.savedAt;
        labels[sha256] = merged;
        stats.labelsUpdated++;
        stats.actions.push({ type: 'label_update', sha256: sha256.slice(0, 12), spDocId: row.ID ?? null });
      }
    }
  }

  if (!dryRun && (stats.labelsAdded > 0 || stats.labelsUpdated > 0)) {
    mkdirSync(absCorpus, { recursive: true });
    writeFileSync(labelsPath, JSON.stringify(labels, null, 2) + '\n', 'utf8');
  }

  return { stats, labels };
}

async function runLiveSharePointSync({ corpusDir, dryRun, includeTest }) {
  if (!existsSync(RELAY_STATE)) {
    console.error('Chrome relay is not running (/tmp/ari-sp/relay.json missing).');
    process.exit(3);
  }
  const { port, token } = JSON.parse(readFileSync(RELAY_STATE, 'utf8'));

  const cdpSend = async (method, params = {}, sessionId, timeoutMs = 120000) => {
    const r = await fetch(`http://127.0.0.1:${port}/send`, {
      method: 'POST',
      headers: { 'x-relay-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ method, params, sessionId, timeoutMs }),
    });
    const d = await r.json();
    if (d.error) throw new Error(`${method}: ${d.error}`);
    return d.result;
  };
  const evalInSession = async (sessionId, expression, timeoutMs = 120000) => {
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
  };

  let targetId;
  try {
    const { targetInfos } = await cdpSend('Target.getTargets');
    const hit = targetInfos.find((t) => t.type === 'page' && t.url.includes('018gc.sharepoint.com'));
    if (!hit) throw new Error('No SharePoint tab open in Chrome');
    targetId = hit.targetId;
  } catch (err) {
    console.error(`Unable to reach SharePoint Chrome relay on port ${port}: ${err.message}`);
    process.exit(3);
  }

  const { sessionId } = await cdpSend('Target.attachToTarget', { targetId, flatten: true });
  try {
    const raw = await evalInSession(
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
        let docs = await getAll("/_api/web/lists/getbytitle('G4xG8 Request Documents')/items?$select=ID,FileLeafRef,FileRef,DocType,DocKind,Stage,Vendor,Amount,TaxTotal,DocNumber,DocDate,ReadEdited,ConfirmedAt,IsTest,File/Length&$expand=File&$top=500");
        if (docs?.error === 400) {
          docs = await getAll("/_api/web/lists/getbytitle('G4xG8 Request Documents')/items?$select=ID,FileLeafRef,FileRef,DocType,DocKind,Stage,Vendor,Amount,DocNumber,ReadEdited,ConfirmedAt,IsTest,File/Length&$expand=File&$top=500");
        }
        let receipts = await getAll("/_api/web/lists/getbytitle('G4xG8 ARI Receipts')/items?$select=ID,FileName,Kind,Status,DocId,RDate,RTotal,RHst,RLitres,RStation,IsTest&$top=500");
        if (receipts?.error === 400) {
          receipts = await getAll("/_api/web/lists/getbytitle('G4xG8 ARI Receipts')/items?$select=ID,FileName,Kind,Status,DocId,RDate,RTotal,RLitres,RStation,IsTest&$top=500");
        }
        return JSON.stringify({ docs, receipts });
      })()`,
    );
    const parsed = JSON.parse(raw);
    if (parsed.docs?.error) {
      throw new Error(`SharePoint Request Documents query failed: ${JSON.stringify(parsed.docs)}`);
    }

    const { stats } = await mergeSpCorrectionsIntoCorpus({
      corpusDir,
      docs: Array.isArray(parsed.docs) ? parsed.docs : [],
      receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
      dryRun,
      includeTest,
      fetchFileBytes: async (row) => {
        if (!row.FileRef) return null;
        const b64 = await evalInSession(
          sessionId,
          `(async () => {
            const u = location.origin + "${SP_SITE}/_api/web/GetFileByServerRelativeUrl('" + ${JSON.stringify(row.FileRef)}.replace(/'/g, "''") + "')/$value";
            const r = await fetch(u, { credentials: 'include' });
            if (!r.ok) return 'ERR:' + r.status;
            const buf = new Uint8Array(await r.arrayBuffer());
            let bin = '';
            for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
            return btoa(bin);
          })()`,
          90000,
        );
        if (!b64 || b64.startsWith('ERR:')) return null;
        return Buffer.from(b64, 'base64');
      },
    });
    return stats;
  } finally {
    await cdpSend('Target.detachFromTarget', { sessionId }).catch(() => {});
  }
}

// CLI entry point
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const includeTest = args.includes('--include-test');
  const corpusIdx = args.indexOf('--corpus-dir');
  const corpusDir = corpusIdx >= 0 && args[corpusIdx + 1] ? resolve(args[corpusIdx + 1]) : DEFAULT_CORPUS_DIR;
  const inputIdx = args.indexOf('--input-json');
  const inputJsonPath = inputIdx >= 0 && args[inputIdx + 1] ? resolve(args[inputIdx + 1]) : '';

  const run = async () => {
    let stats;
    if (inputJsonPath) {
      const payload = JSON.parse(readFileSync(inputJsonPath, 'utf8'));
      const res = await mergeSpCorrectionsIntoCorpus({
        corpusDir,
        docs: payload.docs || [],
        receipts: payload.receipts || [],
        dryRun,
        includeTest,
      });
      stats = res.stats;
    } else {
      stats = await runLiveSharePointSync({ corpusDir, dryRun, includeTest });
    }
    console.log(
      `[sync-sp] ${stats.dryRun ? '(DRY RUN) ' : ''}scanned=${stats.scannedDocs} eligible=${stats.eligibleRows} downloaded=${stats.downloadedFiles} deduped=${stats.deduplicatedFiles} labelsAdded=${stats.labelsAdded} labelsUpdated=${stats.labelsUpdated} manualPreserved=${stats.manualLabPreserved}`,
    );
  };

  run().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
