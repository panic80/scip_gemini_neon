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
});
