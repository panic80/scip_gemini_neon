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
    expect(project.screens.length).toBeGreaterThanOrEqual(14);
    expect(project.screens.some((s) => s.name === 'scrTestIntro')).toBe(true);
    expect(project.screens.some((s) => s.name === 'scrOverview')).toBe(true);
    expect(project.screens.some((s) => s.name === 'scrWelcome')).toBe(true);
  });

  it.each([
    ['scrARIDesk', 'hxAY', '_1', 'ari'],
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

    rt.evalAction('=NavGo("ari")');
    expect(rt.activeScreen).toBe('scrARIDesk');
    expect(rt.evalNamedFormula('navCur')).toBe('ari');

    // Unit member (Unit personnel) — even when impersonated by a real G8 Admin — sees ONLY the exact 7 items
    rt.evalAction('=Set(varTstPreset, "unit"); Set(varTstUnit, "GGHG")');
    expect(navKeys()).toEqual(['welcome', 'money', 'myinbox', 'mine', 'whocan', 'repo', 'ariup']);
    expect(rt.evalNamedFormula('navRepoOn')).toBe(true);
    expect(rt.evalNamedFormula('navAriUpOn')).toBe(true);
    expect(rt.evalNamedFormula('navAriOn')).toBe(false);
    expect(rt.evalNamedFormula('navUploadLabOn')).toBe(false);

    // Unit navigation opens the calendar directly.
    rt.evalAction('=NavGo("ariup")');
    expect(rt.activeScreen).toBe('scrARIGuidedCalendar');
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

  it('keeps one calendar upload and a separate ARI desk without file inputs', () => {
    const ari = project.screens.filter(s => /^scrARI/i.test(s.name));
    expect(ari.map(s => s.name).sort()).toEqual(['scrARIDesk', 'scrARIGuidedCalendar']);
    for (const screen of ari) {
      const attachments: string[] = [];
      walkControls(screen.children, control => {
        if (control.control.startsWith('ModernAttachments@')) attachments.push(control.name);
        expect(control.name).not.toMatch(/^agc(TopTest|[A-D])$/);
      });
      expect(attachments.sort()).toEqual(screen.name === 'scrARIDesk' ? [] : ['agcUp', 'agcUpS']);
    }
  });

  it('limits monthly documents to FMC and keeps the receipt calendar available to units', () => {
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

    const upload = controlMap('scrARIGuidedCalendar');
    const desk = controlMap('scrARIDesk');
    expect(desk.map.has('hxAYDesign_1')).toBe(false);
    expect(desk.map.has('hxAYFoundBar_1')).toBe(false);

    const ctrlProp = (
      entry: { map: Map<string, PaControlNode> },
      name: string,
      prop: string
    ) => rt.evalFormula(entry.map.get(name)!.properties[prop], { parent: { Width: 1366, Height: 768 } }, `${name}.${prop}`);

    const openUpload = () => {
      rt.evalAction('=NavGo("ariup")');
      rt.evalAction(upload.screen.properties['OnVisible']);
    };

    for (const [preset, unit] of [['unit', 'GGHG'], ['uadmin', 'QOR'], ['doa', 'QOR']] as const) {
      rt.evalAction(`=Set(varTstPreset, "${preset}"); Set(varTstUnit, "${unit}"); Set(varAriView, Blank())`);
      expect(rt.evalNamedFormula('fcrIsFMC')).toBe(false);
      openUpload();
      expect(rt.vars.get('varAriView')).toBe('unit');
      expect(ctrlProp(upload, 'agcUp', 'Visible')).toBe(true);
      expect(ctrlProp(upload, 'agcGsrBy', 'Visible')).toBe(true);
      expect(ctrlProp(upload, 'agcMonthly', 'Visible')).toBe(false);
      expect(ctrlProp(upload, 'agcUpS', 'Visible')).toBe(false);
      const intro = String(ctrlProp(upload, 'agcIntro', 'HtmlText'));
      expect(intro).toContain('Upload ARI receipts');
      expect(intro).toContain('statutory declaration');
      expect(intro).not.toContain('activity sheet');

      rt.evalAction('=Set(varAriUpMonth, "2025-01")');
      rt.evalAction(upload.map.get('agcM05')!.properties['OnSelect']);
      expect(rt.vars.get('varAriUpMonth')).toBe('2025-05');
      rt.evalAction(upload.map.get('agcDesk')!.properties['OnSelect']);
      expect(rt.activeScreen).toBe('scrARIDesk');

      const emptyMsg = String(ctrlProp(desk, 'hxAYEmptyMsg_1', 'HtmlText'));
      expect(emptyMsg).toContain('Upload ARI receipts or stat decs to begin');
      expect(emptyMsg).toContain('uploaded by your FMC');

      const heroTxt = String(ctrlProp(desk, 'hxAYHeroTxt_1', 'HtmlText'));
      expect(heroTxt).not.toContain('Drop receipts or an activity sheet');

      const idleBrief = String(ctrlProp(desk, 'hxAYIdleBrief_1', 'HtmlText'));
      expect(idleBrief).not.toContain('Upload fuel receipts or an activity sheet');

      const monthsEmpty = String(ctrlProp(desk, 'hxAYMonthsEmptyTxt_1', 'HtmlText'));
      expect(monthsEmpty).toContain('once your FMC uploads the monthly ARI activity sheet');
      expect(monthsEmpty).toContain('only need to upload your ARI receipts and stat decs');
      expect(ctrlProp(desk, 'hxAYMonthsGoUp_1', 'Text')).toBe('Upload receipts');
    }

    for (const preset of ['fmc', 'g8'] as const) {
      rt.evalAction(`=Set(varTstPreset, "${preset}"); Set(varAriView, "fmc")`);
      expect(rt.evalNamedFormula('fcrIsFMC')).toBe(true);
      openUpload();
      expect(ctrlProp(upload, 'agcUp', 'Visible')).toBe(true);
      expect(ctrlProp(upload, 'agcGsrBy', 'Visible')).toBe(false);
      expect(ctrlProp(upload, 'agcMonthly', 'Visible')).toBe(true);
      rt.evalAction(upload.map.get('agcMonthly')!.properties['OnSelect']);
      expect(ctrlProp(upload, 'agcUpS', 'Visible')).toBe(true);
      expect(ctrlProp(upload, 'agcUp', 'Visible')).toBe(false);
    }

    rt.evalAction('=Set(varTstPreset, "g8"); Set(varAriView, "unit")');
    expect(ctrlProp(upload, 'agcMonthly', 'Visible')).toBe(false);
    expect(ctrlProp(upload, 'agcUpS', 'Visible')).toBe(false);
    expect(ctrlProp(desk, 'hxAYMonthsGoUp_1', 'Text')).toBe('Upload receipts');
    expect(rt.diagnostics).toEqual([]);
  });

  it('rejects sheets and invoices submitted by a unit through either upload input', () => {
    const rt = new PowerFxRuntime();
    const fixtures = createDefaultFixtures();
    fixtures['G4xG8 Units'] = fixtures['G4xG8 Units'].map(unit => ({ ...unit, UIC: unit['UnitCode'] }));
    rt.loadDataSources(fixtures);
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);
    rt.evalAction('=Set(varTstPreset, "unit"); Set(varTstUnit, "GGHG"); NavGo("ariup")');
    const upload = project.screens.find(s => s.name === 'scrARIGuidedCalendar')!;
    rt.evalAction(upload.properties['OnVisible']);
    const controls = new Map<string, PaControlNode>();
    walkControls(upload.children, control => controls.set(control.name, control));

    // Exercise the handlers even if a monthly document reaches a hidden upload control.
    // The reader is synthetic. Only the app can decide whether that file is accepted.
    const timer = controls.get('agcTimer')!.properties['OnTimerEnd'];
    const make = controls.get('agcMake')!.properties['OnSelect'];
    const evaluate = rt.evalExpr.bind(rt);
    const attempts: string[] = [];
    let kind = 'Sheet';
    rt.evalExpr = (expr, scope) => {
      if (expr.type === 'call') {
        const fn = expr.callee;
        if (fn.type === 'member' && fn.object.type === 'ident' && fn.property === 'Run') {
          attempts.push(fn.object.name);
          return { result: 'synthetic document', itemid: '7011' };
        }
        if (fn.type === 'ident' && fn.name.toLowerCase() === 'parsejson') {
          return { pages: 1, read: [{ Value: { kind, method: 'native' } }] };
        }
      }
      return evaluate(expr, scope);
    };
    for (const box of ['S', 'R']) {
      for (kind of ['Sheet', 'Invoice']) {
        attempts.length = 0;
        const attachment = { DisplayName: 'monthly.pdf', Value: 'local' };
        rt.vars.set('agcUpS', { Attachments: box === 'S' ? [attachment] : [] });
        rt.vars.set('agcUp', { Attachments: box === 'R' ? [attachment] : [] });
        rt.collections.set('colAriQ', [{ I: 1, J: 1, Z: box, Name: attachment.DisplayName, St: 'wait' }]);
        rt.evalAction('=Set(varAriUpMonth, "2026-12"); Set(varAriQ, 1); Set(varAriQn, 1); Set(varAriLock, false); ' +
          'Set(varAriDropUnit, varAriUnit); Set(varAriDropMonth, varAriUpMonth); Set(varAriDropTest, tstOn)');
        rt.evalAction(timer);
        expect(rt.collections.get('colAriQ')?.[0]).toMatchObject({ St: 'rejected', Kind: 'fmc' });
        expect(attempts).toEqual(['G4xG8ReadQuote']);
        rt.collections.set('colAriLoad', [{ Kind: kind, Name: attachment.DisplayName }]);
        rt.evalAction(make);
        expect(rt.notifications[0].message).toContain('Check your FMC access');
        expect(attempts).toEqual(['G4xG8ReadQuote']);
      }
    }
    rt.evalExpr = evaluate;

    expect(rt.diagnostics).toEqual([]);
  });

  it('evaluates Wave 2 shared UDFs, U6 real-G8 gating, and deleted-control invariants cleanly', () => {
    const rt = new PowerFxRuntime();
    rt.loadDataSources(createDefaultFixtures());
    rt.loadAppFormulas(project.app.formulas);
    rt.runOnStart(project.app.onStart);

    const norm = (v: unknown) => String(v).replace(/[\u00a0\u202f]/g, ' ');

    // EscHtml including inside ForAll(... As s, EscHtml(s.x)) scope isolation
    expect(rt.evalFormula('=EscHtml("A & <B> C")')).toBe('A &amp; &lt;B&gt; C');
    expect(rt.evalFormula('=Concat(ForAll(Table({x: "<b>A&B</b>"}) As s, {v: EscHtml(s.x)}), v, ",")')).toBe('&lt;b&gt;A&amp;B&lt;/b&gt;');

    // FmtDoaLimit & FmtMoney (EN and FR)
    rt.evalAction('=Set(varDOALanguage, "EN")');
    expect(rt.evalFormula('=FmtDoaLimit(5000, "Up to budget", "Unlimited")')).toBe('$5,000');
    expect(rt.evalFormula('=FmtDoaLimit(0, "Up to budget", "Unlimited")')).toBe('Up to budget');
    expect(rt.evalFormula('=FmtDoaLimit(1000000000, "Up to budget", "Unlimited")')).toBe('Unlimited');
    expect(rt.evalFormula('=FmtDoaLimit(Blank(), "Up to budget", "Unlimited")')).toBe('–');
    expect(rt.evalFormula('=FmtMoney(-1234.5, 2, true)')).toBe('-$1,234.50');
    expect(rt.evalFormula('=FmtMoney(1234.5, 1, false)')).toBe('1,234.5');
    expect(rt.evalFormula('=FmtMoney(1234, 0, true)')).toBe('$1,234');
    expect(rt.evalFormula('=FmtMoney(Blank(), 2, true)')).toBe('–');

    rt.evalAction('=Set(varDOALanguage, "FR")');
    expect(norm(rt.evalFormula('=FmtDoaLimit(5000, "Selon le budget", "Illimité")'))).toBe('5 000 $');
    expect(norm(rt.evalFormula('=FmtMoney(-1234.5, 2, true)'))).toBe('-1 234,50 $');
    expect(norm(rt.evalFormula('=FmtMoney(1234.5, 1, false)'))).toBe('1 234,5');

    // Theme / HTML / SVG / parser helpers
    rt.evalAction('=Set(varDOALanguage, "EN")');
    expect(rt.evalFormula('=ThemeHex("Nav")')).toBe('#10283F');
    expect(rt.evalFormula('=ThemeHex("#ABCDEF")')).toBe('#ABCDEF');
    expect(rt.evalFormula('=PillHtml("A&B", "InfoBg", "InfoText")')).toContain('A&amp;B');
    expect(rt.evalFormula('=EmptyHtml("<Title>", "Body", true)')).toContain('&lt;Title&gt;');
    expect(rt.evalFormula('=CalloutHtml("<T>", "B", "WarnBg", "WarnText", "WarnText")')).toContain('&lt;T&gt;');
    expect(rt.evalFormula('=RowFrameCss(56, true)')).toContain('#1F5FBF');
    expect(rt.evalFormula('=TblHeadHtml("<span>H</span>")')).toContain('<span>H</span>');
    expect(rt.evalFormula('=SvgBadge(28, 7, "InfoBg", "#BFDBFE", "<circle/>")')).toContain('data:image/svg+xml;utf8,');
    expect(rt.evalFormula('=ParseFcPart("Cost Center: 1234 | GL: 5678", "GL:")')).toBe('5678');
    expect(rt.evalFormula('=ParseFcPart("IO: 9999|Fund: F1", "IO:")')).toBe('9999');
    expect(String(rt.evalFormula('=WcLimText(5000)'))).toContain('$5,000');

    // U6 real-G8 gate & ulCanAccess
    rt.evalAction('=Set(varTstPreset, "g8")');
    const realG8 = Boolean(rt.evalNamedFormula('accRealG8Admin'));
    expect(rt.evalNamedFormula('admCanRealG8')).toBe(realG8);
    if (!realG8) {
      const admTabKeys = (rt.evalNamedFormula('admTabs') as Record<string, unknown>[]).map((t) => t['K']);
      expect(admTabKeys).not.toContain('units');
      expect(admTabKeys).not.toContain('settings');
      rt.evalAction('=Set(varAdmPanel, "unit")');
      expect(rt.evalNamedFormula('admPanel')).toBe('');
      rt.evalAction('=Set(varAdmPanel, "setting")');
      expect(rt.evalNamedFormula('admPanel')).toBe('');
    }
    expect(typeof rt.evalNamedFormula('ulCanAccess')).toBe('boolean');

    // Deleted controls absent & hx*HeadDrag.Html bound cleanly across all 14 screens
    const byScreen = (name: string) => {
      const screen = project.screens.find((s) => s.name === name)!;
      const map = new Map<string, PaControlNode>();
      walkControls(screen.children, (ctrl) => map.set(ctrl.name, ctrl));
      return map;
    };
    const expectAbsent = (screenName: string, names: string[]) => {
      const m = byScreen(screenName);
      for (const n of names) expect(m.has(n)).toBe(false);
    };
    expectAbsent('scrOverview', ['hxIOHead']);
    expectAbsent('scrFinRequests', ['hxFRHead']);
    expectAbsent('scrDOAHolders', ['hxDHHead']);
    expectAbsent('scrViewDOAs', ['hxDVHead']);
    expectAbsent('scrFCRNewTest', [
      'hxNFvHas', 'hxNFvFHas', 'hxNFvRDate', 'hxNFvLowN', 'hxNFvSelN',
      'hxNFvCost', 'hxNFvMax', 'hxNFvNeed', 'hxNFvNotLow', 'hxNFvStepOK',
    ]);
    expectAbsent('scrARIDesk', ['hxAYReload_1', 'hxAYMatch_1', 'hxAYRenum_1']);

    expect(byScreen('scrOverview').get('hxIOHeadDrag')!.properties['Html']).toBe('=ioHeadHtml');
    expect(byScreen('scrFinRequests').get('hxFRHeadDrag')!.properties['Html']).toBe('=frHeadHtml');
    expect(byScreen('scrDOAHolders').get('hxDHHeadDrag')!.properties['Html']).toBe('=dhHeadHtml');
    expect(byScreen('scrViewDOAs').get('hxDVHeadDrag')!.properties['Html']).toBe('=dvHeadHtml');

    expect(project.screens.length).toBeGreaterThanOrEqual(14);
    expect(rt.diagnostics).toEqual([]);
  });
});
