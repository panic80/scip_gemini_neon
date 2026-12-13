import { afterEach, describe, expect, it } from 'vitest';
import {
  BILLS, DOCUMENTS, LINES, RECEIPTS, bill, line, openDesk, receipt,
} from './g4xg8-workflow.testkit';

const sessions: ReturnType<typeof openDesk>[] = [];
function review(options: Parameters<typeof openDesk>[0] = {}) {
  const w = openDesk({ role: 'unit', bills: [], lines: [], ...options });
  sessions.push(w);
  return w;
}
afterEach(() => {
  for (const w of sessions.splice(0)) {
    expect(w.rt.diagnostics).toEqual([]);
    expect(w.errors).toEqual([]);
    expect(w.mail).toEqual([]);
  }
});

describe('receipt review before filing', () => {
  it('uses native text for classic review buttons and keeps labels on the input fields', () => {
    const w = review();
    for (const action of ['Cancel', 'Receipt', 'Declaration', 'Page', 'Back', 'Next', 'Return', 'Exit']) {
      const props = w.rt.controlNodes.get('agcRev' + action)!.properties;
      expect(props.AccessibleLabel).toBeUndefined();
      expect(props.Text).toBeTruthy();
      expect(props.Text).not.toBe('=""');
    }
    for (const input of ['Month', 'Date', 'Total', 'Tax', 'Litres', 'Card', 'Station', 'Trans']) {
      expect(w.rt.controlNodes.get('agcRev' + input)!.properties.AccessibleLabel).toBeTruthy();
    }
  });

  it.each(['unit', 'fmc'] as const)('lets %s correct the fields and choose a month before saving once', role => {
    const w = review({ role });
    w.flow.read = () => ({ pages: 1, read: [{ page: 1, kind: 'Receipt', vdate: '2026-10-09',
      vtotal: 65.99, vlit: 42.101, vhst: 7.99, vcard: '0042', vstation: 'Misread', vtrans: 'TX1' }] });
    w.stage(['original.pdf']);
    w.reviewInputs();
    expect(w.fx('agcReview', 'Visible')).toBe(true);
    expect(w.fx('agcPgDone', 'Visible')).toBe(false);
    expect(w.fx('agcRevMonth', 'Default')).toBe('2026-12');
    expect(w.fx('agcRevStation', 'Default')).toBe('Misread');
    expect(w.rt.evalNamedFormula('ariReviewIssue')).toBe('');
    expect(w.files).toEqual([]);
    expect(w.data(RECEIPTS)).toEqual([]);
    expect(w.matches).toEqual([]);
    for (const [name, value] of Object.entries({ Month: '2026-11', Date: '2026-11-09', Total: '99.54',
      Litres: '48.125', Tax: '11.45', Station: 'North Fuel', Card: '0078', Trans: 'TX-2' })) {
      w.field('agcRev' + name, value);
    }
    w.fx('agcRevNext');
    expect(w.files).toMatchObject([{ meta: { RequestRef: 'ARI-0001-2026-11-test', IsTest: true } }]);
    expect(w.data(RECEIPTS)).toMatchObject([{ Kind: 'Receipt', Status: 'Waiting', BillMonth: '2026-11',
      RDate: '2026-11-09', RTotal: 99.54, RLitres: 48.125, RHst: 11.45, RCard: '0078', RStation: 'North Fuel',
      RTrans: 'TX-2', DocId: 7001, PageNo: 1, Pages: 1 }]);
    expect(w.data(RECEIPTS)[0].GSRDate).toBeFalsy();
    expect(w.data(RECEIPTS)[0].GSRByEmail).toBeFalsy();
    expect(w.data(RECEIPTS)[0].GSRAt).toBeFalsy();
    w.fx('agcRevNext');
    expect(w.files).toHaveLength(1);
    expect(w.data(RECEIPTS)).toHaveLength(1);
  });

  it('discards an entire review, including changes and the temporary progress record', () => {
    const w = review();
    w.stage(['first.pdf', 'second.pdf']);
    w.reviewInputs();
    w.fx('agcRevNext');
    expect(w.rt.evalNamedFormula('ariReviewPosition')).toBe(2);
    expect(w.data(DOCUMENTS)).toHaveLength(0);
    w.fx('agcRevCancel');
    expect(w.rt.vars.get('varAriPgOn')).toBe(false);
    for (const key of ['colAriStage', 'colAriQ', 'colAriStageDocs', 'colAriStageOrder']) expect(w.col(key)).toEqual([]);
    expect(w.data('G4xG8 Job Progress')).toEqual([]);
    expect(w.files).toEqual([]);
    expect(w.data(RECEIPTS)).toEqual([]);
    expect(w.matches).toEqual([]);
  });

  it('copies a mixed original once per chosen month and keeps page and part references', () => {
    const w = review();
    w.flow.read = () => ({ pages: 2, read: [
      { page: 1, kind: 'Receipt', vdate: '2026-10-05', vtotal: 34, part: 1, parts: 2, box: 'A' },
      { page: 1, kind: 'Declaration', vdate: '2026-10-08', vtotal: 36, part: 2, parts: 2, box: 'B' },
      { page: 2, kind: 'Receipt', vdate: '2026-11-04', vtotal: 56 },
    ] });
    w.stage(['mixed.pdf']);
    expect(w.col('colAriStage').map(r => r.BillMonth)).toEqual(['2026-10', '2026-10', '2026-11']);
    expect(w.files).toEqual([]);
    w.reviewInputs();
    w.field('agcRevTotal', '35.74');
    w.fx('agcRevNext');
    w.reviewInputs();
    expect(w.fx('agcPgPdf', 'Page')).toBe(1);
    w.fx('agcRevBack');
    expect(w.fx('agcRevTotal', 'Default')).toBe('35.74');
    w.reviewInputs();
    w.fx('agcRevNext');
    w.reviewInputs();
    w.fx('agcRevNext');
    w.reviewInputs();
    expect(w.fx('agcPgPdf', 'Page')).toBe(2);
    expect(w.html('agcPgPrevHdr')).toBe('mixed.pdf · page 2 of 2');
    expect(w.data(RECEIPTS)).toHaveLength(0);
    expect(w.files).toHaveLength(0);
    expect(w.fx('agcRevNext', 'Text')).toBe('Save all (3)');
    w.field('agcRevMonth', '2026-12');
    w.fx('agcRevNext');
    expect(w.files.map(f => f.meta.RequestRef)).toEqual(['ARI-0001-2026-10-test', 'ARI-0001-2026-12-test']);
    expect(w.data(RECEIPTS)).toMatchObject([
      { DocId: 7001, BillMonth: '2026-10', PageNo: 1, Part: 1, RTotal: 35.74, Box: 'A' },
      { DocId: 7001, BillMonth: '2026-10', PageNo: 1, Part: 2, Kind: 'Declaration', Box: 'B' },
      { DocId: 7002, BillMonth: '2026-12', PageNo: 2, RDate: '2026-11-04' },
    ]);
  });

  it('handles two unrelated files and lets a receiver change a misclassified document', () => {
    const w = review();
    w.flow.read = name => ({ pages: 1, read: [
      { kind: 'Receipt', page: 1, vdate: name.includes('one') ? '2026-10-17' : '2026-12-19', vtotal: 45 },
    ] });
    w.stage(['one.pdf', 'two.pdf']);
    expect(w.col('colAriStage').map(r => r.BillMonth)).toEqual(['2026-12', '2026-12']);
    w.reviewInputs();
    w.fx('agcRevDeclaration');
    w.fx('agcRevNext');
    expect(w.html('agcPgPrevHdr')).toBe('two.pdf · page 1 of 1');
    w.reviewInputs();
    w.fx('agcRevNext');
    expect(w.files).toHaveLength(2);
    expect(w.data(RECEIPTS)).toMatchObject([{ Kind: 'Declaration', DocId: 7001 }, { Kind: 'Receipt', DocId: 7002 }]);
  });

  it('requires manual correction when no usable date or amount was read', () => {
    const w = review();
    w.flow.read = () => ({ pages: 1, read: [] });
    w.stage(['unclear.pdf']);
    w.reviewInputs();
    expect(w.fx('agcRevNext', 'DisplayMode')).toBe('Disabled');
    w.fx('agcRevNext');
    expect(w.files).toEqual([]);
    w.field('agcRevDate', '2026-12-01');
    w.field('agcRevTotal', '45.34');
    w.fx('agcRevNext');
    expect(w.data(RECEIPTS)).toMatchObject([{ RTotal: 45.34, RDate: '2026-12-01', Status: 'Waiting' }]);
  });

  it.each([
    ['Month', '2027-02'], ['Month', '2026-13'], ['Month', '2026-00'], ['Date', '2026-02-29'],
    ['Total', '0'], ['Total', '12.999'], ['Litres', '-1'], ['Tax', '67'], ['Card', 'no'],
  ])('rejects invalid %s = %s even if the save handler is invoked directly', (field, value) => {
    const w = review();
    w.stage(['sample.pdf']);
    w.reviewInputs();
    w.field('agcRev' + field, value);
    expect(w.fx('agcRevNext', 'DisplayMode')).toBe('Disabled');
    w.fx('agcRevNext');
    expect(w.files).toEqual([]);
    expect(w.data(RECEIPTS)).toEqual([]);
  });

  it('keeps closed months readable and stops evidence at intake and after a stale review', () => {
    const w = review({ bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [receipt(12, true, true)] });
    w.openUpload();
    expect(w.fx('agcUp', 'Visible')).toBe(false);
    expect(w.fx('agcClosedMonth', 'Visible')).toBe(true);
    expect(w.html('agcClosedMonth')).toContain('closed for 2026-12');
    w.stage(['too-late.pdf']);
    expect(w.col('colAriStage')).toEqual([]);
    const x = review();
    x.stage(['new.pdf']);
    x.reviewInputs();
    x.data(BILLS).push(bill(12, 'Paid'));
    x.data(LINES).push(line(12, true));
    x.data(RECEIPTS).push(receipt(12, true, true));
    x.rt.invalidateCache();
    expect(x.fx('agcRevNext', 'DisplayMode')).toBe('Disabled');
    x.fx('agcRevNext');
    expect(x.files).toHaveLength(0);
    expect(x.data(RECEIPTS)).toHaveLength(1);
  });

  it('retains originals across a record failure and retries only the unsaved row', () => {
    const w = review();
    w.flow.read = () => ({ pages: 2, read: [
      { kind: 'Receipt', page: 1, vdate: '2026-12-01', vtotal: 30 },
      { kind: 'Receipt', page: 2, vdate: '2026-12-05', vtotal: 32 },
    ] });
    w.stage(['fuel.pdf']);
    const add = w.data(RECEIPTS).push;
    w.data(RECEIPTS).push = (...rows) => {
      if (rows[0].PageNo === 2) throw Error('record storage offline');
      return add.apply(w.data(RECEIPTS), rows);
    };
    w.reviewAll();
    w.data(RECEIPTS).push = add;
    expect(w.files).toHaveLength(1);
    expect(w.data(RECEIPTS)).toHaveLength(1);
    expect(w.fx('agcPgDone', 'Text')).toBe('Retry');
    w.fx('agcPgDone');
    w.fx('agcTimer', 'OnTimerEnd');
    expect(w.files).toHaveLength(1);
    expect(w.data(RECEIPTS).map(r => r.PageNo)).toEqual([1, 2]);
    expect(w.fx('agcPgDone', 'Text')).toBe('Done');
  });

  it.each(['owner', 'role', 'unit', 'access', 'file'] as const)('prevents a stale %s from saving', change => {
    const w = review();
    w.stage(['original.pdf']);
    w.reviewInputs();
    if (change === 'owner') w.set({ varAriDropOwner: 'other@example.invalid' });
    if (change === 'role') w.set({ varAriView: 'fmc' });
    if (change === 'unit') w.set({ varAriUnit: 'OTHER' });
    if (change === 'access') w.put('colUnits', []);
    if (change === 'file') w.set({ agcUp: { Attachments: [{ DisplayName: 'replaced.pdf', Value: '' }] } });
    w.fx('agcRevNext');
    expect(w.files).toEqual([]);
    expect(w.data(RECEIPTS)).toEqual([]);
  });
});
