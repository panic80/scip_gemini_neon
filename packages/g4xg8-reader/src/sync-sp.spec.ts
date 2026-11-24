import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error ESM script without .d.ts declarations
import { buildFieldLabelFromSpRow, filterConfirmedSpRows, mergeSpCorrectionsIntoCorpus, sanitizeSpFileName } from '../scripts/sync-sp-corrections.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const SCRIPT_PATH = resolve(PKG_ROOT, 'scripts/sync-sp-corrections.mjs');

const tempDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe('Task 12: SharePoint Human-Correction Continual Learning Sync', () => {
  it('filters to ConfirmedAt / ReadEdited / confirmed ARI rows and skips unconfirmed or IsTest rows', () => {
    const docs = [
      { ID: 1, FileLeafRef: 'inv-101.pdf', DocType: 'Invoice', ConfirmedAt: '2026-11-20T12:00:00Z', ReadEdited: false, IsTest: false, File: { Length: 2048 } },
      { ID: 2, FileLeafRef: 'quote-202.pdf', DocType: 'Quote', ConfirmedAt: null, ReadEdited: true, IsTest: false, File: { Length: 3000 } },
      { ID: 3, FileLeafRef: 'unconfirmed.pdf', DocType: 'Invoice', ConfirmedAt: null, ReadEdited: false, IsTest: false, File: { Length: 1500 } },
      { ID: 4, FileLeafRef: 'test-inv.pdf', DocType: 'Invoice', ConfirmedAt: '2026-11-20T12:00:00Z', ReadEdited: true, IsTest: true, File: { Length: 1500 } },
      { ID: 5, FileLeafRef: 'shell-fuel.jpg', DocType: 'Receipt', ConfirmedAt: null, ReadEdited: false, IsTest: false, File: { Length: 4000 } },
    ];
    const receipts = [
      { ID: 10, DocId: 5, Kind: 'Receipt', Status: 'Confirmed', RDate: '2026-11-19', RTotal: 69.23, RHst: 7.96, RStation: 'SHELL CANADA', IsTest: false },
    ];

    const { eligible } = filterConfirmedSpRows(docs, receipts, { includeTest: false });
    expect(eligible.map((e: { row: { ID: number } }) => e.row.ID)).toEqual([1, 2, 5]);
    expect(eligible.map((e: { docClass: string }) => e.docClass)).toEqual(['invoice', 'quote', 'gas_receipt']);

    const withTest = filterConfirmedSpRows(docs, receipts, { includeTest: true });
    expect(withTest.eligible.map((e: { row: { ID: number } }) => e.row.ID)).toEqual([1, 2, 4, 5]);
  });

  it('deduplicates by SHA-256, preserves manual Lab labels untouched, and merges SharePoint + ARI ground truth cleanly', async () => {
    const corpusDir = makeTmpDir('g4xg8-sync-');
    const manualBytes = Buffer.from('%PDF-1.4\nmanual-lab-doc\n');
    const manualSha = createHash('sha256').update(manualBytes).digest('hex');
    const spInvBytes = Buffer.from('%PDF-1.4\nsp-confirmed-invoice\n');
    const spInvSha = createHash('sha256').update(spInvBytes).digest('hex');
    const spAriBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const spAriSha = createHash('sha256').update(spAriBytes).digest('hex');

    // Seed an existing manual Lab sample & field-labels.json entry
    mkdirSync(join(corpusDir, 'invoice'), { recursive: true });
    writeFileSync(join(corpusDir, 'invoice', `${manualSha.slice(0, 12)}-manual.pdf`), manualBytes);
    writeFileSync(
      join(corpusDir, 'field-labels.json'),
      JSON.stringify(
        {
          [manualSha]: {
            sha256: manualSha,
            docClass: 'invoice',
            fileName: 'manual.pdf',
            relFile: `invoice/${manualSha.slice(0, 12)}-manual.pdf`,
            vendor: 'Manual Lab Verified Vendor',
            total: 199.99,
            tax: 23.01,
            docNo: 'LAB-999',
            docDate: '2026-11-18',
            notes: 'Human lab override',
            savedAt: '2026-11-23T12:00:00Z',
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const docs = [
      // Same bytes as existing manual Lab doc -> must dedup AND preserve manual Lab ground truth!
      {
        ID: 100,
        FileLeafRef: 'manual-copy-on-sp.pdf',
        DocType: 'Invoice',
        Vendor: 'Should Not Overwrite Lab',
        Amount: 100,
        ConfirmedAt: '2026-11-22T10:00:00Z',
        ReadEdited: true,
        File: { Length: manualBytes.length },
      },
      // Brand new confirmed SharePoint invoice
      {
        ID: 101,
        FileLeafRef: '../../evil-path/northstar-inv.pdf',
        DocType: 'Invoice',
        Vendor: 'Northstar Tactical Supply',
        Amount: 577.43,
        TaxTotal: 66.43,
        DocNumber: 'INV-4410',
        DocDate: '2026-11-12T00:00:00Z',
        ConfirmedAt: '2026-11-22T14:30:00Z',
        ReadEdited: true,
        File: { Length: spInvBytes.length },
      },
      // Confirmed ARI fuel receipt linked via DocId=102
      {
        ID: 102,
        FileLeafRef: 'petro-fuel.jpg',
        DocType: 'Receipt',
        ConfirmedAt: null,
        ReadEdited: false,
        File: { Length: spAriBytes.length },
      },
    ];
    const receipts = [
      {
        ID: 501,
        DocId: 102,
        Kind: 'Receipt',
        Status: 'Confirmed',
        RDate: '2026-11-19',
        RTotal: 74.5,
        RHst: 8.57,
        RStation: 'PETRO-CANADA',
      },
    ];
    const byIdBytes = new Map<number, Buffer>([
      [100, manualBytes],
      [101, spInvBytes],
      [102, spAriBytes],
    ]);

    const first = await mergeSpCorrectionsIntoCorpus({
      corpusDir,
      docs,
      receipts,
      fetchFileBytes: async (row: { ID: number }) => byIdBytes.get(row.ID) ?? null,
    });

    expect(first.stats.downloadedFiles).toBe(2);
    expect(first.stats.deduplicatedFiles).toBe(1);
    expect(first.stats.labelsAdded).toBe(2);
    expect(first.stats.manualLabPreserved).toBe(1);

    // Path traversal sanitized cleanly inside corpusDir/invoice
    const invFiles = readdirSync(join(corpusDir, 'invoice'));
    expect(invFiles.length).toBe(2);
    expect(invFiles.some((f) => f === `${spInvSha.slice(0, 12)}-northstar-inv.pdf`)).toBe(true);
    expect(existsSync(join(corpusDir, 'gas_receipt', `${spAriSha.slice(0, 12)}-petro-fuel.jpg`))).toBe(true);

    // Verify field-labels.json preserved manual Lab record verbatim and added SP + ARI labels
    const labels = JSON.parse(readFileSync(join(corpusDir, 'field-labels.json'), 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    expect(labels[manualSha].vendor).toBe('Manual Lab Verified Vendor');
    expect(labels[manualSha].total).toBe(199.99);

    expect(labels[spInvSha].vendor).toBe('Northstar Tactical Supply');
    expect(labels[spInvSha].total).toBe(577.43);
    expect(labels[spInvSha].tax).toBe(66.43);
    expect(labels[spInvSha].docNo).toBe('INV-4410');
    expect(labels[spInvSha].docDate).toBe('2026-11-12');
    expect(labels[spInvSha].source).toBe('sharepoint');

    expect(labels[spAriSha].docClass).toBe('gas_receipt');
    expect(labels[spAriSha].vendor).toBe('PETRO-CANADA');
    expect(labels[spAriSha].total).toBe(74.5);
    expect(labels[spAriSha].tax).toBe(8.57);
    expect(labels[spAriSha].docDate).toBe('2026-11-19');

    // Second run must deduplicate everything with zero duplicate files written
    const second = await mergeSpCorrectionsIntoCorpus({
      corpusDir,
      docs,
      receipts,
      fetchFileBytes: async (row: { ID: number }) => byIdBytes.get(row.ID) ?? null,
    });
    expect(second.stats.downloadedFiles).toBe(0);
    expect(second.stats.deduplicatedFiles).toBe(3);
    expect(second.stats.labelsAdded).toBe(0);
    expect(readdirSync(join(corpusDir, 'invoice')).length).toBe(2);
  });

  it('supports CLI --dry-run --input-json with zero filesystem writes', () => {
    const workDir = makeTmpDir('g4xg8-dryrun-');
    const corpusDir = join(workDir, 'corpus');
    const fixturePath = join(workDir, 'fixture.json');
    const pdfB64 = Buffer.from('%PDF-1.4\ndry-run-sample\n').toString('base64');
    writeFileSync(
      fixturePath,
      JSON.stringify({
        docs: [
          {
            ID: 77,
            FileLeafRef: 'gc111-order.pdf',
            DocType: 'GC 111',
            Vendor: 'Demo Defence Corp',
            Amount: 565,
            ConfirmedAt: '2026-11-23T09:00:00Z',
            ReadEdited: false,
            File: { Length: 24 },
            base64: pdfB64,
          },
        ],
        receipts: [],
      }),
      'utf8',
    );

    const out = execFileSync(
      process.execPath,
      [SCRIPT_PATH, '--dry-run', '--input-json', fixturePath, '--corpus-dir', corpusDir],
      { encoding: 'utf8' },
    );
    expect(out).toContain('(DRY RUN)');
    expect(out).toContain('eligible=1');
    expect(out).toContain('downloaded=1');
    expect(out).toContain('labelsAdded=1');
    // Dry run must NOT create corpusDir or field-labels.json
    expect(existsSync(corpusDir)).toBe(false);
  });

  it('sanitizes filenames safely and builds complete label records', () => {
    expect(sanitizeSpFileName('../../secret/../../file name (1).pdf')).toBe('file_name__1_.pdf');
    const rec = buildFieldLabelFromSpRow(
      { ID: 9, FileLeafRef: 'quote.pdf', Vendor: 'Acme', Amount: '$120.50', DocNumber: 'Q-9', DocDate: '2026-11-01', ConfirmedAt: '2026-11-02T00:00:00Z' },
      'quote',
      'a'.repeat(64),
      'quote/aaaaaaaaaaaa-quote.pdf',
      [],
    );
    expect(rec.total).toBe(120.5);
    expect(rec.docDate).toBe('2026-11-01');
  });
});
