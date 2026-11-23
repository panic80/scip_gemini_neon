import { describe, it, expect, afterAll } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { loadPowerAppsProject, readPreviewAsset } from './yaml-loader';
import { PowerFxRuntime } from './powerfx/runtime';
import { validateProjectPowerFx } from './mcp';
import { buildStandaloneHtml, startPreviewServer, stopPreviewServer } from './server';

// Create a self-contained sample Power Apps .pa.yaml fixture so tests run anywhere
const fixtureRoot = mkdtempSync(join(tmpdir(), 'pa-preview-mcp-test-'));
const fixtureSrc = join(fixtureRoot, 'Src');
mkdirSync(fixtureSrc, { recursive: true });

writeFileSync(
  join(fixtureSrc, 'App.pa.yaml'),
  `App:
  Properties:
    Formulas: |-
      =lblTitle = If(Coalesce(varLang, "EN") = "FR", "Bonjour", "Hello");
      itemRows = Filter(colItems, Active = true);
    OnStart: |-
      =Set(varLang, "EN");
      ClearCollect(colItems, 'Sample Items');
    StartScreen: =scrHome
`,
  'utf8'
);

writeFileSync(
  join(fixtureSrc, 'scrHome.pa.yaml'),
  `Screens:
  scrHome:
    Properties:
      Fill: =ColorValue("#F3F5F8")
    Children:
      - rootBox:
          Control: GroupContainer@1.5.0
          Variant: AutoLayout
          Properties:
            LayoutDirection: =LayoutDirection.Vertical
            Width: =Parent.Width
            Height: =Parent.Height
          Children:
            - lblHead:
                Control: Label@2.5.1
                Properties:
                  Text: =lblTitle & " (" & Text(CountRows(itemRows)) & ")"
                  Height: =36
            - galItems:
                Control: Gallery@2.15.0
                Variant: Vertical
                Properties:
                  Items: =itemRows
                  TemplateSize: =48
                  Height: =CountRows(itemRows) * 48
                Children:
                  - lblItem:
                      Control: Label@2.5.1
                      Properties:
                        Text: =ThisItem.Title
`,
  'utf8'
);

writeFileSync(
  join(fixtureRoot, 'preview.fixtures.json'),
  JSON.stringify({
    'Sample Items': [
      { ID: 1, Title: 'First item', Active: true },
      { ID: 2, Title: 'Second item', Active: true },
      { ID: 3, Title: 'Archived item', Active: false },
    ],
  }),
  'utf8'
);

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
});

describe('pa-preview-mcp universal loader & tools', () => {
  it('enables a help link from its document URL even when no receipts exist', () => {
    const runtime = new PowerFxRuntime();
    const path = '/preview-documents/ari-help-note.pdf';
    const properties = {
      URL: "=LookUp('G4xG8 Request Documents', RequestRef = \"ARI-HELP\" && 'File name with extension' = \"ari-help-note.pdf\", 'Link to item')",
      DisplayMode: '=If(IsBlank(Self.URL), DisplayMode.Disabled, DisplayMode.Edit)',
    };
    const self = { name: 'helpLink', properties, getProp: (name: string) => name === 'URL' ? runtime.evalFormula(properties.URL) : null };
    const mode = () => runtime.evalFormula(properties.DisplayMode, { self });
    const receipt = { RequestRef: 'ARI-DEMO', 'File name with extension': 'receipts.pdf', 'Link to item': '/receipts.pdf' };
    const guide = { RequestRef: 'ARI-HELP', 'File name with extension': 'ari-help-note.pdf', 'Link to item': path };
    runtime.loadDataSources({ 'G4xG8 Request Documents': [receipt] });
    expect(mode()).toBe('Disabled');
    runtime.loadDataSources({ 'G4xG8 Request Documents': [receipt, guide] });
    expect(runtime.evalFormula(properties.URL)).toBe(path);
    expect(mode()).toBe('Edit');
  });

  it('resolves a receipt document locally and serves the same PDF bytes for reading', async () => {
    const fixturesFile = join(fixtureRoot, 'pdf-fixtures.json');
    const assetDir = join(fixtureRoot, 'preview-documents');
    mkdirSync(assetDir, { recursive: true });
    const bytes = Buffer.from('%PDF-1.4\n% receipt fixture\n%%EOF\n');
    writeFileSync(join(assetDir, 'demo.pdf'), bytes);
    writeFileSync(join(assetDir, 'page.webp'), Buffer.from('page preview'));
    writeFileSync(fixturesFile, JSON.stringify({
      'G4xG8 Request Documents': [{ ID: 11, PreviewPdf: 'demo.pdf', PreviewPages: [{ file: 'page.webp' }] }],
      'G4xG8 ARI Receipts': [{ ID: 12, DocId: 11, RDate: '2026-11-20' }],
    }));
    const { fixtures } = loadPowerAppsProject(fixtureSrc, fixturesFile);
    const runtime = new PowerFxRuntime();
    runtime.loadDataSources(fixtures);
    expect(runtime.evalFormula('=G4xG8GetRequestDocument.Run(11).content')).toBe(bytes.toString('base64'));
    expect(runtime.evalFormula('=G4xG8GetRequestDocument.Run(11).contenttype')).toBe('application/pdf');
    expect(runtime.evalFormula('=G4xG8GetRequestDocument.Run(22)')).toBeNull();
    expect(fixtures['G4xG8 ARI Receipts'][0].RDate).toBe('2026-11-20');
    expect(fixtures['G4xG8 Request Documents'][0].PreviewPages).toMatchObject([
      { src: 'data:image/webp;base64,' + Buffer.from('page preview').toString('base64') },
    ]);
    expect(readPreviewAsset(fixturesFile, '../demo.pdf', '.pdf')).toBeUndefined();
    const server = await startPreviewServer({ projectPath: fixtureSrc, fixturesPath: fixturesFile, port: 0 });
    try {
      const url = new URL('/preview-documents/demo.pdf', server.localUrl);
      const response = await fetch(url);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
      expect((await fetch(new URL('/preview-documents/missing.pdf', url))).status).toBe(404);
    } finally {
      await stopPreviewServer(server.port);
    }
  });

  it('auto-discovers screens, App.pa.yaml, and preview.fixtures.json from root, Src/, and single file', () => {
    const fromRoot = loadPowerAppsProject(fixtureRoot);
    expect(fromRoot.project.screens.map((s) => s.name)).toEqual(['scrHome']);
    expect(fromRoot.project.app.formulas).toContain('lblTitle');
    expect(fromRoot.fixturesFile).toContain('preview.fixtures.json');

    const fromSrc = loadPowerAppsProject(fixtureSrc);
    expect(fromSrc.project.screens.map((s) => s.name)).toEqual(['scrHome']);
    expect(fromSrc.fixturesFile).toContain('preview.fixtures.json');

    const fromSingle = loadPowerAppsProject(join(fixtureSrc, 'scrHome.pa.yaml'));
    expect(fromSingle.project.screens.map((s) => s.name)).toEqual(['scrHome']);
    expect(fromSingle.project.app.sourceFile).toContain('App.pa.yaml');
  });

  it('validates Power Fx across all screens with zero errors', () => {
    const report = validateProjectPowerFx({ path: fixtureRoot });
    expect(report.screensChecked).toEqual(['scrHome']);
    expect(report.controlsChecked).toBe(4);
    expect(report.diagnosticCount).toBe(0);

    // If running inside the parent G4xG8 monorepo, also sweep the real app
    const g4App = resolve(process.cwd(), '../../powerapps/G4xG8-Unit-Dashboard/Src');
    if (existsSync(g4App)) {
      const realReport = validateProjectPowerFx({ path: g4App });
      expect(realReport.screensChecked.length).toBeGreaterThanOrEqual(15);
      expect(realReport.diagnosticCount).toBe(0);
    }
  });

  it('starts the live HTTP previewer server, serves viewer + /api/project, and stops cleanly', async () => {
    const running = await startPreviewServer({
      projectPath: fixtureSrc,
      screen: 'scrHome',
      port: 0,
    });

    try {
      const htmlRes = await fetch(`http://127.0.0.1:${running.port}/`);
      expect(htmlRes.status).toBe(200);
      expect(await htmlRes.text()).toContain('viewer.js');

      const jsRes = await fetch(`http://127.0.0.1:${running.port}/viewer.js`);
      expect(jsRes.status).toBe(200);
      expect((await jsRes.text()).length).toBeGreaterThan(5000);

      const apiRes = await fetch(`http://127.0.0.1:${running.port}/api/project`);
      expect(apiRes.status).toBe(200);
      const data = (await apiRes.json()) as { project: { screens: { name: string }[] } };
      expect(data.project.screens.map((s) => s.name)).toEqual(['scrHome']);
    } finally {
      const stopped = await stopPreviewServer(running.port);
      expect(stopped).toEqual([running.port]);
    }
  });

  it('exports a self-contained single-file HTML preview', () => {
    const html = buildStandaloneHtml({
      projectPath: fixtureSrc,
      screen: 'scrHome',
      width: 1366,
      height: 768,
    });
    expect(html).toContain('window.__PA_BUNDLE__');
    expect(html).toContain('scrHome');
    expect(html.length).toBeGreaterThan(20000);
  });

  it('speaks valid MCP JSON-RPC over stdio (initialize -> tools/list -> tools/call)', async () => {
    const child = spawn(process.execPath, [resolve(process.cwd(), 'dist/mcp.js')], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const responses: Record<string, unknown>[] = [];
    let buffer = '';

    const waitForId = (id: number) =>
      new Promise<Record<string, unknown>>((resolveMsg, rejectMsg) => {
        const timer = setTimeout(() => rejectMsg(new Error(`Timeout waiting for MCP response id=${id}`)), 5000);
        const check = () => {
          const found = responses.find((r) => r['id'] === id);
          if (found) {
            clearTimeout(timer);
            resolveMsg(found);
          } else {
            setTimeout(check, 20);
          }
        };
        check();
      });

    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
          try {
            responses.push(JSON.parse(trimmed) as Record<string, unknown>);
          } catch {
            // ignore non-json
          }
        }
      }
    });

    const send = (msg: Record<string, unknown>) => {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
    };

    try {
      send({
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'vitest', version: '1.0.0' },
        },
      });
      const initRes = await waitForId(1);
      expect(initRes['result']).toBeDefined();

      send({ method: 'notifications/initialized' });
      send({ id: 2, method: 'tools/list', params: {} });
      const listRes = await waitForId(2);
      const tools = ((listRes['result'] as { tools: { name: string }[] })?.tools ?? []).map((t) => t.name);
      expect(tools).toEqual(
        expect.arrayContaining(['list_screens', 'preview_start', 'preview_stop', 'validate_powerfx', 'export_html'])
      );

      send({
        id: 3,
        method: 'tools/call',
        params: { name: 'list_screens', arguments: { path: fixtureSrc } },
      });
      const callRes = await waitForId(3);
      const text = ((callRes['result'] as { content: { text: string }[] })?.content?.[0]?.text) ?? '';
      expect(text).toContain('scrHome');
    } finally {
      child.kill();
    }
  });
});
