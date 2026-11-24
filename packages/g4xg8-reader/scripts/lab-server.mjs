import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const DEFAULT_CORPUS_DIR = resolve(PKG_ROOT, 'data/corpus');
const ENGINE_DIR = resolve(PKG_ROOT, 'data/engine');
const NATIVE_OSTS_PATH = resolve(PKG_ROOT, 'dist/G4xG8FastNativeV3.osts');
const SCAN_OSTS_PATH = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.osts');
const UI_HTML_PATH = resolve(__dirname, 'lab-ui.html');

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
const MAX_BODY_BYTES = 28 * 1024 * 1024;

let cachedNative = { mtimeMs: 0, fn: null };
let cachedScan = { mtimeMs: 0, fn: null };
let cachedEngineAssets = null;

function compileOsts(ostsPath, cacheEntry) {
  if (!existsSync(ostsPath)) {
    throw new Error(`Missing built Office Script: ${basename(ostsPath)}. Run npm run build first.`);
  }
  const st = statSync(ostsPath);
  if (cacheEntry.fn && cacheEntry.mtimeMs === st.mtimeMs) {
    return cacheEntry.fn;
  }
  const env = JSON.parse(readFileSync(ostsPath, 'utf8'));
  const transpiled = ts.transpileModule(env.body, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  });
  const fn = new Function(`${transpiled.outputText}\nreturn main;`)();
  cacheEntry.mtimeMs = st.mtimeMs;
  cacheEntry.fn = fn;
  return fn;
}

function hasLocalOcrEngine() {
  return (
    existsSync(resolve(ENGINE_DIR, 'tesseract-core-simd-lstm.js.gz')) &&
    existsSync(resolve(ENGINE_DIR, 'tesseract-core-simd-lstm.wasm.gz')) &&
    existsSync(resolve(ENGINE_DIR, 'eng.fast.traineddata.gz'))
  );
}

function getEngineAssets() {
  if (cachedEngineAssets) return cachedEngineAssets;
  if (!hasLocalOcrEngine()) {
    throw new Error('Local Tesseract WASM engine missing in data/engine/. Run `npm run pull:engine`.');
  }
  const readB64 = (name) => {
    const p = resolve(ENGINE_DIR, name);
    return existsSync(p) ? readFileSync(p).toString('base64') : '';
  };
  cachedEngineAssets = {
    engineJs: readB64('tesseract-core-simd-lstm.js.gz'),
    engineWasm: readB64('tesseract-core-simd-lstm.wasm.gz'),
    langEng: readB64('eng.fast.traineddata.gz'),
    langFra: readB64('fra.fast.traineddata.gz'),
  };
  return cachedEngineAssets;
}

function detectFormat(buf) {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return 'pdf';
  }
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  return 'unknown';
}

function renderPdfPagesPng(pdfBytes, dpi = 135, maxPages = 25) {
  const workDir = join(tmpdir(), `g4xg8-lab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(workDir, { recursive: true });
  try {
    const pdfPath = join(workDir, 'doc.pdf');
    const outPrefix = join(workDir, 'page');
    writeFileSync(pdfPath, pdfBytes);
    execFileSync('pdftoppm', ['-png', '-r', String(dpi), '-f', '1', '-l', String(maxPages), pdfPath, outPrefix], {
      stdio: 'ignore',
      timeout: 30000,
    });
    const pageNumOf = (f) => {
      const m = /-(\d+)\.png$/i.exec(f);
      return m ? Number(m[1]) : 0;
    };
    const files = readdirSync(workDir)
      .filter((f) => /^page-\d+\.png$/i.test(f))
      .sort((a, b) => pageNumOf(a) - pageNumOf(b));
    return files.map((f) => readFileSync(join(workDir, f)));
  } catch {
    return [];
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function getCorpusCounts(corpusDir) {
  const counts = {};
  let total = 0;
  for (const cls of ALLOWED_CLASSES) {
    const dir = resolve(corpusDir, cls);
    if (!existsSync(dir)) {
      counts[cls] = 0;
      continue;
    }
    const n = readdirSync(dir).filter((f) => /\.(pdf|png|jpe?g)$/i.test(f)).length;
    counts[cls] = n;
    total += n;
  }
  return { counts, total };
}

function listCorpusSamples(corpusDir, limit = 60) {
  const samples = [];
  for (const cls of ALLOWED_CLASSES) {
    const dir = resolve(corpusDir, cls);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir)
      .filter((f) => /\.(pdf|png|jpe?g)$/i.test(f))
      .sort();
    for (const f of files.slice(0, 6)) {
      samples.push({ docClass: cls, fileName: f });
      if (samples.length >= limit) return samples;
    }
  }
  return samples;
}

function sanitizeFileName(name) {
  const base = basename(String(name || 'upload.pdf')).replace(/[^A-Za-z0-9._-]/g, '_');
  return base.slice(0, 120) || 'upload.bin';
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        rejectBody(new Error('Request body too large (max 28 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolveBody(text ? JSON.parse(text) : {});
      } catch (e) {
        rejectBody(new Error(`Invalid JSON body: ${e.message}`));
      }
    });
    req.on('error', rejectBody);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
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

async function analyzeBuffer(buf, opts) {
  const t0 = Date.now();
  const fileName = sanitizeFileName(opts.fileName || 'upload.pdf');
  const profile = typeof opts.profile === 'string' && opts.profile ? opts.profile : 'auto';
  const lang = opts.lang === 'en' || opts.lang === 'fr' || opts.lang === 'bilingual' ? opts.lang : 'bilingual';
  const forceOcr = Boolean(opts.forceOcr);
  const fileFormat = detectFormat(buf);
  const sha256 = createHash('sha256').update(buf).digest('hex');

  if (fileFormat === 'unknown') {
    return {
      ok: false,
      error: 'Unsupported file format. Upload a PDF, PNG, or JPEG.',
      fileFormat,
      sha256,
    };
  }

  const v3Spec = JSON.stringify({ profile, lang, returnCrops: true });
  const v3Name = `V3~${v3Spec}~${fileName}`;
  const b64 = buf.toString('base64');

  // Generate scrollable multi-page preview images (up to 25 pages)
  let previewDataUrl = '';
  let previewPages = [];
  let rasterizedForForceOcr = null;
  if (fileFormat === 'png') {
    previewDataUrl = `data:image/png;base64,${b64}`;
    previewPages = [previewDataUrl];
  } else if (fileFormat === 'jpeg') {
    previewDataUrl = `data:image/jpeg;base64,${b64}`;
    previewPages = [previewDataUrl];
  } else if (fileFormat === 'pdf') {
    const pageBufs = renderPdfPagesPng(buf, forceOcr ? 180 : 135, 25);
    if (pageBufs.length > 0) {
      previewPages = pageBufs.map((p) => `data:image/png;base64,${p.toString('base64')}`);
      previewDataUrl = previewPages[0];
      if (forceOcr) rasterizedForForceOcr = pageBufs[0];
    }
  }

  const nativeMain = compileOsts(NATIVE_OSTS_PATH, cachedNative);
  let stage = 'native';
  let nativeMs = 0;
  let ocrMs = 0;
  let nativeProbe = null;
  let finalResult = null;

  if (!forceOcr) {
    const tn0 = Date.now();
    const rawNative = await nativeMain({}, 'auto', v3Name, b64);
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
    stage = 'ocr';
    const scanMain = compileOsts(SCAN_OSTS_PATH, cachedScan);
    const assets = getEngineAssets();
    const ocrBytes = forceOcr && rasterizedForForceOcr ? rasterizedForForceOcr : buf;
    const ocrFileName =
      forceOcr && rasterizedForForceOcr
        ? `V3~${v3Spec}~${fileName.replace(/\.pdf$/i, '.png')}`
        : v3Name;
    const to0 = Date.now();
    const rawOcr = await scanMain(
      {},
      'auto',
      ocrFileName,
      ocrBytes.toString('base64'),
      assets.engineJs,
      assets.engineWasm,
      assets.langEng,
      assets.langFra,
      12,
    );
    ocrMs = Date.now() - to0;
    finalResult = JSON.parse(rawOcr);
  }

  console.log(
    `[analyze] ${fileName} fmt=${fileFormat} stage=${stage} kind=${finalResult?.kind ?? 'n/a'} ml=${finalResult?.ml?.kind ?? 'n/a'}(${finalResult?.ml?.prob ?? 0}) chars=${finalResult?.chars ?? 0} total=${finalResult?.total ?? 0} ms=${Date.now() - t0}`,
  );
  return {
    ok: Boolean(finalResult?.ok),
    stage,
    fileName,
    fileFormat,
    sizeBytes: buf.length,
    sha256,
    previewDataUrl,
    previewPages,
    timings: {
      nativeMs,
      ocrMs,
      totalMs: Date.now() - t0,
    },
    nativeProbe: stage === 'ocr' ? nativeProbe : undefined,
    result: finalResult,
  };
}

export function createLabServer(options = {}) {
  const corpusDir = resolve(options.corpusDir || DEFAULT_CORPUS_DIR);
  const host = '127.0.0.1';
  const port = options.port ?? Number(process.env.LAB_PORT || 4180);

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${host}`);
      const method = req.method || 'GET';

      if (method === 'GET' && url.pathname === '/') {
        const html = readFileSync(UI_HTML_PATH, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (method === 'GET' && url.pathname === '/api/health') {
        const models = readModelVersions();
        const corpus = getCorpusCounts(corpusDir);
        sendJson(res, 200, {
          ok: true,
          host,
          hasOcrEngine: hasLocalOcrEngine(),
          hasNativeOsts: existsSync(NATIVE_OSTS_PATH),
          hasScanOsts: existsSync(SCAN_OSTS_PATH),
          ...models,
          corpus,
          allowedClasses: ALLOWED_CLASSES,
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/corpus-samples') {
        sendJson(res, 200, {
          ok: true,
          samples: listCorpusSamples(corpusDir),
        });
        return;
      }

      if (method === 'POST' && url.pathname === '/api/analyze') {
        const body = await readJsonBody(req);
        if (!body.base64 || typeof body.base64 !== 'string') {
          sendJson(res, 400, { ok: false, error: 'Missing base64 file payload.' });
          return;
        }
        const stripped = body.base64.includes(',') ? body.base64.split(',').pop() : body.base64;
        const buf = Buffer.from(stripped, 'base64');
        const out = await analyzeBuffer(buf, body);
        sendJson(res, out.error ? 400 : 200, out);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/analyze-sample') {
        const body = await readJsonBody(req);
        const docClass = String(body.docClass || '');
        const fileName = sanitizeFileName(body.fileName || '');
        if (!ALLOWED_CLASS_SET.has(docClass)) {
          sendJson(res, 400, { ok: false, error: 'Invalid sample class.' });
          return;
        }
        const samplePath = resolve(corpusDir, docClass, fileName);
        if (!samplePath.startsWith(corpusDir + sep) || !existsSync(samplePath)) {
          sendJson(res, 404, { ok: false, error: 'Sample not found in local corpus.' });
          return;
        }
        const buf = readFileSync(samplePath);
        const out = await analyzeBuffer(buf, {
          fileName,
          profile: body.profile,
          lang: body.lang,
          forceOcr: body.forceOcr,
        });
        sendJson(res, 200, out);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/save-correction') {
        const body = await readJsonBody(req);
        const docClass = String(body.docClass || '').trim();
        if (!ALLOWED_CLASS_SET.has(docClass)) {
          sendJson(res, 400, {
            ok: false,
            error: `Invalid docClass "${docClass}". Allowed: ${ALLOWED_CLASSES.join(', ')}`,
          });
          return;
        }
        if (!body.base64 || typeof body.base64 !== 'string') {
          sendJson(res, 400, { ok: false, error: 'Missing base64 file payload.' });
          return;
        }
        const stripped = body.base64.includes(',') ? body.base64.split(',').pop() : body.base64;
        const buf = Buffer.from(stripped, 'base64');
        const sha256 = createHash('sha256').update(buf).digest('hex');
        const cleanName = sanitizeFileName(body.fileName || 'upload.pdf');
        const classDir = resolve(corpusDir, docClass);
        mkdirSync(classDir, { recursive: true });

        // Dedup across corpus by SHA-256 prefix
        const targetFile = `${sha256.slice(0, 12)}-${cleanName}`;
        const targetPath = resolve(classDir, targetFile);
        if (!targetPath.startsWith(corpusDir + sep)) {
          sendJson(res, 400, { ok: false, error: 'Invalid target path.' });
          return;
        }
        const existed = existsSync(targetPath);
        if (!existed) {
          writeFileSync(targetPath, buf);
        }

        const labelsPath = resolve(corpusDir, 'field-labels.json');
        let labels = {};
        if (existsSync(labelsPath)) {
          try {
            labels = JSON.parse(readFileSync(labelsPath, 'utf8'));
          } catch {
            labels = {};
          }
        }
        labels[sha256] = {
          sha256,
          docClass,
          fileName: cleanName,
          relFile: `${docClass}/${targetFile}`,
          vendor: String(body.vendor ?? '').trim(),
          total: body.total === '' || body.total === null || body.total === undefined ? null : Number(body.total),
          tax: body.tax === '' || body.tax === null || body.tax === undefined ? null : Number(body.tax),
          docNo: String(body.docNo ?? '').trim(),
          docDate: String(body.docDate ?? '').trim(),
          notes: String(body.notes ?? '').trim(),
          savedAt: new Date().toISOString(),
        };
        mkdirSync(corpusDir, { recursive: true });
        writeFileSync(labelsPath, JSON.stringify(labels, null, 2), 'utf8');

        sendJson(res, 200, {
          ok: true,
          sha256,
          savedRelPath: `data/corpus/${docClass}/${targetFile}`,
          deduplicated: existed,
          corpus: getCorpusCounts(corpusDir),
        });
        return;
      }

      if (method === 'POST' && url.pathname === '/api/retrain') {
        const t0 = Date.now();
        await new Promise((resolveRun) => {
          execFile(
            'npm',
            ['run', 'train:all'],
            { cwd: PKG_ROOT, timeout: 120000, maxBuffer: 4 * 1024 * 1024 },
            (err1, stdout1, stderr1) => {
              if (err1) {
                sendJson(res, 500, {
                  ok: false,
                  error: err1.message,
                  stdout: stdout1,
                  stderr: stderr1,
                  durationMs: Date.now() - t0,
                });
                resolveRun();
                return;
              }
              execFile(
                'npm',
                ['run', 'build'],
                { cwd: PKG_ROOT, timeout: 60000, maxBuffer: 4 * 1024 * 1024 },
                (err2, stdout2, stderr2) => {
                  // Invalidate cached compiled scripts so next upload picks up new weights
                  cachedNative = { mtimeMs: 0, fn: null };
                  cachedScan = { mtimeMs: 0, fn: null };
                  if (err2) {
                    sendJson(res, 500, {
                      ok: false,
                      error: err2.message,
                      stdout: `${stdout1}\n${stdout2}`,
                      stderr: `${stderr1}\n${stderr2}`,
                      durationMs: Date.now() - t0,
                    });
                  } else {
                    sendJson(res, 200, {
                      ok: true,
                      models: readModelVersions(),
                      stdout: `${stdout1}\n${stdout2}`.trim(),
                      stderr: `${stderr1}\n${stderr2}`.trim(),
                      durationMs: Date.now() - t0,
                    });
                  }
                  resolveRun();
                },
              );
            },
          );
        });
        return;
      }

      sendJson(res, 404, { ok: false, error: `Not found: ${method} ${url.pathname}` });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  return {
    server,
    start() {
      return new Promise((resolveStart) => {
        server.listen(port, host, () => {
          const addr = server.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : port;
          resolveStart({ host, port: actualPort, url: `http://${host}:${actualPort}` });
        });
      });
    },
    stop() {
      return new Promise((resolveStop) => server.close(() => resolveStop()));
    },
  };
}

// CLI entry point
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const portArgIdx = process.argv.indexOf('--port');
  const port = portArgIdx >= 0 ? Number(process.argv[portArgIdx + 1]) : Number(process.env.LAB_PORT || 4180);
  const lab = createLabServer({ port });
  lab.start().then(({ url }) => {
    console.log(`G4xG8 Unified Auto-Detect Upload Lab running at ${url}`);
    console.log(`  - Strictly bound to 127.0.0.1 (100% local, zero cloud APIs)`);
    console.log(`  - Native script: ${existsSync(NATIVE_OSTS_PATH) ? 'READY' : 'MISSING'}`);
    console.log(`  - ScanOcr WASM : ${existsSync(SCAN_OSTS_PATH) && hasLocalOcrEngine() ? 'READY' : 'MISSING'}`);
  });
}
