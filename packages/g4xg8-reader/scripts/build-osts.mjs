import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function compactOstsTs(src) {
  const sf = ts.createSourceFile('in.ts', src, ts.ScriptTarget.ES2020, false, ts.ScriptKind.TS);
  const protectedRanges = [];
  const visit = (node) => {
    const k = node.kind;
    if (
      k === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
      k === ts.SyntaxKind.TemplateHead ||
      k === ts.SyntaxKind.TemplateMiddle ||
      k === ts.SyntaxKind.TemplateTail ||
      k === ts.SyntaxKind.StringLiteral
    ) {
      const start = node.getStart(sf);
      const end = node.end;
      if (src.slice(start, end).includes('\n')) {
        protectedRanges.push([start, end]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  const inProtected = (lineStart, lineEnd) => {
    for (let i = 0; i < protectedRanges.length; i++) {
      const [s, e] = protectedRanges[i];
      if (lineStart < e && lineEnd > s) return true;
    }
    return false;
  };

  const lines = src.split(/\r?\n/);
  const out = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineStart = offset;
    const lineEnd = offset + raw.length;
    offset = lineEnd + (src[lineEnd] === '\r' ? 2 : 1);
    if (inProtected(lineStart, lineEnd)) {
      out.push(raw);
      continue;
    }
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('//') && !trimmed.startsWith('// @')) continue;
    out.push(trimmed);
  }
  return out.join('\n') + '\n';
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const srcPath = resolve(pkgRoot, 'src/G4xG8FastNativeV3.ts');
const scanAddonPath = resolve(pkgRoot, 'src/G4xG8ScanOcrAddon.ts');
const modelPath = resolve(pkgRoot, 'src/ml-model.json');
const fieldRankerPath = resolve(pkgRoot, 'src/ml-field-ranker.json');
const rowModelPath = resolve(pkgRoot, 'src/ml-row-model.json');
const digitModelPath = resolve(pkgRoot, 'src/ml-digit-model.json');
const nativeMetaPath = resolve(pkgRoot, 'src/osts-envelope.json');
const scanMetaPath = resolve(pkgRoot, 'src/osts-scan-envelope.json');
const nativeOutPath = resolve(pkgRoot, 'dist/G4xG8FastNativeV3.osts');
const scanOutTsPath = resolve(pkgRoot, 'dist/G4xG8ScanOcrV3.ts');
const scanOutOstsPath = resolve(pkgRoot, 'dist/G4xG8ScanOcrV3.osts');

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

let nativeBody = readFileSync(srcPath, 'utf8');
nativeBody = injectJsonBlock(
  nativeBody,
  '// @ML_MODEL_START',
  '// @ML_MODEL_END',
  'const ML_DOC_MODEL: CompactMlDocModel = ',
  modelPath,
);
nativeBody = injectJsonBlock(
  nativeBody,
  '// @ML_FIELD_RANKER_START',
  '// @ML_FIELD_RANKER_END',
  'const ML_FIELD_RANKER: CompactMlFieldRankerModel | null = ',
  fieldRankerPath,
);
nativeBody = injectJsonBlock(
  nativeBody,
  '// @ML_ROW_MODEL_START',
  '// @ML_ROW_MODEL_END',
  'const ML_ROW_MODEL: CompactMlRowModel | null = ',
  rowModelPath,
);

mkdirSync(dirname(nativeOutPath), { recursive: true });

// 1. Emit dist/G4xG8FastNativeV3.osts
const nativeCompact = compactOstsTs(nativeBody);
const nativeEnvelope = JSON.parse(readFileSync(nativeMetaPath, 'utf8'));
nativeEnvelope.body = nativeCompact;
writeFileSync(nativeOutPath, JSON.stringify(nativeEnvelope), 'utf8');
console.log(`Built ${nativeOutPath} (${nativeCompact.length} chars)`);

// 2. Emit dist/G4xG8ScanOcrV3.ts + dist/G4xG8ScanOcrV3.osts from the EXACT same shared core
if (existsSync(scanAddonPath) && existsSync(scanMetaPath)) {
  const mStart = '// @NATIVE_MAIN_START';
  const mEnd = '// @NATIVE_MAIN_END';
  const sIdx = nativeBody.indexOf(mStart);
  const eIdx = nativeBody.indexOf(mEnd);
  if (sIdx < 0 || eIdx < 0 || eIdx <= sIdx) {
    throw new Error('Missing // @NATIVE_MAIN_START .. // @NATIVE_MAIN_END markers in G4xG8FastNativeV3.ts');
  }
  const sharedCore = nativeBody.slice(0, sIdx) + nativeBody.slice(eIdx + mEnd.length);
  let addon = readFileSync(scanAddonPath, 'utf8');
  addon = injectJsonBlock(
    addon,
    '// @ML_DIGIT_MODEL_START',
    '// @ML_DIGIT_MODEL_END',
    'const ML_DIGIT_MODEL: CompactMlDigitModel | null = ',
    digitModelPath,
  );
  const scanBody = compactOstsTs(`${sharedCore.trimEnd()}\n\n${addon.trimStart()}`);
  writeFileSync(scanOutTsPath, scanBody, 'utf8');

  const scanEnvelope = JSON.parse(readFileSync(scanMetaPath, 'utf8'));
  scanEnvelope.body = scanBody;
  writeFileSync(scanOutOstsPath, JSON.stringify(scanEnvelope), 'utf8');
  console.log(`Built ${scanOutOstsPath} (${scanBody.length} chars)`);
}
