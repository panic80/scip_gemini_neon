import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';
import { runNative } from './runner';

const L = (x: number, topY: number, text: string, size = 11): TextLineSpec => ({
  x,
  y: Math.max(24, 792 - topY),
  text,
  size,
});

const REPO_ROOT = resolve(__dirname, '../../..');
const NOTIONAL_RECEIPTS_PDF = resolve(
  REPO_ROOT,
  'powerapps/G4xG8-Unit-Dashboard/preview-documents/notional-fuel-receipts.pdf',
);

interface PacketDoc {
  index: number;
  pages: number[];
  pageRange: string;
  part?: number;
  parts?: number;
  box?: number[];
  kind: string;
  vendor: string;
  docNo: string;
  docDate: string;
  total: number;
  tax: number;
  ariSheet: Record<string, unknown> | null;
  ariInvoice: Record<string, unknown> | null;
  fuelReceipt: Record<string, unknown> | null;
  text: string;
}

describe('Multi-Document Packet Segmentation (ARI Sheet + Invoice + Receipts in One PDF)', () => {
  it('segments a 5-page mixed ARI packet (activity sheet + invoice + 2 gas receipts + statutory declaration) cleanly with isolated extraction', async () => {
    const pdf = buildTestPdf({
      pages: [
        // Page 1: ARI Service Card Activity Sheet
        [
          'ARI FINANCIAL SERVICES INC.',
          'SERVICE CARD ACTIVITY DETAILS',
          'Run Date: 2026-11-20',
          'Subdiv: 0456   Period: Nov 2026',
          'Date       Supplier             Odometer   Litres   Gross Amount   Billed Amount',
          '2026-11-03 PETRO-CANADA #412    45210      42.50    $68.00         $68.00',
          '2026-11-08 ESSO STATION #908    45690      38.00    $61.50         $61.50',
          'Total Gross Amount: $129.50   Total Billed Amount: $129.50',
        ],
        // Page 2: ARI / Holman Monthly Invoice
        [
          'ARI FINANCIAL SERVICES INC.',
          'INVOICE/FACTURE',
          'INVOICE NO: M88120999',
          'INVOICE DATE: 2026-11-20',
          'DUE DATE: 2026-12-20',
          'AMOUNT PRIOR TO TAXES: $410.00',
          'TAXES: $53.30',
          'INVOICE TOTAL DUE: $463.30',
        ],
        // Page 3: Gas Receipt #1 (Petro-Canada)
        [
          'PETRO-CANADA #412',
          '2026-11-03  08:14',
          'PUMP 02  REGULAR UNLEADED',
          '42.500 L @ $1.600/L',
          'HST 13%: $7.82',
          'TOTAL PAID: $68.00',
        ],
        // Page 4: Gas Receipt #2 (Esso)
        [
          'ESSO CIRCLE K #908',
          '2026-11-08  16:42',
          'PUMP 05  REGULAR UNLEADED',
          '38.000 L @ $1.618/L',
          'HST 13%: $7.08',
          'TOTAL: $61.50',
        ],
        // Page 5: Lost Receipt Statutory Declaration
        [
          'STATUTORY DECLARATION - LOST RECEIPT',
          'I solemnly declare that I misplaced the original receipt in lieu of a receipt.',
          'Station: SHELL CANADA #220',
          'Date: 2026-11-11',
          'Total Paid: $54.25',
          'I certify that I paid this amount for government vehicle fuel.',
        ],
      ],
    });

    const res = await runNative(pdf, {
      fileName: 'V3~{"profile":"auto","lang":"bilingual"}~nov-ari-packet.pdf',
      mode: 'auto',
    });

    expect(res.ok).toBe(true);
    expect(res.isPacket).toBe(true);
    expect(res.packetDocCount).toBe(5);
    expect(res.pages).toBe('1-5');
    expect((res.pageKinds as string[]).length).toBe(5);

    const docs = res.documents as PacketDoc[];
    expect(docs).toHaveLength(5);

    // Segment 1: ARI Activity Sheet
    expect(docs[0].pageRange).toBe('1');
    expect(docs[0].kind).toBe('ari_sheet');
    expect(docs[0].ariSheet).not.toBeNull();

    // Segment 2: ARI Invoice (isolated total $463.30, NOT mixed with receipts!)
    expect(docs[1].pageRange).toBe('2');
    expect(docs[1].kind).toBe('ari_invoice');
    expect(docs[1].docNo).toBe('M88120999');
    expect(docs[1].total).toBeCloseTo(463.3, 2);
    expect(docs[1].ariInvoice).not.toBeNull();

    // Segment 3: Gas Receipt #1 ($68.00)
    expect(docs[2].pageRange).toBe('3');
    expect(docs[2].kind).toBe('gas_receipt');
    expect(docs[2].total).toBeCloseTo(68.0, 2);
    expect(docs[2].text).not.toContain('ESSO CIRCLE K');

    // Segment 4: Gas Receipt #2 ($61.50)
    expect(docs[3].pageRange).toBe('4');
    expect(docs[3].kind).toBe('gas_receipt');
    expect(docs[3].total).toBeCloseTo(61.5, 2);
    expect(docs[3].text).not.toContain('PETRO-CANADA');

    // Segment 5: Statutory Declaration ($54.25)
    expect(docs[4].pageRange).toBe('5');
    expect(docs[4].kind).toBe('declaration');
    expect(docs[4].total).toBeCloseTo(54.25, 2);
  });

  it('splits the checked-in 2-page notional fuel receipts PDF into 2 gas_receipt documents in auto mode', async () => {
    if (!existsSync(NOTIONAL_RECEIPTS_PDF)) return;
    const pdf = readFileSync(NOTIONAL_RECEIPTS_PDF);
    const res = await runNative(pdf, {
      fileName: 'V3~{"profile":"auto","lang":"bilingual"}~notional-fuel-receipts.pdf',
      mode: 'auto',
    });

    expect(res.ok).toBe(true);
    expect(res.isPacket).toBe(true);
    expect(res.packetDocCount).toBe(2);
    const docs = res.documents as PacketDoc[];
    expect(docs[0].kind).toBe('gas_receipt');
    expect(docs[0].total).toBeCloseTo(66, 2);
    expect(docs[1].kind).toBe('gas_receipt');
    expect(docs[1].total).toBeCloseTo(51.2, 2);
  });

  it('keeps a multi-page single commercial invoice as 1 document (no false split) while splitting back-to-back Page 1 of 1 invoices', async () => {
    const singleMultiPageInv = buildTestPdf({
      pages: [
        [
          'INVOICE',
          'Northstar Supply Inc.',
          'Page 1 of 2',
          'Invoice No: INV-2026-9001',
          'Date: 2026-11-19',
          '1  Brake Pads Kit  $120.00',
        ],
        [
          'Northstar Supply Inc.',
          'Page 2 of 2',
          '1  Oil Filter      $80.00',
          'Subtotal: $200.00',
          'HST 13%: $26.00',
          'Total Due: $226.00',
        ],
      ],
    });
    const singleRes = await runNative(singleMultiPageInv, {
      fileName: 'V3~{"profile":"auto"}~single-2p-inv.pdf',
      mode: 'auto',
    });
    expect(singleRes.ok).toBe(true);
    expect(singleRes.isPacket).toBeUndefined();
    expect(singleRes.kind).toBe('invoice');
    expect(singleRes.total).toBeCloseTo(226, 2);

    const twoBackToBackInvs = buildTestPdf({
      pages: [
        [
          'INVOICE',
          'Northstar Supply Inc.',
          'Page 1 of 1',
          'Invoice No: INV-1001',
          'Date: 2026-11-10',
          'Subtotal: $100.00',
          'HST 13%: $13.00',
          'Total Due: $113.00',
        ],
        [
          'INVOICE',
          'Maple Fleet Parts Ltd.',
          'Page 1 of 1',
          'Invoice No: INV-2002',
          'Date: 2026-11-15',
          'Subtotal: $300.00',
          'HST 13%: $39.00',
          'Total Due: $339.00',
        ],
      ],
    });
    const splitRes = await runNative(twoBackToBackInvs, {
      fileName: 'V3~{"profile":"auto"}~two-invs.pdf',
      mode: 'auto',
    });
    expect(splitRes.ok).toBe(true);
    expect(splitRes.isPacket).toBe(true);
    expect(splitRes.packetDocCount).toBe(2);
    const docs = splitRes.documents as PacketDoc[];
    expect(docs[0].docNo).toBe('INV-1001');
    expect(docs[0].total).toBeCloseTo(113, 2);
    expect(docs[1].docNo).toBe('INV-2002');
    expect(docs[1].total).toBeCloseTo(339, 2);
  });

  it('splits multiple digital receipts placed side-by-side on one PDF page without falsely splitting a 2-column commercial invoice', async () => {
    const twoReceiptsOnePage = buildTestPdf({
      pages: [
        [
          // Left receipt (Petro-Canada $68.00)
          L(36, 70, 'PETRO-CANADA #412', 13),
          L(36, 95, '2026-11-03  08:14'),
          L(36, 120, 'PUMP 02  REGULAR UNLEADED'),
          L(36, 145, '42.500 L @ $1.600/L'),
          L(36, 170, 'SUBTOTAL $60.18'),
          L(36, 195, 'HST 13% $7.82'),
          L(36, 220, 'TOTAL PAID $68.00', 12),
          L(36, 245, 'FLEET CARD ENDING 1122 APPROVED'),

          // Right receipt (Esso $54.25) — clear vertical gutter between x=240 and x=340
          L(350, 70, 'ESSO CIRCLE K #908', 13),
          L(350, 95, '2026-11-09  17:20'),
          L(350, 120, 'PUMP 05  DIESEL FUEL'),
          L(350, 145, '33.100 L @ $1.639/L'),
          L(350, 170, 'SUBTOTAL $48.01'),
          L(350, 195, 'HST 13% $6.24'),
          L(350, 220, 'TOTAL PAID $54.25', 12),
          L(350, 245, 'VISA CARD ENDING 4418 APPROVED'),
        ],
      ],
    });

    const splitRes = await runNative(twoReceiptsOnePage, {
      fileName: 'V3~{"profile":"auto"}~two-up-receipts.pdf',
      mode: 'auto',
    });
    expect(splitRes.ok).toBe(true);
    expect(splitRes.isPacket).toBe(true);
    expect(splitRes.packetDocCount).toBe(2);
    expect(splitRes.split).toBe(2);
    const docs = splitRes.documents as PacketDoc[];
    expect(docs).toHaveLength(2);
    expect(docs[0].part).toBe(1);
    expect(docs[0].parts).toBe(2);
    expect(docs[0].box?.length).toBe(4);
    expect(docs[0].kind).toBe('gas_receipt');
    expect(docs[0].total).toBeCloseTo(68.0, 2);
    expect(docs[0].text).not.toContain('ESSO CIRCLE K');

    expect(docs[1].part).toBe(2);
    expect(docs[1].parts).toBe(2);
    expect(docs[1].box?.length).toBe(4);
    expect(docs[1].kind).toBe('gas_receipt');
    expect(docs[1].total).toBeCloseTo(54.25, 2);
    expect(docs[1].text).not.toContain('PETRO-CANADA');

    // Negative guard: normal 1-page commercial invoice with header/table vertical gap must NOT split
    const normalInvoice = buildTestPdf({
      pages: [
        [
          L(40, 60, 'NORTHSTAR INDUSTRIAL SUPPLY INC.', 14),
          L(40, 82, 'INVOICE # NS-2026-4410', 12),
          L(40, 102, 'Invoice Date: 2026-11-18   Terms: Net 30'),
          L(40, 122, 'Bill To: 32 CBG HQ Denison Armoury'),
          // Large whitespace gap (~120pt) before line-item table & totals
          L(40, 260, 'QTY   DESCRIPTION              UNIT PRICE   AMOUNT'),
          L(40, 285, '4     Tactical Storage Crates  $125.00      $500.00'),
          L(40, 320, 'Subtotal: $500.00'),
          L(40, 342, 'HST 13%: $65.00'),
          L(40, 366, 'Total Due: $565.00', 12),
        ],
      ],
    });
    const invRes = await runNative(normalInvoice, {
      fileName: 'V3~{"profile":"auto"}~normal-invoice.pdf',
      mode: 'auto',
    });
    expect(invRes.ok).toBe(true);
    expect(invRes.isPacket).toBeUndefined();
    expect(invRes.kind).toBe('invoice');
    expect(invRes.total).toBeCloseTo(565, 2);
  });

  it('keeps real multi-page corpus ARI invoices grouped as 1 document when present locally', async () => {
    const ariPath = resolve(__dirname, '../data/corpus/ari_invoice/real-ari_invoice-01-4c498f47b61a421f.pdf');
    if (!existsSync(ariPath)) return;
    const pdf = readFileSync(ariPath);
    const res = await runNative(pdf, {
      fileName: 'V3~{"profile":"auto"}~real-ari-invoice.pdf',
      mode: 'auto',
    });
    expect(res.ok).toBe(true);
    expect(res.isPacket).toBeUndefined();
    expect(res.kind).toBe('ari_invoice');
    expect(res.pages).toBe('1-5');
    expect((res.pageKinds as string[]).length).toBe(5);
  });
});
