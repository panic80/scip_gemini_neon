import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestPdf } from './pdf-fixture-builder';
import { hasLocalOcrEngine } from './runner';
// @ts-expect-error ESM .mjs server module
import { createLabServer } from '../scripts/lab-server.mjs';

function hasPdftoppm(): boolean {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe('Milestone 6: Local Unified Auto-Detect Upload Lab Server', () => {
  let workDir = '';
  let corpusDir = '';
  let lab: { start: () => Promise<{ url: string; host: string; port: number }>; stop: () => Promise<void> };
  let baseUrl = '';

  beforeAll(async () => {
    workDir = mkdtempSync(join(tmpdir(), 'g4xg8-lab-spec-'));
    corpusDir = join(workDir, 'corpus');
    lab = createLabServer({ port: 0, corpusDir });
    const info = await lab.start();
    expect(info.host).toBe('127.0.0.1');
    baseUrl = info.url;
  });

  afterAll(async () => {
    if (lab) await lab.stop();
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it('serves the Lab UI HTML and health status bound to 127.0.0.1', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('G4xG8 Unified Auto-Detect Upload Lab');

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    expect(health.ok).toBe(true);
    expect(health.host).toBe('127.0.0.1');
    expect(health.hasNativeOsts).toBe(true);
    expect(health.hasScanOsts).toBe(true);
  });

  it('analyzes a digital PDF via FastNativeV3 and saves a deduplicated correction into corpusDir', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          'INVOICE',
          'Northstar Supply Inc.',
          'Invoice No: INV-2026-4410',
          'Date: 2026-11-19',
          'Subtotal: $200.00',
          'HST 13%: $26.00',
          'Total Due: $226.00',
        ],
      ],
    });
    const b64 = pdf.toString('base64');

    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'northstar-inv.pdf', base64: b64 }),
    });
    expect(analyzeRes.status).toBe(200);
    const analyzed = (await analyzeRes.json()) as {
      ok: boolean;
      stage: string;
      fileFormat: string;
      result: Record<string, unknown>;
    };
    expect(analyzed.ok).toBe(true);
    expect(analyzed.stage).toBe('native');
    expect(analyzed.fileFormat).toBe('pdf');
    expect(analyzed.result.kind).toBe('invoice');
    expect(analyzed.result.total).toBe(226);
    expect(analyzed.result.docNo).toBe('INV-2026-4410');

    // Save verified correction (and verify SHA-256 dedup on second save)
    const savePayload = {
      fileName: '../evil/northstar-inv.pdf',
      base64: b64,
      docClass: 'invoice',
      vendor: 'Northstar Supply Inc.',
      total: 226,
      tax: 26,
      docNo: 'INV-2026-4410',
      docDate: '2026-11-19',
    };
    const save1 = (await (
      await fetch(`${baseUrl}/api/save-correction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(savePayload),
      })
    ).json()) as { ok: boolean; deduplicated: boolean; savedRelPath: string };
    expect(save1.ok).toBe(true);
    expect(save1.deduplicated).toBe(false);
    expect(save1.savedRelPath).toMatch(/^data\/corpus\/invoice\/[a-f0-9]{12}-northstar-inv\.pdf$/);

    const save2 = (await (
      await fetch(`${baseUrl}/api/save-correction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(savePayload),
      })
    ).json()) as { ok: boolean; deduplicated: boolean };
    expect(save2.ok).toBe(true);
    expect(save2.deduplicated).toBe(true);
    expect(existsSync(join(corpusDir, 'field-labels.json'))).toBe(true);

    // Reject path-traversal class names
    const badRes = await fetch(`${baseUrl}/api/save-correction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...savePayload, docClass: '../etc' }),
    });
    expect(badRes.status).toBe(400);
  });

  it.skipIf(!hasLocalOcrEngine() || !hasPdftoppm())(
    'automatically falls back to ScanOcrV3 WASM when a PNG photo is uploaded to /api/analyze',
    async () => {
      const pdf = buildTestPdf({
        pages: [
          [
            'ESSO GAS STATION #112',
            'DATE: 2026-11-20',
            'PUMP 03  REGULAR',
            '40.000 L @ $1.600/L',
            'HST: $7.36',
            'TOTAL PAID $64.00',
          ],
        ],
      });
      const pdfPath = join(workDir, 'esso.pdf');
      const pngPrefix = join(workDir, 'esso');
      writeFileSync(pdfPath, pdf);
      execFileSync('pdftoppm', ['-png', '-r', '180', '-singlefile', pdfPath, pngPrefix], {
        stdio: 'ignore',
      });
      const pngB64 = readFileSync(`${pngPrefix}.png`).toString('base64');

      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: 'esso-photo.png', base64: pngB64 }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        ok: boolean;
        stage: string;
        fileFormat: string;
        previewDataUrl: string;
        result: Record<string, unknown>;
      };
      expect(body.ok).toBe(true);
      expect(body.stage).toBe('ocr');
      expect(body.fileFormat).toBe('png');
      expect(body.previewDataUrl.startsWith('data:image/png;base64,')).toBe(true);
      expect(body.result.kind).toBe('gas_receipt');
      expect(body.result.total).toBeCloseTo(64, 1);
    },
    30000,
  );
});
