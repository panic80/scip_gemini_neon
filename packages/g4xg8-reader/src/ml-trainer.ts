export const ML_DOC_CLASSES = [
  'dnd645',
  'gc111',
  'cf942',
  'invoice',
  'quote',
  'receipt',
  'gas_receipt',
  'ari_sheet',
  'ari_invoice',
  'declaration',
  'statement',
] as const;

export type MlDocClass = (typeof ML_DOC_CLASSES)[number];

export const ML_STRUCT_NAMES = [
  'logPages',
  'aspectRatio',
  'logChars',
  'logLines',
  'hasAcroFields',
  'logFieldCount',
  'hasSignatures',
  'imageRatio',
  'moneyPerPage',
  'datesPerPage',
  'hasTableHeader',
  'hasTaxLine',
  'hasFuelUnits',
  'hasOrderOrQuoteWord',
] as const;

export interface MlTrainingDoc {
  id: string;
  label: MlDocClass;
  text: string;
  struct: number[]; // length === ML_STRUCT_NAMES.length
}

export interface CompactMlModel {
  version: string;
  classes: MlDocClass[];
  vocab: string[];
  idf: number[];
  structNames: string[];
  structMean: number[];
  structStd: number[];
  structScale: number;
  weights: number[][]; // [numClasses][vocab.length + structNames.length]
  bias: number[]; // [numClasses]
  meta: {
    trainedAt: string;
    docCount: number;
    cvAccuracy: number;
    macroF1: number;
  };
}

export interface MlEvalReport {
  cvAccuracy: number;
  macroF1: number;
  perClass: Record<string, { precision: number; recall: number; f1: number; support: number }>;
  docCount: number;
}

export interface TrainOptions {
  maxVocab?: number;
  minDf?: number;
  folds?: number;
  epochs?: number;
  lr?: number;
  l2?: number;
  structScale?: number;
  version?: string;
}

const ALLOW_CODES = new Set([
  '645',
  '111',
  '942',
  '2227',
  's32',
  's34',
  'gst',
  'hst',
  'tps',
  'tvh',
  'qst',
  'pst',
  'pbn',
  'soa',
  'lpo',
  'ari',
  'po',
  'io',
  'gl',
  'uic',
  'dnd',
  'mdn',
  'gc',
  'cf',
  'fc',
]);

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'are', 'was', 'were',
  'will', 'have', 'has', 'not', 'but', 'all', 'any', 'can', 'our', 'your',
  'les', 'des', 'une', 'pour', 'avec', 'dans', 'par', 'sur', 'que', 'qui',
  'est', 'sont', 'aux', 'vous', 'votre', 'notre',
]);

/**
 * Curated bilingual (EN/FR) document, procurement, finance, fleet, and form lexicon.
 * Enforcing this allowlist in selectVocab guarantees by construction that NO personal
 * names, unit identifiers, street addresses, or vendor-specific PII can EVER enter
 * ml-model.json or G4xG8FastNativeV3.osts — even when training on hundreds of real PDFs.
 */
export const ML_DOMAIN_LEXICON = new Set([
  // Official form & tax/financial codes
  '645', '111', '942', '2227', 's32', 's34', 'gst', 'hst', 'tps', 'tvh', 'qst', 'pst', 'tvq',
  'pbn', 'soa', 'lpo', 'ari', 'po', 'io', 'gl', 'uic', 'dnd', 'mdn', 'gc', 'cf', 'fc',
  'pwgsc', 'tpsgc', 'fob', 'fab', 'cad', 'eft', 'pos', 'sku', 'nsn', 'uom', 'qty', 'qte', 'mse',
  'holman', 'mbill', 'inv', 'ref', 'div', 'subdiv', 'acct', 'reg', 'inc', 'ltd', 'ltee',
  // Government / DND forms (DND 645, GC 111, CF 942)
  'government', 'gouvernement', 'canada', 'national', 'defence', 'defense', 'nationale',
  'department', 'ministere', 'minister', 'ministre', 'public', 'works', 'travaux', 'publics',
  'services', 'gouvernementaux', 'canadian', 'armed', 'forces', 'armees', 'canadiennes',
  'form', 'formulaire', 'edition', 'page', 'pages', 'original', 'copy', 'copie',
  'requisition', 'demande', 'mobile', 'support', 'soutien', 'equipment', 'materiel',
  'transport', 'transportation', 'vehicle', 'vehicles', 'vehicule', 'vehicules',
  'driver', 'drivers', 'chauffeur', 'passenger', 'passengers', 'passager', 'passagers',
  'bus', 'autobus', 'coach', 'van', 'truck', 'trailer', 'cargo', 'luggage', 'sedan', 'minibus',
  'detail', 'details', 'unit', 'unite', 'pick', 'pickup', 'drop', 'dropoff', 'depart', 'departure',
  'destination', 'return', 'retour', 'location', 'lieu', 'mission', 'exercise', 'exercice',
  'training', 'remarks', 'remarques', 'committee', 'requestor', 'requested', 'demande',
  'expenditure', 'depenses', 'depense', 'initiation', 'commitment', 'engagement',
  'limitation', 'limite', 'ceiling', 'plafond', 'authority', 'autorite', 'contracting', 'contractante',
  'certification', 'certify', 'certifie', 'approval', 'approved', 'approuve', 'autorisation',
  'financial', 'financier', 'financiers', 'coding', 'codage', 'code', 'codes', 'fund', 'fonds',
  'centre', 'center', 'cost', 'cout', 'couts', 'internal', 'interne', 'order', 'commande',
  'purchase', 'achat', 'achats', 'local', 'bon', 'amendment', 'modification', 'issue', 'issued',
  'emission', 'issuing', 'establishment', 'etablissement', 'consignee', 'destinataire',
  'ship', 'shipping', 'shipped', 'expedier', 'expedition', 'delivery', 'livraison', 'deliver',
  'required', 'requise', 'requis', 'bill', 'billing', 'billed', 'facturer', 'facturation',
  'regional', 'payment', 'payments', 'paiement', 'office', 'bureau', 'accounting', 'comptabilite',
  'standing', 'offer', 'offre', 'commandes', 'call', 'subsequente', 'agreement', 'entente',
  'offeror', 'offrant', 'procurement', 'approvisionnement', 'business', 'entreprise',
  'identified', 'user', 'utilisateur', 'security', 'securite', 'requirements', 'exigences',
  'administration', 'act', 'loi', 'funds', 'available', 'disponibles', 'warranty', 'garantie',
  'inspection', 'standard', 'terms', 'conditions', 'modalites', 'signature', 'signed', 'sign',
  'signing', 'supervisor', 'superviseur', 'witness', 'temoin', 'rank', 'grade', 'name', 'nom',
  'telephone', 'phone', 'address', 'adresse', 'invoicing', 'currency', 'devise',
  // Commercial Invoices & Quotes
  'invoice', 'invoices', 'facture', 'factures', 'commercial', 'commerciale', 'tax', 'taxes',
  'number', 'numero', 'date', 'dates', 'due', 'echeance', 'net', 'days', 'jours', 'remit',
  'remittance', 'advice', 'cheque', 'check', 'wire', 'payable', 'payer', 'past', 'interest',
  'interet', 'interets', 'receivable', 'accounts', 'account', 'compte', 'customer', 'client',
  'supplier', 'fournisseur', 'vendor', 'vendeur', 'merchant', 'commercant', 'seller', 'buyer',
  'item', 'items', 'article', 'articles', 'line', 'ligne', 'part', 'piece', 'catalogue', 'catalog',
  'product', 'produit', 'products', 'produits', 'desc', 'description', 'quantity', 'quantite',
  'ordered', 'commandee', 'backorder', 'each', 'chacun', 'rate', 'taux', 'price', 'prix',
  'unitary', 'unitaire', 'extended', 'prolonge', 'amount', 'amounts', 'montant', 'montants',
  'subtotal', 'sous', 'total', 'totaux', 'grand', 'balance', 'solde', 'paid', 'paye', 'payee',
  'freight', 'fret', 'handling', 'manutention', 'discount', 'escompte', 'rabais', 'charge', 'charges',
  'frais', 'fee', 'fees', 'gratuity', 'deposit', 'depot', 'credit', 'credits', 'debit', 'debits',
  'credited', 'debited', 'rendered', 'services', 'service', 'biens', 'goods', 'supplies',
  'fournitures', 'hardware', 'materials', 'materiaux', 'labour', 'labor', 'hours', 'heures',
  'rental', 'location', 'catering', 'consulting', 'maintenance', 'maint', 'tracking', 'merchandise',
  'quotation', 'quote', 'quotes', 'estimate', 'estimated', 'estimatif', 'estime', 'soumission',
  'devis', 'proposal', 'proposition', 'valid', 'valide', 'validity', 'validite', 'until', 'thru',
  'expires', 'expiration', 'expiry', 'prepared', 'prepare', 'attention', 'lead', 'time', 'delai',
  'pricing', 'tarification', 'scope', 'work', 'travail', 'acceptance', 'acceptation', 'pending',
  'subject', 'availability', 'disponibilite', 'response', 'reponse', 'schedule', 'calendrier',
  'please', 'merci', 'thank', 'thanks', 'confiance', 'online', 'sales', 'vente', 'rep', 'salesperson',
  // Retail & Gas Receipts
  'receipt', 'receipts', 'recu', 'recus', 'caisse', 'store', 'magasin', 'cashier', 'caissier',
  'register', 'clerk', 'terminal', 'transaction', 'trans', 'record', 'releve', 'purchased', 'bought',
  'visa', 'mastercard', 'amex', 'interac', 'card', 'carte', 'ending', 'chip', 'verified', 'tap',
  'contactless', 'auth', 'authorization', 'cash', 'comptant', 'change', 'tendered', 'policy',
  'politique', 'shopping', 'visite', 'included', 'inclus', 'incluse', 'compris',
  'fuel', 'carburant', 'gas', 'gasoline', 'essence', 'petrol', 'diesel', 'unleaded', 'ordinaire',
  'regular', 'reg', 'bronze', 'silver', 'gold', 'supreme', 'premium', 'super', 'octane', 'propane',
  'pump', 'pompe', 'litre', 'litres', 'liter', 'liters', 'per', 'par', 'odometer', 'odometre',
  'reading', 'lecture', 'fleet', 'parc', 'automobile', 'station', 'bar', 'wash', 'car', 'auto',
  'esso', 'petro', 'shell', 'ultramar', 'pioneer', 'irving', 'mobil', 'costco', 'coop', 'circle',
  'canadian', 'tire', 'centex', 'domo', 'macs',
  // ARI / Holman Sheets & Monthly Invoices
  'activity', 'activite', 'run', 'client', 'make', 'model', 'modele', 'gross', 'brut',
  'prior', 'avant', 'monthly', 'mensuel', 'mensuelle', 'consolidated', 'consolide', 'report', 'rapport',
  'summary', 'sommaire', 'recap', 'recapitulatif', 'division', 'subdivision', 'misc', 'divers',
  'chrg', 'type', 'automotive', 'management', 'gestion',
  // Lost Receipt Statutory Declarations
  'statutory', 'solennelle', 'declaration', 'affidavit', 'personal', 'personnelle', 'solemnly',
  'solennellement', 'declare', 'lost', 'perdu', 'perdue', 'misplaced', 'egare', 'egaree',
  'missing', 'manquant', 'introuvable', 'unobtainable', 'destroyed', 'detruit', 'lieu', 'shown',
  'indique', 'indiquee', 'incurred', 'official', 'officiel', 'duty', 'certificate', 'certificat',
  'claim', 'reclamation', 'submitted', 'soumise', 'member', 'membre', 'printer', 'paper',
  'avoir', 'effectue', 'believing', 'true', 'evidence', 'matter', 'province', 'declared', 'before',
  // Bank / Account Statements
  'statement', 'statements', 'bank', 'banking', 'bancaire', 'banque', 'chequing', 'checking',
  'savings', 'epargne', 'opening', 'ouverture', 'closing', 'fermeture', 'beginning', 'previous',
  'precedent', 'new', 'nouveau', 'period', 'periode', 'branch', 'succursale', 'transit', 'direct',
  'deposit', 'deposits', 'withdrawal', 'withdrawals', 'retrait', 'retraits', 'transfer', 'virement',
  'minimum', 'posting', 'reconciliation', 'rapprochement', 'cardholder', 'advances', 'earned',
  'position', 'pre', 'authorized', 'autorise',
]);

const ML_DOMAIN_CHAR4 = new Set<string>();
for (const w of ML_DOMAIN_LEXICON) {
  if (w.length >= 5 && /^[a-z]+$/.test(w)) {
    for (let i = 0; i + 4 <= w.length; i++) {
      ML_DOMAIN_CHAR4.add(`c:${w.slice(i, i + 4)}`);
    }
  }
}

export function isDomainSafeTerm(term: string): boolean {
  if (term.startsWith('c:')) {
    return ML_DOMAIN_CHAR4.has(term);
  }
  // Never admit bare numbers ("645", "111", "942", "2227") that match phone numbers,
  // street addresses, or invoice numbers — allow only explicit compound bigrams like "dnd_645".
  if (/^\d+$/.test(term)) {
    return false;
  }
  const parts = term.split('_');
  return parts.length >= 1 && parts.length <= 2 && parts.every((p) => ML_DOMAIN_LEXICON.has(p));
}

/**
 * Strictly PII-safe tokenizer (identical logic embedded in G4xG8FastNativeV3.ts).
 * Strips emails, URLs, phone numbers, currency figures, and arbitrary numbers so
 * private identifiers can never enter the vocabulary.
 */
export function tokenizeMlText(rawText: string): string[] {
  const cleaned = (rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
    .replace(/\$[\d,.]+/g, ' ')
    .replace(/\bsec(?:tion|\.)?\s*32\b/g, ' s32 ')
    .replace(/\bsec(?:tion|\.)?\s*34\b/g, ' s34 ')
    .replace(/\b\d{5,}[-/\s]?\d*\b/g, ' ');

  const rawTokens = cleaned.match(/[a-z0-9]+/g) || [];
  const uni: string[] = [];
  for (const tok of rawTokens) {
    if (ALLOW_CODES.has(tok)) {
      uni.push(tok);
      continue;
    }
    if (/^[a-z]{3,22}$/.test(tok) && !STOP_WORDS.has(tok)) {
      uni.push(tok);
    }
  }
  const out = [...uni];
  for (let i = 0; i + 1 < uni.length; i++) {
    out.push(`${uni[i]}_${uni[i + 1]}`);
  }
  // PII-safe alphabetic character 4-grams for OCR-typo & split-glyph (m->rn) resilience
  for (const w of uni) {
    if (w.length >= 5 && /^[a-z]+$/.test(w)) {
      for (let i = 0; i + 4 <= w.length; i++) {
        out.push(`c:${w.slice(i, i + 4)}`);
      }
    }
  }
  return out;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function softmax(logits: number[]): number[] {
  let max = -Infinity;
  for (const v of logits) if (v > max) max = v;
  const exps = logits.map((v) => Math.exp(v - max));
  let sum = 0;
  for (const e of exps) sum += e;
  return exps.map((e) => e / (sum || 1));
}

function selectVocab(
  docs: MlTrainingDoc[],
  classes: readonly MlDocClass[],
  maxVocab: number,
  minDf: number,
): { vocab: string[]; idf: number[] } {
  const nDocs = docs.length;
  const nCls = classes.length;
  const clsIdx = new Map<string, number>(classes.map((c, i) => [c, i]));
  const classCounts = new Int32Array(nCls);
  const df = new Map<string, number>();
  const termClassDf = new Map<string, Int32Array>();
  const termDocSig = new Map<string, string>();

  for (let di = 0; di < docs.length; di++) {
    const d = docs[di];
    const ci = clsIdx.get(d.label);
    if (ci === undefined) continue;
    classCounts[ci]++;
    const uniq = new Set(tokenizeMlText(d.text));
    for (const tok of uniq) {
      df.set(tok, (df.get(tok) || 0) + 1);
      termDocSig.set(tok, (termDocSig.get(tok) || '') + ',' + di);
      let arr = termClassDf.get(tok);
      if (!arr) {
        arr = new Int32Array(nCls);
        termClassDf.set(tok, arr);
      }
      arr[ci]++;
    }
  }

  // Class-balanced chi-squared feature selection split into word/bigram (75%) + char 4-gram (25%)
  type Cand = { term: string; score: number; docFreq: number; sig: string };
  const perClassWords: Cand[][] = Array.from({ length: nCls }, () => []);
  const perClassChars: Cand[][] = Array.from({ length: nCls }, () => []);

  for (const [term, docFreq] of df.entries()) {
    if (docFreq < minDf) continue;
    if (docFreq >= nDocs) continue;
    if (!isDomainSafeTerm(term)) continue;
    const counts = termClassDf.get(term)!;
    const isChar = term.startsWith('c:');
    const sig = termDocSig.get(term) || '';
    for (let c = 0; c < nCls; c++) {
      const a = counts[c];
      if (a === 0) continue;
      const b = docFreq - a;
      const cc = classCounts[c] - a;
      const dd = nDocs - docFreq - cc;
      const num = a * dd - b * cc;
      if (num <= 0) continue;
      const denom = (a + b) * (cc + dd) * (a + cc) * (b + dd);
      if (denom > 0) {
        const entry = { term, score: (nDocs * num * num) / denom, docFreq, sig };
        (isChar ? perClassChars[c] : perClassWords[c]).push(entry);
      }
    }
  }
  for (const list of perClassWords) {
    list.sort(
      (a, b) =>
        (Math.abs(b.score - a.score) > 1e-6 ? b.score - a.score : 0) ||
        (a.term.includes('_') ? 1 : 0) - (b.term.includes('_') ? 1 : 0) ||
        a.term.localeCompare(b.term),
    );
  }
  for (const list of perClassChars) {
    list.sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
  }

  const picked = new Map<string, number>();
  const wordBudget = Math.round(maxVocab * 0.8);

  const pickRoundRobin = (lists: Cand[][], limit: number, maxPerSig: number, dedupOverlap = false): void => {
    const cursors = new Int32Array(nCls);
    const sigCounts = new Map<string, number>();
    const classTri = Array.from({ length: nCls }, () => new Set<string>());
    let progressed = true;
    while (picked.size < limit && progressed) {
      progressed = false;
      for (let c = 0; c < nCls && picked.size < limit; c++) {
        const list = lists[c];
        while (cursors[c] < list.length) {
          const item = list[cursors[c]];
          const sigKey = `${c}:${item.sig}`;
          const g = dedupOverlap && item.term.startsWith('c:') ? item.term.slice(2) : '';
          const overlaps =
            g.length === 4 &&
            (classTri[c].has(g.slice(0, 3)) || classTri[c].has(g.slice(1, 4)));
          if (
            picked.has(item.term) ||
            overlaps ||
            (maxPerSig > 0 && (sigCounts.get(sigKey) || 0) >= maxPerSig)
          ) {
            cursors[c]++;
            continue;
          }
          break;
        }
        if (cursors[c] < list.length) {
          const item = list[cursors[c]++];
          picked.set(item.term, item.docFreq);
          if (maxPerSig > 0) {
            const sigKey = `${c}:${item.sig}`;
            sigCounts.set(sigKey, (sigCounts.get(sigKey) || 0) + 1);
          }
          if (dedupOverlap && item.term.startsWith('c:')) {
            const g = item.term.slice(2);
            if (g.length === 4) {
              classTri[c].add(g.slice(0, 3));
              classTri[c].add(g.slice(1, 4));
            }
          }
          progressed = true;
        }
      }
    }
  };

  // Cap identical-doc-signature terms per class first so uniform form templates
  // cannot monopolize a class's entire vocab budget with redundant adjacent bigrams.
  pickRoundRobin(perClassWords, wordBudget, 3, false);
  if (picked.size < wordBudget) {
    pickRoundRobin(perClassWords, wordBudget, 0, false);
  }
  pickRoundRobin(perClassChars, maxVocab, 1, true);
  // Top up any remaining slots with word features if char pool ran short
  if (picked.size < maxVocab) {
    pickRoundRobin(perClassWords, maxVocab, 0, false);
  }

  const vocab = Array.from(picked.keys());
  const idf = vocab.map((t) => Math.log((nDocs + 1) / ((picked.get(t) || 1) + 1)) + 1);
  return { vocab, idf };
}

function buildFeatureVector(
  text: string,
  struct: number[],
  vocabIndex: Map<string, number>,
  vocab: string[],
  idf: number[],
  structMean: number[],
  structStd: number[],
  structScale: number,
): Float64Array {
  const vLen = idf.length;
  const sLen = structMean.length;
  const vec = new Float64Array(vLen + sLen);

  const tokens = tokenizeMlText(text);
  const tf = new Map<number, number>();
  for (const tok of tokens) {
    const idx = vocabIndex.get(tok);
    if (idx !== undefined) tf.set(idx, (tf.get(idx) || 0) + 1);
  }
  let normSq = 0;
  for (const [idx, cnt] of tf.entries()) {
    const mult = vocab[idx].startsWith('c:') ? 0.45 : 1.0;
    const w = (1 + Math.log(cnt)) * idf[idx] * mult;
    vec[idx] = w;
    normSq += w * w;
  }
  if (normSq > 0) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (const idx of tf.keys()) vec[idx] *= invNorm;
  }

  let structNormSq = 0;
  const sVals = new Float64Array(sLen);
  for (let i = 0; i < sLen; i++) {
    const raw = i < struct.length && Number.isFinite(struct[i]) ? struct[i] : 0;
    const z = (raw - structMean[i]) / (structStd[i] || 1);
    const clipped = Math.max(-3, Math.min(3, z));
    sVals[i] = clipped;
    structNormSq += clipped * clipped;
  }
  const sInv = structNormSq > 0 ? structScale / Math.sqrt(structNormSq) : 0;
  for (let i = 0; i < sLen; i++) {
    vec[vLen + i] = sVals[i] * sInv;
  }
  return vec;
}

function fitSoftmaxAdam(
  X: Float64Array[],
  y: number[],
  nClasses: number,
  nFeatures: number,
  epochs: number,
  lr: number,
  l2: number,
): { weights: number[][]; bias: number[] } {
  const n = X.length;
  const W: Float64Array[] = Array.from({ length: nClasses }, () => new Float64Array(nFeatures));
  const b = new Float64Array(nClasses);
  const mW: Float64Array[] = Array.from({ length: nClasses }, () => new Float64Array(nFeatures));
  const vW: Float64Array[] = Array.from({ length: nClasses }, () => new Float64Array(nFeatures));
  const mb = new Float64Array(nClasses);
  const vb = new Float64Array(nClasses);
  const gW: Float64Array[] = Array.from({ length: nClasses }, () => new Float64Array(nFeatures));
  const gb = new Float64Array(nClasses);

  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  const logits = new Array<number>(nClasses);

  // Balanced inverse-frequency class weights so real unbalanced corpora don't bias toward majority classes
  const classCounts = new Int32Array(nClasses);
  for (let i = 0; i < n; i++) classCounts[y[i]]++;
  let activeCls = 0;
  for (let c = 0; c < nClasses; c++) if (classCounts[c] > 0) activeCls++;
  const avgCount = n / Math.max(1, activeCls);
  const sampleWeights = new Float64Array(n);
  let totalWeight = 0;
  for (let i = 0; i < n; i++) {
    const raw = avgCount / Math.max(1, classCounts[y[i]]);
    const w = Math.max(0.25, Math.min(4.0, raw));
    sampleWeights[i] = w;
    totalWeight += w;
  }

  for (let epoch = 1; epoch <= epochs; epoch++) {
    for (let c = 0; c < nClasses; c++) {
      gW[c].fill(0);
      gb[c] = 0;
    }
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      for (let c = 0; c < nClasses; c++) {
        let s = b[c];
        const wc = W[c];
        for (let f = 0; f < nFeatures; f++) {
          const val = xi[f];
          if (val !== 0) s += wc[f] * val;
        }
        logits[c] = s;
      }
      const probs = softmax(logits);
      const yi = y[i];
      const sw = sampleWeights[i];
      for (let c = 0; c < nClasses; c++) {
        const diff = (probs[c] - (c === yi ? 1 : 0)) * sw;
        gb[c] += diff;
        const gwc = gW[c];
        for (let f = 0; f < nFeatures; f++) {
          const val = xi[f];
          if (val !== 0) gwc[f] += diff * val;
        }
      }
    }

    const invN = 1 / Math.max(1, totalWeight);
    const b1Corr = 1 - Math.pow(beta1, epoch);
    const b2Corr = 1 - Math.pow(beta2, epoch);
    for (let c = 0; c < nClasses; c++) {
      const wc = W[c];
      const gwc = gW[c];
      const mwc = mW[c];
      const vwc = vW[c];
      for (let f = 0; f < nFeatures; f++) {
        const grad = gwc[f] * invN + l2 * wc[f];
        mwc[f] = beta1 * mwc[f] + (1 - beta1) * grad;
        vwc[f] = beta2 * vwc[f] + (1 - beta2) * grad * grad;
        const mHat = mwc[f] / b1Corr;
        const vHat = vwc[f] / b2Corr;
        wc[f] -= (lr * mHat) / (Math.sqrt(vHat) + eps);
      }
      // Mild L2 penalty on class biases prevents heterogeneous catch-all classes (e.g. quote/invoice)
      // from inflating massive prior offsets that suppress OCR-garbled government forms.
      const gradB = gb[c] * invN + Math.max(0.02, l2 * 50) * b[c];
      mb[c] = beta1 * mb[c] + (1 - beta1) * gradB;
      vb[c] = beta2 * vb[c] + (1 - beta2) * gradB * gradB;
      b[c] -= (lr * (mb[c] / b1Corr)) / (Math.sqrt(vb[c] / b2Corr) + eps);
    }
  }

  return {
    weights: W.map((row) => Array.from(row, round3)),
    bias: Array.from(b, round3),
  };
}

function fitModelOnDocs(
  docs: MlTrainingDoc[],
  classes: readonly MlDocClass[],
  opts: Required<TrainOptions>,
): CompactMlModel {
  const sLen = ML_STRUCT_NAMES.length;
  const structMean = new Array<number>(sLen).fill(0);
  const structStd = new Array<number>(sLen).fill(1);
  for (const d of docs) {
    for (let i = 0; i < sLen; i++) structMean[i] += d.struct[i] ?? 0;
  }
  for (let i = 0; i < sLen; i++) structMean[i] /= Math.max(1, docs.length);
  for (let i = 0; i < sLen; i++) {
    let varSum = 0;
    for (const d of docs) {
      const diff = (d.struct[i] ?? 0) - structMean[i];
      varSum += diff * diff;
    }
    const sd = Math.sqrt(varSum / Math.max(1, docs.length));
    structStd[i] = sd > 1e-6 ? sd : 1;
  }

  const { vocab, idf } = selectVocab(docs, classes, opts.maxVocab, opts.minDf);
  const vocabIndex = new Map<string, number>(vocab.map((t, i) => [t, i]));
  const clsIdx = new Map<string, number>(classes.map((c, i) => [c, i]));
  const X = docs.map((d) =>
    buildFeatureVector(
      d.text,
      d.struct,
      vocabIndex,
      vocab,
      idf,
      structMean,
      structStd,
      opts.structScale,
    ),
  );
  const y = docs.map((d) => clsIdx.get(d.label) ?? 0);
  const { weights, bias } = fitSoftmaxAdam(
    X,
    y,
    classes.length,
    vocab.length + sLen,
    opts.epochs,
    opts.lr,
    opts.l2,
  );

  return {
    version: opts.version,
    classes: [...classes],
    vocab,
    idf: idf.map(round3),
    structNames: [...ML_STRUCT_NAMES],
    structMean: structMean.map(round3),
    structStd: structStd.map(round3),
    structScale: round3(opts.structScale),
    weights,
    bias,
    meta: {
      trainedAt: new Date().toISOString(),
      docCount: docs.length,
      cvAccuracy: 0,
      macroF1: 0,
    },
  };
}

export function predictMlModel(
  model: CompactMlModel,
  input: { text: string; struct: number[] },
): { kind: MlDocClass; prob: number; probs: Record<string, number> } {
  const vocabIndex = new Map<string, number>(model.vocab.map((t, i) => [t, i]));
  const vec = buildFeatureVector(
    input.text,
    input.struct,
    vocabIndex,
    model.vocab,
    model.idf,
    model.structMean,
    model.structStd,
    model.structScale,
  );
  const logits = model.classes.map((_, c) => {
    let s = model.bias[c];
    const wc = model.weights[c];
    for (let f = 0; f < vec.length; f++) s += wc[f] * vec[f];
    return s;
  });
  const ps = softmax(logits);
  let bestIdx = 0;
  for (let i = 1; i < ps.length; i++) if (ps[i] > ps[bestIdx]) bestIdx = i;
  const probs: Record<string, number> = {};
  for (let i = 0; i < model.classes.length; i++) {
    probs[model.classes[i]] = round3(ps[i]);
  }
  return {
    kind: model.classes[bestIdx],
    prob: round3(ps[bestIdx]),
    probs,
  };
}

export function trainDocumentClassifier(
  docs: MlTrainingDoc[],
  options: TrainOptions = {},
): { model: CompactMlModel; report: MlEvalReport } {
  const opts: Required<TrainOptions> = {
    maxVocab: options.maxVocab ?? 280,
    minDf: options.minDf ?? 2,
    folds: options.folds ?? 4,
    epochs: options.epochs ?? 320,
    lr: options.lr ?? 0.12,
    l2: options.l2 ?? 0.0004,
    structScale: options.structScale ?? 0.35,
    version: options.version ?? 'ml-v1.0',
  };

  // Stratified k-fold cross-validation
  const byClass = new Map<MlDocClass, MlTrainingDoc[]>();
  for (const c of ML_DOC_CLASSES) byClass.set(c, []);
  for (const d of docs) byClass.get(d.label)?.push(d);

  const foldBuckets: MlTrainingDoc[][] = Array.from({ length: opts.folds }, () => []);
  for (const list of byClass.values()) {
    for (let i = 0; i < list.length; i++) {
      foldBuckets[i % opts.folds].push(list[i]);
    }
  }

  let correct = 0;
  let total = 0;
  const tp = new Map<string, number>();
  const fp = new Map<string, number>();
  const fn = new Map<string, number>();
  const support = new Map<string, number>();
  for (const c of ML_DOC_CLASSES) {
    tp.set(c, 0);
    fp.set(c, 0);
    fn.set(c, 0);
    support.set(c, 0);
  }

  for (let f = 0; f < opts.folds; f++) {
    const valDocs = foldBuckets[f];
    if (valDocs.length === 0) continue;
    const trainDocs = foldBuckets.flatMap((b, idx) => (idx === f ? [] : b));
    const foldModel = fitModelOnDocs(trainDocs, ML_DOC_CLASSES, opts);
    for (const vd of valDocs) {
      const pred = predictMlModel(foldModel, vd);
      total++;
      support.set(vd.label, (support.get(vd.label) || 0) + 1);
      if (pred.kind === vd.label) {
        correct++;
        tp.set(vd.label, (tp.get(vd.label) || 0) + 1);
      } else {
        fp.set(pred.kind, (fp.get(pred.kind) || 0) + 1);
        fn.set(vd.label, (fn.get(vd.label) || 0) + 1);
      }
    }
  }

  const perClass: MlEvalReport['perClass'] = {};
  let f1Sum = 0;
  let activeClasses = 0;
  for (const c of ML_DOC_CLASSES) {
    const sup = support.get(c) || 0;
    const tpc = tp.get(c) || 0;
    const fpc = fp.get(c) || 0;
    const fnc = fn.get(c) || 0;
    const precision = tpc + fpc > 0 ? tpc / (tpc + fpc) : 0;
    const recall = tpc + fnc > 0 ? tpc / (tpc + fnc) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    perClass[c] = {
      precision: round3(precision),
      recall: round3(recall),
      f1: round3(f1),
      support: sup,
    };
    if (sup > 0) {
      f1Sum += f1;
      activeClasses++;
    }
  }

  const cvAccuracy = round3(total > 0 ? correct / total : 0);
  const macroF1 = round3(activeClasses > 0 ? f1Sum / activeClasses : 0);

  // Fit final model on all docs
  const model = fitModelOnDocs(docs, ML_DOC_CLASSES, opts);
  model.meta.cvAccuracy = cvAccuracy;
  model.meta.macroF1 = macroF1;

  return {
    model,
    report: {
      cvAccuracy,
      macroF1,
      perClass,
      docCount: docs.length,
    },
  };
}

/**
 * Generates diverse EN/FR and OCR-noisy seed training documents across all 11 classes.
 * Real PDFs from SharePoint or local folders are merged on top via scripts/train.mjs.
 */
export function buildSeedTrainingDocs(): MlTrainingDoc[] {
  const specs: { label: MlDocClass; struct: number[]; texts: string[] }[] = [
    {
      label: 'dnd645',
      struct: [0.69, 0.77, 6.4, 3.8, 1, 3.4, 1, 0, 2, 3, 0, 0, 0, 0],
      texts: [
        'DND 645 REQUISITION FOR MOBILE SUPPORT EQUIPMENT Detail Number Unit UIC Pick up location Drop off destination Passenger bus rental driver required Expenditure Initiation Authority Section 32 Financial Coding Fund Centre Cost Centre GL Internal Order',
        'MDN 645 DEMANDE DE MATERIEL MOBILE DE SOUTIEN Unite UIC lieu de depart destination autobus chauffeur autorite engagement depenses section 32 code financier centre de fonds',
        'DND 645 Transport Request Mobile Support Equipment vehicle van truck passengers cargo dates from to remarks EIA amount signed digital signature committee approval',
        'Requisition for Mobile Support Equipment DND-645 Edition 04-2023 Unit Requestor Rank Name Telephone Mission Exercise dates vehicle type cargo van estimated cost financial coding block',
        'DND 645 MSE Requisition Transport section detail number passenger count luggage trailer rental coach bus pick up armoury return date expenditure initiation section 32 commitment authority',
        'Form 645 Mobile Support Equipment requisition vehicle rental commercial bus DND transport request financial coding fund centre cost centre line item internal order',
        'DND 645 Requisition for Mobile Support Equipment Unit UIC mission training area exercise dates pickup dropoff vehicle type station wagon sedan minibus',
        'MDN 645 Demande de transport materiel mobile de soutien vehicule location autobus unite date depart retour montant estime autorisation section 32',
      ],
    },
    {
      label: 'gc111',
      struct: [0.69, 0.77, 6.2, 3.5, 1, 2.6, 1, 0, 5, 2, 1, 1, 0, 1],
      texts: [
        'GC 111 GOVERNMENT OF CANADA PURCHASE ORDER Purchase Order No Amendment No Date of Issue Requisition No DND 2227 Supplier Consignee Ship To Bill To Regional Payment Office Delivery Date Section 32 Certification Authority Contracting Authority Fund Centre Cost Centre GL Subtotal HST Total',
        'GC-111 BON DE COMMANDE DU GOUVERNEMENT DU CANADA Numero de commande modification date emission demande achat fournisseur destinataire expedier a facturer a livraison section 32 autorite contractante sous total tvh total',
        'GC 111 Local Purchase Order LPO Government of Canada Purchase Order Supplier Vendor Name Ship To Unit QM Base Supply Bill To Financial Coding Cost Centre Fund Centre Internal Order Item Quantity Unit of Issue Unit Price Extended Price Signing Authority',
        'Government of Canada Purchase Order GC 111 Requisition Reference Amendment Delivery Required By Standard Terms Conditions Warranty Inspection Section 32 Approval Authority Contracting Authority Sign Off',
        'GC 111 Purchase Order Issuing Establishment Department of National Defence Vendor Code Supplier Address Consignee Building Delivery Date Item Number Part Number Description Qty Unit Price Total Price GST HST',
        'GC111 Government of Canada Purchase Order Local Purchase Order DND 2227 requisition ref supplier consignee ship to bill to financial coding cost centre fund centre section 32 contracting authority',
        'Bon de commande du gouvernement du Canada GC 111 LPO numero requisition fournisseur adresse livraison facturation codage financier centre de couts article quantite prix unitaire montant total',
        'GC 111 Purchase Order LPO Canadian Armed Forces Base Supply Consignee Bill To Accounting Office Delivery Date Section 32 Funds Available Contracting Authority Signature Subtotal Tax Total',
      ],
    },
    {
      label: 'cf942',
      struct: [0.69, 0.77, 6.3, 3.6, 1, 2.8, 1, 0, 5, 3, 1, 1, 0, 1],
      texts: [
        'PWGSC-TPSGC 942 CALL-UP AGAINST A STANDING OFFER Standing Offer No Call-Up No Amendment No Requisition No Client Ref Supplier PBN Procurement Business Number Consignee Delivery Required By Limitation of Expenditure Financial Coding Section 32 Identified User Signature Subtotal HST Total',
        'CF 942 CALL-UP AGAINST A STANDING OFFER Standing Offer Number SOA Call-Up Number Supplier Offeror Procurement Business Number Ship To Invoicing Address NATO Stock Number NSN Unit of Issue Quantity Unit Price Extended Price Section 32',
        'TPSGC-PWGSC 942 COMMANDE SUBSEQUENTE A UNE OFFRE A COMMANDES Numero offre a commandes commande subsequente fournisseur numero entreprise approvisionnement livraison requise limite depenses codage financier section 32',
        'FC 942 Commande subsequente a une offre a commandes SOA offre a commandes numero requisition fournisseur destinataire prix unitaire montant total tps tvh autorisation ministre',
        'PWGSC 942 Call-Up Against a Standing Offer Call-Up Limit Limitation of Expenditure Standing Offer Expiry Date Security Requirements Check SRCL Identified User Approval for the Minister Financial Administration Act Section 32',
        'DND 942 Call-Up Against Standing Offer SOA Number Call-Up Number Amendment Supplier Address PBN Consignee Code Bill To Item Description Qty Unit Price Total GST HST ISO Currency Code CAD',
        'Call-up against a Standing Offer PWGSC-TPSGC 942 Standing Offer Agreement Call-up No Requisition No Offeror Supplier Delivery Date Financial Codes Cost Centre Fund Centre Internal Order Ceiling Amount',
        'CF 942 Standing Offer Call-Up Order SOA reference call up number procurement business number limitation of expenditure delivery date consignee invoicing address section 32 certification',
      ],
    },
    {
      label: 'invoice',
      struct: [0.69, 0.77, 6.0, 3.4, 0, 0, 0, 0.1, 8, 2, 1, 1, 0, 1],
      texts: [
        'INVOICE Invoice Number Invoice Date Due Date Net 30 Bill To Ship To Remit To Payment Terms Item SKU Description Qty Unit Price Extended Amount Subtotal HST 13% Total Due Balance Due GST Reg Number',
        'TAX INVOICE Invoice No Terms Net 30 Days Purchase Order Reference PO Qty Description Rate Amount Subtotal GST 5% PST Total Payable Please Remit Payment To',
        'FACTURE Numero de facture Date de facture Echeance Facturer a Expedier a Description Quantite Prix unitaire Montant Sous-total TPS TVQ Total a payer Modalites de paiement',
        'COMMERCIAL INVOICE Inv # Billing Address Shipping Address Customer Account Salesperson Payment Terms Net 15 Line Items Part Number Qty Unit Price Line Total Subtotal Shipping Freight Tax Total Balance Due',
        'INVOICE Remittance Advice Please quote invoice number on cheque wire EFT details Accounts Receivable Past due interest Subtotal Freight Handling HST Grand Total Amount Due',
        'INVOICE Statement of Charges Services Rendered Consulting Catering Equipment Rental Qty Hours Rate Extended Price Subtotal Tax HST Total Amount Due Pay Online',
        'FACTURE COMMERCIALE Facture No Bon de commande Client Description Produit Qte Prix Montant Sous total TVH Total du Merci de votre confiance',
        'INVOICE Order Number Shipped Via Tracking Number Qty Ordered Qty Shipped Description Unit Price Amount Merchandise Subtotal Shipping Tax HST Invoice Total Balance Due',
      ],
    },
    {
      label: 'quote',
      struct: [0.69, 0.77, 6.0, 3.4, 0, 0, 0, 0.1, 7, 2, 1, 1, 0, 1],
      texts: [
        'QUOTATION Quote Number Quote Date Valid Until Expires Prepared For Attention Lead Time Delivery Estimate Item SKU Description Qty Unit Price Extended Subtotal HST Estimated Total This is a quotation not an invoice',
        'ESTIMATE Estimate No Date Expiration Date Customer Proposal Scope of Work Materials Labour Qty Rate Amount Subtotal Tax Estimated Total Acceptance Signature',
        'SOUMISSION Numero de soumission Date Valide jusqu au Prepare pour Description Quantite Prix unitaire Montant Sous-total TPS TVQ Total estime Devis',
        'PRICE QUOTE Proposal Ref Valid for 30 days FOB Destination Lead time 2 weeks Part Number Description Qty Each Total Subtotal Shipping Estimated HST Grand Total',
        'DEVIS ESTIMATIF Soumission Proposition commerciale Validite 30 jours delai de livraison articles quantite prix unitaire sous total taxes total estime',
        'SALES QUOTATION Quote # Sales Rep Customer PO Pending Valid Thru Terms Net 30 Line Items Description Quantity Unit Price Extended Price Subtotal Freight Tax Quote Total',
        'PROPOSAL & QUOTATION Event Catering Rental Package Pricing Estimate Valid Until Deposit Required Subtotal Gratuity HST Total Estimate Subject to availability',
        'REQUEST FOR QUOTATION RESPONSE Supplier Quote Reference Pricing Valid Until Delivery Schedule Item Description Qty Unit Cost Extended Cost Subtotal Tax Total CAD',
      ],
    },
    {
      label: 'receipt',
      struct: [0, 0.55, 5.2, 2.9, 0, 0, 0, 0.5, 5, 1, 0, 1, 0, 0],
      texts: [
        'SALES RECEIPT Store # Cashier Terminal Transaction Record Lumber Screws Hardware Supplies Qty Price Subtotal HST 13% Total Visa Credit Card Approved Auth Code Customer Copy Thank You for Shopping',
        'CUSTOMER RECEIPT POS Receipt Register Clerk Item Purchased Paper Toner Office Supplies Return Policy Subtotal GST HST Total Paid Mastercard Chip Verified Ref # Approved',
        'RECU DE CAISSE Magasin Caisse Article Quantite Prix Sous-total TPS TVQ Total paye Carte Visa Approuve Copie du client Merci de votre visite',
        'TRANSACTION RECORD Retail Receipt Store Location Order Pickup Grocery Water Ice Catering Supplies Subtotal Tax HST Total Tendered Debit Interac Approved Receipt Copy',
        'PAYMENT RECEIPT Paid in Full Order Confirmation Receipt Number Payment Method Credit Card Visa Ending Auth Code Items Purchased Subtotal Shipping Tax Total Paid Balance $0.00',
        'SALES RECEIPT Hardware Store Building Supplies Paint Tape Batteries Qty Unit Price Amount Subtotal HST Total Paid Contactless Tap Approved Keep Receipt for Returns',
        'RECU DE VENTE Terminal Paiement Interac Mastercard Approuve Numero autorisation Articles Fournitures de bureau Sous total TVH Total paye Copie client',
        'POS RECEIPT Merchant Copy Customer Copy Invoice Paid Cash Debit Visa Change Due Subtotal HST Total Thank you for your purchase Return within 30 days',
      ],
    },
    {
      label: 'gas_receipt',
      struct: [0, 0.5, 5.0, 2.8, 0, 0, 0, 0.6, 4, 1, 0, 1, 1, 0],
      texts: [
        'ESSO CIRCLE K FUEL RECEIPT Pump 04 Regular Unleaded 45.200 L Price per litre 1.589/L Fuel Total Subtotal HST Included Total Paid CAD Card Ending Fleet Card Vehicle Odometer Approved',
        'PETRO-CANADA GAS BAR Pump 02 Diesel Fuel 62.450 Litres @ 1.729/L HST Included Total Paid Fleet Card Driver ID Odometer Approved Thank You',
        'SHELL CANADA SERVICE STATION Pump 07 Bronze Regular Unleaded 38.10 L Price/L 1.619 Total Fuel HST Total Paid Visa Fleet Card Transaction Record Approved',
        'ULTRAMAR PIONEER FUEL STATION Pompe 03 Essence Ordinaire 51.00 Litres Prix/L 1.549 TPS TVQ Total paye Carte parc automobile Approuve Recu essence',
        'CO-OP GAS BAR Fuel Receipt Pump 01 Regular Unleaded 40.00 L @ 1.650/L HST Total Paid CAD Vehicle Card Ending Receipt Approved',
        'CANADIAN TIRE GAS+ MOBIL IRVING Pump 06 Supreme Diesel 55.300 Litres Price per litre HST Total Paid Fleet Card Odometer Reading Driver Number Approved',
        'COSTCO GASOLINE FUEL RECEIPT Pump 12 Regular Unleaded 48.75 L 1.499/L GST HST Total Paid Card Approved Member Fuel Purchase',
        'NOTIONAL FUEL RECEIPT Juniper Bay Fuel Pump Regular Unleaded 40.00 L Price per litre tax included Total Paid CAD Vehicle Card Ending',
      ],
    },
    {
      label: 'ari_sheet',
      struct: [0.69, 1.29, 6.8, 4.0, 0, 0, 0, 0, 25, 10, 1, 1, 1, 0],
      texts: [
        'SERVICE CARD ACTIVITY DETAILS NATIONAL DEFENCE RUN DATE DUE DATE CLIENT 4S23 DIV/SUBDIV 01/3171 TRANS DATE TRANS # UNIT # DRIVER DND/MDN SUPPLIER LOCATION PRODUCT DESC QTY/LITRES GROSS AMOUNT DISCOUNT BILLED AMOUNT HST TOTAL',
        'SERVICE CARD ACTIVITY DETAILS National Defence 2 Int Coy Run Date Due Date Client Div Subdiv Unit # Card # Make Model Trans Date Trans No Supplier Location Product Regular Diesel Litres Gross Discount Billed HST',
        'HOLMAN SERVICE CARD ACTIVITY DETAILS Client 4S23 National Defence Division Subdivision Vehicle Unit Card Last 4 Transaction Date Supplier City Product Desc Litres Gross Amount Billed Amount Tax HST Page Total Grand Total',
        'ARI SERVICE CARD ACTIVITY DETAILS Run Date Due Date Client Code Div/Subdiv Trans Date Trans # Supplier Location Product Desc Unleaded Diesel Qty Gross Amount Discount Billed Amount HST Report Total',
        'SERVICE CARD ACTIVITY DETAILS DND/MDN Fleet Fuel Card Statement Unit # Driver Trans Date Trans # Supplier Petro Esso Shell Location Toronto Borden Meaford Product Desc Litres Gross Amount Billed Amount HST',
        'Service Card Activity Details National Defence 32 CBG HQ Run Date Due Date Client 4S23 Div/Subdiv 01/3658 Trans Date Trans # Supplier Location Product Desc Fuel Diesel Car Wash Gross Discount Billed HST',
        'SERVICE CARD ACTIVITY DETAILS Client 4S23 Div/Subdiv 01/5237 32 Svc Bn Run Date Due Date Unit # Driver Trans Date Trans # Supplier Location Product Desc Litres Gross Amount Discount Billed Amount HST',
        'SERVICE CARD ACTIVITY DETAILS Consolidated Fuel Card Activity Report Supplier Location Product Desc Quantity Litres Gross Amount Discount Billed Amount HST Total for Unit',
      ],
    },
    {
      label: 'ari_invoice',
      struct: [1.6, 1.29, 7.0, 4.3, 0, 0, 0, 0, 20, 6, 1, 1, 1, 1],
      texts: [
        'ARI FINANCIAL SERVICES INC. SERVICES FINANCIERS ARI INC. MISSISSAUGA ON GST REG TPS NO QST REG TVQ NO INVOICE/FACTURE INVOICE NO CLIENT CODE 4S23 INVOICE DATE INVOICE DUE DATE TOTAL FOR 01-3171 # OF VEHICLES TOTAL AMOUNT PRIOR TO TAXES TAXES/TAXES INVOICE TOTAL DUE FUEL ESSENCE HST CANADIAN TAX ACCT',
        'HOLMAN FLEET MANAGEMENT INVOICE/FACTURE INVOICE NO CLIENT CODE 4S23 INVOICE DATE INVOICE DUE DATE TOTAL FOR 01-3658 # OF VEHICLES TOTAL AMOUNT PRIOR TO TAXES TAXES/TAXES INVOICE TOTAL DUE FUEL DIESEL MAINT HST',
        'ARI FINANCIAL SERVICES INC INVOICE/FACTURE Invoice No Client Code Invoice Date Invoice Due Date Monthly Fuel Esse Chrg Diesel Type HST Canadian Tax Acct Subtotal Total for Division # of Vehicles Total Amount Prior to Taxes Taxes Invoice Total Due',
        'HOLMAN AUTOMOTIVE FLEET SERVICES INVOICE Invoice No Client Code 4S23 Invoice Date Due Date Fleet Billing Summary # of Vehicles Total Amount Prior to Taxes Taxes/Taxes Invoice Total Due Fuel Maintenance',
        'SERVICES FINANCIERS ARI INC. INVOICE/FACTURE Mississauga ON Invoice No Client Code 4S23 Invoice Date Invoice Due Date Misc Service Fuel Essence Diesel HST Canadian Tax Acct Total Amount Prior to Taxes Invoice Total Due',
        'ARI FINANCIAL SERVICES INC. Consolidated Monthly Fleet Billing CAN MBILL 4S23 Invoice No Invoice Date Invoice Due Date # of Vehicles Total Amount Prior to Taxes Taxes/Taxes Invoice Total Due',
        'HOLMAN FLEET BILLING INVOICE/FACTURE Invoice No Client Code 4S23 Invoice Date Invoice Due Date Total for 01-5237 # of Vehicles Total Amount Prior to Taxes Taxes Invoice Total Due',
        'ARI FINANCIAL SERVICES INC. INVOICE/FACTURE GST Reg TPS No QST Reg TVQ No Invoice No Client Code Invoice Date Invoice Due Date Pr On Vend Petro Ca Ref Hst Maint Diesel Total Amount Prior to Taxes Invoice Total Due',
      ],
    },
    {
      label: 'declaration',
      struct: [0, 0.77, 5.4, 3.0, 0, 0, 1, 0.2, 2, 2, 0, 0, 0, 0],
      texts: [
        'STATUTORY DECLARATION LOST RECEIPT I solemnly declare that I purchased fuel on the date indicated and misplaced the original receipt In lieu of a receipt I certify that I paid the amount shown Signature Rank Name Date',
        'DECLARATION SOLENNELLE RECU PERDU Je declare solennellement avoir effectue cet achat de carburant et avoir egare le recu original Au lieu du recu je certifie avoir paye le montant Signature Grade Nom Date',
        'PERSONAL DECLARATION IN LIEU OF RECEIPT Misplaced my receipt Lost fuel receipt Vehicle Fleet Card Date Station Amount Paid I certify that this expense was incurred on official DND duty Signed Witness',
        'AFFIDAVIT / STATUTORY DECLARATION Missing Receipt Certificate I solemnly declare that the original receipt was lost or destroyed Transaction date merchant total paid fleet card Signature Commanding Officer',
        'STATUTORY DECLARATION Lost or Unobtainable Receipt National Defence Fleet Card Fuel Purchase Certify that I paid amount shown no other claim submitted Signature Member Supervisor Date',
        'DECLARATION PERSONNELLE Recu introuvable ou perdu achat carburant carte de parc automobile je certifie avoir paye le montant indique signature membre superviseur date',
        'LOST RECEIPT DECLARATION Form In lieu of original receipt misplaced receipt certify payment made for official duty fuel purchase vehicle date station total signed',
        'STATUTORY DECLARATION Missing Receipt I solemnly declare the fuel receipt could not be obtained at the pump printer out of paper certify amount paid signature rank name',
      ],
    },
    {
      label: 'statement',
      struct: [2.3, 0.77, 7.5, 4.8, 0, 0, 0, 0.2, 30, 15, 1, 0, 0, 0],
      texts: [
        'BUSINESS BANKING STATEMENT For the period ending Summary of account Business Account Opening balance Total amounts debited Total amounts credited Closing balance Branch Transit number Direct Banking Chequing Transaction Details',
        'MONTHLY ACCOUNT STATEMENT Chequing Account Summary Opening Balance Deposits Credits Withdrawals Debits Closing Balance Account Number Statement Period Interest Earned Service Charges',
        'RELEVE DE COMPTE BANCAIRE Compte affaires Solde ouverture Total debits Total credits Solde fermeture Periode du releve Succursale numero transit frais bancaires',
        'CREDIT CARD STATEMENT Monthly Statement Account Summary Previous Balance Payments Credits New Purchases Cash Advances Interest Charged New Balance Minimum Payment Due Payment Due Date',
        'SAVINGS ACCOUNT STATEMENT Statement of Account Period Beginning Balance Ending Balance Total Withdrawals Total Deposits Account Activity Date Description Withdrawal Deposit Balance',
        'BANK STATEMENT Business Chequing Account Opening Balance Debits Credits Closing Balance Direct Deposit Pre-Authorized Debit E-Transfer Service Fee Branch Transit',
        'MONTHLY STATEMENT OF ACCOUNT Corporate Cardholder Recap Posting Date Transaction Date Reference Number Description Amount Opening Balance Closing Balance Bank Reconciliation',
        'CHEQUING STATEMENT For the period Summary of Account Opening Balance Total Amounts Debited Total Amounts Credited Closing Balance Page of Statement',
      ],
    },
  ];

  const out: MlTrainingDoc[] = [];
  for (const sp of specs) {
    sp.texts.forEach((text, i) => {
      const jitter = ((i % 4) - 1.5) * 0.08;
      const isFlattenedVariant =
        (sp.label === 'dnd645' || sp.label === 'gc111' || sp.label === 'cf942') &&
        i % 2 === 1;
      const struct = sp.struct.map((v, idx) => {
        if (isFlattenedVariant && (idx === 0 || idx === 4 || idx === 5 || idx === 6)) {
          return 0;
        }
        if (isFlattenedVariant && idx === 7) return 0.5;
        return idx === 4 || idx === 6 || idx >= 10 ? v : Math.max(0, round3(v + jitter));
      });
      out.push({ id: `seed-${sp.label}-${i + 1}`, label: sp.label, text, struct });
    });
  }
  return out;
}
