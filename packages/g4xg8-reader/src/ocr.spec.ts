import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';
import { renderSyntheticDigitBitmap } from './digit-trainer';
import {
  hasLocalOcrEngine,
  loadScanOcrInternals,
  runNative,
  runScanOcr,
  runUnified,
} from './runner';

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

  it('splits 2 scanned gas receipts laid side-by-side on one flatbed page in auto mode with cropped previews', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(36, 70, 'PETRO-CANADA #412', 14),
          L(36, 100, 'DATE: 2026-11-03  08:14', 11),
          L(36, 128, 'PUMP 02  REGULAR UNLEADED', 11),
          L(36, 156, '42.500 L @ $1.600/L', 11),
          L(36, 184, 'SUBTOTAL $60.18', 11),
          L(36, 212, 'HST 13% $7.82', 11),
          L(36, 244, 'TOTAL PAID $68.00', 13),
          L(36, 274, 'FLEET CARD 1122 APPROVED', 11),

          L(345, 70, 'SHELL CANADA #908', 14),
          L(345, 100, 'DATE: 2026-11-09  16:30', 11),
          L(345, 128, 'PUMP 06  REGULAR UNLEADED', 11),
          L(345, 156, '32.100 L @ $1.632/L', 11),
          L(345, 184, 'SUBTOTAL $46.37', 11),
          L(345, 212, 'HST 13% $6.03', 11),
          L(345, 244, 'TOTAL PAID $52.40', 13),
          L(345, 274, 'FLEET CARD 4418 APPROVED', 11),
        ],
      ],
    });
    const png = pdfToImage(pdf, workDir, 'two-receipts-side-by-side', 'png');

    const unified = await runUnified(png, {
      fileName: 'V3~{"profile":"auto","returnCrops":true}~two-receipts-flatbed.png',
      mode: 'auto',
    });
    expect(unified.stage).toBe('ocr');
    const res = unified.result;
    expect(res.ok).toBe(true);
    expect(res.isPacket).toBe(true);
    expect(res.packetDocCount).toBe(2);
    expect(res.split).toBe(2);
    const docs = res.documents as {
      part?: number;
      parts?: number;
      box?: number[];
      cropPngB64?: string;
      kind: string;
      total: number;
      text: string;
    }[];
    expect(docs).toHaveLength(2);
    expect(docs[0].part).toBe(1);
    expect(docs[0].parts).toBe(2);
    expect(docs[0].kind).toBe('gas_receipt');
    expect(docs[0].total).toBeCloseTo(68.0, 1);
    expect(docs[0].box?.length).toBe(4);
    expect(Buffer.from(docs[0].cropPngB64 || '', 'base64').subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );

    expect(docs[1].part).toBe(2);
    expect(docs[1].parts).toBe(2);
    expect(docs[1].kind).toBe('gas_receipt');
    expect(docs[1].total).toBeCloseTo(52.4, 1);
    expect(docs[1].box?.length).toBe(4);
    expect(docs[0].text).not.toMatch(/SHELL/i);
    expect(docs[1].text).not.toMatch(/PETRO/i);
  }, 45000);

  it('uses connected-component fallback to split staggered receipts with overlapping X and Y projections (both auto and ARI-R modes)', async () => {
    // Receipt 1 spans X=[36..370] on its wide top header and Y=[60..420] on its body;
    // Receipt 2 sits at X=[310..580], Y=[270..560].
    // Neither a straight horizontal line nor a straight vertical line separates them,
    // proving the 2D connected-component clusterer + component mask isolates both cleanly.
    const pdf = buildTestPdf({
      pages: [
        [
          L(36, 65, 'PETRO-CANADA SERVICE STATION #412 TORONTO', 13),
          L(36, 95, '1040 BAY STREET NORTH', 11),
          L(36, 135, 'DATE: 2026-11-04', 11),
          L(36, 165, 'PUMP 01 UNLEADED', 11),
          L(36, 195, '40.000 L @ 1.600/L', 11),
          L(36, 225, 'SUBTOTAL $56.64', 11),
          L(36, 255, 'HST 13% $7.36', 11),
          L(36, 290, 'TOTAL PAID $64.00', 13),
          L(36, 325, 'CARD 1122 APPROVED', 11),

          L(325, 250, 'ESSO CIRCLE K #908', 13),
          L(325, 280, 'DATE: 2026-11-12', 11),
          L(325, 310, 'PUMP 04 DIESEL', 11),
          L(325, 340, '35.000 L @ 1.640/L', 11),
          L(325, 370, 'SUBTOTAL $50.80', 11),
          L(325, 400, 'HST 13% $6.60', 11),
          L(325, 435, 'TOTAL PAID $57.40', 13),
          L(325, 470, 'CARD 4418 APPROVED', 11),
        ],
      ],
    });
    const png = pdfToImage(pdf, workDir, 'staggered-cc-receipts', 'png');

    // 1. Auto mode
    const autoRes = await runScanOcr(png, {
      fileName: 'V3~{"profile":"auto"}~staggered-receipts.png',
      mode: 'auto',
    });
    expect(autoRes.ok).toBe(true);
    expect(autoRes.isPacket).toBe(true);
    expect(autoRes.packetDocCount).toBe(2);
    const docs = autoRes.documents as { kind: string; total: number; text: string }[];
    const totals = docs.map((d) => Math.round(d.total * 100) / 100).sort((a, b) => a - b);
    expect(totals).toEqual([57.4, 64]);

    // 2. ARI-R receipt mode (also verifies isolated per-part extraction)
    const ariRes = await runScanOcr(png, {
      fileName: 'ARI-R~staggered-receipts.png',
      mode: 'auto',
    });
    expect(ariRes.ok).toBe(true);
    expect(ariRes.split).toBe(2);
    const read = ariRes.read as { kind: string; vtotal?: number }[];
    expect(read).toHaveLength(2);
    const ariTotals = read.map((r) => Math.round((r.vtotal || 0) * 100) / 100).sort((a, b) => a - b);
    expect(ariTotals).toEqual([57.4, 64]);
  }, 45000);
});

// Pure-Node RGB PNG encoder for synthetic boxed-form / blue-pen / cursive-box fixtures
function crc32Buf(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32Buf(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodeRgbPng(width: number, height: number, rgb: Uint8Array, dpi = 180): Buffer {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    Buffer.from(rgb.subarray(y * width * 3, (y + 1) * width * 3)).copy(raw, y * stride + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const phys = Buffer.alloc(9);
  const ppm = Math.round(dpi / 0.0254);
  phys.writeUInt32BE(ppm, 0);
  phys.writeUInt32BE(ppm, 4);
  phys[8] = 1;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('pHYs', phys),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildBluePenPdf(): Buffer {
  // Minimal 1-page uncompressed PDF containing a shaded gray box + medium-blue pen text (tests real libjpeg YCbCr decoding)
  const stream = [
    'q 0.72 0.72 0.72 rg 40 660 220 48 re f Q',
    'q 0.22 0.34 0.78 rg BT /F1 18 Tf 58 676 Td (3658) Tj ET Q',
    'q 0 0 0 rg BT /F1 12 Tf 40 730 Td (DND 645 FUND CENTRE TEST) Tj ET Q',
  ].join('\n');
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${o}\n`;
  }
  const xrefOff = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOff}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

function drawRectRgb(
  rgb: Uint8Array,
  pw: number,
  ph: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thick = 2,
  color: [number, number, number] = [15, 15, 15],
): void {
  const put = (x: number, y: number): void => {
    if (x < 0 || x >= pw || y < 0 || y >= ph) return;
    const o = (y * pw + x) * 3;
    rgb[o] = color[0];
    rgb[o + 1] = color[1];
    rgb[o + 2] = color[2];
  };
  for (let t = 0; t < thick; t++) {
    for (let x = x0; x <= x1; x++) {
      put(x, y0 + t);
      put(x, y1 - t);
    }
    for (let y = y0; y <= y1; y++) {
      put(x0 + t, y);
      put(x1 - t, y);
    }
  }
}

function makeTestRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Milestone 5 (Tasks 7–8): Grid-Line Removal, Blue Pen Separation, Cell-Crop Re-OCR & Review Thumbnails', () => {
  it('removes continuous printed form grid lines while preserving crossing pen/digit strokes and leaving plain text untouched', () => {
    const { removeFormGridLinesDetailed } = loadScanOcrInternals();
    const W = 240;
    const H = 140;
    const data = new Uint8Array(W * H);

    // Draw a 180x70 rectangular form box (2px thick borders)
    for (let x = 30; x <= 210; x++) {
      data[30 * W + x] = 1;
      data[31 * W + x] = 1;
      data[100 * W + x] = 1;
      data[101 * W + x] = 1;
    }
    for (let y = 30; y <= 101; y++) {
      data[y * W + 30] = 1;
      data[y * W + 31] = 1;
      data[y * W + 209] = 1;
      data[y * W + 210] = 1;
    }
    // Draw a vertical digit stem crossing RIGHT THROUGH the bottom horizontal border at x = 90..92
    for (let y = 78; y <= 112; y++) {
      data[y * W + 90] = 1;
      data[y * W + 91] = 1;
      data[y * W + 92] = 1;
    }
    // Draw a horizontal pen stroke crossing RIGHT THROUGH the right vertical border at y = 60..62
    for (let x = 195; x <= 224; x++) {
      data[60 * W + x] = 1;
      data[61 * W + x] = 1;
      data[62 * W + x] = 1;
    }

    const res = removeFormGridLinesDetailed({ width: W, height: H, dpi: 200, data });
    expect(res.removedH).toBeGreaterThanOrEqual(2);
    expect(res.removedV).toBeGreaterThanOrEqual(2);

    // Open box line segments (away from crossing strokes) must be erased
    expect(res.bit.data[30 * W + 120]).toBe(0);
    expect(res.bit.data[100 * W + 140]).toBe(0);
    expect(res.bit.data[60 * W + 30]).toBe(0);
    // Box corners must vanish cleanly
    expect(res.bit.data[30 * W + 30]).toBe(0);
    expect(res.bit.data[100 * W + 210]).toBe(0);
    // Crossing digit stem on the bottom horizontal line must remain 100% intact (not sliced!)
    expect(res.bit.data[100 * W + 91]).toBe(1);
    expect(res.bit.data[101 * W + 91]).toBe(1);
    // Crossing stroke on the right vertical line must remain intact
    expect(res.bit.data[61 * W + 209]).toBe(1);
    expect(res.bit.data[61 * W + 210]).toBe(1);

    // Plain short text strokes without long lines must remain bit-for-bit untouched
    const plain = new Uint8Array(W * H);
    for (let y = 50; y < 70; y++) {
      for (let x = 40; x < 54; x++) plain[y * W + x] = 1;
    }
    const plainRes = removeFormGridLinesDetailed({ width: W, height: H, dpi: 200, data: plain });
    expect(plainRes.removedH).toBe(0);
    expect(plainRes.removedV).toBe(0);
    expect(plainRes.bit.data).toEqual(plain);
  });

  it('extracts blue pen strokes cleanly over a shaded gray form box while rejecting solid blue banners', () => {
    const { decodePngToGray, adaptiveThresholdBradleyRoth, extractColorInkMask } =
      loadScanOcrInternals();
    const W = 260;
    const H = 180;
    const rgb = new Uint8Array(W * H * 3);
    // Fill white page
    rgb.fill(245);
    // Solid blue header banner at top (y=0..46, x=0..259) — should be suppressed as a solid region
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 3;
        rgb[o] = 35;
        rgb[o + 1] = 85;
        rgb[o + 2] = 175;
      }
    }
    // Shaded gray form box (y=70..140, x=20..240)
    for (let y = 70; y < 140; y++) {
      for (let x = 20; x < 240; x++) {
        const o = (y * W + x) * 3;
        rgb[o] = 172;
        rgb[o + 1] = 172;
        rgb[o + 2] = 172;
      }
    }
    // Faint medium-blue ballpoint pen stroke ("7") inside the shaded gray box (low luminance delta vs gray, high blue chroma!)
    const drawBlue = (x: number, y: number): void => {
      const o = (y * W + x) * 3;
      rgb[o] = 115;
      rgb[o + 1] = 138;
      rgb[o + 2] = 198;
    };
    for (let x = 90; x <= 118; x++) {
      drawBlue(x, 90);
      drawBlue(x, 91);
    }
    for (let dy = 0; dy < 34; dy++) {
      const x = Math.round(118 - dy * 0.45);
      drawBlue(x, 91 + dy);
      drawBlue(x + 1, 91 + dy);
    }

    const png = encodeRgbPng(W, H, rgb, 180);
    const gray = decodePngToGray(png);
    expect(gray.colorInk).toBeDefined();

    const rawBit = adaptiveThresholdBradleyRoth(gray);
    const enh = extractColorInkMask(gray, rawBit);
    expect(enh.colorInkPx).toBeGreaterThan(40);
    // Blue pen pixels inside the shaded gray box MUST be rescued as ink=1 and flagged in colorInk
    expect(enh.bit.data[90 * W + 104]).toBe(1);
    expect(enh.bit.colorInk?.[90 * W + 104]).toBe(1);
    // Solid blue header banner tile must NOT be marked as pen colorInk
    expect(enh.bit.colorInk?.[20 * W + 100]).toBe(0);
  });

  it.skipIf(!hasPdftoppm())(
    'extracts blue pen colorInk from real libjpeg-compressed 4:2:0 YCbCr JPEG photos',
    () => {
      const workDir = mkdtempSync(join(tmpdir(), 'g4xg8-jpg-pen-'));
      try {
        const jpg = pdfToImage(buildBluePenPdf(), workDir, 'blue-pen', 'jpeg');
        const { decodeJpegToGray, adaptiveThresholdBradleyRoth, extractColorInkMask } =
          loadScanOcrInternals();
        const gray = decodeJpegToGray(jpg);
        expect(gray.colorInk).toBeDefined();
        const enh = extractColorInkMask(gray, adaptiveThresholdBradleyRoth(gray));
        expect(enh.colorInkPx).toBeGreaterThan(80);
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(!CAN_RUN_OCR)(
    'OCRs a boxed GC 111 form with grid-line removal, rescues blue-pen handwritten GL digits, and emits reviewCrops + needsReview for illegible cursive boxes',
    async () => {
      const workDir = mkdtempSync(join(tmpdir(), 'g4xg8-m5-ocr-'));
      try {
        const formPdf = buildTestPdf({
          pages: [
            [
              L(50, 56, 'GC 111 (2024-06)   GOVERNMENT OF CANADA PURCHASE ORDER', 13),
              L(54, 100, 'Purchase Order No:   4500882314', 12),
              L(54, 134, 'Date of Issue:   2026-11-18', 12),
              L(54, 174, 'Fund Centre:   3658', 12),
              L(246, 174, 'Cost Centre:   3658JC', 12),
              L(428, 174, 'GL:', 12), // leave GL value blank in PDF so we handwrite "52110" in blue pen over shaded gray!
              L(54, 224, 'Supplier:', 12), // leave Supplier value blank so we draw an illegible cursive squiggle
              L(54, 276, 'Total:   $565.00', 13),
            ],
          ],
        });

        const pdfPath = join(workDir, 'boxed-gc111.pdf');
        writeFileSync(pdfPath, formPdf);
        const ppmPrefix = join(workDir, 'boxed-gc111-ppm');
        execFileSync('pdftoppm', ['-r', '180', '-singlefile', pdfPath, ppmPrefix], {
          stdio: 'ignore',
        });
        const ppm = readFileSync(`${ppmPrefix}.ppm`);
        let hdrEnd = 0;
        let newlines = 0;
        for (let i = 0; i < ppm.length && newlines < 3; i++) {
          if (ppm[i] === 0x0a) {
            newlines++;
            hdrEnd = i + 1;
          }
        }
        const hdrLines = ppm.subarray(0, hdrEnd).toString('ascii').trim().split(/\s+/);
        const pw = Number(hdrLines[1]);
        const ph = Number(hdrLines[2]);
        const rgb = new Uint8Array(ppm.subarray(hdrEnd));
        const px = (pt: number): number => Math.round((pt * 180) / 72);

        // Shade the entire GL cell light gray (RGB 196,196,196, matching real GC 111 shaded financial coding boxes)
        // preserving dark printed "GL:" pixels, then draw black grid boxes & blue pen digits
        const glX0 = px(420);
        const glY0 = px(150);
        const glX1 = px(568);
        const glY1 = px(192);
        for (let y = glY0; y <= glY1; y++) {
          for (let x = glX0; x <= glX1; x++) {
            const o = (y * pw + x) * 3;
            if (rgb[o] > 200 && rgb[o + 1] > 200 && rgb[o + 2] > 200) {
              rgb[o] = 196;
              rgb[o + 1] = 196;
              rgb[o + 2] = 196;
            }
          }
        }

        // Draw crisp 2px printed black form grid boxes around every row/field (tall enough >= 45px vertical & >= 65px horizontal)
        drawRectRgb(rgb, pw, ph, px(44), px(78), px(568), px(114), 2); // PO row
        drawRectRgb(rgb, pw, ph, px(44), px(114), px(568), px(150), 2); // Date row
        drawRectRgb(rgb, pw, ph, px(44), px(150), px(236), px(192), 2); // Fund Centre box
        drawRectRgb(rgb, pw, ph, px(236), px(150), px(420), px(192), 2); // Cost Centre box
        drawRectRgb(rgb, pw, ph, px(420), px(150), px(568), px(192), 2); // GL box
        drawRectRgb(rgb, pw, ph, px(44), px(192), px(568), px(244), 2); // Supplier box
        drawRectRgb(rgb, pw, ph, px(44), px(244), px(568), px(294), 2); // Total box

        // Handwrite "52110" in blue ballpoint pen inside the shaded GL box (slightly touching/crossing bottom border!)
        const penRng = makeTestRng(7711);
        let curX = px(464);
        const basePenY = px(185);
        for (const ch of '52110') {
          const bmp = renderSyntheticDigitBitmap(Number(ch), penRng, true);
          const y0 = basePenY - bmp.h;
          for (let y = 0; y < bmp.h; y++) {
            for (let x = 0; x < bmp.w; x++) {
              if (!bmp.data[y * bmp.w + x]) continue;
              const dx = curX + x;
              const dy = y0 + y;
              if (dx >= 0 && dx < pw && dy >= 0 && dy < ph) {
                const o = (dy * pw + dx) * 3;
                rgb[o] = 35;
                rgb[o + 1] = 68;
                rgb[o + 2] = 182;
              }
            }
          }
          curX += bmp.w + 8;
        }

        // Draw an illegible wavy blue-pen cursive scribble in the Supplier box
        const sx0 = px(150);
        const sx1 = px(350);
        const syMid = px(218);
        for (let x = sx0; x <= sx1; x++) {
          const y1 = Math.round(syMid + Math.sin(x * 0.28) * 14 + Math.cos(x * 0.11) * 7);
          const y2 = Math.round(syMid + Math.cos(x * 0.22) * 10);
          for (const cy of [y1, y2]) {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                const pxC = x + dx;
                const pyC = cy + dy;
                if (pxC >= 0 && pxC < pw && pyC >= 0 && pyC < ph) {
                  const o = (pyC * pw + pxC) * 3;
                  rgb[o] = 28;
                  rgb[o + 1] = 62;
                  rgb[o + 2] = 178;
                }
              }
            }
          }
        }
        const penPng = encodeRgbPng(pw, ph, rgb, 180);

        const res = await runScanOcr(penPng, {
          fileName: 'V3~{"profile":"auto","returnCrops":true}~boxed-gc111-pen.png',
          mode: 'auto',
          fresh: true,
        });

        expect(res.ok).toBe(true);
        expect(res.kind).toBe('gc111');
        const form = res.form as { no?: string; data?: Record<string, string> };
        expect(form?.no).toBe('GC 111');
        expect(form?.data?.poNumber).toBe('4500882314');
        expect(form?.data?.costCentre).toBe('3658JC');
        expect(form?.data?.fundCentre).toBe('3658');
        expect(form?.data?.gl).toBe('52110');
        expect(res.total).toBeCloseTo(565, 1);

        // Vision pipeline removed printed grid lines and extracted blue pen strokes
        const vision = res.vision as {
          removedHLines?: number;
          removedVLines?: number;
          colorInkPx?: number;
          reocrCells?: number;
        };
        expect(vision?.removedHLines ?? 0).toBeGreaterThanOrEqual(4);
        expect(vision?.removedVLines ?? 0).toBeGreaterThanOrEqual(2);
        expect(vision?.colorInkPx ?? 0).toBeGreaterThan(200);

        // Illegible cursive squiggle in the Supplier box must emit a review crop thumbnail + needsReview
        expect(res.needsReview).toBe(true);
        const crops = res.reviewCrops as {
          field: string;
          box: number[];
          conf: number;
          cropPngB64: string;
          needsReview: boolean;
        }[];
        expect(Array.isArray(crops)).toBe(true);
        const vendorCrop = crops.find((c) => c.field === 'vendor');
        expect(vendorCrop).toBeDefined();
        expect(vendorCrop?.needsReview).toBe(true);
        expect(vendorCrop?.box.length).toBe(4);
        const cropPngBytes = Buffer.from(vendorCrop?.cropPngB64 || '', 'base64');
        expect(cropPngBytes.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      } finally {
        rmSync(workDir, { recursive: true, force: true });
      }
    },
    45000,
  );

  it('normalizes classifyOrientation90 across aspect ratios and sets safe ARI-R/auto time budgets with nextPending chunking', async () => {
    const internals = loadScanOcrInternals();

    // Narrow upright receipt (480x1200) with horizontal text-like rows -> must return 0
    const W = 480;
    const H = 1200;
    const uprightData = new Uint8Array(W * H);
    for (let line = 0; line < 22; line++) {
      const y0 = 80 + line * 48;
      for (let y = y0; y < y0 + 16; y++) {
        for (let x = 48; x < W - 48; x++) {
          if ((x >> 3) % 5 !== 0) uprightData[y * W + x] = 1;
        }
      }
    }
    const upright = { width: W, height: H, dpi: 200, data: uprightData };
    expect(internals.classifyOrientation90(upright)).toBe(0);

    // Exact 90-degree sideways rotation (1200x480) -> must return 90 (previously biased to 0 by W/H ratio)
    const sideways = internals.rotateBit(upright, 90);
    expect(sideways.width).toBe(H);
    expect(sideways.height).toBe(W);
    expect(internals.classifyOrientation90(sideways)).toBe(90);

    // Safe default time budgets keep single Office Scripts runs under Power Apps' 120s timeout
    expect(internals.parseV3Options('1*', 'ARI-R~receipts.pdf', '').timeBudgetMs).toBe(38000);
    expect(internals.parseV3Options('auto', 'V3~{"profile":"auto"}~receipts.pdf', '').timeBudgetMs).toBe(42000);
    expect(
      internals.parseV3Options('1*', 'ARI-R~receipts.pdf', '', 0, '{"timeBudgetMs":12000}').timeBudgetMs,
    ).toBe(12000);

    // Tight budget on a 2-receipt ARI-R scan must yield next=2 so Power Apps continuation picks up part 2
    const twoPdf = buildTestPdf({
      pages: [
        [
          L(36, 70, 'PETRO-CANADA #4412', 13),
          L(36, 102, '1040 BAY STREET NORTH', 11),
          L(36, 134, 'DATE: 2026-10-14', 11),
          L(36, 166, 'PUMP 02 REGULAR', 11),
          L(36, 198, '38.200 L @ 1.530/L', 11),
          L(36, 230, 'SUBTOTAL $51.73', 11),
          L(36, 262, 'HST 13% $6.72', 11),
          L(36, 296, 'TOTAL PAID $58.45', 13),
          L(36, 330, 'CARD 1122 APPROVED', 11),
          L(340, 70, 'SHELL STATION #109', 13),
          L(340, 102, '2200 YONGE STREET', 11),
          L(340, 134, 'DATE: 2026-10-15', 11),
          L(340, 166, 'PUMP 04 DIESEL', 11),
          L(340, 198, '41.100 L @ 1.749/L', 11),
          L(340, 230, 'SUBTOTAL $63.63', 11),
          L(340, 262, 'HST 13% $8.27', 11),
          L(340, 296, 'TOTAL PAID $71.90', 13),
          L(340, 330, 'CARD 4418 APPROVED', 11),
        ],
      ],
    });
    const scanWorkDir = mkdtempSync(join(tmpdir(), 'g4xg8-budget-test-'));
    try {
      const scanPng = pdfToImage(twoPdf, scanWorkDir, 'two-receipts', 'png');
      const chunked = await runScanOcr(scanPng, {
        fileName: 'ARI-R~two-receipts.png',
        mode: '1*',
        docType: '{"timeBudgetMs":1}',
        fresh: true,
      });
      expect(chunked.split).toBe(2);
      expect(chunked.next).toBe(2);
      expect(Array.isArray(chunked.read)).toBe(true);
      expect((chunked.read as unknown[]).length).toBe(1);

      // Tight budget in V3~auto~ on a 2-receipt scan must stop after tryAutoSplit rather than running a second full-page pass
      const autoTight = await runScanOcr(scanPng, {
        fileName: 'V3~{"profile":"auto","timeBudgetMs":1}~two-receipts.png',
        mode: 'auto',
      });
      expect(autoTight.ok).toBe(true);
      expect((autoTight.telemetry as { ocrMs?: number })?.ocrMs ?? 999999).toBeLessThan(8000);
    } finally {
      rmSync(scanWorkDir, { recursive: true, force: true });
    }
  }, 30000);
});
