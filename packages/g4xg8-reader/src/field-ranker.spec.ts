import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';
import { runNative } from './runner';

const L = (x: number, topY: number, text: string, size = 10): TextLineSpec => ({
  x,
  y: Math.max(20, 792 - topY),
  text,
  size,
});

describe('Milestone 2: Embedded 2D-Spatial ML Candidate Field Ranker', () => {
  it('ships a compact (<10 KB), pure-numeric zero-PII field ranker model with high CV accuracy', () => {
    const modelPath = resolve(__dirname, 'ml-field-ranker.json');
    const raw = readFileSync(modelPath, 'utf8');
    const model = JSON.parse(raw);

    expect(JSON.stringify(model).length).toBeLessThan(10_000);
    expect(model.version).toMatch(/^ml-fields-v1\.0/);
    // Real messy corporate PDFs (e.g. DRMIS CF 942 with duplicate tax boxes) have a lower
    // exact-candidate-index ceiling than clean synthetic fixtures, while keeping >88% avg top-1.
    const minHeadAcc = model.meta.docCount > 40 ? 0.8 : 0.85;
    let sumAcc = 0;
    for (const headName of ['vendor', 'total', 'tax', 'docNo', 'docDate'] as const) {
      const head = model[headName];
      expect(head.weights.length).toBe(head.featureNames.length);
      expect(head.mean.length).toBe(head.featureNames.length);
      expect(head.std.length).toBe(head.featureNames.length);
      expect(typeof head.bias).toBe('number');
      // Zero vocabulary strings — only short camelCase numeric feature names
      for (const fn of head.featureNames) {
        expect(fn).toMatch(/^[a-zA-Z0-9]+$/);
      }
      expect(model.meta.top1Acc[headName]).toBeGreaterThanOrEqual(minHeadAcc);
      sumAcc += model.meta.top1Acc[headName];
    }
    expect(sumAcc / 5).toBeGreaterThanOrEqual(0.88);
  });

  it('rescues vendor, Order No., date, tax, and computed total on DRMIS CF 942 Call-Ups (avoiding GoC masthead)', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(40, 18, 'Government of Canada', 10),
          L(200, 18, 'Call-up Against a Standing Offer', 10),
          L(40, 31, 'Gouvernement du Canada', 10),
          L(200, 31, 'Commande subsequente a une offre a commandes', 10),
          L(40, 44, 'To: - A :', 7),
          L(180, 44, 'Originator - Initiateur', 7),
          L(300, 44, 'Standing Offer Number', 7),
          L(440, 44, 'Order No.', 7),
          L(40, 56, 'ROCKY RIDGE TELECOM INC', 8),
          L(180, 56, '32 CBG HQ', 9),
          L(300, 56, 'E60HN-22TEST/001/HN', 8),
          L(440, 56, 'W3658-4503119901', 9),
          L(40, 68, '104-89 CUTLER AVE, DARTMOUTH NS B3B 0J5', 8),
          L(440, 74, 'Order date', 7),
          L(440, 90, '2026.04.09', 9),
          L(40, 260, 'Gross Price', 10),
          L(460, 260, '10,000.00', 10),
          L(40, 276, 'HST Tax 13.000 %', 10),
          L(460, 276, '1,300.00', 10),
        ],
      ],
    });

    const res = await runNative(pdf, { fileName: 'V3~auto~cf942-drmis.pdf', mode: 'auto' });
    expect(res.ok).toBe(true);
    expect(res.vendor).toBe('ROCKY RIDGE TELECOM INC');
    expect(res.docNo).toBe('W3658-4503119901');
    expect(res.docDate).toBe('2026-04-09');
    expect(res.tax).toBe(1300);
    expect(res.total).toBe(11300);
    expect(res.mlFields).toBeTruthy();
  });

  it('rescues horizontal columnar Grand Total and Quote Number on columnar vendor quotes', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(40, 42, 'Summit Optical Supply Inc.', 9),
          L(40, 56, '350 Creditstone Rd., Unit #104', 8),
          L(40, 68, 'Vaughan, Ontario L4K 3Z2', 8),
          L(40, 148, 'Sold To', 8),
          L(40, 164, '32 CANADIAN BRIGADE GRP HEADQUARTERS', 8),
          L(340, 198, 'Quotation', 14),
          L(340, 228, 'Number', 8),
          L(420, 228, 'Q-0199442-1', 8),
          L(340, 242, 'Date', 8),
          L(420, 242, '2026-05-30', 8),
          L(340, 276, 'Quotation deadline', 8),
          L(450, 276, '2026-06-29', 8),
          L(40, 528, 'Currency', 8),
          L(105, 528, 'Sales Subtotal', 8),
          L(195, 528, 'Total discount', 8),
          L(275, 528, 'Charges', 8),
          L(335, 528, 'Total EHF', 8),
          L(405, 528, 'Sales tax', 8),
          L(490, 528, 'Grand Total', 8),
          L(40, 544, 'CAD', 8),
          L(105, 544, '250.00', 8),
          L(195, 544, '0.00', 8),
          L(275, 544, '0.00', 8),
          L(335, 544, '0.00', 8),
          L(405, 544, '32.50', 8),
          L(490, 544, '282.50', 8),
        ],
      ],
    });

    const res = await runNative(pdf, { fileName: 'V3~auto~columnar-quote.pdf', mode: 'auto' });
    expect(res.ok).toBe(true);
    expect(res.vendor).toBe('Summit Optical Supply Inc.');
    expect(res.docNo).toBe('Q-0199442-1');
    expect(res.docDate).toBe('2026-05-30');
    expect(res.tax).toBe(32.5);
    expect(res.total).toBe(282.5);
  });

  it('rescues footer letterhead vendor, stacked TOTAL, and Receipt Number on event receipts', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(40, 36, 'RECEIPT', 20),
          L(40, 120, "ATTENTION: Toronto Garrison Officers' Ball", 9),
          L(370, 134, 'RECEIPT NUMBER  041126-EVENT', 9),
          L(370, 148, 'RECEIPT DATE  Nov 28, 2025', 9),
          L(40, 210, 'DATE OF FUNCTION: Saturday, April 11, 2026', 9),
          L(440, 376, 'TOTAL', 10),
          L(440, 412, '$10,000.00', 10),
          L(40, 512, 'Harbourfront Grand Complex', 10),
          L(40, 526, '25 British Columbia Road', 9),
          L(40, 540, 'Toronto, Ontario M6K 3C3', 9),
          L(40, 560, 'Tel: 416-555-2600', 9),
        ],
      ],
    });

    const res = await runNative(pdf, { fileName: 'V3~auto~footer-receipt.pdf', mode: 'auto' });
    expect(res.ok).toBe(true);
    expect(res.vendor).toBe('Harbourfront Grand Complex');
    expect(res.docNo).toBe('041126-EVENT');
    expect(res.docDate).toBe('2025-11-28');
    expect(res.total).toBe(10000);
  });

  it('rescues person vendor, label-above-value INVOICE NO., and kerned DA TE on 2-column contractor invoices', async () => {
    const pdf = buildTestPdf({
      pages: [
        [
          L(40, 60, 'INVOICE', 14),
          L(380, 88, 'DA TE', 11),
          L(40, 104, 'Alex Rivera', 11),
          L(380, 104, '30-Jun-26', 11),
          L(40, 120, '137 Livingston Rd', 11),
          L(380, 120, 'CONTRACT/LPO#', 11),
          L(40, 136, 'Scarborough, ON', 11),
          L(380, 136, '5024AA2023293', 11),
          L(40, 152, 'M1E 4S4', 11),
          L(380, 152, 'INVOICE NO.', 11),
          L(380, 168, '1099', 11),
          L(40, 186, 'BILL TO', 11),
          L(40, 202, '7th Toronto Regiment, RCA', 11),
          L(360, 520, 'SUBT OT AL', 11),
          L(480, 520, '$191.64', 11),
          L(360, 710, 'TOTAL', 15),
          L(480, 710, '$191.64', 15),
        ],
      ],
    });

    const res = await runNative(pdf, { fileName: 'V3~auto~contractor-inv.pdf', mode: 'auto' });
    expect(res.ok).toBe(true);
    expect(res.vendor).toBe('Alex Rivera');
    expect(res.docNo).toBe('1099');
    expect(res.docDate).toBe('2026-06-30');
    expect(res.total).toBe(191.64);
  });
});
