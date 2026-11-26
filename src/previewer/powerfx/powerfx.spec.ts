import { describe, it, expect } from 'vitest';
import { loadPowerAppsProject } from '../yaml-loader';
import { PowerFxRuntime } from './runtime';
import { createDefaultFixtures } from '../fixtures';
import { PaControlNode } from '../types';

function walkControls(nodes: PaControlNode[], fn: (n: PaControlNode) => void) {
  for (const n of nodes) {
    fn(n);
    if (n.children.length > 0) walkControls(n.children, fn);
  }
}

describe('Power Apps .pa.yaml loader & Power Fx runtime', () => {
  const project = loadPowerAppsProject(process.cwd());

  it('loads App.pa.yaml and all screens from disk', () => {
    expect(project.app.formulas.length).toBeGreaterThan(5000);
    expect(project.screens.length).toBeGreaterThanOrEqual(15);
    expect(project.screens.some((s) => s.name === 'scrTestIntro')).toBe(true);
    expect(project.screens.some((s) => s.name === 'scrOverview')).toBe(true);
    expect(project.screens.some((s) => s.name === 'scrWelcome')).toBe(true);
  });

  it.each([
    ['scrARIupload', 'hxAY', '_1', 'ari'],
    ['scrFCRNewTest', 'hxNF', '', 'mine'],
  ])('keeps the sidebar and workspace usable on %s', (screenName, prefix, suffix, currentItem) => {
    const rt = new PowerFxRuntime();
    rt.activeScreen = screenName;
    rt.loadDataSources(createDefaultFixtures());
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);
    const screen = project.screens.find(s => s.name === screenName)!;
    const controls = new Map<string, PaControlNode>();
    walkControls(screen.children, control => controls.set(control.name, control));
    const props = (name: string) => controls.get(prefix + name + suffix)!.properties;
    const rail = props('DashboardRail');
    const workspace = props('Root');
    expect(rt.evalNamedFormula('navCur')).toBe(currentItem);
    expect(props('DashboardNav')['Items']).toBe('=navItems');
    expect(props('DashboardNav')['TabIndex']).toBe('=0');
    // The phone menu control is a Classic/Icon (hamburger), named for screen readers through AccessibleLabel.
    expect(props('DashboardMenu')['Icon']).toBe('=Icon.Hamburger');
    expect(props('DashboardMenu')['AccessibleLabel']).toBe('=AtlasLabels.Menu');
    expect(props('DashboardMenu')['TabIndex']).toBe('=0');

    const draft = new PowerFxRuntime();
    draft.loadAppFormulas('navCur = ""; fcrTab = "inbox";');
    const itemWeight = (key: string) =>
      draft.evalFormula(props('DashboardLink')['FontWeight'], { thisItem: { K: key } });
    expect(itemWeight(currentItem)).toBe(600);
    expect(itemWeight('overview')).toBe(400);
    if (screenName === 'scrFCRNewTest') {
      draft.evalAction('=Set(varNRMode, "invoice")');
      expect(itemWeight('inbox')).toBe(600);
      expect(itemWeight('mine')).toBe(400);
    }

    for (const width of [390, 899, 900, 1199, 1200, 1366]) {
      rt.appWidth = width;
      rt.invalidateCache();
      const scope = { parent: { Width: width, Height: 768 } };
      const evaluate = (formula: string) => rt.evalFormula(formula, scope);
      const railWidth = Number(evaluate(rail['Width']));
      rt.updateControlMetrics(prefix + 'DashboardRail' + suffix, { width: railWidth });
      const desktop = width >= 900;
      expect(evaluate(rail['Visible'])).toBe(desktop);
      expect(evaluate(props('DashboardMenu')['Visible'])).toBe(!desktop);
      expect(evaluate(workspace['X'])).toBe(desktop ? railWidth : 0);
      expect(evaluate(workspace['Width'])).toBe(width - (desktop ? railWidth : 0));
      if (!desktop) {
        rt.evalAction(props('DashboardMenu')['OnSelect']);
        expect(evaluate(rail['Visible'])).toBe(true);
        expect(evaluate(workspace['Visible'])).toBe(false);
        rt.evalAction(props('DashboardClose')['OnSelect']);
        expect(evaluate(workspace['Visible'])).toBe(true);
      }
    }
  });

  it('evaluates App.Formulas, App.OnStart, and scrTestIntro formulas accurately', () => {
    const rt = new PowerFxRuntime();
    rt.loadDataSources(createDefaultFixtures());
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);

    // Check TestMode + StartScreen
    expect(rt.evalNamedFormula('tstOn')).toBe(true);
    expect(rt.evalNamedFormula('accRealG8Admin')).toBe(true);
    const presetRows = rt.evalNamedFormula('tstPresetRows') as Record<string, unknown>[];
    expect(Array.isArray(presetRows)).toBe(true);
    expect(presetRows.length).toBe(7);
    expect(presetRows[0]['K']).toBe('unit');
    expect(presetRows[0]['T']).toBe('Unit personnel');

    // Check intro HTML & role selection reactivity
    const introHtml = String(rt.evalNamedFormula('tstIntroHtml') ?? '');
    expect(introHtml).toContain('Try G4xG8');
    expect(introHtml).toContain('TEST MODE');

    // Switch language to French
    rt.evalAction('=Set(varDOALanguage, "FR")');
    const introFr = String(rt.evalNamedFormula('tstIntroHtml') ?? '');
    expect(introFr).toContain('Essayer G4xG8');
    expect(introFr).toContain('MODE ESSAI');

    // Check Start button text formula from scrTestIntro
    rt.evalAction('=Set(varDOALanguage, "EN"); Set(varTstPick, "fmc")');
    expect(rt.evalNamedFormula('tstPickNeedsUnit')).toBe(false);
    expect(rt.evalNamedFormula('tstPickLabel')).toBe('FMC · brigade-wide');

    // Check navigation items & IO rows for scrOverview
    const navItems = rt.evalNamedFormula('navItems') as Record<string, unknown>[];
    expect(navItems.length).toBeGreaterThan(5);
    const ioRows = rt.evalNamedFormula('atlasRegisterRows') as Record<string, unknown>[];
    expect(ioRows.length).toBeGreaterThan(0);

    expect(rt.diagnostics).toEqual([]);
  });

  it('evaluates visual properties across all screens in Src/ without errors', () => {
    const rt = new PowerFxRuntime();
    rt.loadDataSources(createDefaultFixtures());
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);

    const visualProps = ['Visible', 'Width', 'Height', 'X', 'Y', 'Fill', 'Color', 'Text', 'HtmlText', 'Items'];
    for (const screen of project.screens) {
      rt.activeScreen = screen.name;
      walkControls(screen.children, (ctrl) => {
        for (const prop of visualProps) {
          if (ctrl.properties[prop] !== undefined) {
            rt.evalFormula(
              ctrl.properties[prop],
              { parent: { Width: 1366, Height: 768, TemplateWidth: 600, TemplateHeight: 64 } },
              `${screen.name}.${ctrl.name}.${prop}`
            );
          }
        }
      });
    }

    expect(rt.diagnostics).toEqual([]);
  });

  it('evaluates scrWelcome 30-day BF calendar, unit scoping, and navigation accurately', () => {
    const rt = new PowerFxRuntime();
    rt.loadDataSources(createDefaultFixtures());
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);
    rt.activeScreen = 'scrWelcome';

    // Navigation & welcome visibility
    expect(rt.evalNamedFormula('navWelcomeOn')).toBe(true);
    expect(rt.evalNamedFormula('navCur')).toBe('welcome');
    const nav = rt.evalNamedFormula('navItems') as Record<string, unknown>[];
    expect(nav[0]['K']).toBe('welcome');

    // Month grid alignment: Nov 2026 starts on Sunday (offset 0, 35 cells); Dec 2026 starts Tuesday (offset 2, 35 cells)
    rt.evalAction('=Set(varWLMonth, Date(2026, 11, 1))');
    expect(rt.evalNamedFormula('wlGridOffset')).toBe(0);
    expect(rt.evalNamedFormula('wlGridCount')).toBe(35);
    const novDays = rt.evalNamedFormula('wlGridDays') as Record<string, unknown>[];
    expect(novDays[0]['DateKey']).toBe('2026-11-01');
    expect(novDays[0]['InMonth']).toBe(true);

    rt.evalAction('=Set(varWLMonth, Date(2026, 12, 1))');
    expect(rt.evalNamedFormula('wlGridOffset')).toBe(2);
    const decDays = rt.evalNamedFormula('wlGridDays') as Record<string, unknown>[];
    expect(decDays[0]['DateKey']).toBe('2026-11-29');
    expect(decDays[2]['DateKey']).toBe('2026-12-01');

    // 30-day BF anchored to initial upload date (Created / Submitted At)
    const fcrBF = rt.evalNamedFormula('wlFcrBF') as Record<string, unknown>[];
    expect(fcrBF.length).toBeGreaterThanOrEqual(4);
    const fcr142 = fcrBF.find((r) => r['Ref'] === 'FCR-2026-0142')!;
    expect(fcr142['EvDateKey']).toBe('2026-12-22'); // Nov 22 + 30 days
    expect(fcr142['Court']).toBe('FMC');
    expect(fcr142['MyTurn']).toBe(true);

    // Unit persona sees all open items in their unit only
    rt.evalAction('=Set(varTstPreset, "unit"); Set(varTstUnit, "QOR")');
    const qorBF = rt.evalNamedFormula('wlFcrBF') as Record<string, unknown>[];
    expect(qorBF.every((r) => r['UnitKey'] === 'QOR')).toBe(true);

    // Bilingual FR labels
    rt.evalAction('=Set(varDOALanguage, "FR")');
    const labelsFR = rt.evalNamedFormula('WlLabels') as Record<string, unknown>;
    expect(labelsFR['Welcome']).toBe('Bienvenue');
    expect(labelsFR['TabUp']).toBe('BF à venir');

    // Click-through navigation into scrFinRequests
    rt.evalAction('=WlOpenItem("fcr", 1001, "inbox", "32CBGHQ")');
    expect(rt.activeScreen).toBe('scrFinRequests');
    expect(rt.vars.get('varFRSelID')).toBe(1001);
    expect(rt.vars.get('varFRTab')).toBe('inbox');
    expect(rt.vars.get('varFROpenOnly')).toBe(false);

    expect(rt.diagnostics).toEqual([]);
  });

  it('restricts unit members to the exact 7 navigation items and defaults scrOverview to money', () => {
    const rt = new PowerFxRuntime();
    const fixtures = createDefaultFixtures();
    // Match live SharePoint G4xG8 Settings where Welcome, Repository, Ari, AriUpload, UploadLab are absent (use defaults)
    fixtures['G4xG8 Settings'] = fixtures['G4xG8 Settings'].filter(
      (r) => !['Welcome', 'Repository', 'Ari', 'AriUpload', 'UploadLab'].includes(String(r['Key']))
    );
    rt.loadDataSources(fixtures);
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);

    const navKeys = () =>
      (rt.evalNamedFormula('navItems') as Record<string, unknown>[]).map((item) => item['K']);

    // G8 Admin sees all 16 items
    rt.evalAction('=Set(varTstPreset, "g8")');
    expect(navKeys()).toEqual([
      'welcome', 'overview', 'money', 'register', 'myinbox', 'mine', 'inbox',
      'doa', 'holders', 'viewdoa', 'whocan', 'admin', 'repo', 'ari', 'ariup', 'uploadlab',
    ]);

    // Unit member (Unit personnel) — even when impersonated by a real G8 Admin — sees ONLY the exact 7 items
    rt.evalAction('=Set(varTstPreset, "unit"); Set(varTstUnit, "GGHG")');
    expect(navKeys()).toEqual(['welcome', 'money', 'myinbox', 'mine', 'whocan', 'repo', 'ariup']);
    expect(rt.evalNamedFormula('navRepoOn')).toBe(true);
    expect(rt.evalNamedFormula('navAriUpOn')).toBe(true);
    expect(rt.evalNamedFormula('navAriOn')).toBe(false);
    expect(rt.evalNamedFormula('navUploadLabOn')).toBe(false);

    // Navigating to ARI upload lands on scrARIupload in intake mode and highlights "ariup"
    rt.evalAction('=NavGo("ariup")');
    expect(rt.activeScreen).toBe('scrARIupload');
    expect(rt.vars.get('varAriSimpleMode')).toBe('intake');
    expect(rt.evalNamedFormula('navCur')).toBe('ariup');

    // Landing on scrOverview as a unit member auto-switches varAtlasPanel from "overview" to "money"
    const overviewScreen = project.screens.find((s) => s.name === 'scrOverview')!;
    rt.evalAction('=Set(varAtlasPanel, "overview")');
    rt.evalAction(overviewScreen.properties['OnVisible']);
    expect(rt.vars.get('varAtlasPanel')).toBe('money');
    expect(rt.vars.get('varAtlasUnit')).toBe('GGHG');

    // Asking for a fin code from My unit's money opens scrFCRNewTest with the 7-item sidebar
    const ioRow = (rt.evalNamedFormula('atlasRegisterRows') as Record<string, unknown>[])[0];
    rt.evalAction(`=AskFinCode("${ioRow['AllocationID']}")`);
    expect(rt.activeScreen).toBe('scrFCRNewTest');
    expect(rt.vars.get('varNRMode')).toBeNull();
    expect(rt.vars.get('varNRFresh')).toBe(true);
    expect(rt.evalNamedFormula('navCur')).toBe('mine');
    expect(navKeys()).toEqual(['welcome', 'money', 'myinbox', 'mine', 'whocan', 'repo', 'ariup']);

    // Add invoice button on scrFinRequests also routes to scrFCRNewTest
    const finScreen = project.screens.find((s) => s.name === 'scrFinRequests')!;
    let addInvOnSelect = '';
    walkControls(finScreen.children, (ctrl) => {
      if (ctrl.name === 'hxFRAddInv') addInvOnSelect = ctrl.properties['OnSelect'] ?? '';
    });
    expect(addInvOnSelect).toContain('Navigate(scrFCRNewTest, ScreenTransition.None)');

    // Unit Admin sees the 7 items plus DOA approvals and Admin (still no Overview, Internal orders, ARI receipts, Upload lab)
    rt.evalAction('=Set(varTstPreset, "uadmin"); Set(varTstUnit, "QOR")');
    expect(navKeys()).toEqual(['welcome', 'money', 'myinbox', 'mine', 'doa', 'whocan', 'admin', 'repo', 'ariup']);

    // FMC sees brigade views (Overview, Internal orders, FMC inbox, DOA holders, View DOAs, Admin) but not Upload lab
    rt.evalAction('=Set(varTstPreset, "fmc")');
    expect(navKeys()).toContain('overview');
    expect(navKeys()).toContain('register');
    expect(navKeys()).toContain('inbox');
    expect(navKeys()).toContain('repo');
    expect(navKeys()).toContain('ariup');
    expect(navKeys()).not.toContain('uploadlab');

    // Not yet added ("none") cannot access Repository or ARI upload, and scrOverview keeps "overview" for Request access
    rt.evalAction('=Set(varTstPreset, "none"); Set(varAtlasPanel, "overview")');
    expect(navKeys()).not.toContain('repo');
    expect(navKeys()).not.toContain('ariup');
    rt.evalAction(overviewScreen.properties['OnVisible']);
    expect(rt.vars.get('varAtlasPanel')).toBe('overview');

    expect(rt.diagnostics).toEqual([]);
  });

  it('restricts unit members to uploading only ARI receipts and stat decs across scrARIupload, scrAri, and scrAriB', () => {
    const rt = new PowerFxRuntime();
    rt.loadDataSources(createDefaultFixtures());
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);

    const controlMap = (screenName: string) => {
      const screen = project.screens.find((s) => s.name === screenName)!;
      const map = new Map<string, PaControlNode>();
      walkControls(screen.children, (ctrl) => map.set(ctrl.name, ctrl));
      return { screen, map };
    };

    const ari21 = controlMap('scrARIupload');
    const ari1 = controlMap('scrAri');
    const ariB = controlMap('scrAriB');

    const ctrlProp = (
      entry: { map: Map<string, PaControlNode> },
      name: string,
      prop: string
    ) => rt.evalFormula(entry.map.get(name)!.properties[prop], { parent: { Width: 1366, Height: 768 } }, `${name}.${prop}`);

    // Non-FMC roles can never see Box 2 (Activity sheet & invoice) or Desk v1, and see unit-only copy
    for (const [preset, unit] of [['unit', 'GGHG'], ['uadmin', 'QOR'], ['doa', 'QOR']] as const) {
      rt.evalAction(`=Set(varTstPreset, "${preset}"); Set(varTstUnit, "${unit}")`);
      expect(rt.evalNamedFormula('fcrIsFMC')).toBe(false);

      rt.activeScreen = 'scrARIupload';
      rt.evalAction('=Set(varAriView, Blank())');
      rt.evalAction(ari21.screen.properties['OnVisible']);
      expect(rt.vars.get('varAriView')).toBe('unit');
      expect(ctrlProp(ari21, 'hxAYDropS_1', 'Visible')).toBe(false);
      expect(ctrlProp(ari21, 'hxAYDesign_1', 'Visible')).toBe(false);
      expect(ctrlProp(ari21, 'hxAYFoundBar_1', 'Visible')).toBe(false);

      const upHead = String(ctrlProp(ari21, 'hxAYUpHead_1', 'HtmlText'));
      expect(upHead).toContain('only ARI receipts and stat decs');
      expect(upHead).toContain('strictly uploaded by FMCs');

      const monthHelp = String(ctrlProp(ari21, 'hxAYUpMonthHelp_1', 'HtmlText'));
      expect(monthHelp).toContain('Upload only ARI receipts and stat decs');
      expect(monthHelp).toContain('uploaded by your FMC');
      expect(monthHelp).not.toContain('a unit upload has activity sheet pages');

      const emptyMsg = String(ctrlProp(ari21, 'hxAYEmptyMsg_1', 'HtmlText'));
      expect(emptyMsg).toContain('Upload ARI receipts or stat decs to begin');
      expect(emptyMsg).toContain('uploaded by your FMC');

      const heroTxt = String(ctrlProp(ari21, 'hxAYHeroTxt_1', 'HtmlText'));
      expect(heroTxt).not.toContain('Drop receipts or an activity sheet');

      const idleBrief = String(ctrlProp(ari21, 'hxAYIdleBrief_1', 'HtmlText'));
      expect(idleBrief).not.toContain('Upload fuel receipts or an activity sheet');

      const monthsEmpty = String(ctrlProp(ari21, 'hxAYMonthsEmptyTxt_1', 'HtmlText'));
      expect(monthsEmpty).toContain('once your FMC uploads the monthly ARI activity sheet');
      expect(monthsEmpty).toContain('only need to upload your ARI receipts and stat decs');
      expect(ctrlProp(ari21, 'hxAYMonthsGoUp_1', 'Text')).toBe('Upload receipts');

      rt.activeScreen = 'scrAri';
      rt.evalAction('=Set(varAriView, Blank())');
      rt.evalAction(ari1.screen.properties['OnVisible']);
      expect(ctrlProp(ari1, 'hxARDropS', 'Visible')).toBe(false);
      expect(String(ctrlProp(ari1, 'hxARUpHead', 'HtmlText'))).toContain('strictly uploaded by FMCs');

      rt.activeScreen = 'scrAriB';
      rt.evalAction('=Set(varAriView, Blank())');
      rt.evalAction(ariB.screen.properties['OnVisible']);
      expect(ctrlProp(ariB, 'hxABDropS', 'Visible')).toBe(false);
      expect(String(ctrlProp(ariB, 'hxABUpHead', 'HtmlText'))).toContain('strictly uploaded by FMCs');
    }

    // Timer & Make formulas strictly block sheets/invoices outside FMC mode
    for (const [entry, timerName, makeName] of [
      [ari21, 'hxAYTimer_1', 'hxAYMake_1'],
      [ari1, 'hxARTimer', 'hxARMake'],
      [ariB, 'hxABTimer', 'hxABMake'],
    ] as const) {
      const timerFormula = entry.map.get(timerName)!.properties['OnTimerEnd'];
      expect(timerFormula).toContain('zn = "S" && !(varAriView = "fmc" && fcrIsFMC)');
      expect(timerFormula).toContain('zn <> "S" && k1 in ["Sheet", "Invoice"]');
      expect(timerFormula).toContain('zn <> "S" && kind in ["Sheet", "Invoice"]');
      const makeFormula = entry.map.get(makeName)!.properties['OnSelect'];
      expect(makeFormula).toContain('If(!(varAriView = "fmc" && fcrIsFMC)');
    }

    // FMC and G8 Admin in FMC mode retain Box 2; G8 Admin toggled to Unit view hides Box 2
    for (const preset of ['fmc', 'g8'] as const) {
      rt.evalAction(`=Set(varTstPreset, "${preset}"); Set(varAriView, "fmc")`);
      expect(rt.evalNamedFormula('fcrIsFMC')).toBe(true);
      expect(ctrlProp(ari21, 'hxAYDropS_1', 'Visible')).toBe(true);
      expect(ctrlProp(ari21, 'hxAYFoundBar_1', 'Visible')).toBe(false);
      expect(ctrlProp(ari1, 'hxARDropS', 'Visible')).toBe(true);
      expect(ctrlProp(ariB, 'hxABDropS', 'Visible')).toBe(true);
    }

    rt.evalAction('=Set(varTstPreset, "g8"); Set(varAriView, "unit")');
    expect(ctrlProp(ari21, 'hxAYDropS_1', 'Visible')).toBe(false);
    expect(ctrlProp(ari21, 'hxAYDesign_1', 'Visible')).toBe(false);
    expect(ctrlProp(ari1, 'hxARDropS', 'Visible')).toBe(false);
    expect(ctrlProp(ariB, 'hxABDropS', 'Visible')).toBe(false);
    expect(ctrlProp(ari21, 'hxAYMonthsGoUp_1', 'Text')).toBe('Upload receipts');

    expect(rt.diagnostics).toEqual([]);
  });
});
