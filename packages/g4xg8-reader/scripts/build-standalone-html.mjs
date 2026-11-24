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

  // Capture the exact LayoutGraph built by either FastNativeV3 or ScanOcrV3 so
  // the browser can precompute exact ML structural + spatial field-ranker feature
  // matrices for DWAN Training Pack exports (zero source-file mutation).
  const beforeGraphHook = scanPatched;
  scanPatched = scanPatched.replace(
    /\bfunction\s+buildLayoutGraph\s*\(/,
    'let __lastLayoutGraph: LayoutGraph | null = null;\nfunction buildLayoutGraph(pages: PageModel[]): LayoutGraph { __lastLayoutGraph = __rawBuildLayoutGraph(pages); return __lastLayoutGraph; }\nfunction __rawBuildLayoutGraph(',
  );
  if (scanPatched === beforeGraphHook) {
    throw new Error('Could not locate `function buildLayoutGraph(` in G4xG8ScanOcrV3.osts');
  }

  const combinedTs = `
${scanPatched}

${nativeMainBlock}

(globalThis as unknown as Record<string, unknown>).__G4xG8_ENGINE__ = {
  runNativeMain,
  runScanMain,
  b64ToBytes,
  maybeGunzip,
  getLastGraph: () => __lastLayoutGraph,
  clearLastGraph: () => { __lastLayoutGraph = null; },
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
    min-height: 460px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: auto;
  }
  .canvas-box {
    position: relative;
    display: inline-block;
    max-width: 100%;
  }
  .canvas-box img {
    display: block;
    max-width: 100%;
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
        <h3 id="previewTitle">Document Preview &amp; Overlays</h3>
        <div class="toggle-group">
          <label class="toggle-chip"><input type="checkbox" id="showFieldsChk" checked /> Field Boxes</label>
          <label class="toggle-chip"><input type="checkbox" id="showSpansChk" /> OCR Spans / Conf</label>
        </div>
      </div>
      <div class="stage-wrap" id="stageWrap">
        <div class="empty-state" id="emptyPreview">
          Drop one or more PDFs/photos (or click <strong>Add Folder</strong>) to review categories and fields completely offline.
        </div>
        <div class="canvas-box" id="canvasBox" style="display:none;">
          <img id="previewImg" alt="Page 1 preview" />
          <div class="overlay-layer" id="overlayLayer"></div>
        </div>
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
            const prevScore = field === 'total' ? (cands[bestIdx].features[4] || cands[bestIdx].features[5]) : cands[bestIdx].features[8];
            const curScore = field === 'total' ? (cands[i].features[4] || cands[i].features[5]) : cands[i].features[8];
            if (curScore > prevScore) bestIdx = i;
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
        if (goldVal === null || goldVal === '' || tgt >= 0) {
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

  async function renderPdfPage1(pdfBytes, dpi, needForceOcrJpeg) {
    if (!ensurePdfJsLoaded()) return { previewDataUrl: '', forceOcrJpegB64: '' };
    try {
      const loadingTask = window.pdfjsLib.getDocument({
        data: pdfBytes.slice(),
        isEvalSupported: false,
        useSystemFonts: true,
        disableAutoFetch: true,
        disableStream: true,
      });
      const pdf = await loadingTask.promise;
      const page = await pdf.getPage(1);
      const scale = (dpi || 150) / 72;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const previewDataUrl = canvas.toDataURL('image/png');
      let forceOcrJpegB64 = '';
      if (needForceOcrJpeg) {
        const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
        if (jpegUrl.startsWith('data:image/jpeg;base64,')) {
          forceOcrJpegB64 = jpegUrl.slice('data:image/jpeg;base64,'.length);
        }
      }
      try { await pdf.destroy(); } catch { /* ignore */ }
      return { previewDataUrl, forceOcrJpegB64 };
    } catch (e) {
      console.warn('PDF page-1 preview render failed:', e);
      return { previewDataUrl: '', forceOcrJpegB64: '' };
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
    if (fileFormat === 'png') {
      previewDataUrl = 'data:image/png;base64,' + b64;
    } else if (fileFormat === 'jpeg') {
      previewDataUrl = 'data:image/jpeg;base64,' + b64;
    } else if (fileFormat === 'pdf') {
      const rendered = await renderPdfPage1(buf, forceOcr ? 180 : 150, forceOcr);
      previewDataUrl = rendered.previewDataUrl;
      rasterizedJpegB64 = rendered.forceOcrJpegB64;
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
      finalResult?.code === 'needs_ocr';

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
        4,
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

  function currentEntry() {
    return state.currentIdx >= 0 ? state.queue[state.currentIdx] : null;
  }

  function effectiveDetectedClass(res) {
    if (!res) return '';
    if (res.kind === 'form' && res.form?.no && /645/.test(res.form.no)) return 'dnd645';
    return res.kind || res.ml?.kind || 'unknown';
  }

  function isEntryModified(entry) {
    if (!entry || !entry.analyzed || !entry.edits) return false;
    const af = entry.autoFields || {};
    const ed = entry.edits;
    return (
      ed.docClass !== af.docClass ||
      ed.vendor !== af.vendor ||
      ed.total !== af.total ||
      ed.tax !== af.tax ||
      ed.docNo !== af.docNo ||
      ed.docDate !== af.docDate
    );
  }

  function isEntryMiscategorized(entry) {
    if (!entry || !entry.analyzed || !entry.edits) return false;
    return Boolean(entry.edits.docClass && entry.detectedClass && entry.edits.docClass !== entry.detectedClass);
  }

  function updateFieldDiffIndicators() {
    const entry = currentEntry();
    if (!entry || !entry.analyzed) return;
    const af = entry.autoFields || {};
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
      tag.textContent = 'Miscategorized (' + (entry.detectedClass || '?') + ' → ' + $('editClass').value + ')';
      tag.className = 'ml-tag warn';
    } else {
      tag.textContent = '';
      tag.className = 'ml-tag';
    }
  }

  function snapshotEditsToCurrent() {
    const entry = currentEntry();
    if (!entry || !entry.analyzed) return;
    entry.edits = {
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
    const verifiedCount = state.queue.filter((e) => e.verified).length;
    const miscatCount = state.queue.filter((e) => e.verified && isEntryMiscategorized(e)).length;
    const pendingAnalyze = state.queue.filter((e) => !e.analyzed).length;

    const sel = $('historySel');
    if (n === 0) {
      sel.innerHTML = '<option value="">Review queue (0 files)…</option>';
    } else {
      sel.innerHTML = state.queue.map((e, i) => {
        const icon = !e.analyzed ? '…' : e.verified ? (isEntryModified(e) ? '✎' : '✓') : '○';
        const cls = e.edits?.docClass || e.detectedClass || (e.analyzed ? '?' : 'queued');
        return '<option value="' + i + '"' + (i === state.currentIdx ? ' selected' : '') + '>' +
          (i + 1) + '/' + n + ' ' + icon + ' [' + esc(cls) + '] ' + esc(e.fileName) +
        '</option>';
      }).join('');
    }

    $('queueStats').innerHTML = [
      '<span class="pill ' + (verifiedCount > 0 ? 'ok' : '') + '">' + verifiedCount + ' / ' + n + ' Verified</span>',
      '<span class="pill ' + (miscatCount > 0 ? 'warn' : '') + '">' + miscatCount + ' Miscategorized</span>',
      pendingAnalyze > 0 ? '<span class="pill info">' + pendingAnalyze + ' Queued</span>' : '',
    ].join('');

    $('prevBtn').disabled = state.currentIdx <= 0;
    $('nextBtn').disabled = state.currentIdx < 0 || state.currentIdx >= n - 1;
    $('confirmNextBtn').disabled = !currentEntry()?.analyzed;
    $('rerunBtn').disabled = !currentEntry();
    $('analyzeAllBtn').disabled = pendingAnalyze === 0;
    $('analyzeAllBtn').textContent = pendingAnalyze > 0 ? 'Analyze All Pending (' + pendingAnalyze + ')' : 'All Analyzed';

    $('exportPackJsonBtn').disabled = verifiedCount === 0;
    $('exportPackJsonBtn').textContent = 'Export Training Pack (.json · ' + verifiedCount + ')';
    $('exportPackZipBtn').disabled = verifiedCount === 0;
    $('exportPackZipBtn').textContent = 'Export Full Pack (.zip · ' + verifiedCount + ')';
    $('exportCsvBtn').disabled = state.queue.filter((e) => e.analyzed).length === 0;
    $('copyJsonBtn').disabled = !currentEntry()?.analyzed;

    const cur = currentEntry();
    const vp = $('verifyStatusPill');
    if (!cur || !cur.analyzed) {
      vp.textContent = 'Pending';
      vp.className = 'pill';
    } else if (cur.verified) {
      vp.textContent = isEntryModified(cur) ? '✎ Verified (Corrected)' : '✓ Verified';
      vp.className = 'pill ' + (isEntryModified(cur) ? 'warn' : 'ok');
    } else {
      vp.textContent = '○ Needs Review';
      vp.className = 'pill info';
    }
  }

  function renderOverlays() {
    const layer = $('overlayLayer');
    layer.innerHTML = '';
    const entry = currentEntry();
    const dl = entry?.response?.result?.debugLayout;
    if (!dl) return;

    if ($('showSpansChk').checked && Array.isArray(dl.spans)) {
      for (const sp of dl.spans) {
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

    if ($('showFieldsChk').checked && Array.isArray(dl.fieldBoxes)) {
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
  }

  function setMlTag(id, prob, overridden) {
    const el = $(id);
    if (typeof prob !== 'number') { el.textContent = ''; el.className = 'ml-tag'; return; }
    el.textContent = (overridden ? 'ML rescued · ' : 'ML ') + Math.round(prob * 100) + '%';
    el.className = 'ml-tag' + (overridden ? ' rescued' : '');
  }

  function renderEntry(entry) {
    const data = entry.response;
    const res = data.result || {};
    $('previewTitle').textContent = data.fileName + ' (' + data.fileFormat.toUpperCase() + ', ' + (data.sizeBytes / 1024).toFixed(1) + ' KB)';

    if (data.previewDataUrl) {
      $('emptyPreview').style.display = 'none';
      $('canvasBox').style.display = 'inline-block';
      $('previewImg').src = data.previewDataUrl;
      $('previewImg').onload = renderOverlays;
      renderOverlays();
    } else {
      $('emptyPreview').style.display = 'block';
      $('emptyPreview').textContent = 'Visual preview unavailable for this PDF (text & field extraction still succeeded).';
      $('canvasBox').style.display = 'none';
    }

    const ms = res.ms || {};
    const rotDeg = res.debugLayout?.pages?.[0]?.rotate || 0;
    const stageDesc = data.stage === 'ocr'
      ? 'FastNativeV3 (' + data.timings.nativeMs + 'ms → needs_ocr) → ScanOcrV3 WASM (' + data.timings.ocrMs + 'ms · vision ' + (ms.vision ?? 0) + 'ms · ocr ' + (ms.ocr ?? 0) + 'ms' + (rotDeg ? ' · auto-rot ' + rotDeg + '°' : '') + ')'
      : 'FastNativeV3 native (' + data.timings.nativeMs + 'ms · zero OCR needed)';
    $('timingBar').innerHTML = '<span><strong>Path:</strong> ' + esc(stageDesc) + '</span><span><strong>Total:</strong> ' + data.timings.totalMs + 'ms</span><span><strong>Chars:</strong> ' + (res.chars ?? 0) + '</span>';

    const ml = res.ml || null;
    const detCls = entry.detectedClass;
    $('detectedClass').textContent = detCls;
    $('detectedMeta').textContent = 'Source: ' + (res.source || data.stage) + ' · Confidence: ' + (res.kindConf || '—') + ' · Pages: ' + (res.pages ?? 1) + (res.form?.no ? ' · Form: ' + res.form.no : '');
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

    const ed = entry.edits || entry.autoFields;
    $('editClass').value = ed.docClass || '';
    $('editVendor').value = ed.vendor || '';
    $('editTotal').value = ed.total || '';
    $('editTax').value = ed.tax || '';
    $('editDocNo').value = ed.docNo || '';
    $('editDate').value = ed.docDate || '';
    $('editNotes').value = ed.notes || '';
    updateFieldDiffIndicators();

    const mf = res.mlFields || {};
    const ov = new Set(Array.isArray(mf.overrides) ? mf.overrides : []);
    setMlTag('tagVendor', mf.vendorProb, ov.has('vendor'));
    setMlTag('tagTotal', mf.totalProb, ov.has('total'));
    setMlTag('tagTax', mf.taxProb, ov.has('tax'));
    setMlTag('tagDocNo', mf.docNoProb, ov.has('docNo'));
    setMlTag('tagDate', mf.docDateProb, ov.has('docDate'));

    const spec = [];
    if (res.form && res.form.data) {
      const entries = Object.entries(res.form.data).filter(([, v]) => v !== '' && v !== null && v !== undefined);
      if (entries.length > 0) {
        spec.push('<div class="kv-section"><h4>Form Extraction — ' + esc(res.form.no || 'Form') + '</h4><div class="kv-grid">' +
          entries.map(([k, v]) => '<div><div class="kv-k">' + esc(k) + '</div><div class="kv-v">' + esc(v) + '</div></div>').join('') +
        '</div></div>');
      }
    }
    if (res.fuelReceipt) {
      const fr = res.fuelReceipt;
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
    if (res.ariInvoice) {
      const ai = res.ariInvoice;
      const pairs = [
        ['Invoice No', ai.invoiceNo], ['Month', ai.month], ['Client', ai.client], ['Subdiv', ai.subdiv],
        ['Before Tax', ai.beforeTax], ['Taxes', ai.taxes], ['Total', ai.total], ['Vehicles', ai.vehicles],
      ].filter(([, v]) => v !== '' && v !== null && v !== undefined);
      spec.push('<div class="kv-section"><h4>ARI / Holman Invoice</h4><div class="kv-grid">' +
        pairs.map(([k, v]) => '<div><div class="kv-k">' + esc(k) + '</div><div class="kv-v">' + esc(v) + '</div></div>').join('') +
      '</div></div>');
    }
    if (res.ariSheet) {
      const sh = res.ariSheet;
      spec.push('<div class="kv-section"><h4>ARI Activity Sheet (' + (sh.count ?? 0) + ' rows)</h4><div class="kv-grid">' +
        '<div><div class="kv-k">Month</div><div class="kv-v">' + esc(sh.month || '—') + '</div></div>' +
        '<div><div class="kv-k">Gross</div><div class="kv-v">' + esc(sh.gross ?? '—') + '</div></div>' +
        '<div><div class="kv-k">Billed</div><div class="kv-v">' + esc(sh.billed ?? '—') + '</div></div>' +
        '<div><div class="kv-k">Litres</div><div class="kv-v">' + esc(sh.litres ?? '—') + '</div></div>' +
      '</div></div>');
    }
    if (Array.isArray(res.reviewCrops) && res.reviewCrops.length > 0) {
      spec.push('<div class="kv-section"><h4>Low-Confidence / Handwritten Cells Needing Review</h4><div class="crop-grid">' +
        res.reviewCrops.map((c) =>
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
    if (Array.isArray(res.warnings) && res.warnings.length > 0) {
      checksHtml.push('<div style="margin-bottom:10px;"><strong>Warnings:</strong> ' + res.warnings.map((w) => '<span class="pill warn" style="margin-left:4px;">' + esc(w) + '</span>').join('') + '</div>');
    }
    if (Array.isArray(res.checks) && res.checks.length > 0) {
      checksHtml.push('<table><thead><tr><th>Check</th><th>Status</th><th>Detail</th></tr></thead><tbody>' +
        res.checks.map((c) => '<tr><td>' + esc(c.id) + '</td><td><span class="pill ' + (c.ok ? 'ok' : 'warn') + '">' + (c.ok ? 'OK' : esc(c.severity)) + '</span></td><td>' + esc(c.message) + '</td></tr>').join('') +
      '</tbody></table>');
    }
    if (Array.isArray(res.items) && res.items.length > 0) {
      checksHtml.push('<h4 style="margin:14px 0 6px;font-size:12px;color:var(--muted);">LINE ITEMS (' + res.items.length + ')</h4><table><thead><tr><th>Qty</th><th>Description</th><th>Unit</th><th>Amount</th></tr></thead><tbody>' +
        res.items.map((it) => '<tr><td>' + esc(it.qty ?? '') + '</td><td>' + esc(it.desc || it.description || '') + '</td><td>' + esc(it.unitPrice ?? '') + '</td><td>' + esc(it.amount ?? it.total ?? '') + '</td></tr>').join('') +
      '</tbody></table>');
    }
    $('tab-checks').innerHTML = checksHtml.length > 0 ? checksHtml.join('') : '<div class="empty-state">No warnings or line items.</div>';

    const spansText = (res.debugLayout?.spans || []).map((s) => s.text).join(' ');
    $('textPre').textContent = res.text || res.preview || spansText || '(Text omitted in envelope)';
    $('jsonPre').textContent = JSON.stringify(res, null, 2);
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
      const detCls = effectiveDetectedClass(res);
      const defaultClass = ALLOWED_CLASSES.includes(detCls)
        ? detCls
        : (res.ml && ALLOWED_CLASSES.includes(res.ml.kind) ? res.ml.kind : '');

      entry.response = data;
      entry.graph = data.graph || null;
      entry.analyzed = true;
      entry.detectedClass = detCls;
      entry.autoFields = {
        docClass: defaultClass,
        vendor: res.vendor || '',
        total: typeof res.total === 'number' && res.total > 0 ? res.total.toFixed(2) : '',
        tax: typeof res.tax === 'number' && res.tax > 0 ? res.tax.toFixed(2) : '',
        docNo: res.docNo || res.form?.data?.poNumber || res.form?.data?.callUpNumber || '',
        docDate: res.docDate || '',
        notes: '',
      };

      // Restore any previously verified label for this exact file SHA-256
      const saved = state.savedBySha[entry.sha256];
      if (saved && !entry.edits) {
        entry.edits = {
          docClass: saved.docClass || defaultClass,
          vendor: saved.vendor ?? entry.autoFields.vendor,
          total: saved.total !== null && saved.total !== undefined ? String(saved.total) : entry.autoFields.total,
          tax: saved.tax !== null && saved.tax !== undefined ? String(saved.tax) : entry.autoFields.tax,
          docNo: saved.docNo ?? entry.autoFields.docNo,
          docDate: saved.docDate ?? entry.autoFields.docDate,
          notes: saved.notes || '',
        };
        entry.verified = true;
        entry.verifiedAt = saved.savedAt || new Date().toISOString();
      } else if (!entry.edits) {
        entry.edits = { ...entry.autoFields };
      }

      hideBanner();
      if (state.currentIdx === idx) renderEntry(entry);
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
    if (!entry || !entry.analyzed) return;
    snapshotEditsToCurrent();
    const docClass = String(entry.edits?.docClass || '').trim();
    if (!ALLOWED_CLASSES.includes(docClass)) {
      showBanner('Please select a valid Verified Category before confirming.', 'err');
      $('editClass').focus();
      return;
    }
    entry.verified = true;
    entry.verifiedAt = new Date().toISOString();
    persistSavedLabel(entry.sha256, {
      docClass,
      vendor: entry.edits.vendor,
      total: entry.edits.total === '' ? null : Number(entry.edits.total),
      tax: entry.edits.tax === '' ? null : Number(entry.edits.tax),
      docNo: entry.edits.docNo,
      docDate: entry.edits.docDate,
      notes: entry.edits.notes,
      savedAt: entry.verifiedAt,
    });
    refreshQueueUi();

    // Jump to next unverified doc after current, else any remaining unverified doc
    let nextIdx = -1;
    for (let i = state.currentIdx + 1; i < state.queue.length; i++) {
      if (!state.queue[i].verified) { nextIdx = i; break; }
    }
    if (nextIdx < 0) {
      for (let i = 0; i < state.currentIdx; i++) {
        if (!state.queue[i].verified) { nextIdx = i; break; }
      }
    }
    if (nextIdx >= 0) {
      await selectQueueIndex(nextIdx);
    } else {
      const vc = state.queue.filter((e) => e.verified).length;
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
      renderEntry(state.queue[state.currentIdx]);
    }
    refreshQueueUi();
    showBanner('Finished analyzing all ' + total + ' queued file(s). Ready to verify & export.', 'ok');
  }

  function buildVerifiedDocRecord(entry, redactPii) {
    const ed = entry.edits || entry.autoFields || {};
    const d = entry.response;
    const res = d?.result || {};
    const verifiedClass = String(ed.docClass || '').trim();
    const gold = {
      vendor: String(ed.vendor || '').trim() || null,
      total: ed.total === '' || ed.total === null || ed.total === undefined ? null : Number(ed.total),
      tax: ed.tax === '' || ed.tax === null || ed.tax === undefined ? null : Number(ed.tax),
      docNo: String(ed.docNo || '').trim() || null,
      docDate: String(ed.docDate || '').trim() || null,
    };
    const rawText = entry.graph?.fullText || res.text || res.preview || (res.debugLayout?.spans || []).map((s) => s.text).join(' ');
    const text = redactPii ? redactObviousPii(rawText) : rawText;
    const docId = 'dwan-' + verifiedClass + '-' + entry.sha256.slice(0, 12);
    const spatialExamples = computeSpatialExamples(entry.graph, verifiedClass, gold, docId);
    const relFile = verifiedClass + '/' + entry.sha256.slice(0, 12) + '-' + entry.fileName;

    return {
      id: docId,
      sha256: entry.sha256,
      fileName: entry.fileName,
      relFile,
      fileFormat: d.fileFormat,
      stage: d.stage,
      detectedClass: entry.detectedClass,
      verifiedClass,
      wasMiscategorized: Boolean(entry.detectedClass && verifiedClass !== entry.detectedClass),
      gold,
      notes: String(ed.notes || '').trim(),
      struct: d.struct || null,
      text,
      spatialExamples,
      verifiedAt: entry.verifiedAt || new Date().toISOString(),
    };
  }

  function buildTrainingPackPayload() {
    snapshotEditsToCurrent();
    const redactPii = $('redactPiiChk').checked;
    const verifiedEntries = state.queue.filter((e) => e.verified && e.analyzed);
    const docs = verifiedEntries.map((e) => buildVerifiedDocRecord(e, redactPii));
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
    showBanner('Exported ' + name + ' (' + pack.documents.length + ' verified docs, ' + pack.summary.miscategorizedCount + ' miscategorized, zero raw PDFs).', 'ok');
  }

  function exportTrainingPackZip() {
    const pack = buildTrainingPackPayload();
    if (pack.documents.length === 0) {
      showBanner('Confirm at least one document (✓ Confirm & Next) before exporting.', 'err');
      return;
    }
    const verifiedBySha = new Map(state.queue.filter((e) => e.verified && e.analyzed).map((e) => [e.sha256, e]));
    const fieldLabels = {
      documents: pack.documents.map((d) => ({
        id: d.id,
        file: d.relFile,
        kind: d.verifiedClass,
        sha256: d.sha256,
        gold: d.gold,
        notes: d.notes,
        verifiedAt: d.verifiedAt,
      })),
    };
    const zipEntries = [
      { name: 'dwan-training-pack.json', bytes: JSON.stringify(pack, null, 2) },
      { name: 'field-labels.json', bytes: JSON.stringify(fieldLabels, null, 2) },
    ];
    for (const d of pack.documents) {
      const entry = verifiedBySha.get(d.sha256);
      if (entry && entry.bytes) {
        zipEntries.push({ name: d.relFile, bytes: entry.bytes });
      }
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const name = 'g4xg8-dwan-full-pack-' + stamp + '.zip';
    const zipBlob = buildZipBlob(zipEntries);
    triggerDownload(zipBlob, name);
    showBanner('Exported ' + name + ' (' + pack.documents.length + ' sorted docs + labels + spatial features).', 'ok');
  }

  async function copyCurrentJson() {
    const entry = currentEntry();
    if (!entry || !entry.analyzed) return;
    snapshotEditsToCurrent();
    const rec = buildVerifiedDocRecord(entry, $('redactPiiChk').checked);
    const text = JSON.stringify({ verified: rec, extraction: entry.response.result }, null, 2);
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
      'fileName', 'verified', 'miscategorized', 'stage', 'detectedClass', 'verifiedClass',
      'mlConfidence', 'vendor', 'docNo', 'docDate', 'total', 'tax', 'formNo', 'notes', 'sha256',
    ];
    const rows = [headers.map(csvCell).join(',')];
    for (const h of analyzed) {
      const res = h.response?.result || {};
      const ed = h.edits || h.autoFields || {};
      rows.push([
        h.fileName,
        h.verified ? 'YES' : 'NO',
        isEntryMiscategorized(h) ? 'YES' : 'NO',
        h.response?.stage || '',
        h.detectedClass || '',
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
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerDownload(blob, 'g4xg8-reviewed-' + stamp + '.csv');
    showBanner('Exported ' + analyzed.length + ' document(s) to CSV (UTF-8 Excel-ready).', 'ok');
  }

  // Expose helper hook for automated testing / scripting
  window.__G4xG8_LAB__ = {
    analyzeFileBytes,
    processSingleBuffer,
    confirmCurrentAndNext,
    buildTrainingPackPayload,
    buildZipBlob,
    getState: () => ({
      currentIdx: state.currentIdx,
      count: state.queue.length,
      verifiedCount: state.queue.filter((e) => e.verified).length,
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

  document.addEventListener('keydown', (e) => {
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
