import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import YAML from 'yaml';
import { PaAppProject, PaControlNode, PaScreen } from './types';

function normalizeControlEntry(entry: Record<string, unknown>): PaControlNode | null {
  const keys = Object.keys(entry);
  if (keys.length === 0) return null;
  const name = keys[0];
  const body = (entry[name] ?? {}) as Record<string, unknown>;
  const rawProps = (body['Properties'] ?? {}) as Record<string, unknown>;
  const properties: Record<string, string> = {};

  for (const [pk, pv] of Object.entries(rawProps)) {
    if (pv !== undefined && pv !== null) {
      properties[pk] = String(pv);
    }
  }

  const rawChildren = Array.isArray(body['Children']) ? body['Children'] : [];
  const children: PaControlNode[] = [];
  for (const child of rawChildren) {
    if (child && typeof child === 'object') {
      const parsed = normalizeControlEntry(child as Record<string, unknown>);
      if (parsed) children.push(parsed);
    }
  }

  return {
    name,
    control: String(body['Control'] ?? ''),
    variant: body['Variant'] ? String(body['Variant']) : undefined,
    properties,
    children,
  };
}

function parseScreenFile(filePath: string, group: 'app' | 'experiment'): PaScreen[] {
  const content = readFileSync(filePath, 'utf8');
  const doc = YAML.parse(content) as Record<string, unknown> | null;
  if (!doc || typeof doc !== 'object') return [];

  const screensObj = (doc['Screens'] ?? null) as Record<string, unknown> | null;
  if (!screensObj || typeof screensObj !== 'object') return [];

  const out: PaScreen[] = [];
  for (const [screenName, screenBodyRaw] of Object.entries(screensObj)) {
    const body = (screenBodyRaw ?? {}) as Record<string, unknown>;
    const rawProps = (body['Properties'] ?? {}) as Record<string, unknown>;
    const properties: Record<string, string> = {};
    for (const [pk, pv] of Object.entries(rawProps)) {
      if (pv !== undefined && pv !== null) properties[pk] = String(pv);
    }

    const rawChildren = Array.isArray(body['Children']) ? body['Children'] : [];
    const children: PaControlNode[] = [];
    for (const child of rawChildren) {
      if (child && typeof child === 'object') {
        const parsed = normalizeControlEntry(child as Record<string, unknown>);
        if (parsed) children.push(parsed);
      }
    }

    out.push({
      name: screenName,
      sourceFile: filePath,
      group,
      properties,
      children,
    });
  }

  return out;
}

export function loadPowerAppsProject(workspaceRoot: string): PaAppProject {
  const srcDir = join(workspaceRoot, 'powerapps', 'G4xG8-Unit-Dashboard', 'Src');
  const appFile = join(srcDir, 'App.pa.yaml');

  let formulas = '';
  let onStart = '';
  let startScreen = '';
  const appProps: Record<string, string> = {};

  if (existsSync(appFile)) {
    const doc = YAML.parse(readFileSync(appFile, 'utf8')) as Record<string, unknown> | null;
    const appObj = (doc?.['App'] ?? {}) as Record<string, unknown>;
    const rawProps = (appObj['Properties'] ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(rawProps)) {
      if (v !== undefined && v !== null) appProps[k] = String(v);
    }
    formulas = appProps['Formulas'] ?? '';
    onStart = appProps['OnStart'] ?? '';
    startScreen = appProps['StartScreen'] ?? '';
  }

  const screens: PaScreen[] = [];

  if (existsSync(srcDir)) {
    const files = readdirSync(srcDir)
      .filter((f) => f.endsWith('.pa.yaml') && f !== 'App.pa.yaml' && !f.startsWith('_'))
      .sort();

    for (const f of files) {
      const fullPath = join(srcDir, f);
      try {
        screens.push(...parseScreenFile(fullPath, 'app'));
      } catch (err) {
        console.error(`[yaml-loader] Failed parsing ${f}:`, err);
      }
    }
  }

  // Also load standalone ARI redesign experiments
  const expDir = join(workspaceRoot, 'powerapps', 'scrAri');
  if (existsSync(expDir)) {
    const files = readdirSync(expDir).filter((f) => f.endsWith('.pa.yaml')).sort();
    for (const f of files) {
      const fullPath = join(expDir, f);
      try {
        const parsed = parseScreenFile(fullPath, 'experiment');
        for (const s of parsed) {
          // Disambiguate if a screen name already exists in Src/
          if (screens.some((x) => x.name === s.name)) {
            s.name = `${s.name} (${basename(f, '.pa.yaml')})`;
          }
          screens.push(s);
        }
      } catch (err) {
        console.error(`[yaml-loader] Failed parsing experiment ${f}:`, err);
      }
    }
  }

  // Load Canvas Components
  const components: Record<string, PaControlNode> = {};
  const compDir = join(srcDir, 'Components');
  if (existsSync(compDir)) {
    for (const f of readdirSync(compDir).filter((x) => x.endsWith('.pa.yaml'))) {
      try {
        const doc = YAML.parse(readFileSync(join(compDir, f), 'utf8')) as Record<string, unknown> | null;
        const defs = (doc?.['ComponentDefinitions'] ?? {}) as Record<string, unknown>;
        for (const [cname, cbody] of Object.entries(defs)) {
          const parsed = normalizeControlEntry({ [cname]: cbody });
          if (parsed) components[cname] = parsed;
        }
      } catch (err) {
        console.error(`[yaml-loader] Failed parsing component ${f}:`, err);
      }
    }
  }

  // Put scrTestIntro and scrOverview at the top for ergonomics
  const priority = ['scrTestIntro', 'scrOverview', 'scrFinRequests', 'scrDOAHolders', 'scrWhoCanSign', 'scrViewDOAs', 'scrAdmin', 'scrRequestAccess', 'scrFCRNew', 'scrIODetail'];
  screens.sort((a, b) => {
    if (a.group !== b.group) return a.group === 'app' ? -1 : 1;
    const ia = priority.indexOf(a.name);
    const ib = priority.indexOf(b.name);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name);
  });

  return {
    app: {
      sourceFile: appFile,
      formulas,
      onStart,
      startScreen,
      properties: appProps,
    },
    screens,
    components,
    loadedAt: new Date().toISOString(),
  };
}
