// Build a 100% self-contained, zero-network, single-file offline HTML app
// (dist/g4xg8-lab-offline.html) for locked-down workstations (e.g., DWAN / Edge).
//
// Embeds:
//   - Pre-compiled & minified FastNativeV3 + ScanOcrV3 shared engine (ES2020 JS)
//   - Embedded ML document classifier & spatial field ranker weights
//   - Gzipped Tesseract SIMD WASM engine + EN/FR fast traineddata (~3.5 MB)
//   - Optional gzipped offline pdf.js + fake worker (~360 KB) for PDF previews & Force OCR
//   - Batch Review & Labeling Queue + DWAN Training Pack (.json & .zip) exporters
//
// Zero external CDNs, zero Node.js server, zero executables, zero outbound requests.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { transformSync } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const ENGINE_DIR = resolve(PKG_ROOT, 'data/engine');
const NATIVE_OSTS_PATH = resolve(PKG_ROOT, 'dist/G4xG8FastNativeV3.osts');
const SCAN_OSTS_PATH = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.osts');
const DEFAULT_OUT_PATH = resolve(PKG_ROOT, 'dist/g4xg8-lab-offline.html');

function escapeInlineScript(code) {
  return code
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
}

function readModelVersions() {
  let docModelVersion = 'unknown';
  let fieldModelVersion = 'unknown';
  try {
    const m = JSON.parse(readFileSync(resolve(PKG_ROOT, 'src/ml-model.json'), 'utf8'));
    docModelVersion = m.version || 'unknown';
  } catch { /* ignore */ }
  try {
    const f = JSON.parse(readFileSync(resolve(PKG_ROOT, 'src/ml-field-ranker.json'), 'utf8'));
    fieldModelVersion = f.version || 'unknown';
  } catch { /* ignore */ }
  return { docModelVersion, fieldModelVersion };
}

function buildUnifiedEngineJs() {
  if (!existsSync(NATIVE_OSTS_PATH) || !existsSync(SCAN_OSTS_PATH)) {
    throw new Error('Missing dist/*.osts files. Run `npm run build` first.');
  }
  const nativeBody = JSON.parse(readFileSync(NATIVE_OSTS_PATH, 'utf8')).body;
  const scanBody = JSON.parse(readFileSync(SCAN_OSTS_PATH, 'utf8')).body;

  const mStart = '// @NATIVE_MAIN_START';
  const mEnd = '// @NATIVE_MAIN_END';
  const sIdx = nativeBody.indexOf(mStart);
  const eIdx = nativeBody.indexOf(mEnd);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) {
    throw new Error('Missing @NATIVE_MAIN_START..@NATIVE_MAIN_END markers in G4xG8FastNativeV3.osts');
  }

  const nativeMainBlock = nativeBody
    .slice(sIdx + mStart.length, eIdx)
    .replace(/\basync\s+function\s+main\s*\(/, 'async function runNativeMain(');

  let scanPatched = scanBody.replace(
    /\basync\s+function\s+main\s*\(/,
    'async function runScanMain(',
  );
  if (scanPatched === scanBody) {
    throw new Error('Could not locate `async function main(` in G4xG8ScanOcrV3.osts');
  }

  // Capture the full multi-page LayoutGraph passed into buildEnvelope (not subGraph
  // calls inside packet segmentation) so the browser can slice arbitrary page ranges
  // for per-segment labeling, re-extraction, and isolated Training Pack exports.
  const beforeGraphHook = scanPatched;
  scanPatched = scanPatched.replace(
    /\bfunction\s+buildEnvelope\s*\(\s*graph:\s*LayoutGraph/,
    'let __lastLayoutGraph: LayoutGraph | null = null;\nfunction buildEnvelope(graph: LayoutGraph',
  );
  if (scanPatched === beforeGraphHook) {
    throw new Error('Could not locate `function buildEnvelope(graph: LayoutGraph` in G4xG8ScanOcrV3.osts');
  }
  scanPatched = scanPatched.replace(
    /const ari = ariOpOfFileName\(opts\.fileName\);/,
    '__lastLayoutGraph = graph;\n  const ari = ariOpOfFileName(opts.fileName);',
  );

  const combinedTs = `
${scanPatched}

${nativeMainBlock}

function extractSegmentSlice(fullGraph: LayoutGraph, pageNums: number[], profile = "auto", lang: "en" | "fr" | "bilingual" = "bilingual") {
  const segGraph = buildSubGraph(fullGraph.pages, pageNums);
  const segOpts: V3Options = {
    mode: "auto",
    fileName: "segment.pdf",
    rawBase64: "",
    profile: profile as DocProfile,
    lang,
    returnCrops: false,
  };
  const b = extractDocumentSegment(segGraph, segOpts);
  const segChars = segGraph.fullText.replace(/\\s+/g, "").length;
  return {
    pages: pageNums,
    pageRange: formatPageRange(pageNums),
    kind: b.is645 ? "dnd645" : b.effectiveKind,
    kindConf: b.effectiveConf,
    ml: b.mlPred ? { kind: b.mlPred.kind, prob: b.mlPred.prob, probs: b.mlPred.probs, override: b.mlOverride, modelVersion: b.mlPred.modelVersion } : null,
    vendor: b.comm.doc.vendor,
    docNo: b.comm.doc.docNo,
    docDate: b.comm.doc.docDate,
    subtotal: b.comm.doc.subtotal,
    tax: b.comm.doc.tax,
    total: b.comm.doc.total,
    chars: segChars,
    form: b.formOut,
    contract: b.contractOut,
    ariSheet: b.ariSheetOut,
    ariInvoice: b.ariInvoiceOut,
    fuelReceipt: b.fuelReceiptOut,
    items: b.comm.doc.items,
    itemsCount: b.comm.doc.items.length,
    checks: b.allChecks,
    text: segGraph.fullText,
  };
}

function extractRegionSlice(
  fullGraph: LayoutGraph,
  pageNum: number,
  boxNorm: [number, number, number, number],
  profile = "auto",
  lang: "en" | "fr" | "bilingual" = "bilingual",
) {
  const pm = fullGraph.pages.find((p) => p.page === pageNum);
  if (!pm) return null;
  const W = Math.max(1, pm.width || 612);
  const H = Math.max(1, pm.height || 792);
  const x0 = boxNorm[0] * W;
  const y0 = boxNorm[1] * H;
  const x1 = boxNorm[2] * W;
  const y1 = boxNorm[3] * H;
  const inside = pm.spans.filter((sp) => {
    const cx = sp.x + sp.w * 0.5;
    const cy = sp.y + sp.h * 0.5;
    return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
  });
  const cw = Math.max(20, x1 - x0);
  const ch = Math.max(20, y1 - y0);
  const rebased = inside.map((sp) => ({
    ...sp,
    x: Math.max(0, sp.x - x0),
    y: Math.max(0, sp.y - y0),
  }));
  const segGraph = buildPartPageGraph(pageNum, rebased, cw, ch, pm.method === "ocr" ? "ocr" : "native", pm.conf);
  const segOpts: V3Options = {
    mode: "auto",
    fileName: "region.pdf",
    rawBase64: "",
    profile: profile as DocProfile,
    lang,
    returnCrops: false,
  };
  const b = extractDocumentSegment(segGraph, segOpts);
  const segChars = segGraph.fullText.replace(/\\s+/g, "").length;
  return {
    graph: segGraph,
    spanCount: inside.length,
    doc: {
      pages: [pageNum],
      pageRange: String(pageNum),
      box: boxNorm,
      kind: b.is645 ? "dnd645" : b.effectiveKind,
      kindConf: b.effectiveConf,
      ml: b.mlPred ? { kind: b.mlPred.kind, prob: b.mlPred.prob, probs: b.mlPred.probs, override: b.mlOverride, modelVersion: b.mlPred.modelVersion } : null,
      vendor: b.comm.doc.vendor,
      docNo: b.comm.doc.docNo,
      docDate: b.comm.doc.docDate,
      subtotal: b.comm.doc.subtotal,
      tax: b.comm.doc.tax,
      total: b.comm.doc.total,
      chars: segChars,
      form: b.formOut,
      contract: b.contractOut,
      ariSheet: b.ariSheetOut,
      ariInvoice: b.ariInvoiceOut,
      fuelReceipt: b.fuelReceiptOut,
      items: b.comm.doc.items,
      itemsCount: b.comm.doc.items.length,
      checks: b.allChecks,
      text: segGraph.fullText,
    },
  };
}

(globalThis as unknown as Record<string, unknown>).__G4xG8_ENGINE__ = {
  runNativeMain,
  runScanMain,
  b64ToBytes,
  maybeGunzip,
  getLastGraph: () => __lastLayoutGraph,
  clearLastGraph: () => { __lastLayoutGraph = null; },
  buildSubGraph,
  buildPartPageGraph,
  extractSegmentSlice,
  extractRegionSlice,
  extractMlStructFeatures,
  extractLineItems,
  extractVendorCandidates,
  extractMoneyCandidates,
  extractDocNoCandidates,
  extractDocDateCandidates,
};
`;

  const result = transformSync(combinedTs, {
    loader: 'ts',
    target: 'es2020',
    format: 'iife',
    minify: true,
    legalComments: 'none',
  });
  return result.code;
}

function readEngineAssets() {
  const readB64 = (name) => {
    const p = resolve(ENGINE_DIR, name);
    return existsSync(p) ? readFileSync(p).toString('base64') : '';
  };
  const readGzipB64 = (name) => {
    const p = resolve(ENGINE_DIR, name);
    if (!existsSync(p)) return '';
    return gzipSync(readFileSync(p), { level: 9 }).toString('base64');
  };

  const engineJs = readB64('tesseract-core-simd-lstm.js.gz');
  const engineWasm = readB64('tesseract-core-simd-lstm.wasm.gz');
  const langEng = readB64('eng.fast.traineddata.gz');
  const langFra = readB64('fra.fast.traineddata.gz');
  const hasOcrEngine = Boolean(engineJs && engineWasm && langEng);

  const pdfLibGz = readGzipB64('pdf.min.js');
  const pdfWorkerGz = readGzipB64('pdf.worker.min.js');
  const hasPdfJs = Boolean(pdfLibGz && pdfWorkerGz);

  return {
    engineJs,
    engineWasm,
    langEng,
    langFra,
    pdfLibGz,
    pdfWorkerGz,
    hasOcrEngine,
    hasPdfJs,
  };
}

function buildHtml(engineJsCode, assets, meta) {
  const safeEngineCode = escapeInlineScript(engineJsCode);
  const safeAssetsJson = escapeInlineScript(JSON.stringify({
    engineJs: assets.engineJs,
    engineWasm: assets.engineWasm,
    langEng: assets.langEng,
    langFra: assets.langFra,
    pdfLibGz: assets.pdfLibGz,
    pdfWorkerGz: assets.pdfWorkerGz,
    meta,
  }));

  return String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>G4xG8 Offline Reader &amp; Training Labeler (DWAN)</title>
<style>
  :root {
    --bg: #0c111b;
    --panel: #131b2b;
    --panel-2: #192338;
    --border: #26344f;
    --text: #e6edf7;
    --muted: #8fa3c2;
    --accent: #38bdf8;
    --accent-2: #818cf8;
    --ok: #34d399;
    --warn: #fbbf24;
    --err: #f87171;
    --radius: 12px;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 22px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 10px; }
  .brand h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
  .badge-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .pill {
    font-size: 12px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .pill.ok { color: var(--ok); border-color: rgba(52, 211, 153, 0.35); }
  .pill.warn { color: var(--warn); border-color: rgba(251, 191, 36, 0.35); }
  .pill.info { color: var(--accent); border-color: rgba(56, 189, 248, 0.35); }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }

  main { max-width: 1480px; margin: 0 auto; padding: 18px 22px 48px; }

  .upload-bar {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 14px;
    align-items: stretch;
    margin-bottom: 14px;
  }
  @media (max-width: 960px) {
    .upload-bar { grid-template-columns: 1fr; }
  }
  .dropzone {
    border: 2px dashed var(--border);
    border-radius: var(--radius);
    background: linear-gradient(135deg, rgba(56,189,248,0.06), rgba(129,140,248,0.04));
    padding: 18px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }
  .dropzone:hover, .dropzone.dragover {
    border-color: var(--accent);
    background: rgba(56, 189, 248, 0.12);
  }
  .dropzone h2 { margin: 0 0 4px; font-size: 15px; }
  .dropzone p { margin: 0; font-size: 13px; color: var(--muted); }
  .controls-card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 8px;
    min-width: 340px;
  }
  .ctrl-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ctrl-row label { font-size: 12px; color: var(--muted); }
  select, input[type="text"], input[type="number"], textarea {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 13px;
    font-family: inherit;
  }
  select:focus, input:focus, textarea:focus {
    outline: none;
    border-color: var(--accent);
  }
  select.changed, input.changed {
    border-color: var(--warn);
    box-shadow: 0 0 0 1px rgba(251, 191, 36, 0.25);
  }
  button {
    background: var(--accent);
    color: #06131f;
    border: none;
    border-radius: 8px;
    padding: 7px 13px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.15s;
  }
  button:hover { opacity: 0.9; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  button.secondary {
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
  }
  button.success {
    background: var(--ok);
    color: #042217;
  }

  .queue-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    margin-bottom: 14px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .queue-left, .queue-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .queue-select {
    min-width: 240px;
    max-width: 420px;
  }

  .status-banner {
    display: none;
    padding: 10px 14px;
    border-radius: 10px;
    margin-bottom: 14px;
    font-size: 13px;
    border: 1px solid var(--border);
    background: var(--panel);
  }
  .status-banner.show { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .status-banner.err { border-color: rgba(248,113,113,0.45); color: var(--err); }
  .status-banner.ok { border-color: rgba(52,211,153,0.45); color: var(--ok); }

  .workspace {
    display: grid;
    grid-template-columns: minmax(380px, 1.05fr) minmax(430px, 1fr);
    gap: 18px;
    align-items: start;
  }
  @media (max-width: 1060px) {
    .workspace { grid-template-columns: 1fr; }
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
    background: rgba(255,255,255,0.015);
    flex-wrap: wrap;
  }
  .card-head h3 { margin: 0; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
  .card-body { padding: 14px; }

  .toggle-group { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .toggle-chip {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: 12px; color: var(--muted); cursor: pointer;
    padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border); background: var(--panel-2);
  }
  .toggle-chip input { margin: 0; }

  .stage-wrap {
    position: relative;
    background: #070b12;
    height: 76vh;
    min-height: 480px;
    max-height: 920px;
    overflow: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .pages-stack {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    width: 100%;
  }
  .page-frame {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    background: #0d1422;
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
    max-width: 100%;
  }
  .page-frame.seg-active {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.45), 0 6px 20px rgba(0, 0, 0, 0.45);
  }
  .page-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 10px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    font-size: 11px;
    color: var(--muted);
    flex-wrap: wrap;
  }
  .page-bar strong { color: var(--text); }
  .page-split-btn {
    padding: 2px 7px;
    font-size: 10px;
    font-weight: 600;
    border-radius: 5px;
    background: var(--panel-2);
    color: var(--muted);
    border: 1px solid var(--border);
  }
  .page-split-btn:hover { color: var(--accent); border-color: var(--accent); }
  .seg-bar {
    display: none;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    margin-bottom: 14px;
    border-radius: 10px;
    background: rgba(56, 189, 248, 0.06);
    border: 1px solid rgba(56, 189, 248, 0.3);
  }
  .seg-bar.show { display: flex; }
  .seg-bar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--accent);
    font-weight: 600;
  }
  .seg-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .seg-pill {
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 600;
    border-radius: 999px;
    background: var(--panel-2);
    color: var(--text);
    border: 1px solid var(--border);
    cursor: pointer;
  }
  .seg-pill.active {
    background: var(--accent);
    color: #06131f;
    border-color: var(--accent);
  }
  .seg-pill.verified:not(.active) {
    border-color: rgba(52, 211, 153, 0.55);
    color: var(--ok);
  }
  .seg-pill.corrected:not(.active) {
    border-color: rgba(251, 191, 36, 0.55);
    color: var(--warn);
  }
  .page-placeholder {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 360px;
    min-width: 280px;
    color: var(--muted);
    font-size: 12px;
    background: #0b101b;
  }
  .zoom-group {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .zoom-btn {
    padding: 2px 8px;
    font-size: 12px;
    line-height: 1.3;
    border-radius: 6px;
  }
  .canvas-box {
    position: relative;
    display: inline-block;
    max-width: 100%;
  }
  .canvas-box img {
    display: block;
    width: 100%;
    height: auto;
  }
  .overlay-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .box-field {
    position: absolute;
    border: 2px solid var(--accent);
    background: rgba(56,189,248,0.14);
    border-radius: 3px;
    pointer-events: auto;
  }
  .box-field .tag {
    position: absolute;
    top: -18px;
    left: -1px;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 3px;
    color: #06131f;
    background: var(--accent);
    white-space: nowrap;
  }
  .box-field.f-vendor { border-color: #38bdf8; background: rgba(56,189,248,0.14); }
  .box-field.f-vendor .tag { background: #38bdf8; }
  .box-field.f-total { border-color: #34d399; background: rgba(52,211,153,0.16); }
  .box-field.f-total .tag { background: #34d399; }
  .box-field.f-tax { border-color: #fbbf24; background: rgba(251,191,36,0.16); }
  .box-field.f-tax .tag { background: #fbbf24; }
  .box-field.f-docNo { border-color: #c084fc; background: rgba(192,132,252,0.16); }
  .box-field.f-docNo .tag { background: #c084fc; }
  .box-field.f-docDate { border-color: #fb7185; background: rgba(251,113,133,0.16); }
  .box-field.f-docDate .tag { background: #fb7185; }

  .box-span {
    position: absolute;
    border: 1px solid rgba(52,211,153,0.5);
    background: rgba(52,211,153,0.08);
    pointer-events: auto;
  }
  .box-span.mid { border-color: rgba(251,191,36,0.7); background: rgba(251,191,36,0.12); }
  .box-span.low { border-color: rgba(248,113,113,0.85); background: rgba(248,113,113,0.18); }

  .box-receipt {
    position: absolute;
    border: 2px dashed rgba(56,189,248,0.85);
    background: rgba(56,189,248,0.08);
    border-radius: 4px;
    pointer-events: auto;
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
  }
  .box-receipt:hover { background: rgba(56,189,248,0.16); }
  .box-receipt.active {
    border: 2.5px solid #34d399;
    background: rgba(52,211,153,0.14);
    box-shadow: 0 0 0 2px rgba(52,211,153,0.28);
    z-index: 5;
  }
  .box-receipt .tag {
    position: absolute;
    top: -19px;
    left: -1px;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 3px;
    color: #06131f;
    background: #38bdf8;
    white-space: nowrap;
  }
  .box-receipt.active .tag { background: #34d399; }
  .crop-mode .canvas-box { cursor: crosshair; user-select: none; }
  .crop-mode .box-receipt, .crop-mode .box-field, .crop-mode .box-span { pointer-events: none; }
  .crop-rubberband {
    position: absolute;
    border: 2px solid #fbbf24;
    background: rgba(251,191,36,0.18);
    pointer-events: none;
    z-index: 20;
  }
  .zoom-btn.active-mode {
    background: rgba(251,191,36,0.22);
    border-color: #fbbf24;
    color: #fde68a;
  }
  .receipt-crop-thumb {
    max-width: 100%;
    max-height: 240px;
    background: #fff;
    border-radius: 6px;
    border: 1px solid var(--border);
    display: block;
    object-fit: contain;
  }

  .empty-state {
    text-align: center;
    color: var(--muted);
    padding: 40px 20px;
    font-size: 13px;
  }

  .timing-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--border);
    background: rgba(0,0,0,0.2);
    font-size: 12px;
    color: var(--muted);
  }
  .timing-bar strong { color: var(--text); }

  .hero-class {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    margin-bottom: 14px;
  }
  .hero-class .cls-name { font-size: 20px; font-weight: 700; color: var(--accent); }
  .hero-class .cls-meta { font-size: 12px; color: var(--muted); margin-top: 2px; }

  .prob-bars { display: flex; flex-direction: column; gap: 5px; margin-bottom: 16px; }
  .prob-row { display: grid; grid-template-columns: 98px 1fr 48px; align-items: center; gap: 8px; font-size: 12px; }
  .prob-track { height: 8px; background: #0c1320; border-radius: 999px; overflow: hidden; }
  .prob-fill { height: 100%; background: linear-gradient(90deg, var(--accent), var(--accent-2)); border-radius: 999px; }
  .prob-row.top { font-weight: 600; color: var(--text); }
  .prob-row:not(.top) { color: var(--muted); }

  .field-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-bottom: 14px;
  }
  @media (max-width: 600px) { .field-grid { grid-template-columns: 1fr; } }
  .field-item { display: flex; flex-direction: column; gap: 4px; }
  .field-item.full { grid-column: 1 / -1; }
  .field-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  .ml-tag {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(129, 140, 248, 0.18);
    color: #c7d2fe;
    text-transform: none;
    letter-spacing: 0;
  }
  .ml-tag.rescued { background: rgba(52, 211, 153, 0.2); color: var(--ok); }
  .ml-tag.warn { background: rgba(251, 191, 36, 0.2); color: var(--warn); }

  .kv-section {
    background: var(--panel-2);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 12px;
    margin-bottom: 12px;
  }
  .kv-section h4 { margin: 0 0 8px; font-size: 12px; color: var(--accent); text-transform: uppercase; letter-spacing: 0.04em; }
  .kv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 6px 12px; font-size: 12px; }
  .kv-k { color: var(--muted); font-size: 11px; }
  .kv-v { color: var(--text); font-weight: 500; word-break: break-word; }

  .crop-grid { display: flex; flex-wrap: wrap; gap: 10px; }
  .crop-card {
    background: #0b101a;
    border: 1px solid rgba(251, 191, 36, 0.45);
    border-radius: 8px;
    padding: 8px;
    max-width: 220px;
  }
  .crop-card img { max-width: 100%; background: #fff; border-radius: 4px; display: block; margin-bottom: 6px; }

  .export-box {
    border-top: 1px solid var(--border);
    padding-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .export-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .export-hint {
    font-size: 11px;
    color: var(--muted);
  }

  .tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border); padding: 0 14px; background: rgba(255,255,255,0.015); }
  .tab-btn {
    background: transparent;
    color: var(--muted);
    border-radius: 0;
    padding: 9px 12px;
    border-bottom: 2px solid transparent;
    font-size: 12px;
  }
  .tab-btn.active { color: var(--accent); border-bottom-color: var(--accent); }
  .tab-pane { display: none; padding: 14px; }
  .tab-pane.active { display: block; }
  pre {
    margin: 0;
    background: #080c14;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 12px;
    font-size: 12px;
    overflow: auto;
    max-height: 360px;
    color: #cbd5e1;
  }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 600; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <h1>G4xG8 Offline Reader &amp; Training Labeler</h1>
  </div>
  <div class="badge-row" id="healthBadges">
    <span class="pill info"><span class="dot"></span>Initializing offline engine…</span>
  </div>
</header>

<main>
  <div class="upload-bar">
    <div class="dropzone" id="dropzone" tabindex="0">
      <div>
        <h2>Drop a batch of PDFs, DND 645s, invoices, or receipt photos here</h2>
        <p>100% offline in Edge: auto-detects category &amp; fields so reviewers can fix miscategories/dates/amounts and export a Training Pack</p>
      </div>
      <div style="display:flex;gap:8px;flex-shrink:0;">
        <button type="button" id="pickBtn">Add File(s)</button>
        <button type="button" class="secondary" id="pickFolderBtn">Add Folder</button>
      </div>
      <input type="file" id="fileInput" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" multiple hidden />
      <input type="file" id="folderInput" webkitdirectory multiple hidden />
    </div>

    <div class="controls-card">
      <div class="ctrl-row">
        <label for="profileSel">Profile:</label>
        <select id="profileSel">
          <option value="auto" selected>auto (Unified 11-class)</option>
          <option value="dnd645">dnd645</option>
          <option value="gc111">gc111</option>
          <option value="cf942">cf942</option>
          <option value="invoice">invoice</option>
          <option value="quote">quote</option>
          <option value="receipt">receipt</option>
          <option value="gas_receipt">gas_receipt</option>
          <option value="ari_sheet">ari_sheet</option>
          <option value="ari_invoice">ari_invoice</option>
          <option value="declaration">declaration</option>
          <option value="statement">statement</option>
        </select>
        <label for="langSel">Lang:</label>
        <select id="langSel">
          <option value="bilingual" selected>EN + FR</option>
          <option value="en">EN</option>
          <option value="fr">FR</option>
        </select>
      </div>
      <div class="ctrl-row">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="forceOcrChk" /> Force OCR (simulate photo on digital PDF)
        </label>
      </div>
      <div class="ctrl-row">
        <button type="button" class="secondary" id="rerunBtn" disabled>Re-run Current</button>
        <button type="button" class="secondary" id="analyzeAllBtn" disabled>Analyze All Pending</button>
      </div>
    </div>
  </div>

  <!-- Review Queue Navigation Bar -->
  <div class="queue-bar" id="queueBar">
    <div class="queue-left">
      <button type="button" class="secondary" id="prevBtn" disabled>◀ Prev</button>
      <select id="historySel" class="queue-select">
        <option value="">Review queue (0 files)…</option>
      </select>
      <button type="button" class="secondary" id="nextBtn" disabled>Next ▶</button>
      <button type="button" class="success" id="confirmNextBtn" disabled title="Shortcut: Ctrl+Enter">✓ Confirm &amp; Next</button>
    </div>
    <div class="queue-right" id="queueStats">
      <span class="pill">0 / 0 Verified</span>
      <span class="pill">0 Miscategorized</span>
    </div>
  </div>

  <div class="status-banner" id="statusBanner"></div>

  <div class="workspace">
    <!-- LEFT: Visual Preview + Overlays -->
    <div class="card">
      <div class="card-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h3 id="previewTitle">Document Preview &amp; Overlays</h3>
          <span class="pill" id="pageCountPill" style="display:none;"></span>
          <span class="pill warn" id="mixedPacketPill" style="display:none;"></span>
        </div>
        <div class="toggle-group">
          <div class="zoom-group">
            <button type="button" class="secondary zoom-btn" id="zoomOutBtn" title="Zoom out">−</button>
            <button type="button" class="secondary zoom-btn" id="zoomFitBtn" title="Reset zoom">100%</button>
            <button type="button" class="secondary zoom-btn" id="zoomInBtn" title="Zoom in">+</button>
          </div>
          <button type="button" class="secondary zoom-btn" id="cropReceiptBtn" title="Drag a box on any page to split out an individual receipt">✂ Crop Receipt</button>
          <label class="toggle-chip"><input type="checkbox" id="showFieldsChk" checked /> Field Boxes</label>
          <label class="toggle-chip"><input type="checkbox" id="showSpansChk" /> OCR Spans / Conf</label>
        </div>
      </div>
      <div class="stage-wrap" id="stageWrap">
        <div class="empty-state" id="emptyPreview">
          Drop one or more PDFs/photos (or click <strong>Add Folder</strong>) to review categories and fields completely offline.
        </div>
        <div class="pages-stack" id="pagesContainer" style="display:none;"></div>
      </div>
      <div class="timing-bar" id="timingBar">
        <span>Pipeline idle. Zero files leave this browser.</span>
      </div>
    </div>

    <!-- RIGHT: Classification, Structured Fields & Export -->
    <div style="display:flex;flex-direction:column;gap:16px;">
      <div class="card">
        <div class="card-head">
          <h3>Review Category &amp; Ground-Truth Fields</h3>
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="pill" id="verifyStatusPill">Pending</span>
            <span class="pill" id="sourcePill">Idle</span>
          </div>
        </div>
        <div class="card-body">
          <!-- Packet / Multi-Page Document Segments Strip -->
          <div class="seg-bar" id="packetSegBar">
            <div class="seg-bar-head">
              <span id="packetSegTitle">Packet Segments</span>
              <div style="display:flex;gap:6px;">
                <button type="button" class="secondary zoom-btn" id="splitAllPagesBtn" title="Split every page into its own document">Split Every Page</button>
                <button type="button" class="secondary zoom-btn" id="mergeAllPagesBtn" title="Merge all pages back into 1 document">Merge All</button>
              </div>
            </div>
            <div class="seg-pills" id="packetSegPills"></div>
          </div>

          <div class="hero-class">
            <div>
              <div class="cls-name" id="detectedClass">—</div>
              <div class="cls-meta" id="detectedMeta">Upload documents to start reviewing</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:20px;font-weight:700;" id="detectedProb">—</div>
              <div style="font-size:11px;color:var(--muted);" id="detectedOverride">ML confidence</div>
            </div>
          </div>

          <div class="prob-bars" id="probBars"></div>

          <div class="field-grid">
            <div class="field-item">
              <div class="field-label"><span>Verified Category</span><span class="ml-tag" id="tagClassChange"></span></div>
              <select id="editClass"></select>
            </div>
            <div class="field-item">
              <div class="field-label"><span>Invoice / PO / Doc #</span><span class="ml-tag" id="tagDocNo"></span></div>
              <input type="text" id="editDocNo" placeholder="—" />
            </div>
            <div class="field-item full">
              <div class="field-label"><span>Vendor / Station / Supplier</span><span class="ml-tag" id="tagVendor"></span></div>
              <input type="text" id="editVendor" placeholder="—" />
            </div>
            <div class="field-item">
              <div class="field-label"><span>Total ($)</span><span class="ml-tag" id="tagTotal"></span></div>
              <input type="text" id="editTotal" placeholder="0.00" />
            </div>
            <div class="field-item">
              <div class="field-label"><span>Tax / HST ($)</span><span class="ml-tag" id="tagTax"></span></div>
              <input type="text" id="editTax" placeholder="0.00" />
            </div>
            <div class="field-item">
              <div class="field-label"><span>Document Date</span><span class="ml-tag" id="tagDate"></span></div>
              <input type="text" id="editDate" placeholder="YYYY-MM-DD" />
            </div>
            <div class="field-item">
              <div class="field-label"><span>Reviewer Note (optional)</span></div>
              <input type="text" id="editNotes" placeholder="e.g. handwritten pen date, miscategorized" />
            </div>
          </div>

          <div id="specializedWrap"></div>

          <div class="export-box">
            <div class="export-row">
              <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);cursor:pointer;">
                <input type="checkbox" id="redactPiiChk" checked /> Redact obvious PII in exported text (emails, phones, service #s, card #s)
              </label>
            </div>
            <div class="export-row">
              <button type="button" class="success" id="exportPackJsonBtn" disabled>Export Training Pack (.json)</button>
              <button type="button" id="exportPackZipBtn" disabled>Export Full Pack (.zip)</button>
              <button type="button" class="secondary" id="exportCsvBtn" disabled>Export CSV</button>
              <button type="button" class="secondary" id="copyJsonBtn" disabled>Copy Doc JSON</button>
            </div>
            <div class="export-hint">
              <strong>Training Pack (.json)</strong> contains verified labels + precomputed numeric spatial features + text (no raw PDFs) — bring back to your Mac and run <code>npm run import:pack -- pack.json --retrain</code>.
              <strong>Full Pack (.zip)</strong> also bundles the sorted PDFs/photos inside class folders.
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="tabs">
          <button type="button" class="tab-btn active" data-tab="checks">Checks &amp; Line Items</button>
          <button type="button" class="tab-btn" data-tab="text">Extracted Text</button>
          <button type="button" class="tab-btn" data-tab="json">Raw JSON</button>
        </div>
        <div class="tab-pane active" id="tab-checks"><div class="empty-state">No results yet.</div></div>
        <div class="tab-pane" id="tab-text"><pre id="textPre">No results yet.</pre></div>
        <div class="tab-pane" id="tab-json"><pre id="jsonPre">{}</pre></div>
      </div>
    </div>
  </div>
</main>

<script>${safeEngineCode}</script>
<script>window.__G4xG8_ASSETS__ = ${safeAssetsJson};</script>
<script>
(function () {
  const ALLOWED_CLASSES = [
    'dnd645', 'gc111', 'cf942', 'invoice', 'quote', 'receipt',
    'gas_receipt', 'ari_sheet', 'ari_invoice', 'declaration', 'statement',
  ];
  const STORAGE_KEY = 'g4xg8_dwan_review_labels_v1';

  const ENGINE = window.__G4xG8_ENGINE__;
  const ASSETS = window.__G4xG8_ASSETS__ || {};
  const META = ASSETS.meta || {};
  const $ = (id) => document.getElementById(id);

  const state = {
    currentIdx: -1,
    // Each entry: {
    //   fileName, bytes, sha256, analyzed, response, graph,
    //   detectedClass, autoFields, edits, verified, verifiedAt
    // }
    queue: [],
    savedBySha: loadSavedLabels(),
  };

  let pdfJsReady = false;
  let pdfJsFailed = false;

  function loadSavedLabels() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function persistSavedLabel(sha256, rec) {
    if (!sha256) return;
    state.savedBySha[sha256] = rec;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.savedBySha));
    } catch { /* quota or disabled storage */ }
  }

  function showBanner(msg, type = '') {
    const el = $('statusBanner');
    el.textContent = msg;
    el.className = 'status-banner show' + (type ? ' ' + type : '');
  }
  function hideBanner() {
    $('statusBanner').className = 'status-banner';
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  }
  function tick() {
    return new Promise((r) => setTimeout(r, 25));
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function detectFormat(buf) {
    if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'pdf';
    if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
    return 'unknown';
  }

  function sanitizeFileName(name) {
    const base = String(name || 'upload.pdf').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_');
    return base.slice(0, 120) || 'upload.bin';
  }

  // Pure-JS SHA-256 so hashing works on file://, http://, and https://
  function sha256Hex(bytes) {
    const K = new Uint32Array([
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
    ]);
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const len = bytes.length;
    const bitLenHi = Math.floor((len * 8) / 0x100000000);
    const bitLenLo = (len * 8) >>> 0;
    const paddedLen = ((len + 9 + 63) >> 6) << 6;
    const msg = new Uint8Array(paddedLen);
    msg.set(bytes);
    msg[len] = 0x80;
    const dv = new DataView(msg.buffer);
    dv.setUint32(paddedLen - 8, bitLenHi, false);
    dv.setUint32(paddedLen - 4, bitLenLo, false);
    const w = new Uint32Array(64);
    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = ((w[i-15] >>> 7) | (w[i-15] << 25)) ^ ((w[i-15] >>> 18) | (w[i-15] << 14)) ^ (w[i-15] >>> 3);
        const s1 = ((w[i-2] >>> 17) | (w[i-2] << 15)) ^ ((w[i-2] >>> 19) | (w[i-2] << 13)) ^ (w[i-2] >>> 10);
        w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0,h1,h2,h3,h4,h5,h6,h7].map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  // Zero-dependency Store-mode ZIP builder for Full Pack (.zip) export
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = f.bytes instanceof Uint8Array ? f.bytes : enc.encode(String(f.bytes));
      const crc = crc32(data);
      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true); // UTF-8 flag
      ldv.setUint16(8, 0, true);      // Store (no compression)
      ldv.setUint16(10, dosTime, true);
      ldv.setUint16(12, dosDate, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      parts.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dosTime, true);
      cdv.setUint16(14, dosDate, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      central.push(ch);

      offset += lh.length + data.length;
    }

    const centralSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    return new Blob([...parts, ...central, eocd], { type: 'application/zip' });
  }

  function redactObviousPii(text) {
    return String(text || '')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
      .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, '[PHONE]')
      .replace(/\b[A-Z]\d{2}\s?\d{3}\s?\d{3}\b/g, '[SN]')
      .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, '[CARD]')
      .replace(/\b[ABCEGHJKLMNPRSTVXY]\d[ABCEGHJKLMNPRSTVWXYZ]\s?\d[ABCEGHJKLMNPRSTVWXYZ]\d\b/gi, '[POSTAL]');
  }

  const normStr = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');

  function matchTargetIndex(field, cands, goldVal) {
    if (goldVal === null || goldVal === undefined || goldVal === '') return -1;
    if (field === 'total' || field === 'tax') {
      const g = Number(goldVal);
      if (!Number.isFinite(g)) return -1;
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
      if (!gn) return -1;
      for (let i = 0; i < cands.length; i++) {
        const cn = normStr(cands[i].value);
        if (cn === gn || (cn.length >= 4 && (cn.includes(gn) || gn.includes(cn)))) return i;
      }
      return -1;
    }
    if (field === 'docNo') {
      const gc = normCode(goldVal);
      if (!gc) return -1;
      for (let i = 0; i < cands.length; i++) {
        if (normCode(cands[i].value) === gc) return i;
      }
      return -1;
    }
    if (field === 'docDate') {
      const target = String(goldVal).trim();
      for (let i = 0; i < cands.length; i++) {
        if (cands[i].value && cands[i].value.iso === target) return i;
      }
      return -1;
    }
    return -1;
  }

  function computeSpatialExamples(graph, docClass, gold, docId) {
    if (!graph || !Array.isArray(graph.lines) || graph.lines.length === 0) return null;
    try {
      const li = ENGINE.extractLineItems(graph.lines, 0, 0);
      const vCands = ENGINE.extractVendorCandidates(graph, docClass);
      const mCands = ENGINE.extractMoneyCandidates(graph, docClass, li.sum);
      const nCands = ENGINE.extractDocNoCandidates(graph, docClass);
      const dCands = ENGINE.extractDocDateCandidates(graph, docClass);
      const out = {};

      const addHead = (field, cands, goldVal) => {
        if (!cands || cands.length === 0) return;
        const tgt = matchTargetIndex(field, cands, goldVal);
        // Only emit confirmed positive spatial targets (never treat unentered blanks as NONE)
        if (tgt >= 0) {
          out[field] = {
            docId,
            candidates: cands.map((c) => c.features.map((v) => Math.round(v * 10000) / 10000)),
            targetIndex: tgt,
          };
        }
      };

      addHead('vendor', vCands, gold.vendor || null);
      addHead('total', mCands, gold.total);
      addHead('tax', mCands, gold.tax);
      addHead('docNo', nCands, gold.docNo || null);
      addHead('docDate', dCands, gold.docDate || null);
      return out;
    } catch {
      return null;
    }
  }

  function ensurePdfJsLoaded() {
    if (pdfJsReady) return true;
    if (pdfJsFailed || !ASSETS.pdfLibGz || !ASSETS.pdfWorkerGz) return false;
    try {
      const dec = new TextDecoder('utf-8');
      const workerCode = dec.decode(ENGINE.maybeGunzip(ENGINE.b64ToBytes(ASSETS.pdfWorkerGz)));
      const libCode = dec.decode(ENGINE.maybeGunzip(ENGINE.b64ToBytes(ASSETS.pdfLibGz)));
      (0, eval)(workerCode);
      (0, eval)(libCode);
      if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = '';
      }
      pdfJsReady = Boolean(window.pdfjsLib && window.pdfjsLib.getDocument);
      return pdfJsReady;
    } catch (e) {
      console.warn('Offline pdf.js initialization failed:', e);
      pdfJsFailed = true;
      return false;
    }
  }

  async function renderPdfPageCanvas(pdf, pageNum, dpi, needJpeg) {
    const page = await pdf.getPage(pageNum);
    const scale = (dpi || 150) / 72;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/png');
    let jpegB64 = '';
    if (needJpeg) {
      const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
      if (jpegUrl.startsWith('data:image/jpeg;base64,')) {
        jpegB64 = jpegUrl.slice('data:image/jpeg;base64,'.length);
      }
    }
    return { dataUrl, jpegB64, width: canvas.width, height: canvas.height };
  }

  async function renderPdfPage1(pdfBytes, dpi, needForceOcrJpeg) {
    if (!ensurePdfJsLoaded()) return { previewDataUrl: '', forceOcrJpegB64: '', numPages: 0 };
    try {
      const loadingTask = window.pdfjsLib.getDocument({
        data: pdfBytes.slice(),
        isEvalSupported: false,
        useSystemFonts: true,
        disableAutoFetch: true,
        disableStream: true,
      });
      const pdf = await loadingTask.promise;
      const numPages = pdf.numPages || 1;
      const p1 = await renderPdfPageCanvas(pdf, 1, dpi || 150, needForceOcrJpeg);
      try { await pdf.destroy(); } catch { /* ignore */ }
      return { previewDataUrl: p1.dataUrl, forceOcrJpegB64: p1.jpegB64, numPages };
    } catch (e) {
      console.warn('PDF page-1 preview render failed:', e);
      return { previewDataUrl: '', forceOcrJpegB64: '', numPages: 0 };
    }
  }

  async function analyzeFileBytes(buf, opts) {
    const t0 = Date.now();
    const fileName = sanitizeFileName(opts.fileName || 'upload.pdf');
    const profile = typeof opts.profile === 'string' && opts.profile ? opts.profile : 'auto';
    const lang = opts.lang === 'en' || opts.lang === 'fr' || opts.lang === 'bilingual' ? opts.lang : 'bilingual';
    const forceOcr = Boolean(opts.forceOcr);
    const fileFormat = detectFormat(buf);
    const sha256 = opts.sha256 || sha256Hex(buf);

    if (fileFormat === 'unknown') {
      return {
        ok: false,
        error: 'Unsupported file format. Upload a PDF, PNG, or JPEG.',
        fileFormat,
        sha256,
      };
    }

    const v3Spec = JSON.stringify({ profile, lang, returnCrops: true });
    const v3Name = 'V3~' + v3Spec + '~' + fileName;
    const b64 = bytesToBase64(buf);

    let previewDataUrl = '';
    let rasterizedJpegB64 = '';
    let numPages = 1;
    if (fileFormat === 'png') {
      previewDataUrl = 'data:image/png;base64,' + b64;
    } else if (fileFormat === 'jpeg') {
      previewDataUrl = 'data:image/jpeg;base64,' + b64;
    } else if (fileFormat === 'pdf') {
      const rendered = await renderPdfPage1(buf, forceOcr ? 180 : 150, forceOcr);
      previewDataUrl = rendered.previewDataUrl;
      rasterizedJpegB64 = rendered.forceOcrJpegB64;
      numPages = rendered.numPages || 1;
    }

    let stage = 'native';
    let nativeMs = 0;
    let ocrMs = 0;
    let nativeProbe = null;
    let finalResult = null;
    ENGINE.clearLastGraph();

    if (!forceOcr) {
      const tn0 = Date.now();
      const rawNative = await ENGINE.runNativeMain({}, 'auto', v3Name, b64);
      nativeMs = Date.now() - tn0;
      nativeProbe = JSON.parse(rawNative);
      finalResult = nativeProbe;
    }

    const needsOcr =
      forceOcr ||
      finalResult?.status === 'needs_ocr' ||
      finalResult?.code === 'needs_ocr' ||
      (Array.isArray(finalResult?.needsOcrPages) && finalResult.needsOcrPages.length > 0);

    if (needsOcr) {
      if (!META.hasOcrEngine) {
        return {
          ok: false,
          error: 'OCR engine assets were not embedded in this build.',
          fileFormat,
          sha256,
        };
      }
      stage = 'ocr';
      ENGINE.clearLastGraph();
      const useRaster = forceOcr && Boolean(rasterizedJpegB64);
      const ocrB64 = useRaster ? rasterizedJpegB64 : b64;
      const ocrFileName = useRaster
        ? 'V3~' + v3Spec + '~' + fileName.replace(/\.pdf$/i, '.jpg')
        : v3Name;
      const to0 = Date.now();
      const rawOcr = await ENGINE.runScanMain(
        {},
        'auto',
        ocrFileName,
        ocrB64,
        ASSETS.engineJs,
        ASSETS.engineWasm,
        ASSETS.langEng,
        ASSETS.langFra,
        12,
      );
      ocrMs = Date.now() - to0;
      finalResult = JSON.parse(rawOcr);
    }

    const graph = ENGINE.getLastGraph();
    const struct = graph ? ENGINE.extractMlStructFeatures(graph).map((v) => Math.round(v * 10000) / 10000) : null;

    return {
      ok: Boolean(finalResult?.ok),
      stage,
      fileName,
      fileFormat,
      sizeBytes: buf.length,
      sha256,
      previewDataUrl,
      numPages,
      timings: {
        nativeMs,
        ocrMs,
        totalMs: Date.now() - t0,
      },
      nativeProbe: stage === 'ocr' ? nativeProbe : undefined,
      result: finalResult,
      graph,
      struct,
    };
  }

  function initBadges() {
    const sel = $('editClass');
    sel.innerHTML = '<option value="">— select category —</option>' +
      ALLOWED_CLASSES.map((c) => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');

    $('healthBadges').innerHTML = [
      '<span class="pill ' + (ENGINE ? 'ok' : 'warn') + '"><span class="dot"></span>FastNativeV3</span>',
      '<span class="pill ' + (META.hasOcrEngine ? 'ok' : 'warn') + '"><span class="dot"></span>ScanOcrV3 WASM</span>',
      '<span class="pill ' + (META.hasPdfJs ? 'ok' : 'warn') + '"><span class="dot"></span>PDF Preview</span>',
      '<span class="pill info">' + esc(META.docModelVersion || 'ML') + '</span>',
      '<span class="pill ok">100% Offline · Zero Network</span>',
    ].join('');
  }

  function formatPageRangeLocal(pages) {
    if (!Array.isArray(pages) || pages.length === 0) return '1';
    if (pages.length === 1) return String(pages[0]);
    let contig = true;
    for (let i = 1; i < pages.length; i++) {
      if (pages[i] !== pages[i - 1] + 1) { contig = false; break; }
    }
    return contig ? (pages[0] + '-' + pages[pages.length - 1]) : pages.join(',');
  }

  function currentEntry() {
    return state.currentIdx >= 0 ? state.queue[state.currentIdx] : null;
  }

  function currentSegment(entry = currentEntry()) {
    if (!entry || !Array.isArray(entry.segments) || entry.segments.length === 0) return null;
    const idx = Math.max(0, Math.min(entry.activeSegIdx || 0, entry.segments.length - 1));
    entry.activeSegIdx = idx;
    return entry.segments[idx];
  }

  function effectiveDetectedClass(res) {
    if (!res) return '';
    if (res.kind === 'form' && res.form?.no && /645/.test(res.form.no)) return 'dnd645';
    return res.kind || res.ml?.kind || 'unknown';
  }

  function isSegmentModified(seg) {
    if (!seg || !seg.edits) return false;
    const af = seg.autoFields || {};
    const ed = seg.edits;
    return (
      ed.docClass !== af.docClass ||
      ed.vendor !== af.vendor ||
      ed.total !== af.total ||
      ed.tax !== af.tax ||
      ed.docNo !== af.docNo ||
      ed.docDate !== af.docDate
    );
  }

  function isSegmentMiscategorized(seg) {
    if (!seg || !seg.edits) return false;
    return Boolean(seg.edits.docClass && seg.detectedClass && seg.edits.docClass !== seg.detectedClass);
  }

  function isEntryModified(entry) {
    if (!entry || !entry.analyzed) return false;
    if (Array.isArray(entry.segments) && entry.segments.length > 0) {
      return entry.segments.some(isSegmentModified);
    }
    return false;
  }

  function isEntryMiscategorized(entry) {
    if (!entry || !entry.analyzed) return false;
    if (Array.isArray(entry.segments) && entry.segments.length > 0) {
      return entry.segments.some(isSegmentMiscategorized);
    }
    return false;
  }

  function isEntryFullyVerified(entry) {
    if (!entry || !entry.analyzed || !Array.isArray(entry.segments) || entry.segments.length === 0) return false;
    return entry.segments.every((s) => s.verified);
  }

  function updateFieldDiffIndicators() {
    const seg = currentSegment();
    if (!seg) return;
    const af = seg.autoFields || {};
    const check = (id, key) => {
      const el = $(id);
      const changed = el.value !== (af[key] ?? '');
      el.classList.toggle('changed', changed);
      return changed;
    };
    const classChanged = check('editClass', 'docClass');
    check('editVendor', 'vendor');
    check('editTotal', 'total');
    check('editTax', 'tax');
    check('editDocNo', 'docNo');
    check('editDate', 'docDate');

    const tag = $('tagClassChange');
    if (classChanged && $('editClass').value) {
      tag.textContent = 'Miscategorized (' + (seg.detectedClass || '?') + ' → ' + $('editClass').value + ')';
      tag.className = 'ml-tag warn';
    } else {
      tag.textContent = '';
      tag.className = 'ml-tag';
    }
  }

  function snapshotEditsToCurrent() {
    const seg = currentSegment();
    if (!seg) return;
    seg.edits = {
      docClass: $('editClass').value,
      vendor: $('editVendor').value,
      total: $('editTotal').value,
      tax: $('editTax').value,
      docNo: $('editDocNo').value,
      docDate: $('editDate').value,
      notes: $('editNotes').value,
    };
    updateFieldDiffIndicators();
  }

  function refreshQueueUi() {
    const n = state.queue.length;
    let verifiedDocs = 0;
    let totalSegments = 0;
    let miscatCount = 0;
    for (const e of state.queue) {
      if (e.analyzed && Array.isArray(e.segments)) {
        totalSegments += e.segments.length;
        for (const s of e.segments) {
          if (s.verified) {
            verifiedDocs++;
            if (isSegmentMiscategorized(s)) miscatCount++;
          }
        }
      }
    }
    const pendingAnalyze = state.queue.filter((e) => !e.analyzed).length;

    const sel = $('historySel');
    if (n === 0) {
      sel.innerHTML = '<option value="">Review queue (0 files)…</option>';
    } else {
      sel.innerHTML = state.queue.map((e, i) => {
        const fullyVer = isEntryFullyVerified(e);
        const icon = !e.analyzed ? '…' : fullyVer ? (isEntryModified(e) ? '✎' : '✓') : '○';
        const segCount = Array.isArray(e.segments) ? e.segments.length : 0;
        const cls = segCount >= 2
          ? ('packet:' + segCount + ' docs')
          : (e.segments?.[0]?.edits?.docClass || e.segments?.[0]?.detectedClass || (e.analyzed ? '?' : 'queued'));
        return '<option value="' + i + '"' + (i === state.currentIdx ? ' selected' : '') + '>' +
          (i + 1) + '/' + n + ' ' + icon + ' [' + esc(cls) + '] ' + esc(e.fileName) +
        '</option>';
      }).join('');
    }

    $('queueStats').innerHTML = [
      '<span class="pill ' + (verifiedDocs > 0 ? 'ok' : '') + '">' + verifiedDocs + ' / ' + Math.max(n, totalSegments) + ' Docs Verified</span>',
      '<span class="pill ' + (miscatCount > 0 ? 'warn' : '') + '">' + miscatCount + ' Miscategorized</span>',
      pendingAnalyze > 0 ? '<span class="pill info">' + pendingAnalyze + ' Queued</span>' : '',
    ].join('');

    $('prevBtn').disabled = state.currentIdx <= 0;
    $('nextBtn').disabled = state.currentIdx < 0 || state.currentIdx >= n - 1;
    $('confirmNextBtn').disabled = !currentEntry()?.analyzed;
    $('rerunBtn').disabled = !currentEntry();
    $('analyzeAllBtn').disabled = pendingAnalyze === 0;
    $('analyzeAllBtn').textContent = pendingAnalyze > 0 ? 'Analyze All Pending (' + pendingAnalyze + ')' : 'All Analyzed';

    $('exportPackJsonBtn').disabled = verifiedDocs === 0;
    $('exportPackJsonBtn').textContent = 'Export Training Pack (.json · ' + verifiedDocs + ')';
    $('exportPackZipBtn').disabled = verifiedDocs === 0;
    $('exportPackZipBtn').textContent = 'Export Full Pack (.zip · ' + verifiedDocs + ')';
    $('exportCsvBtn').disabled = state.queue.filter((e) => e.analyzed).length === 0;
    $('copyJsonBtn').disabled = !currentEntry()?.analyzed;

    const seg = currentSegment();
    const vp = $('verifyStatusPill');
    if (!seg) {
      vp.textContent = 'Pending';
      vp.className = 'pill';
    } else if (seg.verified) {
      vp.textContent = isSegmentModified(seg) ? '✎ Verified (Corrected)' : '✓ Verified';
      vp.className = 'pill ' + (isSegmentModified(seg) ? 'warn' : 'ok');
    } else {
      vp.textContent = '○ Needs Review';
      vp.className = 'pill info';
    }
  }

  let previewZoom = 100;
  let activePdfDoc = null;
  let activePreviewToken = 0;
  let activePageObserver = null;

  function applyPreviewZoom() {
    $('zoomFitBtn').textContent = previewZoom + '%';
    const frames = $('pagesContainer').querySelectorAll('.page-frame');
    frames.forEach((frame) => {
      if (previewZoom === 100) {
        frame.style.width = '100%';
        frame.style.maxWidth = '100%';
      } else {
        frame.style.width = previewZoom + '%';
        frame.style.maxWidth = 'none';
      }
    });
  }

  function renderPageOverlays(pageNum, layer) {
    if (!layer) return;
    layer.innerHTML = '';
    const entry = currentEntry();
    const res = entry?.response?.result;
    const dl = res?.debugLayout;

    // Render same-page receipt / region split boxes (clickable to jump straight to that receipt)
    if (entry && Array.isArray(entry.segments)) {
      const activeIdx = entry.activeSegIdx || 0;
      entry.segments.forEach((seg, segIdx) => {
        if (!Array.isArray(seg.box) || seg.box.length < 4) return;
        if (!seg.pages || !seg.pages.includes(pageNum)) return;
        const el = document.createElement('div');
        el.className = 'box-receipt' + (segIdx === activeIdx ? ' active' : '');
        el.dataset.seg = String(segIdx);
        el.style.left = (seg.box[0] * 100) + '%';
        el.style.top = (seg.box[1] * 100) + '%';
        el.style.width = Math.max(2, (seg.box[2] - seg.box[0]) * 100) + '%';
        el.style.height = Math.max(2, (seg.box[3] - seg.box[1]) * 100) + '%';
        const cls = seg.edits?.docClass || seg.detectedClass || 'receipt';
        const tot = seg.edits?.total ? (' $' + seg.edits.total) : '';
        const lbl = '#' + (segIdx + 1) + ' ' + cls + tot;
        el.title = 'Click to review ' + lbl;
        el.innerHTML = '<span class="tag">' + esc(lbl) + '</span>';
        layer.appendChild(el);
      });
    }
    if (!dl) return;

    if ($('showSpansChk').checked) {
      let spans = [];
      const graphPage = entry?.graph?.pages?.[pageNum - 1];
      if (graphPage && Array.isArray(graphPage.spans) && graphPage.spans.length > 0) {
        const pw = Math.max(1, graphPage.width || 612);
        const ph = Math.max(1, graphPage.height || 792);
        spans = graphPage.spans.slice(0, 500).map((sp) => ({
          x: Math.max(0, Math.min(1, sp.x / pw)),
          y: Math.max(0, Math.min(1, sp.y / ph)),
          w: Math.max(0, Math.min(1, sp.w / pw)),
          h: Math.max(0, Math.min(1, sp.h / ph)),
          text: sp.text,
          conf: Math.round(sp.conf),
          source: sp.source,
        }));
      } else if (pageNum === 1 && Array.isArray(dl.spans)) {
        spans = dl.spans;
      }
      for (const sp of spans) {
        const el = document.createElement('div');
        const cls = sp.conf >= 85 ? '' : sp.conf >= 60 ? ' mid' : ' low';
        el.className = 'box-span' + cls;
        el.style.left = (sp.x * 100) + '%';
        el.style.top = (sp.y * 100) + '%';
        el.style.width = Math.max(0.6, sp.w * 100) + '%';
        el.style.height = Math.max(0.8, sp.h * 100) + '%';
        el.title = sp.text + ' (' + sp.source + ', conf ' + sp.conf + '%)';
        layer.appendChild(el);
      }
    }

    if ($('showFieldsChk').checked && pageNum === 1) {
      if (Array.isArray(dl.fieldBoxes)) {
        for (const fb of dl.fieldBoxes) {
          const el = document.createElement('div');
          el.className = 'box-field f-' + fb.field;
          el.style.left = (fb.x0 * 100) + '%';
          el.style.top = (fb.y0 * 100) + '%';
          el.style.width = Math.max(2, (fb.x1 - fb.x0) * 100) + '%';
          el.style.height = Math.max(1.5, (fb.y1 - fb.y0) * 100) + '%';
          el.title = fb.field + ': ' + fb.value;
          el.innerHTML = '<span class="tag">' + esc(fb.field) + '</span>';
          layer.appendChild(el);
        }
      }
      if (Array.isArray(res?.reviewCrops)) {
        for (const rc of res.reviewCrops) {
          if (!Array.isArray(rc.box) || rc.box.length < 4) continue;
          const el = document.createElement('div');
          el.className = 'box-field';
          el.style.borderColor = '#fbbf24';
          el.style.borderStyle = 'dashed';
          el.style.background = 'rgba(251,191,36,0.16)';
          el.style.left = (rc.box[0] * 100) + '%';
          el.style.top = (rc.box[1] * 100) + '%';
          el.style.width = Math.max(2, (rc.box[2] - rc.box[0]) * 100) + '%';
          el.style.height = Math.max(1.5, (rc.box[3] - rc.box[1]) * 100) + '%';
          el.title = 'Review ' + rc.field + ' (' + rc.conf + '% via ' + (rc.method || 'ocr') + '): ' + (rc.value || '(blank)');
          el.innerHTML = '<span class="tag" style="background:#fbbf24;">review:' + esc(rc.field) + '</span>';
          layer.appendChild(el);
        }
      }
    }
  }

  function renderOverlays() {
    const layers = $('pagesContainer').querySelectorAll('.overlay-layer');
    layers.forEach((layer) => {
      const p = Number(layer.dataset.page || 1);
      renderPageOverlays(p, layer);
    });
  }

  function clearActivePdfPreview() {
    activePreviewToken++;
    if (activePageObserver) {
      activePageObserver.disconnect();
      activePageObserver = null;
    }
    if (activePdfDoc) {
      try { activePdfDoc.destroy(); } catch { /* ignore */ }
      activePdfDoc = null;
    }
  }

  function findSegmentIndexForPage(entry, pageNum) {
    if (!entry || !Array.isArray(entry.segments)) return 0;
    for (let i = 0; i < entry.segments.length; i++) {
      if (entry.segments[i].pages.includes(pageNum)) return i;
    }
    return 0;
  }

  function formatSegTag(seg) {
    if (!seg) return '';
    return seg.part
      ? ('p.' + seg.pageRange + ' #' + seg.part + (seg.parts ? '/' + seg.parts : ''))
      : ('p.' + seg.pageRange);
  }

  function getSegmentGraph(entry, seg) {
    if (!entry || !seg) return entry?.graph || null;
    if (seg.customGraph) return seg.customGraph;
    if (Array.isArray(seg.box) && seg.box.length === 4 && entry.graph && seg.pages?.length === 1) {
      const sliced = ENGINE.extractRegionSlice(entry.graph, seg.pages[0], seg.box, 'auto', $('langSel').value || 'bilingual');
      if (sliced && sliced.graph) return sliced.graph;
    }
    if (entry.graph && seg.pages?.length) {
      return ENGINE.buildSubGraph(entry.graph.pages, seg.pages);
    }
    return entry.graph || null;
  }

  function buildSegmentObjFromDoc(docData, pages) {
    const detCls = effectiveDetectedClass(docData);
    const defaultClass = ALLOWED_CLASSES.includes(detCls)
      ? detCls
      : (docData.ml && ALLOWED_CLASSES.includes(docData.ml.kind) ? docData.ml.kind : '');
    const autoFields = {
      docClass: defaultClass,
      vendor: docData.vendor || '',
      total: typeof docData.total === 'number' && docData.total > 0 ? docData.total.toFixed(2) : '',
      tax: typeof docData.tax === 'number' && docData.tax > 0 ? docData.tax.toFixed(2) : '',
      docNo: docData.docNo || docData.form?.data?.poNumber || docData.form?.data?.callUpNumber || '',
      docDate: docData.docDate || '',
      notes: '',
    };
    return {
      pages: pages.slice(),
      pageRange: formatPageRangeLocal(pages),
      part: typeof docData?.part === 'number' ? docData.part : null,
      parts: typeof docData?.parts === 'number' ? docData.parts : null,
      box: Array.isArray(docData?.box) && docData.box.length === 4 ? docData.box.slice() : null,
      cropPngB64: typeof docData?.cropPngB64 === 'string' ? docData.cropPngB64 : '',
      customGraph: null,
      detectedClass: detCls,
      docData,
      autoFields,
      edits: { ...autoFields },
      verified: false,
      verifiedAt: null,
    };
  }

  function rebuildEntrySegmentsFromPageGroups(entry, pageGroups, preserveEdits = true) {
    const oldByStart = new Map();
    if (preserveEdits && Array.isArray(entry.segments)) {
      for (const s of entry.segments) {
        if (s.pages.length > 0) oldByStart.set(s.pages[0], s);
      }
    }
    const lang = $('langSel').value || 'bilingual';
    const nextSegs = pageGroups.map((pages) => {
      let docData;
      if (entry.graph && entry.graph.pages && entry.graph.pages.length > 0) {
        docData = ENGINE.extractSegmentSlice(entry.graph, pages, 'auto', lang);
      } else {
        docData = entry.response?.result || {};
      }
      const seg = buildSegmentObjFromDoc(docData, pages);
      const old = oldByStart.get(pages[0]);
      if (old && old.pageRange === seg.pageRange && old.verified) {
        seg.edits = { ...old.edits };
        seg.verified = old.verified;
        seg.verifiedAt = old.verifiedAt;
      }
      return seg;
    });
    entry.segments = nextSegs;
    entry.activeSegIdx = Math.max(0, Math.min(entry.activeSegIdx || 0, nextSegs.length - 1));
    entry.verified = isEntryFullyVerified(entry);
  }

  function splitAtPage(pageNum) {
    const entry = currentEntry();
    if (!entry || !entry.analyzed || pageNum < 2) return;
    snapshotEditsToCurrent();
    const groups = [];
    let newActiveIdx = entry.activeSegIdx || 0;
    for (let i = 0; i < entry.segments.length; i++) {
      const pages = entry.segments[i].pages;
      const splitPos = pages.indexOf(pageNum);
      if (splitPos > 0) {
        groups.push(pages.slice(0, splitPos));
        newActiveIdx = groups.length;
        groups.push(pages.slice(splitPos));
      } else {
        groups.push(pages.slice());
      }
    }
    rebuildEntrySegmentsFromPageGroups(entry, groups, true);
    entry.activeSegIdx = newActiveIdx;
    renderEntry(entry, false);
    refreshQueueUi();
    showBanner('Split document at Page ' + pageNum + ' — now ' + entry.segments.length + ' separate document segment(s).', 'ok');
  }

  function mergePageWithPrev(pageNum) {
    const entry = currentEntry();
    if (!entry || !entry.analyzed || pageNum < 2) return;
    snapshotEditsToCurrent();
    const segIdx = findSegmentIndexForPage(entry, pageNum);
    if (segIdx <= 0) return;
    const groups = [];
    for (let i = 0; i < entry.segments.length; i++) {
      if (i === segIdx) {
        groups[groups.length - 1] = groups[groups.length - 1].concat(entry.segments[i].pages);
      } else {
        groups.push(entry.segments[i].pages.slice());
      }
    }
    rebuildEntrySegmentsFromPageGroups(entry, groups, true);
    entry.activeSegIdx = Math.max(0, segIdx - 1);
    renderEntry(entry, false);
    refreshQueueUi();
    showBanner('Merged Page ' + pageNum + ' back into Document #' + (entry.activeSegIdx + 1) + '.', 'ok');
  }

  function splitEveryPage() {
    const entry = currentEntry();
    if (!entry || !entry.analyzed) return;
    const totalPages = Math.max(1, entry.response?.numPages || (entry.response?.result?.pageKinds?.length || 1));
    if (totalPages < 2) return;
    snapshotEditsToCurrent();
    const groups = [];
    for (let p = 1; p <= totalPages; p++) groups.push([p]);
    rebuildEntrySegmentsFromPageGroups(entry, groups, true);
    entry.activeSegIdx = 0;
    renderEntry(entry, false);
    refreshQueueUi();
    showBanner('Split all ' + totalPages + ' pages into individual documents.', 'ok');
  }

  function mergeAllPages() {
    const entry = currentEntry();
    if (!entry || !entry.analyzed) return;
    const totalPages = Math.max(1, entry.response?.numPages || (entry.response?.result?.pageKinds?.length || 1));
    snapshotEditsToCurrent();
    const allPages = [];
    for (let p = 1; p <= totalPages; p++) allPages.push(p);
    rebuildEntrySegmentsFromPageGroups(entry, [allPages], false);
    entry.activeSegIdx = 0;
    renderEntry(entry, false);
    refreshQueueUi();
    showBanner('Merged all ' + totalPages + ' pages into 1 single document.', 'ok');
  }

  function selectSegment(segIdx, scrollPreview = true) {
    const entry = currentEntry();
    if (!entry || !Array.isArray(entry.segments) || segIdx < 0 || segIdx >= entry.segments.length) return;
    snapshotEditsToCurrent();
    entry.activeSegIdx = segIdx;
    renderSegmentInspector(entry);
    updatePageBarsAndHighlights(entry);
    refreshQueueUi();
    if (scrollPreview) {
      const startPage = entry.segments[segIdx].pages[0] || 1;
      const frame = $('pagesContainer').querySelector('.page-frame[data-page="' + startPage + '"]');
      if (frame) frame.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    renderOverlays();
  }

  function updatePageBarsAndHighlights(entry) {
    const container = $('pagesContainer');
    const activeSeg = currentSegment(entry);
    const activePages = new Set(activeSeg ? activeSeg.pages : [1]);
    const totalPages = Math.max(1, entry.response?.numPages || (entry.response?.result?.pageKinds?.length || 1));

    container.querySelectorAll('.page-frame').forEach((frame) => {
      const pNum = Number(frame.dataset.page || 1);
      frame.classList.toggle('seg-active', entry.segments.length >= 2 && activePages.has(pNum));
      const segIdx = findSegmentIndexForPage(entry, pNum);
      const seg = entry.segments[segIdx];
      const isSegStart = seg && seg.pages[0] === pNum;
      const bar = frame.querySelector('.page-bar');
      if (!bar) return;

      const labelClass = seg?.edits?.docClass || seg?.detectedClass || (entry.response?.result?.pageKinds?.[pNum - 1] || '');
      const segPrefix = entry.segments.length >= 2 ? ('Doc #' + (segIdx + 1) + ' · ') : '';
      const kindBadge = labelClass
        ? '<span class="pill info" style="padding:1px 8px;font-size:10px;">' + esc(segPrefix + labelClass) + '</span>'
        : '';
      let actionBtn = '';
      if (totalPages >= 2 && pNum >= 2) {
        if (isSegStart) {
          actionBtn = '<button type="button" class="page-split-btn" data-action="merge" data-page="' + pNum + '">⤴ Merge prev</button>';
        } else {
          actionBtn = '<button type="button" class="page-split-btn" data-action="split" data-page="' + pNum + '">✂ Split here</button>';
        }
      }
      bar.innerHTML =
        '<span><strong>Page ' + pNum + '</strong> of ' + totalPages + '</span>' +
        '<span style="display:inline-flex;align-items:center;gap:6px;">' + kindBadge + actionBtn + '</span>';
    });
  }

  function buildPageFrameEl(pageNum, totalPages, pageKind, imgDataUrl) {
    const frame = document.createElement('div');
    frame.className = 'page-frame';
    frame.dataset.page = String(pageNum);
    const kindBadge = pageKind ? '<span class="pill info" style="padding:1px 8px;font-size:10px;">' + esc(pageKind) + '</span>' : '';
    frame.innerHTML =
      '<div class="page-bar"><span><strong>Page ' + pageNum + '</strong> of ' + totalPages + '</span>' + kindBadge + '</div>' +
      '<div class="canvas-box" style="width:100%;">' +
        (imgDataUrl
          ? '<img alt="Page ' + pageNum + ' preview" src="' + imgDataUrl + '" />'
          : '<div class="page-placeholder">Rendering page ' + pageNum + '…</div>') +
        '<div class="overlay-layer" data-page="' + pageNum + '"></div>' +
      '</div>';
    return frame;
  }

  async function renderScrollablePreview(entry) {
    clearActivePdfPreview();
    const token = activePreviewToken;
    const data = entry.response;
    const res = data.result || {};
    const container = $('pagesContainer');
    container.innerHTML = '';
    $('stageWrap').scrollTop = 0;

    const pageKinds = Array.isArray(res.pageKinds) ? res.pageKinds : [];
    const segClasses = (entry.segments || []).map((s) => s.edits?.docClass || s.detectedClass).filter(Boolean);
    const distinctKinds = Array.from(new Set((segClasses.length >= 2 ? segClasses : pageKinds).filter((k) => k && k !== 'unknown')));
    const mixedPill = $('mixedPacketPill');
    if ((entry.segments && entry.segments.length >= 2) || distinctKinds.length >= 2) {
      mixedPill.textContent = 'Packet (' + (entry.segments?.length || distinctKinds.length) + ' docs): ' + distinctKinds.join(' + ');
      mixedPill.style.display = 'inline-flex';
    } else {
      mixedPill.style.display = 'none';
    }

    if (!data.previewDataUrl) {
      $('emptyPreview').style.display = 'block';
      $('emptyPreview').textContent = 'Visual preview unavailable for this PDF (text & field extraction still succeeded).';
      container.style.display = 'none';
      $('pageCountPill').style.display = 'none';
      return;
    }

    $('emptyPreview').style.display = 'none';
    container.style.display = 'flex';

    const totalPages = Math.max(1, data.numPages || (res.pageKinds?.length || 1));
    const countPill = $('pageCountPill');
    countPill.textContent = totalPages + (totalPages === 1 ? ' page' : ' pages · scroll');
    countPill.style.display = 'inline-flex';

    if (!entry.renderedPages) entry.renderedPages = {};
    entry.renderedPages[1] = data.previewDataUrl;

    for (let p = 1; p <= totalPages; p++) {
      const frame = buildPageFrameEl(p, totalPages, pageKinds[p - 1] || '', entry.renderedPages[p] || '');
      container.appendChild(frame);
    }
    updatePageBarsAndHighlights(entry);
    applyPreviewZoom();
    renderOverlays();

    if (data.fileFormat === 'pdf' && totalPages > 1 && ensurePdfJsLoaded()) {
      try {
        const loadingTask = window.pdfjsLib.getDocument({
          data: entry.bytes.slice(),
          isEvalSupported: false,
          useSystemFonts: true,
          disableAutoFetch: true,
          disableStream: true,
        });
        const pdf = await loadingTask.promise;
        if (token !== activePreviewToken) {
          try { await pdf.destroy(); } catch { /* ignore */ }
          return;
        }
        activePdfDoc = pdf;

        const renderingSet = new Set();
        const renderOnePage = async (pNum) => {
          if (token !== activePreviewToken || entry.renderedPages[pNum] || renderingSet.has(pNum)) return;
          renderingSet.add(pNum);
          try {
            const rendered = await renderPdfPageCanvas(pdf, pNum, 130, false);
            if (token !== activePreviewToken) return;
            entry.renderedPages[pNum] = rendered.dataUrl;
            const frame = container.querySelector('.page-frame[data-page="' + pNum + '"]');
            if (frame) {
              const ph = frame.querySelector('.page-placeholder');
              if (ph) {
                const img = document.createElement('img');
                img.alt = 'Page ' + pNum + ' preview';
                img.src = rendered.dataUrl;
                ph.replaceWith(img);
              }
              renderPageOverlays(pNum, frame.querySelector('.overlay-layer'));
            }
          } catch (err) {
            console.warn('Render page ' + pNum + ' failed:', err);
          } finally {
            renderingSet.delete(pNum);
          }
        };

        if (typeof IntersectionObserver === 'function') {
          activePageObserver = new IntersectionObserver((items) => {
            for (const it of items) {
              if (!it.isIntersecting) continue;
              const pNum = Number(it.target.dataset.page || 0);
              if (pNum >= 2) renderOnePage(pNum);
            }
          }, { root: $('stageWrap'), rootMargin: '400px 0px' });
          container.querySelectorAll('.page-frame').forEach((f) => {
            if (Number(f.dataset.page) >= 2) activePageObserver.observe(f);
          });
        }

        const eagerCap = Math.min(totalPages, 12);
        for (let p = 2; p <= eagerCap; p++) {
          if (token !== activePreviewToken) break;
          if (!entry.renderedPages[p]) {
            await renderOnePage(p);
            await tick();
          }
        }
      } catch (e) {
        console.warn('Multi-page PDF scroll setup failed:', e);
      }
    }
  }

  function setMlTag(id, prob, overridden) {
    const el = $(id);
    if (typeof prob !== 'number') { el.textContent = ''; el.className = 'ml-tag'; return; }
    el.textContent = (overridden ? 'ML rescued · ' : 'ML ') + Math.round(prob * 100) + '%';
    el.className = 'ml-tag' + (overridden ? ' rescued' : '');
  }

  function renderSegmentInspector(entry) {
    const data = entry.response;
    const wholeRes = data.result || {};
    const seg = currentSegment(entry);
    if (!seg) return;
    const totalPages = Math.max(1, data.numPages || (wholeRes.pageKinds?.length || 1));
    const isMultiPage = totalPages >= 2;
    const isPacket = entry.segments.length >= 2;
    const segDoc = seg.docData || wholeRes;

    // Packet Segments Bar
    const bar = $('packetSegBar');
    if (isPacket || isMultiPage) {
      bar.classList.add('show');
      const segVerCount = entry.segments.filter((s) => s.verified).length;
      const segTag = formatSegTag(seg);
      $('packetSegTitle').textContent = isPacket
        ? ('Multi-Document / Multi-Receipt Split · ' + entry.segments.length + ' items (' + segVerCount + '/' + entry.segments.length + ' verified) — Editing #' + ((entry.activeSegIdx || 0) + 1) + ' (' + segTag + ')')
        : ('Multi-Page PDF (' + totalPages + ' pages) — Click "✂ Split here" on any page bar, "✂ Crop Receipt" for multiple receipts on 1 page, or "Split Every Page"');
      $('splitAllPagesBtn').style.display = isMultiPage ? 'inline-block' : 'none';
      $('mergeAllPagesBtn').style.display = isPacket ? 'inline-block' : 'none';
      $('packetSegPills').innerHTML = entry.segments.map((s, idx) => {
        const icon = s.verified ? (isSegmentModified(s) ? '✎ ' : '✓ ') : '';
        const cls = s.edits?.docClass || s.detectedClass || '?';
        const stateCls = idx === (entry.activeSegIdx || 0)
          ? ' active'
          : (s.verified ? (isSegmentModified(s) ? ' corrected' : ' verified') : '');
        return '<button type="button" class="seg-pill' + stateCls + '" data-seg="' + idx + '">' +
          icon + (idx + 1) + '. ' + esc(formatSegTag(s)) + ' · ' + esc(cls) +
        '</button>';
      }).join('');
    } else {
      bar.classList.remove('show');
    }

    const ml = segDoc.ml || (!isPacket ? wholeRes.ml : null) || null;
    const detCls = seg.detectedClass;
    const segTag = formatSegTag(seg);
    $('detectedClass').textContent = isPacket ? (detCls + '  (' + segTag + ')') : detCls;
    $('detectedMeta').textContent =
      'Source: ' + (wholeRes.source || data.stage) +
      ' · Confidence: ' + (segDoc.kindConf || wholeRes.kindConf || '—') +
      ' · Pages: ' + (isPacket ? (segTag + ' of ' + totalPages) : totalPages) +
      (segDoc.form?.no ? ' · Form: ' + segDoc.form.no : '');
    $('detectedProb').textContent = ml ? Math.round(ml.prob * 100) + '%' : '—';
    $('detectedOverride').textContent = ml?.override ? 'ML rescued class' : (ml ? 'ML top: ' + ml.kind : 'Rule-based');

    const sp = $('sourcePill');
    sp.textContent = data.stage === 'ocr' ? 'ScanOcrV3 WASM' : 'FastNativeV3';
    sp.className = 'pill ' + (data.stage === 'ocr' ? 'info' : 'ok');

    const pb = $('probBars');
    if (ml && ml.probs) {
      const entries = Object.entries(ml.probs).sort((a, b) => b[1] - a[1]);
      pb.innerHTML = entries.slice(0, 6).map(([cls, p], idx) =>
        '<div class="prob-row ' + (idx === 0 ? 'top' : '') + '">' +
          '<span>' + esc(cls) + '</span>' +
          '<div class="prob-track"><div class="prob-fill" style="width:' + Math.max(1, Math.round(p * 100)) + '%"></div></div>' +
          '<span style="text-align:right;">' + (p * 100).toFixed(1) + '%</span>' +
        '</div>'
      ).join('');
    } else {
      pb.innerHTML = '';
    }

    const ed = seg.edits || seg.autoFields;
    $('editClass').value = ed.docClass || '';
    $('editVendor').value = ed.vendor || '';
    $('editTotal').value = ed.total || '';
    $('editTax').value = ed.tax || '';
    $('editDocNo').value = ed.docNo || '';
    $('editDate').value = ed.docDate || '';
    $('editNotes').value = ed.notes || '';
    updateFieldDiffIndicators();

    const mf = (!isPacket ? wholeRes.mlFields : null) || {};
    const ov = new Set(Array.isArray(mf.overrides) ? mf.overrides : []);
    setMlTag('tagVendor', mf.vendorProb, ov.has('vendor'));
    setMlTag('tagTotal', mf.totalProb, ov.has('total'));
    setMlTag('tagTax', mf.taxProb, ov.has('tax'));
    setMlTag('tagDocNo', mf.docNoProb, ov.has('docNo'));
    setMlTag('tagDate', mf.docDateProb, ov.has('docDate'));

    const spec = [];
    if (seg.cropPngB64) {
      spec.push('<div class="kv-section"><h4>Cropped Receipt Region (' + esc(formatSegTag(seg)) + ')</h4>' +
        '<img class="receipt-crop-thumb" src="data:image/png;base64,' + esc(seg.cropPngB64) + '" alt="Cropped receipt" />' +
      '</div>');
    }
    if (segDoc.form && segDoc.form.data) {
      const entries = Object.entries(segDoc.form.data).filter(([, v]) => v !== '' && v !== null && v !== undefined);
      if (entries.length > 0) {
        spec.push('<div class="kv-section"><h4>Form Extraction — ' + esc(segDoc.form.no || 'Form') + '</h4><div class="kv-grid">' +
          entries.map(([k, v]) => '<div><div class="kv-k">' + esc(k) + '</div><div class="kv-v">' + esc(v) + '</div></div>').join('') +
        '</div></div>');
      }
    }
    if (segDoc.fuelReceipt) {
      const fr = segDoc.fuelReceipt;
      const pairs = [
        ['Station', fr.station], ['Date', fr.date], ['Total', fr.total],
        ['Litres', fr.litres], ['Price/L', fr.price], ['HST', fr.hst],
        ['Card Last 4', fr.card4], ['Trans #', fr.trans],
      ].filter(([, v]) => v !== '' && v !== null && v !== undefined);
      if (pairs.length > 0) {
        spec.push('<div class="kv-section"><h4>Fuel Receipt Details</h4><div class="kv-grid">' +
          pairs.map(([k, v]) => '<div><div class="kv-k">' + esc(k) + '</div><div class="kv-v">' + esc(v) + '</div></div>').join('') +
        '</div></div>');
      }
    }
    if (segDoc.ariInvoice) {
      const ai = segDoc.ariInvoice;
      const pairs = [
        ['Invoice No', ai.invoiceNo], ['Month', ai.month], ['Client', ai.client], ['Subdiv', ai.subdiv],
        ['Before Tax', ai.beforeTax], ['Taxes', ai.taxes], ['Total', ai.total], ['Vehicles', ai.vehicles],
      ].filter(([, v]) => v !== '' && v !== null && v !== undefined);
      spec.push('<div class="kv-section"><h4>ARI / Holman Invoice</h4><div class="kv-grid">' +
        pairs.map(([k, v]) => '<div><div class="kv-k">' + esc(k) + '</div><div class="kv-v">' + esc(v) + '</div></div>').join('') +
      '</div></div>');
    }
    if (segDoc.ariSheet) {
      const sh = segDoc.ariSheet;
      spec.push('<div class="kv-section"><h4>ARI Activity Sheet (' + (sh.count ?? 0) + ' rows)</h4><div class="kv-grid">' +
        '<div><div class="kv-k">Month</div><div class="kv-v">' + esc(sh.month || '—') + '</div></div>' +
        '<div><div class="kv-k">Gross</div><div class="kv-v">' + esc(sh.gross ?? '—') + '</div></div>' +
        '<div><div class="kv-k">Billed</div><div class="kv-v">' + esc(sh.billed ?? '—') + '</div></div>' +
        '<div><div class="kv-k">Litres</div><div class="kv-v">' + esc(sh.litres ?? '—') + '</div></div>' +
      '</div></div>');
    }
    if (!isPacket && Array.isArray(wholeRes.reviewCrops) && wholeRes.reviewCrops.length > 0) {
      spec.push('<div class="kv-section"><h4>Low-Confidence / Handwritten Cells Needing Review</h4><div class="crop-grid">' +
        wholeRes.reviewCrops.map((c) =>
          '<div class="crop-card">' +
            (c.cropPngB64 ? '<img src="data:image/png;base64,' + esc(c.cropPngB64) + '" alt="' + esc(c.field) + '" />' : '') +
            '<div class="kv-k">' + esc(c.field) + ' (conf ' + esc(c.conf) + '%)</div>' +
            '<div class="kv-v">' + esc(c.value || '(blank)') + '</div>' +
          '</div>'
        ).join('') +
      '</div></div>');
    }
    $('specializedWrap').innerHTML = spec.join('');

    const checksHtml = [];
    const warns = wholeRes.warnings;
    if (!isPacket && Array.isArray(warns) && warns.length > 0) {
      checksHtml.push('<div style="margin-bottom:10px;"><strong>Warnings:</strong> ' + warns.map((w) => '<span class="pill warn" style="margin-left:4px;">' + esc(w) + '</span>').join('') + '</div>');
    }
    const checks = Array.isArray(segDoc.checks) ? segDoc.checks : wholeRes.checks;
    if (Array.isArray(checks) && checks.length > 0) {
      checksHtml.push('<table><thead><tr><th>Check</th><th>Status</th><th>Detail</th></tr></thead><tbody>' +
        checks.map((c) => '<tr><td>' + esc(c.id) + '</td><td><span class="pill ' + (c.ok ? 'ok' : 'warn') + '">' + (c.ok ? 'OK' : esc(c.severity)) + '</span></td><td>' + esc(c.message) + '</td></tr>').join('') +
      '</tbody></table>');
    }
    const items = Array.isArray(segDoc.items) ? segDoc.items : (!isPacket ? wholeRes.items : []);
    if (Array.isArray(items) && items.length > 0) {
      checksHtml.push('<h4 style="margin:14px 0 6px;font-size:12px;color:var(--muted);">LINE ITEMS (' + items.length + ')</h4><table><thead><tr><th>Qty</th><th>Description</th><th>Unit</th><th>Amount</th></tr></thead><tbody>' +
        items.map((it) => '<tr><td>' + esc(it.qty ?? '') + '</td><td>' + esc(it.desc || it.description || '') + '</td><td>' + esc(it.unitPrice ?? '') + '</td><td>' + esc(it.amount ?? it.total ?? '') + '</td></tr>').join('') +
      '</tbody></table>');
    }
    $('tab-checks').innerHTML = checksHtml.length > 0 ? checksHtml.join('') : '<div class="empty-state">No warnings or line items.</div>';

    const segGraph = getSegmentGraph(entry, seg);
    const spansText = (wholeRes.debugLayout?.spans || []).map((s) => s.text).join(' ');
    $('textPre').textContent = (segGraph && segGraph.fullText) || segDoc.text || wholeRes.text || wholeRes.preview || spansText || '(Text omitted in envelope)';
    $('jsonPre').textContent = JSON.stringify(isPacket ? segDoc : wholeRes, null, 2);
  }

  function renderEntry(entry, rebuildPreview = true) {
    const data = entry.response;
    const res = data.result || {};
    $('previewTitle').textContent = data.fileName + ' (' + data.fileFormat.toUpperCase() + ', ' + (data.sizeBytes / 1024).toFixed(1) + ' KB)';

    if (rebuildPreview) {
      renderScrollablePreview(entry);
    } else {
      updatePageBarsAndHighlights(entry);
      const segClasses = (entry.segments || []).map((s) => s.edits?.docClass || s.detectedClass).filter(Boolean);
      const distinctKinds = Array.from(new Set(segClasses.filter((k) => k && k !== 'unknown')));
      const mixedPill = $('mixedPacketPill');
      if (entry.segments.length >= 2) {
        mixedPill.textContent = 'Packet (' + entry.segments.length + ' docs): ' + distinctKinds.join(' + ');
        mixedPill.style.display = 'inline-flex';
      } else {
        mixedPill.style.display = 'none';
      }
    }

    const ms = res.ms || {};
    const vis = res.vision || null;
    const visSummary = vis
      ? ' · grid -' + ((vis.removedHLines || 0) + (vis.removedVLines || 0)) + (vis.colorInkPx ? ' · pen ' + vis.colorInkPx + 'px' : '') + (vis.reocrCells ? ' · re-OCR ' + vis.reocrCells : '') + (vis.digitMlpCells ? ' · digitMLP ' + vis.digitMlpCells : '')
      : '';
    const rotDeg = res.debugLayout?.pages?.[0]?.rotate || 0;
    const stageDesc = data.stage === 'ocr'
      ? 'FastNativeV3 (' + data.timings.nativeMs + 'ms → needs_ocr) → ScanOcrV3 WASM (' + data.timings.ocrMs + 'ms · vision ' + (ms.vision ?? 0) + 'ms · ocr ' + (ms.ocr ?? 0) + 'ms' + (rotDeg ? ' · auto-rot ' + rotDeg + '°' : '') + visSummary + ')'
      : 'FastNativeV3 native (' + data.timings.nativeMs + 'ms · zero OCR needed)';
    $('timingBar').innerHTML = '<span><strong>Path:</strong> ' + esc(stageDesc) + '</span><span><strong>Total:</strong> ' + data.timings.totalMs + 'ms</span><span><strong>Chars:</strong> ' + (res.chars ?? 0) + '</span>';

    renderSegmentInspector(entry);
  }

  async function analyzeQueueEntry(idx, forceRerun = false) {
    const entry = state.queue[idx];
    if (!entry) return;
    if (entry.analyzed && !forceRerun) {
      renderEntry(entry);
      refreshQueueUi();
      return;
    }
    showBanner('Analyzing [' + (idx + 1) + '/' + state.queue.length + '] "' + entry.fileName + '" locally in browser…');
    await tick();
    try {
      const data = await analyzeFileBytes(entry.bytes, {
        fileName: entry.fileName,
        sha256: entry.sha256,
        profile: $('profileSel').value,
        lang: $('langSel').value,
        forceOcr: $('forceOcrChk').checked,
      });
      if (data.error) {
        showBanner('Error on ' + entry.fileName + ': ' + data.error, 'err');
        return;
      }
      const res = data.result || {};
      const totalPages = Math.max(1, data.numPages || (res.pageKinds?.length || 1));
      entry.response = data;
      entry.graph = data.graph || null;
      entry.analyzed = true;
      entry.activeSegIdx = 0;

      // Initialize segments from engine packet segmentation (if mixed/multi-doc PDF) or 1 full-file segment
      if (res.isPacket && Array.isArray(res.documents) && res.documents.length >= 2) {
        entry.segments = res.documents.map((doc) => buildSegmentObjFromDoc(doc, doc.pages || [1]));
      } else {
        const allPages = [];
        for (let p = 1; p <= totalPages; p++) allPages.push(p);
        entry.segments = [buildSegmentObjFromDoc(res, allPages)];
      }

      // Restore any previously verified labels/splits for this exact file SHA-256
      const saved = state.savedBySha[entry.sha256];
      if (saved) {
        if (Array.isArray(saved.segments) && saved.segments.length > 0) {
          const groups = saved.segments.map((s) => Array.isArray(s.pages) && s.pages.length ? s.pages : [1]);
          rebuildEntrySegmentsFromPageGroups(entry, groups, false);
          for (let i = 0; i < Math.min(entry.segments.length, saved.segments.length); i++) {
            const ss = saved.segments[i];
            const seg = entry.segments[i];
            seg.edits = {
              docClass: ss.docClass || seg.autoFields.docClass,
              vendor: ss.vendor ?? seg.autoFields.vendor,
              total: ss.total !== null && ss.total !== undefined ? String(ss.total) : seg.autoFields.total,
              tax: ss.tax !== null && ss.tax !== undefined ? String(ss.tax) : seg.autoFields.tax,
              docNo: ss.docNo ?? seg.autoFields.docNo,
              docDate: ss.docDate ?? seg.autoFields.docDate,
              notes: ss.notes || '',
            };
            seg.verified = Boolean(ss.verified);
            seg.verifiedAt = ss.savedAt || new Date().toISOString();
          }
        } else if (saved.docClass && entry.segments.length === 1) {
          const seg = entry.segments[0];
          seg.edits = {
            docClass: saved.docClass || seg.autoFields.docClass,
            vendor: saved.vendor ?? seg.autoFields.vendor,
            total: saved.total !== null && saved.total !== undefined ? String(saved.total) : seg.autoFields.total,
            tax: saved.tax !== null && saved.tax !== undefined ? String(saved.tax) : seg.autoFields.tax,
            docNo: saved.docNo ?? seg.autoFields.docNo,
            docDate: saved.docDate ?? seg.autoFields.docDate,
            notes: saved.notes || '',
          };
          seg.verified = true;
          seg.verifiedAt = saved.savedAt || new Date().toISOString();
        }
      }
      entry.verified = isEntryFullyVerified(entry);

      hideBanner();
      if (state.currentIdx === idx) renderEntry(entry, true);
      refreshQueueUi();
    } catch (e) {
      showBanner('Analysis failed: ' + (e && e.message ? e.message : String(e)), 'err');
    }
  }

  async function selectQueueIndex(idx) {
    if (idx < 0 || idx >= state.queue.length) return;
    snapshotEditsToCurrent();
    state.currentIdx = idx;
    refreshQueueUi();
    await analyzeQueueEntry(idx, false);
  }

  async function processSingleBuffer(fileName, bytes, replaceIdx = -1) {
    const cleanName = sanitizeFileName(fileName);
    const sha256 = sha256Hex(bytes);
    const entry = {
      fileName: cleanName,
      bytes,
      sha256,
      analyzed: false,
      response: null,
      graph: null,
      detectedClass: '',
      autoFields: null,
      edits: null,
      verified: false,
      verifiedAt: null,
    };
    if (replaceIdx >= 0 && replaceIdx < state.queue.length) {
      state.queue[replaceIdx] = entry;
      state.currentIdx = replaceIdx;
    } else {
      state.queue.push(entry);
      state.currentIdx = state.queue.length - 1;
    }
    refreshQueueUi();
    await analyzeQueueEntry(state.currentIdx, true);
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /\.(pdf|png|jpe?g)$/i.test(f.name));
    if (files.length === 0) {
      showBanner('No supported PDF, PNG, or JPEG files found in selection.', 'err');
      return;
    }
    const existingShas = new Set(state.queue.map((e) => e.sha256));
    let added = 0;
    let firstNewIdx = -1;
    for (const f of files) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (detectFormat(bytes) === 'unknown') continue;
      const sha256 = sha256Hex(bytes);
      if (existingShas.has(sha256)) continue;
      existingShas.add(sha256);
      const idx = state.queue.length;
      if (firstNewIdx < 0) firstNewIdx = idx;
      state.queue.push({
        fileName: sanitizeFileName(f.name),
        bytes,
        sha256,
        analyzed: false,
        response: null,
        graph: null,
        detectedClass: '',
        autoFields: null,
        edits: null,
        verified: false,
        verifiedAt: null,
      });
      added++;
    }
    if (added === 0) {
      showBanner('All selected files are already in the review queue.', 'ok');
      return;
    }
    refreshQueueUi();
    await selectQueueIndex(firstNewIdx);
    if (added > 1) {
      showBanner('Added ' + added + ' files to review queue. Review Doc #1 now, then click ✓ Confirm & Next (Ctrl+Enter) — or click Analyze All Pending.', 'ok');
    }
  }

  async function confirmCurrentAndNext() {
    const entry = currentEntry();
    const seg = currentSegment(entry);
    if (!entry || !entry.analyzed || !seg) return;
    snapshotEditsToCurrent();
    const docClass = String(seg.edits?.docClass || '').trim();
    if (!ALLOWED_CLASSES.includes(docClass)) {
      showBanner('Please select a valid Verified Category before confirming.', 'err');
      $('editClass').focus();
      return;
    }
    seg.verified = true;
    seg.verifiedAt = new Date().toISOString();
    entry.verified = isEntryFullyVerified(entry);
    entry.verifiedAt = seg.verifiedAt;

    persistSavedLabel(entry.sha256, {
      segments: entry.segments.map((s) => ({
        pages: s.pages,
        docClass: s.edits?.docClass || '',
        vendor: s.edits?.vendor || '',
        total: s.edits?.total === '' || s.edits?.total === undefined ? null : Number(s.edits.total),
        tax: s.edits?.tax === '' || s.edits?.tax === undefined ? null : Number(s.edits.tax),
        docNo: s.edits?.docNo || '',
        docDate: s.edits?.docDate || '',
        notes: s.edits?.notes || '',
        verified: Boolean(s.verified),
        savedAt: s.verifiedAt || null,
      })),
      savedAt: seg.verifiedAt,
    });

    // If this PDF has another unverified segment, jump to it next
    if (entry.segments.length >= 2) {
      let nextSeg = -1;
      for (let i = (entry.activeSegIdx || 0) + 1; i < entry.segments.length; i++) {
        if (!entry.segments[i].verified) { nextSeg = i; break; }
      }
      if (nextSeg < 0) {
        for (let i = 0; i < (entry.activeSegIdx || 0); i++) {
          if (!entry.segments[i].verified) { nextSeg = i; break; }
        }
      }
      if (nextSeg >= 0) {
        selectSegment(nextSeg, true);
        return;
      }
    }

    renderSegmentInspector(entry);
    updatePageBarsAndHighlights(entry);
    refreshQueueUi();

    // Otherwise jump to next unverified file in the queue
    let nextIdx = -1;
    for (let i = state.currentIdx + 1; i < state.queue.length; i++) {
      if (!isEntryFullyVerified(state.queue[i])) { nextIdx = i; break; }
    }
    if (nextIdx < 0) {
      for (let i = 0; i < state.currentIdx; i++) {
        if (!isEntryFullyVerified(state.queue[i])) { nextIdx = i; break; }
      }
    }
    if (nextIdx >= 0) {
      await selectQueueIndex(nextIdx);
    } else {
      const vc = state.queue.reduce((acc, e) => acc + (e.segments ? e.segments.filter((s) => s.verified).length : 0), 0);
      showBanner('All ' + vc + ' document(s) in the queue are verified! Click "Export Training Pack (.json)" or "Export Full Pack (.zip)" to save for retraining.', 'ok');
    }
  }

  async function analyzeAllPending() {
    $('analyzeAllBtn').disabled = true;
    const total = state.queue.length;
    for (let i = 0; i < total; i++) {
      if (state.queue[i].analyzed) continue;
      await analyzeQueueEntry(i, false);
    }
    if (state.currentIdx >= 0 && state.queue[state.currentIdx]?.analyzed) {
      renderEntry(state.queue[state.currentIdx], true);
    }
    refreshQueueUi();
    showBanner('Finished analyzing all ' + total + ' queued file(s). Ready to verify & export.', 'ok');
  }

  function buildVerifiedSegmentRecord(entry, seg, redactPii) {
    const ed = seg.edits || seg.autoFields || {};
    const d = entry.response;
    const res = d?.result || {};
    const isPacketSeg = entry.segments.length >= 2;
    const verifiedClass = String(ed.docClass || '').trim();
    const gold = {
      vendor: String(ed.vendor || '').trim() || null,
      total: ed.total === '' || ed.total === null || ed.total === undefined ? null : Number(ed.total),
      tax: ed.tax === '' || ed.tax === null || ed.tax === undefined ? null : Number(ed.tax),
      docNo: String(ed.docNo || '').trim() || null,
      docDate: String(ed.docDate || '').trim() || null,
    };

    const segGraph = getSegmentGraph(entry, seg);
    const segStruct = segGraph
      ? ENGINE.extractMlStructFeatures(segGraph).map((v) => Math.round(v * 10000) / 10000)
      : (d.struct || null);
    const rawText = (segGraph && segGraph.fullText) || seg.docData?.text || res.text || res.preview || (res.debugLayout?.spans || []).map((s) => s.text).join(' ');
    const text = redactPii ? redactObviousPii(rawText) : rawText;

    const partTag = seg.part ? ('-r' + seg.part) : '';
    const pTag = isPacketSeg ? ('-p' + seg.pageRange + partTag) : '';
    const docId = 'dwan-' + verifiedClass + '-' + entry.sha256.slice(0, 12) + pTag;
    const segmentKey = isPacketSeg ? (entry.sha256 + '#p' + seg.pageRange + partTag) : entry.sha256;
    const spatialExamples = computeSpatialExamples(segGraph, verifiedClass, gold, docId);
    const relFile = isPacketSeg
      ? ('packets/' + entry.sha256.slice(0, 12) + '-' + entry.fileName)
      : (verifiedClass + '/' + entry.sha256.slice(0, 12) + '-' + entry.fileName);

    return {
      id: docId,
      sha256: entry.sha256,
      segmentKey,
      isPacketSegment: isPacketSeg,
      pages: seg.pages,
      pageRange: isPacketSeg ? seg.pageRange : '',
      part: seg.part || undefined,
      box: seg.box || undefined,
      fileName: entry.fileName,
      relFile,
      fileFormat: d.fileFormat,
      stage: d.stage,
      detectedClass: seg.detectedClass,
      verifiedClass,
      wasMiscategorized: Boolean(seg.detectedClass && verifiedClass !== seg.detectedClass),
      gold,
      notes: String(ed.notes || '').trim(),
      struct: segStruct,
      text,
      spatialExamples,
      verifiedAt: seg.verifiedAt || new Date().toISOString(),
    };
  }

  function buildTrainingPackPayload() {
    snapshotEditsToCurrent();
    const redactPii = $('redactPiiChk').checked;
    const docs = [];
    for (const e of state.queue) {
      if (!e.analyzed || !Array.isArray(e.segments)) continue;
      for (const s of e.segments) {
        if (!s.verified) continue;
        docs.push(buildVerifiedSegmentRecord(e, s, redactPii));
      }
    }
    const byClass = {};
    let miscategorizedCount = 0;
    for (const d of docs) {
      byClass[d.verifiedClass] = (byClass[d.verifiedClass] || 0) + 1;
      if (d.wasMiscategorized) miscategorizedCount++;
    }
    return {
      schema: 'g4xg8-dwan-pack-v1',
      exportedAt: new Date().toISOString(),
      modelVersion: META.docModelVersion || 'unknown',
      fieldModelVersion: META.fieldModelVersion || 'unknown',
      piiRedacted: redactPii,
      summary: {
        totalVerified: docs.length,
        miscategorizedCount,
        byClass,
      },
      documents: docs,
    };
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 150);
  }

  function exportTrainingPackJson() {
    const pack = buildTrainingPackPayload();
    if (pack.documents.length === 0) {
      showBanner('Confirm at least one document (✓ Confirm & Next) before exporting.', 'err');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const name = 'g4xg8-dwan-training-pack-' + stamp + '.json';
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json;charset=utf-8' });
    triggerDownload(blob, name);
    showBanner('Exported ' + name + ' (' + pack.documents.length + ' verified doc/segment(s), ' + pack.summary.miscategorizedCount + ' miscategorized, zero raw PDFs).', 'ok');
  }

  function exportTrainingPackZip() {
    const pack = buildTrainingPackPayload();
    if (pack.documents.length === 0) {
      showBanner('Confirm at least one document (✓ Confirm & Next) before exporting.', 'err');
      return;
    }
    const entryBySha = new Map(state.queue.filter((e) => e.analyzed).map((e) => [e.sha256, e]));
    const fieldLabels = {
      documents: pack.documents.map((d) => ({
        id: d.id,
        file: d.relFile,
        kind: d.verifiedClass,
        sha256: d.sha256,
        segmentKey: d.segmentKey,
        pageRange: d.pageRange,
        gold: d.gold,
        notes: d.notes,
        verifiedAt: d.verifiedAt,
      })),
    };
    const zipEntries = [
      { name: 'dwan-training-pack.json', bytes: JSON.stringify(pack, null, 2) },
      { name: 'field-labels.json', bytes: JSON.stringify(fieldLabels, null, 2) },
    ];
    const addedRelFiles = new Set();
    for (const d of pack.documents) {
      const entry = entryBySha.get(d.sha256);
      if (entry && entry.bytes && !addedRelFiles.has(d.relFile)) {
        addedRelFiles.add(d.relFile);
        zipEntries.push({ name: d.relFile, bytes: entry.bytes });
      }
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const name = 'g4xg8-dwan-full-pack-' + stamp + '.zip';
    const zipBlob = buildZipBlob(zipEntries);
    triggerDownload(zipBlob, name);
    showBanner('Exported ' + name + ' (' + pack.documents.length + ' verified doc/segment(s) + labels + spatial features).', 'ok');
  }

  async function copyCurrentJson() {
    const entry = currentEntry();
    const seg = currentSegment(entry);
    if (!entry || !entry.analyzed || !seg) return;
    snapshotEditsToCurrent();
    const rec = buildVerifiedSegmentRecord(entry, seg, $('redactPiiChk').checked);
    const text = JSON.stringify({ verified: rec, extraction: entry.segments.length >= 2 ? seg.docData : entry.response.result }, null, 2);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('fallback');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    showBanner('Copied verified record & extraction JSON to clipboard.', 'ok');
  }

  function csvCell(v) {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportSessionCsv() {
    snapshotEditsToCurrent();
    const analyzed = state.queue.filter((e) => e.analyzed);
    if (analyzed.length === 0) return;
    const headers = [
      'fileName', 'pageRange', 'verified', 'miscategorized', 'stage', 'detectedClass', 'verifiedClass',
      'mlConfidence', 'vendor', 'docNo', 'docDate', 'total', 'tax', 'formNo', 'notes', 'sha256',
    ];
    const rows = [headers.map(csvCell).join(',')];
    for (const h of analyzed) {
      const segs = Array.isArray(h.segments) && h.segments.length > 0 ? h.segments : [];
      for (const s of segs) {
        const res = s.docData || h.response?.result || {};
        const ed = s.edits || s.autoFields || {};
        rows.push([
          h.fileName,
          s.pageRange || '1',
          s.verified ? 'YES' : 'NO',
          isSegmentMiscategorized(s) ? 'YES' : 'NO',
          h.response?.stage || '',
          s.detectedClass || '',
          ed.docClass || '',
          res.ml?.prob != null ? (res.ml.prob * 100).toFixed(1) + '%' : '',
          ed.vendor ?? '',
          ed.docNo ?? '',
          ed.docDate ?? '',
          ed.total ?? '',
          ed.tax ?? '',
          res.form?.no || '',
          ed.notes || '',
          h.sha256 || '',
        ].map(csvCell).join(','));
      }
    }
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerDownload(blob, 'g4xg8-reviewed-' + stamp + '.csv');
    showBanner('Exported ' + (rows.length - 1) + ' document/segment row(s) to CSV (UTF-8 Excel-ready).', 'ok');
  }

  let cropMode = false;
  function setCropMode(on) {
    cropMode = Boolean(on);
    $('cropReceiptBtn').classList.toggle('active-mode', cropMode);
    $('pagesContainer').classList.toggle('crop-mode', cropMode);
    if (cropMode) {
      showBanner('Crop Receipt mode ON — drag a rectangle over any individual receipt on the page to split & extract it (Esc to exit).', 'ok');
    } else {
      hideBanner();
    }
  }

  function cropImageRegionToPngB64(imgEl, boxNorm) {
    if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return '';
    const nw = imgEl.naturalWidth;
    const nh = imgEl.naturalHeight;
    const sx = Math.max(0, Math.floor(boxNorm[0] * nw));
    const sy = Math.max(0, Math.floor(boxNorm[1] * nh));
    const sw = Math.max(8, Math.min(nw - sx, Math.ceil((boxNorm[2] - boxNorm[0]) * nw)));
    const sh = Math.max(8, Math.min(nh - sy, Math.ceil((boxNorm[3] - boxNorm[1]) * nh)));
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, sw, sh);
    const dataUrl = c.toDataURL('image/png');
    return dataUrl.startsWith('data:image/png;base64,') ? dataUrl.slice('data:image/png;base64,'.length) : '';
  }

  async function addManualReceiptCrop(pageNum, boxNorm) {
    const entry = currentEntry();
    if (!entry || !entry.analyzed) return;
    snapshotEditsToCurrent();
    const lang = $('langSel').value || 'bilingual';
    const frame = $('pagesContainer').querySelector('.page-frame[data-page="' + pageNum + '"]');
    const imgEl = frame ? frame.querySelector('.canvas-box img') : null;
    const cropPngB64 = cropImageRegionToPngB64(imgEl, boxNorm);

    let docData = null;
    let customGraph = null;
    const graphPage = entry.graph?.pages?.find((p) => p.page === pageNum);
    if (graphPage && graphPage.method !== 'ocr' && Array.isArray(graphPage.spans) && graphPage.spans.length > 0) {
      const sliced = ENGINE.extractRegionSlice(entry.graph, pageNum, boxNorm, 'auto', lang);
      if (sliced && sliced.spanCount >= 4) {
        docData = sliced.doc;
        customGraph = sliced.graph;
      }
    }
    if (!docData && cropPngB64 && META.hasOcrEngine) {
      showBanner('Running offline ScanOcrV3 WASM on cropped receipt region (Page ' + pageNum + ')…');
      await tick();
      try {
        ENGINE.clearLastGraph();
        const v3Name = 'V3~' + JSON.stringify({ profile: 'auto', lang, returnCrops: false }) + '~crop-p' + pageNum + '.png';
        const rawOcr = await ENGINE.runScanMain(
          {},
          'auto',
          v3Name,
          cropPngB64,
          ASSETS.engineJs || '',
          ASSETS.engineWasm || '',
          ASSETS.langEng || '',
          ASSETS.langFra || '',
          1,
        );
        docData = JSON.parse(rawOcr);
        customGraph = ENGINE.getLastGraph();
      } catch (err) {
        showBanner('Crop OCR failed: ' + String(err), 'err');
        return;
      }
    }
    if (!docData) {
      showBanner('Could not extract text from that cropped region.', 'err');
      return;
    }
    docData.pages = [pageNum];
    docData.pageRange = String(pageNum);
    docData.box = boxNorm;
    if (cropPngB64) docData.cropPngB64 = cropPngB64;

    // Replace unboxed single-page whole-page placeholder on that page, or append alongside existing crops
    const unboxedIdx = entry.segments.findIndex(
      (s) => s.pages.length === 1 && s.pages[0] === pageNum && !s.box && !s.verified,
    );
    const newSeg = buildSegmentObjFromDoc(docData, [pageNum]);
    newSeg.box = boxNorm.slice();
    newSeg.cropPngB64 = cropPngB64;
    newSeg.customGraph = customGraph;
    if (unboxedIdx >= 0) {
      entry.segments.splice(unboxedIdx, 1, newSeg);
      entry.activeSegIdx = unboxedIdx;
    } else {
      entry.segments.push(newSeg);
      entry.activeSegIdx = entry.segments.length - 1;
    }

    // Renumber same-page receipt parts cleanly
    const samePageSegs = entry.segments.filter((s) => s.pages.length === 1 && s.pages[0] === pageNum && s.box);
    samePageSegs.forEach((s, idx) => {
      s.part = idx + 1;
      s.parts = samePageSegs.length;
    });
    entry.verified = isEntryFullyVerified(entry);
    renderEntry(entry, false);
    renderOverlays();
    refreshQueueUi();
    showBanner('Cropped receipt #' + newSeg.part + ' on Page ' + pageNum + ' → ' + newSeg.detectedClass + (newSeg.autoFields.total ? (' ($' + newSeg.autoFields.total + ')') : '') + '. Drag another receipt or click "✂ Crop Receipt" to finish.', 'ok');
  }

  // Expose helper hook for automated testing / scripting
  window.__G4xG8_LAB__ = {
    analyzeFileBytes,
    processSingleBuffer,
    confirmCurrentAndNext,
    selectSegment,
    splitAtPage,
    mergePageWithPrev,
    splitEveryPage,
    mergeAllPages,
    addManualReceiptCrop,
    buildTrainingPackPayload,
    buildZipBlob,
    getState: () => ({
      currentIdx: state.currentIdx,
      count: state.queue.length,
      activeSegIdx: currentEntry()?.activeSegIdx || 0,
      segmentCount: currentEntry()?.segments?.length || 0,
      verifiedCount: state.queue.reduce((acc, e) => acc + (e.segments ? e.segments.filter((s) => s.verified).length : 0), 0),
      current: currentEntry()?.response || null,
    }),
  };

  // Wire UI events
  $('pickBtn').onclick = (e) => { e.stopPropagation(); $('fileInput').click(); };
  $('pickFolderBtn').onclick = (e) => { e.stopPropagation(); $('folderInput').click(); };
  $('dropzone').onclick = () => $('fileInput').click();
  $('fileInput').onchange = (e) => { handleFiles(e.target.files); e.target.value = ''; };
  $('folderInput').onchange = (e) => { handleFiles(e.target.files); e.target.value = ''; };

  $('dropzone').addEventListener('dragover', (e) => { e.preventDefault(); $('dropzone').classList.add('dragover'); });
  $('dropzone').addEventListener('dragleave', () => $('dropzone').classList.remove('dragover'));
  $('dropzone').addEventListener('drop', (e) => {
    e.preventDefault();
    $('dropzone').classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
  });

  $('showFieldsChk').onchange = renderOverlays;
  $('showSpansChk').onchange = renderOverlays;
  $('zoomOutBtn').onclick = () => { previewZoom = Math.max(50, previewZoom - 25); applyPreviewZoom(); };
  $('zoomFitBtn').onclick = () => { previewZoom = 100; applyPreviewZoom(); };
  $('zoomInBtn').onclick = () => { previewZoom = Math.min(250, previewZoom + 25); applyPreviewZoom(); };
  $('cropReceiptBtn').onclick = () => setCropMode(!cropMode);

  ['editClass', 'editVendor', 'editTotal', 'editTax', 'editDocNo', 'editDate', 'editNotes'].forEach((id) => {
    $(id).addEventListener('input', () => {
      snapshotEditsToCurrent();
      refreshQueueUi();
    });
    $(id).addEventListener('change', () => {
      snapshotEditsToCurrent();
      refreshQueueUi();
    });
  });

  $('historySel').onchange = () => {
    const idx = Number($('historySel').value);
    if (Number.isInteger(idx) && idx >= 0 && idx < state.queue.length) selectQueueIndex(idx);
  };
  $('prevBtn').onclick = () => selectQueueIndex(state.currentIdx - 1);
  $('nextBtn').onclick = () => selectQueueIndex(state.currentIdx + 1);
  $('confirmNextBtn').onclick = confirmCurrentAndNext;

  $('rerunBtn').onclick = async () => {
    if (state.currentIdx < 0) return;
    await analyzeQueueEntry(state.currentIdx, true);
  };
  $('analyzeAllBtn').onclick = analyzeAllPending;

  $('exportPackJsonBtn').onclick = exportTrainingPackJson;
  $('exportPackZipBtn').onclick = exportTrainingPackZip;
  $('exportCsvBtn').onclick = exportSessionCsv;
  $('copyJsonBtn').onclick = copyCurrentJson;
  $('splitAllPagesBtn').onclick = splitEveryPage;
  $('mergeAllPagesBtn').onclick = mergeAllPages;

  $('packetSegPills').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-seg]');
    if (!btn) return;
    selectSegment(Number(btn.dataset.seg), true);
  });

  $('pagesContainer').addEventListener('click', (e) => {
    const recBox = e.target.closest('.box-receipt[data-seg]');
    if (recBox && !cropMode) {
      selectSegment(Number(recBox.dataset.seg), false);
      return;
    }
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const pNum = Number(btn.dataset.page || 0);
    if (btn.dataset.action === 'split') splitAtPage(pNum);
    else if (btn.dataset.action === 'merge') mergePageWithPrev(pNum);
  });

  // Drag-to-box manual receipt cropping on any rendered page
  let dragCrop = null;
  $('pagesContainer').addEventListener('pointerdown', (e) => {
    if (!cropMode || e.button !== 0) return;
    const box = e.target.closest('.canvas-box');
    const frame = e.target.closest('.page-frame');
    if (!box || !frame) return;
    e.preventDefault();
    const rect = box.getBoundingClientRect();
    const x0 = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y0 = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const rb = document.createElement('div');
    rb.className = 'crop-rubberband';
    rb.style.left = (x0 * 100) + '%';
    rb.style.top = (y0 * 100) + '%';
    rb.style.width = '0%';
    rb.style.height = '0%';
    box.appendChild(rb);
    dragCrop = { pageNum: Number(frame.dataset.page || 1), rect, x0, y0, x1: x0, y1: y0, rb };
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragCrop) return;
    const x1 = Math.max(0, Math.min(1, (e.clientX - dragCrop.rect.left) / Math.max(1, dragCrop.rect.width)));
    const y1 = Math.max(0, Math.min(1, (e.clientY - dragCrop.rect.top) / Math.max(1, dragCrop.rect.height)));
    dragCrop.x1 = x1;
    dragCrop.y1 = y1;
    const lx = Math.min(dragCrop.x0, x1);
    const ty = Math.min(dragCrop.y0, y1);
    dragCrop.rb.style.left = (lx * 100) + '%';
    dragCrop.rb.style.top = (ty * 100) + '%';
    dragCrop.rb.style.width = (Math.abs(x1 - dragCrop.x0) * 100) + '%';
    dragCrop.rb.style.height = (Math.abs(y1 - dragCrop.y0) * 100) + '%';
  });
  window.addEventListener('pointerup', async () => {
    if (!dragCrop) return;
    const dc = dragCrop;
    dragCrop = null;
    try { dc.rb.remove(); } catch { /* ignore */ }
    const bx0 = Math.min(dc.x0, dc.x1);
    const by0 = Math.min(dc.y0, dc.y1);
    const bx1 = Math.max(dc.x0, dc.x1);
    const by1 = Math.max(dc.y0, dc.y1);
    if (bx1 - bx0 < 0.04 || by1 - by0 < 0.04) return;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    await addManualReceiptCrop(dc.pageNum, [r3(bx0), r3(by0), r3(bx1), r3(by1)]);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && cropMode) {
      setCropMode(false);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !$('confirmNextBtn').disabled) {
      e.preventDefault();
      confirmCurrentAndNext();
    }
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $('tab-' + btn.dataset.tab).classList.add('active');
    };
  });

  initBadges();
  refreshQueueUi();
})();
</script>
</body>
</html>
`;
}

export function buildStandaloneHtml(outPath = DEFAULT_OUT_PATH) {
  const engineJsCode = buildUnifiedEngineJs();
  const assets = readEngineAssets();
  const models = readModelVersions();
  const meta = {
    ...models,
    hasOcrEngine: assets.hasOcrEngine,
    hasPdfJs: assets.hasPdfJs,
    builtAt: new Date().toISOString(),
  };

  const html = buildHtml(engineJsCode, assets, meta);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, html, 'utf8');

  return {
    outPath,
    bytes: Buffer.byteLength(html, 'utf8'),
    engineBytes: Buffer.byteLength(engineJsCode, 'utf8'),
    meta,
  };
}

// CLI entry point
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outIdx = process.argv.indexOf('--out');
  const outPath = outIdx >= 0 && process.argv[outIdx + 1] ? resolve(process.argv[outIdx + 1]) : DEFAULT_OUT_PATH;
  const info = buildStandaloneHtml(outPath);
  const mb = (info.bytes / (1024 * 1024)).toFixed(2);
  console.log(`Built standalone offline DWAN HTML: ${info.outPath}`);
  console.log(`  - Total size   : ${mb} MB (${info.bytes.toLocaleString()} bytes)`);
  console.log(`  - Engine JS    : ${(info.engineBytes / 1024).toFixed(1)} KB (minified ES2020)`);
  console.log(`  - OCR WASM     : ${info.meta.hasOcrEngine ? 'EMBEDDED (EN + FR)' : 'MISSING (run npm run pull:engine)'}`);
  console.log(`  - PDF Preview  : ${info.meta.hasPdfJs ? 'EMBEDDED (offline pdf.js)' : 'NOT EMBEDDED'}`);
  console.log(`  - Models       : ${info.meta.docModelVersion} / ${info.meta.fieldModelVersion}`);
}
