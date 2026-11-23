import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
const modelPath = resolve(pkgRoot, 'src/ml-model.json');
const metaPath = resolve(pkgRoot, 'src/osts-envelope.json');
const outPath = resolve(pkgRoot, 'dist/G4xG8FastNativeV3.osts');

let body = readFileSync(srcPath, 'utf8');
if (existsSync(modelPath)) {
  const startMarker = '// @ML_MODEL_START';
  const endMarker = '// @ML_MODEL_END';
  const sIdx = body.indexOf(startMarker);
  const eIdx = body.indexOf(endMarker);
  if (sIdx >= 0 && eIdx > sIdx) {
    const compactJson = JSON.stringify(JSON.parse(readFileSync(modelPath, 'utf8')));
    body =
      body.slice(0, sIdx) +
      `${startMarker}\nconst ML_DOC_MODEL: CompactMlDocModel = ${compactJson};\n${endMarker}` +
      body.slice(eIdx + endMarker.length);
  }
}

const envelope = JSON.parse(readFileSync(metaPath, 'utf8'));
envelope.body = body;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(envelope), 'utf8');
console.log(`Built ${outPath} (${body.length} chars)`);
