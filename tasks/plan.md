# Implementation Plan: Unified 100%-Inside Upload + OCR + ML Extraction Pipeline

## Overview

Unify `G4xG8FastNativeV3.osts` (fast digital PDF path) and `G4xG8ScanOcrV3.osts` (Tesseract SIMD WASM OCR path) into a **single shared TypeScript codebase** inside `packages/g4xg8-reader/` so every upload — digital PDF, encrypted PDF, scanned PDF, phone photo receipt, or photographed/handwritten-in-pen GC 111 / DND 645 / CF 942 — flows through the exact same Milestone 1 ML Document Classifier, Milestone 2 2D-Spatial ML Field Ranker, and specialized form/ARI extractors, 100% inside Office Scripts with zero external cloud APIs. Build a local **Unified Auto-Detect Upload Test Page (`npm run lab`)** running the real SharePoint Tesseract WASM engine first so we can tune 100%-inside handwriting recognition (grid-line removal, color pen-ink separation, anchor cell-crop re-OCR, and an embedded ~16 KB handwritten digit recognizer) against real user photos, followed by Milestone 3 (ML Line-Item Row Classifier) and SharePoint human-correction feedback sync.

## Architecture Decisions

1. **Single Source of Truth → Two Compiled `.osts` Binaries:** Keep `G4xG8FastNativeV3.osts` (no WASM payload, ~200 ms on digital PDFs) and `G4xG8ScanOcrV3.osts` (loads Tesseract SIMD WASM only when `needs_ocr`), compiled from one shared core (`src/core/G4xG8CoreV3.ts` + `src/ocr/G4xG8ScanOcrAddon.ts`). Eliminates script divergence while preserving digital PDF speed and Power Automate's existing 2-step flow contract.
2. **True Auto-Detect Dispatch (`V3~auto~` + `ARI-R~` Fallback):** Allow `V3~auto~` to dispatch all 11 document types (including ARI Activity Sheets, ARI/Holman Invoices, Gas Receipts, and Declarations) without requiring filename prefixes, while preserving full backwards compatibility with `ARI-R~`, `ARI-S~`, `ARI-I~`, and existing Power Apps callers. Wire Milestone 1 & 2 as rescue fallbacks inside `ARI-R~`.
3. **Evaluate Before Tuning Handwriting (`M4 → M6 → M5 → M3`):** Stand up the local Unified Auto-Detect Test Page (`npm run lab`) using the real SharePoint Tesseract WASM engine cached in gitignored `data/engine/` *before* building Milestone 5's handwriting vision pipeline so every preprocessing & digit-recognition choice is validated against real phone photos.
4. **100%-Inside Privacy & Handwriting Boundary:** Zero external APIs and zero PII in committed code or model weights (Milestone 1 uses strict `ML_DOMAIN_LEXICON`; Milestone 2, Milestone 3, and the handwritten digit recognizer use pure numeric features/weights). For messy cursive handwriting where local OCR stays low confidence (`< 60%`), attach a cropped PNG thumbnail of the exact form box + `needsReview: true` for instant human confirmation rather than hallucinating text.
5. **Strict Office Scripts ES2020 Validation:** Both generated `.osts` bodies are typechecked with `strict: true`, `target: ES2020`, `lib: ["ES2020"]`, `types: []` (zero Node/DOM globals) before any SharePoint deployment.

## Dependency Graph

```
Task 1: Commit Milestone 2 (baseline checkpoint)
   │
   ▼
Task 2: Shared Core + ScanOcr Addon + Dual .osts Build (M4)
   ├──▶ Task 3: Unified V3~auto~ Dispatch + ARI-R~ ML Fallback (M4)
   └──▶ Task 4: Local WASM Engine Cache + OCR Test Harness (M4)
           │
           ▼ [Checkpoint 1: Unified Core & OCR Tests Green]
   ┌───────┴────────────────────────┐
   ▼                                ▼
Task 5: Lab Backend API (M6)   Task 6: Lab Interactive UI (M6)
           │
           ▼ [Checkpoint 2: Test Real Photos & Handwritten Forms in Lab]
Task 7: Grid-Line Removal + Color Pen-Ink Separation (M5)
   │
   ▼
Task 8: Anchor-Guided Cell-Crop Whitelisted Re-OCR + Crop Thumbnails (M5)
   │
   ▼
Task 9: Embedded ~16 KB Pure-TS Handwritten Digit Recognizer (M5)
   │
   ▼
Task 10: Dual .osts SharePoint Deployment & Byte-Parity Verification (M5)
   │
   ▼ [Checkpoint 3: Live Unified Digital + Photo + Handwriting Pipeline]
   ├──▶ Task 11: Embedded ML Line-Item Row Classifier (M3)
   ├──▶ Task 12: SharePoint Confirmed/Edited Feedback Sync Script
   └──▶ Task 13: (Optional) Power Apps Unified Upload Test Screen
           │
           ▼ [Checkpoint 4: Complete]
```

## Task List

Full task details, acceptance criteria, verification commands, and file lists are tracked in [tasks/todo.md](./todo.md).

### Phase 0: Milestone 2 Checkpoint
- [ ] **Task 1:** Verify & commit Milestone 2 (Embedded 2D-Spatial ML Field Ranker) cleanly on `ari-invoice-month`

### Phase 1: Milestone 4 — Unified Single-Codebase Pipeline (`FastNativeV3` + `ScanOcrV3`)
- [ ] **Task 2:** Split shared engine core (`src/core/G4xG8CoreV3.ts`) and OCR addon (`src/ocr/G4xG8ScanOcrAddon.ts`) with dual `.osts` build & strict ES2020 typecheck
- [ ] **Task 3:** Unify `V3~auto~` dispatch across all 11 document types and wire Milestone 1 + 2 fallback into `ARI-R~`
- [ ] **Task 4:** Cache SharePoint Tesseract SIMD WASM assets locally (`data/engine/`, gitignored), add `runScanOcr` runner, and write OCR integration tests (`src/ocr.spec.ts`)
- [ ] **Checkpoint 1:** Both `.osts` compile under strict ES2020, all unit + OCR tests pass

### Phase 2: Milestone 6 — Local Unified "Auto-Detect" Upload Test Page (`npm run lab`)
- [ ] **Task 5:** Build local Lab server (`scripts/lab-server.mjs`) running the exact two-stage unified pipeline (`FastNativeV3` → `ScanOcrV3` WASM) + `/api/save-correction` corpus endpoint
- [ ] **Task 6:** Build interactive Lab UI (`scripts/lab-ui.html`) with drag-and-drop upload, bounding-box overlays, 11-class ML probability bars, editable field panel, low-conf crop previews, and 1-click "Save to Training Set & Retrain"
- [ ] **Checkpoint 2:** Manual live check with real phone photos (printed & handwritten GC 111, DND 645, CF 942, receipts) before tuning handwriting vision

### Phase 3: Milestone 5 — 100%-Inside Handwritten-in-Pen Form Pipeline
- [ ] **Task 7:** Add morphological form grid-line removal (crossing-stroke preserving) + RGB blue/color pen-ink separation in `src/ocr/G4xG8ScanOcrAddon.ts`
- [ ] **Task 8:** Add anchor-guided cell-crop whitelisted re-OCR (`PSM 7`) for missing/low-conf form boxes + cropped thumbnail PNG attachments (`needsReview`)
- [ ] **Task 9:** Train & embed pure-TS quantized Handwritten Digit Recognizer (~16 KB MLP, `src/digit-trainer.ts` + `src/ml-digit-model.json`) as `< 3 ms` fallback for numeric form fields
- [ ] **Task 10:** Upgrade `scripts/deploy-osts.mjs` for dual-script backup/deploy/SHA-256 verification (`FastNativeV3.osts` + `ScanOcrV3.osts`) and deploy live to SharePoint
- [ ] **Checkpoint 3:** Both unified `.osts` deployed & verified; handwritten test fixtures & real lab photos verified end-to-end

### Phase 4: Milestone 3 + Continual Learning + Optional Power Apps Lab Screen
- [ ] **Task 11:** Build Milestone 3 Embedded ML Line-Item Row Classifier (`src/line-item-trainer.ts` + `src/ml-row-model.json`, ~12 KB) inside shared core for both native & scanned invoices/quotes
- [ ] **Task 12:** Add SharePoint human-correction feedback sync (`scripts/sync-sp-corrections.mjs`) pulling confirmed/edited rows into gitignored `data/corpus/` + `field-labels.json`
- [ ] **Task 13:** *(Optional)* Add a "Unified Upload Lab" test screen in `G4xG8 Unit Dashboard` wired to live `G4xG8 Read Quote` (`V3~auto~`)
- [ ] **Checkpoint 4:** Complete — all suites pass, strict ES2020 checks pass, zero-PII scan passes, both `.osts` deployed, git clean

## Risks and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| **Messy cursive handwriting cannot reach 95% accuracy in 1–2 MB Office Script** | High | Be explicit about scope: maximize accuracy on printed forms + block-printed digits/dates/amounts/codes via grid removal + color ink + whitelisted `PSM 7` + embedded digit MLP; attach cropped PNG thumbnails + `needsReview: true` for low-confidence cursive boxes so human review takes 1 click. |
| **Office Scripts execution timeout (75 s budget) on dense multi-page photo forms with re-OCR** | High | Enforce strict `deadlineMs` guard inside `reocrHandwrittenFormCells` (cap cell re-OCR to top 8 missing/low-conf anchors and abort re-OCR cleanly when `< 8 s` remain); keep Pass 1 fast. |
| **Office Scripts `.osts` size limit (~2 MB) exceeded by combined models** | Med | Current `ScanOcrV3` is ~254 KB; M1 (33 KB) + M2 (3 KB) + Digit MLP (16 KB) + M3 Row Classifier (12 KB) keeps total `ScanOcrV3.osts` under ~450 KB (< 25% of limit). |
| **Grid-line removal accidentally erases horizontal digit strokes (e.g. top of `7`, `5`, `2`)** | Med | Require minimum run length `>= 65px` (much wider than a digit) AND preserve crossing pixels with ink both above and below the line; test on synthetic + real form fixtures. |
| **Accidental PII commit from real test photos saved in Lab** | High | Store all uploaded lab samples, WASM engine files, backups, and OCR caches exclusively inside gitignored `packages/g4xg8-reader/data/`; run automated PII regex scan before every commit. |
| **Breaking existing Power Automate / Power Apps `ARI-R~`, `ARI-S~`, `ARI-I~` contracts** | High | Keep all existing `mode` / `fileName` prefixes and response JSON keys 100% backwards-compatible; lock with existing `reader.spec.ts` + new `ocr.spec.ts` regressions. |

## Open Questions

- **Task 13 (Power Apps test screen):** After the local Unified Upload Lab (`npm run lab`) is running and verified, do you also want a matching test screen added inside the live `G4xG8 Unit Dashboard` Power App, or is testing locally in `npm run lab` + deploying the unified `.osts` scripts to SharePoint enough?
- **Sample handwritten photos:** Once we hit Checkpoint 2 (`npm run lab` live), having 2–3 real phone photos of pen-filled GC 111 / DND 645 / receipts to drop into the Lab will let us tune Milestone 5's ink thresholds and cell crops to your exact paper forms.
