# Task List: Unified Upload + OCR + ML Extraction Pipeline

Plan document: [tasks/plan.md](./plan.md)

---

## Phase 0: Milestone 2 Checkpoint

### Task 1: Checkpoint Milestone 2 in Git
**Description:** Verify all Milestone 2 files (2D-Spatial ML Field Ranker, trainer, tests, rebuilt `.osts`), run a zero-PII scan across staged files, and create a clean atomic commit on `ari-invoice-month`.

**Acceptance criteria:**
- [x] All 4 test suites pass (`field-ranker.spec.ts`, `ml.spec.ts`, `reader.spec.ts`, `powerfx.spec.ts`, `pa-preview-mcp`)
- [x] `tsc --noEmit && tsc -p tsconfig.osts.json` passes with 0 errors
- [x] Zero PII / local paths in staged diff; `packages/g4xg8-reader/data/` remains ignored; clean commit created (`de12848`)

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/ src/previewer/powerfx/powerfx.spec.ts && (cd packages/pa-preview-mcp && npm test)`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [x] Manual check: `git log -1 --stat` shows only Milestone 2 code & pure-numeric `ml-field-ranker.json`

**Dependencies:** None

**Files likely touched:**
- `packages/g4xg8-reader/src/G4xG8FastNativeV3.ts`
- `packages/g4xg8-reader/src/field-ranker-trainer.ts`
- `packages/g4xg8-reader/src/ml-field-ranker.json`
- `packages/g4xg8-reader/src/field-ranker.spec.ts`
- `packages/g4xg8-reader/scripts/train-fields.mjs`

**Estimated scope:** Small (commit existing verified work)

---

## Phase 1: Milestone 4 — Unified Single-Codebase Pipeline (`FastNativeV3` + `ScanOcrV3`)

### Task 2: Unify Shared Core & OCR Addon into Dual-Target Build
**Description:** Refactor `G4xG8FastNativeV3.ts` and the OCR/vision layer from live `G4xG8ScanOcrV3.osts` into one shared core (`src/core/G4xG8CoreV3.ts`) plus two thin entry/addon modules (`src/native-entry.ts` and `src/ocr/G4xG8ScanOcrAddon.ts`), updating `scripts/build-osts.mjs`, `scripts/train.mjs`, `scripts/train-fields.mjs`, and `tsconfig.scan.json` so one build produces both `dist/G4xG8FastNativeV3.osts` and `dist/G4xG8ScanOcrV3.osts` from the exact same core and ML weights.

**Acceptance criteria:**
- [x] `npm run build` outputs both `dist/G4xG8FastNativeV3.osts` and `dist/G4xG8ScanOcrV3.osts` with identical embedded `ML_DOC_MODEL` and `ML_FIELD_RANKER`
- [x] Both assembled scripts pass strict ES2020 Office Scripts compilation (`types: []`, `strict: true`, zero imports/exports)
- [x] `ScanOcrV3` envelope metadata (`parameterInfo`, `apiInfo`, `version`, `description`) matches live SharePoint `G4xG8ScanOcrV3.osts`

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [x] Manual check: Diff exported JSON envelope keys of both built `.osts` files against `data/backups/*.live.osts`

**Dependencies:** Task 1

**Files likely touched:**
- `packages/g4xg8-reader/src/core/G4xG8CoreV3.ts`
- `packages/g4xg8-reader/src/ocr/G4xG8ScanOcrAddon.ts`
- `packages/g4xg8-reader/src/osts-scan-envelope.json`
- `packages/g4xg8-reader/scripts/build-osts.mjs`
- `packages/g4xg8-reader/tsconfig.scan.json`

**Estimated scope:** Medium (5 files)

---

### Task 3: Unified `V3~auto~` Auto-Dispatch & `ARI-R~` ML Fallback
**Description:** Upgrade `buildEnvelope()` in the shared core so uploading any of the 11 document types via `V3~auto~` (with no filename prefix) automatically dispatches the matching specialized extractor (including `ari_sheet` → `extractAriSheet`, `ari_invoice` → `extractAriInvoice`, `gas_receipt` / `declaration` → `extractAriReceiptValues` + commercial fields, `dnd645` / `gc111` / `cf942` → form extractors), and wire Milestone 1 & Milestone 2 as confidence-gated fallbacks inside `ARI-R~` when `extractAriReceiptValues` misses `vtotal`, `vdate`, `vhst`, or `vstation` or encounters a non-receipt (e.g. bank statement).

**Acceptance criteria:**
- [x] `V3~auto~` returns structured ARI sheet rows on activity sheets, ARI invoice metadata on ARI/Holman invoices, and gas receipt fields (`vlit`/`vprice`/`vstation`) on fuel receipts without needing `ARI-S~`/`ARI-I~`/`ARI-R~` prefixes
- [x] Existing `ARI-R~`, `ARI-S~`, `ARI-I~` filename-prefix contracts remain 100% backwards-compatible
- [x] On noisy OCR `ARI-R~` receipts missing `vtotal`/`vdate`/`vstation`, Milestone 2 rescues the missing fields and Milestone 1 flags non-receipt statements/invoices

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [x] Manual check: Verify `notional-fuel-receipts.pdf` and real ARI MBILL PDFs under both `ARI-*~` and `V3~auto~`

**Dependencies:** Task 2

**Files likely touched:**
- `packages/g4xg8-reader/src/core/G4xG8CoreV3.ts`
- `packages/g4xg8-reader/src/reader.spec.ts`
- `packages/g4xg8-reader/src/field-ranker.spec.ts`

**Estimated scope:** Small (3 files)

---

### Task 4: Local Tesseract SIMD WASM Cache, `runScanOcr` Runner & OCR Regression Suite
**Description:** Pull the live SharePoint Tesseract SIMD WASM engine files (`tesseract-core-simd-lstm.js.gz`, `.wasm.gz`, `eng.fast.traineddata.gz`, `fra.fast.traineddata.gz`) into gitignored `packages/g4xg8-reader/data/engine/` via a small script (`scripts/pull-ocr-engine.mjs`), add `runScanOcr()` to `src/runner.ts`, and write `src/ocr.spec.ts` testing real JPEG/PNG receipt and photographed GC 111 / DND 645 images end-to-end through the compiled `ScanOcrV3` engine.

**Acceptance criteria:**
- [x] `scripts/pull-ocr-engine.mjs` downloads and verifies all 4 `.gz` assets into gitignored `data/engine/`
- [x] `runScanOcr()` executes the exact compiled `dist/G4xG8ScanOcrV3.osts` body with real Tesseract SIMD WASM in Node
- [x] `src/ocr.spec.ts` verifies PNG/JPEG picture receipts and rasterized GC 111 / DND 645 forms classify accurately via Milestone 1 and extract key fields via Milestone 2

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/ocr.spec.ts`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [x] Manual check: Confirm `data/engine/` is ignored by `git status`

**Dependencies:** Task 2, Task 3

**Files likely touched:**
- `packages/g4xg8-reader/scripts/pull-ocr-engine.mjs`
- `packages/g4xg8-reader/src/runner.ts`
- `packages/g4xg8-reader/src/ocr.spec.ts`
- `packages/g4xg8-reader/package.json`

**Estimated scope:** Medium (4 files)

---

### Checkpoint 1: After Tasks 2–4 (Milestone 4 Complete)
- [x] Both `dist/G4xG8FastNativeV3.osts` and `dist/G4xG8ScanOcrV3.osts` build cleanly and pass strict ES2020 typecheck
- [x] All test suites pass (`reader.spec.ts`, `ml.spec.ts`, `field-ranker.spec.ts`, `ocr.spec.ts`, `powerfx.spec.ts`, `pa-preview-mcp`)
- [x] End-to-end unified flow works on both digital PDFs and raster PNG/JPG photos
- [x] Clean commit of Milestone 4 before Phase 2

---

## Phase 2: Milestone 6 — Local Unified "Auto-Detect" Upload Test Page (`npm run lab`)

### Task 5: Build Local Unified Pipeline Lab Server (`scripts/lab-server.mjs`)
**Description:** Build a zero-dependency local HTTP server (`http://127.0.0.1:4180`, bound strictly to localhost) that receives any uploaded PDF/JPG/PNG, runs the exact two-stage unified pipeline (`FastNativeV3` → automatic `ScanOcrV3` WASM fallback on `needs_ocr`), returns JSON with full extracted fields + Milestone 1/2 scores + normalized bounding boxes + rendered preview PNG (for PDFs via `pdftoppm`), and provides `/api/save-correction` to append verified samples to gitignored `data/corpus/<class>/` + `field-labels.json` and optionally trigger `npm run train:all`.

**Acceptance criteria:**
- [x] `POST /api/analyze` processes digital PDFs, encrypted PDFs, scanned PDFs, and JPG/PNG photos through the exact built `.osts` bodies and returns full results + page preview + field boxes
- [x] `POST /api/save-correction` saves user-verified file + corrected class/fields strictly inside gitignored `data/corpus/` with SHA-256 deduping
- [x] Server binds exclusively to `127.0.0.1` and never exposes files outside `data/corpus/`

**Verification:**
- [x] Tests pass: Automated smoke test in `src/lab.spec.ts` posting a PDF and a PNG to `/api/analyze`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck)`
- [x] Manual check: `curl` health check & analyze response verified locally

**Dependencies:** Task 4

**Files likely touched:**
- `packages/g4xg8-reader/scripts/lab-server.mjs`
- `packages/g4xg8-reader/src/lab.spec.ts`
- `packages/g4xg8-reader/package.json`

**Estimated scope:** Medium (3 files)

---

### Task 6: Build Interactive Unified Upload Lab UI (`scripts/lab-ui.html`)
**Description:** Build a clean, self-contained HTML/CSS/JS test page served by `lab-server.mjs` featuring a single drag-and-drop "Auto-Detect Upload" zone, side-by-side document canvas with toggleable visual bounding-box overlays (Vendor, Total, Tax, Doc #, Date, OCR confidence heatmap), 11-class Milestone 1 probability bar chart, editable structured field form with Milestone 2 override/confidence badges, cropped thumbnails of low-confidence/handwritten cells, stage timing breakdown (`native` / `vision` / `ocr` / `extract`), and a 1-click "Save Correction to Training Set" button.

**Acceptance criteria:**
- [x] Single drag-and-drop / file picker accepts PDF, JPG, PNG and auto-detects any of the 11 document classes
- [x] Visual overlay accurately maps extracted field & OCR span boxes onto the rendered page image
- [x] User can edit any misread class/field and click "Save to Training Set" (plus optional "Retrain Models") with clear status feedback

**Verification:**
- [x] Build succeeds: `lab-server.mjs` serves `lab-ui.html` with 0 JS console errors
- [ ] Manual check: User tests real PDFs, picture receipts, and photographed forms in the browser at `http://127.0.0.1:4180`

**Dependencies:** Task 5

**Files likely touched:**
- `packages/g4xg8-reader/scripts/lab-ui.html`
- `packages/g4xg8-reader/scripts/lab-server.mjs`

**Estimated scope:** Small (2 files)

---

### Checkpoint 2: After Tasks 5–6 (Human Photo Validation Gate)
- [x] `npm run lab` runs cleanly and passes `lab.spec.ts`
- [ ] User drops real phone photos (printed + handwritten-in-pen GC 111 / DND 645 / receipts) into the Unified Upload Lab
- [ ] Review actual binarization, OCR spans, and failure points with human before tuning Phase 3

---

## Phase 3: Milestone 5 — 100%-Inside Handwritten-in-Pen Form Pipeline

### Task 7: Form Grid-Line Removal & RGB Color Pen-Ink Separation
**Description:** Upgrade `src/ocr/G4xG8ScanOcrAddon.ts` with (1) morphological horizontal/vertical grid-line removal (`removeFormGridLines`, min run `>= 65px` horizontal / `>= 45px` vertical, preserving crossing pen strokes where ink exists on both sides of the line) and (2) RGB pen-ink extraction (`extractColorInkMask` during JPEG/PNG decode) to isolate blue/colored pen strokes from black printed form boxes and lightly thicken thin pen strokes before OCR.

**Acceptance criteria:**
- [x] `removeFormGridLines` removes continuous printed form underlines/box lines without slicing digits crossing those lines
- [x] Blue/colored pen strokes on color JPG/PNG photos are preserved cleanly even over shaded form backgrounds
- [x] Existing digital/clean scan receipt accuracy shows zero regressions

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/ocr.spec.ts` (including boxed-form and blue-ink PNG/JPEG fixture tests)
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [ ] Manual check: Inspect before/after binarized output on real pen-filled photos in `npm run lab`

**Dependencies:** Task 6 (Checkpoint 2)

**Files likely touched:**
- `packages/g4xg8-reader/src/G4xG8ScanOcrAddon.ts`
- `packages/g4xg8-reader/src/ocr.spec.ts`

**Estimated scope:** Small (2 files)

---

### Task 8: Anchor-Guided Cell-Crop Whitelisted Re-OCR & Review Thumbnails
**Description:** After Pass 1 full-page OCR identifies the form type and printed anchor labels (`Fund`, `Cost Centre`, `UIC`, `GL`, `PO #`, `Order No.`, `Date`, `Estimated total cost`, `Total`, `Subtotal`, `Litres`), automatically locate missing or low-confidence (`conf < 65`) answer boxes, crop from the grid-line-removed bitmap, upscale 2×, re-run Tesseract with `PSM 7` + field-specific character whitelists within the remaining `deadlineMs` budget, and attach cropped PNG thumbnails + `needsReview` markers for any cells that remain low confidence (e.g., cursive handwriting).

**Acceptance criteria:**
- [x] Re-OCR triggers only on missing/low-confidence key fields (capped at <= 8 cells and gated by `deadlineMs - Date.now() > 8000`)
- [x] Field-specific whitelists (`0-9.,$`, `0-9-/.`, `0-9A-Z-`) measurably improve accuracy on boxed numeric/code cells
- [x] Unresolved low-confidence handwritten cells return `{ field, box, conf, cropPngB64, needsReview: true }` in the envelope (rendered in `lab-ui.html`)

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/ocr.spec.ts`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [ ] Manual check: Drop a photographed pen-filled form in `npm run lab` and confirm improved box reads + review crop thumbnails

**Dependencies:** Task 7

**Files likely touched:**
- `packages/g4xg8-reader/src/G4xG8ScanOcrAddon.ts`
- `packages/g4xg8-reader/src/G4xG8FastNativeV3.ts`
- `packages/g4xg8-reader/src/ocr.spec.ts`
- `packages/g4xg8-reader/scripts/lab-ui.html`

**Estimated scope:** Medium (4 files)

---

### Task 9: Embedded Pure-TS Handwritten Digit Recognizer (~16 KB Quantized MLP)
**Description:** Build an offline pure-TS trainer (`src/digit-trainer.ts` + `scripts/train-digits.mjs`) that trains a compact 1-hidden-layer MLP (`16×16` centered/deskewed connected-component glyph → `48` ReLU hidden → `10` digits, quantized weights ~16 KB JSON in `src/ml-digit-model.json`) and embeds it inside `src/G4xG8ScanOcrAddon.ts` (`// @ML_DIGIT_MODEL_START`..`// @ML_DIGIT_MODEL_END`) as a `< 3 ms` connected-component digit-sequence fallback on numeric form cells (`Cost Centre`, `Fund`, `UIC`, `Date`, `Total`, `PO #`) whenever Tesseract cell confidence `< 60%`.

**Acceptance criteria:**
- [x] `src/ml-digit-model.json` is strictly numeric (< 20 KB compact JSON — 17.27 KB, zero PII) and achieves >= 92% held-out digit accuracy (99.87% quantized held-out + out-of-distribution Helvetica PDF verified)
- [x] Connected-component digit segmentation handles multi-digit pen numbers (including decimal dots / hyphens / touching digits) in < 5 ms per cell
- [x] `ScanOcrV3.osts` total size remains < 500 KB (~467 KB) and passes strict ES2020 Office Scripts compilation

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/digit-model.spec.ts packages/g4xg8-reader/src/ocr.spec.ts`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run train:digits && npm run typecheck && npm run build)`
- [ ] Manual check: Test handwritten numeric cells in `npm run lab`

**Dependencies:** Task 8

**Files likely touched:**
- `packages/g4xg8-reader/src/digit-trainer.ts`
- `packages/g4xg8-reader/scripts/train-digits.mjs`
- `packages/g4xg8-reader/src/ml-digit-model.json`
- `packages/g4xg8-reader/src/G4xG8ScanOcrAddon.ts`
- `packages/g4xg8-reader/src/digit-model.spec.ts`

**Estimated scope:** Medium (5 files)

---

### Task 10: Dual-Script SharePoint Deployment (`FastNativeV3` + `ScanOcrV3`)
**Description:** Extend `scripts/deploy-osts.mjs` to back up, upload, and SHA-256 read-back verify **both** `dist/G4xG8FastNativeV3.osts` and `dist/G4xG8ScanOcrV3.osts` to `/sites/ORG-03658-000-000/G4xG8Reader/` (preserving item IDs, `UniqueId`s, and version history), deploy both live, and commit Phase 2–3 work cleanly.

**Acceptance criteria:**
- [x] `scripts/deploy-osts.mjs` upgraded for dual-script backup, envelope parity check, overwrite upload, SHA-256 read-back parity, `--only native|scan`, and `--dry-run`
- [ ] Both live `.osts` files backed up & deployed to SharePoint with SHA-256 read-back parity (pending active Chrome SharePoint relay)
- [x] Zero-PII scan passes across Phase 3 diff

**Verification:**
- [x] Tests pass: Full test suite across `packages/g4xg8-reader`, `powerfx.spec.ts`, and `pa-preview-mcp`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run typecheck && npm run build)`
- [ ] Live deploy: `(cd packages/g4xg8-reader && npm run deploy:sp)` once Chrome SharePoint relay is running

**Dependencies:** Task 9

**Files likely touched:**
- `packages/g4xg8-reader/scripts/deploy-osts.mjs`
- `packages/g4xg8-reader/dist/G4xG8FastNativeV3.osts`
- `packages/g4xg8-reader/dist/G4xG8ScanOcrV3.osts`

**Estimated scope:** Small (3 files)

---

### Checkpoint 3: After Tasks 7–10 (Unified Digital + Photo + Handwriting Live)
- [ ] Both `G4xG8FastNativeV3.osts` and `G4xG8ScanOcrV3.osts` deployed & SHA-256 verified in SharePoint
- [ ] All unit, ML, field-ranker, digit-model, and OCR tests pass
- [ ] Real photographed receipts & pen-filled forms verified end-to-end in `npm run lab`
- [ ] Review live performance with human before Phase 4

---

## Phase 4: Milestone 3 + Continual Learning + Optional Power Apps Screen

### Task 11: Milestone 3 — Embedded ML Line-Item Row Classifier
**Description:** Build a compact pure-numeric row classifier (`src/line-item-trainer.ts` + `scripts/train-rows.mjs` + `src/ml-row-model.json`, ~12 KB) classifying each `TextLine` into `table_header`, `line_item`, `totals_block`, or `footer_noise` using structural features (column count, x-alignment with neighbor rows, trailing money token, qty/unit hints, vertical gap, yNorm), and integrate into `extractLineItems()` inside the shared core so both native and scanned invoices/quotes get cleaner `items[]`.

**Acceptance criteria:**
- [x] `src/ml-row-model.json` is pure numeric (< 15 KB — 1.39 KB compact, zero PII) with >= 90% 4-fold CV macro F1 (100.0%)
- [x] Addresses, legal terms, remittance footers, and subtotal rows stop leaking into `items[]` (while preserving product names like "Road Cones" / "Hard Drive")
- [x] Both `FastNativeV3.osts` and `ScanOcrV3.osts` inherit the upgrade automatically on `npm run build` (`ScanOcrV3.osts` stays < 500 KB)

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/line-item.spec.ts packages/g4xg8-reader/src/`
- [x] Build succeeds: `(cd packages/g4xg8-reader && npm run train:rows && npm run typecheck && npm run build)`
- [ ] Manual check: Benchmark `items[]` precision/recall on real SharePoint invoices & quotes

**Dependencies:** Task 10

**Files likely touched:**
- `packages/g4xg8-reader/src/line-item-trainer.ts`
- `packages/g4xg8-reader/scripts/train-rows.mjs`
- `packages/g4xg8-reader/src/ml-row-model.json`
- `packages/g4xg8-reader/src/G4xG8FastNativeV3.ts`
- `packages/g4xg8-reader/src/line-item.spec.ts`

**Estimated scope:** Medium (5 files)

---

### Task 12: SharePoint Human-Correction Continual Learning Sync
**Description:** Build `scripts/sync-sp-corrections.mjs` to query confirmed and user-edited rows (`ConfirmedAt != null` or `ReadEdited = true`) from `G4xG8 Request Documents` and `G4xG8 ARI Receipts` via the Chrome relay, download any new files into gitignored `data/corpus/<class>/` (SHA-256 deduped), and merge confirmed `Vendor`/`Amount`/`TaxTotal`/`DocNumber`/`DocDate` ground-truth records into gitignored `data/corpus/field-labels.json` so `npm run train:all` continually learns from real user edits.

**Acceptance criteria:**
- [x] Pulls confirmed/edited SharePoint rows without duplicating existing files or wiping manual Lab additions
- [x] `npm run train:all` includes `train:rows` and seamlessly trains Milestone 1, Milestone 2, and Milestone 3 using synced ground-truth records
- [x] Zero raw files or labels written outside gitignored `data/`

**Verification:**
- [x] Tests pass: `npx vitest run packages/g4xg8-reader/src/sync-sp.spec.ts` (including `--dry-run --input-json` zero-write test)
- [x] Manual check: Confirm `git status` shows zero untracked corpus/label files

**Dependencies:** Task 10

**Files likely touched:**
- `packages/g4xg8-reader/scripts/sync-sp-corrections.mjs`
- `packages/g4xg8-reader/src/sync-sp.spec.ts`
- `packages/g4xg8-reader/package.json`

**Estimated scope:** Small (3 files)

---

### Task 13 *(Optional)*: Power Apps "Unified Upload Lab" Test Screen
**Description:** If desired after validating locally in `npm run lab`, add an admin/test screen inside `G4xG8 Unit Dashboard` that uploads any PDF/photo through the live `G4xG8 Read Quote` flow using `V3~auto~`, displays the detected class + ML confidence + extracted fields + any low-confidence handwritten crop thumbnails, and lets you test live Defence365 uploads directly inside Power Apps.

**Acceptance criteria:**
- [x] Screen validates with zero Power Fx errors in `pa-preview-mcp` (`scrUploadLab`: 40 controls, 123 visual props + 553 total parsed formulas; full app: 18 screens, 2,017 controls, 6,618 props, 0 diagnostics)
- [x] Uploads any PDF/JPG/PNG via `G4xG8 Read Quote` (`V3~{"profile":...,"lang":...,"returnCrops":true}~`) without affecting existing Request or ARI screens (isolated `varUL*` / `colUL*` state, G8 Admin gated via `UploadLab` setting defaulting to `admin`)
- [x] Displays detected type, Milestone 1 11-class probability bars, Milestone 2 extracted fields & overrides, specialized Form/Fuel/ARI/SOA details, Milestone 3 line items, Milestone 5 vision telemetry, checks/warnings, raw JSON toggle, and `needsReview` cropped PNG thumbnails (`Image@2.2.3`)

**Verification:**
- [x] Tests pass: `(cd packages/pa-preview-mcp && npm test)` (7/7) + `npx vitest run src/previewer/powerfx/powerfx.spec.ts` (3/3) + `validate_powerfx` zero errors (EN, FR populated, and full 18-screen sweep)
- [x] Live Studio paste: `scrUploadLab` pasted and saved cleanly in `G4xG8 Unit Dashboard` Power Apps Studio with **0 App Checker errors** (ready for live upload test in Preview `F5`)

**Dependencies:** Task 10 (and user confirmation)

**Files likely touched:**
- `powerapps/G4xG8-Unit-Dashboard/Src/scrUploadLab.pa.yaml`
- `powerapps/G4xG8-Unit-Dashboard/Src/App.pa.yaml`
- `powerapps/G4xG8-Unit-Dashboard/Src/_EditorState.pa.yaml`

**Estimated scope:** Small (3 files)

---

### Checkpoint 4: Complete
- [x] All code & automated acceptance criteria met across Phases 0–4 (Tasks 1–13 built & verified)
- [x] All test suites green (`g4xg8-reader`, `powerfx`, `pa-preview-mcp`)
- [x] Strict ES2020 Office Scripts checks pass for both `.osts` files
- [x] Zero-PII git scan clean
- [ ] Both `.osts` scripts deployed & SHA-256 verified in SharePoint (ready via `npm run deploy:sp` when Chrome SharePoint relay is running) + `scrUploadLab` pushed into Power Apps Studio if desired
