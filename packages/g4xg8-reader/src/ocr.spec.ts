import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';
import { hasLocalOcrEngine, runNative, runScanOcr, runUnified } from './runner';

const L = (x: number, topY: number, text: string, size = 12): TextLineSpec => ({
  x,
  y: Math.max(24, 792 - topY),
  text,
  size,
});

function hasPdftoppm(): boolean {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function pdfToImage(pdfBytes: Buffer, workDir: string, stem: string, format: 'png' | 'jpeg'): Buffer {
  const pdfPath = join(workDir, `${stem}.pdf`);
  const outPrefix = join(workDir, stem);
  writeFileSync(pdfPath, pdfBytes);
  const flag = format === 'png' ? '-png' : '-jpeg';
  execFileSync('pdftoppm', [flag, '-r', '180', '-singlefile', pdfPath, outPrefix], {
    stdio: 'ignore',
  });
  const ext = format === 'png' ? 'png' : 'jpg';
  return readFileSync(`${outPrefix}.${ext}`);
}

const CAN_RUN_OCR = hasLocalOcrEngine() && hasPdftoppm();

describe.skipIf(!CAN_RUN_OCR)('Milestone 4: Unified ScanOcrV3 (real Tesseract SIMD WASM)', () => {
  let workDir = '';

  beforeAll(() => {
    workDir = mkdtempSync(join(tmpdir(), 'g4xg8-ocr-test-'));
  });

  afterAll(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it('auto-routes a JPEG picture gas receipt through FastNativeV3 (needs_ocr) -> ScanOcrV3 WASM -> Milestone 1+2', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(60, 70, 'SHELL CANADA #2041', 16),
          L(60, 102, '1420 YONGE ST, TORONTO ON', 12),
          L(60, 134, 'DATE: 2026-11-19   14:25', 12),
          L(60, 168, 'PUMP 04  REGULAR UNLEADED', 12),
          L(60, 198, '42.500 L @ $1.629/L', 12),
          L(60, 232, 'SUBTOTAL              $61.27', 12),
          L(60, 260, 'HST 13%                $7.96', 12),
          L(60, 294, 'TOTAL PAID            $69.23', 14),
          L(60, 330, 'FLEET CARD ENDING 4418', 12),
        ],
      ],
    });
    const jpg = pdfToImage(pdf, workDir, 'shell-receipt', 'jpeg');

    // Stage 1: FastNativeV3 immediately signals needs_ocr
    const fast = await runNative(jpg, { fileName: 'V3~auto~shell-receipt.jpg', mode: 'auto' });
    expect(fast.ok).toBe(false);
    expect(fast.status).toBe('needs_ocr');
    expect(fast.format).toBe('jpeg');

    // Unified flow automatically falls back to ScanOcrV3 with real WASM
    const unified = await runUnified(jpg, {
      fileName: 'V3~{"profile":"auto","returnCrops":true}~shell-receipt.jpg',
      mode: 'auto',
    });
    expect(unified.stage).toBe('ocr');
    const res = unified.result;
    expect(res.ok).toBe(true);
    expect(res.source).toBe('ocr');
    expect(res.kind).toBe('gas_receipt');
    expect((res.ml as { kind?: string })?.kind).toBe('gas_receipt');
    expect(res.total).toBeCloseTo(69.23, 1);
    expect(res.docDate).toBe('2026-11-19');
    expect(String(res.vendor)).toMatch(/SHELL/i);
    const fr = res.fuelReceipt as Record<string, unknown>;
    expect(fr).toBeTruthy();
    expect(Number(fr.litres)).toBeCloseTo(42.5, 1);
    const dl = res.debugLayout as { spans?: unknown[]; fieldBoxes?: unknown[] };
    expect(dl?.spans?.length).toBeGreaterThan(5);
    expect(dl?.fieldBoxes?.length).toBeGreaterThan(0);
  }, 30000);

  it('OCRs a rasterized PNG GC 111 Purchase Order photo via ScanOcrV3 and classifies + extracts PO fields', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(50, 56, 'GC 111 (2024-06)   GOVERNMENT OF CANADA PURCHASE ORDER', 13),
          L(50, 92, 'Purchase Order No: 4500882314', 12),
          L(50, 120, 'Date of Issue: 2026-11-18', 12),
          L(50, 148, 'Requisition No: DND-2227-9041', 12),
          L(50, 178, 'Supplier: Canadian Tactical Gear Corp.', 12),
          L(50, 210, 'Fund Centre: 3658   Cost Centre: 3658JC   GL: 52110', 12),
          L(50, 246, '4   Modular Radio Pouches   $125.00   $500.00', 12),
          L(50, 286, 'Subtotal: $500.00', 12),
          L(50, 314, 'HST 13%: $65.00', 12),
          L(50, 344, 'Total: $565.00', 14),
        ],
      ],
    });
    const png = pdfToImage(pdf, workDir, 'gc111-photo', 'png');
    const res = await runScanOcr(png, { fileName: 'V3~auto~gc111-photo.png', mode: 'auto' });

    expect(res.ok).toBe(true);
    expect(res.source).toBe('ocr');
    expect(res.kind).toBe('gc111');
    const form = res.form as { no?: string; data?: Record<string, string> };
    expect(form?.no).toBe('GC 111');
    expect(form?.data?.poNumber).toBe('4500882314');
    expect(form?.data?.costCentre).toBe('3658JC');
    expect(res.total).toBeCloseTo(565, 1);
  }, 30000);

  it('OCRs a rasterized PNG DND 645 MSE Requisition photo via ScanOcrV3 and identifies DND 645 via Milestone 1', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(50, 56, 'DND 645   REQUISITION FOR MOBILE SUPPORT EQUIPMENT', 13),
          L(50, 92, 'Detail Number: 2026-084', 12),
          L(50, 120, 'Requesting Unit: 32 CBG HQ', 12),
          L(50, 148, 'Report Date: 2026-11-24   Return Date: 2026-11-26', 12),
          L(50, 178, 'Vehicle Type: SMP Cargo Truck   Quantity: 2', 12),
          L(50, 210, 'Destination: CFB Borden Training Area', 12),
          L(50, 240, 'Fund Centre: 3658   Cost Centre: 3658JC', 12),
        ],
      ],
    });
    const png = pdfToImage(pdf, workDir, 'dnd645-photo', 'png');
    const res = await runScanOcr(png, { fileName: 'V3~auto~dnd645-photo.png', mode: 'auto' });

    expect(res.ok).toBe(true);
    expect(res.source).toBe('ocr');
    expect(res.kind).toBe('form');
    const form = res.form as { no?: string; title?: string };
    expect(form?.no).toContain('645');
    expect((res.ml as { kind?: string })?.kind).toBe('dnd645');
  }, 30000);
});
