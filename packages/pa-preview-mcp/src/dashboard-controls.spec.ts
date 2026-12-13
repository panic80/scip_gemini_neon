import { afterEach, describe, expect, it } from 'vitest';
import { bill, line, openDesk, receipt, type Row } from './g4xg8-workflow.testkit';

const sessions: ReturnType<typeof openDesk>[] = [];

function open(options: Parameters<typeof openDesk>[0] = {}) {
  const w = openDesk(options);
  sessions.push(w);
  const atWidth = (name: string, property: string, width: number) => {
    const self = w.rt.controlNodes.get(name)!;
    const parent = { Width: width, Height: 800 };
    return w.rt.evalFormula(self.properties[property], { self, parent }, name + '.' + property);
  };
  return { ...w, atWidth };
}

afterEach(() => {
  for (const w of sessions.splice(0)) {
    expect(w.rt.diagnostics).toEqual([]);
    expect(w.errors).toEqual([]);
    expect(w.mail).toEqual([]);
  }
});

describe('ARI receipt review', () => {
  it('keeps filter counts consistent with the rows shown for each month', () => {
    const w = open({
      role: 'unit',
      lines: [line(12, true), { ...line(12), ID: 9113, RowNo: 2 }],
      receipts: [
        receipt(12, true), { ...receipt(12), ID: 913 }, receipt(11),
        { ...receipt(12), ID: 914, RDate: '' },
      ],
    });
    for (const [control, label, ids] of [
      ['All', 'All 4', [9112, 9113, 913, 914]],
      ['Act', 'Action 3', [9112, 9113, 914]],
      ['Rdy', 'Ready 1', [913]],
      ['Oth', 'Other months 1', [911]],
    ] as const) {
      const name = 'hxAYFlt' + control + '_1';
      w.fx(name);
      expect(w.fx(name, 'Text')).toBe(label);
      expect(w.rt.evalNamedFormula('ariFltHasRows')).toBe(true);
      const rows = w.fx('hxAYLines_1', 'Items') as Row[];
      expect(rows.map((row) => row.ID)).toEqual(ids);
    }
  });

  it('cycles through parts of one page without changing the selected transaction', () => {
    const left: Row = { ...receipt(12, true), Part: 1, Parts: 2, Box: '0,0,0.45,1' };
    const right = { ...left, ID: 913, Part: 2, Box: '0.55,0,1,1' };
    const w = open({
      role: 'unit',
      receipts: [right, { ...left, ID: 914, PageNo: 2 }, left],
      lines: [line(12, true)],
    });
    w.set({ varAriLine: 9112, varAriFix: left.ID });
    expect(w.html('hxAYPicCap_1')).toContain('receipt 1 of 2 (left)');
    expect(w.html('hxAYNoPic_1')).toContain('left of the page');
    expect(w.fx('hxAYFixGap_1', 'Text')).toBe('Receipt details · 1 of 2');
    w.fx('hxAYFixPrev_1');
    expect(w.rt.vars.get('varAriFix')).toBe(right.ID);
    expect(w.fx('hxAYFixGap_1', 'Text')).toBe('Receipt details · 2 of 2');
    expect(w.html('hxAYPicCap_1')).toContain('receipt 1 of 2 (left)');
    w.fx('hxAYFixNext_1');
    expect(w.rt.vars.get('varAriFix')).toBe(left.ID);
    expect(w.rt.vars.get('varAriLine')).toBe(9112);
  });

  it('sorts waiting receipts by date and ID, with undated receipts last, within the filing month', () => {
    const base = receipt(12);
    const w = open({ receipts: [
      { ...base, ID: 913, RDate: '' }, receipt(11), { ...base, ID: 915, Status: 'Skipped' },
      { ...base, ID: 914 }, base, { ...base, ID: 916, RDate: '2026-12-01' },
    ] });
    w.set({ varAriFix: 916 });
    expect(w.fx('hxAYFixNext_1', 'DisplayMode')).toBe('Edit');
    for (const id of [912, 914, 913, 916]) {
      w.fx('hxAYFixNext_1');
      expect(w.rt.vars.get('varAriFix')).toBe(id);
    }
    w.put('colAriRec', [base]);
    w.set({ varAriFix: base.ID });
    expect(w.fx('hxAYFixPrev_1', 'DisplayMode')).toBe('Disabled');
    expect(w.fx('hxAYFixNext_1', 'DisplayMode')).toBe('Disabled');
  });

  it.each(['unit', 'fmc'] as const)('keeps paid bill GSR controls scoped to pending unit work for %s', (role) => {
    const w = open({ role, bills: [bill(12, 'Paid')], lines: [line(12, true)], receipts: [receipt(12, true)] });
    w.set({ varAriLine: 9112 });
    const inputs = ['hxAYGsrName_1', 'hxAYGsrDate_1', 'hxAYGsrSave_1'];
    expect(w.fx('hxAYGsrLbl_1', 'Visible')).toBe(true);
    for (const name of inputs) expect(w.fx(name, 'Visible')).toBe(role === 'unit');
    w.put('colAriRec', [receipt(12, true, true)]);
    for (const name of inputs) expect(w.fx(name, 'Visible')).toBe(false);
    w.put('colAriRec', [{ ...receipt(12, true), Kind: 'Declaration' }]);
    expect(w.fx('hxAYGsrLbl_1', 'Visible')).toBe(false);
  });

  it('uses the latest version of each pack file and omits the cover from signing attachments', () => {
    const w = open({ bills: [{ ...bill(12), PackDocId: 3 }] });
    w.put('colAriFiles', [
      { ID: 1, Name: 'receipt.pdf', DocType: 'ARI pack' },
      { ID: 2, Name: 'receipt.pdf', DocType: 'ARI pack' },
      { ID: 3, Name: 'cover.pdf', DocType: 'ARI pack' },
      { ID: 4, Name: 'sample.pdf', DocType: 'Receipt' },
    ]);
    expect(w.fx('hxAYRail_1', 'Items')).toMatchObject([{ ID: 3 }, { ID: 2 }]);
    expect(w.fx('hxAYSignDocs_1', 'Items')).toMatchObject([{ ID: 2 }]);
  });
});

describe('Dashboard controls', () => {
  it('synchronizes the selected language across screens', () => {
    const w = open();
    w.set({ varDOALanguage: null });
    expect(w.fx('hxADEN', 'Fill')).toBe('#14253B');
    w.fx('hxADFR');
    expect(w.fx('hxWLFR', 'Fill')).toBe('#14253B');
    expect(w.fx('hxWLEN', 'Color')).toBe('#33465E');
    w.fx('hxWLEN');
    expect(w.fx('hxADEN', 'Color')).toBe('#FFFFFF');
    expect(w.fx('hxADFR', 'Fill')).toBe('#FFFFFF');
  });

  it.each([true, false])('reserves mobile space only for the active test bar (test = %s)', (test) => {
    const w = open({ test });
    for (const [width, bar, buttons] of [[899, 899, 204], [900, 168, 146], [1199, 168, 146], [1200, 192, 170]]) {
      w.rt.appWidth = width;
      w.rt.invalidateCache();
      expect(w.atWidth('hxADRoot', 'Height', width)).toBe(width < 900 && test ? 752 : 800);
      expect(w.atWidth('hxADTstBar', 'Width', width)).toBe(bar);
      expect(w.atWidth('hxWLTstBtns', 'Width', width)).toBe(buttons);
    }
  });

  it.each([true, false])('keeps navigation above the desktop test bar and scrollable (test = %s)', test => {
    const w = open({ test });
    const rails = ['AD', 'DH', 'DV', 'FR', 'ID', 'IO', 'RF', 'UL', 'WC', 'WL'];
    for (const width of [390, 899, 900, 1280, 1506]) {
      w.rt.appWidth = width;
      w.rt.invalidateCache();
      const reserved = test && width >= 900;
      for (const prefix of rails) {
        const rail = 'hx' + prefix + 'Rail';
        const nav = 'hx' + prefix + 'Nav';
        expect(w.fx(rail, 'PaddingBottom')).toBe(reserved ? 106 : 12);
        const gallery = w.rt.controlNodes.get(nav)!;
        // Studio omits ShowScrollbar when it has the native default of true.
        expect(gallery.properties.ShowScrollbar ?? '=true').toBe('=true');
        expect(gallery.properties.TemplateSize).toBe('=NavRowHeight(Self.Height)');
        const row = w.rt.controlNodes.get(nav + 'Btn')!;
        const height = w.rt.evalFormula(row.properties.Height, { self: row, parent: { Width: 192, Height: 520, TemplateHeight: 37 } });
        expect(height).toBe(33);
      }
      const rowSize = (available: number) => Number(w.rt.evalFormula('=NavRowHeight(' + available + ')'));
      expect(rowSize(130)).toBe(width < 700 ? 48 : width < 900 ? 40 : 34);
      expect(rowSize(900)).toBe(width < 700 ? 48 : 40);
      if (width >= 900) {
        const count = (w.rt.evalNamedFormula('navItems') as Row[]).length;
        const available = 702 - 76 - (reserved ? 106 : 12);
        expect(rowSize(available)).toBe(Math.max(34, Math.min(40, Math.floor(available / count))));
      }
    }
  });

  it('uses the active FIN attachment for image controls and respects preview visibility', () => {
    const w = open();
    w.set({
      varNRStep: 2, varNRPath: '645', varNRPrev: 'preview',
      hxNFFFile: { AttachmentsCount: 1, Attachments: [{ DisplayName: 'form.PDF' }] },
      hxNFQFile: { AttachmentsCount: 1, Attachments: [{ DisplayName: 'quote.png' }] },
    });
    const card = (width: number) => w.atWidth('hxNFDocCard', 'Visible', width);
    expect(card(1099)).toBe(false);
    expect(card(1100)).toBe(true);
    expect(w.fx('hxNFZmOut', 'Visible')).toBe(false);
    w.set({ varNRPath: 'quote' });
    expect(w.fx('hxNFZmOut', 'Visible')).toBe(true);
    w.set({ varNFShowPrev: false });
    expect(card(1100)).toBe(false);
    expect(w.atWidth('hxNFPrevTgl', 'Visible', 1100)).toBe(true);
    w.set({ varNFShowPrev: true, hxNFQFile: { AttachmentsCount: 0, Attachments: [] } });
    expect(card(1100)).toBe(false);
  });
});
