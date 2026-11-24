import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTestPdf } from './pdf-fixture-builder';
import { runNative } from './runner';

const REPO_ROOT = resolve(__dirname, '../../..');
const NOTIONAL_RECEIPTS_PDF = resolve(
  REPO_ROOT,
  'powerapps/G4xG8-Unit-Dashboard/preview-documents/notional-fuel-receipts.pdf',
);
const REAL_ENCRYPTED_STATEMENT_PDF = process.env.G4XG8_ENCRYPTED_SAMPLE_PDF || '';
const REAL_MBILL_DIR = process.env.G4XG8_LOCAL_ARI_DIR || '';

describe('G4xG8FastNativeV3 — PDF decryption & 8 document type pipelines', () => {
  describe('Baseline regressions (existing ARI receipts, sheets, and invoices)', () => {
    it('reads checked-in notional fuel receipts PDF accurately', async () => {
      const pdf = readFileSync(NOTIONAL_RECEIPTS_PDF);
      const res = await runNative(pdf, {
        fileName: 'ARI-R~notional-fuel-receipts.pdf',
        mode: '1*',
      });
      expect(res.ok).toBe(true);
      expect(res.pages).toBe(2);
      const rows = res.read as Record<string, unknown>[];
      expect(rows).toHaveLength(2);
      expect(rows[0].kind).toBe('Receipt');
      expect(rows[0].vdate).toBe('2026-11-18');
      expect(rows[0].vtotal).toBe(66);
      expect(rows[1].vdate).toBe('2026-11-20');
      expect(rows[1].vtotal).toBe(51.2);
    });

    it('reads real ARI MBILL invoice and activity sheet when G4XG8_LOCAL_ARI_DIR is set', async () => {
      if (!REAL_MBILL_DIR || !existsSync(REAL_MBILL_DIR)) return;
      const { readdirSync } = await import('node:fs');
      const files = readdirSync(REAL_MBILL_DIR).filter((f) => f.endsWith('.pdf'));
      const invFile = files.find((f) => f.includes('CAN MBILL'));
      const sheetFile = files.find((f) => f.includes('NATIONAL DEFENCE'));
      if (!invFile || !sheetFile) return;

      const invRes = await runNative(readFileSync(resolve(REAL_MBILL_DIR, invFile)), {
        fileName: `ARI-I~${invFile}`,
        mode: 'auto',
      });
      expect(invRes.ok).toBe(true);
      expect(String(invRes.invoiceNo || '')).toMatch(/^M\d+/);

      const sheetRes = await runNative(readFileSync(resolve(REAL_MBILL_DIR, sheetFile)), {
        fileName: `ARI-R~${sheetFile}`,
        mode: '1*n',
      });
      expect(sheetRes.ok).toBe(true);
      const read = sheetRes.read as Record<string, unknown>[];
      expect(read[0].kind).toBe('Sheet');
      expect(Number(read[0].sheetRows)).toBeGreaterThan(0);
    });
  });

  describe('1. Standard PDF encryption decryption (RC4-128 & AES-128)', () => {
    it('decrypts an AES-128 (V4/R4 CFM=AESV2, EncryptMetadata=false) PDF with empty user password', async () => {
      const pdf = buildTestPdf({
        pages: [
          [
            'INVOICE',
            'Acme Tactical Supply Inc.',
            'Invoice No: INV-2026-8841',
            'Date: 2026-11-15',
            'Subtotal: $100.00',
            'HST 13%: $13.00',
            'Total Due: $113.00',
          ],
        ],
        encrypt: { method: 'aes-128', ownerPassword: 'bank-owner-lock', encryptMetadata: false },
      });

      const res = await runNative(pdf, { fileName: 'V3~invoice~acme-locked.pdf', mode: 'auto' });
      expect(res.code).not.toBe('internal');
      expect(res.ok).toBe(true);
      expect(res.kind).toBe('invoice');
      expect(res.docNo).toBe('INV-2026-8841');
      expect(res.total).toBe(113);
    });

    it('decrypts an RC4-128 (V2/R3) PDF with empty user password and encrypted AcroForm fields', async () => {
      const pdf = buildTestPdf({
        pages: [['GC 111', 'GOVERNMENT OF CANADA PURCHASE ORDER']],
        fields: [
          { name: 'PO_Number', value: '4500192831' },
          { name: 'Supplier_Name', value: 'Northstar Logistics Ltd.' },
        ],
        encrypt: { method: 'rc4-128', ownerPassword: 'forms-owner-lock' },
      });

      const res = await runNative(pdf, { fileName: 'V3~gc111~locked-gc111.pdf', mode: 'auto' });
      expect(res.code).not.toBe('internal');
      expect(res.ok).toBe(true);
      const form = res.form as Record<string, unknown>;
      expect(form?.no).toBe('GC 111');
      expect((form?.data as Record<string, string>)?.poNumber).toBe('4500192831');
    });

    it('returns an explicit encrypted_pdf error when a non-empty user password is required', async () => {
      const pdf = buildTestPdf({
        pages: [['SECRET DOCUMENT']],
        encrypt: { method: 'aes-128', userPassword: 'topsecret', ownerPassword: 'owner' },
      });

      const res = await runNative(pdf, { fileName: 'V3~invoice~secret.pdf', mode: 'auto' });
      expect(res.ok).toBe(false);
      expect(res.code).toBe('encrypted_pdf');
    });

    it('decrypts a real AES-128 encrypted bank statement PDF when G4XG8_ENCRYPTED_SAMPLE_PDF is set', async () => {
      if (!REAL_ENCRYPTED_STATEMENT_PDF || !existsSync(REAL_ENCRYPTED_STATEMENT_PDF)) return;
      const pdf = readFileSync(REAL_ENCRYPTED_STATEMENT_PDF);

      const res = await runNative(pdf, {
        fileName: 'V3~auto~encrypted-statement.pdf',
        mode: 'auto',
      });
      expect(res.code).not.toBe('internal');
      expect(res.ok).toBe(true);
      expect(res.kind).toBe('statement');
      expect(Number(res.chars)).toBeGreaterThan(200);
    });
  });

  describe('2. GC 111 (Government of Canada Purchase Order) profile', () => {
    it('detects GC 111 and extracts PO #, vendor, requisition ref, fin coding, total, and S32 status from flattened text', async () => {
      const pdf = buildTestPdf({
        pages: [
          [
            'GC 111 (2024-06)   GOVERNMENT OF CANADA PURCHASE ORDER',
            'Purchase Order No: 4500771204   Amendment No: 001',
            'Date of Issue: 2026-11-18   Requisition No: DND-2227-9041',
            'Supplier: Canadian Tactical Gear Corp.',
            'Delivery Date: 2026-12-01',
            'Fund Centre: 3658   Cost Centre: 3658JC   GL: 52110   Internal Order: C00365801',
            'Qty   Description                     Unit Price    Amount',
            '4     Modular Field Radio Pouches     $125.00       $500.00',
            'Subtotal: $500.00',
            'HST (13%): $65.00',
            'Total: $565.00',
            'Section 32 Certification Authority: Maj Sarah Chen',
          ],
        ],
      });

      const res = await runNative(pdf, { fileName: 'V3~gc111~sample-gc111.pdf', mode: 'auto' });
      expect(res.ok).toBe(true);
      expect(res.kind).toBe('gc111');
      expect(res.requestedKindMatch).toBe(true);
      const form = res.form as { no: string; known: boolean; data: Record<string, string> };
      expect(form.no).toBe('GC 111');
      expect(form.known).toBe(true);
      expect(form.data.poNumber).toBe('4500771204');
      expect(form.data.amendmentNo).toBe('001');
      expect(form.data.requisitionNo).toBe('DND-2227-9041');
      expect(form.data.vendor).toContain('Canadian Tactical Gear');
      expect(form.data.fundCentre).toBe('3658');
      expect(form.data.costCentre).toBe('3658JC');
      expect(form.data.io).toBe('C00365801');
      expect(res.total).toBe(565);
    });
  });

  describe('3. CF 942 / PWGSC-TPSGC 942 (Call-up Against a Standing Offer) profile', () => {
    it('detects CF 942 / PWGSC-TPSGC 942 and extracts SO #, call-up #, vendor, PBN, delivery date, ceiling, and fin coding', async () => {
      const pdf = buildTestPdf({
        pages: [
          [
            'PWGSC-TPSGC 942   CALL-UP AGAINST A STANDING OFFER',
            'Standing Offer No: E60HN-240012/001/HN',
            'Call-Up No: CU-2026-041   Amendment No: 000',
            'Requisition No: W3658-26-0192',
            'Supplier: Acklands-Grainger Inc.',
            'PBN: 100048291PG0001',
            'Delivery Required By: 2026-12-10',
            'Limitation of Expenditure: $10,000.00',
            'Fund Centre: 3658   Cost Centre: 3658JC   Internal Order: C00365801',
            'Subtotal: $2,000.00',
            'HST: $260.00',
            'Total: $2,260.00',
          ],
        ],
      });

      const res = await runNative(pdf, { fileName: 'V3~cf942~callup-942.pdf', mode: 'auto' });
      expect(res.ok).toBe(true);
      expect(res.kind).toBe('cf942');
      expect(res.requestedKindMatch).toBe(true);
      const form = res.form as { no: string; known: boolean; data: Record<string, string> };
      expect(form.no).toBe('PWGSC-TPSGC 942');
      expect(form.known).toBe(true);
      expect(form.data.soaNumber).toBe('E60HN-240012/001/HN');
      expect(form.data.callUpNumber).toBe('CU-2026-041');
      expect(form.data.pbn).toBe('100048291PG0001');
      const contract = res.contract as Record<string, unknown>;
      expect(contract.soaNumber).toBe('E60HN-240012/001/HN');
      expect(contract.callUpNumber).toBe('CU-2026-041');
      expect(contract.ceilingAmount).toBe(10000);
    });

    it('also recognizes forms labelled CF 942 / FC 942 directly', async () => {
      const pdf = buildTestPdf({
        pages: [
          [
            'CF 942   CALL-UP AGAINST A STANDING OFFER',
            'Standing Offer No: W8486-250991',
            'Call-Up No: 014',
            'Supplier: Grand & Toy Limited',
            'Total: $850.00',
          ],
        ],
      });
      const res = await runNative(pdf, { fileName: 'V3~auto~cf942-short.pdf', mode: 'auto' });
      expect(res.ok).toBe(true);
      expect(res.kind).toBe('cf942');
      expect((res.form as { no: string }).no).toBe('CF 942');
    });
  });

  describe('4. ARI / Holman invoices & activity sheets', () => {
    it('classifies Holman-rebranded invoices without "ARI Financial" as ari_invoice and parses them via ARI-I~', async () => {
      const pdf = buildTestPdf({
        pages: [
          [
            'HOLMAN FLEET MANAGEMENT',
            'INVOICE',
            'INVOICE NO: M88120411',
            'CLIENT CODE: 4S23',
            'INVOICE DATE: 11/01/2026',
            'INVOICE DUE DATE: 11/30/2026',
            'TOTAL FOR 01-3171',
            '# OF VEHICLES: 4',
            'TOTAL AMOUNT PRIOR TO TAXES: 412.50',
            'TAXES/TAXES 53.63',
            'INVOICE TOTAL DUE: 466.13',
          ],
        ],
      });

      const autoRes = await runNative(pdf, { fileName: 'V3~ari_invoice~holman-nov.pdf', mode: 'auto' });
      expect(autoRes.kind).toBe('ari_invoice');
      expect(autoRes.requestedKindMatch).toBe(true);

      const ariProbe = await runNative(pdf, { fileName: 'ARI-R~holman-nov.pdf', mode: '1*n' });
      expect((ariProbe.read as Record<string, unknown>[])[0].kind).toBe('Invoice');

      const ariInv = await runNative(pdf, { fileName: 'ARI-I~holman-nov.pdf', mode: 'auto' });
      expect(ariInv.ok).toBe(true);
      expect(ariInv.invoiceNo).toBe('M88120411');
      expect(ariInv.total).toBe(466.13);
      expect(ariInv.month).toBe('2026-11');
    });
  });

  describe('5. Gas receipts vs general receipts', () => {
    it('distinguishes a gas receipt (incl. Co-op fuel) from a general retail receipt', async () => {
      const gasPdf = buildTestPdf({
        pages: [
          [
            'CO-OP GAS BAR #412',
            '2026-11-19  10:22',
            'PUMP 04  REGULAR UNLEADED',
            '45.500 L @ $1.589/L',
            'HST: $8.32',
            'TOTAL PAID $72.30',
            'CARD ENDING 0421',
          ],
        ],
      });
      const gasAuto = await runNative(gasPdf, { fileName: 'V3~gas_receipt~coop.pdf', mode: 'auto' });
      expect(gasAuto.ok).toBe(true);
      expect(gasAuto.kind).toBe('gas_receipt');
      expect(gasAuto.requestedKindMatch).toBe(true);

      const gasAri = await runNative(gasPdf, { fileName: 'ARI-R~coop.pdf', mode: '1*' });
      const row = (gasAri.read as Record<string, unknown>[])[0];
      expect(row.kind).toBe('Receipt');
      expect(row.vtotal).toBe(72.3);
      expect(row.vstation).toMatch(/CO-OP/i);

      const retailPdf = buildTestPdf({
        pages: [
          [
            'HOME DEPOT CANADA #7124',
            'SALES RECEIPT',
            'Date: 2026-11-19',
            '2x4x8 SPF LUMBER  10 @ $4.50   $45.00',
            'SUBTOTAL  $45.00',
            'HST 13%   $5.85',
            'TOTAL     $50.85',
            'VISA **** 8812 APPROVED',
          ],
        ],
      });
      const retailRes = await runNative(retailPdf, { fileName: 'V3~receipt~homedepot.pdf', mode: 'auto' });
      expect(retailRes.ok).toBe(true);
      expect(retailRes.kind).toBe('receipt');
      expect(retailRes.requestedKindMatch).toBe(true);
      expect(retailRes.total).toBe(50.85);
    });
  });

  it('decodes simple TrueType font with 2-byte ToUnicode CMap as ASCII instead of CJK mojibake (real DND 645 regression)', async () => {
    // Reproduces the exact PDF structure on real SharePoint DND 645 forms:
    // /Subtype /TrueType with a ToUnicode CMap declaring 2-byte codespacerange <0000> <FFFF>
    // while the page content stream uses 1-byte ASCII strings.
    const cmap =
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
      '1 beginbfchar\n<0041> <0041>\nendbfchar\nendcmap\nend\nend\n';
    const content =
      'BT /F1 12 Tf 40 740 Td (REQUISITION FOR MOBILE SUPPORT EQUIPMENT) Tj ' +
      '0 -20 Td (DND 645  Detail Number: 2026-042  Unit: 32 CBG HQ) Tj ET\n';
    const objs = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /TrueType /BaseFont /Arial /Encoding /WinAnsiEncoding /ToUnicode 5 0 R >>\nendobj\n',
      `5 0 obj\n<< /Length ${cmap.length} >>\nstream\n${cmap}endstream\nendobj\n`,
      `6 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`,
    ];
    let body = '%PDF-1.7\n';
    const offs: number[] = [0];
    for (const o of objs) {
      offs.push(body.length);
      body += o;
    }
    const xrefPos = body.length;
    body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i++) {
      body += `${String(offs[i]).padStart(10, '0')} 00000 n \n`;
    }
    body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

    const res = await runNative(Buffer.from(body, 'latin1'), {
      fileName: 'V3~auto~dnd645-truetype-cmap.pdf',
      mode: 'auto',
    });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('form');
    const form = res.form as { no?: string; title?: string; known?: boolean } | undefined;
    expect(form?.no).toContain('645');
    expect(form?.title).toContain('Requisition for Mobile Support Equipment');
    expect((res.ml as { kind?: string } | undefined)?.kind).toBe('dnd645');
    expect(JSON.stringify(res)).not.toContain('剅');
  });

  describe('6. Milestone 4 — Unified V3~auto~ dispatch & ARI-R~ ML fallback', () => {
    it('auto-dispatches ARI/Holman invoice, ARI activity sheet, and gas receipt under V3~auto~ without ARI-*~ prefix', async () => {
      const holmanPdf = buildTestPdf({
        pages: [
          [
            'HOLMAN FLEET MANAGEMENT',
            'INVOICE',
            'INVOICE NO: M88120411',
            'CLIENT CODE: 4S23',
            'INVOICE DATE: 11/01/2026',
            'INVOICE DUE DATE: 11/30/2026',
            'TOTAL FOR 01-3171',
            '# OF VEHICLES: 4',
            'TOTAL AMOUNT PRIOR TO TAXES: 412.50',
            'TAXES/TAXES 53.63',
            'INVOICE TOTAL DUE: 466.13',
          ],
        ],
      });
      const invAuto = await runNative(holmanPdf, {
        fileName: 'V3~{"profile":"auto","returnCrops":true}~holman-nov.pdf',
        mode: 'auto',
      });
      expect(invAuto.ok).toBe(true);
      expect(invAuto.kind).toBe('ari_invoice');
      expect(invAuto.docNo).toBe('M88120411');
      expect(invAuto.total).toBe(466.13);
      expect(invAuto.tax).toBe(53.63);
      expect(invAuto.docDate).toBe('2026-11-01');
      expect(invAuto.dueDate).toBe('2026-11-30');
      expect((invAuto.ariInvoice as Record<string, unknown>)?.invoiceNo).toBe('M88120411');
      expect((invAuto.debugLayout as { spans?: unknown[] })?.spans?.length).toBeGreaterThan(0);

      const gasPdf = buildTestPdf({
        pages: [
          [
            'PETRO-CANADA #4821',
            '2026-11-19  14:05',
            'PUMP 02  REGULAR UNLEADED',
            '50.000 L @ $1.559/L',
            'HST: $8.97',
            'TOTAL PAID $77.95',
            'CARD ENDING 9144',
          ],
        ],
      });
      const gasAuto = await runNative(gasPdf, {
        fileName: 'V3~auto~fuel-upload.pdf',
        mode: 'auto',
      });
      expect(gasAuto.ok).toBe(true);
      expect(gasAuto.kind).toBe('gas_receipt');
      expect(gasAuto.total).toBe(77.95);
      const fr = gasAuto.fuelReceipt as Record<string, unknown>;
      expect(fr).toBeTruthy();
      expect(fr.litres).toBe(50);
      expect(fr.price).toBe(1.559);
      expect(fr.total).toBe(77.95);
      expect(String(fr.station)).toMatch(/PETRO-CANADA/i);
    });

    it('flags a bank statement uploaded into ARI-R~ with mlKind and mlWarning', async () => {
      const stmtPdf = buildTestPdf({
        pages: [
          [
            'RBC ROYAL BANK',
            'BUSINESS ACCOUNT STATEMENT',
            'Statement Period: 2026-10-01 to 2026-10-31',
            'Opening Balance: $12,450.00',
            'Deposits & Credits: $3,200.00',
            'Withdrawals & Debits: $1,840.25',
            'Closing Balance: $13,809.75',
            'Account Number: 00123-4567890',
          ],
        ],
      });
      const res = await runNative(stmtPdf, {
        fileName: 'ARI-R~wrong-upload-statement.pdf',
        mode: '1*',
      });
      expect(res.ok).toBe(true);
      const row = (res.read as Record<string, unknown>[])[0];
      expect(row.mlKind).toBe('statement');
      expect(row.mlWarning).toBe('looks_like_statement');
    });

    it('keeps production JSON compact by omitting debugLayout unless returnCrops is enabled', async () => {
      const pdf = buildTestPdf({
        pages: [['INVOICE', 'Northstar Supply Inc.', 'Invoice No: INV-42', 'Total: $100.00']],
      });
      const prod = await runNative(pdf, { fileName: 'V3~auto~inv.pdf', mode: 'auto' });
      expect(prod.debugLayout).toBeUndefined();
      const debug = await runNative(pdf, {
        fileName: 'V3~{"profile":"auto","returnCrops":true}~inv.pdf',
        mode: 'auto',
      });
      const dl = debug.debugLayout as { fieldBoxes: { field: string }[]; spans: unknown[] };
      expect(dl).toBeTruthy();
      expect(dl.spans.length).toBeGreaterThan(0);
      expect(dl.fieldBoxes.some((b) => b.field === 'total')).toBe(true);
    });

    it('maps secondary ARI subdivision UIC 6716 to 32 Sig Regt primary UIC 6705 on both sheets and invoices', async () => {
      const sheetPdf = buildTestPdf({
        pages: [
          [
            'SERVICE CARD ACTIVITY DETAILS',
            'CLIENT CODE: 4S23   DIV/SUBDIV: 01/6716   DUE DATE: 11/15/2026',
            'SUPPLIER  LOCATION  PRODUCT DESC  LITRES  GROSS AMOUNT  BILLED AMOUNT',
          ],
        ],
      });
      const sheetRes = await runNative(sheetPdf, {
        fileName: 'ARI-S~sheet-6716.pdf',
        mode: '1*',
      });
      expect(sheetRes.divSubdiv).toBe('01/6716');
      expect(sheetRes.subdiv).toBe('6705');

      const invPdf = buildTestPdf({
        pages: [
          [
            'ARI FINANCIAL SERVICES INC.',
            'INVOICE NO: M78113637',
            'CLIENT CODE: 4S23',
            'INVOICE DUE DATE: 11/15/2026',
            'TOTAL FOR 01-6716',
            'TOTAL AMOUNT PRIOR TO TAXES: 241.80',
            'INVOICE TOTAL DUE: 241.80',
          ],
        ],
      });
      const invRes = await runNative(invPdf, {
        fileName: 'ARI-I~inv-6716.pdf',
        mode: 'auto',
      });
      expect(invRes.ok).toBe(true);
      expect(invRes.subdiv).toBe('6705');
    });
  });
});
