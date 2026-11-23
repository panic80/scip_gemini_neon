import { build } from 'esbuild';
import { chmodSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });

// 1. Bundle browser Studio viewer (IIFE, zero runtime deps, embeds Power Fx engine + renderer)
await build({
  entryPoints: ['src/viewer/viewer.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  outfile: 'dist/viewer.js',
});

// 2. Bundle Node MCP server + HTTP previewer entry point (ESM)
await build({
  entryPoints: ['src/mcp.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  packages: 'external',
  banner: {
    js: '#!/usr/bin/env node',
  },
  outfile: 'dist/mcp.js',
});

chmodSync('dist/mcp.js', 0o755);
console.log('Built dist/viewer.js and dist/mcp.js');
