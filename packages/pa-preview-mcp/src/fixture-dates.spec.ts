import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStandaloneHtml } from './server';
import { loadPowerAppsProject } from './yaml-loader';
import { PowerFxRuntime } from './powerfx/runtime';

describe('Calendar dates in the live and standalone viewer', () => {
  it('keeps text dates intact through server load, JSON transport and viewer hydration', () => {
    const root = mkdtempSync(join(tmpdir(), 'pa-preview-dates-'));
    const src = join(root, 'Src');
    const day = '2026-12-18';
    const timestamp = '2026-12-18T00:00:00.000Z';
    const instant = new Date(timestamp);
    const fixtures = {
      'G4xG8 ARI Lines': [{ TransDate: day, ConfirmedAt: timestamp }],
      'G4xG8 ARI Bills': [{ RunDate: day, DueDate: day, BillMonth: '2026-12', PaidAt: timestamp }],
      'G4xG8 ARI Receipts': [{ RDate: day, GSRDate: day, GSRAt: timestamp }],
      'G4xG8 Request Documents': [{ GSRDate: timestamp }],
    };
    try {
      mkdirSync(src);
      writeFileSync(join(src, 'App.pa.yaml'), 'App:\n  Properties:\n    StartScreen: =scrHome\n');
      writeFileSync(join(src, 'scrHome.pa.yaml'), 'Screens:\n  scrHome:\n    Children: []\n');
      writeFileSync(join(root, 'preview.fixtures.json'), JSON.stringify(fixtures));
      const server = loadPowerAppsProject(src);
      const html = buildStandaloneHtml({ projectPath: src });
      const payload = JSON.parse(html.match(/window\.__PA_BUNDLE__ = (.+?);<\/script>/s)![1]);

      for (const rows of [server.fixtures, JSON.parse(JSON.stringify(server.fixtures)), payload.fixtures]) {
        expect(rows['G4xG8 ARI Lines'][0].TransDate).toBe(day);
        const runtime = new PowerFxRuntime();
        runtime.loadDataSources(rows);
        expect(runtime.dataSources.get('G4xG8 ARI Lines')?.[0]).toEqual({ TransDate: day, ConfirmedAt: instant });
        expect(runtime.dataSources.get('G4xG8 ARI Receipts')?.[0]).toEqual({ RDate: day, GSRDate: day, GSRAt: instant });
        expect(runtime.dataSources.get('G4xG8 ARI Bills')?.[0]).toEqual({
          RunDate: day, DueDate: day, BillMonth: '2026-12', PaidAt: instant,
        });
        expect(runtime.dataSources.get('G4xG8 Request Documents')?.[0].GSRDate).toEqual(instant);
        runtime.evalAction("=Set(line, First('G4xG8 ARI Lines'))");
        expect(runtime.evalFormula('=line.TransDate & " · fuel"')).toBe(day + ' · fuel');
        expect(runtime.evalFormula('=Text(line.TransDate, "mmm d")')).toBe('Dec 18');
        expect(runtime.evalFormula('=Text(DateValue(line.TransDate), "mmm d")')).toBe('Dec 18');
        expect(runtime.evalFormula('=DateDiff(Date(2026, 12, 18), line.TransDate, TimeUnit.Hours)')).toBe(0);
        expect(runtime.evalFormula('=Text(DateAdd(line.TransDate, 1), "yyyy-mm-dd")')).toBe('2026-12-19');
        expect(runtime.evalFormula('=Day(line.ConfirmedAt)')).toBe(instant.getDate());
        expect(runtime.diagnostics).toEqual([]);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
