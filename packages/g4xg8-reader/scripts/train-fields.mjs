import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
  const localRequire = (id) => {
    if (id.startsWith('./') || id.startsWith('../')) {
      const target = resolve(dirname(tsPath), id.endsWith('.ts') ? id : `${id}.ts`);
      return loadTsModule(target);
    }
    return requireCompat(id);
  };
  const fn = new Function('exports', 'module', 'require', transpiled.outputText);
  fn(mod.exports, mod, localRequire);
  return mod.exports;
}

import { createRequire } from 'node:module';
const requireCompat = createRequire(import.meta.url);

function loadNativeExtractors() {
  const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
  const src = readFileSync(srcPath, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  }).outputText;
  return new Function(
    `${js}\nreturn { extractNativePdfPages, extractLineItems, extractVendorCandidates, extractMoneyCandidates, extractDocNoCandidates, extractDocDateCandidates };`,
  )();
}

const trainer = loadTsModule(resolve(pkgRoot, 'src/field-ranker-trainer.ts'));
const native = loadNativeExtractors();

const normStr = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const normCode = (s) =>
  String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');

function matchTargetIndex(field, cands, goldVal) {
  if (goldVal === null || goldVal === undefined || goldVal === '') return -1;
  if (field === 'total' || field === 'tax') {
    const g = Number(goldVal);
    // Pick the best matching candidate (preferring explicit total/tax labeled over raw line item if duplicate amounts)
    let bestIdx = -1;
    for (let i = 0; i < cands.length; i++) {
      if (Math.abs(Number(cands[i].value) - g) <= 0.03) {
        if (bestIdx === -1) bestIdx = i;
        else {
          const scoreCand = (c) =>
            field === 'total'
              ? (c.features[4] || 0) * 4 + (c.features[5] || 0) * 2 + (c.features[2] || 0)
              : (c.features[8] || 0) * 4 + (c.features[14] || 0) * 2 + (c.features[2] || 0);
          if (scoreCand(cands[i]) > scoreCand(cands[bestIdx])) bestIdx = i;
        }
      }
    }
    return bestIdx;
  }
  if (field === 'vendor') {
    const gn = normStr(goldVal);
    for (let i = 0; i < cands.length; i++) {
      const cn = normStr(cands[i].value);
      if (cn === gn || (cn.length >= 4 && (cn.includes(gn) || gn.includes(cn)))) return i;
    }
    return -1;
  }
  if (field === 'docNo') {
    const gc = normCode(goldVal);
    for (let i = 0; i < cands.length; i++) {
      if (normCode(cands[i].value) === gc) return i;
    }
    return -1;
  }
  if (field === 'docDate') {
    for (let i = 0; i < cands.length; i++) {
      if (cands[i].value?.iso === goldVal) return i;
    }
    return -1;
  }
  return -1;
}

const specs = trainer.buildSpatialFieldTrainingDocs().map((sp) => ({ ...sp, isFixture: true }));

const byField = {
  vendor: [],
  total: [],
  tax: [],
  docNo: [],
  docDate: [],
};

const seenRealIds = new Set();
let realCount = 0;

// 1. Load precomputed zero-PII spatial feature examples from imported DWAN Training Packs FIRST
// (covers digital PDFs, scanned/OCR photos, and packet segments — avoids shadowing OCR docs with empty native extraction).
const dwanPacksDir = resolve(pkgRoot, 'data/corpus/dwan-packs');
let dwanPackFieldDocs = 0;
if (existsSync(dwanPacksDir) && statSync(dwanPacksDir).isDirectory()) {
  for (const f of readdirSync(dwanPacksDir).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const pack = JSON.parse(readFileSync(join(dwanPacksDir, f), 'utf8'));
      for (const item of pack.documents || []) {
        const id = item.segmentKey || (item.pageRange && item.sha256 ? `${item.sha256}#p${item.pageRange}` : item.sha256) || item.id;
        if (id && seenRealIds.has(id)) continue;
        const se = item.spatialExamples;
        if (!se || typeof se !== 'object') continue;
        let used = false;
        for (const field of Object.keys(byField)) {
          const ex = se[field];
          // Only train from confirmed positive spatial matches (targetIndex >= 0) from DWAN
          // review packs — blank fields in a human review UI mean "unentered", not verified NONE.
          if (ex && Array.isArray(ex.candidates) && ex.candidates.length > 0 && typeof ex.targetIndex === 'number' && ex.targetIndex >= 0) {
            byField[field].push({
              docId: ex.docId || id || 'dwan',
              candidates: ex.candidates,
              targetIndex: ex.targetIndex,
            });
            used = true;
          }
        }
        if (used) {
          if (id) seenRealIds.add(id);
          dwanPackFieldDocs++;
          realCount++;
        }
      }
    } catch (err) {
      console.warn(`Failed reading DWAN pack ${f}:`, String(err));
    }
  }
}
if (dwanPackFieldDocs > 0) {
  console.log(`Loaded spatial field-ranker examples from ${dwanPackFieldDocs} DWAN Training Pack doc(s)`);
}

// 2. Merge any remaining local real human-confirmed field labels from gitignored data/corpus/field-labels.json
// (supports both `{ documents: [...] }` and SHA-keyed map format written by lab-server.mjs)
const realLabelsPath = resolve(pkgRoot, 'data/corpus/field-labels.json');
if (existsSync(realLabelsPath)) {
  const payload = JSON.parse(readFileSync(realLabelsPath, 'utf8'));
  const items = Array.isArray(payload.documents)
    ? payload.documents
    : Object.values(payload || {}).filter((v) => v && typeof v === 'object' && (v.relFile || v.file));
  for (const item of items) {
    const rel = item.file || item.relFile;
    if (!rel || !/\.pdf$/i.test(rel)) continue;
    const absPath = resolve(dirname(realLabelsPath), rel);
    if (!existsSync(absPath)) continue;
    const id = item.sha256 || item.id || rel;
    if (seenRealIds.has(id)) continue;
    seenRealIds.add(id);
    const gold = item.gold || {
      vendor: item.vendor || null,
      total: item.total ?? null,
      tax: item.tax ?? null,
      docNo: item.docNo || null,
      docDate: item.docDate || null,
    };
    specs.push({
      id,
      kind: item.kind || item.docClass || 'invoice',
      pdf: readFileSync(absPath),
      gold,
      isFixture: false,
    });
    realCount++;
  }
}

for (const sp of specs) {
  const { graph } = native.extractNativePdfPages(new Uint8Array(sp.pdf));
  const li = native.extractLineItems(graph.lines, 0, 0);

  const vCands = native.extractVendorCandidates(graph, sp.kind);
  const mCands = native.extractMoneyCandidates(graph, sp.kind, li.sum);
  const nCands = native.extractDocNoCandidates(graph, sp.kind);
  const dCands = native.extractDocDateCandidates(graph, sp.kind);

  const vTgt = matchTargetIndex('vendor', vCands, sp.gold.vendor);
  const totTgt = matchTargetIndex('total', mCands, sp.gold.total);
  const taxTgt = matchTargetIndex('tax', mCands, sp.gold.tax);
  const noTgt = matchTargetIndex('docNo', nCands, sp.gold.docNo);
  const dateTgt = matchTargetIndex('docDate', dCands, sp.gold.docDate);

  // Only curated fixtures treat gold === null as explicit verified NONE (-1);
  // for human-labeled real PDFs in field-labels.json, blank/null means unentered.
  const allowNone = Boolean(sp.isFixture);

  if ((allowNone && sp.gold.vendor === null) || vTgt >= 0) {
    if (vCands.length > 0) byField.vendor.push({ docId: sp.id, candidates: vCands.map((c) => c.features), targetIndex: vTgt });
  } else if (sp.gold.vendor) {
    console.warn(`[warn] vendor target not found in candidates for ${sp.id}`);
  }
  if ((allowNone && sp.gold.total === null) || totTgt >= 0) {
    if (mCands.length > 0) byField.total.push({ docId: sp.id, candidates: mCands.map((c) => c.features), targetIndex: totTgt });
  } else if (sp.gold.total !== null && sp.gold.total !== undefined) {
    console.warn(`[warn] total target not found in candidates for ${sp.id}`);
  }
  if ((allowNone && sp.gold.tax === null) || taxTgt >= 0) {
    if (mCands.length > 0) byField.tax.push({ docId: sp.id, candidates: mCands.map((c) => c.features), targetIndex: taxTgt });
  } else if (sp.gold.tax !== null && sp.gold.tax !== undefined) {
    console.warn(`[warn] tax target not found in candidates for ${sp.id}`);
  }
  if ((allowNone && sp.gold.docNo === null) || noTgt >= 0) {
    if (nCands.length > 0) byField.docNo.push({ docId: sp.id, candidates: nCands.map((c) => c.features), targetIndex: noTgt });
  } else if (sp.gold.docNo) {
    console.warn(`[warn] docNo target not found in candidates for ${sp.id}`);
  }
  if ((allowNone && sp.gold.docDate === null) || dateTgt >= 0) {
    if (dCands.length > 0) byField.docDate.push({ docId: sp.id, candidates: dCands.map((c) => c.features), targetIndex: dateTgt });
  } else if (sp.gold.docDate) {
    console.warn(`[warn] docDate target not found in candidates for ${sp.id}`);
  }
}

const vRes = trainer.trainAndEvalFieldHead(byField.vendor, trainer.VENDOR_FEATURE_NAMES, 4);
const totRes = trainer.trainAndEvalFieldHead(byField.total, trainer.MONEY_FEATURE_NAMES, 4);
const taxRes = trainer.trainAndEvalFieldHead(byField.tax, trainer.MONEY_FEATURE_NAMES, 4);
const noRes = trainer.trainAndEvalFieldHead(byField.docNo, trainer.DOC_NO_FEATURE_NAMES, 4);
const dtRes = trainer.trainAndEvalFieldHead(byField.docDate, trainer.DOC_DATE_FEATURE_NAMES, 4);

const totalDocCount = specs.length + dwanPackFieldDocs;
const model = {
  version: `ml-fields-v1.0-n${totalDocCount}-r${realCount}`,
  vendor: vRes.head,
  total: totRes.head,
  tax: taxRes.head,
  docNo: noRes.head,
  docDate: dtRes.head,
  meta: {
    trainedAt: new Date().toISOString(),
    docCount: totalDocCount,
    top1Acc: {
      vendor: vRes.cvTop1Acc,
      total: totRes.cvTop1Acc,
      tax: taxRes.cvTop1Acc,
      docNo: noRes.cvTop1Acc,
      docDate: dtRes.cvTop1Acc,
    },
  },
};

const outPath = resolve(pkgRoot, 'src/ml-field-ranker.json');
writeFileSync(outPath, JSON.stringify(model, null, 2) + '\n', 'utf8');

// Inject compact single-line JSON into src/G4xG8FastNativeV3.ts
const scriptPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
const scriptSrc = readFileSync(scriptPath, 'utf8');
const startMarker = '// @ML_FIELD_RANKER_START';
const endMarker = '// @ML_FIELD_RANKER_END';
const sIdx = scriptSrc.indexOf(startMarker);
const eIdx = scriptSrc.indexOf(endMarker);
if (sIdx < 0 || eIdx < 0 || eIdx < sIdx) {
  throw new Error('Missing // @ML_FIELD_RANKER_START .. // @ML_FIELD_RANKER_END markers');
}
const compactJson = JSON.stringify(model);
const replacement = `${startMarker}\nconst ML_FIELD_RANKER: CompactMlFieldRankerModel | null = ${compactJson};\n${endMarker}`;
writeFileSync(scriptPath, scriptSrc.slice(0, sIdx) + replacement + scriptSrc.slice(eIdx + endMarker.length), 'utf8');

console.log(`Trained ${model.version} on ${totalDocCount} spatial docs (${realCount} real, ${totalDocCount - realCount} spatial fixtures)`);
console.log(`Compact field ranker JSON: ${compactJson.length} bytes (zero vocabulary / zero PII)`);
console.log('4-fold Document-Level CV Top-1 Accuracy:');
for (const [k, acc] of Object.entries(model.meta.top1Acc)) {
  console.log(`  ${k.padEnd(10)} ${(acc * 100).toFixed(1)}% (n=${byField[k].length})`);
}
