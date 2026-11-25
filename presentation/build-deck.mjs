// Builds the G4xG8 Unit Dashboard leadership brief as an editable PowerPoint file.
//
//   npm run build        (from presentation/)
//
// Everything on the slides is native PowerPoint text and shapes, so it can be edited in
// PowerPoint afterwards. Screenshots come from assets/ (see capture-screens.mjs) and show
// made-up sample data only.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PptxGenJS from 'pptxgenjs';

const here = dirname(fileURLToPath(import.meta.url));
const asset = (name) => {
  const p = resolve(here, 'assets', name);
  if (!existsSync(p)) throw new Error(`Missing screenshot ${p}. Run capture-screens.mjs first.`);
  return p;
};
const OUT = process.env.DECK_OUT || resolve(here, 'G4xG8-Unit-Dashboard-brief.pptx');

// Palette taken from the dashboard's own theme (G4xG8Theme in App.pa.yaml).
const C = {
  navy: '10283F',
  gold: 'B89A5C',
  text: '172B4D',
  muted: '526277',
  border: 'CBD5E1',
  page: 'F5F7FA',
  white: 'FFFFFF',
  blue: '185ABD',
  blueBg: 'EEF4FF',
  green: '166534',
  greenBg: 'E6F2EA',
  amber: '7A4D00',
  amberBg: 'FFF3D9',
  red: 'A4262C',
  redBg: 'FDEEEE',
};
const FONT = 'Arial'; // present on every Windows and Mac Office install, so nothing reflows
const W = 13.333;
const M = 0.6; // left/right margin
const SHOT_RATIO = 1366 / 768;

const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE';
pptx.title = 'G4xG8 Unit Dashboard: leadership brief';
pptx.subject = 'What the dashboard does and how it reads documents';
pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };

function defineMasters(p) {
  p.defineSlideMaster({
    title: 'MAIN',
    background: { color: C.white },
    objects: [
      { rect: { x: M, y: 0.42, w: 0.7, h: 0.07, fill: { color: C.gold } } },
      { line: { x: M, y: 6.98, w: W - 2 * M, h: 0, line: { color: C.border, width: 0.75 } } },
      { text: { text: 'G4xG8 Unit Dashboard', options: { x: M, y: 7.03, w: 5, h: 0.3, fontFace: FONT, fontSize: 10, color: C.muted } } },
    ],
    slideNumber: { x: W - M - 0.6, y: 7.03, w: 0.6, h: 0.3, fontFace: FONT, fontSize: 10, color: C.muted, align: 'right' },
  });
  p.defineSlideMaster({ title: 'DARK', background: { color: C.navy } });
}
defineMasters(pptx);

// For visual checks only: ONLY_SLIDE=n writes a one-slide copy of slide n (to DECK_OUT).
// Slides other than n are built into a scrap deck that is never written.
const ONLY = Number(process.env.ONLY_SLIDE || 0);
const scrap = new PptxGenJS();
scrap.layout = 'LAYOUT_WIDE';
defineMasters(scrap);
let slideNo = 0;
const addSlide = (opts) => {
  slideNo += 1;
  return (ONLY && slideNo !== ONLY ? scrap : pptx).addSlide(opts);
};

// ---------- helpers ----------
const shadow = { type: 'outer', color: '000000', opacity: 0.14, blur: 8, offset: 2, angle: 90 };

function newSlide(title, notes) {
  const s = addSlide({ masterName: 'MAIN' });
  s.addText(title, { x: M, y: 0.55, w: W - 2 * M, h: 0.8, fontFace: FONT, fontSize: 28, bold: true, color: C.navy, valign: 'top', margin: 0 });
  if (notes) s.addNotes(notes);
  return s;
}

function box(s, x, y, w, h, opts = {}) {
  s.addShape(pptx.ShapeType.roundRect, {
    x, y, w, h,
    rectRadius: opts.radius ?? 0.08,
    fill: { color: opts.fill ?? C.white },
    line: { color: opts.line ?? C.border, width: opts.lineWidth ?? 1 },
    ...(opts.shadow === false ? {} : { shadow }),
  });
}

function text(s, value, x, y, w, h, opts = {}) {
  s.addText(value, { x, y, w, h, fontFace: FONT, fontSize: 14, color: C.text, valign: 'top', margin: 0, ...opts });
}

// A numbered card: chip, heading, body.
function card(s, { n, title, body, x, y, w, h, accent = C.navy }) {
  box(s, x, y, w, h);
  s.addShape(pptx.ShapeType.rect, { x, y: y + 0.12, w: 0.07, h: h - 0.24, fill: { color: accent }, line: { color: accent, width: 0 } });
  if (n != null) {
    s.addText(String(n), { x: x + 0.3, y: y + 0.28, w: 0.46, h: 0.46, shape: pptx.ShapeType.ellipse, fill: { color: accent }, color: C.white, fontFace: FONT, fontSize: 15, bold: true, align: 'center', valign: 'middle', margin: 0 });
  }
  const top = n != null ? y + 0.95 : y + 0.3;
  text(s, title, x + 0.3, top, w - 0.55, 0.75, { fontSize: 17, bold: true, color: C.navy });
  text(s, body, x + 0.3, top + 0.8, w - 0.55, h - (top - y) - 0.95, { fontSize: 14.5, color: C.text, lineSpacingMultiple: 1.1 });
}

// Screenshot in a thin frame, with a "sample data" caption so nobody takes it for real figures.
function shot(s, name, x, y, w, caption = 'Screen shows made-up sample data') {
  const h = w / SHOT_RATIO;
  s.addShape(pptx.ShapeType.rect, { x: x - 0.03, y: y - 0.03, w: w + 0.06, h: h + 0.06, fill: { color: C.white }, line: { color: C.border, width: 1 }, shadow });
  s.addImage({ path: asset(name), x, y, w, h });
  if (caption) text(s, caption, x, y + h + 0.08, w, 0.25, { fontSize: 10, color: C.muted, italic: true });
  return h;
}

function arrow(s, x, y, w) {
  s.addShape(pptx.ShapeType.line, { x, y, w, h: 0, line: { color: C.muted, width: 1.75, endArrowType: 'triangle' } });
}

// Row of step boxes joined by arrows.
function steps(s, items, { x, y, w, h, gap = 0.45, fill = C.white, numbered = true }) {
  const bw = (w - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const bx = x + i * (bw + gap);
    box(s, bx, y, bw, h, { fill: it.fill ?? fill, line: it.line ?? C.border });
    let ty = y + 0.22;
    if (numbered) {
      s.addText(String(i + 1), { x: bx + 0.22, y: y + 0.22, w: 0.42, h: 0.42, shape: pptx.ShapeType.ellipse, fill: { color: it.accent ?? C.navy }, color: C.white, fontFace: FONT, fontSize: 14, bold: true, align: 'center', valign: 'middle', margin: 0 });
      ty = y + 0.78;
    }
    text(s, it.title, bx + 0.22, ty, bw - 0.4, 0.62, { fontSize: 16, bold: true, color: C.navy });
    text(s, it.body, bx + 0.22, ty + 0.66, bw - 0.4, h - (ty - y) - 0.8, { fontSize: 12.5, color: C.text, lineSpacingMultiple: 1.08 });
    if (i < items.length - 1) arrow(s, bx + bw + 0.06, y + h / 2, gap - 0.12);
  });
}

// Bullets are drawn as a dot plus a text box per item, so they sit exactly where intended in
// PowerPoint, Keynote and previewers alike (native bullet indents differ between them).
function bullets(s, items, x, y, w, _h, opts = {}) {
  const fontSize = opts.fontSize ?? 15;
  const color = opts.color ?? C.text;
  const lineH = (fontSize * 1.24) / 72;
  const perLine = Math.max(8, Math.floor(((w - 0.32) * 72) / (fontSize * 0.52)));
  let cy = y;
  for (const t of items) {
    const lines = Math.max(1, Math.ceil(t.length / perLine));
    const h = lines * lineH + 0.05;
    s.addShape(pptx.ShapeType.ellipse, { x: x + 0.05, y: cy + lineH / 2 - 0.035, w: 0.08, h: 0.08, fill: { color: opts.dot ?? C.gold }, line: { color: opts.dot ?? C.gold, width: 0 } });
    text(s, t, x + 0.32, cy, w - 0.32, h, { fontSize, color, lineSpacingMultiple: 1.1 });
    cy += h + (opts.gap ?? 0.14);
  }
  return cy;
}

// ============================ MAIN DECK ============================

// 1. Title
{
  const s = addSlide({ masterName: 'DARK' });
  s.addShape(pptx.ShapeType.rect, { x: M, y: 2.15, w: 0.9, h: 0.08, fill: { color: C.gold }, line: { color: C.gold, width: 0 } });
  text(s, 'G4xG8 Unit Dashboard', M, 2.4, 5.6, 1.3, { fontSize: 40, bold: true, color: C.white });
  text(s, 'Unit finance in one place, built on the Microsoft 365 tools we already have', M, 3.85, 5.3, 1.0, { fontSize: 19, color: 'D5DEE9', lineSpacingMultiple: 1.1 });
  text(s, 'Leadership brief', M, 5.2, 5.3, 0.35, { fontSize: 14, color: C.gold, bold: true });
  const w = 6.3;
  const h = w / SHOT_RATIO;
  s.addShape(pptx.ShapeType.rect, { x: 6.5 - 0.05, y: 1.95 - 0.05, w: w + 0.1, h: h + 0.1, fill: { color: C.white }, line: { color: C.white, width: 0 }, shadow: { ...shadow, opacity: 0.35, blur: 14 } });
  s.addImage({ path: asset('welcome.png'), x: 6.5, y: 1.95, w, h });
  text(s, 'Screen shows made-up sample data', 6.5, 1.95 + h + 0.12, w, 0.25, { fontSize: 10, italic: true, color: 'A9B8CA' });
  s.addNotes(
    'This brief covers what the G4xG8 Unit Dashboard does, how it reads uploaded documents, and where the data goes. ' +
      'It ends with one decision: approval to roll it out to more units. Every screen in this deck shows made-up sample data.',
  );
}

// 2. The problem
{
  const s = newSlide(
    'Before: four everyday jobs ran on email and memory',
    'These are the four problems the dashboard was built to remove. Requests and approvals went by email, so nobody could see where one stood. ' +
      'Units had to ask G8 to learn what was left in their budget. Fuel card invoices were checked against paper receipts by hand. ' +
      'And finding someone with the authority to sign meant asking around.',
  );
  const items = [
    { title: 'Requests lived in email', body: 'FIN code requests and DOA approvals had no shared place to see their status.' },
    { title: 'No shared budget view', body: 'Units had to ask G8 for their budget, their commitments and what was still available.' },
    { title: 'Fuel receipts matched by hand', body: 'ARI invoice lines were checked against paper receipts one at a time.' },
    { title: 'Hard to find who can sign', body: 'Finding a valid DOA holder for a purchase meant asking around or searching a list.' },
  ];
  const gap = 0.25;
  const cw = (W - 2 * M - gap * 3) / 4;
  items.forEach((it, i) => card(s, { n: i + 1, ...it, x: M + i * (cw + gap), y: 1.75, w: cw, h: 3.0, accent: C.red }));
  s.addShape(pptx.ShapeType.rect, { x: M, y: 5.3, w: 0.07, h: 0.6, fill: { color: C.gold }, line: { color: C.gold, width: 0 } });
  text(s, 'The dashboard puts all four in one place.', M + 0.25, 5.3, W - 2 * M - 0.25, 0.6, { fontSize: 22, bold: true, color: C.navy, valign: 'middle' });
}

// 3. What it is
{
  const s = newSlide(
    'One app, five roles, two languages',
    'The dashboard is a single Power App. Access is by role: unit personnel, DOA holders, unit admins, FMC and G8 admins, and each person only sees what the role allows. ' +
      'Every screen switches between English and French. It uses only standard Microsoft 365 building blocks.',
  );
  const rows = [
    { big: '5', label: 'roles', body: 'Unit personnel, DOA holder, Unit Admin, FMC and G8 Admin. Each person sees only what the role allows.' },
    { big: '2', label: 'languages', body: 'English and French on every screen, switched with one button.' },
    { big: '1', label: 'place', body: 'Budgets, requests, approvals, fuel receipts and documents, all in Microsoft 365.' },
  ];
  rows.forEach((r, i) => {
    const y = 1.75 + i * 1.6;
    box(s, M, y, 4.75, 1.42);
    text(s, r.big, M + 0.25, y + 0.2, 0.9, 1.0, { fontSize: 46, bold: true, color: C.gold, align: 'center', valign: 'middle' });
    text(s, r.label, M + 1.25, y + 0.2, 3.3, 0.38, { fontSize: 17, bold: true, color: C.navy });
    text(s, r.body, M + 1.25, y + 0.6, 3.3, 0.78, { fontSize: 12.5, color: C.text, lineSpacingMultiple: 1.08 });
  });
  shot(s, 'welcome.png', 5.75, 1.78, 6.95);
}

// 4. See the money
{
  const s = newSlide(
    'Every unit can see where its money stands',
    'This is the overview screen. The four figures at the top are budget, actuals, commitments and what is still available. Below is one row per internal order. ' +
      'Orders that have gone over are flagged in red. The figures come from the latest finance extract, and the screen shows the date of that extract.',
  );
  shot(s, 'overview.png', M, 1.78, 8.05);
  const x = 9.0;
  const w = W - M - x;
  const items = [
    { title: 'Four figures up top', body: 'Budget, actuals, commitments and what is still available.' },
    { title: 'One row per internal order', body: 'Search, filter and sort; open an order for its full record.' },
    { title: 'Overspends stand out', body: 'Orders that have gone negative are flagged in red.' },
  ];
  items.forEach((it, i) => {
    const y = 1.75 + i * 1.33;
    box(s, x, y, w, 1.18);
    text(s, it.title, x + 0.22, y + 0.16, w - 0.4, 0.36, { fontSize: 15, bold: true, color: C.navy });
    text(s, it.body, x + 0.22, y + 0.54, w - 0.4, 0.6, { fontSize: 12.5, color: C.text, lineSpacingMultiple: 1.08 });
  });
  text(s, 'Figures come from the latest finance extract. The screen shows its date.', x, 5.85, w, 0.6, { fontSize: 11.5, color: C.muted, italic: true });
}

// 5. Move a request
{
  const s = newSlide(
    'A request moves through the right hands, in order',
    'A unit raises a request, FMC issues the FIN code, a DOA holder approves the need and confirms the funds, and the goods are received and paid. ' +
      'Everyone can see where a request is. The screen below answers the most common question, who can sign this, by signature type and dollar amount.',
  );
  steps(
    s,
    [
      { title: 'Unit requests', body: 'DND 645, LPO or SOA, with the quote attached.' },
      { title: 'FMC issues the FIN code', body: 'The request shows up in the FMC inbox.' },
      { title: 'DOA holder approves', body: 'EIA first, then Section 32.' },
      { title: 'Received and paid', body: 'Section 34 once the goods arrive.' },
    ],
    { x: M, y: 1.65, w: W - 2 * M, h: 2.05 },
  );
  shot(s, 'who-can-sign.png', M, 3.95, 4.65);
  const x = 5.75;
  text(s, 'Who can sign', x, 3.95, W - M - x, 0.4, { fontSize: 18, bold: true, color: C.navy });
  bullets(
    s,
    [
      'Pick the signature you need: EIA, Section 32 or Section 34.',
      'Enter the amount. Only people whose limit covers it are listed.',
      'Delegations that are about to expire are flagged.',
    ],
    x, 4.5, W - M - x, 2.3, { fontSize: 15, gap: 0.2 },
  );
}

// 6. Reconcile fuel
{
  const s = newSlide(
    'Fuel receipts are read and matched to the ARI invoice',
    'For the fuel card, unit members only upload ARI fuel receipts and statutory declarations. FMCs upload the monthly ARI activity sheet and invoice. The dashboard reads both and lines each receipt up against the activity sheet. ' +
      'The pack then moves through Section 34 to paid, and the screen shows where it stands.',
  );
  const h = shot(s, 'ari-upload.png', M, 1.78, 7.3);
  const x = 8.3;
  const w = W - M - x;
  const items = [
    { title: 'Upload', body: 'Units upload fuel receipts and stat decs (PDFs, scans or phone photos). FMCs upload the monthly ARI activity sheet and invoice.' },
    { title: 'Read and match', body: 'Each receipt is read and lined up against its invoice line.' },
    { title: 'Sign and pay', body: 'The pack moves to Section 34 and then to paid, with its status on screen.' },
  ];
  items.forEach((it, i) => {
    const y = 1.75 + i * 1.42;
    box(s, x, y, w, 1.27);
    s.addText(String(i + 1), { x: x + 0.2, y: y + 0.2, w: 0.42, h: 0.42, shape: pptx.ShapeType.ellipse, fill: { color: C.navy }, color: C.white, fontFace: FONT, fontSize: 14, bold: true, align: 'center', valign: 'middle', margin: 0 });
    text(s, it.title, x + 0.78, y + 0.17, w - 0.95, 0.36, { fontSize: 15, bold: true, color: C.navy });
    text(s, it.body, x + 0.78, y + 0.55, w - 0.95, 0.66, { fontSize: 12.5, color: C.text, lineSpacingMultiple: 1.08 });
  });
  void h;
}

// 7. How it reads a document
{
  const s = newSlide(
    'The app reads the document, and a person confirms it',
    'When someone uploads a quote, an invoice or a receipt, the app reads it for them. A digital PDF is read directly. A scan or a phone photo goes through OCR, ' +
      'which is software that turns a picture of text into text. The values are shown back to the user, who confirms or corrects them. Boxes the reader is unsure about are flagged.',
  );
  steps(
    s,
    [
      { title: 'Upload', body: 'A PDF, a scan or a phone photo of a quote, invoice, receipt or form.' },
      { title: 'Fast read', body: 'A digital PDF already contains its text, so it is read directly.' },
      { title: 'OCR if needed', body: 'A scan or photo is a picture. OCR turns it into text, in English and French.', fill: C.blueBg, line: '9DB8E6', accent: C.blue },
      { title: 'A person confirms', body: 'Vendor, total, tax and date are shown for review. Unsure boxes are flagged.', fill: C.greenBg, line: '9CC9AB', accent: C.green },
    ],
    { x: M, y: 1.75, w: W - 2 * M, h: 2.3 },
  );
  box(s, M, 4.45, W - 2 * M, 1.6, { fill: C.page, shadow: false });
  text(s, 'Recognises 11 document types', M + 0.3, 4.63, 5, 0.4, { fontSize: 16, bold: true, color: C.navy });
  text(
    s,
    'Quotes, invoices, receipts, fuel receipts, ARI activity sheets, ARI invoices, DND 645, GC 111, CF 942, statutory declarations and statements.',
    M + 0.3, 5.07, W - 2 * M - 0.6, 0.85, { fontSize: 14, color: C.text, lineSpacingMultiple: 1.12 },
  );
}

// 8. Where the data goes
{
  const s = newSlide(
    'No outside service ever sees a document',
    'This is the point that matters for security. Reading a document uses four Microsoft 365 services that we already have. The OCR engine is a file sitting in our own SharePoint library. ' +
      'There is no AI service, no third-party service, and the reading script cannot call out to the internet: Microsoft blocks that for scripts run this way. ' +
      'To be precise, this runs in Microsoft\'s cloud as part of Defence 365, not on a DND device, so it is not "offline". G6 should confirm how that sits with the accreditation boundary.',
  );
  // Boundary
  const bx = M, by = 1.72, bw = 8.55, bh = 3.95;
  s.addShape(pptx.ShapeType.roundRect, { x: bx, y: by, w: bw, h: bh, rectRadius: 0.12, fill: { color: C.page }, line: { color: C.navy, width: 2, dashType: 'dash' } });
  text(s, 'Defence 365 (DND\'s Microsoft 365)', bx + 0.3, by + 0.18, bw - 0.6, 0.38, { fontSize: 15, bold: true, color: C.navy });
  const svc = [
    { title: 'Power Apps', body: 'The dashboard' },
    { title: 'Power Automate', body: 'Passes the file along' },
    { title: 'Excel Online', body: 'Runs the reading script' },
  ];
  const sg = 0.5;
  const sw = (bw - 0.6 - sg * 2) / 3;
  svc.forEach((v, i) => {
    const x = bx + 0.3 + i * (sw + sg);
    box(s, x, by + 0.75, sw, 1.2);
    text(s, v.title, x + 0.15, by + 0.92, sw - 0.3, 0.38, { fontSize: 15, bold: true, color: C.navy, align: 'center' });
    text(s, v.body, x + 0.15, by + 1.32, sw - 0.3, 0.5, { fontSize: 12.5, color: C.text, align: 'center' });
    if (i < 2) arrow(s, x + sw + 0.07, by + 1.35, sg - 0.14);
  });
  box(s, bx + 0.3, by + 2.55, bw - 0.6, 1.1);
  text(s, 'SharePoint', bx + 0.5, by + 2.7, 2.2, 0.4, { fontSize: 15, bold: true, color: C.navy });
  text(s, 'Holds the lists, the uploaded documents and the OCR engine files.', bx + 0.5, by + 3.1, bw - 1.0, 0.45, { fontSize: 12.5, color: C.text });
  // up/down connectors between the service row and SharePoint
  [0, 1, 2].forEach((i) => {
    const x = bx + 0.3 + i * (sw + sg) + sw / 2;
    s.addShape(pptx.ShapeType.line, { x, y: by + 2.0, w: 0, h: 0.5, line: { color: C.muted, width: 1.5, beginArrowType: 'triangle', endArrowType: 'triangle' } });
  });
  // Not used
  const nx = 9.55;
  const nw = W - M - nx;
  text(s, 'Not used', nx, by, nw, 0.38, { fontSize: 15, bold: true, color: C.red });
  ['No AI service (AI Builder, Azure AI)', 'No third-party service', 'No calls out from the reading script'].forEach((t, i) => {
    const y = by + 0.5 + i * 1.17;
    box(s, nx, y, nw, 1.0, { fill: C.redBg, line: 'E7B4B7', shadow: false });
    text(s, '✕', nx + 0.18, y + 0.2, 0.4, 0.6, { fontSize: 22, bold: true, color: C.red, valign: 'middle' });
    text(s, t, nx + 0.62, y + 0.12, nw - 0.75, 0.76, { fontSize: 13.5, bold: true, color: C.text, valign: 'middle' });
  });
  text(
    s,
    'Runs in Microsoft\'s cloud as part of Defence 365, not on a DND device. G6 to confirm how this sits with the accreditation boundary.',
    M, 5.92, W - 2 * M, 0.7, { fontSize: 12.5, italic: true, color: C.muted },
  );
}

// 9. Status and ask
{
  const s = newSlide(
    'Where we are, and the decision we need',
    'The dashboard is built and running. Document reading, including scans, photos and handwritten digits on forms, went in on 24 November, and the automated tests pass. ' +
      'The decision we are asking for is approval to roll it out to more units. [Add which units and the target date before presenting.]',
  );
  const lw = 6.2;
  text(s, 'Where we are', M, 1.72, lw, 0.4, { fontSize: 18, bold: true, color: C.navy });
  const done = [
    'Built and running in Defence 365.',
    'Document reading covers PDFs, scans, phone photos and handwritten digits on forms (in place since 24 Nov 2026).',
    'All 56 automated tests of the document reader pass.',
  ];
  done.forEach((t, i) => {
    const y = 2.25 + i * 0.95;
    s.addText('✓', { x: M, y: y + 0.02, w: 0.4, h: 0.4, shape: pptx.ShapeType.ellipse, fill: { color: C.greenBg }, line: { color: '9CC9AB', width: 1 }, color: C.green, fontFace: FONT, fontSize: 14, bold: true, align: 'center', valign: 'middle', margin: 0 });
    text(s, t, M + 0.58, y, lw - 0.6, 0.85, { fontSize: 14.5, color: C.text, lineSpacingMultiple: 1.1 });
  });
  text(s, 'Next', M, 5.15, lw, 0.36, { fontSize: 15, bold: true, color: C.navy });
  bullets(s, ['G6 confirms the security boundary.', 'Onboard each new unit and assign its roles.', 'Keep improving the reader from user corrections.'], M, 5.55, lw, 1.3, { fontSize: 13, gap: 0.06 });

  const ax = 7.3;
  const aw = W - M - ax;
  s.addShape(pptx.ShapeType.roundRect, { x: ax, y: 1.72, w: aw, h: 4.75, rectRadius: 0.1, fill: { color: C.navy }, line: { color: C.navy, width: 0 }, shadow });
  text(s, 'THE ASK', ax + 0.4, 2.0, aw - 0.8, 0.35, { fontSize: 13, bold: true, color: C.gold, charSpacing: 2 });
  text(s, 'Approve rollout to more units', ax + 0.4, 2.45, aw - 0.8, 1.3, { fontSize: 30, bold: true, color: C.white, lineSpacingMultiple: 1.05 });
  s.addShape(pptx.ShapeType.line, { x: ax + 0.4, y: 4.1, w: aw - 0.8, h: 0, line: { color: '3A5878', width: 1 } });
  // TODO(presenter): replace the two bracketed lines with the real units and date.
  text(s, [{ text: 'Units:  ', options: { color: 'D5DEE9' } }, { text: '[add units]', options: { color: C.gold, italic: true } }], ax + 0.4, 4.35, aw - 0.8, 0.45, { fontSize: 18 });
  text(s, [{ text: 'Target date:  ', options: { color: 'D5DEE9' } }, { text: '[add date]', options: { color: C.gold, italic: true } }], ax + 0.4, 4.95, aw - 0.8, 0.45, { fontSize: 18 });
}

// ============================ BACKUP ============================
{
  const s = addSlide({ masterName: 'DARK' });
  s.addShape(pptx.ShapeType.rect, { x: M, y: 2.9, w: 0.9, h: 0.08, fill: { color: C.gold }, line: { color: C.gold, width: 0 } });
  text(s, 'Backup slides', M, 3.15, 9, 0.9, { fontSize: 38, bold: true, color: C.white });
  text(s, 'How the document reading works, and the evidence behind slide 8', M, 4.1, 9, 0.5, { fontSize: 18, color: 'D5DEE9' });
  s.addNotes('Backup slides for technical questions. Use them only if asked.');
}

// A1. Data flow
{
  const s = newSlide(
    'Backup: what happens when a file is uploaded',
    'This is the actual flow, read from its definition on 25 November 2026. The flow is called G4xG8 Read Quote. It first tries the fast read. ' +
      'Only if that reports that the file needs OCR does it fetch the four engine files from our SharePoint library and hand them to the OCR script as inputs. ' +
      'The flow uses three standard Microsoft 365 connectors and nothing else. Some steps are named "Send an HTTP request to SharePoint"; those only address our own SharePoint site.',
  );
  const lw = 7.75;
  const rows = [
    ['The app sends the file to the flow', 'Power Automate flow "G4xG8 Read Quote".'],
    ['The flow runs the fast-read script', 'Excel Online "Run script", on a worker workbook in our SharePoint site.'],
    ['If the result is "needs OCR", it fetches the engine', 'Four files from the SharePoint library /G4xG8Reader/: the engine and the English and French language data.'],
    ['The flow runs the OCR script', 'The engine files are passed in as inputs. At most 8 pages per call.'],
    ['The result goes back to the app', 'Progress and timing are written to two SharePoint lists.'],
  ];
  rows.forEach((r, i) => {
    const y = 1.72 + i * 1.0;
    box(s, M, y, lw, 0.88, { shadow: false });
    s.addText(String(i + 1), { x: M + 0.18, y: y + 0.22, w: 0.44, h: 0.44, shape: pptx.ShapeType.ellipse, fill: { color: i === 2 || i === 3 ? C.blue : C.navy }, color: C.white, fontFace: FONT, fontSize: 14, bold: true, align: 'center', valign: 'middle', margin: 0 });
    text(s, r[0], M + 0.8, y + 0.1, lw - 1.0, 0.34, { fontSize: 14.5, bold: true, color: C.navy });
    text(s, r[1], M + 0.8, y + 0.46, lw - 1.0, 0.38, { fontSize: 12, color: C.text });
  });
  const x = 8.7;
  const w = W - M - x;
  box(s, x, 1.72, w, 4.88, { fill: C.page, shadow: false });
  text(s, 'Connectors the flow uses', x + 0.25, 1.9, w - 0.5, 0.36, { fontSize: 15, bold: true, color: C.navy });
  bullets(s, ['Excel Online (Business)', 'SharePoint', 'OneDrive for Business'], x + 0.25, 2.4, w - 0.5, 1.25, { fontSize: 14, gap: 0.1 });
  text(s, 'All three are standard Microsoft 365 connectors. There is no external HTTP connector and no AI connector.', x + 0.25, 3.65, w - 0.5, 1.0, { fontSize: 12.5, color: C.text, lineSpacingMultiple: 1.1 });
  text(s, 'Steps named "Send an HTTP request to SharePoint" only address our own SharePoint site.', x + 0.25, 4.8, w - 0.5, 0.9, { fontSize: 12, italic: true, color: C.muted, lineSpacingMultiple: 1.1 });
  text(s, 'Source: flow definition, read 25 Nov 2026.', x + 0.25, 6.05, w - 0.5, 0.3, { fontSize: 10.5, color: C.muted });
}

// A2. Two-stage read
{
  const s = newSlide(
    'Backup: two ways to read, and OCR only when needed',
    'There are two scripts built from one codebase. The fast-read script handles digital PDFs and fillable forms and carries no OCR engine. ' +
      'The OCR script is used only for scans and photos. Its engine is Tesseract, a long-established open-source OCR engine, compiled to WebAssembly so it can run inside the script.',
  );
  const cw = (W - 2 * M - 0.5) / 2;
  const cols = [
    {
      title: 'Fast read',
      tag: 'Tried first, on every PDF',
      fill: C.white, line: C.border, accent: C.navy,
      items: ['For digital PDFs, which already contain their text.', 'Also reads fillable forms such as the DND 645.', 'Carries no OCR engine, so it is the quicker path.'],
    },
    {
      title: 'OCR read',
      tag: 'Only when the fast read reports "needs OCR"',
      fill: C.blueBg, line: '9DB8E6', accent: C.blue,
      items: ['For scans and phone photos, which are pictures of text.', 'Engine: Tesseract (open source), English and French.', 'The engine is about 3.7 MB of files kept in our SharePoint library.'],
    },
  ];
  cols.forEach((c, i) => {
    const x = M + i * (cw + 0.5);
    box(s, x, 1.75, cw, 4.0, { fill: c.fill, line: c.line });
    text(s, c.title, x + 0.35, 1.98, cw - 0.7, 0.5, { fontSize: 22, bold: true, color: c.accent });
    text(s, c.tag, x + 0.35, 2.52, cw - 0.7, 0.36, { fontSize: 13, italic: true, color: C.muted });
    bullets(s, c.items, x + 0.35, 3.15, cw - 0.7, 2.8, { fontSize: 15, gap: 0.22, dot: c.accent });
  });
  arrow(s, M + cw + 0.08, 3.75, 0.34);
  text(s, 'Both scripts are built from one codebase, so they read and understand documents the same way.', M, 5.95, W - 2 * M, 0.4, { fontSize: 12.5, italic: true, color: C.muted });
}

// A3. Scan pipeline
{
  const s = newSlide(
    'Backup: how a scan or photo becomes text',
    'A photo goes through six steps. The image is decoded and cleaned up. If one page holds several receipts, they are split apart. Printed form lines are removed and pen ink is separated out, ' +
      'because both confuse OCR. Tesseract then reads the text. Finally, any form box it was unsure about is read a second time with tighter rules, and a small digit recogniser handles handwritten numbers.',
  );
  const items = [
    { title: 'Decode the image', body: 'PNG, JPEG or a scanned fax page inside a PDF.' },
    { title: 'Clean it up', body: 'Turn uneven lighting and shadows into crisp black on white.' },
    { title: 'Split receipts', body: 'Several receipts photographed on one page are read separately.' },
    { title: 'Remove form lines', body: 'Printed boxes are erased and pen ink is separated out.' },
    { title: 'Read the text', body: 'Tesseract OCR, in English and French.', fill: C.blueBg, line: '9DB8E6', accent: C.blue },
    { title: 'Re-read weak boxes', body: 'A second pass on unsure form boxes, plus a recogniser for handwritten digits.' },
  ];
  steps(s, items.slice(0, 3), { x: M, y: 1.72, w: W - 2 * M, h: 2.1 });
  // numbered 4..6 on the second row
  const y2 = 4.15;
  const gap = 0.45;
  const bw = (W - 2 * M - gap * 2) / 3;
  items.slice(3).forEach((it, i) => {
    const bx = M + i * (bw + gap);
    box(s, bx, y2, bw, 2.1, { fill: it.fill ?? C.white, line: it.line ?? C.border });
    s.addText(String(i + 4), { x: bx + 0.22, y: y2 + 0.22, w: 0.42, h: 0.42, shape: pptx.ShapeType.ellipse, fill: { color: it.accent ?? C.navy }, color: C.white, fontFace: FONT, fontSize: 14, bold: true, align: 'center', valign: 'middle', margin: 0 });
    text(s, it.title, bx + 0.22, y2 + 0.78, bw - 0.4, 0.4, { fontSize: 16, bold: true, color: C.navy });
    text(s, it.body, bx + 0.22, y2 + 1.22, bw - 0.4, 0.8, { fontSize: 12.5, color: C.text, lineSpacingMultiple: 1.08 });
    if (i < 2) arrow(s, bx + bw + 0.06, y2 + 1.05, gap - 0.12);
  });
}

// A4. Understanding
{
  const s = newSlide(
    'Backup: four small models turn text into fields',
    'Reading the text is half the job. Four small models then work out what the document is and where the important values are. ' +
      'They are tiny, about 88 kilobytes in total, and they are built into the scripts. They hold numeric weights and a list of finance terms such as "invoice" and "fuel"; they contain no names and no document text. ' +
      'They were trained on our own machines, not by an outside service.',
  );
  const head = { bold: true, color: C.white, fill: { color: C.navy }, fontFace: FONT, fontSize: 13.5 };
  const cell = { color: C.text, fontFace: FONT, fontSize: 13.5 };
  const rows = [
    [{ text: 'Model', options: head }, { text: 'What it decides', options: head }, { text: 'Size', options: { ...head, align: 'right' } }],
    [{ text: 'Document classifier', options: { ...cell, bold: true } }, { text: 'Which of the 11 document types this is', options: cell }, { text: '63 KB', options: { ...cell, align: 'right' } }],
    [{ text: 'Field finder', options: { ...cell, bold: true } }, { text: 'Where the vendor, total, tax, document number and date are', options: cell }, { text: '6 KB', options: { ...cell, align: 'right' } }],
    [{ text: 'Line-item filter', options: { ...cell, bold: true } }, { text: 'Which rows are real line items, not headers, totals or footers', options: cell }, { text: '2 KB', options: { ...cell, align: 'right' } }],
    [{ text: 'Digit recogniser', options: { ...cell, bold: true } }, { text: 'Handwritten digits in form boxes', options: cell }, { text: '18 KB', options: { ...cell, align: 'right' } }],
  ];
  s.addTable(rows, { x: M, y: 1.75, w: 12.0, colW: [3.0, 7.6, 1.4], rowH: 0.56, border: { type: 'solid', color: C.border, pt: 1 }, valign: 'middle', margin: [0, 10, 0, 10] });
  const y = 4.85;
  const cw = (W - 2 * M - 0.5) / 2;
  box(s, M, y, cw, 1.5, { fill: C.page, shadow: false });
  text(s, 'Small enough to live inside the scripts', M + 0.3, y + 0.18, cw - 0.6, 0.36, { fontSize: 15, bold: true, color: C.navy });
  text(s, 'About 88 KB in total. No model server and no AI service is involved.', M + 0.3, y + 0.6, cw - 0.6, 0.8, { fontSize: 13, color: C.text, lineSpacingMultiple: 1.1 });
  box(s, M + cw + 0.5, y, cw, 1.5, { fill: C.page, shadow: false });
  text(s, 'Nothing personal inside them', M + cw + 0.8, y + 0.18, cw - 0.6, 0.36, { fontSize: 15, bold: true, color: C.navy });
  text(s, 'Numeric weights and a list of finance terms. No names and no document text.', M + cw + 0.8, y + 0.6, cw - 0.6, 0.8, { fontSize: 13, color: C.text, lineSpacingMultiple: 1.1 });
}

// A5. Evidence and limits
{
  const s = newSlide(
    'Backup: how we know, and what the limits are',
    'On the left is the evidence for the claim on slide 8. On the right are the honest limits. The most important one for wording: this runs in Microsoft\'s cloud, so it should not be described as offline. ' +
      'There is also a single-file version of the reader that is built to run in a browser with no network at all, for locked-down workstations; that claim still needs a network-monitored test.',
  );
  const cw = (W - 2 * M - 0.5) / 2;
  box(s, M, 1.72, cw, 4.65, { fill: C.greenBg, line: '9CC9AB', shadow: false });
  text(s, 'How we know', M + 0.3, 1.9, cw - 0.6, 0.4, { fontSize: 18, bold: true, color: C.green });
  bullets(
    s,
    [
      'Neither reading script contains a network call (checked by searching the source).',
      'Microsoft documents that scripts run from Power Automate cannot make external calls.',
      'The flow uses three standard Microsoft 365 connectors and no others.',
      'Each deployment is checked byte for byte against the source build (SHA-256). Last checked 25 Nov 2026.',
      'All 56 automated tests of the reader pass.',
    ],
    M + 0.3, 2.45, cw - 0.6, 4.1, { fontSize: 13.5, gap: 0.16, dot: C.green },
  );
  const x = M + cw + 0.5;
  box(s, x, 1.72, cw, 4.65, { fill: C.amberBg, line: 'E5C98A', shadow: false });
  text(s, 'Limits', x + 0.3, 1.9, cw - 0.6, 0.4, { fontSize: 18, bold: true, color: C.amber });
  bullets(
    s,
    [
      'It runs in Microsoft\'s cloud as part of Defence 365, not on a DND device. It is not "offline".',
      'Low-confidence handwriting is flagged for a person to check.',
      'Each read has a time limit, and a scan is capped at 8 pages per call.',
      'Read values are shown to the user to confirm or correct.',
      'A single-file version built to run with no network exists; that claim is not yet tested.',
    ],
    x + 0.3, 2.45, cw - 0.6, 4.1, { fontSize: 13.5, gap: 0.16, dot: C.amber },
  );
}

await pptx.writeFile({ fileName: OUT });
console.log(`Wrote ${OUT}${ONLY ? ` (slide ${ONLY} of ${slideNo} only)` : ` (${slideNo} slides)`}`);
