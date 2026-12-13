import { describe, expect, it } from 'vitest';
import { PowerFxRuntime } from './runtime';

describe('Calendar dates in the Angular preview', () => {
  it('preserves the day in the ledger, formatted header, and default GSR field', () => {
    const runtime = new PowerFxRuntime();
    runtime.loadDataSources({
      'G4xG8 ARI Lines': [{ ID: 1, TransDate: '2026-12-18' }],
      'G4xG8 ARI Receipts': [{ ID: 2, RDate: '2026-12-18', GSRDate: '' }],
    });
    runtime.evalAction("=Set(line, First('G4xG8 ARI Lines')); Set(receipt, First('G4xG8 ARI Receipts'))");
    expect(runtime.evalFormula('=line.TransDate & " · fuel"')).toBe('2026-12-18 · fuel');
    expect(runtime.evalFormula('=Text(line.TransDate, "mmm d")')).toBe('Dec 18');
    expect(runtime.evalFormula('=Text(DateValue(line.TransDate), "mmm d")')).toBe('Dec 18');
    expect(runtime.evalFormula('=Coalesce(receipt.GSRDate, line.TransDate)')).toBe('2026-12-18');
    expect(runtime.evalFormula('=line.TransDate = receipt.RDate')).toBe(true);
    expect(runtime.diagnostics).toEqual([]);
  });

  it('handles calendar fields and arithmetic consistently at the year boundary', () => {
    const runtime = new PowerFxRuntime();
    const date = '2027-01-01';
    for (const [fn, expected] of [['Year', 2027], ['Month', 1], ['Day', 1], ['Weekday', 6]]) {
      expect(runtime.evalFormula('=' + fn + '("' + date + '")')).toBe(expected);
    }
    expect(runtime.evalFormula('=Text(DateAdd("2027-01-01", -1), "yyyy-mm-dd")')).toBe('2026-12-31');
    expect(runtime.evalFormula('=DateDiff(Date(2027, 1, 1), "2027-01-01", TimeUnit.Hours)')).toBe(0);
    expect(runtime.diagnostics).toEqual([]);
  });

  it('leaves real timestamp instants intact even for a similarly named field', () => {
    const runtime = new PowerFxRuntime();
    const iso = '2026-12-18T00:00:00.000Z';
    const original = new Date(iso);
    runtime.loadDataSources({ 'G4xG8 Request Documents': [{ GSRDate: iso, Created: original }] });
    expect(runtime.evalFormula("=First('G4xG8 Request Documents').GSRDate")).toEqual(original);
    expect(runtime.evalFormula("=First('G4xG8 Request Documents').Created")).toEqual(original);
    expect(runtime.evalFormula('=Day("2026-12-18T00:00:00.000Z")')).toBe(original.getDate());
  });

  it('uses the actual signing minute in the ARI invoice and history', () => {
    const runtime = new PowerFxRuntime();
    runtime.vars.set('signedAt', new Date(2026, 10, 18, 9, 47));
    expect(runtime.evalFormula('=Text(signedAt, "yyyy-mm-dd hh:mm")')).toBe('2026-11-18 09:47');
    expect(runtime.diagnostics).toEqual([]);
  });
});
