import { afterEach, describe, expect, it } from 'vitest';
import {
  BILLS, DOCUMENTS, FIN, HISTORY, LINES, RECEIPTS, bill, invoice, line, monthOf, openDesk,
  person, receipt, sheet, type Row,
} from './g4xg8-workflow.testkit';

// These tests run the Power Fx handlers in the exported app. A successful assertion
// must never come from an action that failed to parse or a missing connector mock.
const sessions: ReturnType<typeof openDesk>[] = [];
function desk(options: Parameters<typeof openDesk>[0] = {}) {
  const w = openDesk(options);
  sessions.push(w);
  return w;
}
afterEach(() => {
  for (const w of sessions.splice(0)) {
    expect(w.rt.diagnostics).toEqual([]);
    expect(w.errors).toEqual([]);
  }
});

describe('ARI isolation and ownership', () => {
  it.each([true, false])('keeps bills, receipts and lines in the current mode (test = %s)', test => {
    const w = desk({
      test, bills: [bill(12, 'Open', test), { ...bill(12, 'Open', !test), ID: 8888 }],
      receipts: [{ ...receipt(12), IsTest: test }, { ...receipt(12), ID: 8889, IsTest: !test }],
      lines: [{ ...line(12), IsTest: test }, { ...line(12), ID: 8890, IsTest: !test }],
    });
    expect(w.rt.evalNamedFormula('tstOn')).toBe(test);
    for (const name of ['colAriBills', 'colAriRec', 'colAriLines']) {
      expect(w.col(name).map(r => r.IsTest)).toEqual([test]);
    }
  });

  it.each([true, false])('keeps month changes and paid follow-up in the active mode (test = %s)', test => {
    const target = bill(12, 'Paid', test);
    const w = desk({ test, month: 11, bills: [bill(11, 'Open', test), target, { ...bill(12, 'Paid', !test), ID: 800 }],
      lines: [{ ...line(11), IsTest: test }, { ...line(12, true), IsTest: test }, { ...line(12), ID: 801, IsTest: !test }],
      receipts: [{ ...receipt(12, true, true), IsTest: test }, { ...receipt(12, true), ID: 802, IsTest: !test }] });
    w.data(DOCUMENTS).push(...[test, !test].map((IsTest, i) => ({
      ID: 211 + i, IsTest, RequestRef: target.Folder, 'File name with extension': 'sample.pdf',
    })));
    for (const action of ['hxAYUpMonthNext_1', 'hxAYBillHit_1', 'hxAYReload_1']) {
      w.fx(action, 'OnSelect', target);
      expect(w.rt.vars.get('varAriBill')).toBe(9012);
      expect(w.col('colAriLines').map(r => r.ID)).toEqual([9112]);
      expect(w.col('colAriFiles').map(r => r.ID)).toEqual([211]);
      expect(w.rt.evalFormula('=AriHasOutstanding(9012)')).toBe(false);
    }
  });

  it.each([true, false])('does not fill the other mode’s invoice-only bill (test = %s)', test => {
    const original: Row = { ...bill(5, 'Open', !test), Lines: 0, SheetDocId: 0, SheetFile: '' };
    const w = desk({ test, month: 5, bills: [original], lines: [] });
    w.make(sheet(5));
    expect(w.data(BILLS).find(b => b.ID === original.ID)).toEqual(original);
    const created = w.data(BILLS).find(b => b.IsTest === test);
    expect(created).toMatchObject({ Lines: 1, BillMonth: '2026-05', Folder: 'ARI-0001-2026-05' + (test ? '-test' : '') });
    expect(w.data(LINES).map(r => r.BillId)).toEqual([created?.ID]);
  });

  it.each(['Invoice', 'Sheet'])('rejects a unit %s in the receipt box before storage', kind => {
    const w = desk({ role: 'unit' });
    w.flow.read = () => ({ pages: 1, read: [{ kind, page: 1, method: 'native' }] });
    w.drop(['wrong-box.pdf']);
    expect(w.col('colAriQ')[0].St).toBe('rejected');
    expect(w.files).toHaveLength(0);
    expect(w.data(RECEIPTS)).toHaveLength(0);
  });

  it.each(['unit', 'fmc'] as const)('files a %s receipt before its sheet, using the selected month', role => {
    const w = desk({ role, month: 3, bills: [], lines: [] });
    w.flow.read = () => ({ pages: 1, read: [{ kind: 'Receipt', page: 1, vdate: '2026-02-27', vtotal: 61 }] });
    w.drop(['early.pdf']);
    expect(w.data(RECEIPTS)).toMatchObject([{ Kind: 'Receipt', BillMonth: '2026-03', RDate: '2026-02-27', DocId: 7001 }]);
    expect(w.files[0].meta).toMatchObject({ RequestRef: 'ARI-0001-2026-03-test', IsTest: true });
    expect(w.rt.evalFormula('=RfFY(true, "ARI-0001-2026-03-test", Blank(), Date(2026, 4, 2))')).toBe('FY 2025-26');
    if (role === 'fmc') expect(w.data(RECEIPTS)[0].GSRRankName).toBeFalsy();
  });
});

describe('ARI intake and retries', () => {
  it('shows the original and current page while the reader processes a two-page PDF', () => {
    const w = desk({ role: 'unit', bills: [], lines: [] });
    const pdf = 'data:application/pdf;base64,JVBERi0xLjcK';
    const frames: Row[] = [];
    w.flow.read = () => {
      const page = frames.length + 1;
      frames.push({
        progress: w.rt.vars.get('varAriPgOn'), title: w.html('agcPgPrevHdr'),
        document: w.fx('agcPgPdf', 'Document'), page: w.fx('agcPgPdf', 'Page'),
        canFinish: w.fx('agcPgDone', 'Visible'),
      });
      return { pages: 2, read: [{ kind: 'Receipt', page, vdate: '2026-12-18', vtotal: page * 30 }] };
    };
    w.drop(['fuel.pdf']);
    expect(frames).toEqual([
      { progress: true, title: 'fuel.pdf · page 1', document: pdf, page: 1, canFinish: false },
      { progress: true, title: 'fuel.pdf · page 2 of 2', document: pdf, page: 2, canFinish: false },
    ]);
    expect(w.data(RECEIPTS).map(row => row.PageNo)).toEqual([1, 2]);
    expect(w.html('agcPgBody')).toContain('2 pages');
  });

  it.each(['throw', '0', ''])('does not create a ghost receipt after a storage failure (%s)', result => {
    const w = desk({ role: 'unit' });
    w.flow.save = () => { if (result === 'throw') throw Error('Storage offline'); return result; };
    w.drop(['sample.pdf']);
    expect(w.files).toHaveLength(1);
    expect(w.data(RECEIPTS)).toHaveLength(0);
    expect(w.col('colAriQ')[0].St).toBe('failed');
    expect(w.matches).toHaveLength(0);
    expect(w.html('agcPgBody')).toContain('0 of 1 file complete');
  });

  it('retries only the failed receipt from the progress panel', () => {
    const w = desk({ role: 'unit', bills: [], lines: [] });
    w.flow.save = name => name.endsWith('failed.pdf') ? '0' : '7199';
    w.drop(['failed.pdf', 'saved.pdf']);
    expect(w.data(RECEIPTS).map(r => r.DocId)).toEqual([7199]);
    expect(w.fx('agcPgDone', 'Text')).toBe('Retry');
    w.flow.save = () => '7101';
    w.fx('agcPgDone');
    for (let i = 0; i < 3; i++) w.fx('agcTimer', 'OnTimerEnd');
    expect(w.files).toHaveLength(3);
    expect(w.files[2].name).toMatch(/failed\.pdf$/);
    expect(w.data(RECEIPTS).map(r => r.DocId)).toEqual([7199, 7101]);
    expect(w.fx('agcPgDone', 'Text')).toBe('Done');
  });

  it('shows the invoice as received only when its original is stored', () => {
    for (const InvoiceDocId of [0, 701]) {
      const w = desk({ bills: [{ ...bill(12), InvoiceDocId }], receipts: [receipt(12)] });
      w.openUpload();
      expect(w.html('agcCounts')).toBe(
        'On file Activity sheet ' + (InvoiceDocId ? 'On file' : 'Missing') + ' Invoice 1 Lines to review',
      );
    }
  });

  it('reports one physical page containing two captured receipts', () => {
    const w = desk({ role: 'unit' });
    w.flow.read = () => ({ pages: 1, read: [66, 72].map((vtotal, i) => ({
      kind: 'Receipt', page: 1, vdate: '2026-12-18', vtotal, part: i + 1, parts: 2,
    })) });
    w.drop(['split.pdf']);
    expect(w.data(RECEIPTS).map(r => r.RTotal)).toEqual([66, 72]);
    expect(w.html('agcPgBody')).toContain('1 of 1 file complete · 1 page');
    expect(w.html('agcPgBody')).toContain('1 page · 2 receipts saved');
    expect(w.col('colAriQ')).toMatchObject([{ Pages: 1, Recs: 2 }]);
  });

  it('does not create lines without a stored sheet and safely retries once', () => {
    const w = desk({ month: 5, bills: [], lines: [] });
    w.flow.save = () => '0';
    w.make(sheet(5));
    expect(w.files).toHaveLength(1);
    expect(w.data(BILLS)).toHaveLength(0);
    expect(w.data(LINES)).toHaveLength(0);
    w.flow.save = () => '7111';
    w.make(sheet(5));
    expect(w.data(BILLS)).toMatchObject([{ SheetDocId: 7111, Lines: 1, BillMonth: monthOf(5) }]);
    expect(w.data(LINES)).toHaveLength(1);
  });

  it('keeps the sheet on invoice failure, and retries just the invoice', () => {
    const w = desk({ month: 5, bills: [], lines: [] });
    w.flow.save = name => name.startsWith('SHEET-') ? '7101' : '0';
    w.make([...sheet(5), invoice(5)]);
    expect(w.data(BILLS)).toMatchObject([{ SheetDocId: 7101, Lines: 1 }]);
    expect(w.data(BILLS)[0].InvoiceNo).toBeFalsy();
    expect(w.data(BILLS)[0].InvoiceDocId).toBeFalsy();
    w.flow.save = () => '7102';
    w.make([invoice(5)]);
    expect(w.data(BILLS)).toMatchObject([{ SheetDocId: 7101, InvoiceNo: 'INV-5', InvoiceDocId: 7102, InvoiceTotal: 66 }]);
    expect(w.data(LINES)).toHaveLength(1);
  });

  it.each([
    { conflict: 'the sheet month', docs: [...sheet(5), invoice(4)] },
    { conflict: 'the selected month', docs: [invoice(4)] },
    { conflict: 'a second invoice', docs: [invoice(5), invoice(5, 'OTHER')] },
  ])('rejects a batch that conflicts with $conflict before saving', ({ docs }) => {
    const w = desk({ month: 5, bills: [], lines: [] });
    w.make(docs);
    expect(w.files).toHaveLength(0);
    expect(w.data(BILLS)).toHaveLength(0);
    expect(w.rt.notifications.some(n => ['error', 'warning'].includes(n.type))).toBe(true);
  });

  it('validates a two-invoice drop through the actual timer queue', () => {
    const w = desk({ month: 5, bills: [], lines: [] });
    w.flow.read = name => name.startsWith('ARI-I~') ? JSON.parse(String(invoice(5, name.slice(6)).Raw))
      : { pages: 1, read: [{ kind: 'Invoice', page: 1 }] };
    w.drop(['one.pdf', 'two.pdf'], true);
    expect(w.files).toHaveLength(0);
    expect(w.col('colAriQ').map(q => q.St)).toEqual(['failed', 'failed']);
  });

  it('keeps invoice number, document ID, file and total together on a conflicting replacement', () => {
    const existing = { ...bill(5), SheetDocId: 0, Lines: 0, InvoiceTotal: 55, InvoiceNo: 'OLD', InvoiceFile: 'old.pdf' };
    const w = desk({ month: 5, bills: [existing], lines: [] });
    w.make([...sheet(5), invoice(5, 'NEW')]);
    expect(w.data(BILLS)).toMatchObject([{ InvoiceNo: 'OLD', InvoiceFile: 'old.pdf', InvoiceDocId: 605, InvoiceTotal: 55 }]);
    expect(w.rt.notifications.some(n => n.type === 'success')).toBe(false);
  });
});

describe('ARI reconciliation', () => {
  it('supplies the reader with a valid file when matching directly from the desk', () => {
    const w = desk({ receipts: [receipt(12)] });
    // A match request carries the rows in the name, but the flow still requires a file.
    const image = w.fx('agcDot', 'Image');
    expect(image).toMatch(/^data:image\/gif;base64,.+/);
    w.set({ agcDot: { Image: image } });
    w.fx('hxAYMatch_1');
    expect(w.matches).toHaveLength(1);
    expect(w.matches[0].contentBytes).toBe(image);
  });

  it('stops a queued review after access to the selected unit is lost', () => {
    const w = desk({ receipts: [receipt(12)] });
    w.put('colUnits', []);
    w.fx('hxAYMatch_1');
    expect(w.matches).toHaveLength(0);
    expect(w.data(LINES)[0]).toMatchObject({ Status: 'Missing', ReceiptId: 0 });
  });

  it.each([
    { field: 'month', change: { varAriDropMonth: '2026-11' } },
    { field: 'unit', change: { varAriDropUnit: 'ANOTHER-UNIT' } },
    { field: 'mode', change: { varAriDropTest: false } },
    { field: 'unchanged', change: {} },
  ])('checks the $field of a completed receipt batch before starting a match', ({ change, field }) => {
    const w = desk({ receipts: [receipt(12)] });
    w.stage(['sample.pdf']);
    w.reviewInputs();
    expect(w.matches).toHaveLength(0);
    w.set(change);
    w.fx('agcRevNext');
    expect(w.files).toHaveLength(field === 'unchanged' ? 1 : 0);
    expect(w.rt.vars.get('varAriPost')).toBe(true);
    expect(w.matches).toHaveLength(field === 'unchanged' ? 1 : 0);
  });

  it('restricts both the picker and automatic matching to the same invoice month', () => {
    const w = desk({ month: 10, receipts: [receipt(10), { ...receipt(11), RDate: '2026-10-18' },
      { ...receipt(10), ID: 8000, DocId: 0 }, { ...receipt(10), ID: 8001, BillId: 9011 }] });
    w.set({ varAriLine: 9110 });
    w.fx('hxAYMatch_1');
    expect(w.matches).toHaveLength(1);
    expect(w.matches[0].pages.map(p => p.id)).toEqual([910]);
    expect((w.fx('hxAYPickGal_1', 'Items') as Row[]).map(r => r.ID)).toEqual([910]);
    expect(w.data(RECEIPTS)[1]).toMatchObject({ BillMonth: '2026-11', BillId: 0 });
  });

  it('rejects an out-of-month receipt returned by the matching service', () => {
    const w = desk({ receipts: [receipt(12), receipt(11)] });
    w.flow.match = () => ({ ok: true, rows: [{ id: 9112, st: 'Matched', page: 911, score: 98 }] });
    w.fx('hxAYMatch_1');
    expect(w.matches).toHaveLength(1);
    expect(w.data(LINES)).toMatchObject([{ Status: 'Missing', ReceiptId: 0 }]);
    expect(w.data(RECEIPTS).map(r => r.BillId)).toEqual([0, 0]);
    expect(w.rt.notifications.map(n => n.type)).toContain('error');
  });

  it.each([
    { change: 'receipt unit', source: RECEIPTS, patch: { UnitKey: 'OTHER-UNIT' } },
    { change: 'receipt mode', source: RECEIPTS, patch: { IsTest: false } },
    { change: 'receipt month', source: RECEIPTS, patch: { BillMonth: '2026-11' } },
    { change: 'receipt original', source: RECEIPTS, patch: { DocId: 744 } },
    { change: 'removed receipt', source: RECEIPTS, patch: { Status: 'Removed' } },
    { change: 'receipt assigned elsewhere', source: RECEIPTS, patch: { BillId: 9011 } },
    { change: 'bill unit', source: BILLS, patch: { UnitKey: 'OTHER-UNIT' } },
    { change: 'line confirmed by another FMC', source: LINES, patch: {
      Status: 'Matched', ReceiptId: 914, ConfirmedByEmail: 'other-reviewer@example.invalid',
    } },
  ])('rejects the whole matching result if data changed during scoring ($change)', ({ source, patch }) => {
    const w = desk({ bills: [{ ...bill(12, 'Paid'), Lines: 2 }],
      lines: [line(12), { ...line(12), ID: 9113, RowNo: 2 }],
      receipts: [receipt(12), { ...receipt(12), ID: 913, DocId: 913 }] });
    const records = () => [w.data(BILLS), w.data(LINES), w.data(RECEIPTS)];
    let concurrentState: Row[][] = [];
    w.flow.match = () => {
      // A second user changes the final row while the two-line payload is in flight.
      const table = w.data(source);
      table[table.length - 1] = { ...table[table.length - 1], ...patch };
      concurrentState = structuredClone(records());
      return { ok: true, rows: [{ id: 9112, st: 'Matched', page: 912 }, { id: 9113, st: 'Matched', page: 913 }] };
    };
    w.fx('hxAYMatch_1');
    expect(w.matches).toHaveLength(1);
    expect(records()).toEqual(concurrentState);
    expect(w.rt.notifications.some(n => ['error', 'warning'].includes(n.type))).toBe(true);
  });

  it.each(['Open', 'Paid'])('numbers %s bill evidence without renumbering signed references', status => {
    const prior: Row = { ...line(12, true), ID: 9113, RowNo: 2 };
    const late = { ...receipt(12), ID: 913, DocId: 813 };
    const w = desk({ bills: [bill(12, status)], lines: [line(12), prior], receipts: [receipt(12, true, true), late] });
    w.flow.match = () => ({ ok: true, rows: [{ id: 9112, st: 'Matched', page: 913, score: 92, ev: 'Exact amount' }] });
    w.fx('hxAYMatch_1');
    expect(w.matches).toMatchObject([{ rows: [{ id: 9112 }], pages: [{ id: 913 }] }]);
    const paid = status === 'Paid';
    expect(w.data(LINES)).toMatchObject([
      { Status: paid ? 'Check' : 'Matched', ReceiptId: 913, ReceiptNo: paid ? 2 : 1, MatchScore: 92 },
      { Status: 'Matched', ReceiptId: 912, ReceiptNo: paid ? 1 : 2, ConfirmedByEmail: prior.ConfirmedByEmail },
    ]);
    expect(w.data(RECEIPTS)[1]).toMatchObject({ BillId: 9012, ReceiptNo: paid ? 2 : 1 });
    expect(w.data(BILLS)[0].Status).toBe(status);
  });

  it('treats no eligible lines or no candidate receipts as a no-op', () => {
    for (const w of [desk(), desk({ lines: [line(12, true)], receipts: [receipt(12, true)] })]) {
      w.fx('hxAYMatch_1');
      expect(w.matches).toHaveLength(0);
      expect(w.rt.notifications.filter(n => n.type === 'error')).toHaveLength(0);
    }
  });

  it.each(['Paid', 'Section 34 signed'])('accepts late evidence without changing %s or its reference', status => {
    const original = bill(11, status);
    const w = desk({ month: 11, bills: [original], receipts: [receipt(11)] });
    w.set({ varAriLine: 9111 });
    expect(w.fx('hxAYPickGal_1', 'Visible')).toBe(true);
    w.fx('hxAYMatch_1');
    expect(w.matches[0].pages.map(p => p.id)).toEqual([911]);
    w.fx('hxAYPickUse_1', 'OnSelect', w.col('colAriRec')[0]);
    expect(w.data(LINES)[0]).toMatchObject({ ReceiptId: 911, Status: 'Matched' });
    expect(w.data(BILLS)[0]).toMatchObject({ Status: status, PaidDocNo: original.PaidDocNo, S34At: original.S34At });
  });

  it.each(['unit', 'other month'])('rejects an ineligible manual link even if invoked directly (%s)', scenario => {
    const w = desk({ role: scenario === 'unit' ? 'unit' : 'fmc', receipts: [receipt(12)] });
    w.set({ varAriLine: 9112 });
    const selected = w.col('colAriRec')[0];
    // Another session changes the authoritative record after the picker has rendered.
    if (scenario === 'other month') w.data(RECEIPTS)[0] = { ...selected, BillMonth: '2026-11' };
    w.fx('hxAYPickUse_1', 'OnSelect', selected);
    expect(w.data(LINES)).toMatchObject([{ Status: 'Missing', ReceiptId: 0 }]);
    expect(w.data(RECEIPTS)[0].BillId).toBe(0);
    expect(w.rt.notifications.map(n => n.type)).toContain('warning');
  });

  it.each([true, false])('lets FMC review a suggested late link on a paid bill (accept = %s)', accept => {
    const w = desk({ bills: [bill(12, 'Paid')], lines: [{ ...line(12, true), Status: 'Check', ConfirmedByEmail: null }],
      receipts: [{ ...receipt(12, true), Status: 'Check' }] });
    w.set({ varAriLine: 9112 });
    w.fx(accept ? 'hxAYYes2_1' : 'hxAYNo2_1');
    expect(w.data(LINES)).toMatchObject([{ Status: accept ? 'Matched' : 'Missing', ReceiptId: accept ? 912 : 0,
      ConfirmedByEmail: accept ? person.Email : null }]);
    expect(w.data(RECEIPTS)).toMatchObject([{ Status: accept ? 'Matched' : 'Rejected', BillId: accept ? 9012 : 0 }]);
    expect(w.data(BILLS)[0]).toMatchObject({ Status: 'Paid', PaidDocNo: 'PAID-REF' });
  });

  it('requires a fresh FMC review and GSR after changing an approved amount', () => {
    const w = desk({ role: 'unit', lines: [line(12, true)], receipts: [receipt(12, true, true)] });
    w.set({ varAriLine: 9112 });
    w.fx('hxAYEdit_1');
    for (const [k, v] of Object.entries({ Date: '2026-12-18', Amt: '660', Lit: '40', Site: 'Sample', Card: '0421', Trans: '12345' })) {
      w.field('hxAYFix' + k + '_1', v);
    }
    w.fx('hxAYFixSave_1');
    w.fx('hxAYFixClose_1');
    expect(w.data(RECEIPTS)[0].RTotal).toBe(660);
    expect(w.data(RECEIPTS)[0].GSRRankName).toBeFalsy();
    expect(w.data(RECEIPTS)[0].GSRDate).toBeFalsy();
    expect(w.data(LINES)[0]).toMatchObject({ Gross: 66, Status: 'Check', MatchEvidence: 'Receipt changed' });
    expect(w.data(LINES)[0].ConfirmedByEmail).toBeFalsy();
    w.fx('hxAYMatch_1');
    expect(w.matches.flatMap(m => m.rows)).toHaveLength(0);
  });
});

describe('Unit GSR', () => {
  const unsigned = { lines: [line(12, true)], receipts: [receipt(12, true)] };

  it('puts a missing GSR in Action and removes it from Ready', () => {
    const w = desk({ ...unsigned, role: 'unit' });
    expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 1');
    expect(w.fx('hxAYFltRdy_1', 'Text')).toBe('Ready 0');
    expect(w.html('hxAYIdleBrief_1')).toMatch(/GSR/i);
    w.fx('hxAYFltAct_1');
    expect(w.fx('hxAYLines_1', 'Items')).toMatchObject([{ ID: 9112 }]);
    w.fx('hxAYFltRdy_1');
    expect(w.fx('hxAYLines_1', 'Items')).toEqual([]);
  });

  it('lets FMC remind the unit about a missing GSR without impersonating the signer', () => {
    const w = desk(unsigned);
    w.set({ varAriLine: 9112, varAriMenu: 9012 });
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(false);
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Disabled');
    expect(w.fx('hxAYRemind_1', 'DisplayMode')).toBe('Edit');
    w.fx('hxAYRemind_1');
    expect(w.mail).toHaveLength(1);
    expect(w.mail[0][0]).toBe(person.Email);
    expect(w.mail[0][2]).toMatch(/GSR/);
    expect(w.mail[0][2]).toMatch(/ARI upload/i);
  });

  it.each(['2026-02-31', '2026-02-29', '2026-00-11', '2026-13-01'])('does not store impossible date %s', date => {
    const w = desk({ ...unsigned, role: 'unit' });
    w.set({ varAriLine: 9112 });
    w.field('hxAYGsrName_1', 'Test Receiver');
    w.field('hxAYGsrDate_1', date);
    w.fx('hxAYGsrSave_1');
    expect(w.data(RECEIPTS)[0].GSRDate).toBeFalsy();
    expect(w.data(RECEIPTS)[0].GSRRankName).toBeFalsy();
    expect(w.rt.notifications.some(n => n.type === 'success')).toBe(false);
  });

  it.each(['Open', 'Paid'])('saves a valid GSR for a matched receipt on bills marked %s', status => {
    const w = desk({ ...unsigned, role: 'unit', bills: [bill(12, status)] });
    w.set({ varAriLine: 9112 });
    expect(w.fx('hxAYGsrSave_1', 'Visible')).toBe(true);
    w.field('hxAYGsrName_1', 'Test Receiver');
    w.field('hxAYGsrDate_1', '2026-12-19');
    w.fx('hxAYGsrSave_1');
    expect(w.data(RECEIPTS)[0]).toMatchObject({ GSRDate: '2026-12-19', GSRRankName: 'Test Receiver', GSRByEmail: person.Email });
    expect(w.data(BILLS)[0].Status).toBe(status);
    expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 0');
  });
});

describe('Pack, Section 34 and payment', () => {
  const complete = { lines: [line(12, true)], receipts: [receipt(12, true, true)] };

  it('previews the current locked pack only once without running the retired intake queue', () => {
    const locked = bill(12, 'Locked');
    const w = desk({ bills: [locked] });
    const sheet = { RequestRef: locked.Folder, DocType: 'ARI pack', IsTest: true,
      'File name with extension': 'PACK-00-sheet-2026-12.pdf' };
    w.data(DOCUMENTS).push({ ...sheet, ID: 1001 }, { ...sheet, ID: 1003 },
      { ...sheet, ID: 1004, IsTest: false }, { ...sheet, ID: 1005, RequestRef: 'different-month' });
    w.fx('hxAYBillHit_1', 'OnSelect', locked);
    expect(w.fx('hxAYTimer_1', 'AutoStart')).toBe(true);
    const tick = () => w.fx('hxAYTimer_1', 'OnTimerEnd');
    w.set({ varAriBusy: 'Working' });
    tick();
    expect(w.downloads).toEqual([]);
    w.set({ varAriBusy: '' });
    tick();
    tick();
    expect(w.downloads).toEqual([1003]);
    expect(w.fx('hxAYPackPdf_1', 'Visible')).toBe(true);
    expect(w.fx('hxAYPackPdf_1', 'Document')).toBe('data:application/pdf;base64,AA==');
    expect(w.files).toHaveLength(0);
    expect(w.matches).toHaveLength(0);
  });

  it.each(['', '0'])('keeps the month open if a required receipt stamp returns "%s"', result => {
    const w = desk(complete);
    w.flow.save = name => name.startsWith('PACK-00-sheet-') ? '6000' : result;
    expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Edit');
    w.fx('hxAYLock_1');
    expect(w.files).toHaveLength(2);
    expect(w.data(BILLS)[0].Status).toBe('Open');
    expect(w.rt.notifications.some(n => n.type === 'error')).toBe(true);
  });

  it('allows an intentionally missing line and a declaration without receipt GSR', () => {
    for (const w of [desk(), desk({ lines: [{ ...line(12, true), Status: 'Declaration' }],
      receipts: [{ ...receipt(12, true), Kind: 'Declaration' }] })]) {
      expect(w.fx('hxAYLock_1', 'DisplayMode')).toBe('Edit');
      w.fx('hxAYLock_1');
      expect(w.data(BILLS)[0].Status).toBe('Locked');
    }
  });

  it.each(['', '0', '8000'])('accepts only a valid output ID from the Section 34 stamp ("%s")', result => {
    const w = desk(complete);
    w.fx('hxAYLock_1');
    expect(w.data(BILLS)[0].Status).toBe('Locked');
    w.flow.save = () => result;
    for (const k of ['FcCC', 'FcFC', 'FcFund', 'FcGL', 'FcIO', 'FcComm', 'FcLn', 'Vendor', 'Doa']) {
      w.field('hxAY' + k + '_1', '1234');
    }
    w.fx('hxAYS34_1');
    expect(w.files.at(-1)?.name).toMatch(/^S34-/);
    expect(w.data(BILLS)[0].Status).toBe(result === '8000' ? 'Section 34 signed' : 'Locked');
  });

  it('retains a paid month in follow-up until matching and unit GSR are complete', () => {
    for (const [linked, signed] of [[false, false], [true, false], [true, true]]) {
      const w = desk({ bills: [bill(12, 'Paid')], lines: [line(12, linked)], receipts: [receipt(12, linked, signed)] });
      const due = w.rt.evalNamedFormula('wlAriBF') as Row[];
      expect(due.map(row => row.ItemId)).toEqual(signed ? [] : [9012]);
    }
  });

  it('refreshes paid follow-up when returning to a populated Welcome calendar', () => {
    const requests = [{ ID: 411, Status: 'Closed', IsTest: true }];
    const w = desk({ bills: [bill(12)], lines: [line(12)], receipts: [receipt(12)], requests });
    w.put('colWLHist', [{ ID: 1 }]);
    w.put('colFCR', requests);
    const goHome = () => {
      w.fx('scrWelcome', 'OnVisible');
      return (w.rt.evalNamedFormula('wlAriBF') as Row[]).map(r => r.ItemId);
    };
    w.data(BILLS)[0] = bill(12, 'Paid');
    expect(goHome()).toEqual([9012]);
    expect(w.col('colWLAri')[0].Status).toBe('Paid');
    w.data(LINES)[0] = line(12, true);
    w.data(RECEIPTS)[0] = receipt(12, true, false);
    expect(goHome()).toEqual([9012]);
    w.data(RECEIPTS)[0] = receipt(12, true, true);
    expect(goHome()).toEqual([]);
    w.data(RECEIPTS)[0] = { ...receipt(12, true, true), GSRDate: '2026-02-31' };
    expect(goHome()).toEqual([9012]);
  });

  it.each([{ GSRDate: '2026-02-31' }, { GSRRankName: '   ' }])(
    'keeps a paid month with a legacy invalid GSR in both Action and FMC follow-up (%j)', legacy => {
      const w = desk({ bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [{ ...receipt(12, true, true), ...legacy }] });
      expect(w.fx('hxAYFltAct_1', 'Text')).toBe('Action 1');
      expect(w.rt.evalNamedFormula('wlAriBF')).toMatchObject([{ ItemId: 9012 }]);
      w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[0]);
      expect(w.fx('hxAYMore_1', 'Visible')).toBe(true);
      w.fx('hxAYMore_1');
      expect(w.fx('hxAYMenu_1', 'Visible')).toBe(true);
      expect(w.fx('hxAYRemind_1', 'DisplayMode')).toBe('Edit');
    });

  it.each([true, false])('protects a paid bill against deletion and repeat payment (complete = %s)', done => {
    const w = desk({ bills: [bill(12, 'Paid')], lines: [line(12, done)], receipts: [receipt(12, done, done)] });
    w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[0]);
    expect(w.fx('hxAYSigned_1', 'Visible')).toBe(done);
    expect(w.fx('hxAYGo_1', 'Visible')).toBe(!done);
    w.fx('hxAYDelete_1');
    w.fx('hxAYDelete_1');
    expect(w.data(LINES)).toHaveLength(1);
    expect(w.fx('hxAYDelete_1', 'Visible')).toBe(false);
    if (!done) w.fx('hxAYGo_1');
    expect(w.fx('hxAYSigned_1', 'Visible')).toBe(true);
    expect(w.fx('hxAYPaySec', 'Visible')).toBe(false);
    w.field('hxAYPaidDoc_1', 'DUPLICATE');
    expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Disabled');
    w.fx('hxAYPaid_1');
    expect(w.data(BILLS)).toMatchObject([{ Status: 'Paid', PaidDocNo: 'PAID-REF' }]);
  });

  it.each([{ InvoiceDocId: 709 }, { IsTest: false }, { UnitKey: 'OTHER-UNIT' }])(
    'refuses a payment after the displayed invoice changes (%j)', change => {
      const w = desk({ bills: [bill(12, 'Section 34 signed')] });
      w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[0]);
      w.field('hxAYPaidDoc_1', 'REF-12');
      expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Edit');
      w.data(BILLS)[0] = { ...w.data(BILLS)[0], ...change };
      w.fx('hxAYPaid_1');
      expect(w.data(BILLS)).toMatchObject([{ ...change, Status: 'Section 34 signed', PaidDocNo: null }]);
      expect(w.rt.notifications.map(n => n.type)).not.toContain('success');
    });

  it('clears the reference and switches invoice scope when FMC changes units on Desk', () => {
    const other = { ...bill(12, 'Section 34 signed'), ID: 8012, UnitKey: 'OTHER-UNIT', Folder: 'ARI-0002-2026-12-test' };
    const w = desk({ bills: [bill(12, 'Section 34 signed'), other],
      lines: [line(12), { ...line(12), ID: 8112, BillId: 8012 }] });
    w.put('colUnits', [...w.col('colUnits'), { 'Unit Key': 'OTHER-UNIT', ShortName: 'Other', Active: true, UIC: '0002' }]);
    w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[0]);
    w.field('hxAYPaidDoc_1', 'PAYMENT-A');
    w.fx('hxAYNavDesk_1');
    w.rt.setControlValue('hxAYUnit_1', { Key: 'OTHER-UNIT', Value: 'Other' });
    w.fx('hxAYUnit_1', 'OnChange');
    expect(w.col('colAriBills').map(b => b.ID)).toEqual([8012]);
    expect(w.col('colAriLines').map(l => l.ID)).toEqual([8112]);
    w.fx('hxAYGo_1');
    expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Disabled');
    expect(w.rt.evalFormula('=hxAYPaidDoc_1.Text')).toBeFalsy();
  });

  it.each(['Prev', 'Next'])('clears a draft payment reference when changing month via %s on Desk', direction => {
    const destination = direction === 'Prev' ? 8 : 10;
    const w = desk({ month: 9, bills: [bill(9, 'Section 34 signed'), bill(destination, 'Section 34 signed')],
      lines: [line(9), line(destination)] });
    w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[0]);
    w.field('hxAYPaidDoc_1', 'PAYMENT-9');
    expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Edit');
    w.fx('hxAYNavDesk_1');
    w.fx('hxAYUpMonth' + direction + '_1');
    expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(destination));
    expect(w.fx('hxAYGo_1', 'Visible')).toBe(true);
    w.fx('hxAYGo_1');
    expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Disabled');
    expect(w.rt.evalFormula('=hxAYPaidDoc_1.Text')).toBeFalsy();
  });

  it('clears the previous payment reference on switching invoices', () => {
    const w = desk({ month: 9, bills: [bill(9, 'Section 34 signed'), bill(8, 'Section 34 signed')], lines: [line(9), line(8)] });
    w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[0]);
    w.field('hxAYPaidDoc_1', 'PAYMENT-9');
    expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Edit');
    w.fx('hxAYBack_1');
    w.fx('hxAYBillHit_1', 'OnSelect', w.data(BILLS)[1]);
    expect(w.fx('hxAYPaid_1', 'DisplayMode')).toBe('Disabled');
    w.field('hxAYPaidDoc_1', 'PAYMENT-8');
    w.fx('hxAYPaid_1');
    expect(w.data(BILLS)[0].Status).toBe('Section 34 signed');
    expect(w.data(BILLS)[1]).toMatchObject({ Status: 'Paid', PaidDocNo: 'PAYMENT-8' });
  });
});

describe('FIN document-dependent transitions', () => {
  it.each(['LPO', '645'])('retries a new %s request using the same draft and submits it once', path => {
    const w = desk({ role: 'unit' });
    const form = path === '645' ? [{ DisplayName: 'form.pdf', Value: 'sample' }] : [];
    w.set({
      varNRMode: '', varNRInv: null, varNRSending: false, varNRStep: 4, varNRPath: path, varNRCI: '510',
      fcrIO: { UnitKey: 'TEST-UNIT', IONumber: '1009', AllocationID: 'a', HasSplit: false, TotAvailable: 1000 },
      varAtlasSelectedID: 'a', fcrIOFMC: { PrimaryFMCEmail: 'fmc@example.invalid', PrimaryFMCName: 'Test Officer' },
      fcrIOSource: { UnitCode: 'TEST-UNIT', Fund: '121', FiscalYear: 2026 },
      hxNFFAmt: { Text: '66' }, hxNFFOK: { Value: true }, hxNFQUse: { Selected: { N: 1 } }, varNRBusy: false,
      hxNFvCost: { Text: '66' }, hxNFvSelN: { Text: '1' }, hxNFvStepOK: { Text: '1' },
      hxNFWhen: { SelectedDate: new Date(2026, 4, 14) }, hxNFWho: { Text: 'Unit member' },
      hxNFWhat: { Text: 'Supplies' }, hxNFWhere: { Text: 'Office' }, hxNFWhy: { Text: 'Restocking' },
      hxNFFFile: { Attachments: form, AttachmentsCount: form.length },
    });
    w.put('colNRQ', path === '645' ? [] : [{ N: 1, FileName: 'quote.pdf', FileData: 'sample',
      QuoteNo: 'Q-TEST', Amount: 66, Vendor: 'Test vendor', Items: [] }]);
    w.flow.save = () => '0';
    w.fx('hxNFNext');
    expect(w.files).toHaveLength(1);
    expect(w.data(FIN)).toMatchObject([{ Status: 'Draft' }]);
    expect(w.data(HISTORY)).toHaveLength(0);
    const id = w.data(FIN)[0].ID;
    w.flow.save = () => '7111';
    w.fx('hxNFNext');
    expect(w.files).toHaveLength(2);
    expect(w.files[1].name).toBe(w.files[0].name);
    expect(w.data(FIN)).toMatchObject([{ ID: id, Status: 'Submitted' }]);
    expect(w.data(DOCUMENTS)).toMatchObject([{ ID: 7111 }]);
    expect(w.data(HISTORY)).toMatchObject([{ ActionTaken: 'Submit' }]);
  });

  function start(action: 'invoice' | 'resubmit', names: string[], status?: string) {
    const request = { ID: 2401, Title: 'Test', 'Request ID': 'FCR-TEST', 'Requested By Email': person.Email,
      Status: status ?? (action === 'invoice' ? 'Ordered' : 'Returned'), IsTest: true };
    const w = desk({ role: 'unit', requests: [request] });
    if (action === 'invoice') {
      w.set({ varNRMode: 'invoice', varNRInv: request, varNRSending: false });
      w.put('colNRQ', names.map((FileName, n) => ({ N: n + 1, FileName, FileData: 'data-' + FileName,
        QuoteNo: 'INV-' + n, Amount: 66, Vendor: 'Test', Items: [] })));
    } else {
      w.set({ varFRSelID: request.ID, varFRBusy: false });
      w.fx('hxFRRsOpen');
      w.set({ hxFRRsFiles: { Attachments: names.map(DisplayName => ({ DisplayName, Value: 'data-' + DisplayName })) },
        hxFRRsWhen: { SelectedDate: new Date(2026, 10, 2) } });
      for (const k of ['Note', 'Who', 'What', 'Where', 'Why', 'Cost']) w.field('hxFRRs' + k, k === 'Cost' ? '66' : 'Sample change');
    }
    return { ...w, submit: () => w.fx(action === 'invoice' ? 'hxNFNext' : 'hxFRRsSend'), prior: request.Status };
  }
  for (const action of ['invoice', 'resubmit'] as const) {
    it.each(['throw', '0'])('keeps the ' + action + ' draft and history unchanged after %s', result => {
      const w = start(action, ['only.pdf']);
      w.flow.save = () => { if (result === 'throw') throw Error('Upload failed'); return result; };
      w.submit();
      expect(w.files).toHaveLength(1);
      expect(w.data(FIN)[0].Status).toBe(w.prior);
      expect(w.data(HISTORY)).toHaveLength(0);
      expect(w.rt.notifications.map(n => n.type)).toContain('error');
      expect(w.rt.notifications.map(n => n.type)).not.toContain('success');
      if (action === 'invoice') expect(w.col('colNRQ')).toHaveLength(1);
      else expect(w.rt.vars.get('varFRRsOpen')).toBe(true);
    });
    it.each(['before', 'during'])('stops ' + action + ' when the request is cancelled %s upload', timing => {
      const w = start(action, ['attachment.pdf']);
      const cancel = () => { w.data(FIN)[0] = { ...w.data(FIN)[0], Status: 'Cancelled' }; };
      if (timing === 'before') cancel();
      else w.flow.save = () => { cancel(); return '7101'; };
      w.submit();
      expect(w.files).toHaveLength(timing === 'before' ? 0 : 1);
      expect(w.data(FIN)[0].Status).toBe('Cancelled');
      expect(w.data(HISTORY)).toHaveLength(0);
      expect(w.rt.notifications.map(n => n.type)).toContain('error');
      expect(w.rt.notifications.map(n => n.type)).not.toContain('success');
    });
    it('retries only the missing file on ' + action + ' and posts exactly once', () => {
      const w = start(action, ['first.pdf', 'second.pdf']);
      w.flow.save = name => name.endsWith('first.pdf') ? '7001' : '0';
      w.submit();
      expect(w.data(FIN)[0].Status).toBe(w.prior);
      expect(w.data(HISTORY)).toHaveLength(0);
      expect(w.data(DOCUMENTS)).toHaveLength(1);
      w.flow.save = () => '7002';
      w.submit();
      expect(w.files).toHaveLength(3);
      expect(w.files[2].name).toMatch(/second\.pdf$/);
      expect(w.data(DOCUMENTS)).toHaveLength(2);
      expect(w.data(FIN)[0].Status).toBe(action === 'invoice' ? 'Invoiced' : 'Submitted');
      expect(w.data(HISTORY)).toMatchObject([{ ActionTaken: action === 'invoice' ? 'Add invoice' : 'Resubmit' }]);
      if (action === 'invoice') expect(w.col('colNRQ')).toHaveLength(0);
      else expect(w.rt.vars.get('varFRRsOpen')).toBe(false);
    });
  }
  describe.each(['Ordered', 'Invoiced', 'Paid'])('atomic visibility of an invoice batch on a %s request', status => {
    it.each(['second document', 'request status', 'history', 'lost reply'])('guards GSR after a failure at %s', fault => {
      const w = start('invoice', ['first.pdf', 'second.pdf'], status);
      w.set({ varFRSelID: 2401, varFRBusy: false });
      const evaluate = w.rt.evalExpr.bind(w.rt);
      let injected = false;
      let parentWrites = 0;
      // Simulate a failing list write, or a write whose acknowledgement never arrives.
      w.rt.evalExpr = (expr, scope) => {
        if (expr.type !== 'call' || expr.callee.type !== 'ident' ||
            expr.callee.name.toLowerCase() !== 'patch' || expr.args[0].type !== 'ident') return evaluate(expr, scope);
        const list = expr.args[0].name;
        if (!injected && (
          (fault === 'second document' && list === DOCUMENTS && (evaluate(expr.args[1], scope) as Row)?.ID === 7002) ||
          (fault === 'request status' && list === FIN) ||
          (fault === 'history' && list === HISTORY)
        )) {
          injected = true;
          throw Error('Synthetic write failure');
        }
        const result = evaluate(expr, scope);
        if (list === FIN) parentWrites++;
        if (list === HISTORY && fault === 'lost reply' && !injected) {
          injected = true;
          throw Error('History saved but reply lost');
        }
        return result;
      };
      const canReceive = (doc: number) => w.rt.evalFormula('=CanMoveInvoice(' + doc + ', "GSR")');
      w.submit();
      expect(injected).toBe(true);
      expect(w.col('colNRQ')).toHaveLength(2);
      if (fault !== 'lost reply') {
        expect(w.data(HISTORY)).toHaveLength(0);
        expect(canReceive(7001)).toBe(false);
        expect(canReceive(7002)).toBe(false);
        expect(w.fx('hxFRInvId', 'Text')).toBeFalsy();
        w.rt.evalAction('=MoveInvoice(7001, "GSR", "Test", "2026-12-18")', {}, 'guarded GSR');
        expect(w.data(HISTORY)).toHaveLength(0);
      }
      w.submit();
      expect(w.col('colNRQ')).toHaveLength(0);
      expect(w.files).toHaveLength(2);
      expect(w.data(DOCUMENTS)).toHaveLength(2);
      expect(parentWrites).toBe(1);
      expect(w.data(HISTORY)).toMatchObject([{ FromStatus: status, ToStatus: 'Invoiced', ActionTaken: 'Add invoice' }]);
      expect(canReceive(7001)).toBe(true);
      expect(canReceive(7002)).toBe(true);
    });
  });
  it('retains an earlier payable invoice while a new file is still pending', () => {
    const w = start('invoice', ['first.pdf', 'second.pdf'], 'Invoiced');
    w.data(DOCUMENTS).push({ ID: 6990, RequestItemId: 2401, DocType: 'Invoice', InvoiceStatus: 'Invoice in', IsTest: true });
    w.set({ varFRSelID: 2401 });
    w.flow.save = name => name.endsWith('first.pdf') ? '7001' : '0';
    w.submit();
    expect(w.rt.evalFormula('=CanMoveInvoice(6990, "GSR")')).toBe(true);
    expect(w.rt.evalFormula('=CanMoveInvoice(7001, "GSR")')).toBe(false);
    expect(w.data(HISTORY)).toHaveLength(0);
  });
  it('requires the owner to confirm abandonment and keeps their saved draft documents', () => {
    const draft = { ID: 2450, Status: 'Draft', 'Request ID': 'FCR-NEW', 'Requested By Email': person.Email, IsTest: true };
    const w = desk({ role: 'unit', requests: [draft] });
    w.set({ varFRSelID: 2450, varNRSending: false });
    w.data(DOCUMENTS).push({ ID: 991, RequestItemId: 2450, DocType: 'Quote', IsTest: true });
    w.fx('hxFRWithdraw');
    expect(w.data(FIN)[0].Status).toBe('Draft');
    expect(w.data(HISTORY)).toHaveLength(0);
    w.fx('hxFRWithdraw');
    expect(w.data(FIN)[0].Status).toBe('Cancelled');
    expect(w.data(HISTORY)).toHaveLength(1);
    expect(w.data(DOCUMENTS)).toMatchObject([{ ID: 991, RequestItemId: 2450 }]);
  });
  it('allows a corrected resubmission without an optional attachment', () => {
    const w = start('resubmit', []);
    w.submit();
    expect(w.files).toHaveLength(0);
    expect(w.data(FIN)[0].Status).toBe('Submitted');
    expect(w.data(HISTORY)).toMatchObject([{ ActionTaken: 'Resubmit' }]);
  });
});
