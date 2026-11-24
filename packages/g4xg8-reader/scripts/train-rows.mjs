import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const requireCompat = createRequire(import.meta.url);

function loadTsModule(tsPath) {
  const src = readFileSync(tsPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const mod = { exports: {} };
  const localRequire = (id) => {
    if (id.startsWith('./') || id.startsWith('../')) {
      const target = resolve(dirname(tsPath), id.endsWith('.ts') ? id : `${id}.ts`);
      return loadTsModule(target);
    }
    return requireCompat(id);
  };
  new Function('exports', 'module', 'require', transpiled.outputText)(
    mod.exports,
    mod,
    localRequire,
  );
  return mod.exports;
}

function loadNativeRowExtractors() {
  const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
  const src = readFileSync(srcPath, 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  }).outputText;
  return new Function(
    `${js}\nreturn { extractNativePdfPages, detectTableColumns, TABLE_COLS, extractLineRowFeatures };`,
  )();
}

const trainer = loadTsModule(resolve(pkgRoot, 'src/line-item-trainer.ts'));
const native = loadNativeRowExtractors();

const docs = trainer.buildRowTrainingDocs();
const classIdx = new Map(trainer.ROW_CLASSES.map((c, i) => [c, i]));
const examples = [];

for (const doc of docs) {
  const { graph } = native.extractNativePdfPages(new Uint8Array(doc.pdf));
  const table = native.detectTableColumns(graph.lines, native.TABLE_COLS, 3);
  const headerIdx = table ? table.headerIdx : -1;

  for (let i = 0; i < graph.lines.length; i++) {
    const txtNorm = graph.lines[i].text.replace(/\s+/g, ' ').trim().toLowerCase();
    const hit = doc.lineLabels.find((lbl) =>
      txtNorm.includes(lbl.match.replace(/\s+/g, ' ').trim().toLowerCase()),
    );
    if (!hit) continue;
    const label = classIdx.get(hit.cls);
    if (label === undefined) continue;
    const features = native.extractLineRowFeatures(graph.lines, i, headerIdx);
    examples.push({ docId: doc.id, features, label });
  }
}

const res = trainer.trainAndEvalRowModel(examples, 4);
const outPath = resolve(pkgRoot, 'src/ml-row-model.json');
writeFileSync(outPath, JSON.stringify(res.model, null, 2) + '\n', 'utf8');

// Inject compact single-line JSON into src/G4xG8FastNativeV3.ts
const scriptPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
const scriptSrc = readFileSync(scriptPath, 'utf8');
const startMarker = '// @ML_ROW_MODEL_START';
const endMarker = '// @ML_ROW_MODEL_END';
const sIdx = scriptSrc.indexOf(startMarker);
const eIdx = scriptSrc.indexOf(endMarker);
if (sIdx < 0 || eIdx < 0 || eIdx < sIdx) {
  throw new Error('Missing // @ML_ROW_MODEL_START .. // @ML_ROW_MODEL_END markers');
}
const compactJson = JSON.stringify(res.model);
const replacement = `${startMarker}\nconst ML_ROW_MODEL: CompactMlRowModel | null = ${compactJson};\n${endMarker}`;
writeFileSync(
  scriptPath,
  scriptSrc.slice(0, sIdx) + replacement + scriptSrc.slice(eIdx + endMarker.length),
  'utf8',
);

console.log(
  `Trained ${res.model.version}: ${res.jsonBytes} bytes (${(res.jsonBytes / 1024).toFixed(2)} KB, zero PII)`,
);
console.log(`4-fold Document-Level CV Macro F1: ${(res.cvMacroF1 * 100).toFixed(1)}%`);
for (const [cls, f1] of Object.entries(res.perClassF1)) {
  console.log(`  ${cls.padEnd(14)} F1=${(f1 * 100).toFixed(1)}%`);
}

if (res.jsonBytes >= 15 * 1024) {
  throw new Error(`ml-row-model.json exceeded 15 KB budget: ${res.jsonBytes} bytes`);
}
if (res.cvMacroF1 < 0.9) {
  throw new Error(`4-fold CV macro F1 ${(res.cvMacroF1 * 100).toFixed(1)}% below 90% threshold`);
}

if (!process.argv.includes('--no-build')) {
  execFileSync(process.execPath, [resolve(__dirname, 'build-osts.mjs')], { stdio: 'inherit' });
}
