// Build a verified, SHA-256-deduplicated real document corpus from SharePoint (ORG-03658-000-000)
// + local ARI MBILL folder into gitignored packages/g4xg8-reader/data/corpus/
//
// Strict hygiene:
//  - Excludes SOPs, handbooks, directories, templates, directives, and TEST smoke files
//  - Deduplicates by exact SHA-256 AND normalized text fingerprint (prevents CV fold leakage!)
//  - Verifies actual PDF text (native or local tesseract OCR) matches the target class

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const corpusDir = resolve(pkgRoot, 'data/corpus');
const cacheDir = join(corpusDir, '.sp-download-cache');
const ocrCacheDir = join(corpusDir, '.ocr-cache');
const RELAY_STATE = '/tmp/ari-sp/relay.json';
const SP_ORIGIN = 'https://018gc.sharepoint.com';
const SP_SITE = '/sites/ORG-03658-000-000';

const PER_CLASS_TARGET = 18;
const MAX_CANDIDATES_PER_CLASS = 36;
const MAX_FILE_BYTES = 3 * 1024 * 1024;

if (!existsSync(RELAY_STATE)) {
  console.error('Chrome relay not running (/tmp/ari-sp/relay.json missing).');
  process.exit(3);
}
const { port, token } = JSON.parse(readFileSync(RELAY_STATE, 'utf8'));

function loadNativeExtractor() {
  const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
  const src = readFileSync(srcPath, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  return new Function(`${js}\nreturn { extractNativePdfPages };`)();
}
const { extractNativePdfPages } = loadNativeExtractor();

function ocrPdfLocal(pdfPath, sha) {
  const cacheFile = join(ocrCacheDir, `${sha}.txt`);
  if (existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8');
  const work = mkdtempSync(join(tmpdir(), 'g4xg8-ocr-'));
  try {
    execFileSync('pdftoppm', ['-png', '-r', '160', '-f', '1', '-l', '2', pdfPath, join(work, 'p')], {
      stdio: 'ignore',
      timeout: 30000,
    });
    const imgs = readdirSync(work).filter((f) => f.endsWith('.png')).sort();
    const parts = [];
    for (const img of imgs) {
      const txt = execFileSync('tesseract', [join(work, img), 'stdout', '-l', 'eng', '--psm', '6'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 30000,
      });
      if (txt.trim()) parts.push(txt.trim());
    }
    const combined = parts.join('\n\n');
    mkdirSync(ocrCacheDir, { recursive: true });
    writeFileSync(cacheFile, combined, 'utf8');
    return combined;
  } catch {
    return '';
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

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
    throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails).slice(0, 600)}`);
  }
  return r.result?.value;
}

const EXCLUDE_PATH_RE =
  /(?:handbook|directory|directive|threshold|note to file|policy|policies|sop\b|manual|guide|presentation|briefing|test mixed|test receipts|template|blank|worksheet|anx b|annex b|environmental|aircraft|salary|paystub|standing orders|sitrep|canteen|donovia|grenade|musical support|travel request|cftpo)/i;

const NON_DOC_BODY_RE =
  /(?:operator'?s\s+manual|standing\s+orders|canadian\s+forces\s+task\s+plans|decisive\s+action\s+training|donovia|driver'?s\s+policies|musical\s+support\s+plan|travel\s+request\s+form|table\s+of\s+organization\s+and\s+equipment|financial\s+situation\s+report|authority\s+to\s+operate\s+a\s+unit\s+canteen|consulting\s+and\s+professional\s+services\s+contract)/i;

// Strict content verifier: prevents manuals, emails, or keyword-search false positives from corrupting labels
function verifyContentForClass(cls, text, pageCount, fileName) {
  const t = (text || '').replace(/\s+/g, ' ');
  if (t.replace(/\s+/g, '').length < 35) return { ok: false, reason: 'too_short' };
  const head = t.slice(0, 1500);

  if (NON_DOC_BODY_RE.test(head)) return { ok: false, reason: 'non_doc_manual_or_order' };
  // Exclude printed Outlook email chains
  if (/\bFrom:\s+.+\bSent:\s+.+\bTo:\s+/i.test(head)) return { ok: false, reason: 'email_thread' };

  const hasMoney = /\$?\d{1,3}(?:,\d{3})*\.\d{2}\b/.test(t);
  const is645Head = /\b(?:dnd|mdn)[\s_-]?645\b|requisition\s+for\s+mobile\s+support\s+equipment|demande\s+de\s+mat[eé]riel\s+mobile/i.test(head);
  const is111Head = /\bgc[\s_-]?111\b|government\s+of\s+canada\s+purchase\s+order|purchase\s+order\s+commande\s+d['’]achat|bon\s+de\s+commande\s+du\s+gouvernement/i.test(head);
  const is942Head = /\b(?:pwgsc|tpsgc|cf|fc|dnd)[\s_-]?942\b|call[- ]?up\s+against\s+a\s+standing\s+offer|commande\s+subs[eé]quente\s+[aà]\s+une\s+offre/i.test(head);
  const isAriSheet = /service\s+card\s+activity\s+details|(?:\bgross\s+amount\b.*\bbilled\s+amount\b)/i.test(head);
  const isAriInv = /(?:ari\s+financial\s+services|services\s+financiers\s+ari|holman)/i.test(t) && /\binvoice|facture|total\s+amount\s+prior\s+to\s+taxes\b/i.test(t) && !isAriSheet;
  const isDecl = /\b(?:statutory\s+declaration|d[eé]claration\s+solennelle|lost\s+receipt|in\s+lieu\s+of\s+(?:a\s+)?receipt|solemnly\s+declare)\b/i.test(head);
  const isFuel = /\b(?:esso|petro-?canada|shell|ultramar|pioneer|irving|circle\s*k|canadian\s+tire\s+gas|co-?op\s+gas|costco\s+gas|unleaded|diesel|litres?|liters?|pump\s*#?\d|pompe\s*#?\d|price\s*\/\s*l|\/\s*l\b|essence)\b/i.test(t);
  const isStatement = /\b(?:banking\s+statement|account\s+statement|monthly\s+(?:statement|recap)|relev[eé]\s+de\s+compte|opening\s+balance|closing\s+balance|total\s+amounts\s+debited)\b/i.test(head);

  switch (cls) {
    case 'dnd645':
      return is645Head && pageCount <= 6 ? { ok: true } : { ok: false, reason: 'no_645_header' };
    case 'gc111':
      return is111Head && pageCount <= 25 ? { ok: true } : { ok: false, reason: 'no_gc111_header' };
    case 'cf942':
      return is942Head && pageCount <= 16 ? { ok: true } : { ok: false, reason: 'no_942_header' };
    case 'ari_sheet':
      return isAriSheet && pageCount <= 10 ? { ok: true } : { ok: false, reason: 'no_ari_sheet_header' };
    case 'ari_invoice':
      return isAriInv && pageCount <= 15 ? { ok: true } : { ok: false, reason: 'no_ari_inv_header' };
    case 'declaration':
      return isDecl && pageCount <= 3 ? { ok: true } : { ok: false, reason: 'no_decl_header' };
    case 'statement':
      return isStatement && !isAriSheet && !isAriInv && pageCount <= 20 ? { ok: true } : { ok: false, reason: 'no_statement_header' };
    case 'gas_receipt':
      return isFuel && pageCount <= 4 && !isAriSheet && !isAriInv && !is645Head && !is111Head && !is942Head && !isDecl && !isStatement && hasMoney
        ? { ok: true }
        : { ok: false, reason: 'no_gas_receipt_marker' };
    case 'receipt': {
      const hasRec = /\b(?:sales\s+receipt|customer\s+receipt|payment\s+receipt|receipt\s*(?:#|no|number|date)|^receipt\b|re[cç]u\s+de|transaction\s+record|customer\s+copy|merchant\s+copy|interac|visa|mastercard|cashier|terminal|pos\s+receipt)\b/i.test(head);
      const isQuoteOrInv = /\b(?:event\s+quote|quotation|quote\s*#|invoice\s*#|facture\s*#)\b/i.test(head);
      return hasRec && pageCount <= 2 && hasMoney && !isQuoteOrInv && !isFuel && !is645Head && !is111Head && !is942Head && !isAriSheet && !isAriInv && !isDecl && !isStatement
        ? { ok: true }
        : { ok: false, reason: 'no_retail_receipt_marker' };
    }
    case 'quote': {
      const hasQ = /\b(?:quotation|price\s+quote|sales\s+quote|event\s+quote|quote\s*(?:#|no|number|date|total)|estimate\s*(?:#|no|date|total)|soumission|devis|valid\s+until|valid\s+for\s+\d+\s+days|estimated\s+total)\b/i.test(head);
      const isPackingSlip = /\b(?:our\s+truck|packing\s+slip|delivery\s+slip|bill\s+of\s+lading)\b/i.test(head);
      const isInvHeader = /\b(?:tax\s+invoice|invoice\s*(?:#|no|number)|facture\s*(?:#|no)|balance\s+due|remit\s+payment)\b/i.test(head);
      return hasQ && pageCount <= 6 && hasMoney && !isPackingSlip && !isInvHeader && !is645Head && !is111Head && !is942Head && !isAriSheet && !isAriInv
        ? { ok: true }
        : { ok: false, reason: 'no_quote_header' };
    }
    case 'invoice': {
      const hasInv = /\b(?:invoice|facture)\b/i.test(head);
      const isQuoteHeader = /\b(?:quotation|this\s+is\s+not\s+an\s+invoice|soumission|devis|timesheet\/expense\s+register)\b/i.test(head);
      return hasInv && pageCount <= 8 && hasMoney && !isQuoteHeader && !is645Head && !is111Head && !is942Head && !isAriSheet && !isAriInv && !isStatement
        ? { ok: true }
        : { ok: false, reason: 'no_invoice_header' };
    }
    default:
      return { ok: false, reason: 'unknown_class' };
  }
}

function textFingerprint(text) {
  const norm = (text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

const { targetInfos } = await cdpSend('Target.getTargets');
const pages = targetInfos.filter((t) => t.type === 'page');
const hit = pages.find((t) => t.url.includes('018gc.sharepoint.com'));
if (!hit) throw new Error('No SharePoint tab open in Chrome');

const { sessionId } = await cdpSend('Target.attachToTarget', { targetId: hit.targetId, flatten: true });
mkdirSync(cacheDir, { recursive: true });
mkdirSync(corpusDir, { recursive: true });
for (const cls of [
  'dnd645', 'gc111', 'cf942', 'invoice', 'quote', 'receipt',
  'gas_receipt', 'ari_sheet', 'ari_invoice', 'declaration', 'statement',
]) {
  const dir = join(corpusDir, cls);
  if (!existsSync(dir)) continue;
  // Only refresh SharePoint-pulled real-* files so manually dropped samples are always preserved
  for (const f of readdirSync(dir)) {
    if (f.startsWith('real-')) rmSync(join(dir, f), { force: true });
  }
}

const accepted = [];
const seenSha = new Set();
const seenTextFp = new Set();
const perClassCount = new Map();
const rejectReasons = new Map();

function tryAcceptFile(cls, absSrcPath, sourceName, meta) {
  if ((perClassCount.get(cls) || 0) >= PER_CLASS_TARGET) return false;
  const buf = readFileSync(absSrcPath);
  if (buf.length < 500 || buf.length > MAX_FILE_BYTES) return false;
  const sha = createHash('sha256').update(buf).digest('hex').slice(0, 16);
  if (seenSha.has(sha)) {
    rejectReasons.set(`${cls}:dup_sha`, (rejectReasons.get(`${cls}:dup_sha`) || 0) + 1);
    return false;
  }

  let text = '';
  let pageCount = 1;
  let usedOcr = false;
  try {
    const { graph } = extractNativePdfPages(new Uint8Array(buf));
    pageCount = graph.pages.length || 1;
    const fieldVals = graph.pages
      .flatMap((p) => p.fields || [])
      .map((f) => `${f.name || ''} ${f.value || ''}`)
      .join(' ');
    text = `${graph.fullText || ''}\n${fieldVals}`.trim();
  } catch (err) {
    console.warn(`  [parse_err] ${cls} ${sourceName}: ${String(err).slice(0, 140)}`);
    rejectReasons.set(`${cls}:parse_err`, (rejectReasons.get(`${cls}:parse_err`) || 0) + 1);
  }
  if (text.replace(/\s+/g, '').length < 40) {
    const ocr = ocrPdfLocal(absSrcPath, sha);
    if (ocr.replace(/\s+/g, '').length >= 25) {
      text = `${text}\n${ocr}`.trim();
      usedOcr = true;
    }
  }

  const check = verifyContentForClass(cls, text, pageCount, sourceName);
  if (!check.ok) {
    rejectReasons.set(`${cls}:${check.reason}`, (rejectReasons.get(`${cls}:${check.reason}`) || 0) + 1);
    return false;
  }

  const tfp = textFingerprint(text);
  if (seenTextFp.has(tfp)) {
    rejectReasons.set(`${cls}:dup_text`, (rejectReasons.get(`${cls}:dup_text`) || 0) + 1);
    return false;
  }

  seenSha.add(sha);
  seenTextFp.add(tfp);
  const idx = (perClassCount.get(cls) || 0) + 1;
  perClassCount.set(cls, idx);

  const classDir = join(corpusDir, cls);
  mkdirSync(classDir, { recursive: true });
  const relFile = `${cls}/real-${cls}-${String(idx).padStart(2, '0')}-${sha}.pdf`;
  const destPath = join(corpusDir, relFile);
  if (!existsSync(destPath)) {
    copyFileSync(absSrcPath, destPath);
  }
  accepted.push({
    id: `real-${cls}-${sha}`,
    file: relFile,
    label: cls,
    sha256: sha,
    usedOcr,
    ...meta,
  });
  return true;
}

try {
  // 1. Optional local ARI MBILL & Activity Sheet folder via env var G4XG8_LOCAL_ARI_DIR
  const localAriDir = process.env.G4XG8_LOCAL_ARI_DIR || '';
  if (localAriDir && existsSync(localAriDir)) {
    for (const f of readdirSync(localAriDir).filter((x) => x.endsWith('.pdf')).sort()) {
      const cls = f.includes('CAN MBILL') ? 'ari_invoice' : 'ari_sheet';
      tryAcceptFile(cls, join(localAriDir, f), f, { source: 'local-ari' });
    }
  }

  // 2. Search SharePoint ORG-03658-000-000 for candidate PDFs per class
  const searchQueries = {
    dnd645: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("DND 645" OR "DND645" OR "DND-645" OR Filename:645 OR Filename:d645 OR "Mobile Support Equipment")',
    gc111: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("GC 111" OR "GC111" OR "GC-111" OR "Government of Canada Purchase Order")',
    cf942: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("942" OR "Call-Up Against a Standing Offer" OR "PWGSC-TPSGC 942" OR "Call-Up" "Standing Offer")',
    invoice: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf (Title:Invoice OR Filename:Invoice OR Title:INV OR Filename:INV OR Title:Facture) -MBILL -Holman',
    quote: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf (Title:Quote OR Filename:Quote OR Title:Quotation OR Title:Estimate OR Title:Soumission) -Threshold -Directive',
    receipt: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf (receipt OR "sales receipt" OR "customer copy" OR "transaction record" OR "receipts") -Declaration -Fuel -Esso -Petro -Shell -Gas -MBILL -Holman',
    gas_receipt: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf (SMPG OR Esso OR "Petro-Canada" OR Shell OR Ultramar OR "Fuel Receipt" OR "Gas" OR Holman) (receipt OR pump OR litre OR unleaded OR diesel)',
    ari_sheet: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("Service Card Activity Details" OR "4S23-NATIONAL DEFENCE" OR "S34-SHEET")',
    ari_invoice: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("CAN MBILL" OR "ARI Financial Services" OR "Holman" "Invoice")',
    declaration: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("Statutory Declaration" OR "Lost Receipt" OR "In lieu of receipt" OR "Stat Dec" OR "solemnly declare")',
    statement: 'path:"https://018gc.sharepoint.com/sites/ORG-03658-000-000" filetype:pdf ("Banking Statement" OR "Account Statement" OR "Monthly Recap" OR "Opening balance")',
  };

  const candidatesByClass = JSON.parse(
    await evalInSession(
      sessionId,
      `(async () => {
        const o = "${SP_ORIGIN}", site = "${SP_SITE}";
        const hdrs = { Accept: "application/json;odata=nometadata" };
        const queries = ${JSON.stringify(searchQueries)};
        const out = {};
        for (const [cls, q] of Object.entries(queries)) {
          const u = o + site + "/_api/search/query?querytext=" + encodeURIComponent("'" + q + "'") + "&rowlimit=${MAX_CANDIDATES_PER_CLASS}&selectproperties='Title,Path,Size,FileExtension'";
          const r = await fetch(u, { headers: hdrs, credentials: "include" });
          if (!r.ok) { out[cls] = []; continue; }
          const j = await r.json();
          const rows = (j.PrimaryQueryResult?.RelevantResults?.Table?.Rows || []).map(row => {
            const m = {};
            for (const c of row.Cells || []) m[c.Key] = c.Value;
            return { path: m.Path || "", size: Number(m.Size || 0) };
          });
          out[cls] = rows.filter(x => x.path.toLowerCase().endsWith(".pdf") && x.size > 500 && x.size < ${MAX_FILE_BYTES});
        }
        // Also explicitly include G4xG8 Request Documents files (bank statements, Holman, SMPG, CFMWS)
        const g4r = await fetch(o + site + "/_api/web/lists/getbytitle('G4xG8 Request Documents')/items?$select=ID,FileLeafRef,FileRef,DocType,File/Length&$expand=File&$top=100", { headers: hdrs, credentials: "include" });
        const g4j = g4r.ok ? await g4r.json() : { value: [] };
        const g4Files = (g4j.value || []).filter(x => Number(x.File?.Length || 0) > 500 && String(x.FileLeafRef || "").toLowerCase().endsWith(".pdf"));
        return JSON.stringify({ byClass: out, g4Files });
      })()`,
      120000,
    ),
  );

  // Merge extra G4xG8RequestDocuments files into their candidate classes
  for (const f of candidatesByClass.g4Files || []) {
    const fullUrl = `${SP_ORIGIN}${f.FileRef}`;
    const name = String(f.FileLeafRef || '');
    if (/\d{10,}\.\d{4}-\d{2}-\d{2}|cfmws monthly recap|bank.*statement/i.test(name)) {
      candidatesByClass.byClass.statement.unshift({ path: fullUrl, size: Number(f.File.Length) });
    } else if (/smpg|holman|ari - m/i.test(name)) {
      candidatesByClass.byClass.gas_receipt.unshift({ path: fullUrl, size: Number(f.File.Length) });
      candidatesByClass.byClass.ari_invoice.push({ path: fullUrl, size: Number(f.File.Length) });
    } else if (/mbill/i.test(name)) {
      candidatesByClass.byClass.ari_invoice.unshift({ path: fullUrl, size: Number(f.File.Length) });
    } else if (/4s23-national defence|s34-sheet|pack-00-sheet/i.test(name)) {
      candidatesByClass.byClass.ari_sheet.unshift({ path: fullUrl, size: Number(f.File.Length) });
    }
  }

  // Download & verify candidates class by class
  for (const [cls, list] of Object.entries(candidatesByClass.byClass)) {
    const seenUrls = new Set();
    for (const item of list) {
      if ((perClassCount.get(cls) || 0) >= PER_CLASS_TARGET) break;
      if (seenUrls.has(item.path)) continue;
      seenUrls.add(item.path);
      const fileName = decodeURIComponent(item.path.split('/').pop() || '');
      if (EXCLUDE_PATH_RE.test(item.path) && !(cls === 'declaration' && /declaration|lost receipt/i.test(fileName))) {
        rejectReasons.set(`${cls}:excluded_path`, (rejectReasons.get(`${cls}:excluded_path`) || 0) + 1);
        continue;
      }

      const urlHash = createHash('sha256').update(item.path).digest('hex').slice(0, 16);
      const cachedPdf = join(cacheDir, `${urlHash}.pdf`);

      if (!existsSync(cachedPdf)) {
        const serverRel = decodeURIComponent(new URL(item.path).pathname);
        let b64 = '';
        try {
          b64 = await evalInSession(
            sessionId,
            `(async () => {
              const p = ${JSON.stringify(serverRel)};
              const escaped = encodeURIComponent(p.replace(/'/g, "''"));
              const u = "${SP_ORIGIN}${SP_SITE}/_api/web/GetFileByServerRelativePath(decodedurl='" + escaped + "')/$value";
              const r = await fetch(u, { credentials: "include" });
              if (!r.ok) return "ERR:" + r.status;
              const buf = new Uint8Array(await r.arrayBuffer());
              if (buf.length > ${MAX_FILE_BYTES}) return "ERR:TOO_BIG";
              let bin = "";
              const chunk = 0x8000;
              for (let i = 0; i < buf.length; i += chunk) {
                bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
              }
              return btoa(bin);
            })()`,
            60000,
          );
        } catch (err) {
          rejectReasons.set(`${cls}:dl_exc`, (rejectReasons.get(`${cls}:dl_exc`) || 0) + 1);
          continue;
        }
        if (!b64 || b64.startsWith('ERR:')) {
          rejectReasons.set(`${cls}:dl_${b64 || 'empty'}`, (rejectReasons.get(`${cls}:dl_${b64 || 'empty'}`) || 0) + 1);
          continue;
        }
        writeFileSync(cachedPdf, Buffer.from(b64, 'base64'));
      }

      tryAcceptFile(cls, cachedPdf, fileName, { source: 'sharepoint' });

      // If this is a multi-page scanned gas-receipt packet (e.g. SMPG-BOR or apr holman),
      // split individual pages with mutool so each real fuel receipt becomes its own 1-page sample!
      if (
        cls === 'gas_receipt' &&
        /smpg|holman|ari - m/i.test(fileName) &&
        (perClassCount.get('gas_receipt') || 0) < PER_CLASS_TARGET
      ) {
        const splitDir = join(cacheDir, `split-${urlHash}`);
        mkdirSync(splitDir, { recursive: true });
        for (let pg = 1; pg <= 20 && (perClassCount.get('gas_receipt') || 0) < PER_CLASS_TARGET; pg++) {
          const singlePdf = join(splitDir, `p${pg}.pdf`);
          if (!existsSync(singlePdf)) {
            try {
              execFileSync('mutool', ['merge', '-o', singlePdf, cachedPdf, String(pg)], {
                stdio: 'ignore',
                timeout: 15000,
              });
            } catch {
              break;
            }
          }
          if (existsSync(singlePdf)) {
            tryAcceptFile('gas_receipt', singlePdf, `${fileName}#p${pg}`, { source: 'sharepoint-split' });
          }
        }
      }
    }
  }
} finally {
  await cdpSend('Target.detachFromTarget', { sessionId }).catch(() => {});
}

// Write manifest.json (strictly no PII paths or original filenames stored outside gitignored corpus)
const manifestPath = join(corpusDir, 'manifest.json');
writeFileSync(
  manifestPath,
  JSON.stringify(
    {
      updatedAt: new Date().toISOString(),
      documents: accepted.map(({ id, file, label, sha256, usedOcr, source }) => ({
        id,
        file,
        label,
        sha256,
        usedOcr,
        source,
      })),
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

console.log(`\n=== Verified Real Document Corpus (${accepted.length} unique PDFs) ===`);
for (const cls of [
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
]) {
  const n = perClassCount.get(cls) || 0;
  const ocrN = accepted.filter((d) => d.label === cls && d.usedOcr).length;
  console.log(`  ${cls.padEnd(14)} ${String(n).padStart(3)} verified real PDFs (${ocrN} via OCR)`);
}
console.log('\nFiltered/deduped candidates (quality guard):');
for (const [k, v] of [...rejectReasons.entries()].sort()) {
  console.log(`  ${k.padEnd(36)} ${v}`);
}
