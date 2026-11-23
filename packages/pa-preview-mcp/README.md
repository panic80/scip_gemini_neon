# pa-preview-mcp

Portable **Model Context Protocol (MCP)** server and live canvas previewer for unpacked **Microsoft Power Apps (`.pa.yaml`)** projects.

Runs locally via `npx` / `stdio` on any machine (macOS, Windows, Linux)—no personal server needs to stay online, and your `.pa.yaml` source and sample data never leave the machine you are working on.

## Features

- **Universal `.pa.yaml` auto-discovery**: Point at a repo root, an app's `Src/` folder, or a single `.pa.yaml` file (automatically resolves nearby `App.pa.yaml` and `preview.fixtures.json`).
- **Built-in Power Fx parser & runtime**: Evaluates `App.Formulas`, UDFs, `App.OnStart`, `With`/`ForAll`/`Filter`/`LookUp`/`Sort`/`SortByColumns`/`Distinct`/`AddColumns`/`Ungroup`/`Concat`/`Switch`/`Coalesce`, `Self`/`Parent`/`ThisItem`, and stateful actions (`Set`, `ClearCollect`, `Patch`, `Remove`, `Navigate`, `Back`, `Notify`).
- **Live Canvas Previewer UI**: Viewport presets (`1366×768` Studio down to `390×844` Phone), auto-fit zoom, **Inspect** mode (click any control to inspect raw YAML + measured pixels), **Reload YAML**, and automatic Tailscale URL detection.
- **Standalone HTML Export**: Export any project/screen into a single offline `.html` file.

## MCP Tools

| Tool | Description |
| --- | --- |
| `preview_start` | Start or retarget the live HTTP previewer on any `.pa.yaml` path; returns `localUrl` and `tailscaleUrl`. |
| `preview_stop` | Stop one or all running preview servers. |
| `list_screens` | List all screens, components, and control counts in a `.pa.yaml` path. |
| `validate_powerfx` | Evaluate `App.Formulas`, `App.OnStart`, and all visual formulas across one or all screens and report diagnostics. |
| `export_html` | Write a self-contained offline `.html` preview file. |

## Usage in Any MCP Client

```json
{
  "mcpServers": {
    "pa-preview": {
      "command": "npx",
      "args": ["-y", "github:panic80/pa-preview-mcp"]
    }
  }
}
```

> **Private repo note:** Make sure the machine you run `npx` on has GitHub git auth configured (e.g. `gh auth login && gh auth setup-git` or an SSH key with `git+ssh://git@github.com/panic80/pa-preview-mcp.git`).

Or pointing directly at a local checkout:

```json
{
  "mcpServers": {
    "pa-preview": {
      "command": "node",
      "args": ["/absolute/path/to/pa-preview-mcp/dist/mcp.js"]
    }
  }
}
```

## Direct CLI Mode (Without an MCP Client)

```bash
npx pa-preview-mcp --serve ./path/to/Src --port 4205
```

## Optional Mock Fixtures (`preview.fixtures.json`)

Place a `preview.fixtures.json` file alongside your `Src/` folder (or pass `fixturesPath`) mapping SharePoint/Dataverse data source names to arrays of sample rows:

```json
{
  "My Settings": [{ "ID": 1, "Key": "TestMode", "Value": "true" }],
  "My Units": [{ "ID": 1, "Unit Key": "HQ", "ShortName": "HQ", "Active": true }]
}
```
