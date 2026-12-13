import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { PowerFxRuntime } from './powerfx/runtime';
import { loadPowerAppsProject } from './yaml-loader';

type Row = Record<string, unknown>;
const root = process.env.G4XG8_APP_ROOT ??
  fileURLToPath(new URL('../../../powerapps/G4xG8-Unit-Dashboard/Src/', import.meta.url));
const { project, fixtures } = loadPowerAppsProject(root);
const io = 'G4xG8 IOList';
const sample = fixtures[io][0];
const sessions: PowerFxRuntime[] = [];

function openMoney(role = 'unit', rows = fixtures[io], width = 1096) {
  const rt = new PowerFxRuntime();
  sessions.push(rt);
  rt.loadScreens(project.screens);
  rt.loadDataSources({ ...fixtures, [io]: rows });
  rt.loadAppFormulas(project.app.formulas);
  rt.runOnStart(project.app.onStart);
  const set = (vars: Row) => {
    for (const [name, value] of Object.entries(vars)) rt.vars.set(name, value);
    rt.invalidateCache();
  };
  set({ varTstPreset: role, varTstUnit: '32CBGHQ', varAtlasUnit: '32CBGHQ', varDOALanguage: 'EN' });
  rt.evalAction('=NavGo("money")');
  rt.updateControlMetrics('hxMoneyAccounts', { width: width + 2 });
  rt.updateControlMetrics('hxMoneySummary', { width });
  const formula = (name: string) => rt.evalNamedFormula(name);
  const table = (name: string) => formula(name) as Row[];
  const control = (name: string, key = 'OnSelect', thisItem?: Row) => {
    const self = rt.controlNodes.get(name)!;
    const source = self.properties[key];
    if (!source) throw Error('Missing ' + name + '.' + key);
    const parent = { Width: width, Height: 720, TemplateWidth: width, TemplateHeight: width < 660 ? 130 : 82 };
    return rt.evalFormula(source, { self, parent, thisItem }, name + '.' + key);
  };
  const html = (name: string, item?: Row) => String(control(name, 'HtmlText', item));
  const visible = (name: string, item?: Row) => control(name, 'Visible', item);
  const ids = () => table('mmResults').map(r => r['IONumber']);
  return { rt, set, control, formula, table, visible, ids, html };
}

afterEach(() => {
  for (const rt of sessions.splice(0)) expect(rt.diagnostics).toEqual([]);
});

describe('My unit’s money', () => {
  it('opens from shared navigation with the unit balances, independently of the orders fund selector', () => {
    const w = openMoney();
    expect(w.rt.activeScreen).toBe('scrOverview');
    expect(w.visible('hxMoneyPanel')).toBe(true);
    w.set({ varAtlasCI: 'PAY' });
    expect(w.table('mmFunds')).toEqual([
      { Fund: 'om', Budget: 187000, Spent: 104100.25, Reserved: 39300, Balance: 43599.75 },
      { Fund: 'pay', Budget: 100000, Spent: 48200, Reserved: 20000, Balance: 31800 },
    ]);
    const summary = w.html('hxMoneySummary');
    for (const amount of ['$43,599.75', '$31,800.00', '77%', '68%']) expect(summary).toContain(amount);
    expect(w.formula('mmReportDate')).toBe('2026-11-22');
    expect(w.ids()).toEqual(['C00365801', 'C00365804']);
    expect(w.html('hxMoneyRow', w.table('mmResults')[1])).toContain('Over budget');
  });

  it('switches to the original panel and back without changing the report or saving a preference', () => {
    const w = openMoney();
    const before = structuredClone(w.rt.dataSources);
    w.control('hxMMMode');
    expect(w.visible('hxMMBody')).toBe(true);
    expect(w.visible('hxIOKpi')).toBe(true);
    expect(w.visible('hxMoneyPanel')).toBe(false);
    expect(w.control('hxMMGal', 'Items')).toMatchObject([{ IONumber: 'C00365801' }, { IONumber: 'C00365804' }]);
    w.rt.updateControlMetrics('hxMMGal', { width: 1096, allItems: w.table('mmAccounts') });
    expect(w.control('hxMMGal', 'Height')).toBe(128);
    w.control('hxMMMode');
    expect(w.visible('hxMMBody')).toBe(false);
    expect(w.visible('hxIOKpi')).toBe(false);
    expect(w.visible('hxMoneyPanel')).toBe(true);
    expect(w.rt.dataSources).toEqual(before);
    expect(openMoney().formula('mmClassic')).toBe(false);
  });

  it('filters accounts by name, IO or balance without recalculating the unit totals', () => {
    const w = openMoney();
    const funds = w.table('mmFunds');
    w.control('hxMoneyOM');
    expect(w.ids()).toEqual(['C00365801']);
    w.control('hxMoneyOver');
    expect(w.ids()).toEqual(['C00365804']);
    const search = (text: string) => {
      w.rt.setControlValue('hxMoneySearch', text);
      w.rt.updateControlMetrics('hxMoneySearch', { text });
    };
    search('  trAining  ');
    expect(w.visible('hxMoneyEmpty')).toBe(true);
    expect(w.visible('hxMoneyReset')).toBe(true);
    expect(w.table('mmFunds')).toEqual(funds);
    w.control('hxMoneyReset');
    expect(w.ids()).toHaveLength(2);
    search('65804');
    expect(w.ids()).toEqual(['C00365804']);
    w.control('hxMoneyClear');
    expect(w.ids()).toHaveLength(2);
  });

  it.each([352, 1096])('keeps the chevron and the native row action in sync at %i px', width => {
    const w = openMoney('unit', fixtures[io], width);
    const [a, b] = w.table('mmResults');
    const checkRow = (item: Row, expanded: boolean) => {
      const row = w.html('hxMoneyRow', item);
      const action = expanded ? 'Collapse' : 'Show breakdown';
      expect(row).toContain("aria-hidden='true'");
      expect(row).not.toMatch(/&#(?:8964|8250);/);
      expect(row).toContain(expanded ? 'rotate(45deg)' : 'rotate(-45deg)');
      expect(w.control('hxMoneyToggle', 'Text', item)).toBe(`${action} · ${item['IONumber']}`);
      expect(w.control('hxMoneyToggle', 'Tooltip', item)).toBe(action);
      expect(w.visible('hxMoneyBreakdown', item)).toBe(expanded);
    };
    checkRow(a, false);
    w.control('hxMoneyToggle', 'OnSelect', a);
    checkRow(a, true);
    checkRow(b, false);
    w.control('hxMoneyToggle', 'OnSelect', a);
    checkRow(a, false);
    w.control('hxMoneyExpand');
    checkRow(b, true);
    w.set({ varDOALanguage: 'FR' });
    expect(w.control('hxMoneyToggle', 'Tooltip', b)).toBe('Réduire');
    w.control('hxMoneyExpand');
    expect(w.control('hxMoneyToggle', 'Tooltip', b)).toBe('Afficher le détail');
  });

  it.each([352, 390, 670, 1096])('fits all expanded accounts without covering the next row at %i px', width => {
    const w = openMoney('unit', fixtures[io], width);
    const [a, b] = w.table('mmResults');
    const base = Number(w.control('hxMoneyList', 'TemplateSize'));
    const expanded = Number(w.control('hxMoneyRule', 'Y', a)) + 1;
    w.control('hxMoneyToggle', 'OnSelect', a);
    expect(w.visible('hxMoneyBreakdown', a)).toBe(true);
    expect(w.visible('hxMoneyDetails', b)).toBe(false);
    expect(w.control('hxMoneyList', 'Height')).toBe(expanded + base);
    expect(w.visible('hxMoneyRequest', a)).toBe(width >= 660);
    expect(w.visible('hxMoneyRequestSmall', a)).toBe(width < 660);
    expect(w.html('hxMoneyBreakdown', a)).toContain('$48,049.75');
    w.control('hxMoneyExpand');
    expect(w.control('hxMoneyList', 'Height')).toBe(2 * expanded);
    expect(w.control('hxMoneyAccounts', 'Height')).toBe(
      Number(w.control('hxMoneyTools', 'Height')) + (width >= 660 ? 38 : 0) + 2 * expanded + 2);
    w.control('hxMoneyOver');
    expect(w.control('hxMoneyList', 'Height')).toBe(expanded);
    w.control('hxMoneyExpand');
    expect(w.control('hxMoneyList', 'Height')).toBe(base);
  });

  it.each([352, 1096])('passes the chosen account to detail and FIN at %i px', width => {
    const w = openMoney('unit', fixtures[io], width);
    const item = w.table('mmResults')[0];
    w.control('hxMoneyToggle', 'OnSelect', item);
    w.control('hxMoneyDetails', 'OnSelect', item);
    expect(w.rt.vars.get('varMMAcct')).toBe(item['AllocationID']);
    expect(w.visible('hxMoneyPanel')).toBe(false);
    expect(w.visible('hxACBody')).toBe(true);
    w.control('hxACBack');
    expect(w.visible('hxMoneyPanel')).toBe(true);
    w.control(width < 660 ? 'hxMoneyRequestSmall' : 'hxMoneyRequest', 'OnSelect', item);
    expect(w.rt.activeScreen).toBe('scrFCRNewTest');
    expect(w.rt.vars.get('varAtlasSelectedID')).toBe(item['AllocationID']);
  });

  it('limits units and actions by role, even with a stale selection', () => {
    const w = openMoney('doa');
    w.set({ varAtlasUnit: 'GGHG' });
    expect(w.formula('mmUnitKey')).toBe('32CBGHQ');
    const a = w.table('mmResults')[0];
    w.control('hxMoneyToggle', 'OnSelect', a);
    expect(w.visible('hxMoneyDetails', a)).toBe(true);
    expect(w.visible('hxMoneyRequest', a)).toBe(false);
    expect(w.visible('hxMoneyRequestSmall', a)).toBe(false);
    expect(w.visible('hxMoneyAllOrders')).toBe(false);
    const none = openMoney('none');
    expect(none.ids()).toEqual([]);
    for (const name of ['hxMoneySummary', 'hxMoneyTools', 'hxMMMode', 'hxIOUnit']) expect(none.visible(name)).toBe(false);
    expect(none.visible('hxIOReqAccess')).toBe(true);
    expect(none.html('hxMoneyEmptyMessage')).toContain('Request access');
  });

  it('gives FMC a single unit at a time and clears stale filters on unit change', () => {
    const w = openMoney('fmc');
    w.control('hxMoneyOver');
    w.rt.setControlValue('hxMoneySearch', 'Equipment');
    w.control('hxMoneyExpand');
    w.rt.setControlValue('hxIOUnit', { Key: 'GGHG', Label: 'GGHG' });
    w.control('hxIOUnit', 'OnChange');
    expect(w.formula('mmOpenCount')).toBe(0);
    expect(w.formula('mmFilter')).toBe('all');
    expect(w.ids()).toEqual(['C00317102']);
    expect(w.table('mmFunds')[0]['Balance']).toBe(38800);
    expect(w.visible('hxMoneyAllOrders')).toBe(true);
    w.control('hxMoneyAllOrders');
    expect(w.rt.vars.get('varAtlasPanel')).toBe('register');
    expect(w.visible('hxMoneyPanel')).toBe(false);
    expect(w.visible('hxIOKpi')).toBe(true);
  });

  it('distinguishes missing values, no budget and actual overages', () => {
    const partial = { ...sample, Available: null, 'O&M Available': null, 'Pay Available': null,
      'Pay Actuals': null, 'Pay Budget': null, 'Pay Committed': null, Snapshot: null };
    const w = openMoney('unit', [partial]);
    expect(w.table('mmOver')).toEqual([]);
    expect(w.table('mmWithOM')).toEqual([]);
    expect(w.formula('mmReportLabel')).toBe('');
    const summary = w.html('hxMoneySummary');
    expect(summary).toContain('Not reported');
    expect(summary).not.toMatch(/Over budget|No budget|NaN|Infinity/);
    expect(w.html('hxMoneyRow', w.table('mmResults')[0])).toContain('Not reported');
    const overspent = openMoney('unit', [{ ...sample, 'Pay Available': -15 }]);
    expect(overspent.table('mmOver')).toHaveLength(1);
    expect(overspent.table('mmWithOM')).toHaveLength(1);
    expect(overspent.html('hxMoneySummary')).toContain('Over budget');
    const zero = openMoney('unit', [fixtures[io][1]]);
    expect(zero.html('hxMoneySummary')).toContain('No budget');
  });

  it('never double counts combined values or assigns them to a specific fund', () => {
    const combined = { ...sample, ID: 97, 'IO Number': 'ONLY-TOTAL', 'O&M Budget': null, Available: 50 };
    const w = openMoney('unit', [combined]);
    expect(w.table('mmFunds')).toMatchObject([{ Fund: 'total', Balance: 50 }]);
    expect(w.html('hxMoneySummary')).toContain('combines O&amp;M and pay');
    expect(w.visible('hxMoneyOM')).toBe(false);
    expect(w.html('hxMoneyColumns')).toContain('Total available');
    expect(w.html('hxMoneyBreakdown', w.table('mmResults')[0])).toContain('$50.00');
    const mixed = openMoney('unit', [combined, sample]);
    expect(mixed.table('mmFunds')).toMatchObject([{ Balance: 48049.75 }, { Balance: 31800 }]);
    expect(mixed.formula('mmNoSplitCount')).toBe(1);
    expect(mixed.html('hxMoneySummary')).toContain('excluded from these balances');
    expect(mixed.table('mmResults')).toHaveLength(2);
  });

  it('shows an empty report without invented balances or a misleading filter reset', () => {
    const w = openMoney('unit', []);
    expect(w.visible('hxMoneySummary')).toBe(false);
    expect(w.visible('hxMoneyEmpty')).toBe(true);
    expect(w.visible('hxMoneyReset')).toBe(false);
    expect(w.html('hxMoneyEmptyMessage')).toContain('No accounts to show');
    expect(w.visible('hxIOReqAccess')).toBe(false);
  });

  it('localizes the guide and balances and escapes report text in HTML controls', () => {
    const w = openMoney('unit', [{ ...sample, Description: 'Support <em>Q1</em> & supplies' }], 352);
    w.set({ varDOALanguage: 'FR' });
    expect(w.html('hxMoneySummary').replace(/\s/g, ' ')).toContain('48 049,75 $');
    const row = w.html('hxMoneyRow', w.table('mmResults')[0]);
    expect(row).toContain('&lt;em&gt;Q1&lt;/em&gt; &amp; supplies');
    expect(row).not.toContain('<em>');
    w.control('hxMoneyExplain');
    expect(w.visible('hxMoneyGuide')).toBe(true);
    expect(w.html('hxMoneyGuide')).toContain('Dépenses et engagements');
    w.control('hxMoneyExplain');
    expect(w.visible('hxMoneyGuide')).toBe(false);
  });
});
