import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CompactMlRowModel } from './line-item-trainer';
import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';
import { runNative } from './runner';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');

const L = (x: number, topY: number, text: string, size = 10): TextLineSpec => ({
  x,
  y: Math.max(24, 792 - topY),
  text,
  size,
});

describe('Milestone 3 (Task 11): Embedded ML Line-Item Row Classifier', () => {
  it('stores a strictly numeric (< 15 KB, zero PII) row model with >= 90% 4-fold CV macro F1', () => {
    const modelPath = resolve(PKG_ROOT, 'src/ml-row-model.json');
    const raw = readFileSync(modelPath, 'utf8');
    const model = JSON.parse(raw) as CompactMlRowModel;
    const compactBytes = Buffer.byteLength(JSON.stringify(model), 'utf8');

    expect(compactBytes).toBeLessThan(15 * 1024);
    expect(model.classes).toEqual(['table_header', 'line_item', 'totals_block', 'footer_noise']);
    expect(model.featureNames.length).toBe(20);
    expect(model.weights.length).toBe(4);
    expect(model.meta.cvMacroF1).toBeGreaterThanOrEqual(0.9);
    // Pure numeric features only — no text vocabulary
    expect((model as unknown as Record<string, unknown>).vocab).toBeUndefined();
  });

  it('embeds ML_ROW_MODEL in both FastNativeV3.osts and ScanOcrV3.osts while keeping ScanOcrV3 < 500 KB', () => {
    const nativeOsts = JSON.parse(
      readFileSync(resolve(PKG_ROOT, 'dist/G4xG8FastNativeV3.osts'), 'utf8'),
    ) as { body: string };
    const scanPath = resolve(PKG_ROOT, 'dist/G4xG8ScanOcrV3.osts');
    const scanOsts = JSON.parse(readFileSync(scanPath, 'utf8')) as { body: string };

    expect(nativeOsts.body).toContain('ml-rows-v1.0-');
    expect(scanOsts.body).toContain('ml-rows-v1.0-');
    expect(statSync(scanPath).size).toBeLessThan(500 * 1024);
  });

  it('keeps genuine line items and blocks addresses, legal terms, remittance footers, and subtotals from leaking into items[] (header table)', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(45, 50, 'APEX FIELD LOGISTICS INC.', 14),
          L(45, 68, '850 Coventry Road, Ottawa ON K1K 3X7', 9),
          L(400, 50, 'INVOICE # APX-2026-809', 12),
          L(400, 68, 'Date: 2026-11-20', 9),
          // Table header
          L(45, 145, 'CODE'),
          L(115, 145, 'DESCRIPTION'),
          L(340, 145, 'QTY'),
          L(405, 145, 'UNIT PRICE'),
          L(495, 145, 'AMOUNT'),
          // Real line items
          L(45, 172, 'AP-10'),
          L(115, 172, 'Waterproof Pelican Cargo Case 1650'),
          L(345, 172, '2 EA'),
          L(408, 172, '$280.00'),
          L(495, 172, '$560.00'),
          L(45, 190, 'AP-22'),
          L(115, 190, 'Heavy Duty Ratchet Tie-Down Strap 4pk'),
          L(345, 190, '5 SET'),
          L(408, 190, '$34.00'),
          L(495, 190, '$170.00'),
          // Tricky totals & remittance footers containing dollar amounts right below items
          L(375, 232, 'Taxable Amount'),
          L(495, 232, '$730.00'),
          L(375, 250, 'HST 13%'),
          L(495, 250, '$94.90'),
          L(375, 270, 'Balance Due'),
          L(495, 270, '$824.90'),
          L(45, 320, 'Please remit payment to 850 Coventry Road, Ottawa ON K1K 3X7', 9),
          L(45, 336, 'Overdue accounts subject to $25.00 late fee and 2% monthly interest.', 9),
          L(45, 352, 'Wire transfer EFT Account # 5509122 Transit 00418 Fee $15.00', 9),
          L(45, 368, 'Terms & Conditions: Net 30 days. Warranty 12 months. Page 1 of 1', 9),
        ],
      ],
    });

    const res = await runNative(pdf, { fileName: 'V3~auto~apex-inv.pdf', mode: 'auto' });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('invoice');
    const items = res.items as { desc: string; amount: number | null }[];
    expect(items.length).toBe(2);
    expect(items[0].desc).toContain('Pelican Cargo Case');
    expect(items[0].amount).toBeCloseTo(560, 2);
    expect(items[1].desc).toContain('Ratchet Tie-Down');
    expect(items[1].amount).toBeCloseTo(170, 2);

    // Ensure ZERO footer / remittance / address / subtotal pollution in items[] or descriptions
    const allDesc = items.map((it) => it.desc).join(' | ');
    expect(allDesc).not.toMatch(/remit|coventry|late\s+fee|wire\s+transfer|warranty|taxable|balance/i);
    expect(res.total).toBeCloseTo(824.9, 2);
  });

  it('blocks remittance/address dollar noise from leaking into pattern-mode items[] when table header is absent', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(45, 50, 'TRILLIUM SAFETY & SIGNAL CORP.', 14),
          L(45, 68, '910 Bayview Ave, Toronto ON M4G 3B2', 9),
          L(400, 50, 'QUOTATION # Q-5519', 12),
          L(400, 68, 'Date: 2026-11-21', 9),
          // Headerless OCR-style line items
          L(45, 160, 'High Visibility Road Cones 28in 12 EA'),
          L(495, 160, '$264.00'),
          L(45, 180, 'Amber LED Emergency Strobe Beacon 4 EA'),
          L(495, 180, '$196.00'),
          // Totals + tricky footer lines with dollar amounts
          L(375, 224, 'Net Total'),
          L(495, 224, '$460.00'),
          L(375, 242, 'HST 13%'),
          L(495, 242, '$59.80'),
          L(375, 262, 'Total Payable'),
          L(495, 262, '$519.80'),
          L(45, 320, 'Minimum order charge $25.00 applies under $200.00.', 9),
          L(45, 336, 'Make cheques payable to Trillium Safety Corp 910 Bayview Ave', 9),
          L(45, 352, 'Restocking fee $35.00 on returned items. Tel: 416-555-0199', 9),
        ],
      ],
    });

    const res = await runNative(pdf, { fileName: 'V3~auto~trillium-quote.pdf', mode: 'auto' });
    expect(res.ok).toBe(true);
    const items = res.items as { desc: string; amount: number | null }[];
    expect(items.length).toBe(2);
    expect(items[0].amount).toBeCloseTo(264, 2);
    expect(items[1].amount).toBeCloseTo(196, 2);
    const joined = items.map((i) => i.desc).join(' ');
    expect(joined).not.toMatch(/minimum\s+order|restocking|cheques|net\s+total|payable/i);
  });
});
