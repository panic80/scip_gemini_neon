import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';

export type FieldName = 'vendor' | 'total' | 'tax' | 'docNo' | 'docDate';

export interface MlFieldRankerHead {
  featureNames: string[];
  mean: number[];
  std: number[];
  weights: number[];
  bias: number; // logit of virtual NONE class
}

export interface CompactMlFieldRankerModel {
  version: string;
  vendor: MlFieldRankerHead;
  total: MlFieldRankerHead;
  tax: MlFieldRankerHead;
  docNo: MlFieldRankerHead;
  docDate: MlFieldRankerHead;
  meta: {
    trainedAt: string;
    docCount: number;
    top1Acc: Record<FieldName, number>;
  };
}

export interface RankerExample {
  docId: string;
  candidates: number[][]; // [numCands][numFeatures]
  targetIndex: number; // 0..numCands-1, or -1 if NONE is true
}

export interface FieldTrainingDocSpec {
  id: string;
  kind: string;
  pdf: Buffer;
  gold: {
    vendor: string | null;
    total: number | null;
    tax: number | null;
    docNo: string | null;
    docDate: string | null;
  };
}

export const VENDOR_FEATURE_NAMES = [
  'yNorm',
  'isTopBand',
  'isFooterBand',
  'xLeftNorm',
  'fontSizeRatio',
  'hasCorpSuffix',
  'hasExplicitVendorLabel',
  'aboveAddressOrPhone',
  'isGovMasthead',
  'isBuyerOrBillTo',
  'isDocTitleOrFieldLabel',
  'isPersonNameShape',
  'isAllCapsShort',
  'wordCountNorm',
  'digitRatio',
  'isUnderBuyerHeader',
  'isUnderVendorHeader',
  'isGovForm',
];

export const MONEY_FEATURE_NAMES = [
  'yNorm',
  'isLastPage',
  'xRightNorm',
  'fontSizeRatio',
  'hasStrongTotal',
  'hasGenericTotal',
  'hasTotalInclTax',
  'hasSubLabel',
  'hasTaxOnly',
  'hasLineItemContext',
  'hasAuxLabel',
  'matchesSubPlusTax',
  'matchesItemsOrSub',
  'isMaxOnPage',
  'taxRatioInRange',
  'labelIsAbove',
];

export const DOC_NO_FEATURE_NAMES = [
  'yNorm',
  'xRightNorm',
  'hasPrimaryLeft',
  'hasPrimaryAbove',
  'hasPoOrAcct',
  'isTaxOrPhone',
  'isFormNo',
  'hasAlphaPrefix',
  'hasHyphenOrUnder',
  'isPure4to8Digits',
  'isStandaloneCode',
  'isStarredCode',
  'isDateNearby',
  'isQuoteOrInvDoc',
];

export const DOC_DATE_FEATURE_NAMES = [
  'yNorm',
  'isTopHeader',
  'hasPrimaryLeft',
  'hasPrimaryAbove',
  'hasExpiry',
  'hasEvent',
  'hasFormEdition',
  'yearRecent',
  'isInTableRow',
  'isFirstHeader',
  'isSure',
  'xRightNorm',
];

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function fitListwiseHead(
  examples: RankerExample[],
  featureNames: string[],
  opts: { epochs?: number; lr?: number; l2?: number } = {},
): MlFieldRankerHead {
  const nF = featureNames.length;
  const epochs = opts.epochs ?? 320;
  const lr = opts.lr ?? 0.08;
  const l2 = opts.l2 ?? 0.002;

  // Compute mean & std across all candidates in all training docs
  const mean = new Array<number>(nF).fill(0);
  const std = new Array<number>(nF).fill(1);
  let totalCands = 0;
  for (const ex of examples) {
    for (const c of ex.candidates) {
      totalCands++;
      for (let f = 0; f < nF; f++) mean[f] += c[f] ?? 0;
    }
  }
  if (totalCands > 0) {
    for (let f = 0; f < nF; f++) mean[f] /= totalCands;
    for (let f = 0; f < nF; f++) {
      let vSum = 0;
      for (const ex of examples) {
        for (const c of ex.candidates) {
          const d = (c[f] ?? 0) - mean[f];
          vSum += d * d;
        }
      }
      const sd = Math.sqrt(vSum / totalCands);
      std[f] = sd > 1e-6 ? sd : 1;
    }
  }

  // Standardize once
  const stdEx = examples.map((ex) => ({
    targetIndex: ex.targetIndex,
    cands: ex.candidates.map((c) => {
      const z = new Float64Array(nF);
      for (let f = 0; f < nF; f++) {
        const v = ((c[f] ?? 0) - mean[f]) / std[f];
        z[f] = Math.max(-4, Math.min(4, v));
      }
      return z;
    }),
  }));

  const w = new Float64Array(nF);
  let bias = -0.5; // NONE class logit
  const mw = new Float64Array(nF);
  const vw = new Float64Array(nF);
  let mb = 0;
  let vb = 0;
  const gw = new Float64Array(nF);
  const b1 = 0.9;
  const b2 = 0.999;
  const eps = 1e-8;

  for (let epoch = 1; epoch <= epochs; epoch++) {
    gw.fill(0);
    let gb = 0;
    let activeDocs = 0;

    for (const ex of stdEx) {
      const k = ex.cands.length;
      if (k === 0 && ex.targetIndex !== -1) continue;
      activeDocs++;

      // Logits for 0..k-1 plus virtual NONE at index k
      const logits = new Float64Array(k + 1);
      let maxL = bias;
      logits[k] = bias;
      for (let j = 0; j < k; j++) {
        const cj = ex.cands[j];
        let s = 0;
        for (let f = 0; f < nF; f++) s += w[f] * cj[f];
        logits[j] = s;
        if (s > maxL) maxL = s;
      }

      let sumExp = 0;
      const probs = new Float64Array(k + 1);
      for (let j = 0; j <= k; j++) {
        const e = Math.exp(logits[j] - maxL);
        probs[j] = e;
        sumExp += e;
      }
      for (let j = 0; j <= k; j++) probs[j] /= sumExp || 1;

      const targetSlot = ex.targetIndex >= 0 && ex.targetIndex < k ? ex.targetIndex : k;
      for (let j = 0; j < k; j++) {
        const diff = probs[j] - (j === targetSlot ? 1 : 0);
        const cj = ex.cands[j];
        for (let f = 0; f < nF; f++) gw[f] += diff * cj[f];
      }
      gb += probs[k] - (targetSlot === k ? 1 : 0);
    }

    const invN = 1 / Math.max(1, activeDocs);
    const b1c = 1 - Math.pow(b1, epoch);
    const b2c = 1 - Math.pow(b2, epoch);
    for (let f = 0; f < nF; f++) {
      const grad = gw[f] * invN + l2 * w[f];
      mw[f] = b1 * mw[f] + (1 - b1) * grad;
      vw[f] = b2 * vw[f] + (1 - b2) * grad * grad;
      w[f] -= (lr * (mw[f] / b1c)) / (Math.sqrt(vw[f] / b2c) + eps);
    }
    const gradB = gb * invN + l2 * 0.25 * bias;
    mb = b1 * mb + (1 - b1) * gradB;
    vb = b2 * vb + (1 - b2) * gradB * gradB;
    bias -= (lr * (mb / b1c)) / (Math.sqrt(vb / b2c) + eps);
  }

  return {
    featureNames: [...featureNames],
    mean: mean.map(round3),
    std: std.map(round3),
    weights: Array.from(w, round3),
    bias: round3(bias),
  };
}

export function predictListwiseHead(
  head: MlFieldRankerHead,
  candidates: number[][],
): { bestIndex: number; prob: number; noneProb: number } {
  if (candidates.length === 0) return { bestIndex: -1, prob: 0, noneProb: 1 };
  const k = candidates.length;
  const logits = new Array<number>(k + 1);
  let maxL = head.bias;
  logits[k] = head.bias;
  for (let j = 0; j < k; j++) {
    let s = 0;
    const c = candidates[j];
    for (let f = 0; f < head.weights.length; f++) {
      const z = Math.max(-4, Math.min(4, ((c[f] ?? 0) - head.mean[f]) / (head.std[f] || 1)));
      s += head.weights[f] * z;
    }
    logits[j] = s;
    if (s > maxL) maxL = s;
  }
  const exps = logits.map((v) => Math.exp(v - maxL));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  let bestSlot = 0;
  for (let j = 1; j <= k; j++) if (exps[j] > exps[bestSlot]) bestSlot = j;
  const noneProb = round3(exps[k] / sum);
  if (bestSlot === k) return { bestIndex: -1, prob: 0, noneProb };
  return { bestIndex: bestSlot, prob: round3(exps[bestSlot] / sum), noneProb };
}

export function trainAndEvalFieldHead(
  examples: RankerExample[],
  featureNames: string[],
  folds = 4,
): { head: MlFieldRankerHead; cvTop1Acc: number } {
  let correct = 0;
  let total = 0;
  const buckets: RankerExample[][] = Array.from({ length: folds }, () => []);
  examples.forEach((ex, i) => buckets[i % folds].push(ex));

  for (let f = 0; f < folds; f++) {
    const val = buckets[f];
    if (val.length === 0) continue;
    const tr = buckets.flatMap((b, i) => (i === f ? [] : b));
    if (tr.length === 0) continue;
    const foldHead = fitListwiseHead(tr, featureNames);
    for (const ex of val) {
      const pred = predictListwiseHead(foldHead, ex.candidates);
      total++;
      if (pred.bestIndex === ex.targetIndex) correct++;
    }
  }
  const head = fitListwiseHead(examples, featureNames);
  return { head, cvTop1Acc: round3(total > 0 ? correct / total : 0) };
}

// Helper: convert top-down y (0 at top of 792pt page) to PDF bottom-up y (792 - y)
function L(x: number, topY: number, text: string, size = 10): TextLineSpec {
  return { x, y: Math.max(20, 792 - topY), text, size };
}

/**
 * Generates 24 diverse 2D-spatial PDF layouts (standard invoices, 2-column contractor invoices,
 * horizontal columnar quotes, bilingual GC 111s, DRMIS CF 942s, footer-letterhead receipts,
 * French invoices/quotes, tax-exempt docs, and POS receipts) for zero-PII spatial ranker training.
 */
export function buildSpatialFieldTrainingDocs(): FieldTrainingDocSpec[] {
  const docs: FieldTrainingDocSpec[] = [];
  const add = (
    id: string,
    kind: string,
    lines: TextLineSpec[],
    gold: FieldTrainingDocSpec['gold'],
  ) => {
    docs.push({ id, kind, pdf: buildTestPdf({ pages: [lines] }), gold });
  };

  // 1-4: Standard Canadian vendor invoices (top-left vendor, right-side metadata, bottom-right totals)
  add(
    'std-inv-1',
    'invoice',
    [
      L(40, 42, 'Apex Tactical Supply Inc.', 15),
      L(40, 60, '410 Industrial Road, Ottawa, ON K1G 3N4', 9),
      L(40, 74, 'Tel: 613-555-0142  GST # 812345678RT0001', 9),
      L(420, 42, 'INVOICE', 16),
      L(390, 64, 'Invoice No: INV-2026-4410', 10),
      L(390, 78, 'Invoice Date: 2026-10-14', 10),
      L(390, 92, 'Due Date: 2026-11-13', 10),
      L(40, 118, 'BILL TO:', 9),
      L(40, 132, '32 CBG HQ Denison Armoury', 10),
      L(40, 146, '1 Yukon Lane, Toronto, ON M3K 0A1', 9),
      L(40, 210, 'Item   Description   Qty   Unit Price   Amount', 9),
      L(40, 230, '101    Field Storage Cases   4 EA   $125.00   $500.00', 9),
      L(390, 510, 'Subtotal', 10),
      L(490, 510, '$500.00', 10),
      L(390, 526, 'HST 13%', 10),
      L(490, 526, '$65.00', 10),
      L(390, 546, 'Grand Total', 12),
      L(490, 546, '$565.00', 12),
    ],
    { vendor: 'Apex Tactical Supply Inc.', total: 565, tax: 65, docNo: 'INV-2026-4410', docDate: '2026-10-14' },
  );

  add(
    'std-inv-2-fr',
    'invoice',
    [
      L(40, 40, 'Equipement Boreal Ltee', 15),
      L(40, 58, '220 Rue Saint-Jacques, Montreal, QC H2Y 1M6', 9),
      L(40, 72, 'Tel: 514-555-0188', 9),
      L(410, 40, 'FACTURE', 16),
      L(380, 62, 'Facture No: FAC-8821', 10),
      L(380, 76, 'Date de facture: 2026-09-22', 10),
      L(380, 90, 'Echeance: 2026-10-22', 10),
      L(40, 118, 'Facturer a:', 9),
      L(40, 132, 'Department of National Defence', 10),
      L(40, 210, '1   Tentes modulaires   2   400.00   800.00', 9),
      L(380, 500, 'Sous-total', 10),
      L(490, 500, '800.00', 10),
      L(380, 516, 'TPS 5%', 10),
      L(490, 516, '40.00', 10),
      L(380, 536, 'Total a payer', 12),
      L(490, 536, '840.00', 12),
    ],
    { vendor: 'Equipement Boreal Ltee', total: 840, tax: 40, docNo: 'FAC-8821', docDate: '2026-09-22' },
  );

  add(
    'std-inv-3-notax',
    'invoice',
    [
      L(40, 44, 'Northern Catering Services Corp.', 14),
      L(40, 62, '88 King Street West, Toronto, ON M5H 1A1', 9),
      L(410, 44, 'INVOICE', 15),
      L(380, 66, 'Inv # NC-90412', 10),
      L(380, 82, 'Date: 2026-08-19', 10),
      L(40, 118, 'Sold To:', 9),
      L(40, 132, '32 Canadian Brigade Group HQ', 10),
      L(40, 210, 'Boxed Lunches Training Exercise   30 EA   $15.00   $450.00', 9),
      L(390, 520, 'Subtotal', 10),
      L(490, 520, '$450.00', 10),
      L(390, 540, 'Total Due', 12),
      L(490, 540, '$450.00', 12),
    ],
    { vendor: 'Northern Catering Services Corp.', total: 450, tax: null, docNo: 'NC-90412', docDate: '2026-08-19' },
  );

  // 4-6: 2-column contractor/musician invoices (label-above-value DA TE / INVOICE NO. / CONTRACT/LPO#, person vendor above address)
  for (const [idx, person, addr, city, postal, dStr, dIso, invNo, amt] of [
    ['1', 'Jordan Avery', '114 Oakwood Ave', 'Toronto, ON', 'M6E 2T9', '30-Jun-26', '2026-06-30', '1042', 191.64],
    ['2', 'Taylor Morgan', '28 Maple Crescent', 'Scarborough, ON', 'M1E 4S4', '31-Aug-25', '2025-08-31', '1018', 287.46],
    ['3', 'Morgan Ellis', '55 Cedar Road', 'Mississauga, ON', 'L5B 1M2', '28-Feb-26', '2026-02-28', 'ME-02-26', 95.82],
  ] as const) {
    add(
      `contractor-inv-${idx}`,
      'invoice',
      [
        L(40, 60, 'INVOICE', 14),
        L(380, 88, 'DA TE', 11),
        L(40, 104, person, 11),
        L(380, 104, dStr, 11),
        L(40, 120, addr, 11),
        L(380, 120, 'CONTRACT/LPO#', 11),
        L(40, 136, city, 11),
        L(380, 136, '5024AA2024999', 11),
        L(40, 152, postal, 11),
        L(380, 152, 'INVOICE NO.', 11),
        L(380, 168, invNo, 11),
        L(40, 186, 'BILL TO', 11),
        L(40, 202, '7th Toronto Regiment, RCA', 11),
        L(40, 218, 'Moss Park Armoury, 130 Queen St E.', 10),
        L(40, 270, 'ITEM NO.   FEES (GL 4927)   AMOUNT', 10),
        L(40, 286, `1  15-Jun-26  Rehearsal Services   $${amt.toFixed(2)}`, 9),
        L(360, 520, 'SUBT OT AL', 11),
        L(480, 520, `$${amt.toFixed(2)}`, 11),
        L(360, 710, 'TOTAL', 15),
        L(480, 710, `$${amt.toFixed(2)}`, 15),
      ],
      { vendor: person, total: amt, tax: null, docNo: invNo, docDate: dIso },
    );
  }

  // 7-9: Horizontal columnar quotes (like Henry's: Sales Subtotal | Discount | Charges | EHF | Sales tax | Grand Total on row above values!)
  for (const [idx, vend, qNo, qDate, expDate, sub, tax, tot] of [
    ['1', 'Granite Photo Supply Inc.', 'Q-0188210-1', '2026-05-30', '2026-06-29', 200.0, 26.0, 226.0],
    ['2', 'Precision Optics Enterprises Inc.', 'Q-0194421-2', '2026-07-12', '2026-08-11', 63.33, 0.0, 63.33],
    ['3', 'Metro Audio Systems Ltd.', 'Q-0201155-1', '2026-09-04', '2026-10-04', 1240.0, 161.2, 1401.2],
  ] as const) {
    add(
      `col-quote-${idx}`,
      'quote',
      [
        L(40, 42, vend, 9),
        L(40, 56, '350 Creditstone Rd., Unit #104', 8),
        L(40, 68, 'Vaughan, Ontario L4K 3Z2', 8),
        L(40, 90, 'sales@example.ca  GST # 729817734', 8),
        L(40, 148, 'Sold To', 8),
        L(40, 164, '32 CANADIAN BRIGADE GRP HEADQUARTERS', 8),
        L(40, 178, '1 YUKON LN, Toronto, ON M3K 0A1', 8),
        L(340, 198, 'Quotation', 14),
        L(340, 228, 'Number', 8),
        L(420, 228, qNo, 8),
        L(340, 242, 'Date', 8),
        L(420, 242, qDate, 8),
        L(340, 276, 'Quotation deadline', 8),
        L(450, 276, expDate, 8),
        L(340, 318, 'Sold to Account', 8),
        L(450, 318, 'C096688', 8),
        L(40, 420, `V357AM  Spring Clamp Kit   3.00 Ea   21.11   ${sub.toFixed(2)}`, 8),
        L(40, 528, 'Currency', 8),
        L(105, 528, 'Sales Subtotal', 8),
        L(195, 528, 'Total discount', 8),
        L(275, 528, 'Charges', 8),
        L(335, 528, 'Total EHF', 8),
        L(405, 528, 'Sales tax', 8),
        L(490, 528, 'Grand Total', 8),
        L(40, 544, 'CAD', 8),
        L(105, 544, sub.toFixed(2), 8),
        L(195, 544, '0.00', 8),
        L(275, 544, '0.00', 8),
        L(335, 544, '0.00', 8),
        L(405, 544, tax.toFixed(2), 8),
        L(490, 544, tot.toFixed(2), 8),
      ],
      { vendor: vend, total: tot, tax: tax > 0 ? tax : null, docNo: qNo, docDate: qDate },
    );
  }

  // 10-12: Other vendor quotes (Account Manager distractor, Event Name distractor, standalone *SQO* code)
  add(
    'quote-standalone-code',
    'quote',
    [
      L(40, 40, 'Clearview Imaging Ltd.', 13),
      L(40, 56, '499 Bank Street, Ottawa, ON K2P 1Z2', 9),
      L(40, 70, 'Tel: 613-555-4700', 9),
      L(390, 40, 'QUOTE', 15),
      L(390, 58, '*SQO2158977*', 10),
      L(390, 74, 'Sales Quote Date: 2026-04-24', 9),
      L(390, 88, 'Valid Until: 2026-05-24', 9),
      L(40, 120, 'Bill To:', 9),
      L(40, 134, '32 CBG HQ Signals', 9),
      L(390, 490, 'Subtotal', 10),
      L(490, 490, '$1,042.94', 10),
      L(390, 506, 'HST 13%', 10),
      L(490, 506, '$135.58', 10),
      L(390, 524, 'Quote Total', 11),
      L(490, 524, '$1,178.52', 11),
    ],
    { vendor: 'Clearview Imaging Ltd.', total: 1178.52, tax: 135.58, docNo: 'SQO2158977', docDate: '2026-04-24' },
  );

  add(
    'quote-acct-mgr-distractor',
    'quote',
    [
      L(40, 40, 'Office Depot Business Solutions Inc.', 13),
      L(40, 56, '550 Pendant Dr, Mississauga, ON L5T 2W6', 9),
      L(360, 42, 'Account Manager: Sam', 9),
      L(360, 56, 'Account #: 809423', 9),
      L(360, 70, 'Quote #: PC_030979', 9),
      L(360, 84, 'Quote Date: 2026-05-09', 9),
      L(360, 98, 'Expires: 2026-06-08', 9),
      L(40, 118, 'Account Name: 32 CBG HQ G6', 9),
      L(390, 500, 'Subtotal', 10),
      L(490, 500, '$149.90', 10),
      L(390, 516, 'HST', 10),
      L(490, 516, '$19.49', 10),
      L(390, 534, 'Total CAD', 11),
      L(490, 534, '$169.39', 11),
    ],
    { vendor: 'Office Depot Business Solutions Inc.', total: 169.39, tax: 19.49, docNo: 'PC_030979', docDate: '2026-05-09' },
  );

  add(
    'quote-event-catering',
    'quote',
    [
      L(40, 38, 'Event Quote - CATERING ONLY', 14),
      L(40, 62, 'Event Name: 32 Canadian Brigade Group', 10),
      L(40, 76, 'Event Date: 2026-10-17', 10),
      L(380, 62, 'Quote Date: 2026-09-10', 10),
      L(380, 76, 'Quote # EV-2026-88', 10),
      L(380, 490, 'Subtotal', 10),
      L(490, 490, '$3,106.63', 10),
      L(380, 506, 'HST 13%', 10),
      L(490, 506, '$403.86', 10),
      L(380, 524, 'Estimated Total', 12),
      L(490, 524, '$3,510.49', 12),
      L(40, 670, 'Harbourview Catering Group Inc.', 11),
      L(40, 686, '210 Queens Quay West, Toronto, ON M5J 2Y7', 9),
      L(40, 700, 'Tel: 416-555-8820', 9),
    ],
    { vendor: 'Harbourview Catering Group Inc.', total: 3510.49, tax: 403.86, docNo: 'EV-2026-88', docDate: '2026-09-10' },
  );

  // 13-16: DRMIS CF 942 Call-Up Against a Standing Offer (GoC masthead distractor, To: - A : vendor below header, Order No., Order date YYYY.MM.DD, Gross Price + HST Tax!)
  for (const [idx, vend, addr, soaNo, ordNo, ordDate, reqDate, gross, hst] of [
    ['1', 'ROCK NETWORKS INC', '104-89 CUTLER AVE, DARTMOUTH NS B3B 0J5', 'E60HN-21GNTR/001/HN', 'W3658-4502733805', '2026.04.09', '2026.05.09', 98454.09, 12799.03],
    ['2', 'GRAND & TOY LIMITED', '200 AVIVA PARK DR, VAUGHAN ON L4L 9C7', 'E60PD-190001/002/PD', 'W3658-4502811204', '2026.05.13', '2026.06.01', 218.85, 28.45],
    ['3', 'STAPLES PROFESSIONAL INC', '550 PENDANT DR, MISSISSAUGA ON L5T 2W6', 'E60PD-190001/005/PD', 'W3658-4502904412', '2026.06.25', '2026.07.15', 3987.62, 518.39],
    ['4', 'WHOLESOME CRAVINGS INC', '42 COMMERCE BLVD, TORONTO ON M4B 1X2', 'E6TOR-25RM04/001/TOR', 'W3658-4502955110', '2026.07.08', '2026.07.20', 1679.38, 218.32],
  ] as const) {
    const compTotal = Math.round((gross + hst) * 100) / 100;
    add(
      `cf942-drmis-${idx}`,
      'cf942',
      [
        L(40, 18, 'Government of Canada', 10),
        L(200, 18, 'Call-up Against a Standing Offer', 10),
        L(40, 31, 'Gouvernement du Canada', 10),
        L(200, 31, 'Commande subsequente a une offre a commandes', 10),
        L(40, 44, 'To: - A :', 7),
        L(180, 44, 'Originator - Initiateur', 7),
        L(300, 44, 'Standing Offer Number', 7),
        L(440, 44, 'Order No.', 7),
        L(40, 56, vend, 8),
        L(180, 56, '32 CBG HQ', 9),
        L(300, 56, soaNo, 8),
        L(440, 56, ordNo, 9),
        L(40, 68, addr, 8),
        L(440, 74, 'Order date', 7),
        L(440, 90, ordDate, 9),
        L(440, 118, 'Required date', 7),
        L(440, 134, reqDate, 9),
        L(40, 165, 'Item No.  Description  Quantity  Unit Price  Ext.Price', 8),
        L(40, 192, `00001  SUPPLIES  10 EA  ${gross.toFixed(2)}`, 9),
        L(40, 260, 'Gross Price', 10),
        L(460, 260, gross.toFixed(2), 10),
        L(40, 276, 'HST Tax 13.000 %', 10),
        L(460, 276, hst.toFixed(2), 10),
        L(40, 368, 'INCOTERM', 7),
        L(430, 368, 'Amount - Montant / CAD', 7),
        ...(idx === '2' || idx === '4' ? [L(460, 384, compTotal.toFixed(2), 10)] : []),
      ],
      { vendor: vend, total: compTotal, tax: hst, docNo: ordNo, docDate: ordDate.replace(/\./g, '-') },
    );
  }

  // 17-20: Official Bilingual GC 111 Purchase Orders (GoC masthead distractor, TO - A vendor, SHIP TO buyer, Estimated total cost label-above-value, GC 111 (2013-10) edition date distractor!)
  for (const [idx, vend, addr, poNo, issueDate, estCost, hst] of [
    ['1', 'NORTHSTAR FIELD SUPPLY INC.', '150 Britannia Rd E, Mississauga ON L4Z 1S6', '4500912344', '2026-08-14', 1130.0, 130.0],
    ['2', 'CANADIAN SAFETY EQUIPMENT LTD.', '890 Progress Ave, Toronto ON M1H 2X5', '4500948812', '2026-09-03', 2825.0, 325.0],
    ['3', 'SUMMIT OFFICE SYSTEMS CORP.', '310 Bayview Dr, Barrie ON L4N 4Y8', '4500970155', '2026-10-11', 565.0, 65.0],
    ['4', 'ONTARIO MEDICAL SUPPLIES INC.', '1200 Caledonia Rd, Toronto ON M6A 2W5', '4500991042', '2026-11-02', 4520.0, 520.0],
  ] as const) {
    const sub = Math.round((estCost - hst) * 100) / 100;
    add(
      `gc111-bilingual-${idx}`,
      'gc111',
      [
        L(40, 28, 'Government   Gouvernement', 10),
        L(40, 41, 'of Canada   du Canada', 10),
        L(240, 41, "PURCHASE ORDER   COMMANDE D'ACHAT", 12),
        L(40, 64, 'Financial Codes - Codes financiers', 8),
        L(380, 64, 'Estimated total cost - Prix total prevu', 8),
        L(40, 78, '3658  C190  GL 52110', 9),
        L(420, 78, `$${estCost.toFixed(2)}`, 10),
        L(40, 108, 'ISSUED BY - PREPARE PAR', 8),
        L(380, 108, 'Order No.', 8),
        L(40, 122, '32 CBG HQ Logistics', 9),
        L(380, 122, poNo, 10),
        L(380, 144, 'Issue Date', 8),
        L(380, 158, issueDate, 9),
        L(40, 224, 'TO - A', 8),
        L(310, 224, 'SHIP TO - EXPEDIER A', 8),
        L(40, 238, vend, 9),
        L(310, 238, '32 CBG HQ Denison Armoury', 9),
        L(40, 252, addr, 8),
        L(310, 252, '1 Yukon Lane, Toronto, ON M3K 0A1', 8),
        L(40, 345, 'Item No.  Catalogue number / Description  Quantity  Unit price  Extended price', 8),
        L(40, 365, `1  CAT-441  Operational Supplies  10 EA  ${(sub / 10).toFixed(2)}  ${sub.toFixed(2)}`, 8),
        L(380, 470, 'Subtotal', 9),
        L(470, 470, `$${sub.toFixed(2)}`, 9),
        L(380, 486, 'HST 13%', 9),
        L(470, 486, `$${hst.toFixed(2)}`, 9),
        L(40, 668, 'GC 111 (2013-10) 7540-21-909-5477', 8),
      ],
      { vendor: vend, total: estCost, tax: hst, docNo: poNo, docDate: issueDate },
    );
  }

  // 21-24: Receipts (footer-letterhead like Liberty Grand, POS hardware receipt, gas receipt)
  add(
    'receipt-footer-letterhead',
    'receipt',
    [
      L(40, 36, 'RECEIPT', 20),
      L(40, 120, "ATTENTION: Toronto Garrison Officers' Ball", 9),
      L(40, 134, 'ADDRESS: 660 Fleet Street West, Toronto, ON', 9),
      L(370, 134, 'RECEIPT NUMBER  041126-TGOB', 9),
      L(370, 148, 'RECEIPT DATE  Nov 28, 2025', 9),
      L(40, 210, 'DATE OF FUNCTION: Saturday, April 11, 2026', 9),
      L(40, 248, 'HST#867136376', 9),
      L(40, 292, 'DEP #1  $10,000.00  Nov 28, 2025  MC***2037  $10,000.00', 9),
      L(440, 376, 'TOTAL', 10),
      L(440, 412, '$10,000.00', 10),
      L(40, 512, 'Liberty Grand Entertainment Complex', 10),
      L(40, 526, '25 British Columbia Road', 9),
      L(40, 540, 'Toronto, Ontario M6K 3C3', 9),
      L(40, 560, 'Tel: 416-555-2600', 9),
    ],
    { vendor: 'Liberty Grand Entertainment Complex', total: 10000, tax: null, docNo: '041126-TGOB', docDate: '2025-11-28' },
  );

  add(
    'receipt-footer-2',
    'receipt',
    [
      L(40, 36, 'PAYMENT RECEIPT', 18),
      L(40, 118, 'CUSTOMER: 32 CBG HQ Mess', 9),
      L(360, 118, 'Receipt No: REC-2026-771', 9),
      L(360, 134, 'Receipt Date: 2026-08-05', 9),
      L(40, 204, 'Event Date: 2026-11-14', 9),
      L(440, 370, 'TOTAL', 10),
      L(440, 392, '$2,450.00', 10),
      L(40, 520, 'Royal York Banquet Hall Ltd.', 10),
      L(40, 534, '100 Front Street West, Toronto, ON M5J 1E3', 9),
      L(40, 548, 'Phone: 416-555-3681', 9),
    ],
    { vendor: 'Royal York Banquet Hall Ltd.', total: 2450, tax: null, docNo: 'REC-2026-771', docDate: '2026-08-05' },
  );

  add(
    'receipt-pos-hardware',
    'receipt',
    [
      L(40, 38, 'Home Building Hardware Inc.', 13),
      L(40, 54, '1820 Eglinton Ave E, Toronto, ON M4A 1K9', 9),
      L(40, 68, 'Tel: 416-555-9012', 9),
      L(40, 86, 'SALES RECEIPT', 11),
      L(40, 102, 'Date: 2026-10-19', 9),
      L(40, 148, 'Heavy Duty Tarps   2 EA   $24.99   $49.98', 9),
      L(40, 164, 'Bungee Cords Pack  1 EA   $15.02   $15.02', 9),
      L(40, 210, 'Subtotal', 10),
      L(240, 210, '$65.00', 10),
      L(40, 226, 'HST 13%', 10),
      L(240, 226, '$8.45', 10),
      L(40, 246, 'Total Paid', 12),
      L(240, 246, '$73.45', 12),
      L(40, 270, 'VISA APPROVED AUTH 492011', 9),
    ],
    { vendor: 'Home Building Hardware Inc.', total: 73.45, tax: 8.45, docNo: null, docDate: '2026-10-19' },
  );

  add(
    'receipt-gas',
    'gas_receipt',
    [
      L(40, 38, 'Petro-Canada Service Station #412', 12),
      L(40, 54, '940 Sheppard Ave W, Toronto, ON M3H 2T6', 9),
      L(40, 72, 'FUEL RECEIPT', 10),
      L(40, 88, 'Date: 2026-11-04', 9),
      L(40, 132, 'PUMP 04 REGULAR UNLEADED  44.50 L @ 1.549/L', 9),
      L(40, 170, 'Subtotal', 9),
      L(220, 170, '$61.00', 9),
      L(40, 186, 'HST Included', 9),
      L(220, 186, '$7.93', 9),
      L(40, 204, 'TOTAL PAID CAD', 11),
      L(220, 204, '$68.93', 11),
      L(40, 228, 'FLEET CARD APPROVED', 9),
    ],
    { vendor: 'Petro-Canada Service Station #412', total: 68.93, tax: 7.93, docNo: null, docDate: '2026-11-04' },
  );

  return docs;
}
