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
}
interface BitImage {
width: number;
height: number;
dpi: number;
data: Uint8Array;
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
for (let dy = dyStart; dy < dyEnd; dy++) {
const fy = flipY ? 1 - (dy + 0.5) / dh : (dy + 0.5) / dh;
const sy = Math.max(0, Math.min(dec.h - 1, Math.floor(fy * dec.h)));
const srcRow = sy * dec.w;
const dstRow = (Yt + dy) * W + X0;
for (let dx = dxStart; dx < dxEnd; dx++) {
const fx = flipX ? 1 - (dx + 0.5) / dw : (dx + 0.5) / dw;
const sx = Math.max(0, Math.min(dec.w - 1, Math.floor(fx * dec.w)));
if (dec.bits[srcRow + sx] === 1) {
if (canvas[dstRow + dx] === 0) painted++;
canvas[dstRow + dx] = 1;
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
function rotateGray(g: GrayImage, exifOrientOrDeg: number): GrayImage {
let o = exifOrientOrDeg;
if (o === 90) o = 6;
else if (o === 180) o = 3;
else if (o === 270) o = 8;
if (o <= 1 || o > 8) return g;
const w = g.width;
const h = g.height;
const swap = o >= 5;
const nw = swap ? h : w;
const nh = swap ? w : h;
const out = new Uint8Array(nw * nh);
const src = g.data;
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
return { width: nw, height: nh, dpi: g.dpi, data: out };
}
function rotateBit(b: BitImage, deg: number): BitImage {
const norm = ((deg % 360) + 360) % 360;
if (norm === 0) return b;
const rotG = rotateGray({ width: b.width, height: b.height, dpi: b.dpi, data: b.data }, norm);
return { width: rotG.width, height: rotG.height, dpi: b.dpi, data: rotG.data };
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
const lum = p3 + 2 < plte.length ? Math.round((plte[p3] * 299 + plte[p3 + 1] * 587 + plte[p3 + 2] * 114) / 1000) : 0;
const alpha = trns && s < trns.length ? trns[s] : 255;
gray[ob + x] = alpha === 255 ? lum : Math.round((lum * alpha + 255 * (255 - alpha)) / 255);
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
const lum = p3 + 2 < plte.length ? Math.round((plte[p3] * 299 + plte[p3 + 1] * 587 + plte[p3 + 2] * 114) / 1000) : 0;
const alpha = trns && s < trns.length ? trns[s] : 255;
gray[ob + x] = alpha === 255 ? lum : Math.round((lum * alpha + 255 * (255 - alpha)) / 255);
} else if (ctype === 4) {
const a = raw[p + 1];
gray[ob + x] = a === 255 ? raw[p] : Math.round((raw[p] * a + 255 * (255 - a)) / 255);
} else {
const lum = (raw[p] * 299 + raw[p + 1] * 587 + raw[p + 2] * 114) / 1000;
const a = ctype === 6 ? raw[p + 3] : 255;
gray[ob + x] = a === 255 ? Math.round(lum) : Math.round((lum * a + 255 * (255 - a)) / 255);
}
} else if (bpc === 16) {
const p = rb + x * comps * 2;
if (ctype === 0) gray[ob + x] = raw[p];
else if (ctype === 4) {
const a = raw[p + 2];
gray[ob + x] = Math.round((raw[p] * a + 255 * (255 - a)) / 255);
} else {
const lum = (raw[p] * 299 + raw[p + 2] * 587 + raw[p + 4] * 114) / 1000;
const a = ctype === 6 ? raw[p + 6] : 255;
gray[ob + x] = a === 255 ? Math.round(lum) : Math.round((lum * a + 255 * (255 - a)) / 255);
}
}
}
}
return { width: w, height: h, dpi, data: gray };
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
}
const comps: CompSpec[] = [];
let maxH = 1, maxV = 1;
let yOut: Uint8Array | null = null;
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
comps.push({ id: src[p], h, v, qId: src[p + 2] & 3, dcId: 0, acId: 0, blocks: null, hBlocks: 0, vBlocks: 0, pred: 0 });
}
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
for (const c of comps) {
if (c.hBlocks === 0) {
c.hBlocks = mcuCols * c.h;
c.vBlocks = mcuRows * c.v;
if (progressive && c === comps[0]) {
c.blocks = Array.from({ length: c.hBlocks * c.vBlocks }, () => new Int32Array(64));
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
const yComp = comps[0];
if (!progressive) {
let mcusDone = 0;
for (let my = 0; my < mcuRows && !hitMarker; my++) {
for (let mx = 0; mx < mcuCols && !hitMarker; mx++) {
if (restartInterval > 0 && mcusDone > 0 && mcusDone % restartInterval === 0) handleRestart();
for (const c of scanComps) {
const isY = c === yComp;
const dcT = hDc[c.dcId];
const acT = hAc[c.acId];
const qT = qTables[c.qId];
for (let vy = 0; vy < c.v; vy++) {
for (let vx = 0; vx < c.h; vx++) {
const sDc = decodeSym(dcT) & 15;
c.pred += extend(readBits(sDc), sDc);
if (isY) tmpBlk.fill(0);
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
if (isY && k < 64) tmpBlk[ZIGZAG[k]] = acVal;
k++;
}
if (isY) idct8x8ToY(tmpBlk, qT, yOut, mx * c.h + vx, my * c.v + vy, width, height);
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
const isY = c === yComp;
const vRep = interleaved ? c.v : 1;
const hRep = interleaved ? c.h : 1;
const dcT = hDc[c.dcId];
const acT = hAc[c.acId];
for (let vy = 0; vy < vRep; vy++) {
for (let vx = 0; vx < hRep; vx++) {
const bx = interleaved ? rx * c.h + vx : rx;
const by = interleaved ? ry * c.v + vy : ry;
const blk = isY && c.blocks && by * c.hBlocks + bx < c.blocks.length ? c.blocks[by * c.hBlocks + bx] : null;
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
if (progressive && comps[0]?.blocks) {
const yC = comps[0];
const yBlocks = yC.blocks;
if (yBlocks) {
const qT = qTables[yC.qId];
for (let by = 0; by < yC.vBlocks; by++) {
for (let bx = 0; bx < yC.hBlocks; bx++) {
idct8x8ToY(yBlocks[by * yC.hBlocks + bx], qT, yOut, bx, by, width, height);
}
}
}
}
return rotateGray({ width: Math.max(1, width), height: Math.max(1, height), dpi: dpi || 200, data: yOut }, orient);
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
const data = p.rawStream;
const inv = p.decodeInvert;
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
else if (bc === 3) g = ((p.palette[po] ?? 0) * 299 + (p.palette[po + 1] ?? 0) * 587 + (p.palette[po + 2] ?? 0) * 114) / 1000;
else g = 255 - Math.min(255, ((p.palette[po] ?? 0) * 299 + (p.palette[po + 1] ?? 0) * 587 + (p.palette[po + 2] ?? 0) * 114) / 1000 + (p.palette[po + 3] ?? 0));
} else if (comps === 1) {
g = scaleSample(sampleRaw(y, x));
if (inv) g = 255 - g;
} else if (comps === 3) {
const r = scaleSample(sampleRaw(y, x * 3));
const gg = scaleSample(sampleRaw(y, x * 3 + 1));
const b = scaleSample(sampleRaw(y, x * 3 + 2));
g = (r * 299 + gg * 587 + b * 114) / 1000;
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
return { bit: null, gray: { width: w, height: h, dpi, data: out } };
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
return estDpi === gray.dpi ? gray : { width: sw, height: sh, dpi: estDpi, data: gray.data };
}
const scale = maxDim / maxS;
const dw = Math.max(1, Math.round(sw * scale));
const dh = Math.max(1, Math.round(sh * scale));
const out = new Uint8Array(dw * dh);
const src = gray.data;
for (let dy = 0; dy < dh; dy++) {
const sy0 = Math.floor((dy * sh) / dh);
const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) * sh) / dh));
const dRow = dy * dw;
for (let dx = 0; dx < dw; dx++) {
const sx0 = Math.floor((dx * sw) / dw);
const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) * sw) / dw));
let sum = 0;
let cnt = 0;
for (let sy = sy0; sy < sy1; sy++) {
const sRow = sy * sw;
for (let sx = sx0; sx < sx1; sx++) { sum += src[sRow + sx]; cnt++; }
}
out[dRow + dx] = Math.round(sum / Math.max(1, cnt));
}
}
const estDpi = Math.max(150, Math.min(300, Math.round(Math.max(dw, dh) / 11)));
return { width: dw, height: dh, dpi: estDpi, data: out };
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
let x0 = W, y0 = H, x1 = 0, y1 = 0;
for (let y = 0; y < H; y++) {
const cy = Math.min(sh - 1, y >> 2);
const row = y * W;
for (let x = 0; x < W; x++) {
const cx = Math.min(sw - 1, x >> 2);
if (bg2[cy * sw + cx]) {
out[row + x] = 0;
} else {
if (x < x0) x0 = x;
if (x > x1) x1 = x;
if (y < y0) y0 = y;
if (y > y1) y1 = y;
}
}
}
const cleaned: BitImage = { width: W, height: H, dpi: bit.dpi, data: out };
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
const r = Math.max(12, Math.min(36, Math.round(Math.min(w, h) / 24)));
const minDelta = 10;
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
const threshVal = sum * 0.86;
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
for (let y = 0; y < ch; y++) {
const sy = y0 + y;
if (sy < 0 || sy >= bit.height) continue;
const sRow = sy * bit.width;
const dRow = (y + pad) * nw + pad;
for (let x = 0; x < cw; x++) {
const sx = x0 + x;
if (sx >= 0 && sx < bit.width) out[dRow + x] = bit.data[sRow + sx];
}
}
return { width: nw, height: nh, dpi: bit.dpi, data: out };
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
function splitReceiptsFast(bit: BitImage): CropBox[] {
const ds = downsample4x(bit);
const rawBoxes = segmentSubRecursive(ds.data, ds.w, 0, 0, ds.w, ds.h, bit.dpi / 4, 0);
const refined: CropBox[] = [];
for (const rb of rawBoxes) {
const b = refineFullResBox(bit, rb.x0, rb.y0, rb.x1, rb.y1);
if (b) refined.push(b);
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
for (let y = 0; y < bh; y++) {
const dy = y - oy;
for (let x = 0; x < bw; x++) {
const dx = x - ox;
const sx = Math.round(dx * cos + dy * sin + ox);
const sy = Math.round(-dx * sin + dy * cos + oy);
if (sx >= 0 && sx < bw && sy >= 0 && sy < bh) out[y * bw + x] = src[sy * bw + sx];
}
}
return { bit: { width: bw, height: bh, dpi: bit.dpi, data: out }, angleDeg: bestDeg };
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
return vEnergy > hEnergy * 1.45 ? 90 : 0;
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
}
interface OcrResult {
text: string;
conf: number;
turned: number;
spans: Span[];
orientedBit: BitImage;
widthPt: number;
heightPt: number;
ms: number;
}
interface OcrBackend {
init(assets: OcrAssets): Promise<void>;
recognize(img: BitImage, opts?: OcrRecognizeOpts): Promise<OcrResult>;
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
private runPass(bit: BitImage, psm: number, pageNo: number): { text: string; conf: number; spans: Span[]; padded: BitImage; ms: number } {
if (!this.mod || !this.api) throw new Error("ocr_not_initialized");
const t0 = Date.now();
const padded = ensureWhiteBorder(bit, 16);
const p4 = packBitImageToP4(padded);
this.api.SetVariable("tessedit_pageseg_mode", String(psm));
this.api.SetVariable("user_defined_dpi", String(padded.dpi));
this.mod.FS.writeFile("/input", p4);
const rc = this.api.SetImageFile(1, 0);
if (rc === 1) throw new Error("ocr_image_invalid");
this.api.Recognize(null);
const rawText = (this.api.GetUTF8Text() || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const tsv = this.api.GetTSVText(0) || "";
const conf = this.api.MeanTextConf();
this.api.Clear();
try { this.mod.FS.unlink("/input"); } catch { /* ignore */ }
const spans = parseTsvToSpans(tsv, pageNo, padded.dpi);
return { text: rawText, conf, spans, padded, ms: Date.now() - t0 };
}
async recognize(img: BitImage, opts?: OcrRecognizeOpts): Promise<OcrResult> {
const t0 = Date.now();
const psm = opts?.psm ?? 3;
const pageNo = opts?.pageNo ?? 1;
const allowRot = opts?.allowRotate !== false;
const deadline = opts?.deadlineMs ?? (t0 + 60000);
const sideHint = allowRot ? classifyOrientation90(img) : 0;
const isLandscape = img.width > img.height * 1.15;
const initDeg = sideHint === 90 ? 90 : 0;
const prepBit = (deg: number): BitImage => {
const rot = deg === 0 ? img : rotateBit(img, deg);
return allowRot ? deskewBitImage(rot, 8).bit : rot;
};
const firstImg = prepBit(initDeg);
const first = this.runPass(firstImg, psm, pageNo);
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
q: qualityOf(first.text, first.conf),
};
const needsRetry =
allowRot &&
(best.conf < 68 ||
ariLooksUpsideDown(best.text) > 0 ||
best.text.replace(/\s+/g, "").length < 40 ||
(best.conf < 85 && docWordScore(best.text) < 3) ||
(isLandscape && initDeg === 0 && docWordScore(best.text) < 6));
if (needsRetry) {
const cands = sideHint === 90
? [270, 0, 180]
: isLandscape
? [90, 270, 180]
: (best.conf < 50 || ariLooksUpsideDown(best.text) === 0 ? [90, 270, 180] : [180, 90, 270]);
for (const deg of cands) {
if (deg === initDeg) continue;
if (deadline - Date.now() < Math.max(600, first.ms * 0.9)) break;
const rotImg = prepBit(deg);
const r = this.runPass(rotImg, psm, pageNo);
const rq = qualityOf(r.text, r.conf);
if (rq > best.q + 6) {
best = {
text: r.text,
conf: r.conf,
turned: deg,
spans: r.spans,
orientedBit: r.padded,
q: rq,
};
}
if (best.conf >= 75 && docWordScore(best.text) >= 6 && best.text.replace(/\s+/g, "").length >= 120) break;
}
}
const scale = 72 / Math.max(72, best.orientedBit.dpi);
return {
text: best.text,
conf: best.conf,
turned: best.turned,
spans: best.spans,
orientedBit: best.orientedBit,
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
const deadlineMs = t0 + (opts.timeBudgetMs || 75000);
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
let splitCount: number | undefined;
let nextPending: number | undefined;
let pictureNote = "";
const targetPageNos = pm.pageNum > 0
? [pm.pageNum]
: (opts.maxOcrPages && opts.maxOcrPages > 0 ? needsOcrPages.slice(0, opts.maxOcrPages) : needsOcrPages);
try {
for (const pNo of targetPageNos) {
if (deadlineMs - Date.now() < 1500) break;
const pModel = pages[pNo - 1];
if (!pModel) continue;
const tv0 = Date.now();
let bit: BitImage | null = null;
if (fmt === "png" || fmt === "jpeg") {
const rawGray: GrayImage = fmt === "png" ? decodePngToGray(raw) : decodeJpegToGray(raw);
const gray = normalizePhotoGray(rawGray, 2000);
pictureNote = fmt.toUpperCase();
bit = suppressDarkPhotoBorder(gray, adaptiveThresholdBradleyRoth(gray));
} else {
const ex = extractPdfScanPage(pModel);
if (ex.bit) bit = ex.bit;
else if (ex.gray) bit = adaptiveThresholdBradleyRoth(ex.gray);
if (ex.kind === "mrc-ccitt") pictureNote = "MRC stitched";
}
if (!bit) continue;
if (pm.manualRotDeg) bit = rotateBit(bit, pm.manualRotDeg);
const boxes = ari === "R" && !pm.tableMode ? splitReceiptsFast(bit) : [];
visionMs += Date.now() - tv0;
if (ari === "R" && boxes.length >= 2) {
splitCount = boxes.length;
const allSpans: Span[] = [];
const startIdx = pm.part > 0 ? pm.part - 1 : Math.max(0, pm.from - 1);
const endIdx = pm.part > 0 ? Math.min(boxes.length, pm.part) : boxes.length;
for (let i = startIdx; i < endIdx; i++) {
if (i > startIdx && deadlineMs - Date.now() < 2000) {
nextPending = i + 1;
break;
}
const b = boxes[i];
const tvCrop0 = Date.now();
const cropped = cropBitImage(bit, b.x0, b.y0, b.x1, b.y1, 18);
const deskewed = deskewBitImage(cropped, 8).bit;
visionMs += Date.now() - tvCrop0;
const to0 = Date.now();
const res = await backend.recognize(deskewed, {
psm: 4,
pageNo: pNo,
allowRotate: pm.manualRotDeg === 0,
deadlineMs,
});
ocrMs += Date.now() - to0;
const k = ariKindOf(res.text);
const pic = (k === "Receipt" || k === "Declaration" || opts.returnCrops)
? encodeThumbnailPngBase64(res.orientedBit, true, 560)
: "";
ariParts.push({
page: pNo,
part: i + 1,
parts: boxes.length,
box: b.boxStr,
turned: res.turned,
method: "ocr",
conf: res.conf,
text: fillBlankRunsWithFields(res.text, pModel.fields),
pic,
});
for (const sp of res.spans) allSpans.push(sp);
}
pModel.spans = allSpans;
pModel.method = "ocr";
pModel.conf = ariParts.length > 0 ? ariParts[0].conf : 0;
} else {
const tvDesk0 = Date.now();
const targetBit = boxes.length === 1
? cropBitImage(bit, boxes[0].x0, boxes[0].y0, boxes[0].x1, boxes[0].y1, 18)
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
pModel.spans = res.spans;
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
});
}
}
}
} finally {
await backend.dispose();
}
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
totalPageCount: pages.length,
splitCount,
nextPending,
stitchedNote: pictureNote === "MRC stitched" ? "MRC stitched" : "",
pictureNote,
flags: pm.flags,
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
