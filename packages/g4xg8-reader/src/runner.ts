import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const ENGINE_DIR = resolve(PKG_ROOT, 'data/engine');

export type NativeMainFn = (
  workbook: unknown,
  mode: string,
  fileName: string,
  pdfBase64: string,
  engineJs?: string,
  engineWasm?: string,
  langEng?: string,
  langFra?: string,
  maxOcrPages?: number,
  docType?: string,
) => Promise<string>;

export interface LocalOcrEngineAssets {
  engineJs: string;
  engineWasm: string;
  langEng: string;
  langFra: string;
}

let cachedMain: NativeMainFn | null = null;
let cachedScanMain: NativeMainFn | null = null;
let cachedEngineAssets: LocalOcrEngineAssets | null = null;

function compileOfficeScriptSource(source: string): NativeMainFn {
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  });
  const factory = new Function(`${transpiled.outputText}\nreturn main;`);
  return factory() as NativeMainFn;
}

export function loadNativeReader(fresh = false): NativeMainFn {
  if (cachedMain && !fresh) return cachedMain;
  const srcPath = resolve(__dirname, 'G4xG8FastNativeV3.ts');
  const source = readFileSync(srcPath, 'utf8');
  cachedMain = compileOfficeScriptSource(source);
  return cachedMain;
}

export function loadScanOcrReader(fresh = false): NativeMainFn {
  if (cachedScanMain && !fresh) return cachedScanMain;
  const ostsPath = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.osts');
  if (existsSync(ostsPath)) {
    const env = JSON.parse(readFileSync(ostsPath, 'utf8')) as { body: string };
    cachedScanMain = compileOfficeScriptSource(env.body);
    return cachedScanMain;
  }
  const tsPath = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.ts');
  if (!existsSync(tsPath)) {
    throw new Error('dist/G4xG8ScanOcrV3.osts not built — run `npm run build` first.');
  }
  cachedScanMain = compileOfficeScriptSource(readFileSync(tsPath, 'utf8'));
  return cachedScanMain;
}

export interface ScanOcrInternals {
  decodePngToGray: (src: Uint8Array) => { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array };
  decodeJpegToGray: (src: Uint8Array) => { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array };
  adaptiveThresholdBradleyRoth: (gray: { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array }) => { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array };
  extractColorInkMask: (
    gray: { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array },
    bit: { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array },
  ) => { bit: { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array }; colorInkPx: number };
  removeFormGridLinesDetailed: (bit: { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array }) => {
    bit: { width: number; height: number; dpi: number; data: Uint8Array; colorInk?: Uint8Array };
    removedH: number;
    removedV: number;
    hLines: { y: number; x0: number; x1: number }[];
    vLines: { x: number; y0: number; y1: number }[];
  };
  recognizeHandwrittenDigitsMlp: (
    cellBit: { width: number; height: number; dpi: number; data: Uint8Array },
    numericKind: 'money' | 'date' | 'digits' | 'alnum',
  ) => { text: string; conf: number; digits: number; ms: number };
  classifyOrientation90: (bit: { width: number; height: number; dpi: number; data: Uint8Array }) => 0 | 90;
  rotateBit: (bit: { width: number; height: number; dpi: number; data: Uint8Array }, deg: number) => {
    width: number;
    height: number;
    dpi: number;
    data: Uint8Array;
  };
  parseV3Options: (
    mode: string,
    fileName: string,
    pdfBase64: string,
    maxOcrPages?: number,
    docType?: string,
  ) => { timeBudgetMs?: number; fileName: string; profile: string };
}

export function loadScanOcrInternals(): ScanOcrInternals {
  const ostsPath = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.osts');
  const env = JSON.parse(readFileSync(ostsPath, 'utf8')) as { body: string };
  const transpiled = ts.transpileModule(env.body, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  });
  const factory = new Function(
    `${transpiled.outputText}\nreturn { decodePngToGray, decodeJpegToGray, adaptiveThresholdBradleyRoth, extractColorInkMask, removeFormGridLinesDetailed, recognizeHandwrittenDigitsMlp, classifyOrientation90, rotateBit, parseV3Options };`,
  );
  return factory() as ScanOcrInternals;
}

export function hasLocalOcrEngine(): boolean {
  return (
    existsSync(resolve(ENGINE_DIR, 'tesseract-core-simd-lstm.js.gz')) &&
    existsSync(resolve(ENGINE_DIR, 'tesseract-core-simd-lstm.wasm.gz')) &&
    existsSync(resolve(ENGINE_DIR, 'eng.fast.traineddata.gz'))
  );
}

export function loadLocalOcrEngineAssets(): LocalOcrEngineAssets {
  if (cachedEngineAssets) return cachedEngineAssets;
  if (!hasLocalOcrEngine()) {
    throw new Error(
      `Local Tesseract WASM assets missing in ${ENGINE_DIR}. Run \`npm run pull:engine\` first.`,
    );
  }
  const readB64 = (name: string): string => {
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

export async function runNative(
  bytes: Uint8Array | Buffer,
  options: { fileName: string; mode?: string; docType?: string } = { fileName: 'test.pdf' },
): Promise<Record<string, unknown>> {
  const main = loadNativeReader();
  const b64 = Buffer.from(bytes).toString('base64');
  const raw = await main(
    {},
    options.mode ?? 'auto',
    options.fileName,
    b64,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    options.docType,
  );
  return JSON.parse(raw) as Record<string, unknown>;
}

export async function runScanOcr(
  bytes: Uint8Array | Buffer,
  options: {
    fileName: string;
    mode?: string;
    docType?: string;
    maxOcrPages?: number;
    fresh?: boolean;
  } = { fileName: 'scan.png' },
): Promise<Record<string, unknown>> {
  const main = loadScanOcrReader(options.fresh);
  const assets = loadLocalOcrEngineAssets();
  const b64 = Buffer.from(bytes).toString('base64');
  const raw = await main(
    {},
    options.mode ?? 'auto',
    options.fileName,
    b64,
    assets.engineJs,
    assets.engineWasm,
    assets.langEng,
    assets.langFra,
    options.maxOcrPages ?? 4,
    options.docType,
  );
  return JSON.parse(raw) as Record<string, unknown>;
}

/**
 * Mirrors the exact production Power Automate 2-stage flow:
 * 1) Try G4xG8FastNativeV3 first (~100-200ms, zero WASM overhead).
 * 2) If status === "needs_ocr", automatically fall back to G4xG8ScanOcrV3 with Tesseract SIMD WASM.
 */
export async function runUnified(
  bytes: Uint8Array | Buffer,
  options: {
    fileName: string;
    mode?: string;
    docType?: string;
    maxOcrPages?: number;
    forceOcr?: boolean;
  } = { fileName: 'V3~auto~upload.pdf' },
): Promise<{
  stage: 'native' | 'ocr';
  nativeResult?: Record<string, unknown>;
  result: Record<string, unknown>;
}> {
  if (options.forceOcr) {
    const ocrRes = await runScanOcr(bytes, options);
    return { stage: 'ocr', result: ocrRes };
  }
  const nativeRes = await runNative(bytes, options);
  if (nativeRes.status === 'needs_ocr' || nativeRes.code === 'needs_ocr') {
    const ocrRes = await runScanOcr(bytes, options);
    return { stage: 'ocr', nativeResult: nativeRes, result: ocrRes };
  }
  return { stage: 'native', nativeResult: nativeRes, result: nativeRes };
}
