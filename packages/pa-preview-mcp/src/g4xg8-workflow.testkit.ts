import { fileURLToPath } from 'node:url';
import { loadPowerAppsProject } from './yaml-loader';
import { PowerFxRuntime } from './powerfx/runtime';

export type Row = Record<string, unknown>;
export const BILLS = 'G4xG8 ARI Bills';
export const RECEIPTS = 'G4xG8 ARI Receipts';
export const LINES = 'G4xG8 ARI Lines';
export const FIN = 'G4xG8 Fin Code Requests';
export const HISTORY = 'G4xG8 Request History';
export const DOCUMENTS = 'G4xG8 Request Documents';
export const person = { Email: 'reviewer@example.invalid', FullName: 'Test Reviewer', Image: '' };
const unit = { 'Unit Key': 'TEST-UNIT', ShortName: 'Test Unit', Active: true, SortOrder: 1, UIC: '0001' };
const key = unit['Unit Key'];
const appRoot = process.env.G4XG8_APP_ROOT ??
  fileURLToPath(new URL('../../../powerapps/G4xG8-Unit-Dashboard/Src/', import.meta.url));
const { project } = loadPowerAppsProject(appRoot);
export const ariScreens = project.screens.map(s => s.name).filter(name => /^scrari/i.test(name)).sort();
export const uploadScreen = 'scrARIGuidedCalendar';
export const deskScreen = 'scrARIDesk';
export const monthOf = (m: number) => '2026-' + String(m).padStart(2, '0');

export function bill(m: number, status = 'Open', test = true): Row {
  return {
    ID: 9000 + m, UnitKey: key, Unit: unit.ShortName, IsTest: test, BillMonth: monthOf(m),
    Status: status, Lines: 1, SheetDocId: 500 + m, SheetFile: 'SHEET-sample.pdf',
    InvoiceDocId: 600 + m, InvoiceFile: 'INVOICE-' + m + '.pdf', InvoiceNo: 'INV-' + m,
    InvoiceTotal: 66, GrossTotal: 66, BilledTotal: 66,
    Folder: 'ARI-' + unit.UIC + '-' + monthOf(m) + (test ? '-test' : ''),
    PaidDocNo: status === 'Paid' ? 'PAID-REF' : null,
    S34At: status === 'Open' ? null : new Date(2026, m - 1, 20),
  };
}

export function line(m: number, linked = false): Row {
  return {
    ID: 9100 + m, BillId: 9000 + m, IsTest: true, RowNo: 1, RowY: 10120,
    TransDate: monthOf(m) + '-18', TransNo: '12345', Litres: 40, Gross: 66, Billed: 66,
    CardLast4: '0421', Location: 'Sample', Status: linked ? 'Matched' : 'Missing',
    ReceiptId: linked ? 900 + m : 0, ReceiptNo: linked ? 1 : 0,
    ConfirmedByEmail: linked ? 'fmc@example.invalid' : null,
  };
}

export function receipt(m: number, linked = false, signed = false): Row {
  return {
    ID: 900 + m, DocId: 900 + m, UnitKey: key, IsTest: true, BillMonth: monthOf(m),
    FileName: 'sample-' + m + '.pdf', PageNo: 1, Pages: 1, Kind: 'Receipt',
    Status: linked ? 'Matched' : 'Waiting', BillId: linked ? 9000 + m : 0, ReceiptNo: linked ? 1 : 0,
    RDate: monthOf(m) + '-18', RTotal: 66, RLitres: 40, RTrans: '12345', RCard: '0421',
    RStation: 'Sample', ReadText: 'Example fuel receipt', ReadWords: 24,
    GSRRankName: signed ? 'Test Receiver' : '', GSRDate: signed ? monthOf(m) + '-18' : '',
    GSRByEmail: signed ? 'receiver@example.invalid' : '',
  };
}

export function sheet(m: number): Row[] {
  const name = 'activity.pdf';
  const raw = { ok: true, month: monthOf(m), subdiv: unit.UIC, count: 1, gross: 66, billed: 66,
    pagesMap: [{ name, p: 1, pg: 1, turn: 0 }],
    rows: [{ n: 1, date: monthOf(m) + '-18', gross: 66, billed: 66, y2: 120, page: 1 }] };
  return [{ Name: name, Kind: 'sheet', Raw: JSON.stringify(raw) }, { Name: name, Kind: 'part', Data: 'sample' }];
}

export function invoice(m: number, number = 'INV-' + m): Row {
  return { Name: number + '.pdf', Kind: 'invoice', Data: 'sample',
    Raw: JSON.stringify({ ok: true, month: monthOf(m), subdiv: unit.UIC, invoiceNo: number, total: 66 }) };
}

// The preview runtime represents a dynamic JSON array as a Power Fx Value column.
function dynamic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(v => ({ Value: dynamic(v) }));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dynamic(v)]));
  }
  return value;
}

interface Scenario {
  month?: number;
  role?: 'fmc' | 'unit';
  test?: boolean;
  bills?: Row[];
  receipts?: Row[];
  lines?: Row[];
  requests?: Row[];
}

export function openDesk({ month = 12, role = 'fmc', test = true, bills = [bill(month, 'Open', test)],
  lines = [line(month)], receipts = [], requests = [] }: Scenario = {}) {
  const rt = new PowerFxRuntime();
  rt.user = { ...person };
  rt.loadScreens(project.screens);
  rt.loadDataSources({
    [BILLS]: bills, [RECEIPTS]: receipts, [LINES]: lines, [FIN]: requests, [HISTORY]: [], [DOCUMENTS]: [],
    'G4xG8 Job Progress': [], 'G4xG8 Document Lines': [], 'G4xG8 Units': [unit], 'G4xG8 People': [],
    'G4xG8 Settings': [{ Key: 'TestMode', Value: String(test) }, { Key: 'Ari', Value: 'on' }],
    'G4xG8 Role Assignments': [{ PersonEmail: person.Email, Role: role === 'fmc' ? 'FMC' : 'Unit personnel',
      UnitKey: key, Active: true, IsTest: false }],
  });
  const data = (name: string) => rt.dataSources.get(name)!;
  const col = (name: string) => rt.collections.get(name) ?? [];
  const put = (name: string, rows: Row[]) => { rt.collections.set(name, rows); rt.invalidateCache(); };
  const set = (state: Row) => { for (const [k, v] of Object.entries(state)) rt.vars.set(k, v); rt.invalidateCache(); };
  const fx = (name: string, property = 'OnSelect', thisItem?: Row) => {
    const self = rt.controlNodes.get(name);
    // The optimized source calls named formulas directly. Studio exports also
    // expose them as hidden buttons, whose handlers take precedence when present.
    const callbacks: Record<string, string> = {
      hxAYReload_1: '=AriReload(true)',
      hxAYMatch_1: '=AriMatchCurrent()',
      hxAYRenum_1: '=AriRenumber()',
    };
    const formula = self?.properties[property] ??
      project.screens.find(screen => screen.name === name)?.properties[property] ??
      (!self && property === 'OnSelect' ? callbacks[name] : undefined);
    if (!formula) throw Error('Missing control formula ' + name + '.' + property);
    return rt.evalFormula(formula, { self, thisItem }, name + '.' + property);
  };
  const field = (name: string, value: string) => rt.setControlValue(name, value);
  const html = (name: string) => String(fx(name, 'HtmlText')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const errors: string[] = [];
  const files: { name: string; meta: Row }[] = [];
  const matches: { rows: Row[]; pages: Row[]; contentBytes: unknown }[] = [];
  const mail: unknown[][] = [];
  const downloads: number[] = [];
  const flow = {
    read: (_name: string): Row => ({ pages: 1, read: [{ kind: 'Receipt', page: 1, vdate: monthOf(month) + '-18', vtotal: 66 }] }),
    match: (_rows: Row[], _pages: Row[]): Row => ({ ok: true, rows: [] }),
    save: (_name: string): string => String(7000 + files.length),
  };
  // Intercept only connector boundaries and scalar functions absent in the preview.
  // All conditions, control handlers, mutations and history are the app's own formulas.
  const evaluate = rt.evalExpr.bind(rt);
  rt.evalExpr = (expr, scope) => {
    if (expr.type !== 'call') return evaluate(expr, scope);
    const { callee, args } = expr;
    const arg = (i: number) => rt.evalExpr(args[i], scope);
    if (callee.type === 'ident') {
      switch (callee.name.toLowerCase()) {
        case 'parsejson': return dynamic(JSON.parse(String(arg(0))));
        case 'json': return JSON.stringify(arg(0));
        case 'boolean': return Boolean(arg(0));
        case 'today': return new Date(2026, 11, 23);
        case 'now': return new Date(2026, 11, 23, 12);
      }
    }
    if (callee.type !== 'member' || callee.object.type !== 'ident') return evaluate(expr, scope);
    const fn = callee.object.name + '.' + callee.property;
    if (fn === 'G4xG8ReadQuote.Run') {
      const { name, contentBytes } = (arg(0) as { file: { name: string; contentBytes: unknown } }).file;
      if (!name.startsWith('ARI-M~')) return { result: JSON.stringify(flow.read(name)) };
      const { pages, rows } = JSON.parse(name.slice(6));
      matches.push({ pages, rows, contentBytes });
      return { result: JSON.stringify(flow.match(rows, pages)) };
    }
    if (fn === 'G4xG8UploadRequestDocument.Run' || fn === 'G4xG8StampInvoice.Run') {
      const name = String(arg(1));
      const meta = JSON.parse(String(arg(fn === 'G4xG8StampInvoice.Run' ? 3 : 2)));
      files.push({ name, meta });
      const itemid = flow.save(name);
      if (Number(itemid) > 0) data(DOCUMENTS).push({ ...meta, ID: Number(itemid), 'File name with extension': name });
      return { itemid };
    }
    if (fn === 'G4xG8GetRequestDocument.Run') {
      downloads.push(Number(arg(0)));
      return { content: 'AA==' };
    }
    if (fn === 'Office365Outlook.SendEmailV2') { mail.push(args.map((_, i) => arg(i))); return true; }
    errors.push('Unexpected connector ' + fn);
    throw Error(errors.at(-1));
  };
  rt.loadAppFormulas(project.app.formulas);
  rt.runOnStart(project.app.onStart);
  rt.activeScreen = deskScreen;
  set({ varAriUnit: key, varAriBill: 9000 + month, varAriUpMonth: monthOf(month), varAriView: role,
    varTstPreset: role, varTstUnit: key });
  fx(deskScreen, 'OnVisible');
  const openUpload = () => {
    rt.evalAction('=NavGo("ariup")', {}, 'ARI upload navigation');
    if (rt.activeScreen !== uploadScreen) throw Error('ARI upload opened ' + rt.activeScreen);
    fx(uploadScreen, 'OnVisible');
  };
  const make = (docs: Row[]) => {
    openUpload();
    fx('agcMonthly');
    // Reproduce the timer's completed OCR batch before invoking the real import action.
    set({ varAriDropMonth: rt.vars.get('varAriUpMonth'), varAriDropUnit: rt.vars.get('varAriUnit'),
      varAriDropTest: rt.evalNamedFormula('tstOn') });
    put('colAriLoad', docs);
    put('colAriQ', docs.filter(d => d.Kind !== 'sheet').map((d, i) => ({ I: i + 1, Name: d.Name, St: 'done', Z: 'S' })));
    fx('agcMake');
  };
  const stage = (names: string[], monthly = false) => {
    openUpload();
    if (monthly) fx('agcMonthly');
    const files = names.map(DisplayName => ({ DisplayName, Value: 'data:application/pdf;base64,JVBERi0xLjcK' }));
    set({ agcUp: { Attachments: monthly ? [] : files }, agcUpS: { Attachments: monthly ? files : [] } });
    for (let i = 0; i < names.length + 3; i++) fx('agcTimer', 'OnTimerEnd');
  };
  // A native text input receives its Default again after Reset. Headless formula tests
  // have no rendered inputs, so supply exactly the values from those control formulas.
  const reviewInputs = () => {
    for (const suffix of ['Month', 'Date', 'Total', 'Litres', 'Tax', 'Station', 'Card', 'Trans']) {
      const name = 'agcRev' + suffix;
      field(name, String(fx(name, 'Default') ?? ''));
    }
  };
  const reviewAll = () => {
    for (let i = 0; i < col('colAriStage').length && rt.evalNamedFormula('ariReviewing'); i++) {
      reviewInputs();
      if (fx('agcRevNext', 'DisplayMode') !== 'Edit') {
        throw Error('Review blocked on item ' + (i + 1) + ' · ' + rt.evalNamedFormula('ariReviewIssue'));
      }
      fx('agcRevNext');
    }
  };
  const drop = (names: string[], monthly = false) => {
    stage(names, monthly);
    if (!monthly) reviewAll();
  };
  return { rt, data, col, put, set, field, fx, html, flow, files, matches, mail, downloads,
    openUpload, make, stage, reviewInputs, reviewAll, drop, errors };
}
