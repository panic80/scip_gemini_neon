/**
 * Milestone 3 (Task 11): Embedded ML Line-Item Row Classifier Trainer.
 *
 * Trains a compact 4-class pure-numeric Multinomial Logistic Regression model
 * classifying each TextLine into:
 *   - "table_header"
 *   - "line_item"
 *   - "totals_block"
 *   - "footer_noise"
 *
 * Zero vocabulary / zero PII: uses strictly 20 structural, alignment, money,
 * quantity/unit, and domain-cue features identical to G4xG8FastNativeV3.ts.
 */
import { buildTestPdf, type TextLineSpec } from './pdf-fixture-builder';

export type RowClass = 'table_header' | 'line_item' | 'totals_block' | 'footer_noise';

export const ROW_CLASSES: RowClass[] = [
  'table_header',
  'line_item',
  'totals_block',
  'footer_noise',
];

export const ROW_FEATURE_NAMES: string[] = [
  'yNorm',
  'x0Norm',
  'x1Norm',
  'colCountNorm',
  'moneyCountNorm',
  'hasTrailingMoney',
  'hasQtyOrUnitCue',
  'hasItemCodeCue',
  'alignPrevX0',
  'alignNextX0',
  'alignAdjMoneyX1',
  'gapAboveNorm',
  'gapBelowNorm',
  'hasTableHeaderCue',
  'hasTotalsCue',
  'hasFooterNoiseCue',
  'isBelowHeader',
  'hasTotalsAbove',
  'alphaRatio',
  'digitRatio',
];

export interface CompactMlRowModel {
  version: string;
  classes: RowClass[];
  featureNames: string[];
  mean: number[];
  std: number[];
  weights: number[][];
  bias: number[];
  meta: {
    trainedAt: string;
    docCount: number;
    rowCount: number;
    cvMacroF1: number;
    perClassF1: Record<RowClass, number>;
  };
}

export interface RowTrainingDoc {
  id: string;
  pdf: Buffer;
  /** Exact expected class per line text substring / index in page order */
  lineLabels: { match: string; cls: RowClass }[];
}

export interface LabeledRowExample {
  docId: string;
  features: number[];
  label: number; // index into ROW_CLASSES
}

const L = (x: number, topY: number, text: string, size = 10): TextLineSpec => ({
  x,
  y: Math.max(24, 792 - topY),
  text,
  size,
});

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/**
 * Generates diverse zero-PII synthetic invoices, quotes, GC 111 POs, CF 942 call-ups,
 * bilingual EN/FR invoices, multi-column & headerless OCR-style layouts with tricky
 * remittance footers, addresses, legal terms, tax rows, and subtotals.
 */
export function buildRowTrainingDocs(): RowTrainingDoc[] {
  const docs: RowTrainingDoc[] = [];

  const templates: {
    id: string;
    headerRows: [number, number, string, number?][];
    tableHeaders?: { topY: number; cols: [number, string][] }[];
    items: { topY: number; cols: [number, string][] }[];
    totals: { topY: number; cols: [number, string][] }[];
    footers: [number, number, string, number?][];
  }[] = [
    {
      id: 'inv-standard-en',
      headerRows: [
        [45, 50, 'NORTHSTAR INDUSTRIAL SUPPLY LTD.', 14],
        [45, 68, '420 Commerce Way, Ottawa ON K1A 0A1', 9],
        [45, 82, 'Tel: 613-555-0192  billing@northstar-demo.example', 9],
        [410, 50, 'INVOICE # INV-2026-4410', 12],
        [410, 68, 'Date: 2026-11-12   Terms: Net 30 Days', 9],
      ],
      tableHeaders: [
        {
          topY: 160,
          cols: [
            [45, 'ITEM'],
            [115, 'DESCRIPTION'],
            [340, 'QTY'],
            [405, 'UNIT PRICE'],
            [495, 'AMOUNT'],
          ],
        },
      ],
      items: [
        { topY: 186, cols: [[45, 'NS-101'], [115, 'Heavy Duty Work Gloves'], [345, '10 EA'], [410, '$14.50'], [495, '$145.00']] },
        { topY: 204, cols: [[45, 'NS-204'], [115, 'Reflective Safety Vest Class 2'], [345, '6 EA'], [410, '$22.00'], [495, '$132.00']] },
        { topY: 222, cols: [[45, 'NS-318'], [115, 'LED Tactical Flashlight 1000lm'], [345, '4 EA'], [410, '$45.00'], [495, '$180.00']] },
        { topY: 240, cols: [[45, 'NS-405'], [115, 'AA Alkaline Battery 24-Pack'], [345, '3 BOX'], [410, '$18.00'], [495, '$54.00']] },
      ],
      totals: [
        { topY: 282, cols: [[385, 'Subtotal'], [495, '$511.00']] },
        { topY: 300, cols: [[385, 'HST 13%'], [495, '$66.43']] },
        { topY: 320, cols: [[385, 'Total Due CAD'], [495, '$577.43']] },
      ],
      footers: [
        [45, 380, 'Please remit payment to 420 Commerce Way, Ottawa ON K1A 0A1', 9],
        [45, 396, 'Make cheques payable to Northstar Industrial Supply Ltd.', 9],
        [45, 412, 'Overdue invoices subject to $25.00 late fee and 2% monthly interest.', 9],
        [45, 428, 'GST/HST Reg # 884412345RT0001   Page 1 of 1', 9],
      ],
    },
    {
      id: 'inv-bilingual-fr',
      headerRows: [
        [45, 50, 'EQUIPEMENT TACTIQUE DU QUEBEC INC.', 14],
        [45, 68, '880 Rue Saint-Laurent, Montreal QC H2Y 1Z2', 9],
        [410, 52, 'FACTURE # FAC-8821', 12],
      ],
      tableHeaders: [
        {
          topY: 155,
          cols: [
            [45, 'CODE'],
            [115, 'DESCRIPTION'],
            [330, 'QTE'],
            [395, 'PRIX UNITAIRE'],
            [495, 'MONTANT'],
          ],
        },
      ],
      items: [
        { topY: 180, cols: [[45, 'EQ-01'], [115, 'Sac de transport imperméable'], [335, '5'], [405, '$85.00'], [495, '$425.00']] },
        { topY: 198, cols: [[45, 'EQ-02'], [115, 'Cadenas acier trempé 50mm'], [335, '12'], [405, '$15.50'], [495, '$186.00']] },
        { topY: 216, cols: [[45, 'EQ-03'], [115, 'Ruban isolant haute résistance'], [335, '8'], [405, '$6.25'], [495, '$50.00']] },
      ],
      totals: [
        { topY: 260, cols: [[380, 'Sous-total'], [495, '$661.00']] },
        { topY: 278, cols: [[380, 'TPS 5%'], [495, '$33.05']] },
        { topY: 296, cols: [[380, 'TVQ 9.975%'], [495, '$65.93']] },
        { topY: 316, cols: [[380, 'Montant Total TTC'], [495, '$759.98']] },
      ],
      footers: [
        [45, 380, 'Merci de votre confiance! Veuillez indiquer le numero de facture.', 9],
        [45, 396, 'EFT Direct Deposit: Transit 00412 Institution 003 Account # 5510293', 9],
        [45, 412, 'Terms & Conditions: Net 30 days. Wire fee $15.00 if applicable.', 9],
      ],
    },
    {
      id: 'quote-multi-item',
      headerRows: [
        [45, 50, 'MAPLE RIDGE PRECISION TOOLING CORP.', 14],
        [45, 68, '1900 Industrial Blvd, Kingston ON K7L 4V2', 9],
        [45, 84, 'www.mapleridge-demo.example  Tel: 613-555-0144', 9],
        [410, 50, 'QUOTATION # Q-90451', 12],
        [410, 68, 'Quote Valid Until: 2026-12-31', 9],
      ],
      tableHeaders: [
        {
          topY: 170,
          cols: [
            [45, 'QTY'],
            [95, 'PART NO'],
            [185, 'ITEM DESCRIPTION'],
            [410, 'RATE'],
            [495, 'EXTENDED'],
          ],
        },
      ],
      items: [
        { topY: 196, cols: [[48, '2'], [95, 'MT-500'], [185, 'Torque Wrench Calibrated 1/2 in'], [410, '$210.00'], [495, '$420.00']] },
        { topY: 214, cols: [[48, '4'], [95, 'MT-512'], [185, 'Impact Socket Set Metric 24pc'], [410, '$89.50'], [495, '$358.00']] },
        { topY: 232, cols: [[48, '1'], [95, 'MT-880'], [185, 'Rolling Steel Tool Chest 42 in'], [410, '$640.00'], [495, '$640.00']] },
        { topY: 250, cols: [[48, '3'], [95, 'MT-910'], [185, 'Magnetic Parts Tray Stainless'], [410, '$12.00'], [495, '$36.00']] },
      ],
      totals: [
        { topY: 294, cols: [[385, 'Sub-Total'], [495, '$1,454.00']] },
        { topY: 312, cols: [[385, 'Shipping & Handling'], [495, '$45.00']] },
        { topY: 330, cols: [[385, 'HST 13%'], [495, '$194.87']] },
        { topY: 350, cols: [[385, 'Grand Total'], [495, '$1,693.87']] },
      ],
      footers: [
        [45, 420, 'All prices in CAD. Subject to manufacturer availability.', 9],
        [45, 436, 'Warranty: 12 months parts and labour. Restocking fee $35.00.', 9],
        [45, 452, 'Please quote Q-90451 on all purchase orders and correspondence.', 9],
      ],
    },
    {
      id: 'inv-service-hours',
      headerRows: [
        [45, 50, 'RIDEAU FLEET MAINTENANCE SERVICES', 14],
        [45, 68, '75 Highway 17 East, Petawawa ON K8H 2X3', 9],
        [400, 52, 'INVOICE # RFM-2026-119', 12],
      ],
      tableHeaders: [
        {
          topY: 150,
          cols: [
            [45, 'DESCRIPTION'],
            [330, 'HOURS'],
            [405, 'RATE'],
            [495, 'TOTAL'],
          ],
        },
      ],
      items: [
        { topY: 176, cols: [[45, 'Annual Brake Inspection and Pad Replacement'], [335, '3.5 HRS'], [405, '$110.00'], [495, '$385.00']] },
        { topY: 194, cols: [[45, 'Synthetic Diesel Engine Oil & Filter Service'], [335, '1.5 HRS'], [405, '$110.00'], [495, '$165.00']] },
        { topY: 212, cols: [[45, 'Heavy Duty Ceramic Brake Pad Kit Front'], [335, '2 SET'], [405, '$124.00'], [495, '$248.00']] },
        { topY: 230, cols: [[45, '15W-40 Full Synthetic Fleet Oil 20L'], [335, '1 UNIT'], [405, '$142.00'], [495, '$142.00']] },
      ],
      totals: [
        { topY: 274, cols: [[380, 'Taxable Amount'], [495, '$940.00']] },
        { topY: 292, cols: [[380, 'HST (13.0%)'], [495, '$122.20']] },
        { topY: 312, cols: [[380, 'Balance Due'], [495, '$1,062.20']] },
      ],
      footers: [
        [45, 372, 'Bill To: Base Logistics Fleet Section, PO Box 9999, Petawawa ON K8H 2X3', 9],
        [45, 388, 'Questions regarding this invoice? Call 613-555-0188 or email ops@rideau-demo.example', 9],
        [45, 404, 'Payment Due Upon Receipt. Late payment charge $20.00 per month.', 9],
      ],
    },
    {
      id: 'inv-headerless-pattern',
      headerRows: [
        [45, 50, 'ONTARIO OFFICE & PRINT DEPOT', 14],
        [45, 68, '1250 King Street West, Toronto ON M6K 1G6', 9],
        [45, 84, 'Phone: (416) 555-0130   Fax: (416) 555-0131', 9],
        [410, 52, 'INVOICE 77824', 12],
      ],
      items: [
        { topY: 165, cols: [[45, 'Laser Printer Toner Cartridge Black 4 EA'], [495, '$316.00']] },
        { topY: 185, cols: [[45, 'Copy Paper Letter 8.5x11 10 BOX'], [495, '$445.00']] },
        { topY: 205, cols: [[45, 'Heavy Duty Archival File Binders 24 EA'], [495, '$168.00']] },
        { topY: 225, cols: [[45, 'Thermal Shipping Labels 4x6 6 ROLL'], [495, '$114.00']] },
      ],
      totals: [
        { topY: 268, cols: [[375, 'Subtotal'], [495, '$1,043.00']] },
        { topY: 286, cols: [[375, 'Sales Tax HST'], [495, '$135.59']] },
        { topY: 306, cols: [[375, 'Total Payable'], [495, '$1,178.59']] },
      ],
      footers: [
        [45, 370, 'Remit payment to 1250 King Street West, Toronto ON M6K 1G6', 9],
        [45, 386, 'Minimum order fee $15.00 waived on orders over $250.00.', 9],
        [45, 402, 'Thank you for your business! BN: 123456789RT0001', 9],
      ],
    },
    {
      id: 'gc111-po-table',
      headerRows: [
        [45, 46, 'GC 111 (2024-06)  GOVERNMENT OF CANADA PURCHASE ORDER', 12],
        [45, 68, 'Purchase Order No: 4500912345   Date: 2026-11-15', 10],
        [45, 86, 'Ship To: 32 CBG Supply Depot, 1 Yukon Lane, Toronto ON M3K 0A1', 9],
      ],
      tableHeaders: [
        {
          topY: 148,
          cols: [
            [45, 'ITEM'],
            [95, 'DESCRIPTION'],
            [335, 'QTY'],
            [385, 'UOM'],
            [430, 'UNIT PRICE'],
            [505, 'AMOUNT'],
          ],
        },
      ],
      items: [
        { topY: 174, cols: [[48, '1'], [95, 'Modular Tactical Radio Pouch Olive'], [340, '12'], [385, 'EA'], [435, '$38.00'], [505, '$456.00']] },
        { topY: 192, cols: [[48, '2'], [95, 'Waterproof Field Notebook 6-Pack'], [340, '10'], [385, 'PKG'], [435, '$24.50'], [505, '$245.00']] },
        { topY: 210, cols: [[48, '3'], [95, 'Paracord 550 Mil-Spec Spool 100ft'], [340, '8'], [385, 'ROLL'], [435, '$16.00'], [505, '$128.00']] },
        { topY: 228, cols: [[48, '4'], [95, 'Heavy Duty Pelican Equipment Case'], [340, '2'], [385, 'EA'], [435, '$265.00'], [505, '$530.00']] },
      ],
      totals: [
        { topY: 270, cols: [[400, 'Subtotal'], [505, '$1,359.00']] },
        { topY: 288, cols: [[400, 'HST 13%'], [505, '$176.67']] },
        { topY: 308, cols: [[400, 'Total CAD'], [505, '$1,535.67']] },
      ],
      footers: [
        [45, 370, 'Invoice Address: Accounts Payable, PO Box 1000 Stn Forces, Borden ON L0M 1C0', 9],
        [45, 386, 'Terms and Conditions of Government of Canada Standard Acquisition Clauses apply.', 9],
        [45, 402, 'Page 1 of 1   Please reference PO 4500912345 on all packing slips.', 9],
      ],
    },
    {
      id: 'cf942-callup-table',
      headerRows: [
        [45, 46, 'PWGSC-TPSGC 942  CALL-UP AGAINST A STANDING OFFER', 12],
        [45, 68, 'Standing Offer No: E60HN-220014/001/HN   Call-Up No: CU-044', 10],
        [45, 86, 'Vendor: Northern Communications Systems Inc.', 10],
      ],
      tableHeaders: [
        {
          topY: 152,
          cols: [
            [45, 'SKU'],
            [125, 'ITEM DESCRIPTION'],
            [340, 'QUANTITY'],
            [415, 'UNIT PRICE'],
            [500, 'EXTENDED'],
          ],
        },
      ],
      items: [
        { topY: 178, cols: [[45, 'NC-701'], [125, 'VHF Handheld Two-Way Radio Transceiver'], [348, '6 EA'], [415, '$340.00'], [500, '$2,040.00']] },
        { topY: 196, cols: [[45, 'NC-709'], [125, 'Six-Unit Rapid Desktop Charging Dock'], [348, '1 EA'], [415, '$415.00'], [500, '$415.00']] },
        { topY: 214, cols: [[45, 'NC-715'], [125, 'Speaker Microphone Weatherproof IP67'], [348, '6 EA'], [415, '$68.00'], [500, '$408.00']] },
      ],
      totals: [
        { topY: 256, cols: [[395, 'Net Total'], [500, '$2,863.00']] },
        { topY: 274, cols: [[395, 'GST 5%'], [500, '$143.15']] },
        { topY: 294, cols: [[395, 'Total Amount'], [500, '$3,006.15']] },
      ],
      footers: [
        [45, 360, 'Limitation of Expenditure: $5,000.00 CAD maximum ceiling.', 9],
        [45, 376, 'Direct Deposit EFT Account # 9981022  Transit 10204  Institution 010', 9],
        [45, 392, 'Thank you. Customer service Tel: 800-555-0199 www.northern-demo.example', 9],
      ],
    },
    {
      id: 'inv-dense-hardware',
      headerRows: [
        [45, 48, 'GREAT LAKES BUILDING HARDWARE SUPPLY', 14],
        [45, 66, '210 Industrial Road, Barrie ON L4N 3W1', 9],
        [410, 50, 'INVOICE # GL-55091', 12],
      ],
      tableHeaders: [
        {
          topY: 138,
          cols: [
            [45, 'QTY'],
            [95, 'DESCRIPTION'],
            [390, 'PRICE'],
            [495, 'AMOUNT'],
          ],
        },
      ],
      items: [
        { topY: 162, cols: [[48, '20'], [95, '2x4x8 Kiln Dried Spruce Lumber Stud'], [395, '$5.25'], [495, '$105.00']] },
        { topY: 178, cols: [[48, '6'], [95, '3/4 in Exterior Grade Plywood Sheet 4x8'], [395, '$64.00'], [495, '$384.00']] },
        { topY: 194, cols: [[48, '4'], [95, 'Deck Screws Coated 3 in 5lb Box'], [395, '$29.50'], [495, '$118.00']] },
        { topY: 210, cols: [[48, '10'], [95, 'Galvanized Joist Hanger 2x6 Heavy'], [395, '$3.40'], [495, '$34.00']] },
        { topY: 226, cols: [[48, '2'], [95, 'Construction Adhesive 825ml Tube'], [395, '$11.50'], [495, '$23.00']] },
        { topY: 242, cols: [[48, '1'], [95, 'Heavy Duty Blue Poly Tarp 20x30 ft'], [395, '$58.00'], [495, '$58.00']] },
      ],
      totals: [
        { topY: 280, cols: [[380, 'Subtotal'], [495, '$722.00']] },
        { topY: 298, cols: [[380, 'HST 13%'], [495, '$93.86']] },
        { topY: 318, cols: [[380, 'Grand Total'], [495, '$815.86']] },
      ],
      footers: [
        [45, 376, 'Please remit payment within Net 30 days to 210 Industrial Road, Barrie ON L4N 3W1', 9],
        [45, 392, 'Returned merchandise subject to $30.00 handling charge and 15% restocking fee.', 9],
        [45, 408, 'HST Reg # 774411223RT0001  Tel: 705-555-0177  Page 1 of 1', 9],
      ],
    },
    {
      id: 'inv-catering-events',
      headerRows: [
        [45, 50, 'CAPITAL CATERING & HOSPITALITY GROUP', 14],
        [45, 68, '315 Rideau Street, Suite 400, Ottawa ON K1N 5Y4', 9],
        [410, 50, 'INVOICE # CC-2026-308', 12],
      ],
      tableHeaders: [
        {
          topY: 148,
          cols: [
            [45, 'ITEM'],
            [325, 'QTY'],
            [400, 'UNIT PRICE'],
            [495, 'TOTAL'],
          ],
        },
      ],
      items: [
        { topY: 174, cols: [[45, 'Hot Field Breakfast Boxed Meal'], [330, '45 EA'], [405, '$14.00'], [495, '$630.00']] },
        { topY: 192, cols: [[45, 'Assorted Sandwich & Soup Lunch Platter'], [330, '45 EA'], [405, '$18.50'], [495, '$832.50']] },
        { topY: 210, cols: [[45, 'Insulated Coffee Urn Service (30 Cups)'], [330, '3 SET'], [405, '$48.00'], [495, '$144.00']] },
        { topY: 228, cols: [[45, 'Bottled Spring Water Case of 24'], [330, '5 CASE'], [405, '$9.00'], [495, '$45.00']] },
      ],
      totals: [
        { topY: 268, cols: [[380, 'Subtotal'], [495, '$1,651.50']] },
        { topY: 286, cols: [[380, 'HST 13%'], [495, '$214.70']] },
        { topY: 306, cols: [[380, 'Amount Due'], [495, '$1,866.20']] },
      ],
      footers: [
        [45, 368, 'Make cheques payable to Capital Catering & Hospitality Group.', 9],
        [45, 384, 'Wire Transfer EFT Account # 4412098  Transit 05112', 9],
        [45, 400, 'Thank you! Late payment fee $25.00 after Net 30 days.', 9],
      ],
    },
    {
      id: 'quote-it-equipment',
      headerRows: [
        [45, 48, 'CANADIAN RUGGED COMPUTING INC.', 14],
        [45, 66, '550 Terry Fox Drive, Kanata ON K2K 2W5', 9],
        [405, 50, 'ESTIMATE # EST-40219', 12],
      ],
      tableHeaders: [
        {
          topY: 150,
          cols: [
            [45, 'PART'],
            [125, 'DESCRIPTION'],
            [340, 'QTY'],
            [405, 'PRICE'],
            [495, 'AMOUNT'],
          ],
        },
      ],
      items: [
        { topY: 176, cols: [[45, 'CR-140'], [125, 'Rugged 14in Field Laptop Docking Station'], [345, '4 EA'], [408, '$315.00'], [495, '$1,260.00']] },
        { topY: 194, cols: [[45, 'CR-220'], [125, 'USB-C 100W Vehicle Power Adapter'], [345, '4 EA'], [408, '$78.00'], [495, '$312.00']] },
        { topY: 212, cols: [[45, 'CR-305'], [125, 'Cat6A Shielded Patch Cable 25ft'], [345, '10 EA'], [408, '$14.50'], [495, '$145.00']] },
      ],
      totals: [
        { topY: 256, cols: [[385, 'Sub-Total'], [495, '$1,717.00']] },
        { topY: 274, cols: [[385, 'Freight Total'], [495, '$35.00']] },
        { topY: 292, cols: [[385, 'HST 13%'], [495, '$227.76']] },
        { topY: 312, cols: [[385, 'Total Quote'], [495, '$1,979.76']] },
      ],
      footers: [
        [45, 376, 'Quote valid for 30 days. Terms and Conditions apply.', 9],
        [45, 392, 'Email orders@rugged-demo.example  Tel: 613-555-0155', 9],
        [45, 408, 'All prices subject to change without notice. Page 1 of 1', 9],
      ],
    },
  ];

  // Expand each base template with 2 layout variations (standard + shifted/OCR-like compact)
  // giving 24 distinct document layouts (~350+ realistic labeled lines across all 4 classes)
  for (let variant = 0; variant < 3; variant++) {
    const yShift = variant === 0 ? 0 : variant === 1 ? 36 : -14;
    const xShift = variant === 2 ? 12 : 0;
    for (const tpl of templates) {
      const pageSpecs: TextLineSpec[] = [];
      const lineLabels: { match: string; cls: RowClass }[] = [];

      for (const [x, y, txt, sz] of tpl.headerRows) {
        pageSpecs.push(L(x + xShift, Math.max(36, y + (variant === 1 ? 10 : 0)), txt, sz ?? 10));
        lineLabels.push({ match: txt.slice(0, 22), cls: 'footer_noise' });
      }
      if (tpl.tableHeaders) {
        for (const hdr of tpl.tableHeaders) {
          for (const [x, txt] of hdr.cols) {
            pageSpecs.push(L(x + xShift, hdr.topY + yShift, txt, 10));
          }
          lineLabels.push({
            match: hdr.cols.map((c) => c[1]).join(' ').slice(0, 18),
            cls: 'table_header',
          });
        }
      }
      for (const it of tpl.items) {
        for (const [x, txt] of it.cols) {
          pageSpecs.push(L(x + xShift, it.topY + yShift, txt, 10));
        }
        // Identify item line uniquely by description/code token
        const descCol = it.cols.find((c) => c[1].length >= 8) ?? it.cols[0];
        lineLabels.push({ match: descCol[1].slice(0, 22), cls: 'line_item' });
      }
      for (const tot of tpl.totals) {
        for (const [x, txt] of tot.cols) {
          pageSpecs.push(L(x + xShift, tot.topY + yShift, txt, 10));
        }
        lineLabels.push({ match: tot.cols[0][1].slice(0, 18), cls: 'totals_block' });
      }
      for (const [x, y, txt, sz] of tpl.footers) {
        pageSpecs.push(L(x + xShift, Math.min(755, y + yShift), txt, sz ?? 9));
        lineLabels.push({ match: txt.slice(0, 24), cls: 'footer_noise' });
      }

      docs.push({
        id: `${tpl.id}-v${variant}`,
        pdf: buildTestPdf({ pages: [pageSpecs] }),
        lineLabels,
      });
    }
  }

  return docs;
}

function fitMultinomialLogReg(
  examples: LabeledRowExample[],
  numFeatures: number,
  numClasses: number,
  epochs = 260,
  lr = 0.25,
  l2 = 0.02,
): { mean: number[]; std: number[]; weights: number[][]; bias: number[] } {
  const n = Math.max(1, examples.length);
  const mean = new Array<number>(numFeatures).fill(0);
  const std = new Array<number>(numFeatures).fill(0);
  for (const ex of examples) {
    for (let i = 0; i < numFeatures; i++) mean[i] += ex.features[i] ?? 0;
  }
  for (let i = 0; i < numFeatures; i++) mean[i] /= n;
  for (const ex of examples) {
    for (let i = 0; i < numFeatures; i++) {
      const d = (ex.features[i] ?? 0) - mean[i];
      std[i] += d * d;
    }
  }
  for (let i = 0; i < numFeatures; i++) {
    const s = Math.sqrt(std[i] / n);
    std[i] = s > 1e-6 ? s : 1;
  }

  const X: number[][] = examples.map((ex) => {
    const row = new Array<number>(numFeatures);
    for (let i = 0; i < numFeatures; i++) row[i] = ((ex.features[i] ?? 0) - mean[i]) / std[i];
    return row;
  });

  // Balanced inverse-frequency class weights so rare classes (table_header) get strong macro F1
  const counts = new Array<number>(numClasses).fill(0);
  for (const ex of examples) counts[ex.label]++;
  const clsWeight = counts.map((c) => (c > 0 ? n / (numClasses * c) : 1));

  const W: number[][] = Array.from({ length: numClasses }, () =>
    new Array<number>(numFeatures).fill(0),
  );
  const b = new Array<number>(numClasses).fill(0);

  for (let ep = 0; ep < epochs; ep++) {
    const gW: number[][] = Array.from({ length: numClasses }, () =>
      new Array<number>(numFeatures).fill(0),
    );
    const gB = new Array<number>(numClasses).fill(0);
    let wSum = 0;

    for (let k = 0; k < examples.length; k++) {
      const x = X[k];
      const y = examples[k].label;
      const sw = clsWeight[y];
      wSum += sw;

      const logits = new Array<number>(numClasses);
      let maxL = -1e9;
      for (let c = 0; c < numClasses; c++) {
        let s = b[c];
        const wc = W[c];
        for (let i = 0; i < numFeatures; i++) s += wc[i] * x[i];
        logits[c] = s;
        if (s > maxL) maxL = s;
      }
      let sumE = 0;
      const exps = new Array<number>(numClasses);
      for (let c = 0; c < numClasses; c++) {
        exps[c] = Math.exp(logits[c] - maxL);
        sumE += exps[c];
      }
      for (let c = 0; c < numClasses; c++) {
        const diff = (exps[c] / (sumE || 1) - (c === y ? 1 : 0)) * sw;
        gB[c] += diff;
        const gWc = gW[c];
        for (let i = 0; i < numFeatures; i++) gWc[i] += diff * x[i];
      }
    }

    const invW = 1 / Math.max(1, wSum);
    const stepLr = lr * (0.2 + 0.8 * (1 - ep / epochs));
    for (let c = 0; c < numClasses; c++) {
      b[c] -= stepLr * gB[c] * invW;
      for (let i = 0; i < numFeatures; i++) {
        W[c][i] -= stepLr * (gW[c][i] * invW + l2 * W[c][i]);
      }
    }
  }

  return {
    mean: mean.map(round3),
    std: std.map(round3),
    weights: W.map((row) => row.map(round3)),
    bias: b.map(round3),
  };
}

function predictSingle(
  params: { mean: number[]; std: number[]; weights: number[][]; bias: number[] },
  features: number[],
): number {
  const C = params.weights.length;
  const D = params.mean.length;
  let bestC = 0;
  let bestL = -1e9;
  for (let c = 0; c < C; c++) {
    let s = params.bias[c];
    const wc = params.weights[c];
    for (let i = 0; i < D; i++) {
      const sd = params.std[i] > 1e-6 ? params.std[i] : 1;
      s += wc[i] * (((features[i] ?? 0) - params.mean[i]) / sd);
    }
    if (s > bestL) {
      bestL = s;
      bestC = c;
    }
  }
  return bestC;
}

export function trainAndEvalRowModel(
  examples: LabeledRowExample[],
  folds = 4,
): {
  model: CompactMlRowModel;
  cvMacroF1: number;
  perClassF1: Record<RowClass, number>;
  jsonBytes: number;
} {
  const C = ROW_CLASSES.length;
  const D = ROW_FEATURE_NAMES.length;
  const docIds = [...new Set(examples.map((e) => e.docId))];
  const tp = new Int32Array(C);
  const fp = new Int32Array(C);
  const fn = new Int32Array(C);

  for (let f = 0; f < folds; f++) {
    const valDocs = new Set(docIds.filter((_, idx) => idx % folds === f));
    const tr = examples.filter((e) => !valDocs.has(e.docId));
    const va = examples.filter((e) => valDocs.has(e.docId));
    if (tr.length === 0 || va.length === 0) continue;
    const fitted = fitMultinomialLogReg(tr, D, C);
    for (const ex of va) {
      const pred = predictSingle(fitted, ex.features);
      if (pred === ex.label) {
        tp[pred]++;
      } else {
        fp[pred]++;
        fn[ex.label]++;
      }
    }
  }

  const perClassF1 = {} as Record<RowClass, number>;
  let f1Sum = 0;
  for (let c = 0; c < C; c++) {
    const denom = 2 * tp[c] + fp[c] + fn[c];
    const f1 = denom > 0 ? (2 * tp[c]) / denom : 0;
    perClassF1[ROW_CLASSES[c]] = round3(f1);
    f1Sum += f1;
  }
  const cvMacroF1 = round3(f1Sum / C);

  const fullParams = fitMultinomialLogReg(examples, D, C);
  const model: CompactMlRowModel = {
    version: `ml-rows-v1.0-d${docIds.length}-n${examples.length}`,
    classes: [...ROW_CLASSES],
    featureNames: [...ROW_FEATURE_NAMES],
    mean: fullParams.mean,
    std: fullParams.std,
    weights: fullParams.weights,
    bias: fullParams.bias,
    meta: {
      trainedAt: new Date().toISOString(),
      docCount: docIds.length,
      rowCount: examples.length,
      cvMacroF1,
      perClassF1,
    },
  };
  const jsonBytes = Buffer.byteLength(JSON.stringify(model), 'utf8');
  return { model, cvMacroF1, perClassF1, jsonBytes };
}
