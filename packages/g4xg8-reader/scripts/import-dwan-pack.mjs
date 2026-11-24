// Import a DWAN Offline Training Pack (.json or .zip exported from dist/g4xg8-lab-offline.html)
// into gitignored data/corpus/ so `npm run train:all` retrains BOTH Milestone 1 (Document Classifier)
// and Milestone 2 (Spatial Field Ranker) from subordinate-verified corrections.
//
// Usage:
//   npm run import:pack -- /path/to/g4xg8-dwan-training-pack-*.json
//   npm run import:pack -- /path/to/g4xg8-dwan-full-pack-*.zip --retrain

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, '..');
const CORPUS_DIR = resolve(PKG_ROOT, 'data/corpus');
const PACKS_DIR = resolve(CORPUS_DIR, 'dwan-packs');

const ALLOWED_CLASSES = new Set([
  'dnd645', 'gc111', 'cf942', 'invoice', 'quote', 'receipt',
  'gas_receipt', 'ari_sheet', 'ari_invoice', 'declaration', 'statement',
]);

function usage() {
  console.log('Usage: npm run import:pack -- <pack.json|pack.zip> [--retrain]');
  process.exit(1);
}

function sanitizeName(name) {
  return basename(String(name || 'upload.pdf')).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'upload.bin';
}

function mergeFieldLabels(docs) {
  const labelsPath = resolve(CORPUS_DIR, 'field-labels.json');
  let existing = {};
  if (existsSync(labelsPath)) {
    try {
      const parsed = JSON.parse(readFileSync(labelsPath, 'utf8'));
      if (Array.isArray(parsed.documents)) {
        for (const item of parsed.documents) {
          const key = item.sha256 || item.id || item.file;
          if (key) existing[key] = item;
        }
      } else if (parsed && typeof parsed === 'object') {
        existing = parsed;
      }
    } catch {
      existing = {};
    }
  }

  for (const d of docs) {
    if (d.isPacketSegment || d.pageRange) continue;
    const key = d.sha256 || d.id;
    existing[key] = {
      sha256: d.sha256,
      docClass: d.verifiedClass,
      fileName: d.fileName,
      relFile: d.relFile,
      vendor: d.gold?.vendor ?? '',
      total: d.gold?.total ?? null,
      tax: d.gold?.tax ?? null,
      docNo: d.gold?.docNo ?? '',
      docDate: d.gold?.docDate ?? '',
      notes: d.notes || '',
      savedAt: d.verifiedAt || new Date().toISOString(),
    };
  }
  mkdirSync(CORPUS_DIR, { recursive: true });
  writeFileSync(labelsPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
}

function importPackFile(inputPath) {
  const absInput = resolve(process.cwd(), inputPath);
  if (!existsSync(absInput)) {
    throw new Error(`File not found: ${absInput}`);
  }
  const ext = extname(absInput).toLowerCase();
  let pack = null;
  let unpackDir = '';
  let copiedRawFiles = 0;

  try {
    if (ext === '.zip') {
      unpackDir = mkdtempSync(join(tmpdir(), 'g4xg8-pack-'));
      execFileSync('unzip', ['-qq', '-o', absInput, '-d', unpackDir], { stdio: 'ignore' });
      const packJsonPath = join(unpackDir, 'dwan-training-pack.json');
      if (!existsSync(packJsonPath)) {
        throw new Error('ZIP does not contain dwan-training-pack.json');
      }
      pack = JSON.parse(readFileSync(packJsonPath, 'utf8'));
    } else if (ext === '.json') {
      pack = JSON.parse(readFileSync(absInput, 'utf8'));
    } else {
      throw new Error(`Unsupported file extension "${ext}". Pass a .json or .zip DWAN Training Pack.`);
    }

    if (!pack || !Array.isArray(pack.documents)) {
      throw new Error('Invalid training pack format (missing documents array).');
    }

    const validDocs = [];
    const byClass = {};
    let miscat = 0;
    let spatialCount = 0;

    for (const d of pack.documents) {
      const cls = String(d.verifiedClass || d.docClass || '').trim();
      if (!ALLOWED_CLASSES.has(cls)) {
        console.warn(`Skipping unknown class "${cls}" for ${d.fileName || d.id}`);
        continue;
      }
      const cleanName = sanitizeName(d.fileName || 'doc.pdf');
      const sha = String(d.sha256 || '').toLowerCase();
      const segKey = String(d.segmentKey || (d.pageRange ? `${sha}#p${d.pageRange}` : sha) || d.id || '');
      const isPacketSeg = Boolean(d.isPacketSegment || d.pageRange);
      const relFile = `${cls}/${sha ? sha.slice(0, 12) + '-' : ''}${cleanName}`;

      // Never unpack a raw multi-document mixed packet PDF into a single class folder
      // (doing so would mix all pages' text under one class in train.mjs). Packet segments
      // live cleanly in data/corpus/dwan-packs/*.json with their isolated per-segment text & features.
      if (unpackDir && d.relFile && !isPacketSeg) {
        const srcFile = resolve(unpackDir, d.relFile);
        if (srcFile.startsWith(unpackDir + sep) && existsSync(srcFile) && statSync(srcFile).isFile()) {
          const destDir = resolve(CORPUS_DIR, cls);
          mkdirSync(destDir, { recursive: true });
          const destPath = resolve(CORPUS_DIR, relFile);
          if (destPath.startsWith(CORPUS_DIR + sep) && !existsSync(destPath)) {
            copyFileSync(srcFile, destPath);
            copiedRawFiles++;
          }
        }
      }

      byClass[cls] = (byClass[cls] || 0) + 1;
      if (d.wasMiscategorized) miscat++;
      if (d.spatialExamples && Object.keys(d.spatialExamples).length > 0) spatialCount++;

      validDocs.push({
        ...d,
        segmentKey: segKey,
        fileName: cleanName,
        verifiedClass: cls,
        relFile,
      });
    }

    mkdirSync(PACKS_DIR, { recursive: true });
    // Dedup against existing packs by segmentKey (sha256 for whole files, sha256#pRange for packet segments)
    const keyOf = (d) => String(d.segmentKey || (d.pageRange && d.sha256 ? `${d.sha256}#p${d.pageRange}` : d.sha256) || d.id || '');
    const importedKeys = new Set(validDocs.map(keyOf).filter(Boolean));
    for (const f of readdirSync(PACKS_DIR)) {
      if (!f.endsWith('.json')) continue;
      const p = join(PACKS_DIR, f);
      try {
        const oldPack = JSON.parse(readFileSync(p, 'utf8'));
        if (!Array.isArray(oldPack.documents)) continue;
        const filtered = oldPack.documents.filter((d) => {
          const k = keyOf(d);
          return !k || !importedKeys.has(k);
        });
        if (filtered.length !== oldPack.documents.length) {
          oldPack.documents = filtered;
          writeFileSync(p, JSON.stringify(oldPack, null, 2) + '\n', 'utf8');
        }
      } catch { /* ignore */ }
    }

    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const outPackPath = join(PACKS_DIR, `pack-${stamp}-${basename(absInput, ext).replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
    writeFileSync(
      outPackPath,
      JSON.stringify({ ...pack, importedAt: new Date().toISOString(), documents: validDocs }, null, 2) + '\n',
      'utf8',
    );

    if (copiedRawFiles > 0) {
      mergeFieldLabels(validDocs);
    }

    console.log(`Imported DWAN Training Pack -> ${outPackPath}`);
    console.log(`  - Verified docs imported : ${validDocs.length}`);
    console.log(`  - Miscategorized fixes   : ${miscat}`);
    console.log(`  - Spatial field examples : ${spatialCount}`);
    console.log(`  - Raw files unpacked     : ${copiedRawFiles}`);
    console.log(`  - Breakdown by class     : ${JSON.stringify(byClass)}`);
  } finally {
    if (unpackDir) rmSync(unpackDir, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
const retrain = args.includes('--retrain');
const fileArg = args.find((a) => !a.startsWith('--'));
if (!fileArg) usage();

importPackFile(fileArg);

if (retrain) {
  console.log('\nRunning full retrain + rebuild (train:all -> build -> build:offline)...');
  execFileSync('npm', ['run', 'train:all'], { cwd: PKG_ROOT, stdio: 'inherit' });
  execFileSync('npm', ['run', 'build'], { cwd: PKG_ROOT, stdio: 'inherit' });
  execFileSync('npm', ['run', 'build:offline'], { cwd: PKG_ROOT, stdio: 'inherit' });
}
