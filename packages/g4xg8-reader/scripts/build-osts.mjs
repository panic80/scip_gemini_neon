import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
const modelPath = resolve(pkgRoot, 'src/ml-model.json');
const fieldRankerPath = resolve(pkgRoot, 'src/ml-field-ranker.json');
const metaPath = resolve(pkgRoot, 'src/osts-envelope.json');
const outPath = resolve(pkgRoot, 'dist/G4xG8FastNativeV3.osts');

function injectJsonBlock(body, startMarker, endMarker, declPrefix, jsonPath) {
  if (!existsSync(jsonPath)) return body;
  const sIdx = body.indexOf(startMarker);
  const eIdx = body.indexOf(endMarker);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) return body;
  const compactJson = JSON.stringify(JSON.parse(readFileSync(jsonPath, 'utf8')));
  return (
    body.slice(0, sIdx) +
    `${startMarker}\n${declPrefix}${compactJson};\n${endMarker}` +
    body.slice(eIdx + endMarker.length)
  );
}

let body = readFileSync(srcPath, 'utf8');
body = injectJsonBlock(
  body,
  '// @ML_MODEL_START',
  '// @ML_MODEL_END',
  'const ML_DOC_MODEL: CompactMlDocModel = ',
  modelPath,
);
body = injectJsonBlock(
  body,
  '// @ML_FIELD_RANKER_START',
  '// @ML_FIELD_RANKER_END',
  'const ML_FIELD_RANKER: CompactMlFieldRankerModel | null = ',
  fieldRankerPath,
);

const envelope = JSON.parse(readFileSync(metaPath, 'utf8'));
envelope.body = body;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(envelope), 'utf8');
console.log(`Built ${outPath} (${body.length} chars)`);
