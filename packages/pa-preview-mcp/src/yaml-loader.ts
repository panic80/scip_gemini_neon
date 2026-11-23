import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import YAML from 'yaml';
import { PaAppProject, PaControlNode, PaScreen } from './types';
import { hydrateDates } from './fixture-dates';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.angular', '.next', '.cache']);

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

function findPaYamlFiles(dir: string, maxDepth = 4, depth = 0): string[] {
  if (depth > maxDepth || !existsSync(dir)) return [];
  const results: string[] = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        results.push(...findPaYamlFiles(full, maxDepth, depth + 1));
      }
    } else if (entry.isFile() && entry.name.endsWith('.pa.yaml')) {
      results.push(full);
    }
  }
  return results;
}

function findNearbyAppYaml(startFile: string): string | null {
  let dir = dirname(startFile);
  for (let i = 0; i < 4; i++) {
    const direct = join(dir, 'App.pa.yaml');
    if (existsSync(direct)) return direct;
    const inSrc = join(dir, 'Src', 'App.pa.yaml');
    if (existsSync(inSrc)) return inSrc;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function readPreviewAsset(fixturesFile: string, name: unknown, suffix: '.pdf' | '.webp'): Buffer | undefined {
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || !name.endsWith(suffix)) return;
  try {
    const directory = join(realpathSync(dirname(fixturesFile)), 'preview-documents');
    const path = realpathSync(join(directory, name));
    if (dirname(path) === directory && statSync(path).isFile()) return readFileSync(path);
  } catch {
    // Fixture assets may be absent during a project reload.
  }
  return undefined;
}

function loadDocumentFixture(row: Record<string, unknown>, fixturesFile: string): Record<string, unknown> {
  if (!row.PreviewPdf) return row;
  const pdf = readPreviewAsset(fixturesFile, row.PreviewPdf, '.pdf');
  if (!pdf) return row;
  const pages = Array.isArray(row.PreviewPages) ? row.PreviewPages : [];
  const previewPages = pages.map(page => {
    const bytes = readPreviewAsset(fixturesFile, page?.file, '.webp');
    return bytes ? { ...page, src: 'data:image/webp;base64,' + bytes.toString('base64') } : null;
  });
  return {
    ...row, contenttype: 'application/pdf', content: pdf.toString('base64'),
    // A partial set of rendered pages must never stand in for the whole PDF.
    PreviewPages: previewPages.every(Boolean) ? previewPages : [],
  };
}

export interface LoadedProjectBundle {
  project: PaAppProject;
  fixtures: Record<string, Record<string, unknown>[]>;
  fixturesFile: string | null;
  resolvedPath: string;
}

export function loadFixtures(
  targetPath: string,
  appFile: string | null,
  explicitFixturesPath?: string
): { fixtures: Record<string, Record<string, unknown>[]>; fixturesFile: string | null } {
  const candidates: string[] = [];
  if (explicitFixturesPath) {
    candidates.push(resolve(explicitFixturesPath));
  }
  const resolvedTarget = resolve(targetPath);
  const targetDir = existsSync(resolvedTarget) && statSync(resolvedTarget).isFile()
    ? dirname(resolvedTarget)
    : resolvedTarget;

  candidates.push(join(targetDir, 'preview.fixtures.json'));
  if (appFile) {
    const srcDir = dirname(appFile);
    candidates.push(join(srcDir, 'preview.fixtures.json'));
    candidates.push(join(dirname(srcDir), 'preview.fixtures.json'));
  }
  candidates.push(join(dirname(targetDir), 'preview.fixtures.json'));

  for (const file of candidates) {
    if (existsSync(file) && statSync(file).isFile()) {
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
        const hydrated: Record<string, Record<string, unknown>[]> = {};
        for (const [dsName, rows] of Object.entries(raw)) {
          if (Array.isArray(rows)) {
            hydrated[dsName] = rows.map(r => {
              const row = hydrateDates(r) as Record<string, unknown>;
              return dsName === 'G4xG8 Request Documents' && row ? loadDocumentFixture(row, file) : row;
            });
          }
        }
        return { fixtures: hydrated, fixturesFile: file };
      } catch {
        // Ignore malformed fixture file and fall through
      }
    }
  }
  return { fixtures: {}, fixturesFile: null };
}

/**
 * Loads ANY unpacked Power Apps Canvas project from:
 *  - a single `.pa.yaml` screen file
 *  - a `Src/` folder containing `App.pa.yaml` + `*.pa.yaml`
 *  - an app root or monorepo containing unpacked `.pa.yaml` files
 */
export function loadPowerAppsProject(
  inputPath: string,
  explicitFixturesPath?: string
): LoadedProjectBundle {
  const resolved = resolve(inputPath);
  if (!existsSync(resolved)) {
    throw new Error(`Path does not exist: ${resolved}`);
  }

  const stat = statSync(resolved);
  let appFile: string | null = null;
  let screenFiles: { file: string; group: 'app' | 'experiment' }[] = [];
  const componentFiles: string[] = [];

  if (stat.isFile()) {
    if (basename(resolved) === 'App.pa.yaml') {
      appFile = resolved;
      const dir = dirname(resolved);
      for (const f of readdirSync(dir)) {
        if (f.endsWith('.pa.yaml') && f !== 'App.pa.yaml' && !f.startsWith('_')) {
          screenFiles.push({ file: join(dir, f), group: 'app' });
        }
      }
    } else {
      screenFiles.push({ file: resolved, group: 'app' });
      appFile = findNearbyAppYaml(resolved);
    }
  } else {
    const allFiles = findPaYamlFiles(resolved, 4).sort();
    appFile = allFiles.find((f) => basename(f) === 'App.pa.yaml') ?? null;
    const appDir = appFile ? dirname(appFile) : null;

    for (const f of allFiles) {
      const base = basename(f);
      if (base === 'App.pa.yaml' || base.startsWith('_')) continue;
      if (f.includes('/Components/') || f.includes('\\Components\\')) {
        componentFiles.push(f);
        continue;
      }
      const isPrimary = !appDir || dirname(f) === appDir;
      screenFiles.push({ file: f, group: isPrimary ? 'app' : 'experiment' });
    }
  }

  let formulas = '';
  let onStart = '';
  let startScreen = '';
  const appProps: Record<string, string> = {};

  if (appFile && existsSync(appFile)) {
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
  const seenNames = new Set<string>();

  // Process primary app screens before experiments so disambiguation suffix lands on experiments
  screenFiles.sort((a, b) => (a.group === b.group ? a.file.localeCompare(b.file) : a.group === 'app' ? -1 : 1));

  for (const { file, group } of screenFiles) {
    try {
      const parsed = parseScreenFile(file, group);
      for (const s of parsed) {
        if (seenNames.has(s.name)) {
          s.name = `${s.name} (${basename(file, '.pa.yaml')})`;
        }
        seenNames.add(s.name);
        screens.push(s);
      }
    } catch {
      // Skip non-screen .pa.yaml files cleanly
    }
  }

  const components: Record<string, PaControlNode> = {};
  for (const cf of componentFiles) {
    try {
      const doc = YAML.parse(readFileSync(cf, 'utf8')) as Record<string, unknown> | null;
      const defs = (doc?.['ComponentDefinitions'] ?? {}) as Record<string, unknown>;
      for (const [cname, cbody] of Object.entries(defs)) {
        const parsed = normalizeControlEntry({ [cname]: cbody });
        if (parsed) components[cname] = parsed;
      }
    } catch {
      // Skip malformed component files
    }
  }

  const { fixtures, fixturesFile } = loadFixtures(resolved, appFile, explicitFixturesPath);

  return {
    project: {
      app: {
        sourceFile: appFile ?? '',
        formulas,
        onStart,
        startScreen,
        properties: appProps,
      },
      screens,
      components,
      loadedAt: new Date().toISOString(),
    },
    fixtures,
    fixturesFile,
    resolvedPath: resolved,
  };
}
