import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = dirname(fileURLToPath(import.meta.url));

export type NativeMainFn = (
  workbook: unknown,
  mode: string,
  fileName: string,
  pdfBase64: string,
  engineJs?: string,
  engineWasm?: string,
  langEng?: string,
  langFra?: string,
  maxOcrPages?: number,
  docType?: string,
) => Promise<string>;

let cachedMain: NativeMainFn | null = null;

export function loadNativeReader(fresh = false): NativeMainFn {
  if (cachedMain && !fresh) return cachedMain;
  const srcPath = resolve(__dirname, 'G4xG8FastNativeV3.ts');
  const source = readFileSync(srcPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  });
  const factory = new Function(`${transpiled.outputText}\nreturn main;`);
  cachedMain = factory() as NativeMainFn;
  return cachedMain;
}

export async function runNative(
  bytes: Uint8Array | Buffer,
  options: { fileName: string; mode?: string; docType?: string } = { fileName: 'test.pdf' },
): Promise<Record<string, unknown>> {
  const main = loadNativeReader();
  const b64 = Buffer.from(bytes).toString('base64');
  const raw = await main(
    {},
    options.mode ?? 'auto',
    options.fileName,
    b64,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    options.docType,
  );
  return JSON.parse(raw) as Record<string, unknown>;
}
