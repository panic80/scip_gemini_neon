import { afterEach, describe, expect, it } from 'vitest';
import {
  BILLS, DOCUMENTS, LINES, RECEIPTS, bill, invoice, line, openDesk, person, receipt, sheet, type Row,
} from './g4xg8-workflow.testkit';

const sessions: ReturnType<typeof openDesk>[] = [];
type Session = ReturnType<typeof openDesk>;

function open(options: Parameters<typeof openDesk>[0] = {}) {
  const w = openDesk(options);
  sessions.push(w);
  return w;
}

function home(w: Session) {
  w.rt.activeScreen = 'scrWelcome';
  w.fx('scrWelcome', 'OnVisible');
  return w.rt.evalNamedFormula('wlAriBF') as Row[];
}

afterEach(() => {
  for (const w of sessions.splice(0)) {
    expect(w.rt.diagnostics).toEqual([]);
    expect(w.errors).toEqual([]);
    expect(w.mail).toEqual([]);
  }
});

function signForm(w: Session) {
  w.fx('hxAYGo_1');
  for (const part of ['FcCC', 'FcFC', 'FcFund', 'FcGL', 'FcIO', 'FcComm', 'FcLn', 'Vendor', 'Doa']) {
    w.field('hxAY' + part + '_1', '1234');
  }
}

describe('ARI invoice and evidence lifecycles', () => {
  it('records an invoice before the sheet and keeps the payment intact through reconciliation', () => {
    const w = open({ bills: [], lines: [] });
    w.make([invoice(12)]);
    w.rt.activeScreen = 'scrARIDesk';
    w.fx('scrARIDesk', 'OnVisible');
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Disabled');
    expect(w.fx('hxAYGo_1', 'Visible')).toBe(true);
    signForm(w);
    expect(w.fx('hxAYReview_1', 'Visible')).toBe(true);
    w.fx('hxAYTimer_1', 'OnTimerEnd');
    expect(w.downloads).toEqual([7001]);
    expect(w.fx('hxAYS34_1', 'DisplayMode')).toBe('Edit');
    w.fx('hxAYS34_1');
    expect(w.data(BILLS)[0].Status).toBe('Section 34 signed');
    w.field('hxAYPaidDoc_1', 'REF-11');
    w.fx('hxAYPaid_1');
    const paid = { ID: w.data(BILLS)[0].ID, Status: 'Paid', PaidDocNo: 'REF-11', InvoiceDocId: 7001,
      S34At: w.data(BILLS)[0].S34At, PaidAt: w.data(BILLS)[0].PaidAt };
    expect(w.data(BILLS)).toMatchObject([paid]);
    expect(home(w)).toMatchObject([{ ItemId: paid.ID, MyTurn: true }]);
    w.make(sheet(12));
    expect(w.data(BILLS)).toMatchObject([{ ...paid, Lines: 1, SheetDocId: 7003 }]);
    expect(w.data(LINES)).toMatchObject([{ Status: 'Missing', BillId: paid.ID }]);
    w.make(sheet(12));
    expect(w.data(LINES)).toHaveLength(1);
    expect(w.files).toHaveLength(3);
    expect(home(w)).toHaveLength(1);
    w.data(RECEIPTS).push(receipt(12));
    w.rt.activeScreen = 'scrARIDesk';
    w.fx('scrARIDesk', 'OnVisible');
    w.set({ varAriLine: w.data(LINES)[0].ID });
    w.fx('hxAYPickUse_1', 'OnSelect', w.col('colAriRec')[0]);
    expect(w.data(LINES)[0].Status).toBe('Matched');
    expect(w.data(BILLS)).toMatchObject([paid]);
    expect(home(w)).toHaveLength(1);
    const u = open({ role: 'unit', bills: structuredClone(w.data(BILLS)), lines: structuredClone(w.data(LINES)),
      receipts: structuredClone(w.data(RECEIPTS)) });
    u.set({ varAriLine: u.data(LINES)[0].ID });
    u.field('hxAYGsrName_1', 'Test Receiver');
    u.field('hxAYGsrDate_1', '2026-12-20');
    u.fx('hxAYGsrSave_1');
    expect(u.data(RECEIPTS)[0].GSRDate).toBe('2026-12-20');
    expect(u.data(BILLS)).toMatchObject([paid]);
    expect(home(u)).toEqual([]);
  });

  it.each(['Check', 'Matched', 'Declaration'])('keeps outstanding %s separate from invoice approval', state => {
    const w = open({
      lines: [{ ...line(12, true), Status: state }],
      receipts: [{ ...receipt(12, true), Kind: state === 'Declaration' ? 'Declaration' : 'Receipt',
        Status: state === 'Check' ? 'Check' : 'Matched' }],
    });
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe(state === 'Declaration' ? 'Edit' : 'Disabled');
    signForm(w);
    w.fx('hxAYS34_1');
    expect(w.data(BILLS)[0].Status).toBe('Section 34 signed');
    expect(w.data(LINES)[0].Status).toBe(state);
    expect(w.data(RECEIPTS)[0].GSRDate).toBeFalsy();
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(false);
  });

  it.each(['before', 'during'])('rechecks the invoice %s signing', when => {
    const w = open();
    signForm(w);
    const replace = () => { w.data(BILLS)[0] = { ...bill(12), InvoiceDocId: 123 } };
    if (when === 'before') replace();
    else w.flow.save = () => { replace(); return '7010'; };
    w.fx('hxAYS34_1');
    expect(w.data(BILLS)[0].Status).toBe('Open');
    expect(w.files).toHaveLength(when === 'before' ? 0 : 1);
  });

  it('refuses direct signing as the unit and blocks stale monthly documents after payment', () => {
    const w = open({ role: 'unit' });
    signForm(w);
    w.fx('hxAYS34_1');
    expect(w.files).toEqual([]);
    const f = open({ bills: [{ ...bill(12, 'Paid'), SheetDocId: 0, Lines: 0 }], lines: [] });
    f.make([invoice(12), ...sheet(12)]);
    expect(f.files).toEqual([]);
    expect(f.data(LINES)).toEqual([]);
    expect(f.data(BILLS)[0].Status).toBe('Paid');
  });

  it('requires a unit action for a matched receipt even with a name at upload', () => {
    const w = open({ role: 'unit', bills: [bill(12, 'Paid')],
      lines: [line(12, true)],
      receipts: [{ ...receipt(12, true), GSRRankName: 'Prefilled name' }] });
    w.fx('hxAYRenum_1');
    w.set({ varAriLine: 9112 });
    expect(w.data(RECEIPTS)[0].GSRDate).toBeFalsy();
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(true);
    expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 1');
    w.field('hxAYGsrName_1', 'Confirmed receiver');
    w.field('hxAYGsrDate_1', '2026-12-20');
    w.fx('hxAYGsrSave_1');
    expect(w.data(RECEIPTS)[0]).toMatchObject({ GSRByEmail: person.Email, GSRDate: '2026-12-20' });
    expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 0');
  });
});


function openFromHome(w: Session, key: string) {
  w.set({ varWLSelItem: key, varWLSideTab: 'upcoming' });
  expect(w.rt.evalNamedFormula('wlSelRec')).toMatchObject({ Key: key });
  w.fx('hxWLFootOpen');
  w.fx(w.rt.activeScreen, 'OnVisible');
}

describe('ARI role queues and deep links', () => {
  it.each(['Open', 'Section 34 signed', 'Paid'])('opens the exact line in the unit GSR queue for %s', status => {
    const w = open({ role: 'unit', bills: [bill(11, status), bill(12)],
      receipts: [receipt(11, true)], lines: [line(11, true), line(12)] });
    expect(home(w)).toMatchObject([
      { ItemId: 9011, Court: 'Unit', MyTurn: true, NavTab: 'gsr' },
      { ItemId: 9012, Court: 'Unit', MyTurn: true, NavTab: 'receipt' },
    ]);
    expect(w.fx('hxWLKAri', 'Visible')).toBe(true);
    expect(w.rt.evalNamedFormula('wlUrgentCount')).toBe(1);
    w.fx('hxWLMyTurnBtn');
    w.fx('hxWLKAri');
    openFromHome(w, 'bf-ari-9011');
    expect(w.rt.activeScreen).toBe('scrARIDesk');
    expect(w.rt.vars.get('varAriUpMonth')).toBe('2026-11');
    expect(w.rt.vars.get('varAriLine')).toBe(9111);
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(true);
    expect(w.fx('hxAYS34_1', 'DisplayMode')).toBe('Disabled');
  });

  it('distinguishes a missing receipt from a proposed match and sends the unit to its chosen month', () => {
    const w = open({ role: 'unit', bills: [bill(11, 'Paid'), bill(12)],
      lines: [line(11), { ...line(12, true), Status: 'Check' }], receipts: [receipt(12, true)] });
    expect(home(w)).toMatchObject([{ ItemId: 9011, NavTab: 'receipt', MyTurn: true }]);
    openFromHome(w, 'bf-ari-9011');
    expect(w.rt.activeScreen).toBe('scrARIGuidedCalendar');
    expect(w.rt.vars.get('varAriUpMonth')).toBe('2026-11');
    expect(w.rt.evalNamedFormula('ariReceiptTray')).toBe(true);
    expect(w.rt.evalNamedFormula('ariMonthlyTray')).toBe(false);
  });

  it('keeps waiting for unit confirmation out of FMC Needs me, while keeping the paid follow-up visible', () => {
    const w = open({ bills: [bill(11, 'Paid'), bill(12)], lines: [line(11, true), line(12)], receipts: [receipt(11, true)] });
    expect(home(w)).toMatchObject([
      { ItemId: 9011, MyTurn: false, Court: 'Unit', NavTab: 'gsr' },
      { ItemId: 9012, MyTurn: true, Court: 'FMC', NavTab: 'match' },
    ]);
    w.fx('hxWLMyTurnBtn');
    expect(w.rt.evalNamedFormula('wlAllBF')).toMatchObject([{ ItemId: 9012 }]);
    expect(w.rt.evalNamedFormula('wlAriMyCount')).toBe(1);
    expect(w.rt.evalNamedFormula('wlUrgentCount')).toBe(0);
    openFromHome(w, 'bf-ari-9012');
    expect(w.rt.vars.get('varAriLine')).toBe(9112);
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(false);
  });

  it('opens a missing activity sheet in FMC monthly intake, then preserves the bill when navigating back', () => {
    const w = open({ bills: [{ ...bill(11, 'Paid'), SheetDocId: 0, Lines: 0 }], lines: [] });
    expect(home(w)).toMatchObject([{ NavTab: 'sheet', MyTurn: true, StepText: 'Paid · FMC · upload activity sheet' }]);
    const task = (w.rt.evalNamedFormula('wlAriBF') as Row[])[0];
    expect(w.fx('hxWLSideCardHit', 'Tooltip', task)).toContain('Paid · FMC · upload activity sheet');
    const markup = String(w.fx('hxWLSideCardHtml', 'HtmlText', task));
    expect(markup).toContain('Paid · FMC · upload activity sheet</div>');
    expect(markup).toContain('Your turn');
    openFromHome(w, 'bf-ari-9011');
    expect(w.rt.activeScreen).toBe('scrARIGuidedCalendar');
    expect(w.rt.evalNamedFormula('ariMonthlyTray')).toBe(true);
    expect(w.rt.vars.get('varAriBill')).toBe(9011);
  });

  it('excludes other unit and live bills from the unit fixture, and clears follow-up when access ends', () => {
    const w = open({ role: 'unit', bills: [bill(12), { ...bill(11), UnitKey: 'OTHER' }, bill(10, 'Paid', false)] });
    expect(home(w)).toMatchObject([{ ItemId: 9012 }]);
    expect(w.col('colWLAri')).toHaveLength(1);
    w.put('colSettings', [...w.col('colSettings'), { Key: 'AriUpload', Value: 'off' }]);
    expect(home(w)).toEqual([]);
    expect(w.col('colWLAriWork')).toEqual([]);
    expect(w.fx('hxWLKAri', 'Visible')).toBe(false);
  });
});

describe('FIN request invoice ownership', () => {
  function request(role: 'unit' | 'fmc', states: string[], enabled = true) {
    const w = open({ role, bills: [], lines: [], requests: [
      { ID: 25, Status: 'Invoiced', 'Unit Key': 'TEST-UNIT', 'Request ID': 'FIN-25', IsTest: true,
        'Requested By Email': role === 'unit' ? person.Email : 'requester@example.invalid',
        'FMC Email': role === 'fmc' ? person.Email : 'fmc@example.invalid' },
    ] });
    if (enabled) w.put('colSettings', [...w.col('colSettings'), { Key: 'AfterDOA', Value: 'on' }]);
    w.data(DOCUMENTS).push(...states.map((InvoiceStatus, i) => ({
      ID: 71 + i, InvoiceStatus, RequestItemId: 25, DocType: 'Invoice', IsTest: true,
    })));
    home(w);
    return w;
  }

  it('shows requester GSR in My inbox and selects the right document when another is already stamped', () => {
    const w = request('unit', ['Stamped', 'Invoice in']);
    expect(w.rt.evalNamedFormula('fcrReqInboxCount')).toBe(1);
    expect(w.rt.evalNamedFormula('wlFcrBF')).toMatchObject([{ Court: 'Unit', MyTurn: true, NavTab: 'myinbox' }]);
    openFromHome(w, 'bf-fcr-25');
    expect(w.rt.activeScreen).toBe('scrFinRequests');
    expect(w.rt.evalNamedFormula('fcrTab')).toBe('myinbox');
    expect(w.fx('hxFRInvId', 'Text')).toBe('72');
    expect(w.fx('hxFRInvSt', 'Text')).toBe('Invoice in');
    w.rt.evalAction('=MoveInvoice(72,"GSR","Test Receiver","2026-12-19")', {}, 'GSR');
    expect(w.data(DOCUMENTS)[1].InvoiceStatus).toBe('GSR done');
    expect(w.rt.evalNamedFormula('fcrReqInboxCount')).toBe(0);
    home(w);
    expect(w.rt.evalNamedFormula('wlFcrBF')).toMatchObject([{ Court: 'FMC', MyTurn: false }]);
  });

  it('keeps GSR-only invoices out of the FMC work count and prioritizes an actionable invoice', () => {
    const w = request('fmc', ['Invoice in']);
    expect(w.rt.evalNamedFormula('fcrInboxOpenCount')).toBe(0);
    expect(w.rt.evalNamedFormula('wlFcrBF')).toMatchObject([{ Court: 'Unit', MyTurn: false }]);
    w.data(DOCUMENTS).push({ ...w.data(DOCUMENTS)[0], ID: 72, InvoiceStatus: 'S34 signed' });
    home(w);
    expect(w.rt.evalNamedFormula('fcrInboxOpenCount')).toBe(1);
    expect(w.rt.evalNamedFormula('wlFcrBF')).toMatchObject([{ Court: 'FMC', MyTurn: true, NavTab: 'inbox' }]);
    openFromHome(w, 'bf-fcr-25');
    expect(w.fx('hxFRInvId', 'Text')).toBe('72');
    expect(w.fx('hxFRInvSt', 'Text')).toBe('S34 signed');
  });

  it.each([
    ['GSR done', 'FMC · prepare Section 34'],
    ['Stamped', 'FMC · upload signed invoice'],
    ['S34 signed', 'FMC · record payment'],
  ])('uses the selected %s invoice for the dashboard action', (state, step) => {
    const w = request('fmc', ['Invoice in', state]);
    expect(w.rt.evalNamedFormula('fcrFinanceRequests')).toMatchObject([{ FinanceDoc: 72, FinanceStatus: state }]);
    expect(w.rt.evalNamedFormula('wlFcrBF')).toMatchObject([{ StepText: step, MyTurn: true }]);
  });

  it('does not offer disabled, uncommitted or out-of-mode invoice work', () => {
    for (const w of [request('unit', ['Invoice in'], false), request('unit', ['Batch #not-posted', 'Upload pending', 'Paid'])]) {
      w.data(DOCUMENTS).push({ ...w.data(DOCUMENTS)[0], ID: 75, InvoiceStatus: 'Invoice in', IsTest: false });
      home(w);
      expect(w.rt.evalNamedFormula('fcrReqInboxCount')).toBe(0);
      expect(w.rt.evalNamedFormula('wlFcrBF')).toEqual([]);
    }
  });
});

describe('statutory declarations replace receipts without a GSR', () => {
  it.each(['unit', 'fmc'] as const)('clears %s follow-up only after the declaration is matched', role => {
    const w = open({ role, bills: [bill(12, 'Paid')], lines: [line(12)],
      receipts: [{ ...receipt(12), Kind: 'Declaration' }] });
    expect(home(w)).toMatchObject([{ NavTab: role === 'unit' ? 'receipt' : 'match' }]);
    w.data(LINES)[0] = { ...line(12, true), Status: 'Check' };
    w.data(RECEIPTS)[0] = { ...receipt(12, true), Kind: 'Declaration', Status: 'Check' };
    expect(home(w)).toHaveLength(role === 'unit' ? 0 : 1);
    expect(w.rt.evalFormula('=AriHasOutstanding(9012)')).toBe(true);
    w.data(LINES)[0].Status = 'Declaration';
    w.data(RECEIPTS)[0].Status = 'Matched';
    expect(home(w)).toEqual([]);
    w.rt.activeScreen = 'scrARIDesk';
    w.fx('scrARIDesk', 'OnVisible');
    w.set({ varAriLine: 9112 });
    expect(w.rt.evalFormula('=AriHasOutstanding(9012)')).toBe(false);
    expect(w.rt.evalNamedFormula('ariGsrPending')).toEqual([]);
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(false);
    expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 0');
    w.field('hxAYGsrName_1', 'Stale name');
    w.field('hxAYGsrDate_1', '2026-12-20');
    w.fx('hxAYGsrSave_1');
    expect(w.data(RECEIPTS)[0].GSRDate).toBeFalsy();
    expect(w.fx('hxAYRemind_1', 'DisplayMode')).toBe('Disabled');
  });

  it('never accepts a declaration label with a missing document as completed evidence', () => {
    const w = open({ bills: [bill(12, 'Paid')], lines: [{ ...line(12, true), Status: 'Declaration' }] });
    expect(home(w)).toMatchObject([{ Court: 'FMC', MyTurn: true, NavTab: 'check' }]);
    expect(w.rt.evalFormula('=AriHasOutstanding(9012)')).toBe(true);
  });
});

describe('invoice-first closeout', () => {
  it.each(['Section 34 signed', 'Paid'])('numbers a reconciled %s month only once and retains its invoice', status => {
    const b = { ...bill(12, status), S34ByEmail: 'signed@example.invalid', S34DoaNo: '882',
      PaidAt: status === 'Paid' ? new Date(2026, 11, 20) : null };
    const w = open({ bills: [b], lines: [line(12, true)], receipts: [receipt(12, true, true)] });
    expect(w.fx('hxAYLock_1', 'Visible')).toBe(true);
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Edit');
    w.fx('hxAYLock_1');
    expect(w.data(BILLS)[0]).toMatchObject({ ...b, PackDocId: 7001 });
    expect(w.files).toHaveLength(2);
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Disabled');
    w.fx('hxAYLock_1');
    expect(w.files).toHaveLength(2);
    expect(w.data(BILLS)[0]).toMatchObject({ ...b, PackDocId: 7001 });
  });

  it('does not overwrite an existing pack or a change that arrives during numbering', () => {
    const w = open({ bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [receipt(12, true, true)] });
    w.flow.save = () => {
      w.data(BILLS)[0] = { ...w.data(BILLS)[0], PackDocId: 501 };
      return String(7880 + w.files.length);
    };
    w.fx('hxAYLock_1');
    expect(w.data(BILLS)[0]).toMatchObject({ PackDocId: 501, Status: 'Paid', PaidDocNo: 'PAID-REF' });
    expect(w.rt.notifications.some(n => n.type === 'error')).toBe(true);
  });

  it('shows an upload action in place of a nonexistent numbered sheet', () => {
    const w = open({ bills: [{ ...bill(12, 'Paid'), SheetDocId: 0, Lines: 0 }], lines: [] });
    w.fx('hxAYGo_1');
    expect(w.html('hxAYSignHead_1')).toContain('Invoice received');
    expect(w.html('hxAYSignHead_1')).toContain('FMC must upload the activity sheet');
    expect(w.html('hxAYSignPackHtml')).toContain('Add activity sheet');
    expect(w.fx('hxAYSignPack_1', 'Text')).toBe('Add activity sheet');
    expect(w.fx('hxAYSignDocsLbl_1', 'Visible')).toBe(false);
    w.fx('hxAYSignPack_1');
    expect(w.rt.activeScreen).toBe('scrARIGuidedCalendar');
    w.fx('scrARIGuidedCalendar', 'OnVisible');
    expect(w.rt.evalNamedFormula('ariMonthlyTray')).toBe(true);
    const button = w.rt.controlNodes.get('agcMonthly')!;
    for (const [Width, label] of [[390, 'Sheet only'], [1050, 'Activity sheet only']] as const) {
      expect(w.rt.evalFormula(button.properties.Text, { self: button, parent: { Width, Height: 768 } })).toBe(label);
    }
    expect(w.downloads).toEqual([]);
  });

  it('updates the current unit desk count and keeps the unit out of FMC actions', () => {
    const w = open({ role: 'unit', bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [receipt(12, true)] });
    expect(w.rt.evalNamedFormula('navCur')).toBe('ari');
    expect(w.rt.evalNamedFormula('wlAriMyCount')).toBe(1);
    w.set({ varAriLine: 9112 });
    w.field('hxAYGsrName_1', 'Test Receiver');
    w.field('hxAYGsrDate_1', '2026-12-20');
    w.fx('hxAYGsrSave_1');
    expect(w.rt.evalNamedFormula('wlAriMyCount')).toBe(0);
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Disabled');
    w.fx('hxAYLock_1');
    expect(w.files).toEqual([]);
  });
});

describe('Welcome calendar navigation and layout', () => {
  it('moves the selected date with the month, clamping the last day and clearing stale task selection', () => {
    const w = open();
    home(w);
    w.set({ varWLMonth: new Date(2026, 11, 1), varWLSelDate: new Date(2026, 11, 31), varWLSelItem: 'bf-ari-9012' });
    expect(w.rt.evalNamedFormula('wlGridCount')).toBe(35);
    w.fx('hxWLNext');
    expect(w.rt.evalNamedFormula('wlGridCount')).toBe(42);
    expect(w.rt.evalNamedFormula('wlSelDateKey')).toBe('2027-01-31');
    expect(w.rt.vars.get('varWLSelItem')).toBeFalsy();
    w.fx('hxWLNext');
    expect(w.rt.evalNamedFormula('wlSelDateKey')).toBe('2027-02-28');
    w.fx('hxWLPrev');
    expect(w.rt.evalNamedFormula('wlSelDateKey')).toBe('2027-01-28');
    w.fx('hxWLToday');
    expect(w.rt.evalNamedFormula('wlSelDateKey')).toBe('2026-12-23');
  });
  it.each([[390, 844, false], [900, 768, false], [1280, 720, true], [1440, 900, true]] as const)(
    'fits the full calendar at %i × %i', (width, height, split) => {
      const w = open();
      home(w);
      w.rt.appWidth = width;
      w.rt.appHeight = height;
      for (const m of [11, 12]) {
        w.set({ varWLMonth: new Date(2026, m, 1) });
        const rows = Number(w.rt.evalNamedFormula('wlCalRows'));
        const day = Number(w.fx('hxWLGrid', 'TemplateSize'));
        const gap = Number(w.fx('hxWLGrid', 'TemplatePadding'));
        expect(w.rt.evalNamedFormula('wlCalSplit')).toBe(split);
        expect(day).toBeGreaterThanOrEqual(54);
        if (split) expect(rows * day + (rows + 1) * gap + Number(w.rt.evalNamedFormula('wlCalControls')))
          .toBeLessThanOrEqual(Number(w.rt.evalNamedFormula('wlCalRoom')));
      }
    });
});

describe('ARI handoff and reminder eligibility', () => {
  it.each(['Receipt', 'Declaration'])('reserves confirmation of a late unit %s for FMC', kind => {
    const u = open({ role: 'unit', bills: [bill(12, 'Paid')] });
    u.flow.read = () => ({ pages: 1, read: [{ kind, page: 1, vdate: '2026-12-18', vtotal: 66 }] });
    const expected = kind === 'Receipt' ? 'Matched' : 'Declaration';
    u.flow.match = (rows, pages) => ({ ok: true, rows: [{ id: rows[0].id, page: pages[0].id, st: expected, score: 98 }] });
    u.stage(['late.pdf']);
    expect(u.files).toHaveLength(0);
    u.reviewAll();
    u.set({ varAriLine: 9112 });
    expect(u.data(LINES)).toMatchObject([{ Status: 'Check', ReceiptId: u.data(RECEIPTS)[0].ID }]);
    expect(u.fx('hxAYYes2_1', 'Visible')).toBe(false);
    u.fx('hxAYYes2_1');
    expect(u.data(LINES)[0].Status).toBe('Check');
    expect(home(u)).toEqual([]);

    const f = open({ bills: structuredClone(u.data(BILLS)), lines: structuredClone(u.data(LINES)),
      receipts: structuredClone(u.data(RECEIPTS)) });
    expect(home(f)).toMatchObject([{ MyTurn: true, NavTab: 'check' }]);
    openFromHome(f, (f.rt.evalNamedFormula('wlAriBF') as { Key: string }[])[0].Key);
    expect(f.rt.vars.get('varAriLine')).toBe(9112);
    expect(f.fx('hxAYRemind_1', 'DisplayMode')).toBe('Disabled');
    expect(f.fx('hxAYYes2_1', 'Visible')).toBe(true);
    f.fx('hxAYYes2_1');
    expect(f.data(LINES)).toMatchObject([{ Status: expected, ConfirmedByEmail: person.Email }]);
    expect(f.data(BILLS)).toMatchObject([{ Status: 'Paid', PaidDocNo: 'PAID-REF' }]);
    expect(f.fx('hxAYRemind_1', 'DisplayMode')).toBe(kind === 'Receipt' ? 'Edit' : 'Disabled');
    if (kind === 'Declaration') f.fx('hxAYRemind_1');
    const next = open({ role: 'unit', bills: structuredClone(f.data(BILLS)), lines: structuredClone(f.data(LINES)),
      receipts: structuredClone(f.data(RECEIPTS)) });
    if (kind === 'Receipt') expect(home(next)).toMatchObject([{ MyTurn: true, NavTab: 'gsr' }]);
    else expect(home(next)).toEqual([]);
  });

  it.each(['saved', 'removed bill', 'changed unit', 'different month', 'different mode', 'other work'])(
    'withholds an outdated reminder after a concurrent change (%s)', change => {
      const w = open({ bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [receipt(12, true)] });
      w.set({ varAriMenu: 9012 });
      expect(w.fx('hxAYRemind_1', 'DisplayMode')).toBe('Edit');
      if (change === 'saved') w.data(RECEIPTS)[0] = receipt(12, true, true);
      if (change === 'removed bill') w.data(BILLS).splice(0);
      if (change === 'changed unit') w.data(BILLS)[0].UnitKey = 'OTHER';
      if (change === 'different month') w.data(BILLS)[0].BillMonth = '2026-09';
      if (change === 'different mode') w.data(BILLS)[0].IsTest = false;
      if (change === 'other work') w.data(LINES)[0] = line(12);
      w.fx('hxAYRemind_1');
      expect(w.mail).toEqual([]);
      expect(w.data(BILLS)[0]?.LastReminderOn).toBeFalsy();
      expect(w.rt.vars.get('varAriBusy')).toBeFalsy();
    });

  it('does not ask the unit for missing receipts until the complete sheet is loaded', () => {
    const w = open({ bills: [{ ...bill(12, 'Paid'), Lines: 2 }], lines: [line(12)] });
    expect(w.fx('hxAYRemind_1', 'DisplayMode')).toBe('Disabled');
    w.fx('hxAYRemind_1');
    expect(home(w)).toMatchObject([{ NavTab: 'sheet', MyTurn: true }]);
  });
});

describe('ARI document integrity', () => {
  it.each([
    { DocId: 0 }, { FileName: '' }, { PageNo: 0 }, { Status: 'Removed' }, { BillMonth: '2026-11' },
    { BillId: 9011 }, { UnitKey: 'OTHER' }, { IsTest: false }, { Kind: 'Receipt' },
  ])('keeps a broken declaration in FMC review and out of Ready (%j)', changes => {
    const w = open({ bills: [bill(12, 'Paid')], lines: [{ ...line(12, true), Status: 'Declaration' }],
      receipts: [{ ...receipt(12, true), Kind: 'Declaration', ...changes }] });
    expect(w.rt.evalFormula('=AriHasOutstanding(9012)')).toBe(true);
    expect(home(w)).toMatchObject([{ NavTab: 'check', MyTurn: true }]);
    openFromHome(w, 'bf-ari-9012');
    expect(w.rt.vars.get('varAriLine')).toBe(9112);
    expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 1');
    expect(w.fx('hxAYFltRdy_1', 'Text')).toBe('Ready 0');
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(false);
    expect(w.fx('hxAYRemind_1', 'DisplayMode')).toBe('Disabled');
    expect(w.fx('hxAYLines_1', 'Items')).toMatchObject([{ ID: 9112, Status: 'Check' }]);
    expect(w.html('hxAYAsk_1')).toMatch(/check the linked file/i);
    expect(w.fx('hxAYUnmatch_1', 'Visible')).toBe(true);
    w.fx('hxAYUnmatch_1');
    expect(w.data(LINES)).toMatchObject([{ Status: 'Missing', ReceiptId: 0 }]);
    expect(w.data(BILLS)).toMatchObject([{ Status: 'Paid', PaidDocNo: 'PAID-REF' }]);
    expect(w.rt.evalFormula('=AriCanFileMonth("2026-12")')).toBe(true);
    if ('DocId' in changes || 'FileName' in changes || 'PageNo' in changes) {
      expect(w.rt.evalNamedFormula('ariPickCandidates')).toEqual([]);
      expect(w.fx('hxAYFltRdy_1', 'Text')).toBe('Ready 0');
      w.fx('hxAYFltRdy_1');
      expect(w.fx('hxAYLines_1', 'Items')).toEqual([]);
      w.fx('hxAYFltAct_1');
      expect(w.fx('hxAYLines_1', 'Items')).toMatchObject([{ ID: 9112 }, { ID: 912 }]);
      expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 2');
      w.fx('hxAYMatch_1');
      expect(w.matches).toEqual([]);
    }
    expect(home(w)).toMatchObject([{ NavTab: 'match', MyTurn: true }]);
  });

  it('does not unlink a paid line after another reviewer has restored its evidence', () => {
    const w = open({ bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [{ ...receipt(12, true), DocId: 0 }] });
    w.set({ varAriLine: 9112 });
    expect(w.fx('hxAYUnmatch_1', 'Visible')).toBe(true);
    w.data(RECEIPTS)[0] = receipt(12, true, true);
    w.fx('hxAYUnmatch_1');
    expect(w.data(LINES)[0]).toEqual(line(12, true));
    expect(w.data(RECEIPTS)[0]).toEqual(receipt(12, true, true));
  });

  it('never assigns GSR or evidence repair to the unit for an inaccessible receipt', () => {
    const w = open({ role: 'unit', bills: [bill(12, 'Paid')], lines: [line(12, true)],
      receipts: [{ ...receipt(12, true), DocId: 0 }] });
    w.set({ varAriLine: 9112 });
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(false);
    expect(w.fx('hxAYUnmatch_1', 'Visible')).toBe(false);
    w.fx('hxAYUnmatch_1');
    expect(w.data(LINES)[0]).toEqual(line(12, true));
    expect(home(w)).toEqual([]);
  });
});

describe('keeping unit intake separate from FMC review', () => {
  it.each(['Check', 'Matched', 'Declaration'])('keeps an existing %s line intact when the unit adds a new receipt', state => {
    const existing = { ...line(12, true), Status: state, ConfirmedByEmail: null };
    const w = open({ role: 'unit', bills: [{ ...bill(12), Lines: 2 }],
      lines: [existing, { ...line(12), ID: 9113, RowNo: 2 }],
      receipts: [{ ...receipt(12, true), Status: state === 'Check' ? 'Check' : 'Matched',
        Kind: state === 'Declaration' ? 'Declaration' : 'Receipt' }] });
    w.flow.match = (rows, pages) => ({ ok: true, rows: [{ id: rows[0].id, page: pages.at(-1)!.id, st: 'Matched', score: 99 }] });
    w.drop(['new.pdf']);
    expect(w.matches[0].rows.map(r => r.id)).toEqual([9113]);
    expect(w.matches[0].pages.map(r => r.id)).toEqual([w.data(RECEIPTS)[1].ID]);
    expect(w.data(LINES)[0]).toMatchObject({ Status: state, ReceiptId: 912 });
    expect(w.data(LINES)[1]).toMatchObject({ Status: 'Check', ReceiptId: w.data(RECEIPTS)[1].ID });
  });
});

describe('desk instructions after reconciliation', () => {
  it.each(['scan.pdf', 'November supporting document.pdf', '20261201-103000-November supporting document.pdf'])(
    'keeps the original filename in the selected page caption (%s)', FileName => {
      const w = open({ bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [{ ...receipt(12, true, true), FileName }] });
      w.set({ varAriLine: 9112, varAriSimpleFlt: 'action' });
      expect(w.html('hxAYPicCap_1')).toContain(FileName.replace(/^20261201-103000-/, ''));
      expect(w.html('hxAYFltEmptyTxt_1')).toContain('All lines reconciled');
      expect(w.html('hxAYUpMonthHelp_1')).toContain('Paid and reconciled');
      expect(w.html('hxAYUpMonthHelp_1')).not.toContain('Review the invoice');
    });

  it('distinguishes duplicate originals in storage while preserving the name on the desk', () => {
    const w = open({ role: 'unit', bills: [], lines: [] });
    w.drop(['12-trip.pdf', '12-trip.pdf']);
    const rows = w.fx('hxAYLines_1', 'Items') as Row[];
    expect(new Set(w.data(RECEIPTS).map(r => r.FileName)).size).toBe(2);
    expect(rows.map(r => r.Where)).toEqual(['12-trip.pdf · page 1', '12-trip.pdf · page 1']);
  });
});
