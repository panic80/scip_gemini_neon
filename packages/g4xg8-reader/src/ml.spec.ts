import { describe, expect, it } from 'vitest';
import {
  ML_DOC_CLASSES,
  buildSeedTrainingDocs,
  isDomainSafeTerm,
  predictMlModel,
  trainDocumentClassifier,
} from './ml-trainer';
import { buildTestPdf } from './pdf-fixture-builder';
import { runNative } from './runner';

describe('Embedded ML Document Classifier (Option 2)', () => {
  it('trains a compact PII-safe TF-IDF + layout Multinomial Logistic Regression model with high CV accuracy', () => {
    const docs = buildSeedTrainingDocs();
    // Inject synthetic PII that MUST be stripped from vocab
    docs[0].text +=
      '\nAccount # 99900012345 Email: jane.doe@example.invalid UniqueSecretPersonNameXYZ $9,876.54';

    const { model, report } = trainDocumentClassifier(docs, {
      maxVocab: 220,
      minDf: 2,
      folds: 4,
      epochs: 220,
      lr: 0.12,
      l2: 0.002,
    });

    expect(model.classes).toEqual([...ML_DOC_CLASSES]);
    expect(model.vocab.length).toBeGreaterThan(30);
    expect(model.vocab.length).toBeLessThanOrEqual(220);

    // Strict PII safety: no account numbers, emails, dollar figures, or single-doc names in vocab
    const vocabJoined = model.vocab.join(' ');
    expect(vocabJoined).not.toContain('99900012345');
    expect(vocabJoined).not.toContain('jane');
    expect(vocabJoined).not.toContain('uniquesecretpersonnamexyz');
    expect(vocabJoined).not.toContain('9876');
    expect(vocabJoined).not.toContain('@');
    for (const term of model.vocab) {
      expect(term).toMatch(/^(?:[a-z0-9]+(?:_[a-z0-9]+)?|c:[a-z]{4})$/);
      expect(term).not.toMatch(/\d{5,}/);
      expect(isDomainSafeTerm(term)).toBe(true);
    }

    // Compact size for Office Scripts embedding
    expect(JSON.stringify(model).length).toBeLessThan(65_000);

    // Strong cross-validation accuracy across all document types
    expect(report.cvAccuracy).toBeGreaterThanOrEqual(0.88);
    expect(report.macroF1).toBeGreaterThanOrEqual(0.85);

    // Spot-check probability output
    const pred = predictMlModel(model, {
      text: 'GOVERNMENT OF CANADA PURCHASE ORDER GC 111 PO Number 45001234 Supplier Delivery Date Section 32 Fund Centre Cost Centre Subtotal HST Total',
      struct: [0, 0.77, 5.2, 2.5, 1, 2.1, 1, 0, 3, 2, 1, 1, 0, 0],
    });
    expect(pred.kind).toBe('gc111');
    expect(pred.prob).toBeGreaterThan(0.75);
  });

  it('runs embedded ML inference inside G4xG8FastNativeV3 and rescues OCR-garbled forms where strict regex fails', async () => {
    // Deliberately OCR-garble "GC 111" -> "GC l11", "Purchase Order" -> "Purchasc Ordcr",
    // and "Commande d'Achat" -> "Cornmande d'Achaf" so deterministic regex misses GC 111,
    // verifying that the real-data-trained embedded ML model still rescues it cleanly!
    const garbledGc111 = buildTestPdf({
      pages: [
        [
          'GC l11   Governrnent of Cariada   Purchasc Ordcr   Cornmande dAchaf',
          'Issue Date: 2026-10-15   Amendment: 001   FOB / FAB: Destination',
          'Financial Codes - Codes financiers   Estimated total cost - Prix total prevu',
          'Requisition No: DND-2227-1022   Catalogue Number: 44120',
          'Supplier: Northern Field Supplies Ltd.',
          'Consignee Ship To: 32 CBG HQ Denison Armoury',
          'Section 32 Certification Authority   Contracting Authority',
          'Subtotal: $800.00   HST: $104.00   Total: $904.00',
        ],
      ],
    });

    const res = await runNative(garbledGc111, {
      fileName: 'V3~auto~garbled-gc111.pdf',
      mode: 'auto',
    });
    expect(res.ok).toBe(true);
    const ml = res.ml as { kind: string; prob: number; modelVersion: string; override: boolean };
    expect(ml).toBeDefined();
    expect(ml.modelVersion).toBeTruthy();
    expect(ml.kind).toBe('gc111');
    expect(ml.prob).toBeGreaterThan(0.55);
    expect(ml.override).toBe(true);
    expect(res.kind).toBe('gc111');
  });

  it('rescues OCR-garbled gas receipt where strict regex misses title', async () => {
    const garbledGas = buildTestPdf({
      pages: [
        [
          'STATION FUEL MART #104',
          '2026-11-20 14:15',
          'PUMP 02   REG UNLEADED',
          '42.10 L @ 1.599',
          'HST 7.76',
          'TOTAL PAID 67.32',
          'CARD ENDING 0421 APPROVED',
        ],
      ],
    });
    const res = await runNative(garbledGas, {
      fileName: 'V3~auto~garbled-gas.pdf',
      mode: 'auto',
    });
    const ml = res.ml as { kind: string; prob: number };
    expect(ml).toBeDefined();
    expect(ml.kind).toBe('gas_receipt');
    expect(ml.prob).toBeGreaterThan(0.55);
  });
});
