import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  type CompactMlDigitModel,
  normalizeGlyphTo16x16,
  predictDigitMlp,
  renderSyntheticDigitBitmap,
  trainHandwrittenDigitModel,
  unpackDigitModel,
} from './digit-trainer';
import { buildTestPdf } from './pdf-fixture-builder';
import { loadScanOcrInternals } from './runner';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function composeSequenceBitmap(
  tokens: string,
  seed: number,
  gapPx = 6,
): { width: number; height: number; dpi: number; data: Uint8Array } {
  const rng = makeRng(seed);
  const parts: { kind: 'digit' | 'dot' | 'hyphen'; data?: Uint8Array; w: number; h: number }[] = [];
  for (const ch of tokens) {
    if (ch >= '0' && ch <= '9') {
      const bmp = renderSyntheticDigitBitmap(Number(ch), rng, true);
      parts.push({ kind: 'digit', data: bmp.data, w: bmp.w, h: bmp.h });
    } else if (ch === '.') {
      parts.push({ kind: 'dot', w: 4, h: 4 });
    } else if (ch === '-') {
      parts.push({ kind: 'hyphen', w: 12, h: 3 });
    }
  }
  const pad = 10;
  const maxH = Math.max(24, ...parts.map((p) => p.h));
  const totalW =
    pad * 2 + parts.reduce((acc, p, idx) => acc + p.w + (idx > 0 ? gapPx : 0), 0);
  const totalH = maxH + pad * 2;
  const canvas = new Uint8Array(totalW * totalH);
  let curX = pad;
  const baseY = pad + maxH;
  for (const p of parts) {
    if (p.kind === 'digit' && p.data) {
      const y0 = baseY - p.h;
      for (let y = 0; y < p.h; y++) {
        for (let x = 0; x < p.w; x++) {
          if (p.data[y * p.w + x]) canvas[(y0 + y) * totalW + (curX + x)] = 1;
        }
      }
    } else if (p.kind === 'dot') {
      const y0 = baseY - 4;
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) canvas[(y0 + y) * totalW + (curX + x)] = 1;
      }
    } else if (p.kind === 'hyphen') {
      const y0 = Math.round(pad + maxH * 0.5) - 1;
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < p.w; x++) canvas[(y0 + y) * totalW + (curX + x)] = 1;
      }
    }
    curX += p.w + gapPx;
  }
  return { width: totalW, height: totalH, dpi: 200, data: canvas };
}

function hasPdftoppm(): boolean {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe('Milestone 5 / Task 9: Embedded Handwritten Digit Recognizer MLP', () => {
  it('stores a strictly numeric (< 20 KB, zero PII) quantized MLP with >= 92% held-out accuracy', () => {
    const modelPath = resolve(PKG_ROOT, 'src/ml-digit-model.json');
    const raw = readFileSync(modelPath, 'utf8');
    const bytes = Buffer.byteLength(raw, 'utf8');
    expect(bytes).toBeLessThan(20 * 1024);

    const model = JSON.parse(raw) as CompactMlDigitModel;
    expect(model.inSize).toBe(256);
    expect(model.hiddenSize).toBe(48);
    expect(model.numClasses).toBe(10);
    expect(model.meta?.valAccuracy ?? 0).toBeGreaterThanOrEqual(0.92);

    // Independent unseen validation sweep (different seed than trainer)
    const unpacked = unpackDigitModel(model);
    const rng = makeRng(99887766);
    let ok = 0;
    const total = 500;
    for (let i = 0; i < total; i++) {
      const d = i % 10;
      const bmp = renderSyntheticDigitBitmap(d, rng, true);
      const pred = predictDigitMlp(unpacked, normalizeGlyphTo16x16(bmp.data, bmp.w, bmp.h));
      if (pred.digit === d) ok++;
    }
    expect(ok / total).toBeGreaterThanOrEqual(0.92);
  });

  it('keeps compiled dist/G4xG8ScanOcrV3.osts under 500 KB with embedded digit MLP', () => {
    const ostsPath = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.osts');
    const st = statSync(ostsPath);
    expect(st.size).toBeLessThan(500 * 1024);
  });

  it('segments and recognizes multi-digit pen numbers, decimal amounts, hyphens, and touching digits in < 5 ms', () => {
    const { recognizeHandwrittenDigitsMlp } = loadScanOcrInternals();

    const cases: { seq: string; kind: 'digits' | 'money' | 'date'; gap?: number; seed: number }[] = [
      { seq: '3658', kind: 'digits', seed: 101 },
      { seq: '52110', kind: 'digits', seed: 202 },
      { seq: '4500882314', kind: 'digits', seed: 303 },
      { seq: '69.23', kind: 'money', seed: 404 },
      { seq: '1250.50', kind: 'money', seed: 505 },
      { seq: '2026-11-24', kind: 'date', seed: 606 },
      { seq: '7048', kind: 'digits', gap: -1, seed: 707 }, // slightly touching digits
    ];

    // Warm up JIT once
    recognizeHandwrittenDigitsMlp(composeSequenceBitmap('1234', 99), 'digits');

    for (const tc of cases) {
      const bmp = composeSequenceBitmap(tc.seq, tc.seed, tc.gap ?? 6);
      const res = recognizeHandwrittenDigitsMlp(bmp, tc.kind);
      expect(res.text).toBe(tc.seq);
      expect(res.conf).toBeGreaterThanOrEqual(75);
      expect(res.ms).toBeLessThan(15); // typical < 2 ms; allow small CI jitter
    }

    // Strict latency check averaged over 10 numeric cells (< 5 ms/cell)
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) {
      recognizeHandwrittenDigitsMlp(composeSequenceBitmap('36580', 800 + i), 'digits');
    }
    const avgMs = (performance.now() - t0) / 10;
    expect(avgMs).toBeLessThan(5);
  });

  it.skipIf(!hasPdftoppm())(
    'generalizes to out-of-distribution pdftoppm-rendered Helvetica PDF digits never seen during training',
    () => {
      const workDir = mkdtempSync(join(tmpdir(), 'g4xg8-digit-ood-'));
      try {
        const pdf = buildTestPdf({
          pages: [[{ x: 40, y: 740, text: '52110', size: 18 }]],
        });
        const pdfPath = join(workDir, 'digits.pdf');
        const outPrefix = join(workDir, 'digits');
        writeFileSync(pdfPath, pdf);
        execFileSync('pdftoppm', ['-png', '-r', '180', '-singlefile', pdfPath, outPrefix], {
          stdio: 'ignore',
        });
        const png = readFileSync(`${outPrefix}.png`);
        const { decodePngToGray, adaptiveThresholdBradleyRoth, recognizeHandwrittenDigitsMlp } =
          loadScanOcrInternals();
        const bit = adaptiveThresholdBradleyRoth(decodePngToGray(png));
        // Tight-crop around the rendered digits
        let x0 = bit.width;
        let y0 = bit.height;
        let x1 = 0;
        let y1 = 0;
        for (let y = 0; y < bit.height; y++) {
          for (let x = 0; x < bit.width; x++) {
            if (bit.data[y * bit.width + x]) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        const cw = x1 - x0 + 13;
        const ch = y1 - y0 + 13;
        const crop = new Uint8Array(cw * ch);
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            crop[(y - y0 + 6) * cw + (x - x0 + 6)] = bit.data[y * bit.width + x];
          }
        }
        const res = recognizeHandwrittenDigitsMlp(
          { width: cw, height: ch, dpi: 180, data: crop },
          'digits',
        );
        expect(res.text).toBe('52110');
        expect(res.conf).toBeGreaterThanOrEqual(70);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
  );

  it('trains fast and reproducibly via trainHandwrittenDigitModel()', () => {
    const trained = trainHandwrittenDigitModel({
      samplesPerDigit: 220,
      valPerDigit: 60,
      epochs: 14,
      seed: 4242,
    });
    expect(trained.valAccuracy).toBeGreaterThanOrEqual(0.92);
    expect(trained.jsonBytes).toBeLessThan(20 * 1024);
  }, 15000);
});
