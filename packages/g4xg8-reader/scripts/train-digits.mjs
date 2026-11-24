import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const trainerPath = resolve(pkgRoot, 'src/digit-trainer.ts');
const outPath = resolve(pkgRoot, 'src/ml-digit-model.json');

// Transpile digit-trainer.ts in-memory so script runs directly with plain `node`
const src = readFileSync(trainerPath, 'utf8');
const transpiled = ts.transpileModule(src, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
  },
});
const mod = { exports: {} };
new Function('exports', 'module', 'Buffer', transpiled.outputText)(mod.exports, mod, Buffer);
const { trainHandwrittenDigitModel } = mod.exports;

console.log('Training compact 16x16 -> 48 ReLU -> 10 Handwritten Digit MLP (int8 quantized)...');
const res = trainHandwrittenDigitModel();
const compact = JSON.stringify(res.model);
writeFileSync(outPath, compact + '\n', 'utf8');

console.log(`Saved ${outPath} (${res.jsonBytes} bytes / ${(res.jsonBytes / 1024).toFixed(2)} KB)`);
console.log(
  `Held-out quantized accuracy: ${(res.valAccuracy * 100).toFixed(2)}% in ${(res.durationMs / 1000).toFixed(2)}s`,
);
console.log(
  `Per-digit accuracy (0..9): ${res.perDigitAcc.map((a, i) => `${i}:${(a * 100).toFixed(1)}%`).join(' ')}`,
);

if (res.jsonBytes >= 20 * 1024) {
  throw new Error(`ml-digit-model.json exceeded 20 KB budget: ${res.jsonBytes} bytes`);
}
if (res.valAccuracy < 0.92) {
  throw new Error(`Held-out accuracy ${(res.valAccuracy * 100).toFixed(2)}% below 92% threshold`);
}

if (!process.argv.includes('--no-build')) {
  execFileSync(process.execPath, [resolve(__dirname, 'build-osts.mjs')], { stdio: 'inherit' });
}
