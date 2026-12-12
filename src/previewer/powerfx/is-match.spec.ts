import { describe, expect, it } from 'vitest';
import { PowerFxRuntime } from './runtime';

describe('Power Fx IsMatch in the Angular preview', () => {
  it('checks a real calendar date after matching the whole GSR input', () => {
    const runtime = new PowerFxRuntime();
    runtime.loadAppFormulas(
      'AriGsrDateValid(d: Text): Boolean = IfError(IsMatch(d, "[0-9]{4}-[0-9]{2}-[0-9]{2}") && Text(Date(Value(Left(d, 4)), Value(Mid(d, 6, 2)), Value(Right(d, 2))), "yyyy-mm-dd", "en-US") = d, false);'
    );
    runtime.updateControlMetrics('gsrDate', { text: '' });
    for (const date of ['2024-02-29', '2026-06-03', '2026-02-29', '2026-6-3', '2026-12-32', '']) {
      runtime.setControlValue('gsrDate', date);
      expect(runtime.evalFormula('=AriGsrDateValid(Trim(gsrDate.Text))'), date)
        .toBe(date === '2024-02-29' || date === '2026-06-03');
    }
    expect(runtime.diagnostics).toEqual([]);
  });

  it.each([
    ['=IsMatch("220", "^[1-9][0-9]*$")', true],
    ['=IsMatch("012", "[1-9][0-9]*")', false],
    ['=IsMatch("99x", "[1-9][0-9]*")', false],
    ['=IsMatch("2026-04", "\\d{4}-(0[1-9]|1[0-2])")', true],
    ['=IsMatch("2026-01-10", "\\d{4}-(0[1-9]|1[0-2])")', false],
    ['=IsMatch("hello!", "hello|world")', false],
    ['=IsMatch("a world", "hello|world")', false],
    ['=IsMatch("HELLO!", "hello", MatchOptions.IgnoreCase)', true],
    ['=IsMatch("HELLO!", "hello", MatchOptions.IgnoreCase & MatchOptions.Complete)', false],
    ['=IsMatch("abc", "b", MatchOptions.Contains)', true],
    ['=IsMatch("abc", "b", MatchOptions.BeginsWith)', false],
    ['=IsMatch("abc", "bc", MatchOptions.EndsWith)', true],
    ['=IsMatch("A" & Char(10) & "B", "A.B", MatchOptions.DotAll)', true],
    ['=IsMatch("A" & Char(10) & "B", "^B$", MatchOptions.Multiline)', true],
    ['=IsMatch(Blank(), "\\d+")', false],
    ['=IsError(IsMatch("1"))', true],
    ['=IsError(IsMatch("1", "1", MatchOptions.Unknown))', true],
  ])('evaluates %s', (formula, expected) => {
    const runtime = new PowerFxRuntime();
    expect(runtime.evalFormula(formula)).toBe(expected);
    expect(runtime.diagnostics).toEqual([]);
  });

  it('surfaces invalid regular expressions through normal Power Fx error handling', () => {
    const runtime = new PowerFxRuntime();
    expect(runtime.evalFormula('=IfError(IsMatch("1", "["), false)')).toBe(false);
    expect(runtime.evalFormula('=IsError(IsMatch("1", "("))')).toBe(true);
    expect(runtime.diagnostics).toEqual([]);
    expect(runtime.evalFormula('=IsMatch("1", "[")', {}, 'gsrDate')).toBeNull();
    expect(runtime.diagnostics[0]?.context).toBe('gsrDate');
  });

  it('does not turn a control value into a regular expression', () => {
    const runtime = new PowerFxRuntime();
    runtime.updateControlMetrics('patternInput', { text: '.*' });
    expect(runtime.evalFormula('=IsError(IsMatch("abc", patternInput.Text))')).toBe(true);
  });
});
