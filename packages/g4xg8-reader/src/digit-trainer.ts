/**
 * Pure-TypeScript Offline Handwritten Digit Recognizer Trainer (Milestone 5 / Task 9).
 *
 * Trains a compact 1-hidden-layer MLP:
 *   16x16 normalized connected-component glyph (256 inputs)
 *   -> 48 ReLU hidden units
 *   -> 10 Softmax digit outputs (0..9)
 *
 * Weights are quantized to signed Int8 and stored in Base64 (~17.5 KB compact JSON,
 * strictly numeric, zero PII) for embedding inside G4xG8ScanOcrAddon.ts.
 */

export interface CompactMlDigitModel {
  version: string;
  inSize: number;
  hiddenSize: number;
  numClasses: number;
  w1Scale: number;
  w1Q: string;
  b1: number[];
  w2Scale: number;
  w2Q: string;
  b2: number[];
  meta?: {
    trainedAt: string;
    trainCount: number;
    valCount: number;
    valAccuracy: number;
    perDigitAcc: number[];
  };
}

export interface UnpackedDigitModel {
  inSize: number;
  hiddenSize: number;
  numClasses: number;
  w1: Float32Array;
  b1: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
}

export interface DigitPrediction {
  digit: number;
  prob: number;
  probs: number[];
}

export interface TrainDigitsOptions {
  samplesPerDigit?: number;
  valPerDigit?: number;
  epochs?: number;
  batchSize?: number;
  learningRate?: number;
  l2?: number;
  seed?: number;
}

export interface TrainDigitsResult {
  model: CompactMlDigitModel;
  valAccuracy: number;
  perDigitAcc: number[];
  jsonBytes: number;
  durationMs: number;
}

// Deterministic fast PRNG (Mulberry32)
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

function randGauss(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Shared 16x16 glyph normalization (identical algorithm embedded in G4xG8ScanOcrAddon.ts).
 * Takes a cropped binary bitmap (0 or 1, size w x h), applies clamped second-moment deskew,
 * fits aspect-preserving into 12x12 centered inside 16x16, and anti-alias samples via 2x2 grid.
 */
export function normalizeGlyphTo16x16(
  src: Uint8Array,
  w: number,
  h: number,
): Float32Array {
  const out = new Float32Array(256);
  if (w <= 0 || h <= 0) return out;

  let m00 = 0;
  let m10 = 0;
  let m01 = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (src[row + x]) {
        m00++;
        m10 += x;
        m01 += y;
      }
    }
  }
  if (m00 < 2) return out;

  const cx = m10 / m00;
  const cy = m01 / m00;
  let mu11 = 0;
  let mu02 = 0;
  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (src[row + x]) {
        const dx = x - cx;
        mu11 += dx * dy;
        mu02 += dy * dy;
      }
    }
  }
  const rawSkew = mu02 > 1 ? mu11 / mu02 : 0;
  const skew = Math.max(-0.32, Math.min(0.32, rawSkew));

  let minX = 1e9;
  let maxX = -1e9;
  let minY = 1e9;
  let maxY = -1e9;
  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (src[row + x]) {
        const dx = x - cx - skew * dy;
        if (dx < minX) minX = dx;
        if (dx > maxX) maxX = dx;
        if (dy < minY) minY = dy;
        if (dy > maxY) maxY = dy;
      }
    }
  }

  const spanX = Math.max(1, maxX - minX + 1);
  const spanY = Math.max(1, maxY - minY + 1);
  const scale = 12 / Math.max(spanX, spanY);
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  const subOff = [-0.25, 0.25];
  for (let oy = 0; oy < 16; oy++) {
    const oRow = oy * 16;
    for (let ox = 0; ox < 16; ox++) {
      let acc = 0;
      for (let syi = 0; syi < 2; syi++) {
        const dy = (oy + subOff[syi] - 7.5) / scale + midY;
        const srcY = Math.round(dy + cy);
        if (srcY < 0 || srcY >= h) continue;
        const sRow = srcY * w;
        for (let sxi = 0; sxi < 2; sxi++) {
          const dx = (ox + subOff[sxi] - 7.5) / scale + midX;
          const srcX = Math.round(dx + skew * dy + cx);
          if (srcX >= 0 && srcX < w && src[sRow + srcX]) acc++;
        }
      }
      out[oRow + ox] = acc * 0.25;
    }
  }
  return out;
}

type Pt = [number, number];
type Stroke = Pt[];

function arcPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0Deg: number,
  a1Deg: number,
  steps = 12,
): Stroke {
  const pts: Stroke = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0Deg + ((a1Deg - a0Deg) * i) / steps) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

/**
 * Parametric multi-allograph handwritten & printed digit stroke generator.
 * Covers diverse real-world pen styles, including CAF/DND slashed 0 and crossed 7.
 */
function buildDigitStrokes(digit: number, rng: () => number, isValidation: boolean): Stroke[] {
  const j = (amt = 0.045): number => randGauss(rng) * amt;
  const pick = (n: number): number => Math.floor(rng() * n);
  // Slightly wider style jitter in validation to test generalization honestly
  const spread = isValidation ? 1.15 : 1.0;

  switch (digit) {
    case 0: {
      const style = pick(5);
      const rx = randRange(rng, 0.24, 0.36);
      const ry = randRange(rng, 0.38, 0.46);
      const startDeg = randRange(rng, -110, -60);
      const sweep = style === 2 ? randRange(rng, 315, 345) : randRange(rng, 355, 375);
      const strokes: Stroke[] = [
        arcPoints(0.5 + j(0.03), 0.5 + j(0.03), rx, ry, startDeg, startDeg + sweep, 18),
      ];
      if (style === 3) {
        // Slashed military/DND zero
        strokes.push([
          [0.5 - rx * 0.85 + j(0.03), 0.5 + ry * 0.72 + j(0.03)],
          [0.5 + rx * 0.85 + j(0.03), 0.5 - ry * 0.72 + j(0.03)],
        ]);
      } else if (style === 4) {
        // Slightly squarish printed/block 0
        strokes[0] = [
          [0.24 + j(0.02), 0.16 + j(0.02)],
          [0.5, 0.08 + j(0.02)],
          [0.76 + j(0.02), 0.16 + j(0.02)],
          [0.8 + j(0.02), 0.5],
          [0.76 + j(0.02), 0.84 + j(0.02)],
          [0.5, 0.92 + j(0.02)],
          [0.24 + j(0.02), 0.84 + j(0.02)],
          [0.2 + j(0.02), 0.5],
          [0.24 + j(0.02), 0.16 + j(0.02)],
        ];
      }
      return strokes;
    }
    case 1: {
      const style = pick(4);
      const topX = 0.52 + j(0.05 * spread);
      const botX = topX + randRange(rng, -0.07, 0.05);
      const strokes: Stroke[] = [
        [
          [topX, 0.08 + j(0.03)],
          [(topX + botX) * 0.5 + j(0.02), 0.5],
          [botX, 0.92 + j(0.03)],
        ],
      ];
      if (style === 1 || style === 2) {
        // Top hook serif
        strokes.push([
          [topX - randRange(rng, 0.14, 0.26), randRange(rng, 0.2, 0.34)],
          [topX, 0.09 + j(0.02)],
        ]);
      }
      if (style === 2) {
        // Bottom base serif
        const bw = randRange(rng, 0.16, 0.28);
        strokes.push([
          [botX - bw, 0.92 + j(0.02)],
          [botX + bw, 0.92 + j(0.02)],
        ]);
      }
      return strokes;
    }
    case 2: {
      const style = pick(4);
      const topArc = arcPoints(
        0.5 + j(0.03),
        0.27 + j(0.03),
        randRange(rng, 0.24, 0.32),
        randRange(rng, 0.17, 0.23),
        randRange(rng, -175, -140),
        randRange(rng, 10, 40),
        10,
      );
      const last = topArc[topArc.length - 1];
      if (style === 1) {
        // Cursive looped bottom 2
        const loop: Stroke = [
          last,
          [0.34 + j(0.04), 0.66 + j(0.04)],
          [0.18 + j(0.04), 0.88 + j(0.03)],
          [0.24 + j(0.03), 0.74 + j(0.04)],
          [0.44 + j(0.04), 0.84 + j(0.03)],
          [0.84 + j(0.04), 0.9 + j(0.03)],
        ];
        return [[...topArc, ...loop.slice(1)]];
      }
      const diag: Stroke = [
        last,
        [0.48 + j(0.04), 0.62 + j(0.04)],
        [0.2 + j(0.04), 0.9 + j(0.03)],
        [0.52 + j(0.03), 0.9 + j(0.03)],
        [0.84 + j(0.04), style === 3 ? 0.85 + j(0.04) : 0.9 + j(0.03)],
      ];
      return [[...topArc, ...diag.slice(1)]];
    }
    case 3: {
      const style = pick(4);
      const midY = randRange(rng, 0.44, 0.54);
      if (style === 1) {
        // Flat-top 3
        const top: Stroke = [
          [0.22 + j(0.03), 0.12 + j(0.03)],
          [0.78 + j(0.03), 0.12 + j(0.03)],
          [0.44 + j(0.03), midY],
        ];
        const bot = arcPoints(
          0.48 + j(0.03),
          (midY + 0.91) * 0.5,
          randRange(rng, 0.25, 0.33),
          (0.91 - midY) * 0.5,
          -95,
          155,
          10,
        );
        return [[...top, ...bot]];
      }
      const top = arcPoints(
        0.48 + j(0.03),
        (0.09 + midY) * 0.5,
        randRange(rng, 0.23, 0.31),
        (midY - 0.09) * 0.52,
        -155,
        95,
        10,
      );
      const bot = arcPoints(
        0.49 + j(0.03),
        (midY + 0.92) * 0.5,
        randRange(rng, 0.25, 0.34),
        (0.92 - midY) * 0.52,
        -95,
        160,
        10,
      );
      return [[...top, ...bot]];
    }
    case 4: {
      const style = pick(4);
      const barY = randRange(rng, 0.54, 0.68);
      const stemX = randRange(rng, 0.56, 0.72);
      if (style === 1 || style === 3) {
        // Closed triangular 4
        return [
          [
            [stemX + j(0.03), 0.09 + j(0.03)],
            [0.18 + j(0.04), barY + j(0.03)],
            [0.86 + j(0.03), barY + j(0.03)],
          ],
          [
            [stemX + j(0.03), 0.09 + j(0.03)],
            [stemX + j(0.03), 0.92 + j(0.03)],
          ],
        ];
      }
      // Open-top handwritten 4
      const leftX = randRange(rng, 0.18, 0.3);
      return [
        [
          [leftX + j(0.03), 0.1 + j(0.03)],
          [leftX - randRange(rng, 0, 0.07), barY + j(0.03)],
          [0.85 + j(0.04), barY + j(0.03)],
        ],
        [
          [stemX + j(0.03), randRange(rng, 0.12, 0.28)],
          [stemX + j(0.03), 0.92 + j(0.03)],
        ],
      ];
    }
    case 5: {
      const style = pick(4);
      const midY = randRange(rng, 0.42, 0.52);
      const leftX = randRange(rng, 0.22, 0.32);
      const topBar: Stroke = [
        [leftX + (style === 2 ? randRange(rng, -0.04, 0.06) : 0), 0.1 + j(0.03)],
        [randRange(rng, 0.72, 0.86), 0.1 + j(0.03)],
      ];
      const stem: Stroke = [
        [leftX + j(0.02), 0.1 + j(0.02)],
        [leftX - randRange(rng, 0.02, 0.06), midY + j(0.02)],
      ];
      const belly = arcPoints(
        0.5 + j(0.03),
        (midY + 0.92) * 0.5,
        randRange(rng, 0.25, 0.34),
        (0.92 - midY) * 0.52,
        -120,
        155,
        12,
      );
      if (style === 2) return [topBar, [...stem, ...belly]];
      return [[topBar[1], topBar[0], stem[1], ...belly]];
    }
    case 6: {
      const style = pick(4);
      const loopCy = randRange(rng, 0.67, 0.74);
      const loopR = randRange(rng, 0.21, 0.27);
      const stem: Stroke =
        style === 1
          ? [
              [randRange(rng, 0.58, 0.74), 0.08 + j(0.03)],
              [0.32 + j(0.03), 0.42 + j(0.03)],
              [0.24 + j(0.03), loopCy],
            ]
          : arcPoints(0.62 + j(0.03), 0.5 + j(0.03), 0.38, 0.42, -75, -185, 10);
      const loop = arcPoints(
        0.5 + j(0.03),
        loopCy,
        loopR + randRange(rng, 0, 0.04),
        loopR,
        180,
        525,
        14,
      );
      return [[...stem, ...loop]];
    }
    case 7: {
      const style = pick(4);
      const topY = 0.11 + j(0.03);
      const leftX = randRange(rng, 0.16, 0.26);
      const rightX = randRange(rng, 0.76, 0.86);
      const botX = randRange(rng, 0.3, 0.48);
      const strokes: Stroke[] = [];
      if (style === 2) {
        // Serif drop-hook at top-left
        strokes.push([
          [leftX, topY + randRange(rng, 0.1, 0.17)],
          [leftX, topY],
          [rightX, topY],
          [(rightX + botX) * 0.5 + j(0.03), 0.52],
          [botX, 0.92 + j(0.03)],
        ]);
      } else {
        strokes.push([
          [leftX, topY],
          [rightX, topY],
          [(rightX + botX) * 0.5 + j(0.03), 0.52],
          [botX, 0.92 + j(0.03)],
        ]);
      }
      if (style === 1) {
        // Crossed European / CAF 7
        const cy = randRange(rng, 0.46, 0.56);
        const cx = (rightX + botX) * 0.5;
        strokes.push([
          [cx - randRange(rng, 0.16, 0.24), cy + j(0.02)],
          [cx + randRange(rng, 0.16, 0.24), cy + j(0.02)],
        ]);
      }
      return strokes;
    }
    case 8: {
      const style = pick(4);
      const midY = randRange(rng, 0.44, 0.52);
      const rTopX = randRange(rng, 0.19, 0.27);
      const rTopY = (midY - 0.08) * 0.52;
      const rBotX = randRange(rng, 0.23, 0.32);
      const rBotY = (0.92 - midY) * 0.52;
      if (style === 1) {
        // Continuous S-loop figure-8
        const top = arcPoints(0.5 + j(0.02), 0.08 + rTopY, rTopX, rTopY, -35, -245, 10);
        const bot = arcPoints(0.5 + j(0.02), midY + rBotY, rBotX, rBotY, -65, 225, 12);
        const close: Stroke = [[0.5 + rTopX * 0.85, 0.08 + rTopY * 0.7]];
        return [[...top, ...bot, ...close]];
      }
      const top = arcPoints(0.5 + j(0.02), 0.08 + rTopY, rTopX, rTopY, 0, 360, 14);
      const bot = arcPoints(0.5 + j(0.02), midY + rBotY, rBotX, rBotY, 0, 360, 14);
      return [top, bot];
    }
    case 9:
    default: {
      const style = pick(4);
      const loopCy = randRange(rng, 0.27, 0.35);
      const loopR = randRange(rng, 0.19, 0.25);
      const loop = arcPoints(
        0.48 + j(0.03),
        loopCy,
        loopR + randRange(rng, 0.01, 0.05),
        loopR,
        0,
        360,
        14,
      );
      const rightX = 0.48 + loopR + 0.02;
      if (style === 1) {
        // Curved hook tail 9
        const tail: Stroke = [
          [rightX + j(0.02), loopCy],
          [rightX - 0.04 + j(0.03), 0.72 + j(0.03)],
          [0.54 + j(0.03), 0.9 + j(0.03)],
          [0.28 + j(0.04), 0.86 + j(0.04)],
        ];
        return [loop, tail];
      }
      const botX = style === 2 ? randRange(rng, 0.34, 0.5) : rightX - randRange(rng, 0.02, 0.1);
      const stem: Stroke = [
        [rightX + j(0.02), loopCy],
        [(rightX + botX) * 0.5 + j(0.02), 0.62],
        [botX, 0.92 + j(0.03)],
      ];
      return [loop, stem];
    }
  }
}

/**
 * Rasterizes parametric strokes onto a 36x36 binary bitmap with realistic pen augmentations
 * (rotation, slant, aspect stretch, elastic wobble, thickness, occasional pen skips/noise).
 */
export function renderSyntheticDigitBitmap(
  digit: number,
  rng: () => number,
  isValidation = false,
): { data: Uint8Array; w: number; h: number } {
  const S = 36;
  const img = new Uint8Array(S * S);
  const strokes = buildDigitStrokes(digit, rng, isValidation);

  const angle = (randRange(rng, -14, 14) * Math.PI) / 180;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const shear = randRange(rng, -0.32, 0.32);
  const scaleX = randRange(rng, 0.62, 1.05) * (S * 0.72);
  const scaleY = randRange(rng, 0.78, 1.02) * (S * 0.78);
  const wobbleAmp = randRange(rng, 0, 0.85);
  const wobbleFreq = randRange(rng, 0.14, 0.28);
  const wobblePhase = randRange(rng, 0, Math.PI * 2);
  const radius = randRange(rng, 0.85, 2.35);
  const skipProb = rng() < 0.2 ? randRange(rng, 0.03, 0.09) : 0;

  const transform = (pt: Pt): Pt => {
    const ux = pt[0] - 0.5;
    const uy = pt[1] - 0.5;
    const sx = ux + shear * uy;
    const rx = sx * cosA - uy * sinA;
    const ry = sx * sinA + uy * cosA;
    const px = S * 0.5 + rx * scaleX;
    const py = S * 0.5 + ry * scaleY;
    return [
      px + Math.sin(py * wobbleFreq + wobblePhase) * wobbleAmp,
      py + Math.cos(px * wobbleFreq + wobblePhase) * wobbleAmp * 0.6,
    ];
  };

  const paintDisk = (cx: number, cy: number, r: number): void => {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(S - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(S - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * S;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) img[row + x] = 1;
      }
    }
  };

  for (const st of strokes) {
    if (st.length < 2) continue;
    const pts = st.map(transform);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(2, Math.ceil(dist * 1.6));
      for (let k = 0; k <= steps; k++) {
        if (skipProb > 0 && rng() < skipProb) continue;
        const t = k / steps;
        const rJitter = radius * randRange(rng, 0.85, 1.15);
        paintDisk(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, rJitter);
      }
    }
  }

  // Crop to tight ink bbox (matching connected-component extraction at runtime)
  let bx0 = S;
  let by0 = S;
  let bx1 = -1;
  let by1 = -1;
  for (let y = 0; y < S; y++) {
    const row = y * S;
    for (let x = 0; x < S; x++) {
      if (img[row + x]) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  if (bx1 < bx0 || by1 < by0) return { data: new Uint8Array(1), w: 1, h: 1 };
  const cw = bx1 - bx0 + 1;
  const ch = by1 - by0 + 1;
  const crop = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    const sRow = (by0 + y) * S + bx0;
    const dRow = y * cw;
    for (let x = 0; x < cw; x++) crop[dRow + x] = img[sRow + x];
  }
  return { data: crop, w: cw, h: ch };
}

function quantizeInt8Base64(arr: Float32Array): { scale: number; qB64: string } {
  let maxAbs = 0;
  for (let i = 0; i < arr.length; i++) {
    const a = Math.abs(arr[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 1e-6 ? maxAbs / 127 : 1e-4;
  const bytes = new Uint8Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(arr[i] / scale)));
    bytes[i] = q < 0 ? q + 256 : q;
  }
  return {
    scale: Math.round(scale * 1e6) / 1e6,
    qB64: Buffer.from(bytes).toString('base64'),
  };
}

export function unpackDigitModel(model: CompactMlDigitModel): UnpackedDigitModel {
  const decodeQ = (b64: string, scale: number, expected: number): Float32Array => {
    const bytes = Buffer.from(b64, 'base64');
    const out = new Float32Array(expected);
    const lim = Math.min(expected, bytes.length);
    for (let i = 0; i < lim; i++) {
      const s = bytes[i] > 127 ? bytes[i] - 256 : bytes[i];
      out[i] = s * scale;
    }
    return out;
  };
  return {
    inSize: model.inSize,
    hiddenSize: model.hiddenSize,
    numClasses: model.numClasses,
    w1: decodeQ(model.w1Q, model.w1Scale, model.hiddenSize * model.inSize),
    b1: Float32Array.from(model.b1),
    w2: decodeQ(model.w2Q, model.w2Scale, model.numClasses * model.hiddenSize),
    b2: Float32Array.from(model.b2),
  };
}

export function predictDigitMlp(
  unpacked: UnpackedDigitModel,
  x: Float32Array,
): DigitPrediction {
  const H = unpacked.hiddenSize;
  const D = unpacked.inSize;
  const C = unpacked.numClasses;
  const w1 = unpacked.w1;
  const b1 = unpacked.b1;
  const w2 = unpacked.w2;
  const b2 = unpacked.b2;

  const hid = new Float32Array(H);
  for (let j = 0; j < H; j++) {
    let s = b1[j];
    const row = j * D;
    for (let i = 0; i < D; i++) s += w1[row + i] * x[i];
    hid[j] = s > 0 ? s : 0;
  }

  const logits = new Float32Array(C);
  let maxL = -1e9;
  for (let k = 0; k < C; k++) {
    let s = b2[k];
    const row = k * H;
    for (let j = 0; j < H; j++) s += w2[row + j] * hid[j];
    logits[k] = s;
    if (s > maxL) maxL = s;
  }

  let sumE = 0;
  const probs: number[] = new Array(C);
  for (let k = 0; k < C; k++) {
    const e = Math.exp(logits[k] - maxL);
    probs[k] = e;
    sumE += e;
  }
  let bestK = 0;
  let bestP = -1;
  for (let k = 0; k < C; k++) {
    probs[k] /= sumE || 1;
    if (probs[k] > bestP) {
      bestP = probs[k];
      bestK = k;
    }
  }
  return { digit: bestK, prob: bestP, probs };
}

export function trainHandwrittenDigitModel(
  opts: TrainDigitsOptions = {},
): TrainDigitsResult {
  const t0 = Date.now();
  const D = 256;
  const H = 48;
  const C = 10;
  const samplesPerDigit = opts.samplesPerDigit ?? 650;
  const valPerDigit = opts.valPerDigit ?? 150;
  const epochs = opts.epochs ?? 24;
  const batchSize = opts.batchSize ?? 64;
  const baseLr = opts.learningRate ?? 0.005;
  const l2 = opts.l2 ?? 1.5e-4;
  const seed = opts.seed ?? 20261124;

  const trainRng = makeRng(seed);
  const valRng = makeRng(seed ^ 0x9e3779b9);

  const nTrain = samplesPerDigit * C;
  const nVal = valPerDigit * C;
  const trainX = new Float32Array(nTrain * D);
  const trainY = new Uint8Array(nTrain);
  const valX = new Float32Array(nVal * D);
  const valY = new Uint8Array(nVal);

  for (let d = 0; d < C; d++) {
    for (let i = 0; i < samplesPerDigit; i++) {
      const idx = d * samplesPerDigit + i;
      const bmp = renderSyntheticDigitBitmap(d, trainRng, false);
      const feat = normalizeGlyphTo16x16(bmp.data, bmp.w, bmp.h);
      trainX.set(feat, idx * D);
      trainY[idx] = d;
    }
    for (let i = 0; i < valPerDigit; i++) {
      const idx = d * valPerDigit + i;
      const bmp = renderSyntheticDigitBitmap(d, valRng, true);
      const feat = normalizeGlyphTo16x16(bmp.data, bmp.w, bmp.h);
      valX.set(feat, idx * D);
      valY[idx] = d;
    }
  }

  // He initialization
  const initRng = makeRng(seed + 77);
  const w1 = new Float32Array(H * D);
  const b1 = new Float32Array(H);
  const w2 = new Float32Array(C * H);
  const b2 = new Float32Array(C);
  const s1 = Math.sqrt(2 / D);
  const s2 = Math.sqrt(2 / H);
  for (let i = 0; i < w1.length; i++) w1[i] = randGauss(initRng) * s1;
  for (let i = 0; i < w2.length; i++) w2[i] = randGauss(initRng) * s2;

  // Adam state
  const mW1 = new Float32Array(w1.length);
  const vW1 = new Float32Array(w1.length);
  const mB1 = new Float32Array(b1.length);
  const vB1 = new Float32Array(b1.length);
  const mW2 = new Float32Array(w2.length);
  const vW2 = new Float32Array(w2.length);
  const mB2 = new Float32Array(b2.length);
  const vB2 = new Float32Array(b2.length);

  const gW1 = new Float32Array(w1.length);
  const gB1 = new Float32Array(b1.length);
  const gW2 = new Float32Array(w2.length);
  const gB2 = new Float32Array(b2.length);

  const order = new Int32Array(nTrain);
  for (let i = 0; i < nTrain; i++) order[i] = i;

  const hid = new Float32Array(H);
  const logits = new Float32Array(C);
  const probs = new Float32Array(C);
  const dHid = new Float32Array(H);

  let step = 0;
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;

  for (let ep = 0; ep < epochs; ep++) {
    // Fisher-Yates shuffle
    for (let i = nTrain - 1; i > 0; i--) {
      const j = Math.floor(initRng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    const lr = baseLr * (0.15 + 0.85 * 0.5 * (1 + Math.cos((Math.PI * ep) / epochs)));

    for (let start = 0; start < nTrain; start += batchSize) {
      const end = Math.min(nTrain, start + batchSize);
      const bs = end - start;
      gW1.fill(0);
      gB1.fill(0);
      gW2.fill(0);
      gB2.fill(0);

      for (let bi = start; bi < end; bi++) {
        const idx = order[bi];
        const xOff = idx * D;
        const y = trainY[idx];

        for (let j = 0; j < H; j++) {
          let sum = b1[j];
          const wOff = j * D;
          for (let i = 0; i < D; i++) sum += w1[wOff + i] * trainX[xOff + i];
          hid[j] = sum > 0 ? sum : 0;
        }

        let maxL = -1e9;
        for (let k = 0; k < C; k++) {
          let sum = b2[k];
          const wOff = k * H;
          for (let j = 0; j < H; j++) sum += w2[wOff + j] * hid[j];
          logits[k] = sum;
          if (sum > maxL) maxL = sum;
        }

        let sumE = 0;
        for (let k = 0; k < C; k++) {
          const e = Math.exp(logits[k] - maxL);
          probs[k] = e;
          sumE += e;
        }
        const invSum = 1 / (sumE || 1);
        dHid.fill(0);
        for (let k = 0; k < C; k++) {
          const dZ = probs[k] * invSum - (k === y ? 1 : 0);
          gB2[k] += dZ;
          const wOff = k * H;
          for (let j = 0; j < H; j++) {
            gW2[wOff + j] += dZ * hid[j];
            dHid[j] += dZ * w2[wOff + j];
          }
        }

        for (let j = 0; j < H; j++) {
          if (hid[j] <= 0) continue;
          const dj = dHid[j];
          gB1[j] += dj;
          const wOff = j * D;
          for (let i = 0; i < D; i++) {
            const xv = trainX[xOff + i];
            if (xv !== 0) gW1[wOff + i] += dj * xv;
          }
        }
      }

      step++;
      const invBs = 1 / bs;
      const bc1 = 1 - Math.pow(beta1, step);
      const bc2 = 1 - Math.pow(beta2, step);

      const adamUpdate = (
        p: Float32Array,
        g: Float32Array,
        m: Float32Array,
        v: Float32Array,
        decay: number,
      ): void => {
        for (let i = 0; i < p.length; i++) {
          const gi = g[i] * invBs + decay * p[i];
          const mi = beta1 * m[i] + (1 - beta1) * gi;
          const vi = beta2 * v[i] + (1 - beta2) * gi * gi;
          m[i] = mi;
          v[i] = vi;
          p[i] -= (lr * (mi / bc1)) / (Math.sqrt(vi / bc2) + eps);
        }
      };

      adamUpdate(w1, gW1, mW1, vW1, l2);
      adamUpdate(b1, gB1, mB1, vB1, 0);
      adamUpdate(w2, gW2, mW2, vW2, l2);
      adamUpdate(b2, gB2, mB2, vB2, 0);
    }
  }

  const q1 = quantizeInt8Base64(w1);
  const q2 = quantizeInt8Base64(w2);
  const round3 = (a: Float32Array): number[] =>
    Array.from(a, (v) => Math.round(v * 1000) / 1000);

  const model: CompactMlDigitModel = {
    version: `ml-digits-v1.0-h${H}-n${nTrain}`,
    inSize: D,
    hiddenSize: H,
    numClasses: C,
    w1Scale: q1.scale,
    w1Q: q1.qB64,
    b1: round3(b1),
    w2Scale: q2.scale,
    w2Q: q2.qB64,
    b2: round3(b2),
  };

  // Evaluate TRUE quantized model on strictly held-out validation set
  const unpacked = unpackDigitModel(model);
  const correctPer = new Int32Array(C);
  const totalPer = new Int32Array(C);
  let correct = 0;
  for (let i = 0; i < nVal; i++) {
    const feat = valX.subarray(i * D, (i + 1) * D);
    const pred = predictDigitMlp(unpacked, feat);
    const y = valY[i];
    totalPer[y]++;
    if (pred.digit === y) {
      correct++;
      correctPer[y]++;
    }
  }
  const valAccuracy = Math.round((correct / nVal) * 10000) / 10000;
  const perDigitAcc = Array.from(correctPer, (c, d) =>
    Math.round((c / Math.max(1, totalPer[d])) * 1000) / 1000,
  );
  model.meta = {
    trainedAt: new Date().toISOString(),
    trainCount: nTrain,
    valCount: nVal,
    valAccuracy,
    perDigitAcc,
  };

  const jsonBytes = Buffer.byteLength(JSON.stringify(model), 'utf8');
  return {
    model,
    valAccuracy,
    perDigitAcc,
    jsonBytes,
    durationMs: Date.now() - t0,
  };
}
