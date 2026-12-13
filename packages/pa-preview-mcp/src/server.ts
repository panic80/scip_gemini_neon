import { createServer, Server } from 'node:http';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPowerAppsProject, readPreviewAsset } from './yaml-loader';

const __dirname = dirname(fileURLToPath(import.meta.url));

const VIEWER_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
  background: #0d1117; color: #e6edf3;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
#app, .studio-root { display: flex; flex-direction: column; width: 100%; height: 100%; }
.studio-bar {
  flex: none; height: 48px; background: #161b22; border-bottom: 1px solid #30363d;
  display: flex; align-items: center; justify-content: space-between; padding: 0 14px; gap: 12px;
}
.bar-left, .bar-right { display: flex; align-items: center; gap: 8px; min-width: 0; }
.studio-badge {
  background: #10283f; color: #fff; font-weight: 700; font-size: 11px; letter-spacing: 0.06em;
  padding: 4px 8px; border-radius: 5px; border: 1px solid #2b4c73;
}
.studio-title { display: flex; align-items: baseline; gap: 6px; margin-right: 6px; }
.title-main { font-size: 13px; font-weight: 600; color: #f0f6fc; white-space: nowrap; }
.title-sub { font-size: 11px; color: #8b949e; }
.studio-select {
  height: 30px; background: #0d1117; color: #e6edf3; border: 1px solid #30363d;
  border-radius: 6px; padding: 0 8px; font-size: 12px; font-family: inherit; outline: none; cursor: pointer;
}
.studio-select.compact { max-width: 118px; }
.studio-select:focus { border-color: #388bfd; }
.studio-btn {
  height: 30px; padding: 0 11px; border-radius: 6px; border: 1px solid #30363d;
  background: #21262d; color: #e6edf3; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
}
.studio-btn:hover:not(:disabled) { background: #30363d; }
.studio-btn.active { background: #1f6feb; border-color: #388bfd; color: #fff; }
.studio-btn.primary { background: #238636; border-color: #2ea043; color: #fff; }
.studio-btn.primary:hover:not(:disabled) { background: #2ea043; }
.studio-body { flex: 1; min-height: 0; display: flex; }
.canvas-area {
  flex: 1; min-width: 0; overflow: auto; display: flex; align-items: flex-start; justify-content: center;
  padding: 20px; background: radial-gradient(circle at 50% 0%, #171d26 0%, #0d1117 100%);
}
.canvas-scale-wrapper {
  position: relative; flex: none;
  box-shadow: 0 20px 50px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.08);
  border-radius: 4px; overflow: hidden;
}
.pa-canvas-frame { position: relative; transform-origin: top left; overflow: hidden; color: #14253b; }
.pa-notify-stack { flex: none; max-height: 24vh; overflow-y: auto; overflow-wrap: anywhere; }
.pa-notify-banner {
  display: flex; align-items: center; justify-content: space-between; padding: 9px 16px;
  font-size: 13px; font-family: 'Segoe UI', sans-serif; background: #eef4ff; color: #14253b;
  border-bottom: 1px solid #b6d0fa;
}
.pa-notify-banner[data-kind='success'] { background: #e6f2ea; color: #0f5132; border-bottom-color: #a7d7b8; }
.pa-notify-banner[data-kind='error'] { background: #fdecea; color: #b42318; border-bottom-color: #f5c2c0; }
.pa-notify-banner[data-kind='warning'] { background: #fff4db; color: #7a4b00; border-bottom-color: #f1d7a0; }
.pa-notify-banner button { flex: none; width: 32px; height: 32px; border: 0; background: transparent; color: inherit; font-size: 16px; cursor: pointer; }
.loading-card, .error-card {
  margin-top: 60px; padding: 20px 24px; border-radius: 8px;
  background: #161b22; border: 1px solid #30363d; max-width: 600px;
}
.error-card { border-color: #f85149; }
.error-title { font-weight: 600; color: #ff7b72; margin-bottom: 8px; }
.inspector {
  width: 320px; flex: none; background: #161b22; border-left: 1px solid #30363d;
  display: flex; flex-direction: column; min-height: 0;
}
.insp-tabs { display: flex; border-bottom: 1px solid #30363d; }
.insp-tabs button {
  flex: 1; height: 36px; border: 0; background: transparent; color: #8b949e;
  font-size: 12px; font-weight: 600; cursor: pointer; border-bottom: 2px solid transparent;
}
.insp-tabs button.active { color: #f0f6fc; border-bottom-color: #1f6feb; }
.insp-body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 14px; }
.insp-section { display: flex; flex-direction: column; gap: 6px; }
.insp-h { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #8b949e; }
.insp-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; word-break: break-all; }
.muted { color: #8b949e; }
.insp-kv {
  display: flex; justify-content: space-between; gap: 8px; font-size: 12px;
  padding: 4px 6px; border-radius: 4px; background: #0d1117; border: 1px solid #21262d;
}
.kv-k { color: #79c0ff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
.kv-v {
  color: #e6edf3; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.insp-empty { font-size: 12px; color: #8b949e; line-height: 1.5; }
.insp-empty.ok { color: #3fb950; }
.prop-card { padding: 6px 8px; border-radius: 5px; background: #0d1117; border: 1px solid #21262d; }
.prop-name { font-size: 11px; font-weight: 600; color: #79c0ff; }
.prop-raw {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #c9d1d9;
  margin-top: 2px; white-space: pre-wrap; word-break: break-word; max-height: 120px; overflow: auto;
}
.diag-card { padding: 8px; border-radius: 5px; background: #1c1214; border: 1px solid #6e2b2b; font-size: 11px; }
.diag-ctx { font-weight: 600; color: #ff7b72; }
.diag-err { color: #ffa198; margin-top: 2px; }
.diag-fx { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #8b949e; margin-top: 4px; word-break: break-word; }

/* Power Apps Canvas Controls */
.pa-ctrl { box-sizing: border-box; font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; }
.pa-container { position: relative; }
.pa-htmlviewer { overflow-wrap: break-word; }
.pa-link { display: inline-flex; align-items: center; color: #0f766e; text-decoration: underline; text-underline-offset: 3px; }
.pa-link:hover { color: #115e59; }
.pa-link:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }
.pa-link[aria-disabled="true"] { color: #64748b; text-decoration: none; }
.pa-label { display: flex; overflow: hidden; white-space: pre-wrap; word-break: break-word; }
.pa-button {
  display: inline-flex; align-items: center; cursor: pointer; user-select: none; outline: none;
  line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  transition: background-color 80ms ease, color 80ms ease;
}
.pa-button:disabled { cursor: not-allowed; }
.pa-button:focus-visible { outline: 2px solid #1f5fbf; outline-offset: -2px; }
.pa-gallery { position: relative; overflow-x: hidden; }
.pa-gallery-item { position: relative; flex: none; overflow: hidden; }
.pa-input { outline: none; font-family: inherit; }
.pa-input:focus { border-color: #1f5fbf !important; box-shadow: 0 0 0 1px #1f5fbf; }
.pa-textarea { resize: none; }
.pa-dropdown { outline: none; font-family: inherit; cursor: pointer; }
.pa-dropdown:focus { border-color: #1f5fbf !important; box-shadow: 0 0 0 1px #1f5fbf; }
.pa-checkbox { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; }
.pa-pdf-viewer { overflow: auto; overscroll-behavior: contain; background: #e7edee; color: #24383d; padding: 10px; }
.pa-pdf-viewer:focus-visible { outline: 2px solid #08766d; outline-offset: -2px; }
.pa-pdf-viewer a { display: block; width: fit-content; margin: 0 auto 8px; color: #075e58; font-size: 13px; }
.pa-pdf-viewer img { display: block; width: 100%; max-width: 600px; height: auto; margin: 0 auto 12px; box-shadow: 0 1px 4px #23383b40; }
.pa-attach-stub {
  display: flex; align-items: center; padding: 0 12px; border: 1px dashed #94a3b8;
  border-radius: 6px; background: #f8fafc; color: #475569; font-size: 12px;
}
.pa-inspectable:hover { outline: 1.5px dashed #38bdf8 !important; outline-offset: -1px; }
.pa-selected-inspect { outline: 2px solid #f59e0b !important; outline-offset: -1px; }
`;

function readViewerScript(): string {
  const candidates = [
    join(__dirname, 'viewer.js'),
    join(__dirname, '../dist/viewer.js'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return readFileSync(p, 'utf8');
  }
  throw new Error('viewer.js bundle not found. Run `npm run build` in pa-preview-mcp.');
}

export function detectTailscaleIp(): string | null {
  const cmds = [
    'tailscale ip -4',
    '/Applications/Tailscale.app/Contents/MacOS/Tailscale ip -4',
  ];
  for (const cmd of cmds) {
    try {
      const out = execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 }).trim();
      const first = out.split(/\s+/)[0];
      if (first && /^\d+\.\d+\.\d+\.\d+$/.test(first)) return first;
    } catch {
      // try next
    }
  }
  return null;
}

export function buildStandaloneHtml(options: {
  projectPath: string;
  screen?: string;
  fixturesPath?: string;
  width?: number;
  height?: number;
  vars?: Record<string, unknown>;
}): string {
  const bundle = loadPowerAppsProject(options.projectPath, options.fixturesPath);
  const viewerJs = readViewerScript();
  const payload = JSON.stringify({
    project: bundle.project,
    fixtures: bundle.fixtures,
    fixturesFile: bundle.fixturesFile,
    initialScreen: options.screen,
    initialVars: options.vars,
    initialWidth: options.width ?? 1366,
    initialHeight: options.height ?? 768,
    standalone: true,
  }).replace(/<\/script/gi, '<\\/script');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Power Apps Preview${options.screen ? ` — ${options.screen}` : ''}</title>
<style>${VIEWER_CSS}</style>
</head>
<body>
<div id="app"></div>
<script>window.__PA_BUNDLE__ = ${payload};</script>
<script>${viewerJs}</script>
</body>
</html>`;
}

export interface RunningPreview {
  port: number;
  projectPath: string;
  fixturesPath?: string;
  fixturesFile: string | null;
  initialScreen?: string;
  localUrl: string;
  tailscaleUrl: string | null;
  server: Server;
}

const activeServers = new Map<number, RunningPreview>();

export async function startPreviewServer(options: {
  projectPath: string;
  screen?: string;
  fixturesPath?: string;
  port?: number;
}): Promise<RunningPreview> {
  // Validate path immediately so errors fail fast
  const initialBundle = loadPowerAppsProject(options.projectPath, options.fixturesPath);
  const desiredPort = options.port ?? 4205;

  // Reuse / retarget if we already own a server on this port
  const existing = activeServers.get(desiredPort);
  if (existing) {
    existing.projectPath = options.projectPath;
    existing.fixturesPath = options.fixturesPath;
    existing.fixturesFile = initialBundle.fixturesFile;
    existing.initialScreen = options.screen;
    const qs = options.screen ? `?screen=${encodeURIComponent(options.screen)}` : '';
    existing.localUrl = `http://localhost:${desiredPort}/${qs}`;
    const tsIp = detectTailscaleIp();
    existing.tailscaleUrl = tsIp ? `http://${tsIp}:${desiredPort}/${qs}` : null;
    return existing;
  }

  const viewerJs = readViewerScript();
  const htmlShell = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Power Apps .pa.yaml Live Previewer</title>
<style>${VIEWER_CSS}</style>
</head>
<body>
<div id="app"></div>
<script src="/viewer.js"></script>
</body>
</html>`;

  const state: RunningPreview = {
    port: desiredPort,
    projectPath: options.projectPath,
    fixturesPath: options.fixturesPath,
    fixturesFile: initialBundle.fixturesFile,
    initialScreen: options.screen,
    localUrl: '',
    tailscaleUrl: null,
    server: null as unknown as Server,
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', `http://localhost:${state.port}`);
    if (url.pathname.startsWith('/preview-documents/')) {
      const name = url.pathname.slice('/preview-documents/'.length);
      const bytes = state.fixturesFile && readPreviewAsset(state.fixturesFile, name, '.pdf');
      if (!bytes) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="' + name + '"',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
      return;
    }
    if (url.pathname === '/api/project') {
      try {
        const fresh = loadPowerAppsProject(state.projectPath, state.fixturesPath);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(
          JSON.stringify({
            project: fresh.project,
            fixtures: fresh.fixtures,
            fixturesFile: fresh.fixturesFile,
            initialScreen: state.initialScreen,
          })
        );
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }

    if (url.pathname === '/viewer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(viewerJs);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlShell);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(desiredPort, () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : desiredPort;
  const qs = options.screen ? `?screen=${encodeURIComponent(options.screen)}` : '';
  const tsIp = detectTailscaleIp();

  state.port = actualPort;
  state.server = server;
  state.localUrl = `http://localhost:${actualPort}/${qs}`;
  state.tailscaleUrl = tsIp ? `http://${tsIp}:${actualPort}/${qs}` : null;
  activeServers.set(actualPort, state);

  return state;
}

export async function stopPreviewServer(port?: number): Promise<number[]> {
  const stopped: number[] = [];
  const targets = port !== undefined ? [port] : Array.from(activeServers.keys());
  for (const p of targets) {
    const entry = activeServers.get(p);
    if (!entry) continue;
    await new Promise<void>((resolveClose) => entry.server.close(() => resolveClose()));
    activeServers.delete(p);
    stopped.push(p);
  }
  return stopped;
}
