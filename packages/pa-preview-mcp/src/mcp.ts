import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadPowerAppsProject } from './yaml-loader';
import { PowerFxRuntime } from './powerfx/runtime';
import { PaControlNode } from './types';
import { buildStandaloneHtml, startPreviewServer, stopPreviewServer } from './server';

function countControls(nodes: PaControlNode[]): number {
  let total = 0;
  for (const n of nodes) {
    total += 1 + countControls(n.children);
  }
  return total;
}

function walkControls(nodes: PaControlNode[], fn: (n: PaControlNode) => void) {
  for (const n of nodes) {
    fn(n);
    if (n.children.length > 0) walkControls(n.children, fn);
  }
}

export function validateProjectPowerFx(options: {
  path: string;
  screen?: string;
  fixturesPath?: string;
  vars?: Record<string, unknown>;
}) {
  const bundle = loadPowerAppsProject(options.path, options.fixturesPath);
  const rt = new PowerFxRuntime();
  rt.loadScreens(bundle.project.screens);
  rt.loadDataSources(bundle.fixtures);
  rt.loadAppFormulas(bundle.project.app.formulas);
  rt.runOnStart(bundle.project.app.onStart);

  if (options.vars) {
    for (const [k, v] of Object.entries(options.vars)) {
      rt.vars.set(k, v);
    }
    rt.invalidateCache();
  }

  const targetScreens = options.screen
    ? bundle.project.screens.filter((s) => s.name === options.screen)
    : bundle.project.screens;

  const visualProps = ['Visible', 'Width', 'Height', 'X', 'Y', 'Fill', 'Color', 'Text', 'HtmlText', 'Items'];
  let controlsChecked = 0;
  let propertiesEvaluated = 0;

  for (const scr of targetScreens) {
    rt.activeScreen = scr.name;
    walkControls(scr.children, (ctrl) => {
      controlsChecked++;
      for (const prop of visualProps) {
        if (ctrl.properties[prop] !== undefined) {
          propertiesEvaluated++;
          rt.evalFormula(
            ctrl.properties[prop],
            { parent: { Width: 1366, Height: 768, TemplateWidth: 600, TemplateHeight: 64 } },
            `${scr.name}.${ctrl.name}.${prop}`
          );
        }
      }
    });
  }

  return {
    resolvedPath: bundle.resolvedPath,
    fixturesFile: bundle.fixturesFile,
    screensChecked: targetScreens.map((s) => s.name),
    controlsChecked,
    propertiesEvaluated,
    diagnosticCount: rt.diagnostics.length,
    diagnostics: rt.diagnostics,
  };
}

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'pa-preview-mcp',
    version: '0.1.0',
  });

  server.tool(
    'list_screens',
    'List all Power Apps Canvas screens, components, and control counts found in an unpacked .pa.yaml directory or file.',
    {
      path: z.string().describe('Absolute or relative path to a Power Apps project directory, Src/ folder, or single .pa.yaml file.'),
    },
    async ({ path }) => {
      const bundle = loadPowerAppsProject(path);
      const summary = {
        resolvedPath: bundle.resolvedPath,
        appYaml: bundle.project.app.sourceFile || null,
        fixturesFile: bundle.fixturesFile,
        components: Object.keys(bundle.project.components),
        screens: bundle.project.screens.map((s) => ({
          name: s.name,
          group: s.group,
          controlCount: countControls(s.children),
          sourceFile: s.sourceFile,
        })),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
      };
    }
  );

  server.tool(
    'preview_start',
    'Start (or switch) a live interactive Power Apps .pa.yaml preview server. Returns both localhost and Tailscale URLs (when Tailscale is available). Reads .pa.yaml fresh from disk on every Reload YAML.',
    {
      path: z.string().describe('Path to unpacked Power Apps repo, Src/ folder, or .pa.yaml file.'),
      screen: z.string().optional().describe('Optional screen name to open initially.'),
      port: z.number().int().min(1024).max(65535).optional().describe('Port to listen on (default 4205; pass 0 for ephemeral).'),
      fixturesPath: z.string().optional().describe('Optional path to a JSON file mapping SharePoint/Dataverse data source names to arrays of sample rows.'),
    },
    async ({ path, screen, port, fixturesPath }) => {
      const running = await startPreviewServer({
        projectPath: path,
        screen,
        port,
        fixturesPath,
      });
      const bundle = loadPowerAppsProject(path, fixturesPath);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                status: 'running',
                port: running.port,
                localUrl: running.localUrl,
                tailscaleUrl: running.tailscaleUrl,
                fixturesFile: bundle.fixturesFile,
                screens: bundle.project.screens.map((s) => s.name),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    'preview_stop',
    'Stop one or all running Power Apps preview HTTP servers started by this MCP session.',
    {
      port: z.number().int().optional().describe('Optional port to stop. Omit to stop all running preview servers.'),
    },
    async ({ port }) => {
      const stopped = await stopPreviewServer(port);
      return {
        content: [{ type: 'text', text: JSON.stringify({ stoppedPorts: stopped }, null, 2) }],
      };
    }
  );

  server.tool(
    'validate_powerfx',
    'Evaluate App.Formulas, App.OnStart, and visual Power Fx formulas across one or all screens in a .pa.yaml project and return any evaluation diagnostics.',
    {
      path: z.string().describe('Path to unpacked Power Apps repo, Src/ folder, or .pa.yaml file.'),
      screen: z.string().optional().describe('Optional single screen name to validate. Omit to sweep all screens.'),
      fixturesPath: z.string().optional().describe('Optional path to a preview.fixtures.json file.'),
      vars: z.record(z.unknown()).optional().describe('Optional Power Fx global variables to override before evaluating (e.g. {"varDOALanguage": "FR"}).'),
    },
    async ({ path, screen, fixturesPath, vars }) => {
      const report = validateProjectPowerFx({ path, screen, fixturesPath, vars });
      return {
        content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
      };
    }
  );

  server.tool(
    'export_html',
    'Export a self-contained single-file interactive HTML preview of a Power Apps .pa.yaml project (no server required; works offline or in inline HTML renderers).',
    {
      path: z.string().describe('Path to unpacked Power Apps repo, Src/ folder, or .pa.yaml file.'),
      outputPath: z.string().describe('Absolute path where the standalone .html file should be written.'),
      screen: z.string().optional().describe('Optional initial screen name.'),
      fixturesPath: z.string().optional().describe('Optional path to a preview.fixtures.json file.'),
      width: z.number().int().optional().describe('Initial canvas width in px (default 1366).'),
      height: z.number().int().optional().describe('Initial canvas height in px (default 768).'),
      vars: z.record(z.unknown()).optional().describe('Optional initial Power Fx global variables.'),
    },
    async ({ path, outputPath, screen, fixturesPath, width, height, vars }) => {
      const html = buildStandaloneHtml({
        projectPath: path,
        screen,
        fixturesPath,
        width,
        height,
        vars,
      });
      const out = resolve(outputPath);
      writeFileSync(out, html, 'utf8');
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ writtenTo: out, bytes: Buffer.byteLength(html, 'utf8') }, null, 2),
          },
        ],
      };
    }
  );

  return server;
}

// CLI / stdio entry point
async function main() {
  const args = process.argv.slice(2);
  const serveIdx = args.indexOf('--serve');
  if (serveIdx !== -1) {
    const projectPath = args[serveIdx + 1] || process.cwd();
    const portIdx = args.indexOf('--port');
    const port = portIdx !== -1 ? Number(args[portIdx + 1]) : 4205;
    const screenIdx = args.indexOf('--screen');
    const screen = screenIdx !== -1 ? args[screenIdx + 1] : undefined;
    const fixturesIdx = args.indexOf('--fixtures');
    const fixturesPath = fixturesIdx !== -1 ? args[fixturesIdx + 1] : undefined;

    const running = await startPreviewServer({ projectPath, port, screen, fixturesPath });
    console.log(`Power Apps Previewer running:`);
    console.log(`  Local:     ${running.localUrl}`);
    if (running.tailscaleUrl) console.log(`  Tailscale: ${running.tailscaleUrl}`);
    return;
  }

  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('/mcp.js') ||
    process.argv[1].endsWith('\\mcp.js') ||
    process.argv[1].endsWith('pa-preview-mcp'));

if (isDirectRun) {
  main().catch((err) => {
    console.error('[pa-preview-mcp] Fatal error:', err);
    process.exit(1);
  });
}
