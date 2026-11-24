import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

function loadTsModule(tsPath) {
  const src = readFileSync(tsPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('exports', 'module', transpiled.outputText);
  fn(mod.exports, mod);
  return mod.exports;
}

function loadNativeFeatureExtractor() {
  const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
  const src = readFileSync(srcPath, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  }).outputText;
  return new Function(`${js}\nreturn { extractNativePdfPages, extractMlStructFeatures };`)();
}

function hasBinary(name) {
  try {
    execFileSync('which', [name], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const CAN_OCR = hasBinary('tesseract') && hasBinary('pdftoppm');
const SUPPORTED_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff', '.txt']);

function ocrFileLocal(filePath, cacheDir) {
  const buf = readFileSync(filePath);
  const hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
  const cacheFile = join(cacheDir, `${hash}.txt`);
  if (existsSync(cacheFile)) {
    return readFileSync(cacheFile, 'utf8');
  }
  if (!CAN_OCR) return '';
  const ext = extname(filePath).toLowerCase();
  const work = mkdtempSync(join(tmpdir(), 'g4xg8-ocr-'));
  try {
    let imgPaths = [];
    if (ext === '.pdf') {
      execFileSync('pdftoppm', ['-png', '-r', '180', '-f', '1', '-l', '2', filePath, join(work, 'page')], {
        stdio: 'ignore',
        timeout: 30000,
      });
      imgPaths = readdirSync(work)
        .filter((f) => f.endsWith('.png'))
        .sort()
        .map((f) => join(work, f));
    } else {
      imgPaths = [filePath];
    }
    const texts = [];
    for (const img of imgPaths) {
      const out = execFileSync('tesseract', [img, 'stdout', '-l', 'eng', '--psm', '6'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 30000,
      });
      if (out.trim()) texts.push(out.trim());
    }
    const combined = texts.join('\n\n');
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, combined, 'utf8');
    return combined;
  } catch {
    return '';
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function makeStructFromText(text, isImage, pageCount = 1, aspectRatio = 0.77) {
  const compactChars = (text || '').replace(/\s+/g, '').length;
  const lineCount = (text || '').split(/\r?\n/).filter((l) => l.trim()).length;
  const moneyMatches = (text.match(/\$?\d{1,3}(?:,\d{3})*\.\d{2}\b/g) || []).length;
  const dateMatches = (text.match(/\b(?:\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/gi) || []).length;
  const hasTableHeader = /\b(?:qty|quantity|description|unit\s+price|extended|montant|quantit[eé]|prix\s+unitaire|gross\s+amount|billed\s+amount)\b/i.test(text) ? 1 : 0;
  const hasTaxLine = /\b(?:gst|hst|pst|qst|tps|tvh|tvq|tax(?:es)?)\b/i.test(text) ? 1 : 0;
  const hasFuelUnits = /\b(?:litres?|liters?|pump|pompe|unleaded|diesel|gas\s+bar|fuel)\b|\d\.\d{3}\s*\/?\s*l\b/i.test(text) ? 1 : 0;
  const hasOrderOrQuoteWord = /\b(?:purchase\s+order|bon\s+de\s+commande|standing\s+offer|call[- ]?up|invoice|facture|quotation|quote|soumission|devis)\b/i.test(text) ? 1 : 0;
  const nPages = Math.max(1, pageCount);
  return [
    Math.log(nPages),
    aspectRatio,
    Math.log(1 + compactChars),
    Math.log(1 + lineCount),
    0,
    0,
    0,
    isImage ? 1 : 0,
    moneyMatches / nPages,
    dateMatches / nPages,
    hasTableHeader,
    hasTaxLine,
    hasFuelUnits,
    hasOrderOrQuoteWord,
  ];
}

const trainer = loadTsModule(resolve(pkgRoot, 'src/ml-trainer.ts'));
const VALID_CLASSES = new Set(trainer.ML_DOC_CLASSES);

const args = process.argv.slice(2);
const realOnly = args.includes('--real-only');
const noOcr = args.includes('--no-ocr');
const dirArgIdx = args.indexOf('--dir');
const manifestArgIdx = args.indexOf('--manifest');
const corpusDir =
  dirArgIdx >= 0 && args[dirArgIdx + 1]
    ? resolve(process.cwd(), args[dirArgIdx + 1])
    : resolve(pkgRoot, 'data/corpus');
const manifestPath =
  manifestArgIdx >= 0 && args[manifestArgIdx + 1]
    ? resolve(process.cwd(), args[manifestArgIdx + 1])
    : join(corpusDir, 'manifest.json');
const ocrCacheDir = join(corpusDir, '.ocr-cache');

// Collect candidate real documents from manifest.json AND/OR class-named subdirectories
const entries = [];
const seenAbs = new Set();

if (existsSync(manifestPath)) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const baseDir = dirname(manifestPath);
  for (const item of manifest.documents || []) {
    if (!VALID_CLASSES.has(item.label)) {
      console.warn(`Skipping unknown class "${item.label}" for ${item.file}`);
      continue;
    }
    const absPath = resolve(baseDir, item.file);
    if (!existsSync(absPath)) {
      console.warn(`Skipping missing file: ${absPath}`);
      continue;
    }
    if (seenAbs.has(absPath)) continue;
    seenAbs.add(absPath);
    entries.push({ id: item.id || item.file, label: item.label, absPath, textHint: item.text || '' });
  }
}

if (existsSync(corpusDir) && statSync(corpusDir).isDirectory()) {
  for (const sub of readdirSync(corpusDir)) {
    if (!VALID_CLASSES.has(sub)) continue;
    const subPath = join(corpusDir, sub);
    if (!statSync(subPath).isDirectory()) continue;
    for (const f of readdirSync(subPath).sort()) {
      if (f.startsWith('.')) continue;
      const absPath = join(subPath, f);
      if (!statSync(absPath).isFile()) continue;
      if (!SUPPORTED_EXTS.has(extname(f).toLowerCase())) continue;
      if (seenAbs.has(absPath)) continue;
      seenAbs.add(absPath);
      entries.push({ id: `${sub}/${f}`, label: sub, absPath, textHint: '' });
    }
  }
}

const realDocs = [];
const seenShas = new Set();
let ocrUsed = 0;
let skippedEmpty = 0;

if (entries.length > 0) {
  const { extractNativePdfPages, extractMlStructFeatures } = loadNativeFeatureExtractor();
  for (const item of entries) {
    const ext = extname(item.absPath).toLowerCase();
    try {
      const fileBuf = readFileSync(item.absPath);
      const fileSha = createHash('sha256').update(fileBuf).digest('hex');
      seenShas.add(fileSha);

      let text = item.textHint || '';
      let struct = null;

      if (ext === '.txt') {
        text = text || fileBuf.toString('utf8');
        struct = makeStructFromText(text, false, 1, 0.77);
      } else if (ext === '.pdf') {
        const bytes = new Uint8Array(fileBuf);
        const { graph } = extractNativePdfPages(bytes);
        text = text || graph.fullText || '';
        struct = extractMlStructFeatures(graph);
        if (text.replace(/\s+/g, '').length < 40 && !noOcr) {
          const ocrText = ocrFileLocal(item.absPath, ocrCacheDir);
          if (ocrText.replace(/\s+/g, '').length >= 25) {
            text = `${text}\n${ocrText}`.trim();
            ocrUsed++;
            const p0 = graph.pages[0];
            const aspect = p0 && p0.height > 0 ? p0.width / p0.height : 0.77;
            struct = makeStructFromText(text, true, graph.pages.length || 1, aspect);
          }
        }
      } else {
        // Raster receipt/form image (.png, .jpg, etc.)
        if (!text && !noOcr) {
          text = ocrFileLocal(item.absPath, ocrCacheDir);
          if (text.replace(/\s+/g, '').length >= 25) ocrUsed++;
        }
        struct = makeStructFromText(text, true, 1, 0.55);
      }

      if (text.replace(/\s+/g, '').length < 20) {
        skippedEmpty++;
        console.warn(`Skipping low-text file (${basename(item.absPath)}): <20 chars extracted`);
        continue;
      }
      realDocs.push({ id: item.id, label: item.label, text, struct });
    } catch (err) {
      console.warn(`Failed to extract ${item.id}:`, String(err));
    }
  }
}

// Also merge imported DWAN Offline Training Packs (data/corpus/dwan-packs/*.json),
// allowing retraining even when only lightweight JSON packs (no raw PDFs) are brought back.
const dwanPacksDir = join(corpusDir, 'dwan-packs');
let dwanPackDocs = 0;
if (existsSync(dwanPacksDir) && statSync(dwanPacksDir).isDirectory()) {
  for (const f of readdirSync(dwanPacksDir).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const pack = JSON.parse(readFileSync(join(dwanPacksDir, f), 'utf8'));
      for (const item of pack.documents || []) {
        const cls = String(item.verifiedClass || item.label || '').trim();
        if (!VALID_CLASSES.has(cls)) continue;
        const dedupKey = item.segmentKey || (item.pageRange && item.sha256 ? `${item.sha256}#p${item.pageRange}` : item.sha256);
        if (dedupKey && seenShas.has(dedupKey)) continue;
        const text = String(item.text || '');
        if (text.replace(/\s+/g, '').length < 20) continue;
        const struct = Array.isArray(item.struct) && item.struct.length === 14
          ? item.struct
          : makeStructFromText(text, item.stage === 'ocr', 1, 0.77);
        if (dedupKey) seenShas.add(dedupKey);
        realDocs.push({ id: item.id || `dwan:${cls}/${item.fileName}`, label: cls, text, struct });
        dwanPackDocs++;
      }
    } catch (err) {
      console.warn(`Failed reading DWAN pack ${f}:`, String(err));
    }
  }
}
if (dwanPackDocs > 0) {
  console.log(`Loaded ${dwanPackDocs} verified document(s) from DWAN Training Packs (${dwanPacksDir})`);
}

// Merge real docs with synthetic seed docs:
// - If --real-only: train strictly on real docs.
// - Otherwise: include all real docs, and keep seed docs for classes with < 8 real docs
//   (scaling down seed backfill as real examples accumulate so real layouts dominate).
const realByClass = new Map();
for (const d of realDocs) {
  realByClass.set(d.label, (realByClass.get(d.label) || 0) + 1);
}

const seedAll = realOnly ? [] : trainer.buildSeedTrainingDocs();
const seedKept = [];
const seedPerClassCount = new Map();
for (const sd of seedAll) {
  const realN = realByClass.get(sd.label) || 0;
  // Keep full 8 seeds if 0 real docs; keep 6 diverse EN/FR anchor seeds when real docs exist
  // so both dense multi-page DRMIS forms and concise 1-page EN/FR OCR scans stay well-covered
  const targetSeeds = realN >= 3 ? 6 : 8;
  const cur = seedPerClassCount.get(sd.label) || 0;
  if (cur < targetSeeds) {
    seedKept.push(sd);
    seedPerClassCount.set(sd.label, cur + 1);
  }
}

const docs = [...realDocs, ...seedKept];
if (docs.length < 10) {
  throw new Error(`Not enough training documents (${docs.length}). Add PDFs/images to ${corpusDir} or omit --real-only.`);
}

const { model, report } = trainer.trainDocumentClassifier(docs, {
  maxVocab: 330,
  minDf: 2,
  folds: 4,
  epochs: 360,
  lr: 0.12,
  l2: 0.00025,
  structScale: 0.20,
  version: `ml-v1.0-n${docs.length}-r${realDocs.length}`,
});

const modelPath = resolve(pkgRoot, 'src/ml-model.json');
writeFileSync(modelPath, JSON.stringify(model, null, 2) + '\n', 'utf8');

// Inject compact single-line model JSON into src/G4xG8FastNativeV3.ts
const scriptPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
const scriptSrc = readFileSync(scriptPath, 'utf8');
const startMarker = '// @ML_MODEL_START';
const endMarker = '// @ML_MODEL_END';
const sIdx = scriptSrc.indexOf(startMarker);
const eIdx = scriptSrc.indexOf(endMarker);
if (sIdx < 0 || eIdx < 0 || eIdx < sIdx) {
  throw new Error('Missing // @ML_MODEL_START .. // @ML_MODEL_END markers in src/G4xG8FastNativeV3.ts');
}
const compactJson = JSON.stringify(model);
const replacement = `${startMarker}\nconst ML_DOC_MODEL: CompactMlDocModel = ${compactJson};\n${endMarker}`;
const updatedSrc = scriptSrc.slice(0, sIdx) + replacement + scriptSrc.slice(eIdx + endMarker.length);
writeFileSync(scriptPath, updatedSrc, 'utf8');

console.log(
  `Trained ${model.version} on ${docs.length} docs (${realDocs.length} real [${ocrUsed} OCR, ${skippedEmpty} skipped], ${seedKept.length} seed)`,
);
console.log(`Vocab: ${model.vocab.length} terms | Compact model JSON: ${compactJson.length} bytes`);
console.log(`Combined 4-fold CV Accuracy: ${(report.cvAccuracy * 100).toFixed(1)}% | Macro F1: ${(report.macroF1 * 100).toFixed(1)}%`);
for (const [cls, m] of Object.entries(report.perClass)) {
  const realN = realByClass.get(cls) || 0;
  console.log(
    `  ${cls.padEnd(13)} P=${m.precision.toFixed(2)} R=${m.recall.toFixed(2)} F1=${m.f1.toFixed(2)} (total=${m.support}, real=${realN})`,
  );
}

// Also run strict held-out 4-fold CV scored EXCLUSIVELY on real documents (classes with >= 2 real docs)
if (realDocs.length >= 20) {
  const realEval = trainer.trainDocumentClassifier(realDocs, {
    maxVocab: 280,
    minDf: 2,
    folds: 4,
    epochs: 320,
    lr: 0.12,
    l2: 0.0004,
    version: 'eval-real-only',
  }).report;
  console.log(
    `\nReal-Docs-Only 4-fold CV Accuracy: ${(realEval.cvAccuracy * 100).toFixed(1)}% | Macro F1: ${(realEval.macroF1 * 100).toFixed(1)}% (n=${realEval.docCount} real PDFs)`,
  );
  for (const [cls, m] of Object.entries(realEval.perClass)) {
    if (m.support === 0) continue;
    console.log(
      `  ${cls.padEnd(13)} P=${m.precision.toFixed(2)} R=${m.recall.toFixed(2)} F1=${m.f1.toFixed(2)} (real=${m.support})`,
    );
  }
}
