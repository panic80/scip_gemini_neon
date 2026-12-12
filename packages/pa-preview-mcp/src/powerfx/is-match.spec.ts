import { describe, expect, it } from 'vitest';
import { PowerFxRuntime } from './runtime';

describe('Power Fx IsMatch in the live and standalone preview engine', () => {
  it('accepts positive document IDs and rejects partial or malformed values', () => {
    const runtime = new PowerFxRuntime();
    runtime.loadAppFormulas(
      'AriPackOutputId(raw: Text): Number = IfError(If(IsMatch(Trim(raw), "[1-9][0-9]*"), Value(Trim(raw)), 0), 0);'
    );
    for (const raw of [' 345 ', '01', '0', '3.5', '12a', '-2', 'abc93', '']) {
      runtime.evalAction('=Set(docId, AriPackOutputId(raw))', { locals: { raw } });
      expect(runtime.vars.get('docId'), raw).toBe(raw === ' 345 ' ? 345 : 0);
    }
    expect(runtime.diagnostics).toEqual([]);
  });

  it.each([
    ['=IsMatch("2026-06-03", "\\d{4}-\\d{2}-\\d{2}")', true],
    ['=IsMatch("2026-06-03T00:00", "\\d{4}-\\d{2}-\\d{2}")', false],
    ['=IsMatch("14", "^[1-9][0-9]*$")', true],
    ['=IsMatch("014", "^[1-9][0-9]*$")', false],
    ['=IsMatch("800x600;abc", "^\\d+x\\d+;.*")', true],
    ['=IsMatch("hello!", "hello|world")', false],
    ['=IsMatch("a world", "hello|world")', false],
    ['=IsMatch("a world", "WORLD", MatchOptions.EndsWith & MatchOptions.IgnoreCase)', true],
    ['=IsMatch("hello!", "hello", MatchOptions.BeginsWith)', true],
    ['=IsMatch("hello!", "ell", MatchOptions.Contains)', true],
    ['=IsMatch("hello!", "hello", MatchOptions.Complete)', false],
    ['=IsMatch("A" & Char(10) & "B", "^B$", MatchOptions.Multiline)', true],
    ['=IsMatch("A" & Char(10) & "B", "A.B", MatchOptions.DotAll)', true],
    ['=IsError(IsMatch("1", "1", MatchOptions.Unknown))', true],
    ['=IsError(IsMatch("1"))', true],
    ['=IsError(With({userText: ".*"}, IsMatch("1", userText)))', true],
    ['=IsError(IsMatch("x", "["))', true],
    ['=IfError(IsMatch("x", "("), false)', false],
  ])('evaluates %s', (formula, expected) => {
    const runtime = new PowerFxRuntime();
    expect(runtime.evalFormula(formula)).toBe(expected);
    expect(runtime.diagnostics).toEqual([]);
  });
});
