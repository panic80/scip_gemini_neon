import { afterEach, describe, expect, it } from 'vitest';
import {
  BILLS,
  LINES,
  RECEIPTS,
  ariScreens,
  deskScreen,
  uploadScreen,
  bill,
  invoice,
  line,
  monthOf,
  openDesk,
  receipt,
  sheet,
} from './g4xg8-workflow.testkit';

const pdf = 'data:application/pdf;base64,JVBERi0xLjcK';
const sessions: ReturnType<typeof openDesk>[] = [];

afterEach(() => {
  for (const w of sessions.splice(0)) {
    expect(w.rt.diagnostics).toEqual([]);
    expect(w.errors).toEqual([]);
    expect(w.mail).toEqual([]);
  }
});

// Exercise the app's navigation and Power Fx with the desk's mocked flow boundaries.
// The preview supplies attachment inputs and advances the upload timer.
describe('ARI guided calendar upload', () => {
  function open(options: Parameters<typeof openDesk>[0] = {}) {
    const w = openDesk({ role: 'unit', ...options });
    sessions.push(w);
    w.openUpload();
    const control = (name: string, property = 'OnSelect') => w.fx('agc' + name, property);
    const replaceFiles = (files: { DisplayName: string; Value: string }[], monthly = false) => {
      w.set({
        agcUp: { Attachments: monthly ? [] : files },
        agcUpS: { Attachments: monthly ? files : [] },
      });
    };
    const attach = (monthly = false, name = monthly ? 'invoice.pdf' : 'fuel.pdf', value = pdf) =>
      replaceFiles([{ DisplayName: name, Value: value }], monthly);
    const tick = (times = 1) => {
      for (let i = 0; i < times; i++) control('Timer', 'OnTimerEnd');
    };
    return { ...w, control, attach, replaceFiles, tick };
  }

  it('ships only guided upload and the desk, with no design switcher', () => {
    const w = open();
    expect(ariScreens).toEqual([deskScreen, uploadScreen]);
    expect(w.rt.activeScreen).toBe(uploadScreen);
    expect(w.rt.evalNamedFormula('navCur')).toBe('ariup');
    const trays = [...w.rt.controlNodes.values()]
      .filter((c) => /^(agc|hxAY)/.test(c.name) && c.control.includes('Attachments@'))
      .map((c) => c.name)
      .sort();
    expect(trays).toEqual(['agcUp', 'agcUpS']);
    for (const name of ['agcA', 'agcB', 'agcC', 'agcD']) {
      expect(w.rt.controlNodes.has(name), name).toBe(false);
    }
  });

  it('keeps month dots and summary counts aligned when a receipt moves to a different bill', () => {
    const w = open({
      bills: [bill(12)],
      receipts: [
        { ...receipt(10), BillId: 9012 },
        receipt(11), // No bill yet. Use the unit's selected filing month.
        { ...receipt(9), BillId: 9008 }, // A missing bill also falls back to the original month.
      ],
    });
    for (const [month, count] of [
      ['M10', 0],
      ['M12', 1],
      ['M11', 1],
      ['M09', 1],
    ] as const) {
      w.control(month);
      expect(String(w.control(month, 'Text')).includes('•'), month).toBe(count > 0);
      expect(w.html('agcCounts')).toMatch(new RegExp('^' + count + ' Receipts '));
    }
  });

  it('selects every invoice month directly and returns to the current bill and lines', () => {
    const w = open({ bills: [bill(11), bill(12)], lines: [line(11), line(12)] });
    for (let m = 1; m <= 12; m++) {
      const key = 'M' + String(m).padStart(2, '0');
      expect(w.control(key, 'DisplayMode')).toBe('Edit');
      w.control(key);
      expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(m));
      expect(w.control(key, 'Tooltip')).toContain('selected');
      expect(w.col('colAriLines').map((l) => l.ID)).toEqual(m < 11 ? [] : [9100 + m]);
    }
    w.control('PrevYear');
    expect(w.rt.vars.get('varAriUpMonth')).toBe('2025-12');
    expect(w.col('colAriLines')).toEqual([]);
    w.control('Today');
    expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(12));
    expect(w.rt.vars.get('varAriBill')).toBe(9012);
    expect(w.col('colAriLines').map((l) => l.ID)).toEqual([9112]);
  });

  it('marks months with a bill or a filed original for this unit and test mode only', () => {
    const w = open();
    w.put('colAriRec', [
      receipt(11),
      { ...receipt(10), Status: 'Removed' },
      { ...receipt(9), Status: 'Skipped' },
      { ...receipt(8), DocId: 0 },
      { ...receipt(7), UnitKey: 'OUTSIDE' },
      { ...receipt(6), IsTest: false },
    ]);
    w.put('colAriBills', [bill(12), { ...bill(5), UnitKey: 'OUTSIDE' }, bill(4, 'Open', false)]);
    for (let m = 1; m <= 12; m++) {
      const key = 'M' + String(m).padStart(2, '0');
      expect(String(w.control(key, 'Text')).includes('•')).toBe(m === 11 || m === 12);
    }
    w.control('PrevYear');
    expect(w.control('M11', 'Text')).not.toContain('•');
    expect(w.control('M12', 'Text')).not.toContain('•');
  });

  it('freezes the calendar when files have been added', () => {
    const w = open();
    w.control('M11');
    w.attach();
    for (const key of ['ChooseMonth', 'PrevYear', 'NextYear', 'M12', 'Today']) {
      expect(w.control(key, 'DisplayMode')).toBe('Disabled');
      w.control(key);
      expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(11));
    }
  });

  it('keeps the selected bill and review state until the upload queue is idle', () => {
    const w = open({ bills: [bill(11), bill(12)], lines: [line(11), line(12)] });
    const review = {
      varAriLine: 9112, varAriFix: 912, varAriPrev: 'original.pdf',
      varAriPack: 'pack.pdf', varAriPackTry: 2, varAriSimpleFlt: 'missing',
    };
    w.set(review);
    w.put('colAriFiles', [{ ID: 12 }]);
    for (const [key, value] of Object.entries({
      varAriQn: 1, varAriBusy: 'reading', varAriPgOn: true, varAGCSend: true,
    })) {
      const previous = w.rt.vars.get(key);
      w.set({ [key]: value });
      for (const action of ['M11', 'PrevYear', 'NextYear', 'Today']) {
        expect(w.control(action, 'DisplayMode'), key).toBe('Disabled');
        w.control(action);
        expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(12));
        expect(w.rt.vars.get('varAriBill')).toBe(9012);
        for (const [name, expected] of Object.entries(review)) expect(w.rt.vars.get(name)).toBe(expected);
        expect(w.col('colAriFiles')).toEqual([{ ID: 12 }]);
      }
      w.set({ [key]: previous });
    }
    w.control('M11');
    expect(w.rt.vars.get('varAriBill')).toBe(9011);
    expect(w.rt.vars.get('varAriSimpleFlt')).toBe('all');
    for (const key of ['varAriLine', 'varAriFix', 'varAriPrev', 'varAriPack', 'varAriPackTry']) {
      expect(w.rt.vars.get(key), key).toBeNull();
    }
    expect(w.col('colAriFiles')).toEqual([]);
    expect(w.col('colAriLines').map((row) => row.ID)).toEqual([9111]);
  });

  it.each(['unit', 'fmc'] as const)(
    'keeps uploads in reach and expands the month grid on a phone for %s',
    (role) => {
      const w = open({ role });
      if (role === 'fmc') {
        expect(w.control('Up', 'Visible')).toBe(true);
        w.control('Monthly');
      }
      const prop = (suffix: string, key: string, width: number) => {
        const self = w.rt.controlNodes.get('agc' + suffix)!;
        const parent = { Width: width, Height: w.rt.appHeight };
        return w.rt.evalFormula(self.properties[key], { self, parent }, self.name + '.' + key);
      };
      const measure = (suffix: string, parentWidth: number) => {
        const rect = {
          width: Number(prop(suffix, 'Width', parentWidth)),
          height: Number(prop(suffix, 'Height', parentWidth)),
          x: Number(prop(suffix, 'X', parentWidth)),
          y: Number(prop(suffix, 'Y', parentWidth)),
        };
        // Guided controls position themselves relative to the form.
        w.rt.updateControlMetrics('agc' + suffix, rect);
        return rect.y + rect.height;
      };
      const sizes = [320, 375, 390, 430, 540, 768, 879, 880, 915, 916, 1021, 1022, 1366].map((width) => [
        width,
        844,
      ]);
      sizes.push([375, 667], [360, 720]);
      for (const [width, height] of sizes) {
        w.rt.appWidth = width;
        w.rt.appHeight = height;
        const inner = Number(prop('Surface', 'Width', width));
        const showPicker = inner < 990;
        expect(prop('ChooseMonth', 'Visible', inner)).toBe(showPicker);
        expect(prop('M11', 'Visible', inner)).toBe(!showPicker);
        expect(prop('Year', 'Visible', inner)).toBe(!showPicker);
        const tray = role === 'unit' ? 'Up' : 'UpS';
        expect(w.control(tray, 'Visible')).toBe(true);
        const cardBottom = measure('Form', inner);
        const bottom = measure(tray, inner);
        expect(bottom).toBeLessThanOrEqual(cardBottom);
        const header = Number(prop('Top', 'Height', width));
        expect(bottom + header).toBeLessThanOrEqual(height);
        if (height < 760) {
          // Keep the attach action and the automatic-upload notice in sight on a short phone.
          const noteTop = Number(prop('Automatic', 'Y', inner));
          expect(noteTop).toBeGreaterThanOrEqual(bottom + 8);
          expect(noteTop + 20 + header).toBeLessThanOrEqual(height);
          expect(measure('Intro', inner)).toBeLessThanOrEqual(Number(prop('Form', 'Y', inner)));
        }
        if (showPicker) w.control('ChooseMonth');
        expect(prop('M11', 'Visible', inner)).toBe(true);
        expect(prop('Year', 'Visible', inner)).toBe(true);
        expect(prop('MonthLegend', 'Visible', inner)).toBe(true);
        const columns = showPicker ? 3 : 4;
        const firstX = Number(prop('M01', 'X', inner));
        const firstY = Number(prop('M01', 'Y', inner));
        const cellWidth = Number(prop('M01', 'Width', inner));
        expect(firstX).toBeGreaterThanOrEqual(0);
        expect(cellWidth).toBeGreaterThan(0);
        expect(firstX + columns * (cellWidth + 8) - 8).toBeLessThanOrEqual(inner);
        for (let index = 0; index < 12; index++) {
          const month = 'M' + String(index + 1).padStart(2, '0');
          expect(prop(month, 'Width', inner), month).toBeCloseTo(cellWidth);
          expect(prop(month, 'X', inner), month).toBeCloseTo(firstX + (index % columns) * (cellWidth + 8));
          expect(prop(month, 'Y', inner), month).toBe(firstY + Math.floor(index / columns) * (showPicker ? 49 : 46));
        }
        if (!showPicker) continue;
        const expandedBottom = measure('Form', inner);
        expect(expandedBottom).toBeGreaterThan(cardBottom);
        const lastRow = measure('M12', inner);
        expect(lastRow).toBeLessThanOrEqual(Number(prop(tray, 'Y', inner)));
        const surfaceBottom = measure('Summary', inner);
        expect(Number(prop('Surface', 'Height', width))).toBeGreaterThanOrEqual(surfaceBottom);
        w.control('M11');
        expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(11));
        expect(prop('M11', 'Visible', inner)).toBe(false);
        expect(measure('Form', inner)).toBe(cardBottom);
        expect(prop('ChooseMonth', 'Text', inner)).toContain('November 2026');
        w.control('ChooseMonth');
        expect(prop('Today', 'Visible', inner)).toBe(true);
        w.control('Today');
        expect(prop('ChooseMonth', 'Text', inner)).toContain('December 2026');
        expect(prop('M11', 'Visible', inner)).toBe(false);
      }
    },
  );

  it.each([true, false])('keeps monthly PDFs and role changes out of unit intake (test = %s)', (test) => {
    const w = open({ test });
    expect(w.control('Up', 'Visible')).toBe(true);
    expect(w.control('Up', 'DisplayMode')).toBe('Edit');
    expect(w.control('UpS', 'Visible')).toBe(false);
    expect(w.control('GsrBy', 'Visible')).toBe(true);
    expect(w.control('ViewFMC', 'Visible')).toBe(false);
    w.control('ViewFMC');
    w.control('Monthly');
    expect(w.rt.vars.get('varAriView')).toBe('unit');
    expect(w.control('UpS', 'Visible')).toBe(false);
    w.flow.read = () => ({ pages: 1, read: [{ kind: 'Invoice', page: 1 }] });
    w.attach();
    w.tick(4);
    expect(w.col('colAriQ')[0]?.St).toBe('rejected');
    expect(w.files).toHaveLength(0);
    expect(w.data(RECEIPTS)).toHaveLength(0);
  });

  it.each(['unit', 'fmc'] as const)(
    'keeps the %s role, unit, and invoice month on a round trip through the desk',
    (role) => {
      const w = open({ role, bills: [bill(11), bill(12)], lines: [line(11), line(12)] });
      expect(w.rt.evalFormula('=CountRows(Filter(navItems, K = "ariup"))')).toBe(1);
      w.control('M11');
      w.control('Desk');
      expect(w.rt.activeScreen).toBe(deskScreen);
      w.fx(deskScreen, 'OnVisible');
      expect(w.rt.vars.get('varAriBill')).toBe(9011);
      w.fx('hxAYNavUpload_1');
      expect(w.rt.activeScreen).toBe(uploadScreen);
      w.fx(uploadScreen, 'OnVisible');
      expect(w.rt.evalNamedFormula('navCur')).toBe('ariup');
      expect(w.rt.vars.get('varAriUnit')).toBe('TEST-UNIT');
      expect(w.rt.vars.get('varAriView')).toBe(role);
      expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(11));
      expect(w.rt.vars.get('varAriBill')).toBe(9011);
      expect(w.col('colAriLines').map((l) => l.ID)).toEqual([9111]);
    },
  );

  it.each(['fmc', 'unit'] as const)('opens the named tray from the empty %s months view only once', (role) => {
    const w = openDesk({ role, bills: [], lines: [] });
    sessions.push(w);
    const monthly = role === 'fmc';
    expect(w.fx('hxAYMonthsGoUp_1', 'Text')).toBe(monthly ? 'Upload activity sheet' : 'Upload receipts');
    w.fx('hxAYMonthsGoUp_1');
    expect(w.rt.activeScreen).toBe(uploadScreen);
    w.fx(uploadScreen, 'OnVisible');
    expect(w.fx('agcUpS', 'Visible')).toBe(monthly);
    expect(w.fx('agcUp', 'Visible')).toBe(!monthly);
    w.fx('agcDesk');
    w.fx(deskScreen, 'OnVisible');
    w.fx('hxAYNavUpload_1');
    w.fx(uploadScreen, 'OnVisible');
    expect(w.fx('agcUp', 'Visible')).toBe(true);
    expect(w.fx('agcUpS', 'Visible')).toBe(false);
  });

  it.each(['hxAYEmptyGoUp_1', 'hxAYGoUpload_1', 'hxAYNextTriage_1'])(
    'opens guided upload from an empty desk via %s',
    (name) => {
      const w = openDesk({ bills: [], lines: [] });
      sessions.push(w);
      w.fx(name);
      expect(w.rt.activeScreen).toBe(uploadScreen);
      w.fx(uploadScreen, 'OnVisible');
      expect(w.rt.evalNamedFormula('navCur')).toBe('ariup');
      expect(w.fx('agcUp', 'Visible')).toBe(true);
    },
  );

  it('crosses the year boundary with a valid month and stops one month ahead', () => {
    const w = open();
    w.control('NextYear');
    expect(w.rt.vars.get('varAriUpMonth')).toBe('2027-01');
    expect(w.control('M02', 'DisplayMode')).toBe('Disabled');
    w.control('M02');
    expect(w.rt.vars.get('varAriUpMonth')).toBe('2027-01');
    w.control('PrevYear');
    expect(w.rt.vars.get('varAriUpMonth')).toBe('2026-01');
  });

  it('scopes GSR follow-up to the selected month and opens it in the existing desk', () => {
    const w = open({
      bills: [bill(11, 'Paid'), bill(12)],
      lines: [line(11, true), line(12)],
      receipts: [receipt(11, true), receipt(12)],
    });
    w.control('M11');
    expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(11));
    expect(w.rt.vars.get('varAriBill')).toBe(9011);
    expect(w.col('colAriLines').map((l) => l.ID)).toEqual([9111]);
    expect(w.control('Desk', 'Text')).toMatch(/GSR/i);
    w.control('M12');
    expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(12));
    expect(w.control('Desk', 'Text')).not.toMatch(/GSR/i);
    w.control('M11');
    w.control('Desk');
    expect(w.rt.activeScreen).toBe(deskScreen);
    w.fx(deskScreen, 'OnVisible');
    expect(w.rt.vars.get('varAriSimpleMode')).toBe('ledger');
    expect(w.rt.vars.get('varAriBill')).toBe(9011);
  });

  it.each([true, false])('counts only originals filed for this unit and month (test = %s)', (test) => {
    const rows = [
      receipt(12),
      { ...receipt(12), Kind: 'Declaration' },
      { ...receipt(11), BillId: 9012 }, // A linked receipt follows its bill's invoice month.
      receipt(11),
      { ...receipt(12), BillId: 9011 },
      { ...receipt(12), Status: 'Removed' },
      { ...receipt(12), Status: 'Skipped' },
      { ...receipt(12), DocId: 0 },
      { ...receipt(12), Kind: 'Sheet' },
    ].map((row, i) => ({ ...row, ID: 1000 + i, DocId: row.DocId ? 5000 + i : 0, IsTest: test }));
    const foreign = [
      { ...receipt(12), ID: 1100, UnitKey: 'OUTSIDE', IsTest: test },
      { ...receipt(12), ID: 1101, Kind: 'Declaration', IsTest: !test },
    ];
    const w = open({
      test,
      bills: [bill(11, 'Open', test), bill(12, 'Open', test)],
      receipts: [...rows, ...foreign],
    });
    expect(w.col('colAriRec').map((r) => r.ID)).toEqual(rows.map((r) => r.ID));
    // Check the visible counter's own scope even when a previously loaded row survives.
    w.put('colAriRec', [...rows, ...foreign]);
    expect(w.html('agcCounts')).toMatch(/^3 Receipts .* declarations\b/);
  });

  it('keeps admin role and unit changes locked while a file is attached', () => {
    const w = open();
    w.set({ varTstPreset: 'g8' });
    expect(w.control('ViewFMC', 'Visible')).toBe(true);
    w.control('ViewFMC');
    expect(w.rt.vars.get('varAriView')).toBe('fmc');
    expect(w.control('Up', 'Visible')).toBe(true);
    expect(w.control('UpS', 'Visible')).toBe(false);
    w.control('Monthly');
    expect(w.control('UpS', 'Visible')).toBe(true);
    w.control('ViewUnit');
    expect(w.control('UpS', 'Visible')).toBe(false);
    w.attach();
    for (const button of ['M11', 'ViewFMC', 'Unit', 'Desk']) {
      expect(w.control(button, 'DisplayMode')).toBe('Disabled');
    }
    w.control('ViewFMC');
    w.control('M11');
    expect(w.rt.vars.get('varAriView')).toBe('unit');
    expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(12));
  });

  it('drops an unauthorized unit and stale month, then clears its data if access is lost', () => {
    const w = open({ receipts: [receipt(12)] });
    w.set({ varAriUnit: 'OUTSIDE', varAriUpMonth: '2027-02', varAriView: 'fmc' });
    w.fx(uploadScreen, 'OnVisible');
    expect(w.rt.vars.get('varAriUnit')).toBe('TEST-UNIT');
    expect(w.rt.vars.get('varAriUpMonth')).toBe(monthOf(12));
    expect(w.rt.vars.get('varAriView')).toBe('unit');
    expect(w.col('colAriRec')).toHaveLength(1);
    w.put('colUnits', []);
    w.fx(uploadScreen, 'OnVisible');
    expect(w.control('NoUnit', 'Visible')).toBe(true);
    expect(w.control('Up', 'Visible')).toBe(false);
    expect(w.col('colAriRec')).toEqual([]);
    expect(w.col('colAriBills')).toEqual([]);
    expect(w.col('colAriLines')).toEqual([]);
  });

  it('previews the next file before OCR and finishes a two-file batch without advancing to a third', () => {
    const w = open({ bills: [], lines: [] });
    const secondPdf = 'data:application/pdf;base64,JVBERi0xLjYK';
    w.replaceFiles([
      { DisplayName: 'first.pdf', Value: pdf },
      { DisplayName: 'second.pdf', Value: secondPdf },
    ]);
    w.tick();
    expect(w.html('agcPgPrevHdr')).toBe('first.pdf · page 1');
    expect(w.control('PgPdf', 'Document')).toBe(pdf);
    expect(w.html('agcPgBody')).toContain('second.pdf');
    w.tick();
    expect(w.files).toHaveLength(0);
    expect(w.html('agcPgPrevHdr')).toBe('second.pdf · page 1');
    expect(w.control('PgPdf', 'Document')).toBe(secondPdf);
    expect(w.html('agcPgBody')).toContain('File 2 of 2 · page 1');
    w.tick();
    expect(w.html('agcPgBody')).toMatch(/Finishing/i);
    expect(w.html('agcPgBody')).not.toContain('File 3 of 2');
    expect(w.control('PgPdf', 'Document')).toBeFalsy();
    expect(w.control('PgDone', 'Visible')).toBe(false);
    w.tick();
    expect(w.data(RECEIPTS)).toHaveLength(0);
    expect(w.files).toHaveLength(0);
    expect(w.control('Review', 'Visible')).toBe(true);
    w.reviewAll();
    expect(w.html('agcPgBody')).toContain('2 of 2 files complete');
    expect(w.data(RECEIPTS)).toHaveLength(2);
  });

  it('shows file and page before OCR and files receipts to the chosen invoice month', () => {
    const w = open({ bills: [], lines: [] });
    w.control('M11');
    w.field('agcGsrBy', 'Test Receiver');
    const pages: unknown[] = [];
    w.flow.read = () => {
      pages.push(w.control('PgPdf', 'Page'));
      return { pages: 2, read: [{ kind: 'Receipt', page: pages.length, vdate: '2026-10-30', vtotal: 66 }] };
    };
    w.attach();
    w.tick();
    expect(w.rt.vars.get('varAriPgOn')).toBe(true);
    expect(w.html('agcPgPrevHdr')).toBe('fuel.pdf · page 1');
    expect(w.html('agcPgBody')).toMatch(/File 1 of 1 · page 1 .*fuel\.pdf/);
    expect(w.control('PgPdf', 'Document')).toBe(pdf);
    expect(w.control('PgDone', 'Visible')).toBe(false);
    expect(pages).toEqual([]);
    expect(w.files).toHaveLength(0);
    expect(w.data('G4xG8 Job Progress')).toHaveLength(0);
    w.tick(4);
    expect(pages).toEqual([1, 2]);
    expect(w.data(RECEIPTS)).toHaveLength(0);
    expect(w.files).toHaveLength(0);
    w.reviewAll();
    expect(w.files[0].meta.RequestRef).toBe('ARI-0001-2026-11-test');
    expect(w.data(RECEIPTS)).toMatchObject(
      [1, 2].map((PageNo) => ({
        PageNo,
        BillMonth: monthOf(11),
        RDate: '2026-10-30',
        GSRRankName: 'Test Receiver',
      })),
    );
    expect(w.data(RECEIPTS).every((r) => !r.GSRDate)).toBe(true);
    w.control('PgDone');
    expect(w.rt.vars.get('varAriPgOn')).toBe(false);
    expect(w.rt.vars.get('varAGCSend')).toBe(false);
  });

  it.each(['Locked', 'Section 34 signed', 'Paid'])(
    'allows only receipts and declarations once %s with an invoice',
    (status) => {
      const w = open({ role: 'fmc', bills: [bill(12, status)] });
      expect(w.control('Monthly', 'DisplayMode')).toBe('Disabled');
      w.control('Monthly');
      expect(w.control('UpS', 'Visible')).toBe(false);
      w.attach(true);
      w.tick(4);
      expect(w.rt.vars.get('varAriPgOn')).toBe(false);
      expect(w.files).toHaveLength(0);
      w.replaceFiles([]);
      w.control('Receipts');
      expect(w.control('Up', 'Visible')).toBe(true);
      expect(w.control('GsrBy', 'Visible')).toBe(false);
      w.field('agcGsrBy', 'Stale unit input');
      const photo = 'data:image/jpeg;base64,/9j/';
      w.attach(false, 'fuel.JPG', photo);
      w.tick();
      expect(w.control('PgImg', 'Image')).toBe(photo);
      expect(w.control('PgPdf', 'Document')).toBeFalsy();
      w.tick(4);
      expect(w.files).toHaveLength(0);
      w.reviewAll();
      expect(w.data(RECEIPTS)).toMatchObject([{ Kind: 'Receipt', BillMonth: monthOf(12) }]);
      expect(w.data(RECEIPTS)[0].GSRRankName).toBeFalsy();
      expect(w.data(BILLS)).toMatchObject([{ Status: status, InvoiceDocId: 612, SheetDocId: 512 }]);
    },
  );

  it.each(['matching invoice', 'wrong-month invoice', 'replacement sheet'])(
    'guards the missing-invoice exception on a locked month for a %s',
    (kind) => {
      const locked = {
        ...bill(12, 'Locked'),
        InvoiceDocId: 0,
        InvoiceNo: '',
        InvoiceFile: '',
        InvoiceTotal: 0,
        S34At: null,
      };
      const w = open({ role: 'fmc', bills: [locked] });
      w.control('Monthly');
      expect(w.control('UpS', 'Visible')).toBe(true);
      expect(w.control('UpS', 'DisplayMode')).toBe('Edit');
      const isSheet = kind === 'replacement sheet';
      const joined = sheet(12)[0].Raw;
      w.flow.read = (name) => {
        if (isSheet)
          return { pages: 1, joined, read: [{ kind: 'Sheet', method: 'native', page: 1, sheet: joined }] };
        return name.startsWith('ARI-I~')
          ? JSON.parse(String(invoice(kind === 'matching invoice' ? 12 : 11).Raw))
          : { pages: 1, read: [{ kind: 'Invoice', page: 1 }] };
      };
      w.attach(true, isSheet ? 'activity.pdf' : 'invoice.pdf');
      w.tick(5);
      expect(w.data(LINES)).toMatchObject([{ ID: 9112, BillId: 9012 }]);
      expect(w.data(RECEIPTS)).toEqual([]);
      if (kind === 'matching invoice') {
        expect(w.data(BILLS)).toMatchObject([
          { ID: 9012, Status: 'Locked', SheetDocId: 512, InvoiceDocId: 7001, InvoiceNo: 'INV-12' },
        ]);
        expect(w.files).toHaveLength(1);
        expect(w.col('colAriQ')[0].St).toBe('done');
      } else {
        expect(w.data(BILLS)).toMatchObject([
          { ID: 9012, Status: 'Locked', SheetDocId: 512, InvoiceDocId: 0, InvoiceNo: '' },
        ]);
        expect(w.files).toHaveLength(0);
        expect(w.col('colAriQ')[0].St).toBe('failed');
      }
    },
  );

  it('retries unsaved statutory declarations without recording a receipt GSR', () => {
    const w = open({ bills: [], lines: [] });
    w.field('agcGsrBy', 'Test Receiver');
    w.flow.read = () => ({
      pages: 1,
      read: [{ kind: 'Declaration', page: 1, vdate: '2026-12-02', vtotal: 66 }],
    });
    w.flow.save = () => '0';
    w.attach();
    w.tick(5);
    expect(w.files).toHaveLength(0);
    w.reviewAll();
    expect(w.data(RECEIPTS)).toHaveLength(0);
    expect(w.control('PgDone', 'Text')).toBe('Retry');
    w.flow.save = () => '7101';
    w.control('PgDone');
    expect(w.html('agcPgPrevHdr')).toMatch(/^fuel\.pdf · page 1\b/);
    expect(w.control('PgPdf', 'Document')).toBe(pdf);
    w.tick(3);
    expect(w.control('PgDone', 'Text')).toBe('Done');
    expect(w.data(RECEIPTS)).toMatchObject([{ Kind: 'Declaration', DocId: 7101 }]);
    expect(w.data(RECEIPTS)[0].GSRRankName).toBeFalsy();
  });

  it('lets FMC file the invoice first and then add the activity sheet to the same month', () => {
    const w = open({ role: 'fmc', bills: [], lines: [] });
    w.control('Monthly');
    expect(w.control('Up', 'Visible')).toBe(false);
    expect(w.control('UpS', 'DisplayMode')).toBe('Edit');
    w.flow.read = (name) =>
      name.startsWith('ARI-I~')
        ? JSON.parse(String(invoice(12).Raw))
        : { pages: 1, read: [{ kind: 'Invoice', page: 1 }] };
    w.attach(true);
    w.control('Receipts');
    expect(w.control('UpS', 'Visible')).toBe(true);
    w.tick();
    expect(w.html('agcPgPrevHdr')).toBe('invoice.pdf · page 1');
    w.tick(4);
    expect(w.data(BILLS)).toMatchObject([
      { BillMonth: monthOf(12), InvoiceNo: 'INV-12', InvoiceDocId: 7001, Lines: 0 },
    ]);
    w.control('PgDone');
    const joined = sheet(12)[0].Raw;
    w.flow.read = () => ({
      pages: 1,
      joined,
      read: [{ kind: 'Sheet', method: 'native', page: 1, sheet: joined }],
    });
    w.attach(true, 'activity.pdf');
    w.tick(5);
    expect(w.data(BILLS)).toMatchObject([
      { BillMonth: monthOf(12), InvoiceDocId: 7001, SheetDocId: 7002, Lines: 1 },
    ]);
    expect(w.data(LINES)).toMatchObject([{ BillId: w.data(BILLS)[0].ID, Status: 'Missing' }]);
    expect(w.data(RECEIPTS)).toHaveLength(0);
  });

  it('ignores timers on a different screen or outside the authorized unit', () => {
    const w = open();
    w.attach();
    w.rt.activeScreen = deskScreen;
    w.tick(5);
    expect(w.rt.vars.get('varAriPgOn')).toBe(false);
    w.rt.activeScreen = uploadScreen;
    w.set({ varAriUnit: 'OUTSIDE' });
    expect(w.control('Up', 'Visible')).toBe(false);
    w.tick(4);
    expect(w.data('G4xG8 Job Progress')).toHaveLength(0);
    expect(w.files).toHaveLength(0);
    expect(w.data(RECEIPTS)).toHaveLength(0);
  });

  it('closes the preview before reading a file if the active role is revoked', () => {
    const w = open({ test: false, bills: [], lines: [] });
    const reads: string[] = [];
    w.flow.read = (name) => {
      reads.push(name);
      return {};
    };
    w.attach();
    w.tick();
    expect(w.rt.vars.get('varAriPgOn')).toBe(true);
    w.put('colRoles', []);
    expect(w.rt.evalNamedFormula('accHasAccess')).toBe(false);
    w.tick(3);
    expect(w.rt.vars.get('varAriPgOn')).toBe(false);
    expect(w.rt.vars.get('varAriQn')).toBe(0);
    expect(w.control('NoUnit', 'Visible')).toBe(true);
    expect(w.control('PgPdf', 'Document')).toBeFalsy();
    expect(reads).toEqual([]);
    expect(w.files).toHaveLength(0);
    expect(w.data('G4xG8 Job Progress')).toHaveLength(0);
  });
});
