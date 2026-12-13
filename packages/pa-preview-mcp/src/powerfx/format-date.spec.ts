import { describe, expect, it } from 'vitest';
import { PowerFxRuntime } from './runtime';

describe('invoice timestamps in the Canvas preview', () => {
  it.each([
    ['yyyy-mm-dd hh:mm', '2026-11-18 09:47'],
    ['yyyymmdd-hhmmss', '20261118-094703'],
    ['mm:ss', '47:03'],
    ['HH:MM:SS', '09:47:03'],
    ['yyyy-mm', '2026-11'],
    ['mmm d, yyyy', 'Nov 18, 2026'],
  ])('distinguishes minutes from the billing month in %s', (format, expected) => {
    const rt = new PowerFxRuntime();
    rt.vars.set('signedAt', new Date(2026, 10, 18, 9, 47, 3));
    expect(rt.evalFormula('=Text(signedAt, "' + format + '")')).toBe(expected);
    expect(rt.diagnostics).toEqual([]);
  });
});
