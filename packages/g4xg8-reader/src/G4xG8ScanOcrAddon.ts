// =============================================================================
// G4xG8ScanOcrAddon — Vision + Tesseract SIMD WASM OCR Layer
// Appended onto G4xG8FastNativeV3 shared core by scripts/build-osts.mjs
// to compile dist/G4xG8ScanOcrV3.osts from one single source of truth.
// =============================================================================
interface GrayImage {
width: number;
height: number;
dpi: number;
data: Uint8Array;
colorInk?: Uint8Array;
}
interface BitImage {
width: number;
height: number;
dpi: number;
data: Uint8Array;
colorInk?: Uint8Array;
}
interface GridLineH {
y: number;
x0: number;
x1: number;
}
interface GridLineV {
x: number;
y0: number;
y1: number;
}
interface GridRemovalResult {
bit: BitImage;
removedH: number;
removedV: number;
hLines: GridLineH[];
vLines: GridLineV[];
}
interface CompactMlDigitModel {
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
interface UnpackedDigitModel {
inSize: number;
hiddenSize: number;
numClasses: number;
w1: Float32Array;
b1: Float32Array;
w2: Float32Array;
b2: Float32Array;
}
interface CropBox {
x0: number;
y0: number;
x1: number;
y1: number;
w: number;
h: number;
ink: number;
turned: number;
boxStr: string;
compId?: number;
compLabels?: Int32Array;
compW?: number;
compH?: number;
}
const WT_CODES = "00110101 000111 0111 1000 1011 1100 1110 1111 10011 10100 00111 01000 001000 000011 110100 110101 101010 101011 0100111 0001100 0001000 0010111 0000011 0000100 0101000 0101011 0010011 0100100 0011000 00000010 00000011 00011010 00011011 00010010 00010011 00010100 00010101 00010110 00010111 00101000 00101001 00101010 00101011 00101100 00101101 00000100 00000101 00001010 00001011 01010010 01010011 01010100 01010101 00100100 00100101 01011000 01011001 01011010 01011011 01001010 01001011 00110010 00110011 00110100".split(" ");
const WM_CODES = "11011 10010 010111 0110111 00110110 00110111 01100100 01100101 01101000 01100111 011001100 011001101 011010010 011010011 011010100 011010101 011010110 011010111 011011000 011011001 011011010 011011011 010011000 010011001 010011010 011000 010011011".split(" ");
const BT_CODES = "0000110111 010 11 10 011 0011 0010 00011 000101 000100 0000100 0000101 0000111 00000100 00000111 000011000 0000010111 0000011000 0000001000 00001100111 00001101000 00001101100 00000110111 00000101000 00000010111 00000011000 000011001010 000011001011 000011001100 000011001101 000001101000 000001101001 000001101010 000001101011 000011010010 000011010011 000011010100 000011010101 000011010110 000011010111 000001101100 000001101101 000011011010 000011011011 000001010100 000001010101 000001010110 000001010111 000001100100 000001100101 000001010010 000001010011 000000100100 000000110111 000000111000 000000100111 000000101000 000001011000 000001011001 000000101011 000000101100 000001011010 000001100110 000001100111".split(" ");
const BM_CODES = "0000001111 000011001000 000011001001 000001011011 000000110011 000000110100 000000110101 0000001101100 0000001101101 0000001001010 0000001001011 0000001001100 0000001001101 0000001110010 0000001110011 0000001110100 0000001110101 0000001110110 0000001110111 0000001010010 0000001010011 0000001010100 0000001010101 0000001011010 0000001011011 0000001100100 0000001100101".split(" ");
const XM_CODES = "00000001000 00000001100 00000001101 000000010010 000000010011 000000010100 000000010101 000000010110 000000010111 000000011100 000000011101 000000011110 000000011111".split(" ");
function buildCcittLut(term: string[], make: string[]): Int32Array {
const lut = new Int32Array(8192);
const insert = (bits: string, val: number): void => {
const len = bits.length;
const base = parseInt(bits, 2) << (13 - len);
const fill = 1 << (13 - len);
const entry = (val << 4) | len;
for (let s = 0; s < fill; s++) lut[base | s] = entry;
};
for (let i = 0; i < term.length; i++) insert(term[i], i);
for (let i = 0; i < make.length; i++) insert(make[i], (i + 1) * 64);
for (let i = 0; i < XM_CODES.length; i++) insert(XM_CODES[i], 1792 + i * 64);
return lut;
}
let WHITE_LUT: Int32Array | null = null;
let BLACK_LUT: Int32Array | null = null;
const MODE_LUT = /* @__PURE__ */ (() => {
const lut = new Uint8Array(128);
const set = (bits: string, code: number): void => {
const base = parseInt(bits, 2) << (7 - bits.length);
const fill = 1 << (7 - bits.length);
const enc = ((code + 10) << 3) | bits.length; // high 5 bits = (mode+10), low 3 = len
for (let s = 0; s < fill; s++) lut[base | s] = enc;
};
set("1", 0);      // V0
set("011", 1);    // VR1
set("010", -1);   // VL1
set("001", 8);    // Horizontal
set("0001", 9);   // Pass
set("000011", 2); // VR2
set("000010", -2);// VL2
set("0000011", 3);// VR3
set("0000010", -3);// VL3
return lut;
})();
function decodeCcittFax(
data: Uint8Array,
cols: number,
rows: number,
k: number,
byteAlign: boolean,
blackIs1: boolean,
): Uint8Array {
if (!WHITE_LUT || !BLACK_LUT) {
WHITE_LUT = buildCcittLut(WT_CODES, WM_CODES);
BLACK_LUT = buildCcittLut(BT_CODES, BM_CODES);
}
const wLut = WHITE_LUT;
const bLut = BLACK_LUT;
const nbits = data.length * 8;
let pos = 0;
const peekN = (n: number): number => {
let v = 0;
const end = Math.min(nbits, pos + n);
let i = pos;
while (i + 8 <= end && (i & 7) === 0) {
v = (v << 8) | data[i >> 3];
i += 8;
}
while (i < end) {
v = (v << 1) | ((data[i >> 3] >> (7 - (i & 7))) & 1);
i++;
}
const rem = pos + n - end;
if (rem > 0) v <<= rem;
return v;
};
const readRun = (isWhite: boolean): number => {
const lut = isWhite ? wLut : bLut;
let total = 0;
for (;;) {
const e = lut[peekN(13)];
const len = e & 15;
if (len === 0 || pos + len > nbits) return -1;
pos += len;
const val = e >>> 4;
total += val;
if (val < 64) return total;
}
};
const px = new Uint8Array(cols * rows);
let ref = [cols, cols];
for (let y = 0; y < rows; y++) {
if (byteAlign && (pos & 7) !== 0) pos += 8 - (pos & 7);
if (pos + 12 <= nbits && peekN(12) === 1) {
if (k < 0) break;
pos += 12;
}
if (pos >= nbits) break;
let twoD = k < 0;
if (k > 0) {
twoD = ((data[pos >> 3] >> (7 - (pos & 7))) & 1) === 0;
pos++;
}
const rowBase = y * cols;
const cur: number[] = [];
let a0 = 0;
let color = 0; // 0=white run, 1=black run
let isStart = true;
if (!twoD) {
while (a0 < cols) {
const r = readRun(color === 0);
if (r < 0) break;
const a1 = Math.min(cols, a0 + r);
if (color === 1 && a1 > a0) px.fill(1, rowBase + a0, rowBase + a1);
cur.push(a1);
a0 = a1;
color ^= 1;
}
} else {
let ri = 0;
while (a0 < cols) {
while (ri > 0 && ref[ri - 1] > a0) ri--;
while (ri < ref.length) {
const e = ref[ri];
if ((isStart ? e >= a0 : e > a0) && (ri & 1) === color) break;
ri++;
}
const b1 = ri < ref.length ? ref[ri] : cols;
const b2 = ri + 1 < ref.length ? ref[ri + 1] : cols;
const me = MODE_LUT[peekN(7)];
const mLen = me & 7;
if (mLen === 0 || pos + mLen > nbits) break;
pos += mLen;
const mode = (me >> 3) - 10;
if (mode === 9) {
if (color === 1 && b2 > a0) px.fill(1, rowBase + a0, rowBase + b2);
a0 = b2;
isStart = false;
} else if (mode === 8) {
const r1 = readRun(color === 0);
const r2 = readRun((color ^ 1) === 0);
if (r1 < 0 || r2 < 0) break;
const a1 = Math.min(cols, a0 + r1);
const a2 = Math.min(cols, a1 + r2);
if (color === 1) {
if (a1 > a0) px.fill(1, rowBase + a0, rowBase + a1);
} else if (a2 > a1) {
px.fill(1, rowBase + a1, rowBase + a2);
}
cur.push(a1, a2);
a0 = a2;
isStart = false;
} else {
const a1 = Math.max(a0, Math.min(cols, b1 + mode));
if (color === 1 && a1 > a0) px.fill(1, rowBase + a0, rowBase + a1);
cur.push(a1);
a0 = a1;
color ^= 1;
isStart = false;
}
}
}
cur.push(cols);
ref = cur;
}
if (blackIs1) {
}
return px;
}
function decodePieceToInkBits(p: RasterPiece): { bits: Uint8Array; w: number; h: number } | null {
const w = p.width;
const h = p.height;
if (w <= 0 || h <= 0) return null;
if (p.filter === "CCITTFaxDecode" || p.filter === "CCF") {
const k = typeof p.parms.K === "number" ? p.parms.K : 0;
const cols = typeof p.parms.Columns === "number" && p.parms.Columns > 0 ? p.parms.Columns : w;
const rows = typeof p.parms.Rows === "number" && p.parms.Rows > 0 ? p.parms.Rows : h;
const align = p.parms.EncodedByteAlign === true;
const black1 = p.parms.BlackIs1 === true;
const px = decodeCcittFax(p.rawStream, cols, rows, k, align, black1);
const inv = black1 !== p.decodeInvert;
if (inv) {
for (let i = 0; i < px.length; i++) px[i] ^= 1;
}
return { bits: px, w: cols, h: rows };
}
if (p.filter === "" && p.bpc === 1) {
const rowBytes = (w + 7) >> 3;
if (p.rawStream.length < rowBytes * h) return null;
const out = new Uint8Array(w * h);
let inv = !p.decodeInvert;
if (!p.isMask && p.colorSpace === "Indexed" && p.palette && p.paletteComps > 0) {
const bc = p.paletteComps;
const lumOf = (idx: number): number => {
const o = idx * bc;
if (bc === 1) return p.palette![o] ?? 0;
if (bc === 3) return ((p.palette![o] ?? 0) * 299 + (p.palette![o + 1] ?? 0) * 587 + (p.palette![o + 2] ?? 0) * 114) / 1000;
return 255 - Math.min(255, ((p.palette![o] ?? 0) * 299 + (p.palette![o + 1] ?? 0) * 587 + (p.palette![o + 2] ?? 0) * 114) / 1000 + (p.palette![o + 3] ?? 0));
};
if (p.palette.length >= bc * 2 && lumOf(1) < lumOf(0)) inv = p.decodeInvert;
}
for (let y = 0; y < h; y++) {
const rb = y * rowBytes;
const ob = y * w;
for (let x = 0; x < w; x++) {
let bit = (p.rawStream[rb + (x >> 3)] >> (7 - (x & 7))) & 1;
if (inv) bit ^= 1;
out[ob + x] = bit;
}
}
return { bits: out, w, h };
}
return null;
}
function stitchMrcPageToBit(page: PageModel, dpi = 300): BitImage | null {
const masks = page.rasterPieces.filter((p) => {
if (!p.isMask && p.bpc !== 1) return false;
const [r, g, b] = p.fillRgb;
const maxC = Math.max(r, g, b);
const minC = Math.min(r, g, b);
const lum = 0.299 * r + 0.587 * g + 0.114 * b;
const chroma = maxC - minC;
if (lum > 0.6 || chroma > 0.25) return false;
return p.filter === "CCITTFaxDecode" || p.filter === "CCF" || p.filter === "";
});
if (masks.length === 0) return null;
const scale = dpi / 72;
const box = page.cropBox ?? [0, 0, page.width, page.height];
const pw = Math.max(1, box[2] - box[0]);
const ph = Math.max(1, box[3] - box[1]);
const W = Math.max(1, Math.round(pw * scale));
const H = Math.max(1, Math.round(ph * scale));
const canvas = new Uint8Array(W * H);
let painted = 0;
for (const m of masks) {
const [a, b, c, d, e, f] = m.ctm;
if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || Math.abs(a) < 1e-4 || Math.abs(d) < 1e-4) continue;
const dec = decodePieceToInkBits(m);
if (!dec) continue;
const xMin = Math.min(e, e + a);
const xMax = Math.max(e, e + a);
const yMin = Math.min(f, f + d);
const yMax = Math.max(f, f + d);
const X0 = Math.round((xMin - box[0]) * scale);
const X1 = Math.round((xMax - box[0]) * scale);
const Yt = Math.round((box[3] - yMax) * scale);
const Yb = Math.round((box[3] - yMin) * scale);
const dw = X1 - X0;
const dh = Yb - Yt;
if (dw < 1 || dh < 1) continue;
const flipX = a < 0;
const flipY = d < 0;
const dyStart = Math.max(0, -Yt);
const dyEnd = Math.min(dh, H - Yt);
const dxStart = Math.max(0, -X0);
const dxEnd = Math.min(dw, W - X0);
const xLen = dxEnd - dxStart;
if (xLen <= 0 || dyEnd <= dyStart) continue;
if (!flipX && !flipY && dw === dec.w && dh === dec.h) {
const bits = dec.bits;
for (let dy = dyStart; dy < dyEnd; dy++) {
const srcRow = dy * dec.w + dxStart;
const dstRow = (Yt + dy) * W + X0 + dxStart;
for (let k = 0; k < xLen; k++) {
if (bits[srcRow + k] === 1) {
if (canvas[dstRow + k] === 0) painted++;
canvas[dstRow + k] = 1;
}
}
}
continue;
}
const xMap = new Int32Array(xLen);
for (let k = 0; k < xLen; k++) {
const fx = flipX ? 1 - (dxStart + k + 0.5) / dw : (dxStart + k + 0.5) / dw;
xMap[k] = Math.max(0, Math.min(dec.w - 1, Math.floor(fx * dec.w)));
}
for (let dy = dyStart; dy < dyEnd; dy++) {
const fy = flipY ? 1 - (dy + 0.5) / dh : (dy + 0.5) / dh;
const sy = Math.max(0, Math.min(dec.h - 1, Math.floor(fy * dec.h)));
const srcRow = sy * dec.w;
const dstRow = (Yt + dy) * W + X0 + dxStart;
for (let k = 0; k < xLen; k++) {
if (dec.bits[srcRow + xMap[k]] === 1) {
if (canvas[dstRow + k] === 0) painted++;
canvas[dstRow + k] = 1;
}
}
}
}
return painted >= 20 ? { width: W, height: H, dpi, data: canvas } : null;
}
function detectFileFormat(b: Uint8Array): "pdf" | "png" | "jpeg" | "unknown" {
if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
const lim = Math.min(1024, b.length - 5);
for (let i = 0; i <= lim; i++) {
if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46 && b[i + 4] === 0x2d) {
return "pdf";
}
}
return "unknown";
}
function isColorPenRgb(r: number, g: number, b: number): boolean {
const lum = (r * 299 + g * 587 + b * 114) / 1000;
if (lum > 218) return false;
// Blue / royal / navy ballpoint & gel pen (rejecting neutral gray & warm yellow paper)
if (b - r >= 22 && b >= g - 12 && (lum < 194 || b - r >= 34)) return true;
if (b - r >= 16 && b > g && lum < 152) return true;
// Red / burgundy pen (avoiding warm indoor paper where G tracks R closely)
if (r - g >= 34 && r - b >= 38 && lum < 195) return true;
// Dark green pen
if (g - r >= 28 && g - b >= 24 && lum < 180) return true;
// Purple / violet pen
if (r - g >= 24 && b - g >= 28 && lum < 185) return true;
return false;
}
function isColorPenYCbCr(y: number, cb: number, cr: number): boolean {
if (y > 218) return false;
if (cb >= 116 && cb <= 140 && cr >= 116 && cr <= 140) return false;
const dCb = cb - 128;
const dCr = cr - 128;
const r = Math.max(0, Math.min(255, y + 1.402 * dCr));
const g = Math.max(0, Math.min(255, y - 0.344136 * dCb - 0.714136 * dCr));
const b = Math.max(0, Math.min(255, y + 1.772 * dCb));
return isColorPenRgb(r, g, b);
}
function rotatePlane(src: Uint8Array, w: number, h: number, o: number): { nw: number; nh: number; out: Uint8Array } {
const swap = o >= 5;
const nw = swap ? h : w;
const nh = swap ? w : h;
const out = new Uint8Array(nw * nh);
for (let y = 0; y < h; y++) {
for (let x = 0; x < w; x++) {
let dx = x;
let dy = y;
if (o === 2) { dx = w - 1 - x; }
else if (o === 3) { dx = w - 1 - x; dy = h - 1 - y; }
else if (o === 4) { dy = h - 1 - y; }
else if (o === 5) { dx = y; dy = x; }
else if (o === 6) { dx = h - 1 - y; dy = x; }
else if (o === 7) { dx = h - 1 - y; dy = w - 1 - x; }
else if (o === 8) { dx = y; dy = w - 1 - x; }
out[dy * nw + dx] = src[y * w + x];
}
}
return { nw, nh, out };
}
function rotateGray(g: GrayImage, exifOrientOrDeg: number): GrayImage {
let o = exifOrientOrDeg;
if (o === 90) o = 6;
else if (o === 180) o = 3;
else if (o === 270) o = 8;
if (o <= 1 || o > 8) return g;
const p = rotatePlane(g.data, g.width, g.height, o);
const cInk = g.colorInk ? rotatePlane(g.colorInk, g.width, g.height, o).out : undefined;
return { width: p.nw, height: p.nh, dpi: g.dpi, data: p.out, colorInk: cInk };
}
function rotateBit(b: BitImage, deg: number): BitImage {
const norm = ((deg % 360) + 360) % 360;
if (norm === 0) return b;
const rotG = rotateGray({ width: b.width, height: b.height, dpi: b.dpi, data: b.data, colorInk: b.colorInk }, norm);
return { width: rotG.width, height: rotG.height, dpi: b.dpi, data: rotG.data, colorInk: rotG.colorInk };
}
function u32BE(b: Uint8Array, p: number): number {
return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
}
function decodePngToGray(src: Uint8Array): GrayImage {
if (src.length < 33 || src[0] !== 0x89 || src[1] !== 0x50 || src[2] !== 0x4e || src[3] !== 0x47) {
throw new Error("not_png");
}
let pos = 8;
let w = 0, h = 0, bpc = 8, ctype = 0, interlace = 0;
let dpi = 200;
let plte: Uint8Array | null = null;
let trns: Uint8Array | null = null;
const idats: Uint8Array[] = [];
let totalIdat = 0;
while (pos + 12 <= src.length) {
const len = u32BE(src, pos);
const type = String.fromCharCode(src[pos + 4], src[pos + 5], src[pos + 6], src[pos + 7]);
const dataStart = pos + 8;
const dataEnd = Math.min(src.length, dataStart + len);
if (type === "IHDR" && len >= 13) {
w = u32BE(src, dataStart);
h = u32BE(src, dataStart + 4);
bpc = src[dataStart + 8];
ctype = src[dataStart + 9];
interlace = src[dataStart + 12];
} else if (type === "PLTE") {
plte = src.subarray(dataStart, dataEnd);
} else if (type === "tRNS") {
trns = src.subarray(dataStart, dataEnd);
} else if (type === "pHYs" && len >= 9 && src[dataStart + 8] === 1) {
const ppm = u32BE(src, dataStart);
if (ppm > 1000 && ppm < 50000) dpi = Math.round(ppm * 0.0254);
} else if (type === "IDAT") {
const chunk = src.subarray(dataStart, dataEnd);
idats.push(chunk);
totalIdat += chunk.length;
} else if (type === "IEND") {
break;
}
pos = dataStart + len + 4;
}
if (w <= 0 || h <= 0 || idats.length === 0) throw new Error("bad_png");
if (interlace !== 0) throw new Error("png_interlaced_unsupported");
const comps = ctype === 0 ? 1 : ctype === 2 ? 3 : ctype === 3 ? 1 : ctype === 4 ? 2 : ctype === 6 ? 4 : 0;
if (comps === 0) throw new Error("bad_png_ctype");
const joined = new Uint8Array(totalIdat);
let off = 0;
for (const c of idats) { joined.set(c, off); off += c.length; }
const rowBytes = Math.floor((w * comps * bpc + 7) / 8);
const inflated = inflateZlib(joined, (rowBytes + 1) * h);
const raw = unfilterPredictor(inflated, w, comps, bpc, 15);
const gray = new Uint8Array(w * h);
const hasColor = ctype === 2 || ctype === 6 || (ctype === 3 && plte !== null);
const colorInk = hasColor ? new Uint8Array(w * h) : undefined;
let colorHits = 0;
for (let y = 0; y < h; y++) {
const rb = y * rowBytes;
const ob = y * w;
for (let x = 0; x < w; x++) {
if (bpc < 8 && (ctype === 0 || ctype === 3)) {
const ppb = 8 / bpc;
const mask = (1 << bpc) - 1;
const idxByte = raw[rb + Math.floor(x / ppb)];
const shift = 8 - bpc * ((x % ppb) + 1);
const s = (idxByte >> shift) & mask;
if (ctype === 3 && plte) {
const p3 = s * 3;
const r = p3 + 2 < plte.length ? plte[p3] : 0;
const gg = p3 + 2 < plte.length ? plte[p3 + 1] : 0;
const b = p3 + 2 < plte.length ? plte[p3 + 2] : 0;
const lum = Math.round((r * 299 + gg * 587 + b * 114) / 1000);
const alpha = trns && s < trns.length ? trns[s] : 255;
gray[ob + x] = alpha === 255 ? lum : Math.round((lum * alpha + 255 * (255 - alpha)) / 255);
if (colorInk && alpha >= 128 && isColorPenRgb(r, gg, b)) { colorInk[ob + x] = 1; colorHits++; }
} else {
gray[ob + x] = Math.round((s * 255) / mask);
}
} else if (bpc === 8) {
const p = rb + x * comps;
if (ctype === 0) {
gray[ob + x] = raw[p];
} else if (ctype === 3 && plte) {
const s = raw[p];
const p3 = s * 3;
const r = p3 + 2 < plte.length ? plte[p3] : 0;
const gg = p3 + 2 < plte.length ? plte[p3 + 1] : 0;
const b = p3 + 2 < plte.length ? plte[p3 + 2] : 0;
const lum = Math.round((r * 299 + gg * 587 + b * 114) / 1000);
const alpha = trns && s < trns.length ? trns[s] : 255;
gray[ob + x] = alpha === 255 ? lum : Math.round((lum * alpha + 255 * (255 - alpha)) / 255);
if (colorInk && alpha >= 128 && isColorPenRgb(r, gg, b)) { colorInk[ob + x] = 1; colorHits++; }
} else if (ctype === 4) {
const a = raw[p + 1];
gray[ob + x] = a === 255 ? raw[p] : Math.round((raw[p] * a + 255 * (255 - a)) / 255);
} else {
const r = raw[p], gg = raw[p + 1], b = raw[p + 2];
const lum = (r * 299 + gg * 587 + b * 114) / 1000;
const a = ctype === 6 ? raw[p + 3] : 255;
gray[ob + x] = a === 255 ? Math.round(lum) : Math.round((lum * a + 255 * (255 - a)) / 255);
if (colorInk && a >= 128 && isColorPenRgb(r, gg, b)) { colorInk[ob + x] = 1; colorHits++; }
}
} else if (bpc === 16) {
const p = rb + x * comps * 2;
if (ctype === 0) gray[ob + x] = raw[p];
else if (ctype === 4) {
const a = raw[p + 2];
gray[ob + x] = Math.round((raw[p] * a + 255 * (255 - a)) / 255);
} else {
const r = raw[p], gg = raw[p + 2], b = raw[p + 4];
const lum = (r * 299 + gg * 587 + b * 114) / 1000;
const a = ctype === 6 ? raw[p + 6] : 255;
gray[ob + x] = a === 255 ? Math.round(lum) : Math.round((lum * a + 255 * (255 - a)) / 255);
if (colorInk && a >= 128 && isColorPenRgb(r, gg, b)) { colorInk[ob + x] = 1; colorHits++; }
}
}
}
}
const keepColor = colorInk && colorHits >= 20 && colorHits < w * h * 0.45 ? colorInk : undefined;
return { width: w, height: h, dpi, data: gray, colorInk: keepColor };
}
const ZIGZAG = new Uint8Array([
0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]);
interface JpegHuff {
minCode: Int32Array;
maxCode: Int32Array;
valPtr: Int32Array;
values: Uint8Array;
}
function buildJpegHuff(bits: Uint8Array, vals: Uint8Array): JpegHuff {
const minCode = new Int32Array(17);
const maxCode = new Int32Array(17).fill(-1);
const valPtr = new Int32Array(17);
let code = 0;
let k = 0;
for (let len = 1; len <= 16; len++) {
const cnt = bits[len - 1];
if (cnt > 0) {
minCode[len] = code;
valPtr[len] = k;
maxCode[len] = code + cnt - 1;
code += cnt;
k += cnt;
}
code <<= 1;
}
return { minCode, maxCode, valPtr, values: vals };
}
function parseExifMeta(seg: Uint8Array): { orient: number; dpi: number } {
let orient = 1;
let dpi = 0;
if (seg.length < 14 || seg[0] !== 0x45 || seg[1] !== 0x78 || seg[2] !== 0x69 || seg[3] !== 0x66) {
return { orient, dpi };
}
const tiff = 6;
const le = seg[tiff] === 0x49 && seg[tiff + 1] === 0x49;
const r16 = (p: number): number => (le ? seg[p] | (seg[p + 1] << 8) : (seg[p] << 8) | seg[p + 1]);
const r32 = (p: number): number =>
le
? (seg[p] | (seg[p + 1] << 8) | (seg[p + 2] << 16) | (seg[p + 3] << 24)) >>> 0
: ((seg[p] << 24) | (seg[p + 1] << 16) | (seg[p + 2] << 8) | seg[p + 3]) >>> 0;
if (tiff + 8 > seg.length) return { orient, dpi };
const ifd0 = tiff + r32(tiff + 4);
if (ifd0 + 2 > seg.length) return { orient, dpi };
const count = r16(ifd0);
for (let i = 0; i < count; i++) {
const e = ifd0 + 2 + i * 12;
if (e + 12 > seg.length) break;
const tag = r16(e);
if (tag === 0x0112) {
const v = r16(e + 8);
if (v >= 1 && v <= 8) orient = v;
} else if (tag === 0x011a) {
const off = tiff + r32(e + 8);
if (off + 8 <= seg.length) {
const val = Math.round(r32(off) / (r32(off + 4) || 1));
if (val >= 72 && val <= 1200) dpi = val;
}
}
}
return { orient, dpi };
}
function idct8x8ToY(block: Int32Array, qTab: Uint16Array, yData: Uint8Array, bx: number, by: number, w: number, h: number): void {
const ws = new Float64Array(64);
const c1 = 0.98078528, c2 = 0.92387953, c3 = 0.83146961, c5 = 0.55557023, c6 = 0.38268343, c7 = 0.19509032;
for (let i = 0; i < 8; i++) {
const r = i * 8;
const s0 = block[r] * qTab[r];
const s1 = block[r + 1] * qTab[r + 1];
const s2 = block[r + 2] * qTab[r + 2];
const s3 = block[r + 3] * qTab[r + 3];
const s4 = block[r + 4] * qTab[r + 4];
const s5 = block[r + 5] * qTab[r + 5];
const s6 = block[r + 6] * qTab[r + 6];
const s7 = block[r + 7] * qTab[r + 7];
if ((s1 | s2 | s3 | s4 | s5 | s6 | s7) === 0) {
const dc = s0 * 0.35355339;
ws[r] = ws[r + 1] = ws[r + 2] = ws[r + 3] = ws[r + 4] = ws[r + 5] = ws[r + 6] = ws[r + 7] = dc;
continue;
}
const x0 = s0 * 0.35355339;
const x4 = s4 * 0.35355339;
const a0 = x0 + x4 + s2 * c2 * 0.5 + s6 * c6 * 0.5;
const a1 = x0 - x4 + s2 * c6 * 0.5 - s6 * c2 * 0.5;
const a2 = x0 - x4 - s2 * c6 * 0.5 + s6 * c2 * 0.5;
const a3 = x0 + x4 - s2 * c2 * 0.5 - s6 * c6 * 0.5;
const b0 = (s1 * c1 + s3 * c3 + s5 * c5 + s7 * c7) * 0.5;
const b1 = (s1 * c3 - s3 * c7 - s5 * c1 - s7 * c5) * 0.5;
const b2 = (s1 * c5 - s3 * c1 + s5 * c7 + s7 * c3) * 0.5;
const b3 = (s1 * c7 - s3 * c5 + s5 * c3 - s7 * c1) * 0.5;
ws[r] = a0 + b0;
ws[r + 7] = a0 - b0;
ws[r + 1] = a1 + b1;
ws[r + 6] = a1 - b1;
ws[r + 2] = a2 + b2;
ws[r + 5] = a2 - b2;
ws[r + 3] = a3 + b3;
ws[r + 4] = a3 - b3;
}
const maxRow = Math.min(8, h - by * 8);
const maxCol = Math.min(8, w - bx * 8);
if (maxRow <= 0 || maxCol <= 0) return;
for (let c = 0; c < maxCol; c++) {
const s0 = ws[c], s1 = ws[8 + c], s2 = ws[16 + c], s3 = ws[24 + c];
const s4 = ws[32 + c], s5 = ws[40 + c], s6 = ws[48 + c], s7 = ws[56 + c];
const x0 = s0 * 0.35355339;
const x4 = s4 * 0.35355339;
const a0 = x0 + x4 + s2 * c2 * 0.5 + s6 * c6 * 0.5;
const a1 = x0 - x4 + s2 * c6 * 0.5 - s6 * c2 * 0.5;
const a2 = x0 - x4 - s2 * c6 * 0.5 + s6 * c2 * 0.5;
const a3 = x0 + x4 - s2 * c2 * 0.5 - s6 * c6 * 0.5;
const b0 = (s1 * c1 + s3 * c3 + s5 * c5 + s7 * c7) * 0.5;
const b1 = (s1 * c3 - s3 * c7 - s5 * c1 - s7 * c5) * 0.5;
const b2 = (s1 * c5 - s3 * c1 + s5 * c7 + s7 * c3) * 0.5;
const b3 = (s1 * c7 - s3 * c5 + s5 * c3 - s7 * c1) * 0.5;
const vals = [a0 + b0, a1 + b1, a2 + b2, a3 + b3, a3 - b3, a2 - b2, a1 - b1, a0 - b0];
const gx = bx * 8 + c;
const gy0 = by * 8;
for (let r = 0; r < maxRow; r++) {
const n = Math.round(vals[r] + 128);
yData[(gy0 + r) * w + gx] = n < 0 ? 0 : n > 255 ? 255 : n;
}
}
}
function decodeJpegToGray(src: Uint8Array): GrayImage {
if (src.length < 4 || src[0] !== 0xff || src[1] !== 0xd8) throw new Error("not_jpeg");
let pos = 2;
let width = 0;
let height = 0;
let progressive = false;
let dpi = 200;
let orient = 1;
let restartInterval = 0;
const qTables: Uint16Array[] = [new Uint16Array(64), new Uint16Array(64), new Uint16Array(64), new Uint16Array(64)];
const hDc: (JpegHuff | null)[] = [null, null, null, null];
const hAc: (JpegHuff | null)[] = [null, null, null, null];
interface CompSpec {
id: number; h: number; v: number; qId: number; dcId: number; acId: number;
blocks: Int32Array[] | null; hBlocks: number; vBlocks: number; pred: number;
plane: Uint8Array | null; planeW: number; planeH: number;
}
const comps: CompSpec[] = [];
let maxH = 1, maxV = 1;
let yOut: Uint8Array | null = null;
let wantChroma = false;
while (pos + 1 < src.length) {
if (src[pos] !== 0xff) { pos++; continue; }
while (pos < src.length && src[pos] === 0xff) pos++;
if (pos >= src.length) break;
const marker = src[pos++];
if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xd8) continue;
if (marker === 0xd9) break;
if (pos + 2 > src.length) break;
const segLen = ((src[pos] << 8) | src[pos + 1]) - 2;
const segStart = pos + 2;
const segEnd = Math.min(src.length, segStart + Math.max(0, segLen));
if (marker === 0xe0 && segLen >= 12 && src[segStart] === 0x4a && src[segStart + 1] === 0x46) {
const units = src[segStart + 7];
const xr = (src[segStart + 8] << 8) | src[segStart + 9];
if (units === 1 && xr >= 72) dpi = xr;
else if (units === 2 && xr >= 28) dpi = Math.round(xr * 2.54);
} else if (marker === 0xe1) {
const ex = parseExifMeta(src.subarray(segStart, segEnd));
orient = ex.orient;
if (ex.dpi > 0) dpi = ex.dpi;
} else if (marker === 0xdb) {
let p = segStart;
while (p < segEnd) {
const info = src[p++];
const prec = info >> 4;
const id = info & 3;
const qt = qTables[id];
for (let k = 0; k < 64 && p < segEnd; k++) {
qt[ZIGZAG[k]] = prec ? ((src[p++] << 8) | src[p++]) : src[p++];
}
}
} else if (marker === 0xc4) {
let p = segStart;
while (p + 17 <= segEnd) {
const info = src[p++];
const tc = info >> 4;
const th = info & 3;
const bits = src.subarray(p, p + 16);
p += 16;
let tot = 0;
for (let i = 0; i < 16; i++) tot += bits[i];
const vals = src.subarray(p, Math.min(segEnd, p + tot));
p += tot;
const tbl = buildJpegHuff(bits, vals);
if (tc === 0) hDc[th] = tbl;
else hAc[th] = tbl;
}
} else if (marker === 0xc0 || marker === 0xc2) {
progressive = marker === 0xc2;
height = (src[segStart + 1] << 8) | src[segStart + 2];
width = (src[segStart + 3] << 8) | src[segStart + 4];
const nc = src[segStart + 5];
comps.length = 0;
maxH = 1; maxV = 1;
for (let i = 0; i < nc; i++) {
const p = segStart + 6 + i * 3;
const sf = src[p + 1];
const h = sf >> 4;
const v = sf & 15;
if (h > maxH) maxH = h;
if (v > maxV) maxV = v;
comps.push({ id: src[p], h, v, qId: src[p + 2] & 3, dcId: 0, acId: 0, blocks: null, hBlocks: 0, vBlocks: 0, pred: 0, plane: null, planeW: 0, planeH: 0 });
}
wantChroma = nc >= 3 && width * height <= 28_000_000;
} else if (marker === 0xdd && segLen >= 2) {
restartInterval = (src[segStart] << 8) | src[segStart + 1];
} else if (marker === 0xda) {
const ns = src[segStart];
const scanComps: CompSpec[] = [];
for (let i = 0; i < ns; i++) {
const p = segStart + 1 + i * 2;
const cid = src[p];
const tbl = src[p + 1];
const c = comps.find((x) => x.id === cid);
if (c) {
c.dcId = (tbl >> 4) & 3;
c.acId = tbl & 3;
scanComps.push(c);
}
}
const ss = src[segStart + 1 + ns * 2];
const se = src[segStart + 2 + ns * 2];
const ahAl = src[segStart + 3 + ns * 2];
const ah = ahAl >> 4;
const al = ahAl & 15;
const mcuCols = Math.ceil(width / (maxH * 8));
const mcuRows = Math.ceil(height / (maxV * 8));
if (!yOut) yOut = new Uint8Array(width * height);
for (let ci = 0; ci < comps.length; ci++) {
const c = comps[ci];
const keepComp = ci === 0 || (wantChroma && (ci === 1 || ci === 2));
if (c.hBlocks === 0) {
c.hBlocks = mcuCols * c.h;
c.vBlocks = mcuRows * c.v;
if (keepComp) {
c.planeW = ci === 0 ? width : Math.max(1, Math.ceil((width * c.h) / maxH));
c.planeH = ci === 0 ? height : Math.max(1, Math.ceil((height * c.v) / maxV));
c.plane = ci === 0 ? yOut : new Uint8Array(c.planeW * c.planeH);
if (progressive) {
c.blocks = Array.from({ length: c.hBlocks * c.vBlocks }, () => new Int32Array(64));
}
}
}
}
let sp = segEnd;
let bitBuf = 0;
let bitCnt = 0;
let hitMarker = false;
let eobRun = 0;
const nextByte = (): number => {
if (hitMarker || sp >= src.length) return 0;
const b = src[sp++];
if (b === 0xff) {
const nxt = src[sp];
if (nxt === 0x00) { sp++; return 0xff; }
sp--;
hitMarker = true;
return 0;
}
return b;
};
const readBit = (): number => {
if (bitCnt === 0) { bitBuf = nextByte(); bitCnt = 8; }
bitCnt--;
return (bitBuf >> bitCnt) & 1;
};
const readBits = (n: number): number => {
let v = 0;
for (let i = 0; i < n; i++) v = (v << 1) | readBit();
return v;
};
const extend = (v: number, n: number): number => {
if (n === 0) return 0;
return v < (1 << (n - 1)) ? v + ((-1 << n) + 1) : v;
};
const decodeSym = (t: JpegHuff | null): number => {
if (!t) return 0;
let code = 0;
for (let len = 1; len <= 16; len++) {
code = (code << 1) | readBit();
if (t.maxCode[len] >= 0 && code <= t.maxCode[len]) {
return t.values[t.valPtr[len] + (code - t.minCode[len])];
}
}
return 0;
};
const handleRestart = (): void => {
bitBuf = 0;
bitCnt = 0;
hitMarker = false;
eobRun = 0;
for (const c of scanComps) c.pred = 0;
if (sp + 1 < src.length && src[sp] === 0xff && src[sp + 1] >= 0xd0 && src[sp + 1] <= 0xd7) {
sp += 2;
}
};
const tmpBlk = new Int32Array(64);
if (!progressive) {
let mcusDone = 0;
for (let my = 0; my < mcuRows && !hitMarker; my++) {
for (let mx = 0; mx < mcuCols && !hitMarker; mx++) {
if (restartInterval > 0 && mcusDone > 0 && mcusDone % restartInterval === 0) handleRestart();
for (const c of scanComps) {
const keepP = c.plane !== null;
const dcT = hDc[c.dcId];
const acT = hAc[c.acId];
const qT = qTables[c.qId];
for (let vy = 0; vy < c.v; vy++) {
for (let vx = 0; vx < c.h; vx++) {
const sDc = decodeSym(dcT) & 15;
c.pred += extend(readBits(sDc), sDc);
if (keepP) tmpBlk.fill(0);
tmpBlk[0] = c.pred;
let k = 1;
while (k < 64 && !hitMarker) {
const s = decodeSym(acT);
if (s === 0) break;
const run = s >> 4;
const nbits = s & 15;
if (nbits === 0) {
if (run === 15) { k += 16; continue; }
break;
}
k += run;
const acVal = extend(readBits(nbits), nbits);
if (keepP && k < 64) tmpBlk[ZIGZAG[k]] = acVal;
k++;
}
if (c.plane) idct8x8ToY(tmpBlk, qT, c.plane, mx * c.h + vx, my * c.v + vy, c.planeW, c.planeH);
}
}
}
mcusDone++;
}
}
} else {
const interleaved = scanComps.length > 1;
const rowsN = interleaved ? mcuRows : Math.ceil((height * scanComps[0].v) / (maxV * 8));
const colsN = interleaved ? mcuCols : Math.ceil((width * scanComps[0].h) / (maxH * 8));
let unitsDone = 0;
for (let ry = 0; ry < rowsN && !hitMarker; ry++) {
for (let rx = 0; rx < colsN && !hitMarker; rx++) {
if (restartInterval > 0 && unitsDone > 0 && unitsDone % restartInterval === 0) handleRestart();
for (const c of scanComps) {
const vRep = interleaved ? c.v : 1;
const hRep = interleaved ? c.h : 1;
const dcT = hDc[c.dcId];
const acT = hAc[c.acId];
for (let vy = 0; vy < vRep; vy++) {
for (let vx = 0; vx < hRep; vx++) {
const bx = interleaved ? rx * c.h + vx : rx;
const by = interleaved ? ry * c.v + vy : ry;
const blk = c.blocks && by * c.hBlocks + bx < c.blocks.length ? c.blocks[by * c.hBlocks + bx] : null;
if (ss === 0) {
if (ah === 0) {
const sDc = decodeSym(dcT) & 15;
c.pred += extend(readBits(sDc), sDc);
if (blk) blk[0] = c.pred << al;
} else {
const bit = readBit();
if (blk && bit) blk[0] |= 1 << al;
}
} else if (ah === 0) {
if (eobRun > 0) { eobRun--; }
else {
for (let k = ss; k <= se; k++) {
const s = decodeSym(acT);
const run = s >> 4;
const nbits = s & 15;
if (nbits === 0) {
if (run === 15) { k += 15; continue; }
eobRun = (1 << run) + readBits(run) - 1;
break;
}
k += run;
const v = extend(readBits(nbits), nbits);
if (blk && k <= se) blk[ZIGZAG[k]] = v << al;
}
}
} else {
const pBit = 1 << al;
let k = ss;
if (eobRun === 0) {
for (; k <= se; k++) {
const s = decodeSym(acT);
let run = s >> 4;
const nbits = s & 15;
let coef = 0;
if (nbits === 0) {
if (run !== 15) {
eobRun = (1 << run) + readBits(run);
break;
}
} else {
coef = readBit() ? pBit : -pBit;
}
while (k <= se) {
const z = ZIGZAG[k];
if (blk && blk[z] !== 0) {
if (readBit() && (blk[z] & pBit) === 0) blk[z] += blk[z] >= 0 ? pBit : -pBit;
} else if (run === 0) {
if (blk && coef !== 0) blk[z] = coef;
break;
} else {
run--;
}
k++;
}
}
}
if (eobRun > 0) {
for (; k <= se; k++) {
if (blk) {
const z = ZIGZAG[k];
if (blk[z] !== 0 && readBit() && (blk[z] & pBit) === 0) {
blk[z] += blk[z] >= 0 ? pBit : -pBit;
}
}
}
eobRun--;
}
}
}
}
}
unitsDone++;
}
}
}
pos = sp;
continue;
}
pos = segEnd;
}
if (!yOut) yOut = new Uint8Array(Math.max(1, width * height));
if (progressive) {
for (const c of comps) {
if (!c.blocks || !c.plane) continue;
const qT = qTables[c.qId];
for (let by = 0; by < c.vBlocks; by++) {
for (let bx = 0; bx < c.hBlocks; bx++) {
idct8x8ToY(c.blocks[by * c.hBlocks + bx], qT, c.plane, bx, by, c.planeW, c.planeH);
}
}
}
}
let colorInk: Uint8Array | undefined;
if (wantChroma && comps.length >= 3 && comps[1].plane && comps[2].plane && width > 0 && height > 0) {
const cbP = comps[1].plane;
const cbW = comps[1].planeW;
const cbH = comps[1].planeH;
const crP = comps[2].plane;
const crW = comps[2].planeW;
const crH = comps[2].planeH;
const mask = new Uint8Array(width * height);
let hits = 0;
for (let y = 0; y < height; y++) {
const row = y * width;
const cby = Math.min(cbH - 1, Math.floor((y * cbH) / height)) * cbW;
const cry = Math.min(crH - 1, Math.floor((y * crH) / height)) * crW;
for (let x = 0; x < width; x++) {
const yv = yOut[row + x];
if (yv > 218) continue;
const cb = cbP[cby + Math.min(cbW - 1, Math.floor((x * cbW) / width))];
const cr = crP[cry + Math.min(crW - 1, Math.floor((x * crW) / width))];
if (isColorPenYCbCr(yv, cb, cr)) {
mask[row + x] = 1;
hits++;
}
}
}
if (hits >= 20 && hits < width * height * 0.45) colorInk = mask;
}
return rotateGray({ width: Math.max(1, width), height: Math.max(1, height), dpi: dpi || 200, data: yOut, colorInk }, orient);
}
function decodeRawPieceToGray(p: RasterPiece, dpi: number): { bit: BitImage | null; gray: GrayImage | null } {
const w = p.width;
const h = p.height;
if (p.filter === "DCTDecode" || p.filter === "DCT") {
return { bit: null, gray: decodeJpegToGray(p.rawStream) };
}
if (p.filter === "CCITTFaxDecode" || p.filter === "CCF") {
const dec = decodePieceToInkBits(p);
if (!dec) return { bit: null, gray: null };
return { bit: { width: dec.w, height: dec.h, dpi, data: dec.bits }, gray: null };
}
if (p.filter !== "") return { bit: null, gray: null };
if (p.bpc === 1) {
const dec = decodePieceToInkBits(p);
return dec ? { bit: { width: dec.w, height: dec.h, dpi, data: dec.bits }, gray: null } : { bit: null, gray: null };
}
const comps = Math.max(1, p.components);
const bpc = p.bpc;
const rowBytes = Math.floor((w * comps * bpc + 7) / 8);
if (p.rawStream.length < rowBytes * h) return { bit: null, gray: null };
const out = new Uint8Array(w * h);
const inv = p.decodeInvert;
const wantC = !inv && (comps === 3 || (p.colorSpace === "Indexed" && p.palette !== null && p.paletteComps === 3));
const cMask = wantC ? new Uint8Array(w * h) : undefined;
let cHits = 0;
const data = p.rawStream;
const maxVal = bpc === 16 ? 65535 : (1 << bpc) - 1;
const sampleRaw = (y: number, compIdx: number): number => {
const rb = y * rowBytes;
if (bpc === 8) return data[rb + compIdx];
if (bpc === 16) return ((data[rb + compIdx * 2] << 8) | data[rb + compIdx * 2 + 1]) >>> 8;
const bitOff = compIdx * bpc;
const byteIdx = rb + (bitOff >> 3);
const shift = 8 - bpc - (bitOff & 7);
return (data[byteIdx] >> shift) & maxVal;
};
const scaleSample = (rawV: number): number => (bpc < 8 ? Math.round((rawV * 255) / maxVal) : rawV);
for (let y = 0; y < h; y++) {
const ob = y * w;
for (let x = 0; x < w; x++) {
let g = 0;
if (p.colorSpace === "Indexed" && p.palette) {
const idx = sampleRaw(y, x);
const bc = Math.max(1, p.paletteComps);
const po = idx * bc;
if (bc === 1) g = p.palette[po] ?? 0;
else if (bc === 3) {
const r = p.palette[po] ?? 0, gg = p.palette[po + 1] ?? 0, b = p.palette[po + 2] ?? 0;
g = (r * 299 + gg * 587 + b * 114) / 1000;
if (cMask && isColorPenRgb(r, gg, b)) { cMask[ob + x] = 1; cHits++; }
} else g = 255 - Math.min(255, ((p.palette[po] ?? 0) * 299 + (p.palette[po + 1] ?? 0) * 587 + (p.palette[po + 2] ?? 0) * 114) / 1000 + (p.palette[po + 3] ?? 0));
} else if (comps === 1) {
g = scaleSample(sampleRaw(y, x));
if (inv) g = 255 - g;
} else if (comps === 3) {
const r = scaleSample(sampleRaw(y, x * 3));
const gg = scaleSample(sampleRaw(y, x * 3 + 1));
const b = scaleSample(sampleRaw(y, x * 3 + 2));
g = (r * 299 + gg * 587 + b * 114) / 1000;
if (cMask && isColorPenRgb(r, gg, b)) { cMask[ob + x] = 1; cHits++; }
if (inv) g = 255 - g;
} else {
const c = scaleSample(sampleRaw(y, x * 4));
const m = scaleSample(sampleRaw(y, x * 4 + 1));
const yv = scaleSample(sampleRaw(y, x * 4 + 2));
const k = scaleSample(sampleRaw(y, x * 4 + 3));
g = 255 - Math.min(255, (c * 299 + m * 587 + yv * 114) / 1000 + k);
if (inv) g = 255 - g;
}
out[ob + x] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
}
}
const keepC = cMask && cHits >= 20 && cHits < w * h * 0.45 ? cMask : undefined;
return { bit: null, gray: { width: w, height: h, dpi, data: out, colorInk: keepC } };
}
function extractPdfScanPage(page: PageModel): { bit: BitImage | null; gray: GrayImage | null; kind: string } {
if (page.maskCount >= 2) {
const mrc = stitchMrcPageToBit(page, 300);
if (mrc) return { bit: rotateBit(mrc, page.rotate), gray: null, kind: "mrc-ccitt" };
}
const cands = page.rasterPieces
.filter((p) => p.width > 64 && p.height > 64)
.sort((a, b) => b.width * b.height - a.width * a.height);
for (const p of cands) {
const estDpi = page.width > 0 ? Math.max(100, Math.min(400, Math.round((p.width * 72) / page.width))) : 200;
const dec = decodeRawPieceToGray(p, estDpi);
if (dec.bit) return { bit: rotateBit(dec.bit, page.rotate), gray: null, kind: p.filter || "raw-bit" };
if (dec.gray) {
if (page.rotate) dec.gray = rotateGray(dec.gray, page.rotate);
return { bit: null, gray: dec.gray, kind: p.filter || "raw-gray" };
}
}
return { bit: null, gray: null, kind: "" };
}
function normalizePhotoGray(gray: GrayImage, maxDim = 2000): GrayImage {
const sw = gray.width;
const sh = gray.height;
const maxS = Math.max(sw, sh);
if (maxS <= maxDim) {
const estDpi = gray.dpi <= 100 && maxS >= 1200
? Math.max(150, Math.min(300, Math.round(maxS / 11)))
: gray.dpi;
return estDpi === gray.dpi ? gray : { width: sw, height: sh, dpi: estDpi, data: gray.data, colorInk: gray.colorInk };
}
const scale = maxDim / maxS;
const dw = Math.max(1, Math.round(sw * scale));
const dh = Math.max(1, Math.round(sh * scale));
const out = new Uint8Array(dw * dh);
const src = gray.data;
const srcInk = gray.colorInk;
const outInk = srcInk ? new Uint8Array(dw * dh) : undefined;
for (let dy = 0; dy < dh; dy++) {
const sy0 = Math.floor((dy * sh) / dh);
const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * sh) / dh));
const dRow = dy * dw;
for (let dx = 0; dx < dw; dx++) {
const sx0 = Math.floor((dx * sw) / dw);
const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * sw) / dw));
let sum = 0;
let cnt = 0;
let hasC = 0;
for (let sy = sy0; sy < sy1; sy++) {
const sRow = sy * sw;
for (let sx = sx0; sx < sx1; sx++) {
sum += src[sRow + sx];
if (srcInk && srcInk[sRow + sx]) hasC = 1;
cnt++;
}
}
out[dRow + dx] = Math.round(sum / Math.max(1, cnt));
if (outInk && hasC) outInk[dRow + dx] = 1;
}
}
const estDpi = Math.max(150, Math.min(300, Math.round(Math.max(dw, dh) / 11)));
return { width: dw, height: dh, dpi: estDpi, data: out, colorInk: outInk };
}
function extractColorInkMask(gray: GrayImage, bit: BitImage): { bit: BitImage; colorInkPx: number } {
const srcInk = gray.colorInk;
if (!srcInk || gray.width !== bit.width || gray.height !== bit.height) {
return { bit, colorInkPx: 0 };
}
const W = bit.width;
const H = bit.height;
const filtered = new Uint8Array(W * H);
const TILE = 48;
let keptPx = 0;
for (let ty = 0; ty < H; ty += TILE) {
const ty1 = Math.min(H, ty + TILE);
for (let tx = 0; tx < W; tx += TILE) {
const tx1 = Math.min(W, tx + TILE);
const area = (tx1 - tx) * (ty1 - ty);
let cnt = 0;
for (let y = ty; y < ty1; y++) {
const row = y * W;
for (let x = tx; x < tx1; x++) {
if (srcInk[row + x]) cnt++;
}
}
// Reject solid colored headers/banners/tables (>35% tile fill); keep thin pen strokes
if (cnt === 0 || cnt > area * 0.35) continue;
for (let y = ty; y < ty1; y++) {
const row = y * W;
for (let x = tx; x < tx1; x++) {
const idx = row + x;
if (srcInk[idx] && gray.data[idx] <= 218) {
filtered[idx] = 1;
keptPx++;
}
}
}
}
}
if (keptPx < 15) return { bit, colorInkPx: 0 };
const out = new Uint8Array(bit.data);
for (let i = 0; i < out.length; i++) {
if (filtered[i]) out[i] = 1;
}
// Lightly thicken thin 1px colored pen strokes along darkest anti-aliased edge
const gData = gray.data;
const addedPen: number[] = [];
for (let y = 1; y < H - 1; y++) {
const row = y * W;
for (let x = 1; x < W - 1; x++) {
const idx = row + x;
if (!filtered[idx]) continue;
const n4 = out[idx - 1] + out[idx + 1] + out[idx - W] + out[idx + W];
if (n4 <= 2) {
let bestIdx = -1;
let bestLum = 226;
const nbs = [idx - 1, idx + 1, idx - W, idx + W];
for (let k = 0; k < 4; k++) {
const ni = nbs[k];
if (!out[ni] && gData[ni] < bestLum) {
bestLum = gData[ni];
bestIdx = ni;
}
}
if (bestIdx >= 0) addedPen.push(bestIdx);
}
}
}
for (let i = 0; i < addedPen.length; i++) {
const idx = addedPen[i];
out[idx] = 1;
filtered[idx] = 1;
}
return {
bit: { width: W, height: H, dpi: bit.dpi, data: out, colorInk: filtered },
colorInkPx: keptPx,
};
}
function removeFormGridLinesDetailed(bit: BitImage): GridRemovalResult {
const W = bit.width;
const H = bit.height;
const src = bit.data;
const cInk = bit.colorInk;
if (W < 80 || H < 60) return { bit, removedH: 0, removedV: 0, hLines: [], vLines: [] };
const minH = Math.max(65, Math.round(bit.dpi * 0.325));
const minV = Math.max(45, Math.round(bit.dpi * 0.225));
const maxThick = Math.max(6, Math.min(11, Math.round(bit.dpi * 0.032)));
const hMask = new Uint8Array(W * H);
const vMask = new Uint8Array(W * H);
const rawH: GridLineH[] = [];
const rawV: GridLineV[] = [];

// Pass 1: Detect thin continuous horizontal form lines (min run >= minH, thin vertical cross-section)
for (let y = 0; y < H; y++) {
const row = y * W;
let x = 0;
while (x < W) {
while (x < W && !src[row + x]) x++;
if (x >= W) break;
const x0 = x;
let gap = 0;
let lastInk = x;
while (x < W) {
if (src[row + x]) { lastInk = x; gap = 0; }
else { gap++; if (gap > 1) break; }
x++;
}
const len = lastInk - x0 + 1;
if (len < minH) continue;
let thinCnt = 0;
let sampCnt = 0;
for (let cx = x0; cx <= lastInk; cx += 2) {
if (!src[row + cx]) continue;
sampCnt++;
let up = 0;
while (up < maxThick + 2 && y - up - 1 >= 0 && src[(y - up - 1) * W + cx]) up++;
let dn = 0;
while (dn < maxThick + 2 && y + dn + 1 < H && src[(y + dn + 1) * W + cx]) dn++;
if (up + dn + 1 <= maxThick) thinCnt++;
}
if (sampCnt >= 16 && thinCnt >= sampCnt * 0.72) {
for (let cx = x0; cx <= lastInk; cx++) {
if (src[row + cx]) hMask[row + cx] = 1;
}
rawH.push({ y, x0, x1: lastInk });
}
}
}

// Pass 2: Detect thin continuous vertical form lines (min run >= minV, thin horizontal cross-section)
for (let x = 0; x < W; x++) {
let y = 0;
while (y < H) {
while (y < H && !src[y * W + x]) y++;
if (y >= H) break;
const y0 = y;
let gap = 0;
let lastInk = y;
while (y < H) {
if (src[y * W + x]) { lastInk = y; gap = 0; }
else { gap++; if (gap > 1) break; }
y++;
}
const len = lastInk - y0 + 1;
if (len < minV) continue;
let thinCnt = 0;
let sampCnt = 0;
for (let cy = y0; cy <= lastInk; cy += 2) {
if (!src[cy * W + x]) continue;
sampCnt++;
let lf = 0;
while (lf < maxThick + 2 && x - lf - 1 >= 0 && src[cy * W + x - lf - 1]) lf++;
let rt = 0;
while (rt < maxThick + 2 && x + rt + 1 < W && src[cy * W + x + rt + 1]) rt++;
if (lf + rt + 1 <= maxThick) thinCnt++;
}
if (sampCnt >= 12 && thinCnt >= sampCnt * 0.72) {
for (let cy = y0; cy <= lastInk; cy++) {
if (src[cy * W + x]) vMask[cy * W + x] = 1;
}
rawV.push({ x, y0, y1: lastInk });
}
}
}

if (rawH.length === 0 && rawV.length === 0) {
return { bit, removedH: 0, removedV: 0, hLines: [], vLines: [] };
}

// Cluster raw line rows/cols into clean structural H/V grid lines
const hLines: GridLineH[] = [];
for (const seg of rawH) {
const prev = hLines.length > 0 ? hLines[hLines.length - 1] : null;
if (prev && Math.abs(seg.y - prev.y) <= 4 && seg.x0 <= prev.x1 + 20 && seg.x1 >= prev.x0 - 20) {
prev.x0 = Math.min(prev.x0, seg.x0);
prev.x1 = Math.max(prev.x1, seg.x1);
prev.y = Math.round((prev.y + seg.y) * 0.5);
} else if (hLines.length < 120) {
hLines.push({ y: seg.y, x0: seg.x0, x1: seg.x1 });
}
}
const vLines: GridLineV[] = [];
for (const seg of rawV) {
const prev = vLines.length > 0 ? vLines[vLines.length - 1] : null;
if (prev && Math.abs(seg.x - prev.x) <= 4 && seg.y0 <= prev.y1 + 20 && seg.y1 >= prev.y0 - 20) {
prev.y0 = Math.min(prev.y0, seg.y0);
prev.y1 = Math.max(prev.y1, seg.y1);
prev.x = Math.round((prev.x + seg.x) * 0.5);
} else if (vLines.length < 120) {
vLines.push({ x: seg.x, y0: seg.y0, y1: seg.y1 });
}
}

// Non-line content ink: preserves crossing digits/letters while cleanly vanishing box corners
const content = new Uint8Array(W * H);
for (let i = 0; i < src.length; i++) {
if (src[i] && !hMask[i] && !vMask[i]) content[i] = 1;
}
const out = new Uint8Array(src);

// Remove horizontal line pixels unless protected by color pen ink OR crossing non-line stroke on BOTH sides
for (let y = 0; y < H; y++) {
const row = y * W;
for (let x = 0; x < W; x++) {
const idx = row + x;
if (!hMask[idx]) continue;
if (cInk && cInk[idx]) continue;
let yTop = y;
while (yTop > 0 && y - yTop < maxThick && hMask[(yTop - 1) * W + x]) yTop--;
let yBot = y;
while (yBot + 1 < H && yBot - y < maxThick && hMask[(yBot + 1) * W + x]) yBot++;
let hasAbove = false;
for (let dy = 1; dy <= 3 && !hasAbove; dy++) {
const ny = yTop - dy;
if (ny < 0) break;
const nRow = ny * W;
for (let dx = -1; dx <= 1; dx++) {
const nx = x + dx;
if (nx >= 0 && nx < W && content[nRow + nx]) { hasAbove = true; break; }
}
}
let hasBelow = false;
if (hasAbove) {
for (let dy = 1; dy <= 3 && !hasBelow; dy++) {
const ny = yBot + dy;
if (ny >= H) break;
const nRow = ny * W;
for (let dx = -1; dx <= 1; dx++) {
const nx = x + dx;
if (nx >= 0 && nx < W && content[nRow + nx]) { hasBelow = true; break; }
}
}
}
if (!(hasAbove && hasBelow)) out[idx] = 0;
}
}

// Remove vertical line pixels unless protected by color pen ink OR crossing non-line stroke on BOTH sides
for (let y = 0; y < H; y++) {
const row = y * W;
for (let x = 0; x < W; x++) {
const idx = row + x;
if (!vMask[idx]) continue;
if (cInk && cInk[idx]) continue;
let xLeft = x;
while (xLeft > 0 && x - xLeft < maxThick && vMask[row + xLeft - 1]) xLeft--;
let xRight = x;
while (xRight + 1 < W && xRight - x < maxThick && vMask[row + xRight + 1]) xRight++;
let hasLeft = false;
for (let dx = 1; dx <= 3 && !hasLeft; dx++) {
const nx = xLeft - dx;
if (nx < 0) break;
for (let dy = -1; dy <= 1; dy++) {
const ny = y + dy;
if (ny >= 0 && ny < H && content[ny * W + nx]) { hasLeft = true; break; }
}
}
let hasRight = false;
if (hasLeft) {
for (let dx = 1; dx <= 3 && !hasRight; dx++) {
const nx = xRight + dx;
if (nx >= W) break;
for (let dy = -1; dy <= 1; dy++) {
const ny = y + dy;
if (ny >= 0 && ny < H && content[ny * W + nx]) { hasRight = true; break; }
}
}
}
if (!(hasLeft && hasRight)) out[idx] = 0;
}
}

return {
bit: { width: W, height: H, dpi: bit.dpi, data: out, colorInk: cInk },
removedH: hLines.length,
removedV: vLines.length,
hLines,
vLines,
};
}
function removeFormGridLines(bit: BitImage): BitImage {
return removeFormGridLinesDetailed(bit).bit;
}
function upscaleBitImage2x(bit: BitImage): BitImage {
const W = bit.width;
const H = bit.height;
const nw = W * 2;
const nh = H * 2;
const src = bit.data;
const out = new Uint8Array(nw * nh);
for (let y = 0; y < H; y++) {
const sRow = y * W;
const dRow0 = (y * 2) * nw;
const dRow1 = dRow0 + nw;
for (let x = 0; x < W; x++) {
if (src[sRow + x]) {
const dx = x * 2;
out[dRow0 + dx] = 1;
out[dRow0 + dx + 1] = 1;
out[dRow1 + dx] = 1;
out[dRow1 + dx + 1] = 1;
}
}
}
return { width: nw, height: nh, dpi: Math.min(600, bit.dpi * 2), data: out };
}
function suppressDarkPhotoBorder(gray: GrayImage, bit: BitImage): BitImage {
const W = gray.width;
const H = gray.height;
if (W < 300 || H < 300) return bit;
const g = gray.data;
const hist = new Uint32Array(256);
let sampleN = 0;
for (let i = 0; i < g.length; i += 4) { hist[g[i]]++; sampleN++; }
let acc = 0;
let p85 = 200;
for (let v = 0; v < 256; v++) {
acc += hist[v];
if (acc >= sampleN * 0.85) { p85 = v; break; }
}
const darkThr = Math.min(95, Math.round(p85 * 0.48));
if (darkThr < 25) return bit;
const sw = Math.max(1, W >> 2);
const sh = Math.max(1, H >> 2);
const bg = new Uint8Array(sw * sh);
const q = new Int32Array(sw * sh);
let qh = 0;
let qt = 0;
const push = (cx: number, cy: number): void => {
const idx = cy * sw + cx;
if (!bg[idx] && g[(cy << 2) * W + (cx << 2)] < darkThr) {
bg[idx] = 1;
q[qt++] = idx;
}
};
for (let cx = 0; cx < sw; cx++) { push(cx, 0); push(cx, sh - 1); }
for (let cy = 0; cy < sh; cy++) { push(0, cy); push(sw - 1, cy); }
if (qt < (sw + sh) * 0.12) return bit;
while (qh < qt) {
const idx = q[qh++];
const cx = idx % sw;
const cy = (idx / sw) | 0;
if (cx > 0) push(cx - 1, cy);
if (cx + 1 < sw) push(cx + 1, cy);
if (cy > 0) push(cx, cy - 1);
if (cy + 1 < sh) push(cx, cy + 1);
}
if (qt > sw * sh * 0.72) return bit;
const bg2 = new Uint8Array(bg);
for (let cy = 0; cy < sh; cy++) {
for (let cx = 0; cx < sw; cx++) {
if (!bg[cy * sw + cx]) continue;
for (let dy = -3; dy <= 3; dy++) {
const ny = cy + dy;
if (ny < 0 || ny >= sh) continue;
for (let dx = -3; dx <= 3; dx++) {
const nx = cx + dx;
if (nx < 0 || nx >= sw) continue;
bg2[ny * sw + nx] = 1;
}
}
}
}
const out = new Uint8Array(bit.data);
const outInk = bit.colorInk ? new Uint8Array(bit.colorInk) : undefined;
let x0 = W, y0 = H, x1 = 0, y1 = 0;
for (let y = 0; y < H; y++) {
const cy = Math.min(sh - 1, y >> 2);
const row = y * W;
for (let x = 0; x < W; x++) {
const cx = Math.min(sw - 1, x >> 2);
if (bg2[cy * sw + cx]) {
out[row + x] = 0;
if (outInk) outInk[row + x] = 0;
} else {
if (x < x0) x0 = x;
if (x > x1) x1 = x;
if (y < y0) y0 = y;
if (y > y1) y1 = y;
}
}
}
const cleaned: BitImage = { width: W, height: H, dpi: bit.dpi, data: out, colorInk: outInk };
if (x1 - x0 > W * 0.35 && y1 - y0 > H * 0.35 && (x0 > 16 || y0 > 16 || x1 < W - 16 || y1 < H - 16)) {
return cropBitImage(cleaned, x0, y0, x1 + 1, y1 + 1, 20);
}
return cleaned;
}
function docWordScore(text: string): number {
const base = ariWordScore(text);
const hits = (text.match(/\b(?:invoice|facture|quote|quotation|receipt|total|subtotal|balance|due|date|tax|hst|gst|tps|tvh|qst|amount|price|qty|quantity|description|item|bill|ship|sold|order|purchase|supplier|vendor|canada|dnd|gc|cf|payment|account|statement|tel|fax|phone|unit|road|ave|st)\b/gi) || []).length;
const moneyHits = (text.match(/\$?\d{1,4}(?:,\d{3})*\.\d{2}\b/g) || []).length;
return base + Math.min(18, hits) + Math.min(6, moneyHits);
}
function adaptiveThresholdBradleyRoth(gray: GrayImage): BitImage {
const w = gray.width;
const h = gray.height;
const src = gray.data;
const stride = w + 1;
const useFloat = w * h > 15_000_000;
const integ = useFloat ? new Float64Array(stride * (h + 1)) : new Uint32Array(stride * (h + 1));
for (let y = 0; y < h; y++) {
let rowSum = 0;
const sOff = y * w;
const pOff = y * stride;
const cOff = (y + 1) * stride;
for (let x = 0; x < w; x++) {
rowSum += src[sOff + x];
integ[cOff + x + 1] = integ[pOff + x + 1] + rowSum;
}
}
const out = new Uint8Array(w * h);
const r = Math.max(10, Math.min(24, Math.round(Math.min(w, h) / 48)));
const minDelta = 12;
for (let y = 0; y < h; y++) {
const y0 = y > r ? y - r : 0;
const y1 = y + r < h ? y + r : h - 1;
const topOff = y0 * stride;
const botOff = (y1 + 1) * stride;
const dy = y1 - y0 + 1;
const off = y * w;
for (let x = 0; x < w; x++) {
const x0 = x > r ? x - r : 0;
const x1 = x + r < w ? x + r : w - 1;
const area = dy * (x1 - x0 + 1);
const sum = integ[botOff + x1 + 1] - integ[topOff + x1 + 1] - integ[botOff + x0] + integ[topOff + x0];
const px = src[off + x];
// Avoid turning light-gray shaded form box corners (px > 180 near white margin) solid black
const factor = px > 180 ? 0.78 : 0.85;
const threshVal = sum * factor;
if (px * area < threshVal && sum - px * area >= minDelta * area) {
out[off + x] = 1;
}
}
}
return { width: w, height: h, dpi: gray.dpi, data: out };
}
function cropBitImage(bit: BitImage, x0: number, y0: number, x1: number, y1: number, pad = 16): BitImage {
const cw = Math.max(1, x1 - x0);
const ch = Math.max(1, y1 - y0);
const nw = cw + pad * 2;
const nh = ch + pad * 2;
const out = new Uint8Array(nw * nh);
const srcInk = bit.colorInk;
const outInk = srcInk ? new Uint8Array(nw * nh) : undefined;
for (let y = 0; y < ch; y++) {
const sy = y0 + y;
if (sy < 0 || sy >= bit.height) continue;
const sRow = sy * bit.width;
const dRow = (y + pad) * nw + pad;
for (let x = 0; x < cw; x++) {
const sx = x0 + x;
if (sx >= 0 && sx < bit.width) {
out[dRow + x] = bit.data[sRow + sx];
if (outInk && srcInk) outInk[dRow + x] = srcInk[sRow + sx];
}
}
}
return { width: nw, height: nh, dpi: bit.dpi, data: out, colorInk: outInk };
}
function downsample4x(bit: BitImage): { data: Uint8Array; w: number; h: number } {
const sw = Math.max(1, bit.width >> 2);
const sh = Math.max(1, bit.height >> 2);
const out = new Uint8Array(sw * sh);
const W = bit.width;
const a = bit.data;
for (let y = 0; y < sh; y++) {
const ry = (y << 2) * W;
const r0 = ry, r1 = ry + W, r2 = ry + W * 2, r3 = ry + W * 3;
const oRow = y * sw;
for (let x = 0; x < sw; x++) {
const cx = x << 2;
if (
a[r0 + cx] | a[r0 + cx + 1] | a[r0 + cx + 2] | a[r0 + cx + 3] |
a[r1 + cx] | a[r1 + cx + 1] | a[r1 + cx + 2] | a[r1 + cx + 3] |
a[r2 + cx] | a[r2 + cx + 1] | a[r2 + cx + 2] | a[r2 + cx + 3] |
a[r3 + cx] | a[r3 + cx + 1] | a[r3 + cx + 2] | a[r3 + cx + 3]
) {
out[oRow + x] = 1;
}
}
}
return { data: out, w: sw, h: sh };
}
function segmentSubRecursive(
  ds: Uint8Array,
  W: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sdpi: number,
  depth: number,
): { x0: number; y0: number; x1: number; y1: number }[] {
  const bw = x1 - x0;
  const bh = y1 - y0;
  const minReceiptShort = Math.round(sdpi * 0.95);
  if (depth >= 6 || bw < minReceiptShort || bh < minReceiptShort) return [{ x0, y0, x1, y1 }];
  const noiseH = Math.max(1, Math.floor(bh * 0.002 + 1));
  const noiseV = Math.max(1, Math.floor(bw * 0.002 + 1));
  const hGapMin = Math.max(4, Math.round(sdpi * (bh > bw * 1.45 ? 0.30 : 0.10)));
  const vGapMin = Math.max(4, Math.round(sdpi * (bw > bh * 1.45 ? 0.30 : 0.10)));
  const hMinSide = Math.round(sdpi * (bh > bw * 1.45 ? 1.5 : 0.95));
  const vMinSide = Math.round(sdpi * (bw > bh * 1.45 ? 1.5 : 0.95));

  const hMask = new Uint8Array(bh);
  for (let y = y0; y < y1; y++) {
    let cnt = 0;
    const row = y * W;
    for (let x = x0; x < x1; x++) if (ds[row + x]) if (++cnt > noiseV) { hMask[y - y0] = 1; break; }
  }
  const hBands: [number, number][] = [];
  let inB = false, bStart = 0;
  for (let i = 0; i < bh; i++) {
    if (hMask[i]) {
      if (!inB) {
        if (hBands.length > 0 && i - hBands[hBands.length - 1][1] < hGapMin) {
          bStart = hBands.pop()![0];
        } else {
          bStart = i;
        }
        inB = true;
      }
    } else if (inB) {
      hBands.push([bStart, i]);
      inB = false;
    }
  }
  if (inB) hBands.push([bStart, bh]);
  const validH = hBands.filter((r) => r[1] - r[0] >= hMinSide);
  if (validH.length >= 2) {
    const out: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const r of validH) {
      for (const sub of segmentSubRecursive(ds, W, x0, y0 + r[0], x1, y0 + r[1], sdpi, depth + 1)) out.push(sub);
    }
    return out;
  }

  const vMask = new Uint8Array(bw);
  for (let x = x0; x < x1; x++) {
    let cnt = 0;
    for (let y = y0; y < y1; y++) if (ds[y * W + x]) if (++cnt > noiseH) { vMask[x - x0] = 1; break; }
  }
  const vBands: [number, number][] = [];
  inB = false;
  for (let i = 0; i < bw; i++) {
    if (vMask[i]) {
      if (!inB) {
        if (vBands.length > 0 && i - vBands[vBands.length - 1][1] < vGapMin) {
          bStart = vBands.pop()![0];
        } else {
          bStart = i;
        }
        inB = true;
      }
    } else if (inB) {
      vBands.push([bStart, i]);
      inB = false;
    }
  }
  if (inB) vBands.push([bStart, bw]);
  const validV = vBands.filter((r) => r[1] - r[0] >= vMinSide);
  if (validV.length >= 2) {
    const out: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const r of validV) {
      for (const sub of segmentSubRecursive(ds, W, x0 + r[0], y0, x0 + r[1], y1, sdpi, depth + 1)) out.push(sub);
    }
    return out;
  }
  return [{ x0, y0, x1, y1 }];
}
function refineFullResBox(bit: BitImage, sx0: number, sy0: number, sx1: number, sy1: number): CropBox | null {
const W = bit.width;
const H = bit.height;
const a = bit.data;
const x0 = Math.max(0, sx0 * 4 - 4);
const y0 = Math.max(0, sy0 * 4 - 4);
const x1 = Math.min(W, sx1 * 4 + 4);
const y1 = Math.min(H, sy1 * 4 + 4);
let rx0 = x1, ry0 = y1, rx1 = x0, ry1 = y0, ink = 0;
for (let y = y0; y < y1; y++) {
const row = y * W;
let firstX = -1;
let lastX = -1;
for (let x = x0; x < x1; x++) {
if (a[row + x]) {
ink++;
if (firstX < 0) firstX = x;
lastX = x;
}
}
if (firstX >= 0) {
if (y < ry0) ry0 = y;
if (y + 1 > ry1) ry1 = y + 1;
if (firstX < rx0) rx0 = firstX;
if (lastX + 1 > rx1) rx1 = lastX + 1;
}
}
const minPx = Math.round(bit.dpi * 0.45);
const rw = rx1 - rx0;
const rh = ry1 - ry0;
if (rw < minPx || rh < minPx || ink < Math.round(bit.dpi * 1.2)) return null;
const f3 = (n: number, d: number): string => (Math.round((n / Math.max(1, d)) * 1000) / 1000).toString();
return {
x0: rx0,
y0: ry0,
x1: rx1,
y1: ry1,
w: rw,
h: rh,
ink,
turned: 0,
boxStr: `${f3(rx0, W)},${f3(ry0, H)},${f3(rx1, W)},${f3(ry1, H)}`,
};
}
function cropBitImageMasked(bit: BitImage, box: CropBox, pad = 18): BitImage {
const cropped = cropBitImage(bit, box.x0, box.y0, box.x1, box.y1, pad);
if (!box.compId || !box.compLabels || !box.compW || !box.compH) return cropped;
const labels = box.compLabels;
const cw = box.compW;
const ch = box.compH;
const targetId = box.compId;
const out = cropped.data;
const outInk = cropped.colorInk;
const W = cropped.width;
const H = cropped.height;
const bx0 = Math.max(0, box.x0);
const by0 = Math.max(0, box.y0);
const bh = Math.max(1, Math.min(bit.height, box.y1) - by0);
const bw = Math.max(1, Math.min(bit.width, box.x1) - bx0);
for (let y = 0; y < bh; y++) {
const sy = Math.min(ch - 1, (by0 + y) >> 2);
const lRow = sy * cw;
const dRow = (y + pad) * W + pad;
for (let x = 0; x < bw; x++) {
if (!out[dRow + x]) continue;
const sx = Math.min(cw - 1, (bx0 + x) >> 2);
const lbl = labels[lRow + sx];
if (lbl !== 0 && lbl !== targetId) {
out[dRow + x] = 0;
if (outInk) outInk[dRow + x] = 0;
}
}
}
return cropped;
}
function splitReceiptsByCC(
ds: { data: Uint8Array; w: number; h: number },
sdpi: number,
bit: BitImage,
): CropBox[] {
const W = ds.w;
const H = ds.h;
const src = ds.data;
const N = W * H;
if (W < 24 || H < 24) return [];
let totalInk = 0;
for (let i = 0; i < N; i++) if (src[i]) totalInk++;
if (totalInk < Math.round(sdpi * 2.5)) return [];

// Separable 1D box dilation to bridge word/line gaps inside each receipt without bridging separate slips
const rx = Math.max(2, Math.round(sdpi * 0.13));
const ry = Math.max(2, Math.round(sdpi * 0.15));
const tmp = new Uint8Array(N);
for (let y = 0; y < H; y++) {
const row = y * W;
let cnt = 0;
for (let x = 0; x < Math.min(W, rx + 1); x++) cnt += src[row + x];
for (let x = 0; x < W; x++) {
if (cnt > 0) tmp[row + x] = 1;
const rem = x - rx;
const add = x + rx + 1;
if (rem >= 0) cnt -= src[row + rem];
if (add < W) cnt += src[row + add];
}
}
const dil = new Uint8Array(N);
for (let x = 0; x < W; x++) {
let cnt = 0;
for (let y = 0; y < Math.min(H, ry + 1); y++) cnt += tmp[y * W + x];
for (let y = 0; y < H; y++) {
if (cnt > 0) dil[y * W + x] = 1;
const rem = y - ry;
const add = y + ry + 1;
if (rem >= 0) cnt -= tmp[rem * W + x];
if (add < H) cnt += tmp[add * W + x];
}
}

const labels = new Int32Array(N);
const queue = new Int32Array(N);
interface CcBox { id: number; x0: number; y0: number; x1: number; y1: number; ink: number; }
const comps: CcBox[] = [];
let nextId = 0;
for (let i = 0; i < N; i++) {
if (!dil[i] || labels[i] !== 0) continue;
const id = ++nextId;
let qh = 0, qt = 0;
queue[qt++] = i;
labels[i] = id;
let x0 = W, y0 = H, x1 = 0, y1 = 0, ink = 0;
while (qh < qt) {
const cur = queue[qh++];
const cy = (cur / W) | 0;
const cx = cur - cy * W;
if (src[cur]) {
ink++;
if (cx < x0) x0 = cx;
if (cy < y0) y0 = cy;
if (cx + 1 > x1) x1 = cx + 1;
if (cy + 1 > y1) y1 = cy + 1;
}
if (cx > 0 && dil[cur - 1] && labels[cur - 1] === 0) { labels[cur - 1] = id; queue[qt++] = cur - 1; }
if (cx + 1 < W && dil[cur + 1] && labels[cur + 1] === 0) { labels[cur + 1] = id; queue[qt++] = cur + 1; }
if (cy > 0 && dil[cur - W] && labels[cur - W] === 0) { labels[cur - W] = id; queue[qt++] = cur - W; }
if (cy + 1 < H && dil[cur + W] && labels[cur + W] === 0) { labels[cur + W] = id; queue[qt++] = cur + W; }
}
if (ink >= Math.max(8, Math.round(sdpi * 0.5)) && x1 > x0 && y1 > y0) {
comps.push({ id, x0, y0, x1, y1, ink });
}
}
if (comps.length < 2) return [];

// Merge vertically stacked components in the same column (e.g. store header + body of one receipt)
const parent = new Int32Array(nextId + 1);
for (let i = 0; i <= nextId; i++) parent[i] = i;
const find = (a: number): number => {
let r = a;
while (parent[r] !== r) r = parent[r];
while (parent[a] !== r) { const nx = parent[a]; parent[a] = r; a = nx; }
return r;
};
const maxVGap = Math.round(sdpi * 0.85);
for (let i = 0; i < comps.length; i++) {
for (let j = i + 1; j < comps.length; j++) {
const a = comps[i];
const b = comps[j];
const ovX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
const minW = Math.min(a.x1 - a.x0, b.x1 - b.x0);
if (minW <= 0 || ovX < minW * 0.6) continue;
const vGap = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
if (vGap <= maxVGap) {
const ra = find(a.id);
const rb = find(b.id);
if (ra !== rb) parent[rb] = ra;
}
}
}

const mergedMap = new Map<number, CcBox>();
for (const c of comps) {
const r = find(c.id);
const prev = mergedMap.get(r);
if (!prev) {
mergedMap.set(r, { id: r, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, ink: c.ink });
} else {
if (c.x0 < prev.x0) prev.x0 = c.x0;
if (c.y0 < prev.y0) prev.y0 = c.y0;
if (c.x1 > prev.x1) prev.x1 = c.x1;
if (c.y1 > prev.y1) prev.y1 = c.y1;
prev.ink += c.ink;
}
}
const minSide = Math.round(sdpi * 0.8);
const minInk = Math.round(sdpi * 1.0);
const kept = Array.from(mergedMap.values()).filter(
(c) => c.x1 - c.x0 >= minSide && c.y1 - c.y0 >= minSide && c.ink >= minInk,
);
if (kept.length < 2 || kept.length > 8) return [];
const keptInk = kept.reduce((acc, c) => acc + c.ink, 0);
if (keptInk < totalInk * 0.55) return [];

for (let i = 0; i < N; i++) {
if (labels[i] !== 0) labels[i] = find(labels[i]);
}
const refined: CropBox[] = [];
for (const c of kept) {
const b = refineFullResBox(bit, c.x0, c.y0, c.x1, c.y1);
if (b) {
b.compId = c.id;
b.compLabels = labels;
b.compW = W;
b.compH = H;
refined.push(b);
}
}
if (refined.length < 2) return [];
refined.sort((a, b) => (Math.abs(a.y0 - b.y0) > bit.dpi * 0.4 ? a.y0 - b.y0 : a.x0 - b.x0));
return refined;
}
function splitReceiptsFast(bit: BitImage): CropBox[] {
const ds = downsample4x(bit);
const rawBoxes = segmentSubRecursive(ds.data, ds.w, 0, 0, ds.w, ds.h, bit.dpi / 4, 0);
const refined: CropBox[] = [];
for (const rb of rawBoxes) {
const b = refineFullResBox(bit, rb.x0, rb.y0, rb.x1, rb.y1);
if (b) refined.push(b);
}
if (refined.length < 2) {
const ccBoxes = splitReceiptsByCC(ds, bit.dpi / 4, bit);
if (ccBoxes.length >= 2) return ccBoxes;
}
refined.sort((a, b) => (Math.abs(a.y0 - b.y0) > bit.dpi * 0.4 ? a.y0 - b.y0 : a.x0 - b.x0));
return refined;
}
function deskewBitImage(bit: BitImage, maxDeg = 8): { bit: BitImage; angleDeg: number } {
const ds = downsample4x(bit);
const W = ds.w;
const H = ds.h;
const d = ds.data;
const ptsX: number[] = [];
const ptsY: number[] = [];
for (let y = 0; y < H; y++) {
const row = y * W;
for (let x = 0; x < W; x++) {
if (d[row + x]) { ptsX.push(x); ptsY.push(y); }
}
}
if (ptsX.length < 40) return { bit, angleDeg: 0 };
const cy = H * 0.5;
const cx = W * 0.5;
const projScore = (deg: number): number => {
const rad = (deg * Math.PI) / 180;
const s = Math.sin(rad);
const c = Math.cos(rad);
const hist = new Int32Array(H + 40);
const shift = 20;
for (let i = 0; i < ptsX.length; i++) {
const yr = Math.round((ptsY[i] - cy) * c + (ptsX[i] - cx) * s + cy) + shift;
if (yr >= 0 && yr < hist.length) hist[yr]++;
}
let e = 0;
for (let i = 1; i < hist.length; i++) {
const diff = hist[i] - hist[i - 1];
e += diff * diff;
}
return e;
};
const zeroScore = projScore(0);
let bestDeg = 0;
let bestScore = zeroScore;
for (let deg = -maxDeg; deg <= maxDeg; deg += 1) {
const sc = projScore(deg);
if (sc > bestScore) { bestScore = sc; bestDeg = deg; }
}
const cCenter = bestDeg;
for (let deg = cCenter - 0.75; deg <= cCenter + 0.75; deg += 0.25) {
const sc = projScore(deg);
if (sc > bestScore) { bestScore = sc; bestDeg = deg; }
}
if (Math.abs(bestDeg) < 0.75 || bestScore < zeroScore * 1.06) {
return { bit, angleDeg: 0 };
}
const rad = (bestDeg * Math.PI) / 180;
const cos = Math.cos(rad);
const sin = Math.sin(rad);
const bw = bit.width;
const bh = bit.height;
const ox = bw * 0.5;
const oy = bh * 0.5;
const out = new Uint8Array(bw * bh);
const src = bit.data;
const srcInk = bit.colorInk;
const outInk = srcInk ? new Uint8Array(bw * bh) : undefined;
for (let y = 0; y < bh; y++) {
const dy = y - oy;
for (let x = 0; x < bw; x++) {
const dx = x - ox;
const sx = Math.round(dx * cos + dy * sin + ox);
const sy = Math.round(-dx * sin + dy * cos + oy);
if (sx >= 0 && sx < bw && sy >= 0 && sy < bh) {
const sIdx = sy * bw + sx;
out[y * bw + x] = src[sIdx];
if (outInk && srcInk) outInk[y * bw + x] = srcInk[sIdx];
}
}
}
return { bit: { width: bw, height: bh, dpi: bit.dpi, data: out, colorInk: outInk }, angleDeg: bestDeg };
}
function classifyOrientation90(bit: BitImage): 0 | 90 {
const ds = downsample4x(bit);
const W = ds.w;
const H = ds.h;
const d = ds.data;
const rowSums = new Int32Array(H);
const colSums = new Int32Array(W);
for (let y = 0; y < H; y++) {
const row = y * W;
let rs = 0;
for (let x = 0; x < W; x++) {
if (d[row + x]) { rs++; colSums[x]++; }
}
rowSums[y] = rs;
}
let hEnergy = 0;
let vEnergy = 0;
for (let y = 1; y < H; y++) { const t = rowSums[y] - rowSums[y - 1]; hEnergy += t * t; }
for (let x = 1; x < W; x++) { const t = colSums[x] - colSums[x - 1]; vEnergy += t * t; }
const hNorm = H > 1 && W > 0 ? hEnergy / ((H - 1) * W * W) : 0;
const vNorm = W > 1 && H > 0 ? vEnergy / ((W - 1) * H * H) : 0;
return vNorm > hNorm * 1.45 ? 90 : 0;
}
interface OcrAssets {
engineJsB64: string;
engineWasmB64: string;
langEngB64: string;
langFraB64?: string;
lang?: "en" | "fr" | "bilingual";
}
interface OcrRecognizeOpts {
psm?: number;
pageNo?: number;
allowRotate?: boolean;
deadlineMs?: number;
preferredDeg?: number;
skipGridRemoval?: boolean;
}
interface OcrResult {
text: string;
conf: number;
turned: number;
spans: Span[];
orientedBit: BitImage;
gridInfo: { removedH: number; removedV: number; hLines: GridLineH[]; vLines: GridLineV[] };
widthPt: number;
heightPt: number;
ms: number;
}
interface OcrCellResult {
text: string;
conf: number;
spans: Span[];
ms: number;
}
interface OcrBackend {
init(assets: OcrAssets): Promise<void>;
recognize(img: BitImage, opts?: OcrRecognizeOpts): Promise<OcrResult>;
recognizeCell(cellBit: BitImage, opts?: { psm?: number; whitelist?: string; pageNo?: number }): Promise<OcrCellResult>;
dispose(): Promise<void>;
}
interface TessModule {
FS: {
writeFile: (path: string, data: Uint8Array) => void;
unlink: (path: string) => void;
};
TessBaseAPI: new () => TessApi;
}
interface TessApi {
Init: (dataPath: string | null, lang: string, oem: number) => number;
SetVariable: (name: string, val: string) => boolean;
SetImageFile: (exifOrientation: number, angle: number) => number;
Recognize: (monitor: null) => number;
GetUTF8Text: () => string;
GetTSVText: (pageNum: number) => string;
MeanTextConf: () => number;
Clear: () => void;
End: () => Promise<void> | void;
}
type TessFactory = (opts: {
wasmBinary: Uint8Array;
print: (...a: unknown[]) => void;
printErr: (...a: unknown[]) => void;
}) => Promise<TessModule>;
function ensureWhiteBorder(img: BitImage, minPad = 16): BitImage {
const W = img.width;
const H = img.height;
const d = img.data;
let dirtyEdge = false;
for (let x = 0; x < W && !dirtyEdge; x++) {
if (d[x] || d[(H - 1) * W + x]) dirtyEdge = true;
}
for (let y = 0; y < H && !dirtyEdge; y++) {
if (d[y * W] || d[y * W + W - 1]) dirtyEdge = true;
}
return dirtyEdge ? cropBitImage(img, 0, 0, W, H, minPad) : img;
}
function packBitImageToP4(img: BitImage): Uint8Array {
const padded = ensureWhiteBorder(img, 16);
const w = padded.width;
const h = padded.height;
const hdr = asciiBytes(`P4\n${w} ${h}\n`);
const rowBytes = (w + 7) >> 3;
const out = new Uint8Array(hdr.length + rowBytes * h);
out.set(hdr, 0);
const src = padded.data;
let dst = hdr.length;
for (let y = 0; y < h; y++) {
const sRow = y * w;
for (let xb = 0; xb < rowBytes; xb++) {
let byteVal = 0;
const baseX = xb << 3;
const lim = Math.min(8, w - baseX);
for (let b = 0; b < lim; b++) {
if (src[sRow + baseX + b]) byteVal |= 128 >> b;
}
out[dst++] = byteVal;
}
}
return out;
}
function parseTsvToSpans(tsv: string, pageNo: number, dpi: number): Span[] {
const scale = 72 / Math.max(72, dpi);
const out: Span[] = [];
const lines = tsv.split(/\r?\n/);
for (const row of lines) {
if (!row) continue;
const cols = row.split("\t");
if (cols.length < 12 || cols[0] !== "5") continue;
const text = cols.slice(11).join("\t").trim();
const conf = parseFloat(cols[10]);
if (!text || !Number.isFinite(conf) || conf < 0) continue;
const l = parseFloat(cols[6]) * scale;
const t = parseFloat(cols[7]) * scale;
const w = Math.max(1, parseFloat(cols[8]) * scale);
const h = Math.max(2, parseFloat(cols[9]) * scale);
out.push({
page: pageNo,
x: l,
y: t,
w,
h,
fontSize: Math.max(4, h * 0.88),
text,
conf,
source: "ocr",
});
}
return out;
}
class TesseractSimdBackend implements OcrBackend {
private mod: TessModule | null = null;
private api: TessApi | null = null;
async init(assets: OcrAssets): Promise<void> {
if (!assets.engineJsB64 || !assets.engineWasmB64 || (!assets.langEngB64 && !assets.langFraB64)) {
throw new Error("ocr_engine_missing");
}
const wantLang = assets.lang || "en";
const js = utf8Decode(maybeGunzip(b64ToBytes(assets.engineJsB64)));
const wasm = maybeGunzip(b64ToBytes(assets.engineWasmB64));
const useEng = Boolean(assets.langEngB64) && (wantLang !== "fr" || !assets.langFraB64);
const useFra = Boolean(assets.langFraB64) && (wantLang === "fr" || wantLang === "bilingual" || !assets.langEngB64);
const eng = useEng && assets.langEngB64 ? maybeGunzip(b64ToBytes(assets.langEngB64)) : new Uint8Array(0);
const fra = useFra && assets.langFraB64 ? maybeGunzip(b64ToBytes(assets.langFraB64)) : new Uint8Array(0);
if (js.indexOf("TesseractCore") < 0 || wasm.length < 1000 || wasm[0] !== 0x00 || wasm[1] !== 0x61) {
throw new Error("ocr_engine_bad");
}
const g = globalThis as unknown as Record<string, unknown>;
const Fn = g["Function"] as new (...a: string[]) => (
con: unknown,
perf: unknown,
cry: unknown,
proc: unknown,
req: unknown,
exp: unknown,
mod: unknown,
st: unknown,
ct: unknown,
) => TessFactory;
const con = { log: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} };
const perf = { now: () => Date.now() };
const cry = {
getRandomValues: (arr: Uint8Array): Uint8Array => {
for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
return arr;
},
};
const stShim = (fn: () => void): number => {
Promise.resolve().then(fn);
return 0;
};
const ctShim = (): void => {};
const factory = new Fn(
"console",
"performance",
"crypto",
"process",
"require",
"exports",
"module",
"setTimeout",
"clearTimeout",
js + "\nreturn TesseractCore;",
)(con, perf, cry, undefined, undefined, undefined, undefined, stShim, ctShim);
const mod = await factory({ wasmBinary: wasm, print: () => {}, printErr: () => {} });
const langs: string[] = [];
if (eng.length > 0) {
mod.FS.writeFile("/eng.traineddata", eng);
langs.push("eng");
}
if (fra.length > 0) {
mod.FS.writeFile("/fra.traineddata", fra);
langs.push("fra");
}
const api = new mod.TessBaseAPI();
if (api.Init(null, langs.join("+"), 1) !== 0) {
throw new Error("ocr_engine_init");
}
this.mod = mod;
this.api = api;
}
private runPass(bit: BitImage, psm: number, pageNo: number, whitelist = ""): { text: string; conf: number; spans: Span[]; padded: BitImage; padX: number; padY: number; ms: number } {
if (!this.mod || !this.api) throw new Error("ocr_not_initialized");
const t0 = Date.now();
const padded = ensureWhiteBorder(bit, 16);
const padX = (padded.width - bit.width) >> 1;
const padY = (padded.height - bit.height) >> 1;
const p4 = packBitImageToP4(padded);
this.api.SetVariable("tessedit_pageseg_mode", String(psm));
this.api.SetVariable("tessedit_char_whitelist", whitelist);
this.api.SetVariable("user_defined_dpi", String(padded.dpi));
this.mod.FS.writeFile("/input", p4);
const rc = this.api.SetImageFile(1, 0);
if (rc === 1) {
this.api.SetVariable("tessedit_char_whitelist", "");
throw new Error("ocr_image_invalid");
}
this.api.Recognize(null);
const rawText = (this.api.GetUTF8Text() || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const tsv = this.api.GetTSVText(0) || "";
const conf = this.api.MeanTextConf();
this.api.Clear();
if (whitelist) this.api.SetVariable("tessedit_char_whitelist", "");
try { this.mod.FS.unlink("/input"); } catch { /* ignore */ }
const spans = parseTsvToSpans(tsv, pageNo, padded.dpi);
return { text: rawText, conf, spans, padded, padX, padY, ms: Date.now() - t0 };
}
async recognizeCell(cellBit: BitImage, opts?: { psm?: number; whitelist?: string; pageNo?: number }): Promise<OcrCellResult> {
const psm = opts?.psm ?? 7;
const wl = opts?.whitelist ?? "";
const pageNo = opts?.pageNo ?? 1;
const r = this.runPass(cellBit, psm, pageNo, wl);
return { text: r.text.replace(/\s+/g, " ").trim(), conf: r.conf, spans: r.spans, ms: r.ms };
}
async recognize(img: BitImage, opts?: OcrRecognizeOpts): Promise<OcrResult> {
const t0 = Date.now();
const psm = opts?.psm ?? 3;
const pageNo = opts?.pageNo ?? 1;
const allowRot = opts?.allowRotate !== false;
const skipGrid = opts?.skipGridRemoval === true;
const deadline = opts?.deadlineMs ?? (t0 + 60000);
const hasPref =
allowRot &&
(opts?.preferredDeg === 0 ||
opts?.preferredDeg === 90 ||
opts?.preferredDeg === 180 ||
opts?.preferredDeg === 270);
const sideHint = allowRot ? classifyOrientation90(img) : 0;
const isLandscape = img.width > img.height * 1.15;
const initDeg = hasPref ? (opts!.preferredDeg as number) : (sideHint === 90 ? 90 : 0);
const prepBit = (deg: number): GridRemovalResult => {
const rot = deg === 0 ? img : rotateBit(img, deg);
const desk = allowRot ? deskewBitImage(rot, 8).bit : rot;
return skipGrid
? { bit: desk, removedH: 0, removedV: 0, hLines: [], vLines: [] }
: removeFormGridLinesDetailed(desk);
};
const shiftGrid = (g: GridRemovalResult, px: number, py: number): { removedH: number; removedV: number; hLines: GridLineH[]; vLines: GridLineV[] } => ({
removedH: g.removedH,
removedV: g.removedV,
hLines: g.hLines.map((l) => ({ y: l.y + py, x0: l.x0 + px, x1: l.x1 + px })),
vLines: g.vLines.map((l) => ({ x: l.x + px, y0: l.y0 + py, y1: l.y1 + py })),
});
const firstPrep = prepBit(initDeg);
const first = this.runPass(firstPrep.bit, psm, pageNo);
const qualityOf = (text: string, conf: number): number => {
const ws = text.replace(/\s+/g, "");
if (ws.length < 4) return -100;
const domain = docWordScore(text);
const charBonus = Math.min(35, Math.sqrt(ws.length) * 1.4);
const upsidePen = ariLooksUpsideDown(text) > 0 ? 45 : 0;
return conf + domain * 3 + charBonus - upsidePen;
};
let best = {
text: first.text,
conf: first.conf,
turned: initDeg,
spans: first.spans,
orientedBit: first.padded,
gridInfo: shiftGrid(firstPrep, first.padX, first.padY),
q: qualityOf(first.text, first.conf),
};
const bestChars = best.text.replace(/\s+/g, "").length;
const bestDocScore = docWordScore(best.text);
const bestUpside = ariLooksUpsideDown(best.text);
const needsRetry =
allowRot &&
(bestUpside > 0 ||
bestChars < 40 ||
best.conf < 55 ||
(best.conf < 68 && (bestDocScore < 5 || bestChars < 100)) ||
(best.conf < 85 && bestDocScore < 3) ||
(isLandscape && initDeg === 0 && bestDocScore < 6));
if (needsRetry) {
const cands = hasPref
? [(initDeg + 180) % 360, (initDeg + 90) % 360, (initDeg + 270) % 360]
: sideHint === 90
? [270, 0, 180]
: isLandscape
? [90, 270, 180]
: (best.conf < 50 || bestUpside === 0 ? [90, 270, 180] : [180, 90, 270]);
for (const deg of cands) {
if (deg === initDeg) continue;
if (deadline - Date.now() < Math.max(600, first.ms * 0.9)) break;
const rotPrep = prepBit(deg);
const r = this.runPass(rotPrep.bit, psm, pageNo);
const rq = qualityOf(r.text, r.conf);
if (rq > best.q + 6) {
best = {
text: r.text,
conf: r.conf,
turned: deg,
spans: r.spans,
orientedBit: r.padded,
gridInfo: shiftGrid(rotPrep, r.padX, r.padY),
q: rq,
};
}
const bChars = best.text.replace(/\s+/g, "").length;
const bScore = docWordScore(best.text);
if (
ariLooksUpsideDown(best.text) === 0 &&
((best.conf >= 75 && bScore >= 6 && bChars >= 120) ||
(skipGrid && best.conf >= 62 && bScore >= 6 && bChars >= 180))
) break;
}
}
const scale = 72 / Math.max(72, best.orientedBit.dpi);
return {
text: best.text,
conf: best.conf,
turned: best.turned,
spans: best.spans,
orientedBit: best.orientedBit,
gridInfo: best.gridInfo,
widthPt: best.orientedBit.width * scale,
heightPt: best.orientedBit.height * scale,
ms: Date.now() - t0,
};
}
async dispose(): Promise<void> {
if (this.api) {
try { await this.api.End(); } catch { /* ignore */ }
this.api = null;
}
this.mod = null;
}
}
// =============================================================================
// Task 9: Embedded Pure-TS Handwritten Digit Recognizer (~17 KB Quantized MLP)
// =============================================================================
// @ML_DIGIT_MODEL_START
const ML_DIGIT_MODEL: CompactMlDigitModel | null = null;
// @ML_DIGIT_MODEL_END
let UNPACKED_DIGIT_MODEL: UnpackedDigitModel | null = null;
function getUnpackedDigitModel(): UnpackedDigitModel | null {
if (UNPACKED_DIGIT_MODEL) return UNPACKED_DIGIT_MODEL;
const m = ML_DIGIT_MODEL as CompactMlDigitModel | null;
if (!m || !m.w1Q || !m.w2Q) return null;
const decodeQ = (b64: string, scale: number, expected: number): Float32Array => {
const bytes = b64ToBytes(b64);
const out = new Float32Array(expected);
const lim = Math.min(expected, bytes.length);
for (let i = 0; i < lim; i++) {
const s = bytes[i] > 127 ? bytes[i] - 256 : bytes[i];
out[i] = s * scale;
}
return out;
};
UNPACKED_DIGIT_MODEL = {
inSize: m.inSize,
hiddenSize: m.hiddenSize,
numClasses: m.numClasses,
w1: decodeQ(m.w1Q, m.w1Scale, m.hiddenSize * m.inSize),
b1: Float32Array.from(m.b1),
w2: decodeQ(m.w2Q, m.w2Scale, m.numClasses * m.hiddenSize),
b2: Float32Array.from(m.b2),
};
return UNPACKED_DIGIT_MODEL;
}
function normalizeGlyphTo16x16(src: Uint8Array, w: number, h: number): Float32Array {
const out = new Float32Array(256);
if (w <= 0 || h <= 0) return out;
let m00 = 0, m10 = 0, m01 = 0;
for (let y = 0; y < h; y++) {
const row = y * w;
for (let x = 0; x < w; x++) {
if (src[row + x]) { m00++; m10 += x; m01 += y; }
}
}
if (m00 < 2) return out;
const cx = m10 / m00;
const cy = m01 / m00;
let mu11 = 0, mu02 = 0;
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
let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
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
function classifyDigit16x16(model: UnpackedDigitModel, x: Float32Array): { digit: number; prob: number } {
const H = model.hiddenSize;
const D = model.inSize;
const C = model.numClasses;
const hid = new Float32Array(H);
for (let j = 0; j < H; j++) {
let s = model.b1[j];
const row = j * D;
for (let i = 0; i < D; i++) s += model.w1[row + i] * x[i];
hid[j] = s > 0 ? s : 0;
}
let maxL = -1e9;
const logits = new Float32Array(C);
for (let k = 0; k < C; k++) {
let s = model.b2[k];
const row = k * H;
for (let j = 0; j < H; j++) s += model.w2[row + j] * hid[j];
logits[k] = s;
if (s > maxL) maxL = s;
}
let sumE = 0;
let bestK = 0;
let bestE = -1;
for (let k = 0; k < C; k++) {
const e = Math.exp(logits[k] - maxL);
sumE += e;
if (e > bestE) { bestE = e; bestK = k; }
}
return { digit: bestK, prob: bestE / (sumE || 1) };
}
function recognizeHandwrittenDigitsMlp(
cellBit: BitImage,
numericKind: "money" | "date" | "digits" | "alnum",
): { text: string; conf: number; digits: number; ms: number } {
const t0 = Date.now();
const model = getUnpackedDigitModel();
const W = cellBit.width;
const H = cellBit.height;
if (!model || W < 4 || H < 6) return { text: "", conf: 0, digits: 0, ms: Date.now() - t0 };
const src = cellBit.data;
const labels = new Int32Array(W * H);
const queue = new Int32Array(W * H);
interface CcBox { ids: number[]; x0: number; y0: number; x1: number; y1: number; area: number; }
const comps: CcBox[] = [];
let nextId = 1;
for (let y = 0; y < H; y++) {
const row = y * W;
for (let x = 0; x < W; x++) {
const start = row + x;
if (!src[start] || labels[start] !== 0) continue;
const id = nextId++;
let qh = 0, qt = 0;
labels[start] = id;
queue[qt++] = start;
let x0 = x, x1 = x, y0 = y, y1 = y, area = 0;
while (qh < qt) {
const idx = queue[qh++];
const cx = idx % W;
const cy = (idx / W) | 0;
area++;
if (cx < x0) x0 = cx;
if (cx > x1) x1 = cx;
if (cy < y0) y0 = cy;
if (cy > y1) y1 = cy;
for (let dy = -1; dy <= 1; dy++) {
const ny = cy + dy;
if (ny < 0 || ny >= H) continue;
const nRow = ny * W;
for (let dx = -1; dx <= 1; dx++) {
if (dx === 0 && dy === 0) continue;
const nx = cx + dx;
if (nx < 0 || nx >= W) continue;
const nIdx = nRow + nx;
if (src[nIdx] && labels[nIdx] === 0) {
labels[nIdx] = id;
queue[qt++] = nIdx;
}
}
}
}
const cw = x1 - x0 + 1;
const ch = y1 - y0 + 1;
if (area < 3) continue;
if (cw > W * 0.9 && ch <= 3) continue;
if (ch > H * 0.95 && cw <= 3) continue;
comps.push({ ids: [id], x0, y0, x1, y1, area });
}
}
if (comps.length === 0) return { text: "", conf: 0, digits: 0, ms: Date.now() - t0 };
const tallH = comps.map((c) => c.y1 - c.y0 + 1).filter((h) => h >= 6).sort((a, b) => a - b);
if (tallH.length === 0) return { text: "", conf: 0, digits: 0, ms: Date.now() - t0 };
const medH = tallH[Math.floor(tallH.length * 0.5)];
const tallBots = comps
.filter((c) => c.y1 - c.y0 + 1 >= medH * 0.6)
.map((c) => c.y1)
.sort((a, b) => a - b);
const baseY = tallBots.length > 0 ? tallBots[Math.floor(tallBots.length * 0.5)] : H - 1;
comps.sort((a, b) => a.x0 - b.x0);
const isSmallDot = (c: CcBox): boolean => {
const cw = c.x1 - c.x0 + 1;
const ch = c.y1 - c.y0 + 1;
return cw <= medH * 0.44 && ch <= medH * 0.44 && (c.y0 + c.y1) * 0.5 >= baseY - medH * 0.4;
};
// Merge vertically-overlapping broken strokes of the same glyph (e.g. detached top of 5)
const merged: CcBox[] = [];
for (const c of comps) {
const prev = merged.length > 0 ? merged[merged.length - 1] : null;
if (prev && !isSmallDot(prev) && !isSmallDot(c)) {
const ov = Math.min(prev.x1, c.x1) - Math.max(prev.x0, c.x0) + 1;
const minW = Math.min(prev.x1 - prev.x0 + 1, c.x1 - c.x0 + 1);
if (ov >= Math.max(2, minW * 0.55)) {
prev.x0 = Math.min(prev.x0, c.x0);
prev.y0 = Math.min(prev.y0, c.y0);
prev.x1 = Math.max(prev.x1, c.x1);
prev.y1 = Math.max(prev.y1, c.y1);
prev.area += c.area;
for (const id of c.ids) prev.ids.push(id);
continue;
}
}
merged.push(c);
}
const extractSub = (g: CcBox, sx0: number, sx1: number): { data: Uint8Array; w: number; h: number } => {
const idSet = new Set(g.ids);
const sw = Math.max(1, sx1 - sx0 + 1);
const sh = Math.max(1, g.y1 - g.y0 + 1);
const sub = new Uint8Array(sw * sh);
for (let y = g.y0; y <= g.y1; y++) {
const sRow = y * W;
const dRow = (y - g.y0) * sw;
for (let x = sx0; x <= sx1; x++) {
if (idSet.has(labels[sRow + x])) sub[dRow + (x - sx0)] = 1;
}
}
return { data: sub, w: sw, h: sh };
};
let outStr = "";
const probs: number[] = [];
let minProb = 1;
for (let gi = 0; gi < merged.length; gi++) {
const g = merged[gi];
const cw = g.x1 - g.x0 + 1;
const ch = g.y1 - g.y0 + 1;
const yc = (g.y0 + g.y1) * 0.5;
// Decimal point
if (isSmallDot(g)) {
if ((numericKind === "money" || numericKind === "digits") && outStr.length > 0 && outStr.indexOf(".") < 0) {
outStr += ".";
}
continue;
}
// Hyphen
if (cw >= ch * 1.65 && ch <= medH * 0.42 && yc >= baseY - medH * 0.85 && yc <= baseY - medH * 0.15) {
if ((numericKind === "date" || numericKind === "alnum") && outStr.length > 0 && !outStr.endsWith("-")) {
outStr += "-";
}
continue;
}
if (ch < medH * 0.45) continue;
// Skip leading currency symbol '$' on money cells (taller than median digit with top/bottom stem)
if (gi === 0 && numericKind === "money" && merged.length >= 2 && ch > medH * 1.18) {
const midX = Math.round((g.x0 + g.x1) * 0.5);
const idSet = new Set(g.ids);
const hasTopStem = idSet.has(labels[g.y0 * W + midX]) || (midX > 0 && idSet.has(labels[g.y0 * W + midX - 1]));
const hasBotStem = idSet.has(labels[g.y1 * W + midX]) || (midX > 0 && idSet.has(labels[g.y1 * W + midX - 1]));
if (hasTopStem && hasBotStem) continue;
}
// Diagonal slash '/' in date cells
if (numericKind === "date" && ch >= medH * 0.65 && cw >= 4 && g.area / (cw * ch) < 0.34) {
const idSet = new Set(g.ids);
let ur = 0, ll = 0, ul = 0, lr = 0;
const xm = (g.x0 + g.x1) * 0.5;
const ym = (g.y0 + g.y1) * 0.5;
for (let y = g.y0; y <= g.y1; y++) {
for (let x = g.x0; x <= g.x1; x++) {
if (!idSet.has(labels[y * W + x])) continue;
if (y < ym) { if (x >= xm) ur++; else ul++; }
else { if (x < xm) ll++; else lr++; }
}
}
if (ur + ll > (ul + lr) * 1.85 && outStr.length > 0) {
outStr += "/";
continue;
}
}
// Split touching multi-digit components at vertical projection valleys
const slices: [number, number][] = [];
if (cw > medH * 1.28 && ch >= medH * 0.55) {
const nParts = Math.min(4, Math.max(2, Math.round(cw / (medH * 0.68))));
const idSet = new Set(g.ids);
const colHist = new Int32Array(cw);
for (let y = g.y0; y <= g.y1; y++) {
const sRow = y * W;
for (let x = g.x0; x <= g.x1; x++) {
if (idSet.has(labels[sRow + x])) colHist[x - g.x0]++;
}
}
let curX = g.x0;
for (let p = 1; p < nParts; p++) {
const target = Math.round((cw * p) / nParts);
const lo = Math.max(curX - g.x0 + 3, target - Math.round(cw * 0.18));
const hi = Math.min(cw - 4, target + Math.round(cw * 0.18));
let bestC = target;
let bestV = 1e9;
for (let c = lo; c <= hi; c++) {
if (colHist[c] < bestV) { bestV = colHist[c]; bestC = c; }
}
slices.push([curX, g.x0 + bestC]);
curX = g.x0 + bestC + 1;
}
slices.push([curX, g.x1]);
} else {
slices.push([g.x0, g.x1]);
}
for (const [sx0, sx1] of slices) {
if (sx1 - sx0 + 1 < 2) continue;
const sub = extractSub(g, sx0, sx1);
const feat = normalizeGlyphTo16x16(sub.data, sub.w, sub.h);
const pred = classifyDigit16x16(model, feat);
outStr += String(pred.digit);
probs.push(pred.prob);
if (pred.prob < minProb) minProb = pred.prob;
}
}
if (probs.length === 0) return { text: "", conf: 0, digits: 0, ms: Date.now() - t0 };
let sumP = 0;
for (const p of probs) sumP += p;
const avgP = sumP / probs.length;
const pen = minProb < 0.45 ? (0.45 - minProb) * 35 : 0;
const conf = Math.max(0, Math.min(99, Math.round(avgP * 100 - pen)));
return { text: outStr, conf, digits: probs.length, ms: Date.now() - t0 };
}
// =============================================================================
// Task 8: Anchor-Guided Cell-Crop Whitelisted Re-OCR & Review Thumbnails
// =============================================================================
interface FormCellAnchorSpec {
field: string;
labelRe: RegExp;
whitelist: string;
numericKind: "money" | "date" | "digits" | "alnum" | "text";
priority: number;
maxBoxWidthIn: number;
}
const FORM_CELL_ANCHORS: FormCellAnchorSpec[] = [
{ field: "total", labelRe: /\b(?:estimated\s+total\s+cost|grand\s+total|total\s+paid|total\s+due|amount\s+due|montant\s+total|total)\b/i, whitelist: "0123456789.,$", numericKind: "money", priority: 100, maxBoxWidthIn: 1.8 },
{ field: "poNumber", labelRe: /\b(?:purchase\s+order|order\s+no\.?|p\.?o\.?\s*(?:#|no\.?|num)|bon\s+de\s+commande|call[- ]?up\s*(?:#|no\.?))\b/i, whitelist: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-/", numericKind: "alnum", priority: 95, maxBoxWidthIn: 2.2 },
{ field: "costCentre", labelRe: /\b(?:cost\s*cent(?:re|er)|centre\s+de\s+co[uû]ts?)\b/i, whitelist: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", numericKind: "alnum", priority: 92, maxBoxWidthIn: 1.5 },
{ field: "fundCentre", labelRe: /\b(?:fund\s*cent(?:re|er)|centre\s+de\s+fonds)\b/i, whitelist: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", numericKind: "alnum", priority: 90, maxBoxWidthIn: 1.4 },
{ field: "gl", labelRe: /\b(?:g\/?l(?:\s*acct)?|object\s*code|grand\s+livre)\b/i, whitelist: "0123456789", numericKind: "digits", priority: 88, maxBoxWidthIn: 1.3 },
{ field: "uic", labelRe: /\b(?:uic|ciu|unit\s*id)\b/i, whitelist: "0123456789", numericKind: "digits", priority: 86, maxBoxWidthIn: 1.3 },
{ field: "fund", labelRe: /^(?:fund|fonds)(?:\s*[:#])?$/i, whitelist: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", numericKind: "alnum", priority: 84, maxBoxWidthIn: 1.2 },
{ field: "docDate", labelRe: /\b(?:date\s+of\s+issue|issue\s+date|order\s+date|report\s+date|invoice\s+date|date)\b/i, whitelist: "0123456789-/.", numericKind: "date", priority: 82, maxBoxWidthIn: 1.8 },
{ field: "subtotal", labelRe: /\b(?:sub[- ]?total|sous[- ]?total)\b/i, whitelist: "0123456789.,$", numericKind: "money", priority: 78, maxBoxWidthIn: 1.6 },
{ field: "litres", labelRe: /\b(?:litres?|liters?|volume)\b/i, whitelist: "0123456789.", numericKind: "digits", priority: 76, maxBoxWidthIn: 1.4 },
{ field: "requisitionNo", labelRe: /\b(?:requisition|detail\s+(?:no\.?|number)|client\s+ref\.?)\b/i, whitelist: "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-/", numericKind: "alnum", priority: 74, maxBoxWidthIn: 2.0 },
{ field: "vendor", labelRe: /\b(?:supplier|vendor|fournisseur|requesting\s+unit|printed\s+name)\b/i, whitelist: "", numericKind: "text", priority: 60, maxBoxWidthIn: 2.8 },
];
function isCellValueValid(kind: FormCellAnchorSpec["numericKind"], text: string): boolean {
const t = (text || "").trim();
if (!t) return false;
if (kind === "money") return /\d+(?:[.,]\d{2})?/.test(t) && (t.match(/\d/g) || []).length >= 2;
if (kind === "date") return /\d{2,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(t) || /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|janv|f[eé]vr|avr|mai|juin|juil|ao[uû]t|d[eé]c)[a-z.]*\s+\d{1,2}/i.test(t);
if (kind === "digits") return /\d{2,}/.test(t) || /\d+\.\d+/.test(t);
if (kind === "alnum") return /[A-Z0-9]{3,}/i.test(t) && /\d/.test(t);
return /[A-Za-z0-9]{2,}/.test(t);
}
function tightCropCell(bit: BitImage, x0: number, y0: number, x1: number, y1: number, pad = 8): { crop: BitImage; ink: number; colorInk: number } {
const W = bit.width;
const H = bit.height;
const bx0 = Math.max(0, Math.min(W - 1, Math.floor(x0)));
const by0 = Math.max(0, Math.min(H - 1, Math.floor(y0)));
const bx1 = Math.max(bx0 + 1, Math.min(W, Math.ceil(x1)));
const by1 = Math.max(by0 + 1, Math.min(H, Math.ceil(y1)));
let rx0 = bx1, ry0 = by1, rx1 = bx0, ry1 = by0, ink = 0, cInk = 0;
const src = bit.data;
const cm = bit.colorInk;
for (let y = by0; y < by1; y++) {
const row = y * W;
for (let x = bx0; x < bx1; x++) {
if (src[row + x]) {
ink++;
if (cm && cm[row + x]) cInk++;
if (x < rx0) rx0 = x;
if (x + 1 > rx1) rx1 = x + 1;
if (y < ry0) ry0 = y;
if (y + 1 > ry1) ry1 = y + 1;
}
}
}
if (ink < 6 || rx1 <= rx0 || ry1 <= ry0) {
return { crop: cropBitImage(bit, bx0, by0, bx1, by1, pad), ink, colorInk: cInk };
}
return { crop: cropBitImage(bit, rx0, ry0, rx1, ry1, pad), ink, colorInk: cInk };
}
function tightCropColorInk(bit: BitImage, x0: number, y0: number, x1: number, y1: number, pad = 8): BitImage | null {
const cm = bit.colorInk;
if (!cm) return null;
const W = bit.width;
const H = bit.height;
const bx0 = Math.max(0, Math.min(W - 1, Math.floor(x0)));
const by0 = Math.max(0, Math.min(H - 1, Math.floor(y0)));
const bx1 = Math.max(bx0 + 1, Math.min(W, Math.ceil(x1)));
const by1 = Math.max(by0 + 1, Math.min(H, Math.ceil(y1)));
let rx0 = bx1, ry0 = by1, rx1 = bx0, ry1 = by0, hits = 0;
for (let y = by0; y < by1; y++) {
const row = y * W;
for (let x = bx0; x < bx1; x++) {
if (cm[row + x]) {
hits++;
if (x < rx0) rx0 = x;
if (x + 1 > rx1) rx1 = x + 1;
if (y < ry0) ry0 = y;
if (y + 1 > ry1) ry1 = y + 1;
}
}
}
if (hits < 24 || rx1 <= rx0 || ry1 <= ry0) return null;
const cw = rx1 - rx0;
const ch = ry1 - ry0;
const nw = cw + pad * 2;
const nh = ch + pad * 2;
const out = new Uint8Array(nw * nh);
for (let y = 0; y < ch; y++) {
const sRow = (ry0 + y) * W + rx0;
const dRow = (y + pad) * nw + pad;
for (let x = 0; x < cw; x++) {
if (cm[sRow + x]) out[dRow + x] = 1;
}
}
return { width: nw, height: nh, dpi: bit.dpi, data: out };
}
function tightCropNonColorInk(bit: BitImage, x0: number, y0: number, x1: number, y1: number, pad = 8): { crop: BitImage; rx0: number; ry0: number; rx1: number; ry1: number; hits: number } | null {
const W = bit.width;
const H = bit.height;
const src = bit.data;
const cm = bit.colorInk;
const bx0 = Math.max(0, Math.min(W - 1, Math.floor(x0)));
const by0 = Math.max(0, Math.min(H - 1, Math.floor(y0)));
const bx1 = Math.max(bx0 + 1, Math.min(W, Math.ceil(x1)));
const by1 = Math.max(by0 + 1, Math.min(H, Math.ceil(y1)));
let rx0 = bx1, ry0 = by1, rx1 = bx0, ry1 = by0, hits = 0;
for (let y = by0; y < by1; y++) {
const row = y * W;
for (let x = bx0; x < bx1; x++) {
if (src[row + x] && !(cm && cm[row + x])) {
hits++;
if (x < rx0) rx0 = x;
if (x + 1 > rx1) rx1 = x + 1;
if (y < ry0) ry0 = y;
if (y + 1 > ry1) ry1 = y + 1;
}
}
}
if (hits < 18 || rx1 <= rx0 || ry1 <= ry0) return null;
const cw = rx1 - rx0;
const ch = ry1 - ry0;
const nw = cw + pad * 2;
const nh = ch + pad * 2;
const out = new Uint8Array(nw * nh);
for (let y = 0; y < ch; y++) {
const sRow = (ry0 + y) * W + rx0;
const dRow = (y + pad) * nw + pad;
for (let x = 0; x < cw; x++) {
if (src[sRow + x] && !(cm && cm[sRow + x])) out[dRow + x] = 1;
}
}
return { crop: { width: nw, height: nh, dpi: bit.dpi, data: out }, rx0, ry0, rx1, ry1, hits };
}
async function reocrHandwrittenFormCells(
backend: OcrBackend,
orientedBit: BitImage,
spans: Span[],
gridInfo: { removedH: number; removedV: number; hLines: GridLineH[]; vLines: GridLineV[] },
pageNo: number,
deadlineMs: number,
): Promise<{
spans: Span[];
cellRescues: Record<string, CellRescueEntry>;
reviewCrops: ReviewCrop[];
reocrCells: number;
digitMlpCells: number;
ocrMs: number;
}> {
const cellRescues: Record<string, CellRescueEntry> = {};
const reviewCrops: ReviewCrop[] = [];
let reocrCells = 0;
let digitMlpCells = 0;
let ocrMs = 0;
if (spans.length === 0 || deadlineMs - Date.now() <= 8000) {
return { spans, cellRescues, reviewCrops, reocrCells, digitMlpCells, ocrMs };
}
const W = orientedBit.width;
const H = orientedBit.height;
const dpi = Math.max(72, orientedBit.dpi);
const scale = 72 / dpi;
const pxOf = (pt: number): number => pt / scale;

interface PxSpan { sp: Span; x0: number; y0: number; x1: number; y1: number; yc: number; h: number; }
const pxSpans: PxSpan[] = spans.map((sp) => {
const x0 = pxOf(sp.x);
const y0 = pxOf(sp.y);
const x1 = pxOf(sp.x + sp.w);
const y1 = pxOf(sp.y + sp.h);
return { sp, x0, y0, x1, y1, yc: (y0 + y1) * 0.5, h: Math.max(8, y1 - y0) };
});

// Group spans into visual rows sorted top-to-bottom, left-to-right
const rows: PxSpan[][] = [];
const sortedSp = [...pxSpans].sort((a, b) => a.yc - b.yc || a.x0 - b.x0);
for (const ps of sortedSp) {
let placed = false;
for (let r = rows.length - 1; r >= Math.max(0, rows.length - 4); r--) {
const ref = rows[r][0];
if (Math.abs(ps.yc - ref.yc) <= Math.max(8, Math.min(ps.h, ref.h) * 0.65)) {
rows[r].push(ps);
placed = true;
break;
}
}
if (!placed) rows.push([ps]);
}
for (const r of rows) r.sort((a, b) => a.x0 - b.x0);

interface CellCandidate {
spec: FormCellAnchorSpec;
bx0: number;
by0: number;
bx1: number;
by1: number;
pass1Text: string;
pass1Conf: number;
ink: number;
}
const candidates: CellCandidate[] = [];
const seenFields = new Set<string>();

const countBoxInk = (x0: number, y0: number, x1: number, y1: number): { ink: number; colorInk: number } => {
const ix0 = Math.max(0, Math.floor(x0));
const iy0 = Math.max(0, Math.floor(y0));
const ix1 = Math.min(W, Math.ceil(x1));
const iy1 = Math.min(H, Math.ceil(y1));
let ink = 0, cInk = 0;
const d = orientedBit.data;
const cm = orientedBit.colorInk;
for (let y = iy0; y < iy1; y++) {
const row = y * W;
for (let x = ix0; x < ix1; x++) {
if (d[row + x]) { ink++; if (cm && cm[row + x]) cInk++; }
}
}
return { ink, colorInk: cInk };
};
const boxPass1Info = (x0: number, y0: number, x1: number, y1: number): { text: string; conf: number } => {
const inside = pxSpans
.filter((ps) => {
const xc = (ps.x0 + ps.x1) * 0.5;
return xc >= x0 && xc <= x1 && ps.yc >= y0 && ps.yc <= y1;
})
.sort((a, b) => a.x0 - b.x0);
if (inside.length === 0) return { text: "", conf: 0 };
const text = inside.map((ps) => ps.sp.text).join(" ").trim();
let sumC = 0;
for (const ps of inside) sumC += ps.sp.conf;
return { text, conf: sumC / inside.length };
};

for (const row of rows) {
for (let i = 0; i < row.length; i++) {
// Try 1..4 contiguous closely-spaced tokens as an anchor label
for (let len = 4; len >= 1; len--) {
if (i + len > row.length) continue;
let contiguous = true;
for (let k = i; k < i + len - 1; k++) {
if (row[k + 1].x0 - row[k].x1 > Math.max(18, row[k].h * 1.15)) { contiguous = false; break; }
}
if (!contiguous) continue;
const phrase = row.slice(i, i + len).map((p) => p.sp.text).join(" ").trim();
const cleanPhrase = phrase.replace(/[:#]+$/, "").trim();
let matchedSpec: FormCellAnchorSpec | null = null;
for (const spec of FORM_CELL_ANCHORS) {
if (seenFields.has(spec.field)) continue;
if (spec.field === "fund" && /cent(?:re|er)|reserv/i.test(cleanPhrase)) continue;
if (spec.field === "total" && /sub[- ]?total|sous[- ]?total/i.test(cleanPhrase)) continue;
if (spec.labelRe.test(cleanPhrase)) {
// Avoid swallowing a trailing answer token into the label window while keeping label suffixes like "No:" / "Centre:"
const lastTok = row[i + len - 1].sp.text.replace(/[:#]+$/, "").trim();
const isLabelSuffix = /^(?:no\.?|num\.?|number|num[eé]ro|centre|center|cost|date|issue|paid|due|total|acct|code|unit|name|ref\.?|de|du|des|of|id|order|commande)$/i.test(lastTok);
if (len > 1 && !isLabelSuffix && spec.labelRe.test(row.slice(i, i + len - 1).map((p) => p.sp.text).join(" "))) {
continue;
}
matchedSpec = spec;
break;
}
}
if (!matchedSpec) continue;

const lx0 = row[i].x0;
const ly0 = Math.min(...row.slice(i, i + len).map((p) => p.y0));
const lx1 = row[i + len - 1].x1;
const ly1 = Math.max(...row.slice(i, i + len).map((p) => p.y1));
const lh = Math.max(12, ly1 - ly0);
const endsColon = /[:#]\s*$/.test(phrase);

// Right-of-label candidate box
let rX0 = lx1 + 3;
let rX1 = Math.min(W - 4, lx1 + Math.round(dpi * matchedSpec.maxBoxWidthIn));
// Stop before the next anchor label on the same row
for (let n = i + len; n < row.length; n++) {
const nxtText = row.slice(n, Math.min(row.length, n + 3)).map((p) => p.sp.text).join(" ");
if (FORM_CELL_ANCHORS.some((s) => s.labelRe.test(nxtText))) {
rX1 = Math.min(rX1, row[n].x0 - 4);
break;
}
}
// Snap right box to vertical grid lines if present
const vOnRow = gridInfo.vLines.filter((v) => v.y0 <= ly1 + lh && v.y1 >= ly0 - lh);
const vRightNear = vOnRow.find((v) => v.x >= lx1 - 4 && v.x <= lx1 + 18);
if (vRightNear) {
rX0 = vRightNear.x + 3;
const vNext = vOnRow.find((v) => v.x > vRightNear.x + 24);
if (vNext) rX1 = Math.min(rX1, vNext.x - 3);
} else {
const vStop = vOnRow.find((v) => v.x > lx1 + 22);
if (vStop) rX1 = Math.min(rX1, vStop.x - 3);
}
const lCx = (lx0 + lx1) * 0.5;
const hAtRow = gridInfo.hLines.filter((hl) => hl.x0 <= lCx + 20 && hl.x1 >= lCx - 20);
const hAbove = [...hAtRow].reverse().find((hl) => hl.y <= ly0 + 4 && ly0 - hl.y <= lh * 2.5);
const hUnder = hAtRow.filter((hl) => hl.y >= ly1 - 4);
const hBelowRow = hUnder.find((hl) => hl.y - ly1 <= lh * 2.8);
const rY0 = hAbove ? hAbove.y + 3 : Math.max(0, ly0 - Math.round(lh * 0.65));
const rY1 = hBelowRow ? hBelowRow.y - 3 : Math.min(H, ly1 + Math.round(lh * 1.05));

// Below-label candidate box (table-header form box layout)
const vLeftCol = [...vOnRow].reverse().find((v) => v.x <= lx0 + 8 && lx0 - v.x < dpi * 1.4);
const vRightCol = vOnRow.find((v) => v.x >= lx1 - 8 && v.x - lx1 < dpi * 1.8);
const bX0 = vLeftCol ? vLeftCol.x + 3 : Math.max(0, lx0 - 8);
const bX1 = vRightCol ? vRightCol.x - 3 : Math.min(W - 4, Math.max(lx1 + 28, lx0 + Math.round(dpi * matchedSpec.maxBoxWidthIn * 0.85)));
const hTop = hUnder.find((hl) => hl.y <= ly1 + lh * 1.1);
const bY0 = hTop ? hTop.y + 3 : ly1 + 3;
const hBot = hUnder.find((hl) => hl.y > bY0 + lh * 0.8 && hl.y <= bY0 + lh * 4.5);
const bY1 = hBot ? hBot.y - 3 : Math.min(H - 4, bY0 + Math.round(Math.max(lh * 2.3, dpi * 0.28)));

const rInk = rX1 - rX0 >= 14 ? countBoxInk(rX0, rY0, rX1, rY1) : { ink: 0, colorInk: 0 };
const bInfo = bX1 - bX0 >= 14 ? boxPass1Info(bX0, bY0, bX1, bY1) : { text: "", conf: 0 };
const belowHasAnchor = bInfo.text !== "" && FORM_CELL_ANCHORS.some((s) => s.labelRe.test(bInfo.text));
const bInk = !belowHasAnchor && bX1 - bX0 >= 14 && bY1 - bY0 >= 12 ? countBoxInk(bX0, bY0, bX1, bY1) : { ink: 0, colorInk: 0 };

const useBelow =
bInk.ink >= 18 &&
(rInk.ink < 18 ||
(hTop !== undefined && bInk.colorInk > rInk.colorInk) ||
(hTop !== undefined && !endsColon && bInk.ink > rInk.ink * 1.15));
const bx0 = useBelow ? bX0 : rX0;
const by0 = useBelow ? bY0 : rY0;
const bx1 = useBelow ? bX1 : rX1;
const by1 = useBelow ? bY1 : rY1;
const chosenInk = useBelow ? bInk.ink : rInk.ink;

if (chosenInk < 18 || bx1 - bx0 < 12 || by1 - by0 < 10) {
seenFields.add(matchedSpec.field);
break;
}
const p1 = boxPass1Info(bx0, by0, bx1, by1);
if (p1.text && p1.conf >= 65 && isCellValueValid(matchedSpec.numericKind, p1.text)) {
seenFields.add(matchedSpec.field);
break;
}
seenFields.add(matchedSpec.field);
candidates.push({
spec: matchedSpec,
bx0,
by0,
bx1,
by1,
pass1Text: p1.text,
pass1Conf: p1.conf,
ink: chosenInk,
});
break;
}
}
}

// Recover small printed cell labels (e.g., "GL:", "UIC:", "IO:") that Pass 1 PSM 3 dropped inside grid cells containing pen ink
if (
orientedBit.colorInk &&
gridInfo.hLines.length >= 2 &&
gridInfo.vLines.length >= 2 &&
candidates.length < 8 &&
deadlineMs - Date.now() > 10000
) {
const hYs = [...gridInfo.hLines].sort((a, b) => a.y - b.y);
const vXs = [...gridInfo.vLines].sort((a, b) => a.x - b.x);
let probed = 0;
for (let hi = 0; hi < hYs.length - 1 && probed < 4 && candidates.length < 8; hi++) {
const cy0 = hYs[hi].y + 3;
const cy1 = hYs[hi + 1].y - 3;
const ch = cy1 - cy0;
if (ch < 24 || ch > dpi * 1.4) continue;
for (let vi = 0; vi < vXs.length - 1 && probed < 4 && candidates.length < 8; vi++) {
const cx0 = vXs[vi].x + 3;
const cx1 = vXs[vi + 1].x - 3;
const cw = cx1 - cx0;
if (cw < 48 || cw > dpi * 4.5) continue;
// Skip cells already covered by an existing candidate
if (candidates.some((c) => {
const mx = (c.bx0 + c.bx1) * 0.5;
const my = (c.by0 + c.by1) * 0.5;
return mx >= cx0 && mx <= cx1 && my >= cy0 && my <= cy1;
})) continue;
const cStats = countBoxInk(cx0, cy0, cx1, cy1);
if (cStats.colorInk < 36) continue;
const p1Cell = boxPass1Info(cx0, cy0, cx1, cy1);
if (p1Cell.text && p1Cell.conf >= 65) continue;
const lblCrop = tightCropNonColorInk(orientedBit, cx0, cy0, cx1, cy1, 8);
if (!lblCrop) continue;
probed++;
const lblRes = await backend.recognizeCell(upscaleBitImage2x(lblCrop.crop), { psm: 7, pageNo });
ocrMs += lblRes.ms;
const lblClean = lblRes.text.replace(/[:#]+$/, "").trim();
if (!lblClean) continue;
let matched: FormCellAnchorSpec | null = null;
for (const spec of FORM_CELL_ANCHORS) {
if (seenFields.has(spec.field)) continue;
if (spec.field === "fund" && /cent(?:re|er)|reserv/i.test(lblClean)) continue;
if (spec.field === "total" && /sub[- ]?total|sous[- ]?total/i.test(lblClean)) continue;
if (spec.labelRe.test(lblClean)) { matched = spec; break; }
}
if (!matched) continue;
seenFields.add(matched.field);
candidates.push({
spec: matched,
bx0: cx0,
by0: cy0,
bx1: cx1,
by1: cy1,
pass1Text: p1Cell.text,
pass1Conf: p1Cell.conf,
ink: cStats.ink,
});
}
}
}

if (candidates.length === 0) {
return { spans, cellRescues, reviewCrops, reocrCells, digitMlpCells, ocrMs };
}
candidates.sort((a, b) => b.spec.priority - a.spec.priority);
const chosen = candidates.slice(0, 8);
let nextSpans = [...spans];
const r3 = (v: number): number => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));

for (const cand of chosen) {
if (deadlineMs - Date.now() <= 8000) break;
const { crop: tightCell, colorInk: cellColorInk } = tightCropCell(orientedBit, cand.bx0, cand.by0, cand.bx1, cand.by1, 8);
// When colored pen strokes are present inside a shaded/noisy box, isolating pure colorInk eliminates gray-box edge halos
const penOnlyCell = cellColorInk >= 30 ? tightCropColorInk(orientedBit, cand.bx0, cand.by0, cand.bx1, cand.by1, 8) : null;
const ocrSourceCell = penOnlyCell ?? tightCell;
const upCell = upscaleBitImage2x(ocrSourceCell);
const res = await backend.recognizeCell(upCell, {
psm: 7,
whitelist: cand.spec.whitelist,
pageNo,
});
reocrCells++;
ocrMs += res.ms;
let bestText = res.text.trim();
let bestConf = res.conf;
let bestMethod = penOnlyCell ? "tesseract-psm7-pen" : "tesseract-psm7";

// Task 9: <3 ms pure-TS Handwritten Digit MLP fallback on numeric/money/date/code boxes
if (
cand.spec.numericKind !== "text" &&
(bestConf < 60 || !isCellValueValid(cand.spec.numericKind, bestText))
) {
const mlp = recognizeHandwrittenDigitsMlp(ocrSourceCell, cand.spec.numericKind);
if (
mlp.digits > 0 &&
isCellValueValid(cand.spec.numericKind, mlp.text) &&
(mlp.conf > bestConf + 5 || !isCellValueValid(cand.spec.numericKind, bestText))
) {
bestText = mlp.text;
bestConf = mlp.conf;
bestMethod = "digit-mlp";
digitMlpCells++;
}
}

const p1Valid = isCellValueValid(cand.spec.numericKind, cand.pass1Text);
const bestValid = isCellValueValid(cand.spec.numericKind, bestText);
if (bestValid && (bestConf > cand.pass1Conf || !p1Valid)) {
// Replace low-conf Pass 1 spans inside this box with the rescued value span
nextSpans = nextSpans.filter((sp) => {
const xc = pxOf(sp.x + sp.w * 0.5);
const yc = pxOf(sp.y + sp.h * 0.5);
return !(xc >= cand.bx0 && xc <= cand.bx1 && yc >= cand.by0 && yc <= cand.by1);
});
nextSpans.push({
page: pageNo,
x: cand.bx0 * scale,
y: cand.by0 * scale,
w: Math.max(4, (cand.bx1 - cand.bx0) * scale),
h: Math.max(6, (cand.by1 - cand.by0) * scale),
fontSize: Math.max(6, (cand.by1 - cand.by0) * scale * 0.72),
text: bestText,
conf: Math.round(bestConf),
source: "ocr",
});
cellRescues[cand.spec.field] = {
value: bestText,
conf: Math.round(bestConf),
method: bestMethod,
};
}

// Attach cropped PNG thumbnail for human 1-click review if cell stays low-confidence
const finalConf = bestValid ? bestConf : Math.max(cand.pass1Conf, bestConf);
const finalText = bestValid ? bestText : (bestText || cand.pass1Text);
if (finalConf < 65 || !bestValid) {
const thumb = encodeScaledGrayPngB64(tightCell, true, 240);
reviewCrops.push({
field: cand.spec.field,
page: pageNo,
box: [r3(cand.bx0 / W), r3(cand.by0 / H), r3(cand.bx1 / W), r3(cand.by1 / H)],
value: finalText,
conf: Math.round(finalConf),
method: bestMethod,
cropPngB64: thumb.b64,
needsReview: true,
});
}
}
return { spans: nextSpans, cellRescues, reviewCrops, reocrCells, digitMlpCells, ocrMs };
}
const LEN_START = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_START = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
function revBits(v: number, len: number): number {
let r = 0;
for (let i = 0; i < len; i++) r = (r << 1) | ((v >> i) & 1);
return r;
}
function deflateFixedZlib(raw: Uint8Array): Uint8Array {
const out = new Uint8Array(Math.max(256, Math.ceil(raw.length * 1.15) + 128));
let op = 0;
out[op++] = 0x78; // CMF
out[op++] = 0x9c; // FLG
let bitBuf = 0;
let bitCnt = 0;
const pushBits = (val: number, len: number): void => {
bitBuf |= (val & ((1 << len) - 1)) << bitCnt;
bitCnt += len;
while (bitCnt >= 8) {
out[op++] = bitBuf & 0xff;
bitBuf >>>= 8;
bitCnt -= 8;
}
};
const emitLitLen = (sym: number): void => {
if (sym <= 143) pushBits(revBits(0x30 + sym, 8), 8);
else if (sym <= 255) pushBits(revBits(0x190 + (sym - 144), 9), 9);
else if (sym <= 279) pushBits(revBits(sym - 256, 7), 7);
else pushBits(revBits(0xc0 + (sym - 280), 8), 8);
};
pushBits(1, 1);
pushBits(1, 2);
const head = new Int32Array(32768).fill(-1);
const n = raw.length;
let i = 0;
while (i < n) {
let bestLen = 0;
let bestDist = 0;
if (i + 3 <= n) {
const h = ((raw[i] << 10) ^ (raw[i + 1] << 5) ^ raw[i + 2]) & 32767;
const prev = head[h];
head[h] = i;
const dist = i - prev;
if (prev >= 0 && dist > 0 && dist <= 32768 && raw[prev] === raw[i] && raw[prev + 1] === raw[i + 1] && raw[prev + 2] === raw[i + 2]) {
const lim = Math.min(258, n - i);
let len = 3;
while (len < lim && raw[prev + len] === raw[i + len]) len++;
bestLen = len;
bestDist = dist;
}
}
if (bestLen >= 3) {
let li = 0;
while (li < 28 && bestLen >= LEN_START[li + 1]) li++;
emitLitLen(257 + li);
if (LEN_EXT[li] > 0) pushBits(bestLen - LEN_START[li], LEN_EXT[li]);
let di = 0;
while (di < 29 && bestDist >= DIST_START[di + 1]) di++;
pushBits(revBits(di, 5), 5);
if (DIST_EXT[di] > 0) pushBits(bestDist - DIST_START[di], DIST_EXT[di]);
for (let k = 1; k < bestLen && i + k + 2 < n; k++) {
const hk = ((raw[i + k] << 10) ^ (raw[i + k + 1] << 5) ^ raw[i + k + 2]) & 32767;
head[hk] = i + k;
}
i += bestLen;
} else {
emitLitLen(raw[i++]);
}
}
emitLitLen(256); // EOB
if (bitCnt > 0) out[op++] = bitBuf & 0xff;
const ad = adler32(raw);
out[op++] = (ad >>> 24) & 0xff;
out[op++] = (ad >>> 16) & 0xff;
out[op++] = (ad >>> 8) & 0xff;
out[op++] = ad & 0xff;
return out.subarray(0, op);
}
function writeU32BE(b: Uint8Array, off: number, v: number): void {
b[off] = (v >>> 24) & 0xff;
b[off + 1] = (v >>> 16) & 0xff;
b[off + 2] = (v >>> 8) & 0xff;
b[off + 3] = v & 0xff;
}
function makeChunk(type: string, data: Uint8Array): Uint8Array {
const out = new Uint8Array(12 + data.length);
writeU32BE(out, 0, data.length);
for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
out.set(data, 8);
const crc = crc32(out.subarray(4, 8 + data.length));
writeU32BE(out, 8 + data.length, crc);
return out;
}
function encodeScaledGrayPngB64(
img: BitImage | GrayImage,
isBit: boolean,
maxDim: number,
): { dw: number; dh: number; b64: string } {
const sw = img.width;
const sh = img.height;
const scale = Math.min(1, maxDim / Math.max(sw, sh));
const dw = Math.max(1, Math.round(sw * scale));
const dh = Math.max(1, Math.round(sh * scale));
const stride = dw + 1;
const scan = new Uint8Array(stride * dh);
const src = img.data;
for (let dy = 0; dy < dh; dy++) {
const sy0 = Math.floor((dy * sh) / dh);
const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * sh) / dh));
const rowOut = dy * stride;
scan[rowOut] = 0;
for (let dx = 0; dx < dw; dx++) {
const sx0 = Math.floor((dx * sw) / dw);
const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * sw) / dw));
let sum = 0;
let cnt = 0;
for (let sy = sy0; sy < sy1; sy++) {
const sr = sy * sw;
for (let sx = sx0; sx < sx1; sx++) {
const val = isBit ? (src[sr + sx] ? 0 : 255) : src[sr + sx];
sum += val;
cnt++;
}
}
scan[rowOut + 1 + dx] = Math.round(sum / Math.max(1, cnt));
}
}
const ihdr = new Uint8Array(13);
writeU32BE(ihdr, 0, dw);
writeU32BE(ihdr, 4, dh);
ihdr[8] = 8; // bit depth 8
ihdr[9] = 0; // grayscale
const cIHDR = makeChunk("IHDR", ihdr);
const cIDAT = makeChunk("IDAT", deflateFixedZlib(scan));
const cIEND = makeChunk("IEND", new Uint8Array(0));
const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
let p = 0;
png.set(sig, p); p += sig.length;
png.set(cIHDR, p); p += cIHDR.length;
png.set(cIDAT, p); p += cIDAT.length;
png.set(cIEND, p);
return { dw, dh, b64: bytesToB64(png) };
}
function encodeThumbnailPngBase64(img: BitImage | GrayImage, isBit: boolean, maxDim = 560): string {
if (img.width <= 0 || img.height <= 0) return "";
const dims = [maxDim, 420, 320, 240, 180, 140];
let best = "";
for (let i = 0; i < dims.length; i++) {
const cur = i === 0 ? maxDim : Math.min(maxDim, dims[i]);
if (i > 0 && cur >= dims[i - 1]) continue;
const { dw, dh, b64 } = encodeScaledGrayPngB64(img, isBit, cur);
const formatted = `${dw}x${dh};${b64}`;
if (formatted.length < 60000) return formatted;
best = "";
}
return best;
}
async function main(
workbook: ExcelScript.Workbook,
mode: string,
fileName: string,
pdfBase64: string,
engineJs?: string,
engineWasm?: string,
langEng?: string,
langFra?: string,
maxOcrPages?: number,
docType?: string,
): Promise<string> {
void workbook;
const t0 = Date.now();
try {
const opts = parseV3Options(mode, fileName, pdfBase64, maxOcrPages, docType);
const quick = tryQuickAriJsonOp(opts.fileName, t0);
if (quick !== null) return quick;
const pm = parseModeFlags(opts.mode);
if (pm.baseMode === "skip") {
return JSON.stringify({ schemaVersion: "3.0", engine: "v3-clean-sheet", ok: true, status: "skipped", code: "skipped" });
}
const ari = ariOpOfFileName(opts.fileName);
const tDec0 = Date.now();
const raw = decodeBase64Input(opts.rawBase64);
const fmt = detectFileFormat(raw);
const decMs = Date.now() - tDec0;
let pages: PageModel[] = [];
let needsOcrPages: number[] = [];
let natMs = 0;
if (fmt === "pdf") {
if (pm.baseMode === "plan") {
return buildFastNativeResult(opts, raw, t0);
}
const tNat0 = Date.now();
const nat = extractNativePdfPages(raw);
natMs = Date.now() - tNat0;
pages = nat.pages;
needsOcrPages = nat.needsOcrPages;
const targetNeedsOcr = pm.pageNum > 0
? (needsOcrPages.includes(pm.pageNum) || pm.manualRotDeg !== 0 || pm.tableMode)
: pm.pageList.length > 0
? pm.pageList.some((p) => needsOcrPages.includes(p))
: (needsOcrPages.length > 0 || pm.tableMode);
if (!targetNeedsOcr) {
return buildFastNativeResult(opts, raw, t0);
}
if (pm.hintNativeOnly && !engineJs) {
return JSON.stringify({
schemaVersion: "3.0",
ok: false,
status: "needs_ocr",
code: "needs_ocr",
pages: pages.length,
needsOcrPages,
});
}
} else if (fmt === "png" || fmt === "jpeg") {
if (pm.baseMode === "plan") {
return JSON.stringify({
schemaVersion: "3.0",
engine: "v3-clean-sheet",
ok: true,
status: "planned",
code: "planned",
format: fmt,
pages: 1,
file: { pages: 1 },
ocrPages: [1],
needsOcrPages: [1],
plan: [{ page: 1, method: "ocr" }],
});
}
pages = [{
page: 1,
width: 612,
height: 792,
rotate: 0,
method: "ocr",
conf: 0,
spans: [],
fields: [],
hasRaster: true,
imageCount: 1,
maskCount: 0,
rasterPieces: [],
}];
needsOcrPages = [1];
if (pm.hintNativeOnly && !engineJs) {
return JSON.stringify({
schemaVersion: "3.0",
ok: false,
status: "needs_ocr",
code: "needs_ocr",
format: fmt,
pages: 1,
});
}
} else {
return JSON.stringify({ schemaVersion: "3.0", ok: false, code: "not_pdf_or_image", message: "Unsupported binary format." });
}
const deadlineMs = t0 + (opts.timeBudgetMs || (ari === "R" ? 38000 : 42000));
const backend = new TesseractSimdBackend();
const tOcrInit0 = Date.now();
await backend.init({
engineJsB64: engineJs || "",
engineWasmB64: engineWasm || "",
langEngB64: langEng || "",
langFraB64: langFra || "",
lang: opts.lang,
});
let ocrMs = Date.now() - tOcrInit0;
let visionMs = 0;
const ariParts: AriReceiptPartMeta[] = [];
const samePageParts: AriReceiptPartMeta[] = [];
const allReviewCrops: ReviewCrop[] = [];
const allCellRescues: Record<string, CellRescueEntry> = {};
const visionStats: ScanVisionStats = {
removedHLines: 0,
removedVLines: 0,
colorInkPx: 0,
reocrCells: 0,
digitMlpCells: 0,
reviewCrops: 0,
};
let splitCount: number | undefined;
let nextPending: number | undefined;
let pictureNote = "";
const targetPageNos = pm.pageNum > 0
? [pm.pageNum]
: (opts.maxOcrPages && opts.maxOcrPages > 0 ? needsOcrPages.slice(0, opts.maxOcrPages) : needsOcrPages);
try {
for (let pIdx = 0; pIdx < targetPageNos.length; pIdx++) {
if (pIdx > 0 && deadlineMs - Date.now() < 1500) break;
const pNo = targetPageNos[pIdx];
const pModel = pages[pNo - 1];
if (!pModel) continue;
const tv0 = Date.now();
let bit: BitImage | null = null;
if (fmt === "png" || fmt === "jpeg") {
const rawGray: GrayImage = fmt === "png" ? decodePngToGray(raw) : decodeJpegToGray(raw);
const gray = normalizePhotoGray(rawGray, 2000);
pictureNote = fmt.toUpperCase();
const rawBit = adaptiveThresholdBradleyRoth(gray);
const inkEnh = extractColorInkMask(gray, rawBit);
visionStats.colorInkPx += inkEnh.colorInkPx;
bit = suppressDarkPhotoBorder(gray, inkEnh.bit);
} else {
const ex = extractPdfScanPage(pModel);
if (ex.bit) bit = ex.bit;
else if (ex.gray) {
const rawBit = adaptiveThresholdBradleyRoth(ex.gray);
const inkEnh = extractColorInkMask(ex.gray, rawBit);
visionStats.colorInkPx += inkEnh.colorInkPx;
bit = inkEnh.bit;
}
if (ex.kind === "mrc-ccitt") pictureNote = "MRC stitched";
}
if (!bit) continue;
if (pm.manualRotDeg) bit = rotateBit(bit, pm.manualRotDeg);
const tryAutoSplit = ari === "" && opts.profile === "auto" && !pm.tableMode;
const boxes = (ari === "R" || tryAutoSplit) && !pm.tableMode ? splitReceiptsFast(bit) : [];
visionMs += Date.now() - tv0;
const r3Norm = (v: number): number => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
if (ari === "R" && boxes.length >= 2) {
splitCount = boxes.length;
const allSpans: Span[] = [];
const startIdx = pm.part > 0 ? pm.part - 1 : Math.max(0, pm.from - 1);
const endIdx = pm.part > 0 ? Math.min(boxes.length, pm.part) : boxes.length;
let pageRotHint: number | undefined;
let lastSegMs = 0;
for (let i = startIdx; i < endIdx; i++) {
if (i > startIdx && deadlineMs - Date.now() < Math.max(6000, lastSegMs * 0.85)) {
nextPending = i + 1;
break;
}
const b = boxes[i];
const tvCrop0 = Date.now();
const cropped = cropBitImageMasked(bit, b, 18);
const inputBit = pm.manualRotDeg !== 0 ? deskewBitImage(cropped, 8).bit : cropped;
visionMs += Date.now() - tvCrop0;
const to0 = Date.now();
const res = await backend.recognize(inputBit, {
psm: 4,
pageNo: pNo,
allowRotate: pm.manualRotDeg === 0,
deadlineMs,
preferredDeg: pageRotHint,
skipGridRemoval: true,
});
ocrMs += Date.now() - to0;
lastSegMs = Date.now() - tvCrop0;
if (pm.manualRotDeg === 0 && res.conf >= 55 && docWordScore(res.text) >= 2) {
pageRotHint = res.turned;
}
visionStats.removedHLines += res.gridInfo.removedH;
visionStats.removedVLines += res.gridInfo.removedV;
const k = ariKindOf(res.text);
const pic = (k === "Receipt" || k === "Declaration" || opts.returnCrops)
? encodeThumbnailPngBase64(res.orientedBit, true, 560)
: "";
ariParts.push({
page: pNo,
part: i + 1,
parts: boxes.length,
box: b.boxStr,
boxNorm: [
r3Norm(b.x0 / Math.max(1, bit.width)),
r3Norm(b.y0 / Math.max(1, bit.height)),
r3Norm(b.x1 / Math.max(1, bit.width)),
r3Norm(b.y1 / Math.max(1, bit.height)),
],
turned: res.turned,
method: "ocr",
conf: res.conf,
text: fillBlankRunsWithFields(res.text, pModel.fields),
pic,
spans: res.spans,
width: res.widthPt,
height: res.heightPt,
});
for (const sp of res.spans) allSpans.push(sp);
}
pModel.spans = allSpans;
pModel.method = "ocr";
pModel.conf = ariParts.length > 0 ? ariParts[0].conf : 0;
} else {
interface AutoCropCand {
b: CropBox;
boxNorm: [number, number, number, number];
res: Awaited<ReturnType<TesseractSimdBackend["recognize"]>>;
text: string;
valid: boolean;
}
const mapAutoCandSpans = (candsToMap: AutoCropCand[], pageWPt: number, pageHPt: number): Span[] => {
const mapped: Span[] = [];
for (let idx = 0; idx < candsToMap.length; idx++) {
const c = candsToMap[idx];
const bx0Pt = c.boxNorm[0] * pageWPt;
const by0Pt = c.boxNorm[1] * pageHPt;
const bwPt = Math.max(1, (c.boxNorm[2] - c.boxNorm[0]) * pageWPt);
const bhPt = Math.max(1, (c.boxNorm[3] - c.boxNorm[1]) * pageHPt);
const sx = bwPt / Math.max(1, c.res.widthPt);
const sy = bhPt / Math.max(1, c.res.heightPt);
for (const sp of c.res.spans) {
mapped.push({
...sp,
x: bx0Pt + sp.x * sx,
y: by0Pt + sp.y * sy,
w: sp.w * sx,
h: sp.h * sy,
});
}
}
return mapped;
};
let autoCands: AutoCropCand[] = [];
let handledAutoSplit = false;
if (tryAutoSplit && boxes.length >= 2 && boxes.length <= 8 && deadlineMs - Date.now() > 4000) {
let validCount = 0;
let autoRotHint: number | undefined;
let lastSegMs = 0;
for (let i = 0; i < boxes.length; i++) {
if (i > 0 && deadlineMs - Date.now() < Math.max(6000, lastSegMs * 0.85)) break;
const b = boxes[i];
const tvCrop0 = Date.now();
const cropped = cropBitImageMasked(bit, b, 18);
const inputBit = pm.manualRotDeg !== 0 ? deskewBitImage(cropped, 8).bit : cropped;
visionMs += Date.now() - tvCrop0;
const to0 = Date.now();
const res = await backend.recognize(inputBit, {
psm: 4,
pageNo: pNo,
allowRotate: pm.manualRotDeg === 0,
deadlineMs,
preferredDeg: autoRotHint,
skipGridRemoval: true,
});
ocrMs += Date.now() - to0;
lastSegMs = Date.now() - tvCrop0;
if (pm.manualRotDeg === 0 && res.conf >= 55 && docWordScore(res.text) >= 2) {
autoRotHint = res.turned;
}
visionStats.removedHLines += res.gridInfo.removedH;
visionStats.removedVLines += res.gridInfo.removedV;
const txt = fillBlankRunsWithFields(res.text, pModel.fields);
const partGraph = buildPartPageGraph(pNo, res.spans, res.widthPt, res.heightPt, "ocr", res.conf, txt, res.turned);
const valid = isStandaloneReceiptSegment(partGraph);
if (valid) validCount++;
autoCands.push({
b,
boxNorm: [
r3Norm(b.x0 / Math.max(1, bit.width)),
r3Norm(b.y0 / Math.max(1, bit.height)),
r3Norm(b.x1 / Math.max(1, bit.width)),
r3Norm(b.y1 / Math.max(1, bit.height)),
],
res,
text: txt,
valid,
});
}
const combinedTxt = autoCands.map((c) => c.text).join("\n");
if (validCount >= 2 && !isWholePageNonReceiptForm(combinedTxt)) {
const kept = autoCands.filter((c) => c.valid);
const pageWPt = (bit.width * 72) / Math.max(72, bit.dpi || 180);
const pageHPt = (bit.height * 72) / Math.max(72, bit.dpi || 180);
let confSum = 0;
for (let idx = 0; idx < kept.length; idx++) {
const c = kept[idx];
confSum += c.res.conf;
const pic = encodeThumbnailPngBase64(c.res.orientedBit, true, 440);
samePageParts.push({
page: pNo,
part: idx + 1,
parts: kept.length,
box: c.b.boxStr,
boxNorm: c.boxNorm,
turned: c.res.turned,
method: "ocr",
conf: c.res.conf,
text: c.text,
pic,
spans: c.res.spans,
width: c.res.widthPt,
height: c.res.heightPt,
});
}
pModel.spans = mapAutoCandSpans(kept, pageWPt, pageHPt);
pModel.method = "ocr";
pModel.conf = kept.length > 0 ? confSum / kept.length : 0;
pModel.width = pageWPt;
pModel.height = pageHPt;
splitCount = (splitCount || 0) + kept.length;
handledAutoSplit = true;
}
}
if (!handledAutoSplit && autoCands.length > 0 && deadlineMs - Date.now() < 8000) {
const pageWPt = (bit.width * 72) / Math.max(72, bit.dpi || 180);
const pageHPt = (bit.height * 72) / Math.max(72, bit.dpi || 180);
let confSum = 0;
for (const c of autoCands) confSum += c.res.conf;
pModel.spans = mapAutoCandSpans(autoCands, pageWPt, pageHPt);
pModel.method = "ocr";
pModel.conf = confSum / autoCands.length;
pModel.width = pageWPt;
pModel.height = pageHPt;
} else if (!handledAutoSplit) {
const tvDesk0 = Date.now();
const targetBit = ari === "R" && boxes.length === 1
? cropBitImageMasked(bit, boxes[0], 18)
: bit;
const deskewed = pm.manualRotDeg !== 0 ? deskewBitImage(targetBit, 8).bit : targetBit;
visionMs += Date.now() - tvDesk0;
const to0 = Date.now();
const res = await backend.recognize(deskewed, {
psm: pm.tableMode || ari === "S" ? 6 : 3,
pageNo: pNo,
allowRotate: pm.manualRotDeg === 0,
deadlineMs,
});
ocrMs += Date.now() - to0;
visionStats.removedHLines += res.gridInfo.removedH;
visionStats.removedVLines += res.gridInfo.removedV;
let finalSpans = res.spans;
if (ari !== "S" && deadlineMs - Date.now() > 10000) {
const cellPass = await reocrHandwrittenFormCells(
backend,
res.orientedBit,
res.spans,
res.gridInfo,
pNo,
deadlineMs,
);
finalSpans = cellPass.spans;
ocrMs += cellPass.ocrMs;
visionStats.reocrCells += cellPass.reocrCells;
visionStats.digitMlpCells += cellPass.digitMlpCells;
for (const rc of cellPass.reviewCrops) allReviewCrops.push(rc);
for (const k of Object.keys(cellPass.cellRescues)) {
if (!allCellRescues[k] || cellPass.cellRescues[k].conf > allCellRescues[k].conf) {
allCellRescues[k] = cellPass.cellRescues[k];
}
}
}
pModel.spans = finalSpans;
pModel.method = "ocr";
pModel.conf = res.conf;
pModel.rotate = res.turned;
pModel.width = res.widthPt;
pModel.height = res.heightPt;
if (ari === "R") {
const fullText = fillBlankRunsWithFields(res.text, pModel.fields);
const k = ariKindOf(fullText);
const pic = (k === "Receipt" || k === "Declaration" || opts.returnCrops)
? encodeThumbnailPngBase64(res.orientedBit, true, 560)
: "";
ariParts.push({
page: pNo,
turned: res.turned,
method: "ocr",
conf: res.conf,
text: fullText,
pic,
spans: finalSpans,
width: res.widthPt,
height: res.heightPt,
});
}
}
}
}
} finally {
await backend.dispose();
}
visionStats.reviewCrops = allReviewCrops.length;
const graph = buildLayoutGraph(pages);
for (const pmEntry of pages) {
if (pmEntry.fields.length > 0) {
const curT = graph.pageText.get(pmEntry.page) || "";
const filled = fillBlankRunsWithFields(curT, pmEntry.fields);
if (filled !== curT) graph.pageText.set(pmEntry.page, filled);
}
}
graph.fullText = pages.map((p) => graph.pageText.get(p.page) || "").filter((x) => Boolean(x)).join("\n");
const now = Date.now();
const env = buildEnvelope(
graph,
opts,
{
totalMs: now - t0,
decodeMs: decMs,
nativeMs: natMs,
visionMs,
ocrMs,
extractMs: Math.max(0, now - t0 - decMs - natMs - visionMs - ocrMs),
ocrUsed: true,
pagesProcessed: targetPageNos.length,
spansExtracted: pages.reduce((a, p) => a + p.spans.length, 0),
},
{
ariParts,
samePageParts: samePageParts.length > 0 ? samePageParts : undefined,
totalPageCount: pages.length,
splitCount,
nextPending,
stitchedNote: pictureNote === "MRC stitched" ? "MRC stitched" : "",
pictureNote,
flags: pm.flags,
reviewCrops: allReviewCrops.length > 0 ? allReviewCrops : undefined,
cellRescues: Object.keys(allCellRescues).length > 0 ? allCellRescues : undefined,
visionStats,
},
);
return JSON.stringify(env);
} catch (e) {
return JSON.stringify({
schemaVersion: "3.0",
ok: false,
code: "internal",
message: String(e),
readMs: Date.now() - t0,
});
}
}
