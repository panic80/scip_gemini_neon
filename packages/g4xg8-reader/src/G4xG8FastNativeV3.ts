// G4xG8FastNativeV3 — Clean-Sheet v3 (Zero v1 / Zero SVG / Zero External Network)
const B64_ABC =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LUT = /* @__PURE__ */ (() => {
  const t = new Int16Array(256);
  t.fill(-1);
  for (let i = 0; i < 64; i++) t[B64_ABC.charCodeAt(i)] = i;
  t[45] = 62; // '-' base64url
  t[95] = 63; // '_' base64url
  return t;
})();
const CRC_LUT = /* @__PURE__ */ (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
class ByteWriter {
  buf: Uint8Array;
  len: number;
  constructor(cap = 256) {
    this.buf = new Uint8Array(Math.max(16, cap | 0));
    this.len = 0;
  }
  ensure(extra: number): void {
    const need = this.len + extra;
    if (need <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < need) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  push(b: number): void {
    if (this.len >= this.buf.length) this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }
  pushBytes(src: Uint8Array): void {
    this.ensure(src.length);
    this.buf.set(src, this.len);
    this.len += src.length;
  }
  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}
function b64ToBytes(s: string): Uint8Array {
  const clean =
    s.indexOf(",") >= 0 && s.startsWith("data:")
      ? s.slice(s.indexOf(",") + 1)
      : s;
  const n = clean.length;
  const out = new Uint8Array(((n * 3) >> 2) + 4);
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < n; i++) {
    const c = clean.charCodeAt(i);
    if (c > 255) continue;
    const v = B64_LUT[c];
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >>> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}
function bytesToB64(b: Uint8Array): string {
  const parts: string[] = [];
  const stride = 3 * 4096;
  for (let start = 0; start < b.length; start += stride) {
    const end = Math.min(b.length, start + stride);
    let chunk = "";
    for (let i = start; i < end; i += 3) {
      const a0 = b[i];
      const a1 = i + 1 < end ? b[i + 1] : 0;
      const a2 = i + 2 < end ? b[i + 2] : 0;
      const t = (a0 << 16) | (a1 << 8) | a2;
      chunk +=
        B64_ABC.charAt((t >> 18) & 63) +
        B64_ABC.charAt((t >> 12) & 63) +
        (i + 1 < end ? B64_ABC.charAt((t >> 6) & 63) : "=") +
        (i + 2 < end ? B64_ABC.charAt(t & 63) : "=");
    }
    parts.push(chunk);
  }
  return parts.join("");
}
function utf8Decode(b: Uint8Array): string {
  const parts: string[] = [];
  const chunk: number[] = [];
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i++];
    let cp = 0xfffd;
    if (c < 0x80) {
      cp = c;
    } else if (c >= 0xc2 && c < 0xe0 && i < n) {
      cp = ((c & 0x1f) << 6) | (b[i++] & 0x3f);
    } else if (c >= 0xe0 && c < 0xf0 && i + 1 < n) {
      cp = ((c & 0x0f) << 12) | ((b[i] & 0x3f) << 6) | (b[i + 1] & 0x3f);
      i += 2;
    } else if (c >= 0xf0 && c < 0xf5 && i + 2 < n) {
      cp =
        ((c & 0x07) << 18) |
        ((b[i] & 0x3f) << 12) |
        ((b[i + 1] & 0x3f) << 6) |
        (b[i + 2] & 0x3f);
      i += 3;
    }
    if (cp > 0xffff) {
      cp -= 0x10000;
      chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      chunk.push(cp);
    }
    if (chunk.length >= 4096) {
      parts.push(String.fromCharCode(...chunk));
      chunk.length = 0;
    }
  }
  if (chunk.length > 0) parts.push(String.fromCharCode(...chunk));
  return parts.join("");
}
function utf8Encode(s: string): Uint8Array {
  const out = new ByteWriter(s.length + 16);
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6));
      out.push(0x80 | (c & 63));
    } else if (c < 0x10000) {
      out.push(0xe0 | (c >> 12));
      out.push(0x80 | ((c >> 6) & 63));
      out.push(0x80 | (c & 63));
    } else {
      out.push(0xf0 | (c >> 18));
      out.push(0x80 | ((c >> 12) & 63));
      out.push(0x80 | ((c >> 6) & 63));
      out.push(0x80 | (c & 63));
    }
  }
  return out.toUint8Array();
}
function latin1(b: Uint8Array, start = 0, end = b.length): string {
  const parts: string[] = [];
  for (let off = start; off < end; off += 4096) {
    const hi = Math.min(end, off + 4096);
    const codes = new Array<number>(hi - off);
    for (let i = off; i < hi; i++) codes[i - off] = b[i];
    parts.push(String.fromCharCode(...codes));
  }
  return parts.join("");
}
function asciiBytes(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}
function crc32(b: Uint8Array, init = 0): number {
  let c = (init ^ 0xffffffff) >>> 0;
  for (let i = 0; i < b.length; i++) c = CRC_LUT[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function adler32(b: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const n = b.length;
  for (let i = 0; i < n;) {
    const lim = Math.min(n, i + 5550);
    for (; i < lim; i++) {
      s1 += b[i];
      s2 += s1;
    }
    s1 %= 65521;
    s2 %= 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}
const LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258,
]);
const LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5,
  5, 5, 0,
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11,
  11, 12, 12, 13, 13,
]);
const CLEN_ORDER = new Uint8Array([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
]);
interface HuffTree {
  counts: Uint16Array;
  symbols: Uint16Array;
  lut: Int32Array;
}
function buildHuffTree(
  lengths: Uint8Array,
  off: number,
  num: number,
): HuffTree {
  const counts = new Uint16Array(16);
  const symbols = new Uint16Array(Math.max(num, 288));
  const lut = new Int32Array(512);
  for (let i = 0; i < num; i++) counts[lengths[off + i]]++;
  counts[0] = 0;
  const offs = new Uint16Array(16);
  const nextCode = new Uint16Array(16);
  let sum = 0;
  let code = 0;
  for (let bits = 1; bits < 16; bits++) {
    offs[bits] = sum;
    sum += counts[bits];
    code = (code + counts[bits - 1]) << 1;
    nextCode[bits] = code;
  }
  for (let sym = 0; sym < num; sym++) {
    const len = lengths[off + sym];
    if (len === 0) continue;
    symbols[offs[len]++] = sym;
    if (len <= 9) {
      const c = nextCode[len]++;
      let rev = 0;
      for (let b = 0; b < len; b++) rev = (rev << 1) | ((c >>> b) & 1);
      const val = (sym << 4) | len;
      const step = 1 << len;
      for (let idx = rev; idx < 512; idx += step) lut[idx] = val;
    }
  }
  return { counts, symbols, lut };
}
const FIXED_LIT = /* @__PURE__ */ (() => {
  const l = new Uint8Array(288);
  l.fill(8, 0, 144);
  l.fill(9, 144, 256);
  l.fill(7, 256, 280);
  l.fill(8, 280, 288);
  return buildHuffTree(l, 0, 288);
})();
const FIXED_DIST = /* @__PURE__ */ (() => {
  const d = new Uint8Array(30);
  d.fill(5);
  return buildHuffTree(d, 0, 30);
})();
function inflateRaw(src: Uint8Array, start = 0, sizeHint = 0): Uint8Array {
  let pos = start;
  const end = src.length;
  let bitBuf = 0;
  let bitCnt = 0;
  const out = new ByteWriter(sizeHint > 0 ? sizeHint : src.length * 4 + 64);
  const fillBits = (): void => {
    while (bitCnt <= 24 && pos < end) {
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
  };
  const nextBit = (): number => {
    if (bitCnt === 0) {
      if (pos >= end) throw new Error("inflate_eof");
      bitBuf = src[pos++];
      bitCnt = 8;
    }
    const b = bitBuf & 1;
    bitBuf >>>= 1;
    bitCnt--;
    return b;
  };
  const readBits = (n: number): number => {
    if (n === 0) return 0;
    fillBits();
    if (bitCnt < n) throw new Error("inflate_eof");
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const readSym = (t: HuffTree): number => {
    fillBits();
    if (bitCnt > 0) {
      const e = t.lut[bitBuf & 511];
      const l = e & 15;
      if (l > 0 && l <= bitCnt) {
        bitBuf >>>= l;
        bitCnt -= l;
        return e >>> 4;
      }
    }
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= nextBit();
      const count = t.counts[len];
      if (code - count < first) return t.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error("inflate_bad_huff");
  };
  let last = 0;
  do {
    last = nextBit();
    const btype = readBits(2);
    if (btype === 0) {
      bitBuf = 0;
      bitCnt = 0;
      if (pos + 4 > end) throw new Error("inflate_eof");
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      const sliceEnd = Math.min(end, pos + len);
      out.pushBytes(src.subarray(pos, sliceEnd));
      pos = sliceEnd;
      continue;
    }
    let lt = FIXED_LIT;
    let dt = FIXED_DIST;
    if (btype === 2) {
      const hlit = readBits(5) + 257;
      const hdist = readBits(5) + 1;
      const hclen = readBits(4) + 4;
      const clens = new Uint8Array(19);
      for (let i = 0; i < hclen; i++) clens[CLEN_ORDER[i]] = readBits(3);
      const ct = buildHuffTree(clens, 0, 19);
      const all = new Uint8Array(hlit + hdist);
      let idx = 0;
      while (idx < hlit + hdist) {
        const s = readSym(ct);
        if (s < 16) {
          all[idx++] = s;
        } else {
          let val = 0;
          let rep = 0;
          if (s === 16) {
            if (idx === 0) throw new Error("inflate_bad_rep");
            val = all[idx - 1];
            rep = readBits(2) + 3;
          } else if (s === 17) {
            rep = readBits(3) + 3;
          } else {
            rep = readBits(7) + 11;
          }
          const lim = Math.min(idx + rep, all.length);
          while (idx < lim) all[idx++] = val;
        }
      }
      lt = buildHuffTree(all, 0, hlit);
      dt = buildHuffTree(all, hlit, hdist);
    } else if (btype !== 1) {
      throw new Error("inflate_bad_block");
    }
    for (; ;) {
      const s = readSym(lt);
      if (s === 256) break;
      if (s < 256) {
        out.push(s);
      } else {
        const li = s - 257;
        if (li >= 29) throw new Error("inflate_bad_len");
        const len = LEN_BASE[li] + readBits(LEN_EXTRA[li]);
        const ds = readSym(dt);
        if (ds >= 30) throw new Error("inflate_bad_dist");
        const dist = DIST_BASE[ds] + readBits(DIST_EXTRA[ds]);
        if (dist > out.len) throw new Error("inflate_bad_backref");
        out.ensure(len);
        const buf = out.buf;
        let p = out.len;
        let from = p - dist;
        for (let k = 0; k < len; k++) buf[p++] = buf[from++];
        out.len = p;
      }
    }
  } while (!last);
  return out.toUint8Array();
}
function inflateZlib(src: Uint8Array, sizeHint = 0): Uint8Array {
  let start = 0;
  if (
    src.length >= 2 &&
    (src[0] & 0x0f) === 8 &&
    ((src[0] << 8) | src[1]) % 31 === 0
  ) {
    start = src[1] & 0x20 ? 6 : 2;
  }
  return inflateRaw(src, start, sizeHint);
}
function gunzip(src: Uint8Array): Uint8Array {
  if (src.length < 18 || src[0] !== 0x1f || src[1] !== 0x8b)
    throw new Error("not_gzip");
  const flags = src[3];
  let p = 10;
  if (flags & 4) p += 2 + (src[p] | (src[p + 1] << 8));
  if (flags & 8) {
    while (p < src.length && src[p] !== 0) p++;
    p++;
  }
  if (flags & 16) {
    while (p < src.length && src[p] !== 0) p++;
    p++;
  }
  if (flags & 2) p += 2;
  const n = src.length;
  const isize =
    (src[n - 4] |
      (src[n - 3] << 8) |
      (src[n - 2] << 16) |
      (src[n - 1] << 24)) >>>
    0;
  return inflateRaw(src, p, isize + 16);
}
function maybeGunzip(src: Uint8Array): Uint8Array {
  return src.length >= 18 && src[0] === 0x1f && src[1] === 0x8b
    ? gunzip(src)
    : src;
}
function unfilterPredictor(
  src: Uint8Array,
  columns: number,
  colors: number,
  bpc: number,
  predictor: number,
): Uint8Array {
  if (predictor <= 1 || columns <= 0) return src;
  const bpp = Math.max(1, Math.floor((colors * bpc + 7) / 8));
  const rowBytes = Math.max(1, Math.floor((columns * colors * bpc + 7) / 8));
  if (predictor === 2) {
    const out = new Uint8Array(src.length);
    const rows = Math.floor(src.length / rowBytes);
    for (let r = 0; r < rows; r++) {
      const off = r * rowBytes;
      if (bpc === 8) {
        for (let i = 0; i < bpp && i < rowBytes; i++)
          out[off + i] = src[off + i];
        for (let i = bpp; i < rowBytes; i++)
          out[off + i] = (src[off + i] + out[off + i - bpp]) & 0xff;
      } else {
        out.set(src.subarray(off, off + rowBytes), off);
      }
    }
    return out;
  }
  if (predictor >= 10) {
    const stride = rowBytes + 1;
    const rows = Math.floor(src.length / stride);
    const out = new Uint8Array(rows * rowBytes);
    for (let r = 0; r < rows; r++) {
      const f = src[r * stride];
      const inOff = r * stride + 1;
      const outOff = r * rowBytes;
      const prevOff = (r - 1) * rowBytes;
      for (let i = 0; i < rowBytes; i++) {
        const raw = src[inOff + i];
        const a = i >= bpp ? out[outOff + i - bpp] : 0;
        const b = r > 0 ? out[prevOff + i] : 0;
        const c = r > 0 && i >= bpp ? out[prevOff + i - bpp] : 0;
        let recon = raw;
        if (f === 1) recon = raw + a;
        else if (f === 2) recon = raw + b;
        else if (f === 3) recon = raw + ((a + b) >> 1);
        else if (f === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          recon = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        }
        out[outOff + i] = recon & 0xff;
      }
    }
    return out;
  }
  return src;
}
type ConfLevel = "none" | "low" | "medium" | "high";
type SpanSource = "native" | "ocr" | "form";
type DocProfile =
  | "auto"
  | "quote"
  | "invoice"
  | "dnd645"
  | "gc111"
  | "cf942"
  | "soa"
  | "contract"
  | "receipt"
  | "gas_receipt"
  | "declaration"
  | "ari_sheet"
  | "ari_invoice"
  | "ari_join"
  | "ari_match";
interface Span {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  text: string;
  conf: number;
  source: SpanSource;
}
interface FormSignatureInfo {
  signed: boolean;
  signer: string;
  signedAt: string;
  issuer: string;
}
interface FormField {
  page: number;
  name: string;
  shortName: string;
  label: string;
  type: "text" | "checkbox" | "radio" | "choice" | "signature" | "xfa";
  value: string;
  checked?: boolean;
  bbox: [number, number, number, number] | null;
  signature?: FormSignatureInfo;
}
interface RasterPiece {
  objNum: number;
  width: number;
  height: number;
  bpc: number;
  colorSpace: string;
  components: number;
  palette: Uint8Array | null;
  paletteComps: number;
  isMask: boolean;
  decodeInvert: boolean;
  filter: string;
  parms: Record<string, number | boolean>;
  rawStream: Uint8Array;
  ctm: [number, number, number, number, number, number];
  fillRgb: [number, number, number];
}
interface PageModel {
  page: number;
  width: number;
  height: number;
  rotate: number;
  cropBox?: [number, number, number, number];
  method: "native" | "ocr" | "form";
  conf: number;
  spans: Span[];
  fields: FormField[];
  hasRaster: boolean;
  imageCount: number;
  maskCount: number;
  rasterPieces: RasterPiece[];
}
interface TextLine {
  page: number;
  lineIndex: number;
  y: number;
  y0: number;
  y1: number;
  x0: number;
  x1: number;
  fontSize: number;
  spans: Span[];
  text: string;
  norm: string;
}
interface TableColumn {
  key: string;
  x0: number;
  x1: number;
  xc: number;
}
interface LayoutGraph {
  pages: PageModel[];
  lines: TextLine[];
  pageLines: Map<number, TextLine[]>;
  pageText: Map<number, string>;
  fullText: string;
}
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
interface CheckResult {
  id: string;
  ok: boolean;
  severity: "info" | "warn" | "error";
  expected?: string | number;
  actual?: string | number;
  message: string;
}
interface LineItem {
  page: number;
  code: string;
  desc: string;
  qty: number | null;
  qtyOrdered: number | null;
  qtyBackorder: number | null;
  uom: string;
  unitPrice: number | null;
  amount: number | null;
  tax: number | null;
  check: boolean;
  why: string[];
}
interface ContractExtraction {
  soaNumber: string;
  contractNumber: string;
  callUpNumber: string;
  lpoNumber: string;
  vendor: string;
  effectiveDate: string;
  expiryDate: string;
  ceilingAmount: number | null;
  paymentTerms: string;
  finCoding: {
    fundCentre: string;
    costCentre: string;
    fund: string;
    gl: string;
    io: string;
  };
  sources: string[];
}
interface Dnd645Extraction {
  no: string;
  edition: string;
  title: string;
  known: boolean;
  fields: number;
  data: Record<string, string>;
  checks: string[];
}
interface DocSummary {
  n: number;
  pages: string;
  kind: string;
  kindConf: ConfLevel;
  vendor: string;
  total: number;
  docNo: string;
  docDate: string;
  formNo: string;
  items: LineItem[];
  itemsSum: number;
  itemsConf: ConfLevel;
}
interface CommercialExtraction {
  detectedType: string;
  kind: string;
  kindConf: ConfLevel;
  lang: string;
  currency: "CAD" | "USD";
  vendor: string;
  vendorConf: ConfLevel;
  vendorBN: string;
  docNo: string;
  docDate: string;
  dateConf: ConfLevel;
  dateAmbiguous: boolean;
  validUntil: string;
  dueDate: string;
  poNumber: string;
  subtotal: number;
  tax: number;
  taxIncluded: boolean;
  total: number;
  totalConf: ConfLevel;
  amountPaid: number;
  balanceDue: number;
  paid: boolean;
  amountsFrom: string;
  pages: string;
  pageKinds: string[];
  items: LineItem[];
  itemsFrom: string;
  itemsSum: number;
  itemsConf: ConfLevel;
  warnings: string[];
  docs: DocSummary[];
  mlFields?: {
    modelVersion: string;
    vendorProb: number;
    totalProb: number;
    taxProb: number;
    docNoProb: number;
    docDateProb: number;
    overrides: string[];
  } | null;
}
interface AriSheetRow {
  n: number;
  page: number;
  unit: string;
  card: string;
  model: string;
  date: string;
  trans: string;
  supplier: string;
  loc: string;
  prov: string;
  product: string;
  lit: number;
  gross: number;
  disc: number;
  billed: number;
  hst: number;
  x: number;
  y: number;
  y2: number;
  check?: boolean;
}
interface AriReceiptValues {
  date: string;
  dateSure: boolean;
  total: number | null;
  litres: number | null;
  price: number | null;
  hst: number | null;
  station: string;
  card4: string;
  trans: string;
  sure: string[];
  missing: string[];
}
interface V3Options {
  mode: string;
  fileName: string;
  rawBase64: string;
  profile: DocProfile;
  lang?: "en" | "fr" | "bilingual";
  expectedVendor?: string;
  expectedTotal?: number;
  expectedSoaNo?: string;
  referenceDate?: string;
  returnCrops?: boolean;
  maxOcrPages?: number;
  timeBudgetMs?: number;
}
interface V3Telemetry {
  totalMs: number;
  decodeMs: number;
  nativeMs: number;
  visionMs: number;
  ocrMs: number;
  extractMs: number;
  ocrUsed: boolean;
  pagesProcessed: number;
  spansExtracted: number;
}
interface MoneyMatch {
  v: number;
  s: number;
  e: number;
}
interface DateMatch {
  iso: string;
  s: number;
  e: number;
  sure: boolean;
  ambiguous: boolean;
  repaired: boolean;
}
const MONTHS_BILINGUAL: Record<string, number> = {
  jan: 1,
  january: 1,
  janv: 1,
  janvier: 1,
  feb: 2,
  february: 2,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  mar: 3,
  march: 3,
  mars: 3,
  apr: 4,
  april: 4,
  avr: 4,
  avril: 4,
  may: 5,
  mai: 5,
  jun: 6,
  june: 6,
  juin: 6,
  jul: 7,
  july: 7,
  juil: 7,
  juillet: 7,
  aug: 8,
  august: 8,
  aou: 8,
  aout: 8,
  sep: 9,
  sept: 9,
  september: 9,
  septembre: 9,
  oct: 10,
  october: 10,
  octobre: 10,
  nov: 11,
  november: 11,
  novembre: 11,
  dec: 12,
  december: 12,
  decembre: 12,
};
const MONEY_SRC =
  "(?:(C\\$|CA\\$|CAD|USD|US\\$|\\$)\\s*)?" +
  "([(-]?\\s*)" +
  "(\\d{1,3}(?:,\\d{3})+\\.\\d{2}|\\d{1,3}(?: \\d{3})+\\.\\d{2}|\\d{1,3}(?:[ .]\\d{3})+,\\d{2}|\\d{1,6}[.,]\\d{2}|\\d{1,3}(?:,\\d{3})+)" +
  "(\\s*\\)?)" +
  "(?:\\s*(C\\$|CA\\$|CAD|USD|US\\$|\\$))?";
function round2(x: number): number {
  return Math.round((x + 1e-9) * 100) / 100;
}
function nearMoney(a: number, b: number, tol = 0.025): boolean {
  return Math.abs(a - b) <= tol + 1e-9;
}
function deaccent(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function foldText(s: string): string {
  return deaccent(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function pad2(n: number): string {
  return n < 10 ? "0" + n : String(n);
}
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] || 30;
}
function parseIsoDate(year: number, month: number, day: number): string {
  const y = year < 100 ? year + 2000 : year;
  if (
    y < 1990 ||
    y > 2099 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth(y, month)
  ) {
    return "";
  }
  return `${y}-${pad2(month)}-${pad2(day)}`;
}
function parseAmount(raw: string): number {
  const cleaned = raw.trim().replace(/[^0-9.,\-()\s]/g, "");
  if (!cleaned) return NaN;
  const neg =
    cleaned.startsWith("-") ||
    (cleaned.startsWith("(") && cleaned.endsWith(")"));
  let s = cleaned.replace(/[()\-]/g, "").trim();
  if (/^\d{1,3}( \d{3})+,\d{2}$/.test(s))
    s = s.replace(/ /g, "").replace(",", ".");
  else if (/^\d{1,3}( \d{3})+\.\d{2}$/.test(s)) s = s.replace(/ /g, "");
  else if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(s))
    s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  const v = parseFloat(s);
  return Number.isFinite(v) ? (neg ? -Math.abs(v) : v) : NaN;
}
function isSpaceThousands(
  s: string,
  start: number,
  end: number,
  num: string,
  cur: string,
): boolean {
  if (cur === "" && /\d\s*$/.test(s.slice(0, start))) return false;
  const sp = num.indexOf(" ");
  if (sp <= 0) return true;
  const lead = parseInt(num.slice(0, sp), 10);
  const rest = parseFloat(num.slice(sp + 1).replace(/ /g, ""));
  const tail = s.slice(end).match(/\d[\d,]*\.\d{2}/g);
  if (
    tail &&
    tail.some(
      (t) => Math.abs(parseFloat(t.replace(/,/g, "")) - lead * rest) <= 0.015,
    )
  ) {
    return false;
  }
  return true;
}
function findMoney(line: string): MoneyMatch[] {
  const re = new RegExp(MONEY_SRC, "g");
  const out: MoneyMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (!m[0]) {
      re.lastIndex++;
      continue;
    }
    const start = m.index;
    const end = start + m[0].length;
    const cur = (m[1] || "") + (m[5] || "");
    const num = m[3];
    const prev = start > 0 ? line.charAt(start - 1) : " ";
    const prev2 = start > 1 ? line.charAt(start - 2) : " ";
    const next = end < line.length ? line.charAt(end) : " ";
    const next2 = end + 1 < line.length ? line.charAt(end + 1) : " ";
    const afterTrim = line.slice(end, end + 3).trim();
    if (cur === "" && /[A-Za-z0-9#]/.test(prev)) continue;
    if (/[A-Za-z0-9%]/.test(next) || afterTrim.charAt(0) === "%") continue;
    if ((next === "-" || next === "/" || next === ".") && /\d/.test(next2))
      continue;
    if ((prev === "-" || prev === "/" || prev === ".") && /\d/.test(prev2))
      continue;
    if (
      /^\d{1,3}( \d{3})+\.\d{2}$/.test(num) &&
      !isSpaceThousands(line, start, end, num, cur)
    ) {
      re.lastIndex = start + m[0].indexOf(num) + num.indexOf(" ") + 1;
      continue;
    }
    const hasDec = /[.,]\d{2}$/.test(num);
    const hasSep = /[ ,.]\d{3}/.test(num);
    if (cur === "" && !hasDec && !hasSep) continue;
    let v = parseAmount(num);
    if (!Number.isFinite(v)) continue;
    if (m[2].includes("-") || (m[2].includes("(") && m[4].includes(")")))
      v = -Math.abs(v);
    out.push({ v: round2(v), s: start, e: end });
  }
  return out;
}
function repairOcrDateDigits(
  yIn: string,
  moIn: string,
  dIn: string,
): { y: number; mo: number; d: number; repaired: boolean } {
  const confuse0 = (c: string): boolean => c === "8" || c === "6" || c === "9";
  let y = yIn;
  let mo = moIn;
  let d = dIn;
  let repaired = false;
  if (
    y.length === 4 &&
    y.charAt(0) === "2" &&
    y.charAt(1) !== "0" &&
    confuse0(y.charAt(1))
  ) {
    y = "20" + y.slice(2);
    repaired = true;
  }
  if (mo.length === 2 && mo.charAt(0) > "1" && confuse0(mo.charAt(0))) {
    mo = "0" + mo.charAt(1);
    repaired = true;
  }
  if (d.length === 2 && d.charAt(0) > "3" && confuse0(d.charAt(0))) {
    d = "0" + d.charAt(1);
    repaired = true;
  }
  return {
    y: parseInt(y, 10),
    mo: parseInt(mo, 10),
    d: parseInt(d, 10),
    repaired,
  };
}
function findDates(text: string): DateMatch[] {
  const out: DateMatch[] = [];
  const seenSpan = (s: number, e: number): boolean =>
    out.some((x) => !(e <= x.s || s >= x.e));
  let m: RegExpExecArray | null;
  const reIso = /\b(2\d{3})[-\/.](\d{2})[-\/.](\d{2})\b/g;
  while ((m = reIso.exec(text)) !== null) {
    const rep = repairOcrDateDigits(m[1], m[2], m[3]);
    const iso = parseIsoDate(rep.y, rep.mo, rep.d);
    if (iso)
      out.push({
        iso,
        s: m.index,
        e: m.index + m[0].length,
        sure: !rep.repaired,
        ambiguous: false,
        repaired: rep.repaired,
      });
  }
  const reDmy =
    /\b(\d{1,2})[- .]+([A-Za-zÀ-ÿ]{3,9})\.?[- ,]+(20\d{2}|\d{2})\b/g;
  while ((m = reDmy.exec(text)) !== null) {
    if (seenSpan(m.index, m.index + m[0].length)) continue;
    const mo = MONTHS_BILINGUAL[deaccent(m[2]).toLowerCase()];
    if (!mo) continue;
    const iso = parseIsoDate(parseInt(m[3], 10), mo, parseInt(m[1], 10));
    if (iso)
      out.push({
        iso,
        s: m.index,
        e: m.index + m[0].length,
        sure: true,
        ambiguous: false,
        repaired: false,
      });
  }
  const reMdy = /\b([A-Za-zÀ-ÿ]{3,9})\.?[- ]+(\d{1,2}),?[- ]+(20\d{2})\b/g;
  while ((m = reMdy.exec(text)) !== null) {
    if (seenSpan(m.index, m.index + m[0].length)) continue;
    const mo = MONTHS_BILINGUAL[deaccent(m[1]).toLowerCase()];
    if (!mo) continue;
    const iso = parseIsoDate(parseInt(m[3], 10), mo, parseInt(m[2], 10));
    if (iso)
      out.push({
        iso,
        s: m.index,
        e: m.index + m[0].length,
        sure: true,
        ambiguous: false,
        repaired: false,
      });
  }
  const reSlash4 = /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/g;
  while ((m = reSlash4.exec(text)) !== null) {
    if (seenSpan(m.index, m.index + m[0].length)) continue;
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const y = parseInt(m[3], 10);
    let iso = parseIsoDate(y, a, b);
    let amb = false;
    if (iso && a <= 12 && b <= 12 && a !== b) amb = true;
    if (!iso) {
      iso = parseIsoDate(y, b, a);
      amb = false;
    }
    if (iso)
      out.push({
        iso,
        s: m.index,
        e: m.index + m[0].length,
        sure: !amb,
        ambiguous: amb,
        repaired: false,
      });
  }
  const reSlash2 = /\b(\d{2})\/(\d{2})\/(\d{2})\b/g;
  while ((m = reSlash2.exec(text)) !== null) {
    if (seenSpan(m.index, m.index + m[0].length)) continue;
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const y = parseInt(m[3], 10);
    let iso = parseIsoDate(y, a, b);
    if (!iso) iso = parseIsoDate(y, b, a);
    if (iso)
      out.push({
        iso,
        s: m.index,
        e: m.index + m[0].length,
        sure: false,
        ambiguous: true,
        repaired: false,
      });
  }
  return out.sort((x, y) => x.s - y.s);
}
const CONFUSION_PAIRS: Record<string, string> = {
  "0": "896",
  "1": "74",
  "2": "7",
  "3": "8",
  "4": "1",
  "5": "68",
  "6": "580",
  "7": "12",
  "8": "03569",
  "9": "084",
};
function isOneDigitOcrConfusion(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diffs = 0;
  for (let i = 0; i < a.length; i++) {
    const ca = a.charAt(i);
    const cb = b.charAt(i);
    if (ca === cb) continue;
    if (!/\d/.test(ca) || !/\d/.test(cb)) return false;
    const pair = CONFUSION_PAIRS[ca] || "";
    if (!pair.includes(cb)) return false;
    diffs++;
    if (diffs > 1) return false;
  }
  return diffs === 1;
}
function levenshtein1OrConfusion(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length === b.length) {
    if (isOneDigitOcrConfusion(a, b)) return true;
    let d = 0;
    for (let i = 0; i < a.length; i++)
      if (a.charAt(i) !== b.charAt(i) && ++d > 1) return false;
    return d === 1;
  }
  if (Math.abs(a.length - b.length) !== 1) return false;
  const s = a.length < b.length ? a : b;
  const l = a.length < b.length ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < s.length && j < l.length) {
    if (s.charAt(i) === l.charAt(j)) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      j++;
    } else return false;
  }
  return true;
}
const ARI_PROV_RE = /\b(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)\b/;
const ARI_BRANDS =
  /\b(ESS[O0D5]|PETRO[- ]?CANADA|PETRO[- ]?PASS|SHELL|CIRCLE[- ]?K|PIONEER|ULTRAMAR|MOBIL|HUSKY|SUNOCO|CANADIAN TIRE|COSTCO|FAS ?GAS|OLCO|IRVING|CHEVRON|ON THE RUN|MACEWEN|GULF|COUCHE[- ]?TARD|CO-?OP(?:\s+GAS(?:\s+BAR)?)?|CENTEX|DOMO|MAC'?S)\b/i;
const AV_STREET =
  /^\s*\d{1,6}\s+(?:\d{1,3}[A-Za-z]{1,3}\s+|[A-Za-z].*\b)(ST|STREET|AVE|AVENUE|RD|ROAD|HWY|HIGHWAY|DR|DRIVE|BLVD|COUNTY|CRES|WAY|LINE|RUE|CH|BOUL|PKWY|SIDEROAD|CONC|BEACH)\b/i;
const PRE_AUTH_RE =
  /PRE[- ]?AUTH|PREAUTH|AUTHORI[ZS]ED\s+UP\s+TO|MAX\s+PURCHASE|PUMP\s+LIMIT|HOLD\s+AMOUNT|PR[EÉ][- ]?AUTORISATION|TEMP(?:ORARY)?\s+HOLD/i;
function numOf(s: string): number {
  const v = parseFloat((s || "").replace(/,/g, "").trim());
  return Number.isFinite(v) ? v : 0;
}
function receiptMoneyOnLine(line: string): number[] {
  const out: number[] = [];
  const re = /(-?)(\d{1,3}(?:,\d{3})+|\d{1,5})[.,_] ?(\d{2})(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    const before = m.index > 0 ? line.charAt(m.index - 1) : "";
    const after = line.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (/[\d.\-\/]/.test(before) || /^[.\-\/]\d/.test(after)) continue;
    const v =
      parseFloat(m[2].replace(/,/g, "") + "." + m[3]) * (m[1] === "-" ? -1 : 1);
    if (Math.abs(v) < 100000) out.push(round2(v));
  }
  return out;
}
function ariWordScore(t: string): number {
  const w = t
    .toUpperCase()
    .match(
      /\b(TOTAL|SUBTOTAL|PUMP|POMPE|HST|GST|TVH|TPS|LITRES?|LITERS?|PRICE|PRIX|FUEL|DIESEL|REGULAR|UNLEADED|ETHANOL|RECEIPT|INVOICE|CARD|CARTE|APPROVED|APPROUVEE?|AUTH|ESSO|SHELL|PETRO|ULTRAMAR|HUSKY|IRVING|SALE|VENTE|DATE)\b/g,
    );
  const a = t.replace(/,/g, ".").match(/\d+\.\d{2}\b/g);
  return (w ? w.length : 0) + (a ? a.length : 0);
}
function ariKindOf(t: string): "Sheet" | "Invoice" | "Declaration" | "Receipt" {
  const u = t.toUpperCase();
  if (
    /SERVICE CARD ACTIVITY/.test(u) ||
    (/SUPPLIER/.test(u) && /GROSS AMOUNT|BILLED AMOUNT|PRODUCT DESC/.test(u))
  )
    return "Sheet";
  if (
    /ARI FINANCIAL|HOLMAN|INVOICE\/FACTURE/.test(u) &&
    /INVOICE NO|INVOICE TOTAL DUE/.test(u)
  )
    return "Invoice";
  const strong =
    /STAT(UTORY)?\.? ?DEC|PERSONAL DECLAR|SOLEMNLY DECLARE|D[ÉE]CLARE SOLENNELLEMENT|D[ÉE]CLARATION SOLENNELLE|LOST RECEIPT|MISPLACED (THE |MY )?RECEIPT|RE[ÇC]U PERDU|IN LIEU OF (A |THE )?RECEIPT|CERTIFY THAT I PAID|AFFIDAVIT/;
  if (strong.test(u)) return "Declaration";
  if (/D[ÉE]CLAR[A-Z0-9]{2,8}/.test(u) && ariWordScore(t) < 10)
    return "Declaration";
  return "Receipt";
}
function ariLooksUpsideDown(t: string): number {
  const flippedDigits = t.match(/\d{2}['‘’°`"*^]\s?[\dOo]\b/g);
  const normalMoney = t.replace(/,/g, ".").match(/\d\.\d{2}\b/g);
  const flippedWords = t.match(
    /TVLOL|LINQ|INNOWY|SSOUD|SUALIT|NOIIVOOT|IOIANAS|LONdOHd|1V101|TYLOL/g,
  );
  const f = flippedDigits ? flippedDigits.length : 0;
  const n = normalMoney ? normalMoney.length : 0;
  const k = flippedWords ? flippedWords.length : 0;
  if (!((f >= 3 && f > n) || (k >= 2 && n < 6))) return 0;
  return f >= 20 || k >= 4 ? 2 : 1;
}
interface SheetState {
  unit: string;
  card: string;
  model: string;
}
function parseSheetTextRows(
  lines: TextLine[],
  pageNo: number,
  state: SheetState,
): {
  rows: AriSheetRow[];
  runDate: string;
  dueDate: string;
  client: string;
  div: string;
  unitName: string;
  totalArr: number[];
  isSheet: boolean;
} {
  const rowRe =
    /^(\d\d)\/(\d\d)\/(\d{4})\s+(\S+)\s+(.+?)\s+(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)\s+(.+?)\s+(-?[\d,]*\.\d+)\s+(-?[\d,]*\.\d+)\s+(-?[\d,]*\.\d+)\s+(-?[\d,]*\.\d+)\s+(-?[\d,]*\.\d+)\s+(-?[\d,]*\.\d+)\s+(-?[\d,]*\.\d+)\s*$/;
  const rows: AriSheetRow[] = [];
  let runDate = "";
  let dueDate = "";
  let client = "";
  let div = "";
  let unitName = "";
  let totalArr: number[] = [];
  let isSheet = false;
  for (const ln of lines) {
    const l = ln.text.replace(/\s+/g, " ").trim();
    if (!l) continue;
    if (/SERVICE CARD ACTIVITY/i.test(l)) isSheet = true;
    const mRun = /RUN DATE\W*(\d\d)\/(\d\d)\/(\d{4})/i.exec(l);
    if (mRun && !runDate) {
      runDate = `${mRun[3]}-${mRun[1]}-${mRun[2]}`;
      if (!unitName && !/[|_]/.test(l.slice(0, mRun.index)))
        unitName = l.slice(0, mRun.index).trim();
    }
    const mDue = /DUE DATE\W*(\d\d)\/(\d\d)\/(\d{4})/i.exec(l);
    if (mDue && !dueDate) dueDate = `${mDue[3]}-${mDue[1]}-${mDue[2]}`;
    const mCli = /CLIENT\W*([0-9A-Za-z]{3,6})\b/i.exec(l);
    if (mCli && !/CLIENT CODE/i.test(l) && !client)
      client = mCli[1].toUpperCase();
    const mDiv = /DIV\W?SUBDIV\W*(\d+)\s*\/\s*(\d+)/i.exec(l);
    if (mDiv && !div) div = `${mDiv[1]}/${mDiv[2]}`;
    const mUnit = /UNIT #:\s*(\S+)/i.exec(l);
    if (mUnit) {
      state.unit = mUnit[1];
      const mMod = /MAKE\/MODEL:\s*\S+\s+(.+)$/i.exec(l);
      state.model = mMod ? mMod[1].trim() : "";
    }
    const mCard = /SERVICE CARD NO\.?\s*(\d{6,})/i.exec(l);
    if (mCard) state.card = mCard[1];
    const mTot = /^TOTAL\s+((?:-?[\d,]*\.\d+\s*){5,})$/i.exec(l);
    if (mTot)
      totalArr = mTot[1]
        .trim()
        .split(/\s+/)
        .map((x) => numOf(x));
    const rm = rowRe.exec(l);
    if (rm) {
      const supLoc = rm[5].trim();
      const cut = supLoc.search(/ \d+[A-Z]? /);
      rows.push({
        n: 0,
        page: pageNo,
        unit: state.unit,
        card: state.card,
        model: state.model,
        date: `${rm[3]}-${rm[1]}-${rm[2]}`,
        trans: rm[4],
        supplier: cut > 0 ? supLoc.slice(0, cut).trim() : supLoc,
        loc: cut > 0 ? supLoc.slice(cut + 1).trim() : "",
        prov: rm[6],
        product: rm[7].trim(),
        lit: numOf(rm[8]),
        gross: numOf(rm[9]),
        disc: numOf(rm[10]),
        billed: numOf(rm[12]),
        hst: numOf(rm[13]),
        x: round2(ln.x0),
        y: round2(ln.y0),
        y2: round2(ln.y1),
      });
    }
  }
  return { rows, runDate, dueDate, client, div, unitName, totalArr, isSheet };
}
function parseSheetSpatialOcr(
  page: PageModel,
  lines: TextLine[],
  state: SheetState,
): {
  rows: AriSheetRow[];
  verified: boolean;
  sections: number;
  totals: {
    gross: number | null;
    billed: number | null;
    hst: number | null;
    disc: number | null;
  } | null;
} {
  const colNames: { key: string; re: RegExp }[] = [
    { key: "lit", re: /LIT[ER][RE]S/i },
    { key: "gross", re: /GROSS/i },
    { key: "disc", re: /DISCOUNT/i },
    { key: "taxEx", re: /TAX\s*EXEMPT/i },
    { key: "billed", re: /BILLED/i },
    { key: "hst", re: /[GH]ST\s*\/?\s*HST/i },
    { key: "pst", re: /[PF]ST/i },
  ];
  const colRight = new Map<string, number>();
  for (const ln of lines.slice(0, 18)) {
    for (const sp of ln.spans) {
      for (const spec of colNames) {
        if (!colRight.has(spec.key) && spec.re.test(sp.text))
          colRight.set(spec.key, sp.x + sp.w);
      }
    }
    if (colRight.size >= 4) break;
  }
  if (colRight.size < 4)
    return { rows: [], verified: false, sections: 0, totals: null };
  const cols = Array.from(colRight.entries())
    .map(([k, xr]) => ({ k, xr }))
    .sort((a, b) => a.xr - b.xr);
  const snapAmt = (sp: Span): string | null => {
    const xr = sp.x + sp.w;
    let best: { k: string; d: number } | null = null;
    for (const c of cols) {
      const d = Math.abs(xr - c.xr);
      if (!best || d < best.d) best = { k: c.k, d };
    }
    return best && best.d <= 34 ? best.k : null;
  };
  interface RawRow {
    sec: number;
    r: AriSheetRow;
    taxEx: number;
    gross: number | null;
    disc: number | null;
    discRead: number | null;
    billed: number | null;
    hst: number | null;
    bad: boolean;
  }
  let curUnit = state.unit;
  let curCard = state.card;
  let curModel = state.model;
  let secId = 0;
  const rawRows: RawRow[] = [];
  const secTotals = new Map<
    number,
    {
      gross: number | null;
      disc: number | null;
      billed: number | null;
      hst: number | null;
    }
  >();
  let sheetTotals: {
    gross: number | null;
    billed: number | null;
    hst: number | null;
    disc: number | null;
  } | null = null;
  for (const ln of lines) {
    const t = ln.text.replace(/\s+/g, " ").trim();
    const uM = /UNIT\s*#?\s*:\s*(\S+)/i.exec(t);
    if (uM) {
      curUnit = uM[1];
      secId++;
      const mm = /MAKE\/MODEL\s*:\s*\S+\s+(.+)$/i.exec(t);
      curModel = mm ? mm[1].trim() : "";
      continue;
    }
    const cM = /SERVICE\s+CARD\s+NO\.?\s*(\d{6,})/i.exec(t);
    if (cM) {
      curCard = cM[1];
      continue;
    }
    const dm = /^(\d\d)[\/.](\d\d)[\/.](\d{4})\b/.exec(t);
    if (dm) {
      if (secId === 0) secId = 1;
      const amts: Record<string, number> = {};
      const leadTexts: string[] = [];
      for (const sp of ln.spans) {
        const cleanNum = sp.text.replace(/,/g, "").trim();
        if (/^-?\d+\.\d{2,3}$/.test(cleanNum) && sp.x > page.width * 0.35) {
          const ck = snapAmt(sp);
          if (ck) amts[ck] = parseFloat(cleanNum);
        } else if (sp.x <= (cols[0]?.xr ?? page.width * 0.45) - 18) {
          leadTexts.push(sp.text.trim());
        }
      }
      const lead = leadTexts.join(" ").replace(/\s+/g, " ").trim();
      const bodyParts = lead.replace(/^\d\d[\/.]\d\d[\/.]\d{4}\s*/, "");
      const pm = new RegExp(
        `^(\\S+)\\s+(.+?)\\s+${ARI_PROV_RE.source}\\s*(.*)$`,
      ).exec(bodyParts);
      const trans = pm ? pm[1] : bodyParts.split(" ")[0] || "";
      const sup = pm ? pm[2].trim() : bodyParts;
      const prov = pm ? pm[3] : "";
      const prod = pm ? pm[4].trim() : "";
      const gross = amts.gross ?? null;
      const disc = amts.disc ?? 0;
      const taxEx = amts.taxEx ?? 0;
      const billed = amts.billed ?? null;
      const hst = amts.hst ?? null;
      const rowOk =
        gross !== null &&
        billed !== null &&
        nearMoney(billed, gross - disc - taxEx, 0.015);
      rawRows.push({
        sec: secId,
        taxEx,
        gross,
        disc,
        discRead: amts.disc ?? null,
        billed,
        hst,
        bad: !rowOk || hst === null,
        r: {
          n: 0,
          page: page.page,
          unit: curUnit,
          card: curCard,
          model: curModel,
          date: `${dm[3]}-${dm[1]}-${dm[2]}`,
          trans,
          supplier: sup,
          loc: "",
          prov,
          product: prod,
          lit: amts.lit ?? 0,
          gross: gross ?? 0,
          disc,
          billed: billed ?? 0,
          hst: hst ?? 0,
          x: round2(ln.x0),
          y: round2(ln.y0),
          y2: round2(ln.y1),
        },
      });
    } else if (/^UNIT\s+TOTAL/i.test(t) || /^TOTAL\b/i.test(t)) {
      const amts: Record<string, number> = {};
      for (const sp of ln.spans) {
        const cn = sp.text.replace(/,/g, "").trim();
        if (/^-?\d+\.\d{2,3}$/.test(cn)) {
          const ck = snapAmt(sp);
          if (ck) amts[ck] = parseFloat(cn);
        }
      }
      const totObj = {
        gross: amts.gross ?? null,
        disc: amts.disc ?? null,
        billed: amts.billed ?? null,
        hst: amts.hst ?? null,
      };
      if (/^UNIT\s+TOTAL/i.test(t) && secId > 0) secTotals.set(secId, totObj);
      else if (/^TOTAL\b/i.test(t)) sheetTotals = totObj;
    }
  }
  state.unit = curUnit;
  state.card = curCard;
  state.model = curModel;
  let verified = rawRows.length > 0;
  for (const [sid, tot] of Array.from(secTotals.entries())) {
    const sRows = rawRows.filter((x) => x.sec === sid);
    for (const key of ["gross", "billed", "hst"] as const) {
      const tv = tot[key];
      if (tv === null || sRows.some((x) => x[key] === null)) {
        verified = false;
        continue;
      }
      const sum = round2(sRows.reduce((a, x) => a + (x[key] ?? 0), 0));
      const delta = round2(tv - sum);
      if (Math.abs(delta) <= 0.005) continue;
      const fixable = sRows.filter((x) => {
        const cand = round2((x[key] ?? 0) + delta);
        if (cand < 0) return false;
        if (key === "hst")
          return x.gross !== null && Math.abs(cand - x.gross * 0.13) < 0.05;
        const g = key === "gross" ? cand : (x.gross ?? 0);
        const b = key === "billed" ? cand : (x.billed ?? 0);
        const curG = x.gross ?? 0;
        const curB = x.billed ?? 0;
        return (
          nearMoney(g - b - x.taxEx, x.disc ?? 0, 0.015) &&
          !nearMoney(curG - curB - x.taxEx, x.disc ?? 0, 0.015)
        );
      });
      if (fixable.length === 1) {
        fixable[0][key] = round2((fixable[0][key] ?? 0) + delta);
        fixable[0].r[key] = fixable[0][key]!;
        fixable[0].bad = false;
      } else {
        verified = false;
        for (const r of sRows) r.bad = true;
      }
    }
  }
  const outRows = rawRows.map((x, idx) => {
    x.r.n = idx + 1;
    x.r.check = x.bad;
    if (x.bad) verified = false;
    return x.r;
  });
  return {
    rows: outRows,
    verified: verified && secTotals.size > 0,
    sections: secTotals.size,
    totals: sheetTotals,
  };
}
function extractAriSheet(graph: LayoutGraph): Record<string, unknown> {
  const rows: AriSheetRow[] = [];
  const state: SheetState = { unit: "", card: "", model: "" };
  let runDate = "";
  let dueDate = "";
  let client = "";
  let div = "";
  let unitName = "";
  let totalArr: number[] = [];
  let tot: {
    gross: number | null;
    billed: number | null;
    hst: number | null;
    disc: number | null;
  } | null = null;
  let isSheet = false;
  let scanned = false;
  let verified = true;
  let sections = 0;
  for (const p of graph.pages) {
    const ls = graph.pageLines.get(p.page) || [];
    const parsed = parseSheetTextRows(ls, p.page, state);
    if (parsed.isSheet) isSheet = true;
    if (!runDate && parsed.runDate) runDate = parsed.runDate;
    if (!dueDate && parsed.dueDate) dueDate = parsed.dueDate;
    if (!client && parsed.client) client = parsed.client;
    if (!div && parsed.div) div = parsed.div;
    if (!unitName && parsed.unitName) unitName = parsed.unitName;
    if (parsed.totalArr.length >= 5) totalArr = parsed.totalArr;
    let chosen = parsed.rows;
    if (p.method === "ocr" || chosen.length === 0) {
      const sp = parseSheetSpatialOcr(p, ls, state);
      if (sp.rows.length > 0 && sp.rows.length >= chosen.length) {
        chosen = sp.rows;
        scanned = true;
        if (!sp.verified) verified = false;
        sections += sp.sections;
        if (sp.totals) tot = sp.totals;
      } else if (p.method === "ocr") {
        verified = false;
      }
    }
    for (const r of chosen) {
      r.n = rows.length + 1;
      rows.push(r);
    }
  }
  if (totalArr.length >= 5 && !tot) {
    tot = {
      gross: totalArr[1],
      disc: totalArr[2],
      billed: totalArr.length >= 7 ? totalArr[4] : null,
      hst: totalArr.length >= 7 ? totalArr[5] : null,
    };
  }
  const sumKey = (k: "gross" | "billed" | "hst" | "lit"): number =>
    round2(rows.reduce((a, r) => a + r[k], 0));
  const totalGross = tot ? tot.gross : null;
  const warnings: string[] = [];
  if (!isSheet) warnings.push("not_activity_sheet");
  if (rows.length === 0) warnings.push("no_rows");
  if (scanned) warnings.push("scanned_sheet");
  if (rows.some((r) => r.check)) warnings.push("check_rows");
  if (
    totalGross !== null &&
    rows.length > 0 &&
    !nearMoney(totalGross, sumKey("gross"), 0.01)
  ) {
    warnings.push("rows_dont_add_up");
  }
  const p0 = graph.pages[0];
  const rawSubdiv = div ? div.split("/")[1] || "" : "";
  return {
    ok: isSheet && rows.length > 0,
    version: "G4xG8 v3",
    ari: "sheet",
    invoiceNo: "",
    month: dueDate ? dueDate.slice(0, 7) : "",
    client,
    divSubdiv: div,
    subdiv: normalizeAriSubdiv(rawSubdiv),
    unitName,
    runDate,
    dueDate,
    pages: graph.pages.length,
    pageW: p0 ? round2(p0.width) : 0,
    pageH: p0 ? round2(p0.height) : 0,
    count: rows.length,
    gross: sumKey("gross"),
    billed: sumKey("billed"),
    hst: sumKey("hst"),
    litres: Math.round(sumKey("lit") * 10) / 10,
    totalGross,
    totals: tot,
    scanned,
    verified: scanned && verified && sections > 0,
    isSheet,
    endUnit: state.unit,
    endCard: state.card,
    endModel: state.model,
    rows,
    warnings,
  };
}
const ARI_SUBDIV_UIC_ALIAS: Record<string, string> = {
  "6716": "6705",
};
function normalizeAriSubdiv(raw: string): string {
  const clean = (raw || "").trim();
  return ARI_SUBDIV_UIC_ALIAS[clean] || clean;
}
function extractAriInvoice(graph: LayoutGraph): Record<string, unknown> {
  const t = graph.fullText.replace(/\t/g, " ");
  const g = (re: RegExp): string => {
    const m = re.exec(t);
    return m ? m[1].trim() : "";
  };
  const dt = (s: string): string => {
    const m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(s);
    return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
  };
  const invoiceNo = g(/INVOICE NO[^:]*:\s*(\S+)/i);
  const totalStr = g(/INVOICE TOTAL DUE:\s*(-?[\d,]*\.\d\d)/i);
  const dueDate = dt(g(/INVOICE DUE DATE[^:]*:\s*(\S+)/i));
  const isInv = /ARI FINANCIAL|HOLMAN|INVOICE\/FACTURE/i.test(t) && invoiceNo !== "";
  return {
    ok: isInv,
    version: "G4xG8 v3",
    ari: "invoice",
    invoiceNo,
    month: dueDate.slice(0, 7),
    client: g(/CLIENT CODE[^:]*:\s*([0-9A-Z]{3,6})/i),
    subdiv: normalizeAriSubdiv(g(/TOTAL FOR \d+-(\d+)/i)),
    invoiceDate: dt(g(/INVOICE DATE[^:]*:\s*(\S+)/i)),
    dueDate,
    beforeTax: totalStr
      ? numOf(g(/TOTAL AMOUNT PRIOR TO TAXES:\s*(-?[\d,]*\.\d\d)/i))
      : null,
    taxes: totalStr ? numOf(g(/TAXES\/TAXES\s*(-?[\d,]*\.\d\d)/i)) : null,
    total: totalStr ? numOf(totalStr) : null,
    vehicles: numOf(g(/# OF VEHICLES:\s*(\d+)/i)),
    pages: graph.pages.length,
    warnings: isInv ? (totalStr ? [] : ["no_total"]) : ["not_ari_invoice"],
  };
}
function extractAriReceiptValues(
  text: string,
  kind: string,
  native: boolean,
): AriReceiptValues {
  const t = text || "";
  const lines = t.split(/\r?\n/);
  const out: AriReceiptValues = {
    date: "",
    dateSure: false,
    total: null,
    litres: null,
    price: null,
    hst: null,
    station: "",
    card4: "",
    trans: "",
    sure: [],
    missing: [],
  };
  const isDec = kind === "Declaration";
  const allMoney = receiptMoneyOnLine(t.replace(/\n/g, "  "));
  const checks: number[] = [];
  for (const ln of lines) {
    const s = ln.replace(/(\d),(\d{3})(?!\d)/g, "$1.$2");
    const m = /(\d{1,3}\.\d{2,3})\s*L\b[^\n]*?(\d\.\d{3})\s*\/\s*L/i.exec(s);
    if (m && out.litres === null) {
      out.litres = +m[1];
      out.price = +m[2];
      checks.push(round2(out.litres * out.price));
      continue;
    }
    const ns = s.match(/\d{1,4}\.\d{2,3}/g);
    if (ns && ns.length >= 2 && out.litres === null) {
      for (let i = 0; i + 1 < ns.length; i++) {
        const a = +ns[i];
        const b = +ns[i + 1];
        if (!/\.\d{3}$/.test(ns[i + 1]) || b <= 0.5 || b >= 3.5) continue;
        const pr = round2(a * b);
        const matchThird =
          i + 2 < ns.length &&
            /\.\d{2}$/.test(ns[i + 2]) &&
            nearMoney(pr, +ns[i + 2], 0.025)
            ? +ns[i + 2]
            : allMoney.find((v) => nearMoney(pr, v, 0.025));
        if (matchThird !== undefined) {
          out.litres = a;
          out.price = b;
          checks.push(matchThird);
          out.sure.push("litres", "price");
          break;
        }
      }
    }
  }
  if (out.litres === null) {
    const lm =
      /(?:LITRES?|LTRS?|VOL(?:UME)?)\s*[:#]?\s*(\d{1,3}[.,]\d{2,3})\b|\b(\d{1,3}[.,]\d{3})\s*(?:L|LITRES?)\b/i.exec(
        t,
      );
    if (lm) out.litres = +(lm[1] || lm[2]).replace(",", ".");
  }
  if (out.price === null) {
    const pm = /\$?\s*(\d[.,]\d{3})\s*\/\s*L\b/i.exec(t);
    if (pm) out.price = +pm[1].replace(",", ".");
  }
  let fed: number | null = null;
  let prov: number | null = null;
  let firstHst: number | null = null;
  for (const ln of lines) {
    if (!/\b[FP]?HST\b|\bTVH\b|\bGST\b|\bTPS\b/i.test(ln)) continue;
    const ms = receiptMoneyOnLine(ln).filter((x) => x > 0);
    if (ms.length === 0) continue;
    const x = ms[ms.length - 1];
    if (/\bFHST\b|\(\s*5[.,]0\s*%|\bGST INCLUDED\b/i.test(ln)) {
      if (fed === null) fed = x;
    } else if (/\bPHST\b|\(\s*8[.,]0\s*%/i.test(ln)) {
      if (prov === null) prov = x;
    } else if (firstHst === null) firstHst = x;
  }
  out.hst = fed !== null && prov !== null ? round2(fed + prov) : firstHst;
  const skipTotalRe =
    /SUB|S-TOTAL|\bHST\b|\bGST\b|\bTPS\b|\bTVH\b|\bTAX|CHANGE|MONNAIE|CASH ?BACK|BALANCE|SOLDE|POINTS|\/\s*L\b|SAVE|SAVING|DISCOUNT|RABAIS/i;
  const priOf = (ln: string): number =>
    /\bT[O0]TAL\b|\bCAD\s*S?\$/i.test(ln)
      ? 1
      : /MONTANT|AMOUNT|\bPAID\b|\bPAY[ÉE]\b/i.test(ln)
        ? 2
        : /PURCHASE|ACHAT|CREDIT|DEBIT|VISA|MASTERCARD|\bMC\b|FLEET|FUEL SALES|CHARGE/i.test(
          ln,
        )
          ? 3
          : 0;
  const cands: { v: number; i: number; pri: number; preAuth: boolean }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const pri = priOf(ln);
    if (pri === 0 || skipTotalRe.test(ln)) continue;
    const preAuth =
      PRE_AUTH_RE.test(ln) ||
      (i > 0 && PRE_AUTH_RE.test(lines[i - 1]) && !/\bTOTAL\b/i.test(ln));
    let ms = receiptMoneyOnLine(ln).filter((x) => x > 0);
    if (
      ms.length === 0 &&
      i + 1 < lines.length &&
      !/[A-Z]{4,}/i.test(lines[i + 1].replace(/CAD/gi, ""))
    ) {
      ms = receiptMoneyOnLine(lines[i + 1]).filter((x) => x > 0);
    }
    if (ms.length > 0) cands.push({ v: ms[ms.length - 1], i, pri, preAuth });
  }
  cands.sort(
    (a, b) =>
      Number(a.preAuth) - Number(b.preAuth) || a.pri - b.pri || a.i - b.i,
  );
  const confirmsTotal = (v: number): boolean =>
    checks.some((c) => nearMoney(c, v, 0.025)) ||
    (out.hst !== null && nearMoney((v * 13) / 113, out.hst, 0.02));
  const nonPre = cands.filter((c) => !c.preAuth);
  const confirmedCand =
    nonPre.find((c) => confirmsTotal(c.v)) ||
    cands.find((c) => confirmsTotal(c.v));
  const anyPrintedConfirmed = !confirmedCand
    ? allMoney.find((v) => v > 0 && confirmsTotal(v))
    : undefined;
  let pickLine = -1;
  let totalSure = false;
  if (confirmedCand) {
    out.total = confirmedCand.v;
    pickLine = confirmedCand.i;
    totalSure = true;
  } else if (anyPrintedConfirmed !== undefined) {
    out.total = anyPrintedConfirmed;
    totalSure = true;
  } else if (nonPre.length > 0) {
    out.total = nonPre[0].v;
    pickLine = nonPre[0].i;
    totalSure =
      nonPre.some(
        (x) => x.v === out.total && Math.abs(x.i - nonPre[0].i) > 1,
      ) ||
      (isDec && native);
  } else if (cands.length > 0) {
    out.total = cands[0].v;
    pickLine = cands[0].i;
  }
  if (totalSure && out.total !== null) out.sure.push("total");
  else if (out.total === null) out.missing.push("total");
  const dates = findDates(t);
  if (dates.length > 0) {
    out.date = dates[0].iso;
    out.dateSure = dates[0].sure;
    if (dates[0].sure) out.sure.push("date");
  } else {
    out.missing.push("date");
  }
  const brandLine = lines.find(
    (ln) =>
      !/only|earn|point|\.ca\b|www|\bby\b/i.test(ln) && ARI_BRANDS.test(ln),
  );
  const streetLine = lines.find(
    (ln) => AV_STREET.test(ln) && !/\(\d{3}\)|\d{3}-\d{3}-\d{4}/.test(ln),
  );
  const bMatch = brandLine ? ARI_BRANDS.exec(brandLine) : null;
  const brand = bMatch ? bMatch[0].toUpperCase() : "";
  out.station = [
    brand,
    streetLine ? streetLine.trim().replace(/\s+/g, " ") : "",
  ]
    .filter((x) => Boolean(x))
    .join(" · ")
    .slice(0, 120);
  const cm =
    /(?:CARD|CARTE|VISA|MASTERCARD|MC|ARI|FLEET|ACCT|\*{4}|X{4})[^\n\d]{0,18}(\d{4})\b/i.exec(
      t,
    );
  if (cm) out.card4 = cm[1];
  const tm =
    /(?:TRANS(?:ACTION)?\s*(?:#|NO|ID)?|INVOICE\s*#|REF\s*#|TRACE\s*#|AUTH(?:#|ORIZATION)?)\s*[:#]?\s*([A-Z0-9-]{4,14})/i.exec(
      t,
    );
  if (tm) out.trans = tm[1];
  if (out.litres === null && !isDec) out.missing.push("litres");
  void pickLine;
  return out;
}
function joinAriSheets(jsonText: string): Record<string, unknown> {
  let inp: { parts?: { name?: string; page?: number; turn?: number; part?: Record<string, unknown> }[] };
  try { inp = JSON.parse(jsonText) as typeof inp; } catch { return { ok: false, version: "G4xG8 v3", ari: "sheet", warnings: ["no_rows"] }; }
  const seen: Set<string> = new Set<string>();
  const parts: { ord: number; name: string; pg: number; turn: number; rows: AriSheetRow[]; s: Record<string, unknown> }[] = [];
  (inp.parts || []).forEach((x: { name?: string; page?: number; turn?: number; part?: Record<string, unknown> }, idx: number) => {
    const s: Record<string, unknown> = x.part || {};
    if (s.ari !== "sheet") return;
    const rows: AriSheetRow[] = Array.isArray(s.rows) ? (s.rows as AriSheetRow[]) : [];
    const key: string = rows.map((r: AriSheetRow) => `${r.date}/${r.trans}/${r.gross}`).join("|");
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    parts.push({
      ord: idx,
      name: typeof x.name === "string" ? x.name : "",
      pg: typeof x.page === "number" && x.page > 0 ? x.page : 1,
      turn: typeof x.turn === "number" ? x.turn : 0,
      rows,
      s,
    });
  });
  parts.sort((a, b) => {
    const uA: string = a.rows[0]?.unit || "ZZZZ";
    const uB: string = b.rows[0]?.unit || "ZZZZ";
    return uA === uB ? a.ord - b.ord : uA < uB ? -1 : 1;
  });
  const rows: AriSheetRow[] = [];
  const pagesMap: { p: number; name: string; pg: number; turn: number }[] = [];
  let unit = "";
  let card = "";
  let model = "";
  let month = "";
  let subdiv = "";
  let runDate = "";
  let dueDate = "";
  let client = "";
  let divSubdiv = "";
  let unitName = "";
  let invoiceNo = "";
  let totalGross: number | null = null;
  for (let pi = 0; pi < parts.length; pi++) {
    const p = parts[pi];
    const joinedPage: number = pi + 1;
    pagesMap.push({ p: joinedPage, name: p.name, pg: p.pg, turn: p.turn });
    if (!month && typeof p.s.month === "string") month = p.s.month;
    if (!subdiv && typeof p.s.subdiv === "string") subdiv = normalizeAriSubdiv(p.s.subdiv);
    if (!runDate && typeof p.s.runDate === "string") runDate = p.s.runDate;
    if (!dueDate && typeof p.s.dueDate === "string") dueDate = p.s.dueDate;
    if (!client && typeof p.s.client === "string") client = p.s.client;
    if (!divSubdiv && typeof p.s.divSubdiv === "string") divSubdiv = p.s.divSubdiv;
    if (!unitName && typeof p.s.unitName === "string") unitName = p.s.unitName;
    if (!invoiceNo && typeof p.s.invoiceNo === "string") invoiceNo = p.s.invoiceNo;
    if (typeof p.s.totalGross === "number") totalGross = p.s.totalGross;
    for (const r of p.rows) {
      const copy: AriSheetRow = { ...r, n: rows.length + 1, page: joinedPage };
      if (!copy.unit && unit) { copy.unit = unit; copy.card = card; copy.model = model; }
      else if (copy.unit) { unit = copy.unit; card = copy.card; model = copy.model; }
      rows.push(copy);
    }
  }
  const grossSum: number = round2(rows.reduce((a: number, r: AriSheetRow) => a + r.gross, 0));
  const missing: boolean = totalGross !== null && grossSum < totalGross - 0.05;
  return {
    ok: rows.length > 0 && !missing,
    version: "G4xG8 v3",
    ari: "sheet",
    invoiceNo,
    month,
    client,
    divSubdiv,
    subdiv,
    unitName,
    runDate,
    dueDate,
    pages: pagesMap.length,
    pagesMap,
    count: rows.length,
    gross: grossSum,
    billed: round2(rows.reduce((a: number, r: AriSheetRow) => a + r.billed, 0)),
    hst: round2(rows.reduce((a: number, r: AriSheetRow) => a + r.hst, 0)),
    litres: Math.round(rows.reduce((a: number, r: AriSheetRow) => a + r.lit, 0) * 10) / 10,
    totalGross,
    rows,
    warnings: rows.length === 0 ? ["no_rows"] : missing ? ["pages_missing"] : [],
  };
}
interface AriRowInput {
  id: number;
  date: string;
  trans: string;
  gross: number;
  hst: number;
  lit: number;
  card: string;
  loc: string;
}
interface AriPageInput {
  id: number;
  kind: string;
  text: string;
  rfrom?: string;
  rdate?: string;
  rtotal?: number | string;
  rlit?: number | string;
  rcard?: string;
  rtrans?: string;
  rstation?: string;
}
function dayDiff(a: string, b: string): number {
  const pa = /^(\d{4})-(\d\d)-(\d\d)$/.exec(a);
  const pb = /^(\d{4})-(\d\d)-(\d\d)$/.exec(b);
  if (!pa || !pb) return 999;
  const da = Date.UTC(+pa[1], +pa[2] - 1, +pa[3]);
  const db = Date.UTC(+pb[1], +pb[2] - 1, +pb[3]);
  return Math.round(Math.abs(da - db) / 86400000);
}
function hungarianMax(weights: number[][]): number[] {
  const n = weights.length;
  const m = n === 0 ? 0 : weights[0].length;
  const dim = Math.max(n, m);
  if (dim === 0) return [];
  let maxW = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) if (weights[i][j] > maxW) maxW = weights[i][j];
  const cost: number[][] = Array.from({ length: dim }, (_, i) =>
    Array.from({ length: dim }, (_, j) =>
      i < n && j < m ? maxW - weights[i][j] : maxW,
    ),
  );
  const u = new Float64Array(dim + 1);
  const v = new Float64Array(dim + 1);
  const p = new Int32Array(dim + 1);
  const way = new Int32Array(dim + 1);
  for (let i = 1; i <= dim; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(dim + 1).fill(Infinity);
    const used = new Uint8Array(dim + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= dim; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= dim; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const rowToCol = new Array<number>(n).fill(-1);
  for (let j = 1; j <= dim; j++) {
    if (p[j] >= 1 && p[j] <= n && j - 1 < m) rowToCol[p[j] - 1] = j - 1;
  }
  return rowToCol;
}
function matchAriGlobal(jsonText: string): Record<string, unknown> {
  let inp: { rows?: AriRowInput[]; pages?: AriPageInput[] };
  try {
    inp = JSON.parse(jsonText) as typeof inp;
  } catch {
    return {
      ok: false,
      version: "G4xG8 v3",
      ari: "match",
      warnings: ["bad_json"],
    };
  }
  const rows = inp.rows || [];
  const pages = (inp.pages || []).filter(
    (p) =>
      p.kind !== "Sheet" &&
      p.kind !== "Other" &&
      p.kind !== "Invoice" &&
      ((p.text || "").trim().length > 0 ||
        (p.rtotal !== undefined && p.rtotal !== "") ||
        Boolean(p.rdate)),
  );
  if (rows.length === 0 || pages.length === 0) {
    return {
      ok: false,
      version: "G4xG8 v3",
      ari: "match",
      algorithm: "hungarian-v3",
      matched: 0,
      missing: rows.length,
      rows: rows.map((r) => ({
        id: r.id,
        st: "Missing",
        page: 0,
        no: 0,
        score: 0,
        next: 0,
        ev: "",
      })),
      pages: pages.map((p) => ({ id: p.id, no: 0, several: false, rows: [] })),
      matches: [],
      unmatchedRows: rows.map((r) => r.id),
      unmatchedPages: pages.map((p) => p.id),
    };
  }
  const parsedPages = pages.map((p) => {
    const v = extractAriReceiptValues(p.text || "", p.kind, false);
    const rTotal =
      p.rtotal !== undefined && p.rtotal !== "" ? Number(p.rtotal) : v.total;
    const rDate = p.rdate || v.date;
    const rLit =
      p.rlit !== undefined && p.rlit !== "" ? Number(p.rlit) : v.litres;
    const rCard = p.rcard || v.card4;
    const rTrans = p.rtrans || v.trans;
    const rStation = p.rstation || v.station;
    const isTyped = /^DETAILS TYPED IN G4xG8/i.test((p.text || "").trim());
    return {
      p,
      v,
      rTotal: rTotal !== null && Number.isFinite(rTotal) ? rTotal : null,
      rDate,
      rLit: rLit !== null && Number.isFinite(rLit) ? rLit : null,
      rCard,
      rTrans,
      rStation,
      isTyped,
    };
  });
  const N = rows.length;
  const M = parsedPages.length;
  const rawScores: number[][] = Array.from({ length: N }, () =>
    new Array<number>(M).fill(0),
  );
  const weights: number[][] = Array.from({ length: N }, () =>
    new Array<number>(M).fill(0),
  );
  const evGrid: string[][][] = Array.from({ length: N }, () =>
    Array.from({ length: M }, () => []),
  );
  const repGrid: (number | null)[][] = Array.from({ length: N }, () =>
    new Array<number | null>(M).fill(null),
  );
  for (let i = 0; i < N; i++) {
    const r = rows[i];
    const rowAmtKey = r.gross.toFixed(2).replace(".", "");
    const rowCard4 = (r.card || "").slice(-4);
    const rowLocTok = foldText(r.loc || "").split(" ")[0] || "";
    for (let j = 0; j < M; j++) {
      const pp = parsedPages[j];
      let s = 0;
      const ev: string[] = [];
      if (pp.rTotal !== null) {
        if (nearMoney(pp.rTotal, r.gross, 0.02)) {
          s += 7;
          ev.push("amount");
        } else {
          const recKey = pp.rTotal.toFixed(2).replace(".", "");
          const litClose =
            pp.rLit !== null && r.lit > 0 && Math.abs(pp.rLit - r.lit) <= 0.06;
          const dg = pp.rDate && r.date ? dayDiff(pp.rDate, r.date) : 99;
          const cardOk = !!(pp.rCard && rowCard4 && pp.rCard === rowCard4);
          if (
            isOneDigitOcrConfusion(recKey, rowAmtKey) &&
            dg <= 1 &&
            (litClose || cardOk)
          ) {
            s += 5;
            ev.push("amount~");
            repGrid[i][j] = r.gross;
          }
        }
      }
      if (pp.rDate && r.date) {
        const dg = dayDiff(pp.rDate, r.date);
        if (dg === 0) {
          s += 5;
          ev.push("date");
        } else if (dg === 1) {
          s += 2;
          ev.push("date~");
        }
      }
      if (pp.rLit !== null && r.lit > 0) {
        if (Math.abs(pp.rLit - r.lit) <= 0.02) {
          s += 4;
          ev.push("litres");
        } else if (Math.abs(pp.rLit - r.lit) <= 0.08) {
          s += 2;
          ev.push("litres~");
        }
      }
      if (
        pp.rTrans &&
        r.trans &&
        ((pp.p.text || "").includes(r.trans) || pp.rTrans === r.trans)
      ) {
        s += 6;
        ev.push("trans");
      }
      if (pp.rCard && rowCard4 && pp.rCard === rowCard4) {
        s += 3;
        ev.push("card");
      }
      if (
        rowLocTok &&
        rowLocTok.length >= 3 &&
        foldText(`${pp.p.text || ""} ${pp.rStation}`).includes(rowLocTok)
      ) {
        s += 2;
        ev.push("loc");
      }
      if (
        pp.isTyped &&
        ev.includes("amount") &&
        (ev.includes("date") || ev.includes("date~"))
      ) {
        s += 2;
        ev.push("typed");
      }
      rawScores[i][j] = s;
      evGrid[i][j] = ev;
    }
  }
  for (let i = 0; i < N; i++) {
    const r = rows[i];
    if (
      rows.some((r2, r2i) => r2i !== i && nearMoney(r2.gross, r.gross, 0.005))
    )
      continue;
    let amtPages = 0;
    let onlyPage = -1;
    for (let j = 0; j < M; j++) {
      if (evGrid[i][j].includes("amount")) {
        amtPages++;
        onlyPage = j;
      }
    }
    if (amtPages === 1 && onlyPage >= 0) {
      rawScores[i][onlyPage] += 3;
      evGrid[i][onlyPage].push("only");
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      weights[i][j] = rawScores[i][j] >= 5 ? rawScores[i][j] : 0;
    }
  }
  const assign = hungarianMax(weights);
  const rowAssign = new Array<{
    j: number;
    score: number;
    ev: string[];
    repaired: number | null;
  } | null>(N).fill(null);
  const pageRows: number[][] = Array.from({ length: M }, () => []);
  for (let i = 0; i < N; i++) {
    const j = assign[i];
    if (j >= 0 && weights[i][j] >= 5) {
      rowAssign[i] = {
        j,
        score: weights[i][j],
        ev: [...evGrid[i][j]],
        repaired: repGrid[i][j],
      };
      pageRows[j].push(i);
    }
  }
  for (let i = 0; i < N; i++) {
    if (rowAssign[i]) continue;
    const r = rows[i];
    const rc = (r.card || "").slice(-4);
    for (let j = 0; j < M; j++) {
      if (pageRows[j].length === 0) continue;
      const r0 = rows[pageRows[j][0]];
      const r0c = (r0.card || "").slice(-4);
      if (r0.date !== r.date || !rc || r0c !== rc) continue;
      const combo = round2(r0.gross + r.gross);
      const comboStr = combo.toFixed(2);
      const pp = parsedPages[j];
      if (
        (pp.rTotal !== null && nearMoney(pp.rTotal, combo, 0.02)) ||
        (pp.p.text || "").replace(/,/g, "").includes(comboStr)
      ) {
        rowAssign[i] = { j, score: 9, ev: ["shared"], repaired: null };
        pageRows[j].push(i);
        break;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    if (rowAssign[i]) continue;
    let bestJ = -1;
    let bestS = 0;
    for (let j = 0; j < M; j++) {
      if (pageRows[j].length > 0 || pages[j].kind !== "Declaration") continue;
      if (evGrid[i][j].includes("date") && rawScores[i][j] > bestS) {
        bestS = rawScores[i][j];
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      rowAssign[i] = {
        j: bestJ,
        score: bestS,
        ev: [...evGrid[i][bestJ], "declaration"],
        repaired: repGrid[i][bestJ],
      };
      pageRows[bestJ].push(i);
    }
  }
  let seqNo = 0;
  const pageNo: Record<number, number> = {};
  const matches: Record<string, unknown>[] = [];
  const outRows = rows.map((r, i) => {
    const h = rowAssign[i];
    if (!h)
      return {
        id: r.id,
        st: "Missing",
        page: 0,
        no: 0,
        score: 0,
        next: 0,
        ev: "",
      };
    if (pageNo[h.j] === undefined) {
      seqNo++;
      pageNo[h.j] = seqNo;
    }
    let next = 0;
    for (let j2 = 0; j2 < M; j2++) {
      if (j2 !== h.j && rawScores[i][j2] > next) next = rawScores[i][j2];
    }
    let rival = 0;
    for (let i2 = 0; i2 < N; i2++) {
      if (i2 !== i && !pageRows[h.j].includes(i2) && rawScores[i2][h.j] > rival)
        rival = rawScores[i2][h.j];
    }
    const runnerUp = Math.max(next, rival);
    const sure = h.score >= 10 && h.score - runnerUp >= 4;
    const isDec = pages[h.j].kind === "Declaration";
    const st = isDec
      ? sure
        ? "Declaration"
        : "Check"
      : sure
        ? "Matched"
        : "Check";
    matches.push({
      rowId: r.id,
      pageId: pages[h.j].id,
      score: h.score,
      next: runnerUp,
      st,
      ev: h.ev,
      repairedTotal: h.repaired,
    });
    return {
      id: r.id,
      st,
      page: pages[h.j].id,
      no: pageNo[h.j],
      score: h.score,
      next: runnerUp,
      ev: h.ev.join("+"),
    };
  });
  const outPages = pages.map((p, j) => ({
    id: p.id,
    no: pageNo[j] === undefined ? 0 : pageNo[j],
    several: false,
    rows: pageRows[j].map((ri) => rows[ri].id),
  }));
  return {
    ok: true,
    version: "G4xG8 v3",
    ari: "match",
    algorithm: "hungarian-v3",
    matched: outRows.filter((x) => x.st !== "Missing").length,
    missing: outRows.filter((x) => x.st === "Missing").length,
    rows: outRows,
    pages: outPages,
    matches,
    unmatchedRows: rows.filter((_, i) => !rowAssign[i]).map((r) => r.id),
    unmatchedPages: pages
      .filter((_, j) => pageRows[j].length === 0)
      .map((p) => p.id),
  };
}
interface PageClassification {
  page: number;
  kind: string;
  conf: ConfLevel;
  formNo: string;
  titled: boolean;
}
const BUYER_EMAIL_RE = /^\s*(from|sent|to|cc|subject|de|envoy[eé]|objet)\s*:/i;
function detectFormNumber(
  text: string,
  fields: FormField[],
): { no: string; edition: string; title: string } {
  let no = "";
  if (
    /\b(DND\s*[- ]?\s*645|MDN\s*[- ]?\s*645)\b/i.test(text) ||
    fields.some((f) =>
      /ExpInit|CommitAuth|DetailNumber|MandatoryNo\.FC_No/i.test(f.shortName),
    )
  ) {
    no = "DND 645";
  } else if (
    /\bGC\s*[- ]?\s*111\b/i.test(text) ||
    /GOVERNMENT\s+OF\s+CANADA\s+PURCHASE\s+ORDER|BON\s+DE\s+COMMANDE\s+DU\s+GOUVERNEMENT\s+DU\s+CANADA/i.test(
      text,
    )
  ) {
    no = "GC 111";
  } else if (/\b(PWGSC[-\s]?TPSGC|TPSGC[-\s]?PWGSC)\s*[- ]?\s*942\b/i.test(text)) {
    no = "PWGSC-TPSGC 942";
  } else if (/\b(CF|FC|DND)\s*[- ]?\s*942\b/i.test(text)) {
    no = "CF 942";
  } else if (
    /CALL[- ]?UP\s+AGAINST\s+A\s+STANDING\s+OFFER|COMMANDE\s+SUBS[EÉ]QUENTE\s+[ÀA]\s+UNE\s+OFFRE\s+[ÀA]\s+COMMANDES/i.test(
      text,
    )
  ) {
    no = "PWGSC-TPSGC 942";
  } else {
    const m = /\b(PWGSC[-\s]?TPSGC\s*\d{3,4}|DND\s*2227|GC\s*[- ]?\d{3,4})\b/i.exec(
      text,
    );
    if (m && m[1]) {
      no = m[1].toUpperCase().replace(/\s+/g, " ").replace(/^GC-/, "GC ");
    }
  }
  const ed =
    /\((\d{2}-\d{4}|\d{4}-\d{2})\)|\bEdition\s*[:#]?\s*(\d{2}-\d{4}|\d{4}-\d{2})/i.exec(
      text,
    );
  const title = /REQUISITION FOR MOBILE SUPPORT EQUIPMENT/i.test(text)
    ? "Requisition for Mobile Support Equipment"
    : no === "GC 111"
      ? "Government of Canada Purchase Order"
      : no === "PWGSC-TPSGC 942" || no === "CF 942"
        ? "Call-up Against a Standing Offer"
        : "";
  return { no, edition: ed ? ed[1] || ed[2] || "" : "", title };
}
function classifyPage(
  pageLines: TextLine[],
  pageFields: FormField[],
): PageClassification {
  const page = pageLines[0]?.page || pageFields[0]?.page || 1;
  const rawText = pageLines.map((l) => l.text).join("\n");
  const upper = rawText.toUpperCase();
  const form = detectFormNumber(rawText, pageFields);
  if (
    /SERVICE CARD ACTIVITY DETAILS/i.test(upper) ||
    (/SUPPLIER/.test(upper) &&
      /BILLED AMOUNT/.test(upper) &&
      /GROSS AMOUNT/.test(upper))
  ) {
    return {
      page,
      kind: "ari_sheet",
      conf: "high",
      formNo: form.no,
      titled: true,
    };
  }
  if (
    /ARI FINANCIAL SERVICES|ARI FINANCIAL|HOLMAN|INVOICE\/FACTURE/i.test(upper) &&
    /INVOICE NO|INVOICE TOTAL DUE/i.test(upper)
  ) {
    return {
      page,
      kind: "ari_invoice",
      conf: "high",
      formNo: form.no,
      titled: true,
    };
  }
  if (
    /DND 645/i.test(form.no) ||
    /REQUISITION FOR MOBILE SUPPORT EQUIPMENT/i.test(upper)
  ) {
    return {
      page,
      kind: "dnd645",
      conf: "high",
      formNo: "DND 645",
      titled: true,
    };
  }
  if (
    form.no === "GC 111" ||
    /\bGC\s*[- ]?111\b|GOVERNMENT\s+OF\s+CANADA\s+PURCHASE\s+ORDER/i.test(upper)
  ) {
    return {
      page,
      kind: "gc111",
      conf: "high",
      formNo: "GC 111",
      titled: true,
    };
  }
  if (
    form.no === "PWGSC-TPSGC 942" ||
    form.no === "CF 942" ||
    /CALL[- ]?UP\s+AGAINST\s+A\s+STANDING\s+OFFER|COMMANDE\s+SUBS[EÉ]QUENTE\s+[ÀA]\s+UNE\s+OFFRE\s+[ÀA]\s+COMMANDES/i.test(
      upper,
    )
  ) {
    return {
      page,
      kind: "cf942",
      conf: "high",
      formNo: form.no || "PWGSC-TPSGC 942",
      titled: true,
    };
  }
  if (
    /STATUTORY DECLAR|PERSONAL DECLAR|SOLEMNLY DECLARE|DECLARE SOLENNELLEMENT|LOST RECEIPT|MISPLACED (?:THE |MY )?RECEIPT|IN LIEU OF (?:A |THE )?RECEIPT|CERTIFY THAT I PAID/i.test(
      upper,
    )
  ) {
    return {
      page,
      kind: "declaration",
      conf: "high",
      formNo: form.no,
      titled: true,
    };
  }
  if (
    /\b(?:BUSINESS\s+BANKING\s+STATEMENT|ACCOUNT\s+STATEMENT|CHEQUING\s+STATEMENT|SAVINGS\s+STATEMENT|MONTHLY\s+STATEMENT|STATEMENT\s+OF\s+ACCOUNT|RELEV[EÉ]\s+DE\s+COMPTE)\b/i.test(
      upper,
    ) ||
    (/\bOPENING\b[\s\S]{0,40}\bBALANCE\b/i.test(upper) &&
      /\bCLOSING\b[\s\S]{0,40}\bBALANCE\b/i.test(upper) &&
      /\b(?:STATEMENT|ACCOUNT|DEBITED|CREDITED|BANKING)\b/i.test(upper))
  ) {
    return {
      page,
      kind: "statement",
      conf: "high",
      formNo: form.no,
      titled: true,
    };
  }
  const soaScore =
    (/\bSTANDING OFFER\b|\bOFFRE [ÀA] COMMANDES?\b|\bCALL[- ]?UP AGAINST\b|\b(?:PWGSC[-\s]?TPSGC|CF|FC)\s*942\b/i.test(
      upper,
    )
      ? 3
      : 0) +
    (/\b(?:SOA|SO)\s*(?:#|NO|NUMBER)?\s*[:#]?\s*[A-Z]\d{4}[-\s]\d{4,6}/i.test(
      upper,
    )
      ? 3
      : 0) +
    (/\bCONTRACT\s*(?:#|NO|NUMBER)\b|\bLIMITATION OF EXPENDITURE\b|\bCALL[- ]?UP LIMIT\b/i.test(
      upper,
    )
      ? 2
      : 0) +
    (/\bDND\s*2227\b|\bLOCAL PURCHASE ORDER\b/i.test(upper) ? 2 : 0);
  if (soaScore >= 3) {
    const kind =
      /\bCONTRACT\b/i.test(upper) && !/\bSTANDING OFFER\b|\bSOA\b/i.test(upper)
        ? "contract"
        : "soa";
    return {
      page,
      kind,
      conf: soaScore >= 5 ? "high" : "medium",
      formNo: form.no,
      titled: true,
    };
  }
  if (
    /\b(?:ADD TO CART|BUY NOW|SOLD BY|SHIPS FROM|FREE DELIVERY|AJOUTER AU PANIER|IN STOCK)\b/i.test(
      upper,
    ) &&
    !/\bINVOICE\s*(?:#|NO)\b/i.test(upper)
  ) {
    return { page, kind: "web_listing", conf: "low", formNo: "", titled: true };
  }
  const headTop = pageLines
    .slice(0, 14)
    .map((l) => l.text)
    .join("\n");
  const isQuoteTitle =
    /\b(?:QUOTATION|QUOTE|ESTIMATE|PROPOSAL|SOUMISSION|DEVIS)\b/i.test(headTop);
  const isInvTitle =
    /\b(?:TAX INVOICE|INVOICE|FACTURE)\b/i.test(headTop) &&
    !/\bQUOTE\b|\bESTIMATE\b/i.test(headTop);
  const isGasReceipt =
    (/\b(?:LITRES?|LTRS?|PUMP|POMPE|UNLEADED|DIESEL|GAS\s+BAR|FUEL\s+RECEIPT)\b/i.test(
      upper,
    ) ||
      /\d\.\d{3}\s*\/?\s*L\b/i.test(upper) ||
      (ARI_BRANDS.test(upper) && /\b(?:TOTAL|PAID|CARD|L\b)\b/i.test(upper))) &&
    (/\$\s*\d+\.\d{2}|\d\.\d{3}\s*\/?\s*L|\bTOTAL\b/i.test(upper));
  const isReceiptTitle =
    /\b(?:TRANSACTION RECORD|SALES RECEIPT|RECEIPT|POS RECEIPT|CUSTOMER COPY)\b/i.test(
      upper,
    );
  const isPacking =
    /\b(?:PACKING SLIP|DELIVERY SLIP|BORDEREAU D'EXPEDITION)\b/i.test(headTop);
  const isPo = /\b(?:PURCHASE ORDER|BON DE COMMANDE)\b/i.test(headTop);
  if (isQuoteTitle)
    return { page, kind: "quote", conf: "high", formNo: "", titled: true };
  if (isInvTitle)
    return { page, kind: "invoice", conf: "high", formNo: "", titled: true };
  if (isPacking)
    return {
      page,
      kind: "packing_slip",
      conf: "medium",
      formNo: "",
      titled: true,
    };
  if (isPo)
    return {
      page,
      kind: "purchase_order",
      conf: "medium",
      formNo: "",
      titled: true,
    };
  if (isGasReceipt)
    return { page, kind: "gas_receipt", conf: "high", formNo: "", titled: true };
  if (isReceiptTitle)
    return { page, kind: "receipt", conf: "high", formNo: "", titled: true };
  if (pageFields.length >= 4)
    return {
      page,
      kind: "form",
      conf: "medium",
      formNo: form.no,
      titled: !!form.no,
    };
  if (
    new Set(
      pageLines
        .slice(0, 6)
        .map((l) => BUYER_EMAIL_RE.exec(l.text)?.[1]?.toLowerCase() || "")
        .filter((k) => !!k),
    ).size >= 2
  ) {
    return { page, kind: "email", conf: "medium", formNo: "", titled: true };
  }
  if (/\b(?:INVOICE|FACTURE)\b/i.test(upper))
    return { page, kind: "invoice", conf: "medium", formNo: "", titled: false };
  if (/\b(?:QUOTE|QUOTATION|ESTIMATE|SOUMISSION)\b/i.test(upper))
    return { page, kind: "quote", conf: "medium", formNo: "", titled: false };
  return { page, kind: "quote", conf: "low", formNo: "", titled: false };
}
function classifyDocument(
  graph: LayoutGraph,
  profile: DocProfile,
): {
  pageClasses: PageClassification[];
  primaryKind: string;
  primaryConf: ConfLevel;
  requestedKindMatch: boolean;
} {
  const pageClasses = graph.pages.map((p) =>
    classifyPage(graph.pageLines.get(p.page) || [], p.fields),
  );
  const firstTitled = pageClasses.find((c) => c.titled) || pageClasses[0];
  let primaryKind = firstTitled ? firstTitled.kind : "quote";
  let primaryConf: ConfLevel = firstTitled ? firstTitled.conf : "none";
  let requestedKindMatch = true;
  if (profile === "dnd645") {
    requestedKindMatch = primaryKind === "dnd645";
  } else if (profile === "gc111") {
    requestedKindMatch =
      primaryKind === "gc111" || primaryKind === "purchase_order";
  } else if (profile === "cf942") {
    requestedKindMatch = primaryKind === "cf942" || primaryKind === "soa";
  } else if (profile === "invoice") {
    requestedKindMatch =
      primaryKind === "invoice" || primaryKind === "ari_invoice";
  } else if (profile === "quote") {
    requestedKindMatch =
      primaryKind === "quote" ||
      primaryKind === "web_listing" ||
      primaryKind === "soa" ||
      primaryKind === "contract" ||
      primaryKind === "cf942";
  } else if (profile === "soa" || profile === "contract") {
    requestedKindMatch =
      primaryKind === "soa" ||
      primaryKind === "contract" ||
      primaryKind === "cf942";
  } else if (profile === "gas_receipt") {
    requestedKindMatch =
      primaryKind === "gas_receipt" || primaryKind === "declaration";
  } else if (profile === "receipt" || profile === "declaration") {
    requestedKindMatch =
      primaryKind === "receipt" ||
      primaryKind === "gas_receipt" ||
      primaryKind === "declaration";
  } else if (profile === "ari_sheet") {
    requestedKindMatch = primaryKind === "ari_sheet";
  } else if (profile === "ari_invoice") {
    requestedKindMatch = primaryKind === "ari_invoice";
  }
  return { pageClasses, primaryKind, primaryConf, requestedKindMatch };
}
function estimateSlope(spans: Span[]): number {
  const wide = spans.filter(
    (s) => s.text.trim().length >= 4 && s.w > s.h * 1.4 && s.w < 400,
  );
  if (wide.length < 8) return 0;
  const pairs: { dx: number; dy: number }[] = [];
  for (let i = 0; i < Math.min(wide.length, 60); i++) {
    const a = wide[i];
    const ay = a.y + a.h * 0.5;
    for (let j = i + 1; j < Math.min(wide.length, 60); j++) {
      const b = wide[j];
      const dx = b.x + b.w * 0.5 - (a.x + a.w * 0.5);
      const dy = b.y + b.h * 0.5 - ay;
      if (Math.abs(dx) > 120 && Math.abs(dy) < Math.abs(dx) * 0.035) {
        pairs.push({ dx, dy });
      }
    }
  }
  if (pairs.length < 4) return 0;
  const slopes = pairs.map((p) => p.dy / p.dx).sort((a, b) => a - b);
  const med = slopes[Math.floor(slopes.length / 2)];
  return Math.abs(med) <= 0.035 ? med : 0;
}
function groupPageSpansToLines(page: PageModel): TextLine[] {
  const spans = page.spans.filter((s) => s.text && /\S/.test(s.text));
  if (spans.length === 0) return [];
  const slope = page.method === "ocr" ? estimateSlope(spans) : 0;
  const effY = (s: Span): number => s.y + s.h * 0.5 - slope * (s.x + s.w * 0.5);
  const sorted = spans.slice().sort((a, b) => effY(a) - effY(b));
  const hs = spans
    .map((s) => s.h)
    .filter((h) => h > 2 && h < 80)
    .sort((a, b) => a - b);
  const medH = hs.length > 0 ? hs[Math.floor(hs.length / 2)] : 11;
  const yTol = Math.max(4.5, medH * 0.52);
  const buckets: { cy: number; spans: Span[] }[] = [];
  for (const sp of sorted) {
    const y = effY(sp);
    const last = buckets.length > 0 ? buckets[buckets.length - 1] : null;
    if (last && Math.abs(y - last.cy) <= yTol) {
      last.spans.push(sp);
      last.cy =
        last.spans.reduce((acc, q) => acc + effY(q), 0) / last.spans.length;
    } else {
      buckets.push({ cy: y, spans: [sp] });
    }
  }
  return buckets.map((b, idx) => {
    const rowSpans = b.spans.slice().sort((x, y) => x.x - y.x);
    let text = "";
    let prevEnd = rowSpans[0].x;
    for (let i = 0; i < rowSpans.length; i++) {
      const sp = rowSpans[i];
      if (i > 0) {
        const gap = sp.x - prevEnd;
        const fs = Math.max(6, sp.fontSize || medH);
        if (gap >= Math.max(11, fs * 1.15)) text += "  ";
        else if (
          gap >= fs * 0.15 &&
          !text.endsWith(" ") &&
          !sp.text.startsWith(" ")
        )
          text += " ";
      }
      text += sp.text;
      prevEnd = Math.max(prevEnd, sp.x + sp.w);
    }
    const clean = text.replace(/\s+$/, "");
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      fSum = 0;
    for (const sp of rowSpans) {
      if (sp.x < x0) x0 = sp.x;
      if (sp.y < y0) y0 = sp.y;
      if (sp.x + sp.w > x1) x1 = sp.x + sp.w;
      if (sp.y + sp.h > y1) y1 = sp.y + sp.h;
      fSum += sp.fontSize || medH;
    }
    return {
      page: page.page,
      lineIndex: idx,
      y: b.cy,
      y0,
      y1,
      x0,
      x1,
      fontSize: fSum / rowSpans.length,
      spans: rowSpans,
      text: clean,
      norm: foldText(clean),
    };
  });
}
function buildLayoutGraph(pages: PageModel[]): LayoutGraph {
  const lines: TextLine[] = [];
  const pageLines = new Map<number, TextLine[]>();
  const pageText = new Map<number, string>();
  const pageChunks: string[] = [];
  for (const p of pages) {
    const ls = groupPageSpansToLines(p);
    pageLines.set(p.page, ls);
    for (const l of ls) lines.push(l);
    const txt = ls.map((l) => l.text).join("\n");
    pageText.set(p.page, txt);
    if (txt.trim()) pageChunks.push(txt);
  }
  return { pages, lines, pageLines, pageText, fullText: pageChunks.join("\n") };
}
function spansInBox(
  page: PageModel,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Span[] {
  return page.spans
    .filter((s) => {
      const cx = s.x + s.w * 0.5;
      const cy = s.y + s.h * 0.5;
      return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
    })
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
}
function spansRightOf(
  page: PageModel,
  anchor: Span,
  maxDx = 350,
  maxDy = 10,
): Span[] {
  const ay = anchor.y + anchor.h * 0.5;
  const ax1 = anchor.x + anchor.w;
  return page.spans
    .filter(
      (s) =>
        s !== anchor &&
        s.x >= ax1 - 3 &&
        s.x <= ax1 + maxDx &&
        Math.abs(s.y + s.h * 0.5 - ay) <= maxDy,
    )
    .sort((a, b) => a.x - b.x);
}
function spansBelow(
  page: PageModel,
  anchor: Span,
  maxDy = 42,
  xPad = 28,
): Span[] {
  const ay1 = anchor.y + anchor.h;
  const ax0 = anchor.x - xPad;
  const ax1 = anchor.x + anchor.w + xPad * 4;
  return page.spans
    .filter(
      (s) =>
        s !== anchor &&
        s.y >= anchor.y + 1 &&
        s.y <= ay1 + maxDy &&
        s.x + s.w >= ax0 &&
        s.x <= ax1,
    )
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
}
function detectTableColumns(
  lines: TextLine[],
  colSpecs: { key: string; re: RegExp }[],
  minHits = 3,
): { headerIdx: number; cols: TableColumn[] } | null {
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.spans.length < 2) continue;
    const matched: TableColumn[] = [];
    const usedKeys = new Set<string>();
    for (const sp of ln.spans) {
      const txt = sp.text.trim();
      for (const spec of colSpecs) {
        if (!usedKeys.has(spec.key) && spec.re.test(txt)) {
          usedKeys.add(spec.key);
          matched.push({
            key: spec.key,
            x0: sp.x,
            x1: sp.x + sp.w,
            xc: sp.x + sp.w * 0.5,
          });
          break;
        }
      }
    }
    if (matched.length >= minHits) {
      matched.sort((a, b) => a.xc - b.xc);
      return { headerIdx: i, cols: matched };
    }
  }
  return null;
}
function fillBlankRunsWithFields(text: string, fields: FormField[]): string {
  const filled = fields
    .filter(
      (f) =>
        (f.type === "text" || f.type === "choice" || f.type === "xfa") &&
        f.value.trim() !== "",
    )
    .slice()
    .sort((a, b) => {
      if (!a.bbox || !b.bbox) return 0;
      return Math.abs(a.bbox[1] - b.bbox[1]) > 5
        ? a.bbox[1] - b.bbox[1]
        : a.bbox[0] - b.bbox[0];
    });
  if (filled.length === 0) return text;
  const blanks = text.match(/_{3,}/g) || [];
  if (blanks.length === filled.length && blanks.length > 0) {
    let idx = 0;
    return text
      .replace(/_{3,}/g, () => ` ${filled[idx++].value.trim()} `)
      .replace(/[ \t]{2,}/g, " ");
  }
  const extra = filled.map(
    (f) =>
      `${(f.label || f.shortName || f.name).replace(/[:\s]+$/, "")}: ${f.value.trim()}`,
  );
  return `${text}\n\n${extra.join("\n")}`;
}
const BUYER_RE =
  /\b(department of national defence|minist[eè]re de la d[eé]fense|32\s*cbg|32\s*gbc|g4|g8|canadian armed forces|forces arm[eé]es|receiver general|pwgsc|pspc|denison armouries|dnd\b|caf\b)\b/i;
const CORP_RE =
  /\b(inc\.?|ltd\.?|corp\.?|corporation|llc|llp|lt[eé]e|enr\.?|co\.?|company|solutions|services|supply|supplies|equipment|[eé]quipement|industries|systems|group|canada)\b/i;
const LABEL_STOP_RE =
  /^(?:bill\s*to|ship\s*to|sold\s*to|client|customer|attn|attention|remit\s*to|facturer\s*[àa]|exp[eé]dier\s*[àa]|prepared\s*for|quote|quotation|estimate|invoice|facture|date|page|subtotal|total|gst|hst|tps|tvh|pst|qst)\b/i;
const SUB_RE =
  /^(?:sub\s*-?\s*total|sous\s*-?\s*total|subtotal\b|net\s+amount|amount\s+before\s+tax|avant\s+taxes?)/i;
const TAX_RE = /\b(?:hst|gst|pst|qst|tv[hq]|tps|tax(?:e|es)?|sales\s+tax)\b/i;
const PAID_RE =
  /^(?:amount\s+paid|paid|payment\s+received|pay[eé]|montant\s+pay[eé]|deposit)\b/i;
const CHARGE_RE =
  /^(?:shipping|freight|delivery|handling|frais\s+de\s+port|livraison|enviro|eco\s+fee)\b/i;
const DISC_RE =
  /^(?:discount|less\s+discount|rebate|rabais|remise|escompte)\b/i;
const TOTAL_RE =
  /\b(?:grand\s+total|total\s+due|balance\s+due|amount\s+due|invoice\s+total|quote\s+total|total\s+cad|total\s+usd|montant\s+total|montant\s+[àa]\s+payer|solde\s+[àa]\s+payer|total)\b/i;
const NOT_TOTAL_RE =
  /\b(?:sub\s*-?\s*total|sous\s*-?\s*total|before\s+tax|tax\s+total|total\s+tax|total\s+qty|total\s+items?|total\s+units?|saving|points?)\b/i;
const TABLE_COLS: { key: string; re: RegExp }[] = [
  {
    key: "code",
    re: /^(?:item\s*#?|sku|part\s*#?|code|model|cat\s*#?|p\/n|no\.?)$/i,
  },
  {
    key: "desc",
    re: /^(?:description|item\s+description|product|service|details?|particulars|d[eé]signation)$/i,
  },
  { key: "qty", re: /^(?:qty|quantity|qt[eé]|quantit[eé]|ord(?:ered)?)$/i },
  { key: "uom", re: /^(?:uom|unit|u\/m|measure|unit[eé])$/i },
  {
    key: "unitPrice",
    re: /^(?:unit\s*price|rate|price|each|prix\s*unit(?:aire)?|p\.u\.)$/i,
  },
  { key: "tax", re: /^(?:tax|gst|hst|tps|tvh)$/i },
  {
    key: "amount",
    re: /^(?:amount|ext(?:ended)?(?:\s*price)?|line\s*total|total|montant|net\s+amount)$/i,
  },
];
function detectLang(lines: TextLine[]): "en" | "fr" {
  let fr = 0;
  let en = 0;
  for (const l of lines) {
    if (
      /\b(soumission|facture|montant|livraison|sous[- ]total|quantit[eé]|fournisseur)\b/i.test(
        l.text,
      )
    )
      fr++;
    if (
      /\b(quotation|invoice|subtotal|shipping|quantity|vendor|amount|quote)\b/i.test(
        l.text,
      )
    )
      en++;
  }
  return fr > en ? "fr" : "en";
}
function detectCurrency(lines: TextLine[]): "CAD" | "USD" {
  for (const l of lines) {
    if (/\bUSD\b|\bUS\s*\$|\bU\.S\.\s*DOLLARS\b/i.test(l.text)) return "USD";
  }
  return "CAD";
}
function extractVendor(
  lines: TextLine[],
  pageHeight: number,
): { vendor: string; conf: ConfLevel } {
  const topLines = lines.filter(
    (l) => l.page === 1 && l.y <= Math.max(360, pageHeight * 0.45),
  );
  for (const l of topLines) {
    const m =
      /^(?:vendor|supplier|from|fournisseur|sold\s+by|vendu\s+par)\s*[:#]\s*(.+)$/i.exec(
        l.text.trim(),
      );
    if (m) {
      const v = m[1].split(/\s{2,}/)[0].trim();
      if (v.length >= 2 && !BUYER_RE.test(v))
        return { vendor: v.slice(0, 90), conf: "high" };
    }
  }
  let best = "";
  let bestScore = -1;
  for (let i = 0; i < Math.min(topLines.length, 16); i++) {
    const ln = topLines[i];
    const leftText =
      (ln.spans[0]?.x ?? 0) < 280
        ? ln.spans
          .filter((s) => s.x < 340)
          .map((s) => s.text)
          .join(" ")
          .trim()
        : ln.text.trim();
    const cand = leftText.replace(/\s{2,}.*$/, "").trim();
    if (cand.length < 3 || cand.length > 85) continue;
    if (BUYER_RE.test(cand) || LABEL_STOP_RE.test(cand)) continue;
    if (
      /^\d{1,5}\s+\w+|^(?:tel|phone|fax|email|www\.|http|\(\d{3}\))/i.test(cand)
    )
      continue;
    if (/^\$?\d[\d.,]*$/.test(cand)) continue;
    let sc = 1;
    if (ln.fontSize >= 14) sc += 3;
    else if (ln.fontSize >= 11.5) sc += 1;
    if (CORP_RE.test(cand)) sc += 4;
    if (i <= 2) sc += 2;
    if (
      /[A-Za-z]/.test(cand) &&
      cand === cand.toUpperCase() &&
      cand.length >= 4
    )
      sc += 1;
    if (sc > bestScore) {
      bestScore = sc;
      best = cand;
    }
  }
  if (best) return { vendor: best, conf: bestScore >= 6 ? "high" : "medium" };
  return { vendor: "", conf: "none" };
}
function extractHeaderIds(lines: TextLine[]): {
  docNo: string;
  poNumber: string;
  vendorBN: string;
  docDate: string;
  dateConf: ConfLevel;
  dateAmbiguous: boolean;
  validUntil: string;
  dueDate: string;
} {
  let docNo = "";
  let poNumber = "";
  let vendorBN = "";
  let docDate = "";
  let dateConf: ConfLevel = "none";
  let dateAmbiguous = false;
  let validUntil = "";
  let dueDate = "";
  for (const l of lines) {
    const t = l.text;
    if (!vendorBN) {
      const bm = /\b(\d{9}\s*RT\s*\d{4})\b/i.exec(t);
      if (bm) vendorBN = bm[1].replace(/\s+/g, "").toUpperCase();
    }
    if (!poNumber) {
      const pm =
        /\b(?:P\.?\s*O\.?|Purchase\s+Order|Bon\s+de\s+commande)\s*(?:#|No\.?|Number)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{2,24})/i.exec(
          t,
        );
      if (pm && !/^(date|amount|total|vendor|terms)$/i.test(pm[1]))
        poNumber = pm[1];
    }
    if (!docNo) {
      const dm =
        /\b(?:Quote|Quotation|Estimate|Invoice|Facture|Soumission|Devis|Order)\s*(?:#|No\.?|Number|Num[eé]ro)?\s*[:#]\s*([A-Z0-9][A-Z0-9\-/]{2,26})/i.exec(
          t,
        ) ||
        /\b(?:Quote|Invoice|Facture)\s*#\s*([A-Z0-9][A-Z0-9\-/]{2,26})/i.exec(
          t,
        );
      if (dm && !/^(date|total|amount|page|to)$/i.test(dm[1])) docNo = dm[1];
    }
    const ds = findDates(t);
    if (ds.length > 0) {
      if (
        !validUntil &&
        /\b(?:valid\s*(?:until|thru|to)|expir(?:es|y)|valide\s+jusqu)\b/i.test(
          t,
        )
      ) {
        validUntil = ds[0].iso;
      } else if (
        !dueDate &&
        /\b(?:due\s*date|payment\s*due|payable|echeance|[eé]ch[eé]ance)\b/i.test(
          t,
        )
      ) {
        dueDate = ds[0].iso;
      } else if (
        !docDate &&
        /\b(?:quote\s*date|invoice\s*date|date\s+de\s+(?:facture|soumission)|date\s*[:#]|issued)\b/i.test(
          t,
        )
      ) {
        docDate = ds[0].iso;
        dateAmbiguous = ds[0].ambiguous;
        dateConf = ds[0].sure ? "high" : "medium";
      }
    }
  }
  if (!docDate) {
    for (const l of lines.slice(0, 30)) {
      const ds = findDates(l.text);
      if (ds.length > 0 && !/\b(?:valid|expir|due|echeance)\b/i.test(l.text)) {
        docDate = ds[0].iso;
        dateAmbiguous = ds[0].ambiguous;
        dateConf = ds[0].sure ? "medium" : "low";
        break;
      }
    }
  }
  return {
    docNo,
    poNumber,
    vendorBN,
    docDate,
    dateConf,
    dateAmbiguous,
    validUntil,
    dueDate,
  };
}
function solveTotals(lines: TextLine[]): {
  subtotal: number;
  tax: number;
  taxIncluded: boolean;
  total: number;
  totalConf: ConfLevel;
  amountPaid: number;
  balanceDue: number;
  amountsFrom: string;
} {
  let subtotal = 0;
  let taxSum = 0;
  let taxLineFound = false;
  let explicitTaxTotal = 0;
  let charges = 0;
  let discounts = 0;
  let amountPaid = 0;
  let balanceDue = 0;
  const totalCands: { v: number; pri: number; idx: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].text.trim();
    const ms = findMoney(t);
    if (ms.length === 0) continue;
    const val = ms[ms.length - 1].v;
    const labelPart = t
      .slice(0, ms[ms.length - 1].s)
      .replace(/[:\-$(\s]+$/, "")
      .trim();
    if (SUB_RE.test(labelPart) && val >= 0) {
      subtotal = val;
    } else if (/^total\s+tax(?:es)?$/i.test(labelPart) && val >= 0) {
      explicitTaxTotal = val;
    } else if (
      TAX_RE.test(labelPart) &&
      !TOTAL_RE.test(labelPart.replace(TAX_RE, "")) &&
      val >= 0
    ) {
      taxSum = round2(taxSum + val);
      taxLineFound = true;
    } else if (CHARGE_RE.test(labelPart) && val >= 0) {
      charges = round2(charges + val);
    } else if (DISC_RE.test(labelPart)) {
      discounts = round2(discounts + Math.abs(val));
    } else if (PAID_RE.test(labelPart) && val >= 0) {
      amountPaid = val;
    } else if (!NOT_TOTAL_RE.test(labelPart) && TOTAL_RE.test(labelPart)) {
      const isStrong =
        /\b(grand|invoice|quote|montant\s+total|total\s+cad|total\s+usd|total\s+due)\b/i.test(
          labelPart,
        );
      const isDue = /\b(balance\s+due|solde)\b/i.test(labelPart);
      if (isDue) balanceDue = val;
      totalCands.push({ v: val, pri: isStrong ? 3 : isDue ? 1 : 2, idx: i });
    }
  }
  const tax =
    explicitTaxTotal > 0 ? explicitTaxTotal : taxLineFound ? taxSum : 0;
  let total = 0;
  let totalConf: ConfLevel = "none";
  let amountsFrom = "";
  let taxIncluded = false;
  if (totalCands.length > 0) {
    const expected =
      subtotal > 0 ? round2(subtotal + charges - discounts + tax) : 0;
    const balanced =
      expected > 0
        ? totalCands.find((c) => nearMoney(c.v, expected, 0.03))
        : undefined;
    if (balanced) {
      total = balanced.v;
      totalConf = "high";
      amountsFrom = "balanced";
    } else {
      totalCands.sort((a, b) => b.pri - a.pri || b.idx - a.idx);
      total = totalCands[0].v;
      amountsFrom = "label";
      totalConf = totalCands[0].pri >= 3 ? "high" : "medium";
      if (
        subtotal > 0 &&
        tax > 0 &&
        nearMoney(subtotal, total) &&
        !nearMoney(subtotal + tax, total)
      ) {
        taxIncluded = true;
      }
    }
  } else if (subtotal > 0) {
    total = round2(subtotal + charges - discounts + tax);
    totalConf = tax > 0 ? "medium" : "low";
    amountsFrom = "computed";
  }
  if (balanceDue === 0 && total > 0) {
    balanceDue = round2(Math.max(0, total - amountPaid));
  }
  return {
    subtotal,
    tax,
    taxIncluded,
    total,
    totalConf,
    amountPaid,
    balanceDue,
    amountsFrom,
  };
}
function assignCellsToColumns(
  spans: Span[],
  cols: TableColumn[],
): Record<string, string> {
  const cells: Record<string, string[]> = {};
  for (const col of cols) cells[col.key] = [];
  for (const sp of spans) {
    const cx = sp.x + sp.w * 0.5;
    let bestCol = cols[0];
    let bestDist = Infinity;
    for (let c = 0; c < cols.length; c++) {
      const col = cols[c];
      const leftBound = c === 0 ? -Infinity : (cols[c - 1].x1 + col.x0) * 0.5;
      const rightBound =
        c === cols.length - 1 ? Infinity : (col.x1 + cols[c + 1].x0) * 0.5;
      if (cx >= leftBound && cx <= rightBound) {
        bestCol = col;
        bestDist = 0;
        break;
      }
      const dist = Math.abs(cx - col.xc);
      if (dist < bestDist) {
        bestDist = dist;
        bestCol = col;
      }
    }
    cells[bestCol.key].push(sp.text.trim());
  }
  const joined: Record<string, string> = {};
  for (const [k, parts] of Object.entries(cells))
    joined[k] = parts.join(" ").replace(/\s+/g, " ").trim();
  return joined;
}
function parseLeadingNum(s: string): number | null {
  const m = /^-?\d+(?:[.,]\d+)?/.exec(s.trim().replace(/,/g, ""));
  if (!m) return null;
  const v = parseFloat(m[0]);
  return Number.isFinite(v) ? v : null;
}
interface CompactMlRowModel {
  version: string;
  classes: string[];
  featureNames: string[];
  mean: number[];
  std: number[];
  weights: number[][];
  bias: number[];
  meta?: {
    trainedAt: string;
    docCount: number;
    rowCount: number;
    cvMacroF1: number;
    perClassF1: Record<string, number>;
  };
}
// @ML_ROW_MODEL_START
const ML_ROW_MODEL: CompactMlRowModel | null = {"version":"ml-rows-v1.0-d30-n411","classes":["table_header","line_item","totals_block","footer_noise"],"featureNames":["yNorm","x0Norm","x1Norm","colCountNorm","moneyCountNorm","hasTrailingMoney","hasQtyOrUnitCue","hasItemCodeCue","alignPrevX0","alignNextX0","alignAdjMoneyX1","gapAboveNorm","gapBelowNorm","hasTableHeaderCue","hasTotalsCue","hasFooterNoiseCue","isBelowHeader","hasTotalsAbove","alphaRatio","digitRatio"],"mean":[0.307,0.214,0.742,0.442,0.182,0.54,0.336,0.109,0.781,0.781,0.613,0.388,0.384,0.066,0.27,0.307,0.679,0.394,0.665,0.236],"std":[0.148,0.237,0.192,0.256,0.166,0.498,0.472,0.312,0.414,0.414,0.487,0.305,0.308,0.248,0.444,0.461,0.467,0.489,0.198,0.14],"weights":[[-0.001,-0.028,0.047,0.236,-0.177,-0.171,-0.115,-0.02,0.162,0.046,0.135,0.262,0.061,0.637,0.047,-0.028,-0.1,-0.024,0.192,-0.194],[-0.096,-0.375,0.189,0.377,0.395,0.399,0.505,0.163,0.229,-0.045,0.294,-0.188,-0.067,-0.241,-0.391,-0.227,0.167,-0.343,-0.033,0.078],[0.132,0.65,0.182,-0.229,0.206,0.219,-0.257,-0.102,-0.163,-0.008,0.184,0.051,0.089,-0.091,0.546,-0.156,0.114,0.225,-0.257,0.186],[-0.034,-0.247,-0.419,-0.384,-0.424,-0.447,-0.133,-0.042,-0.228,0.007,-0.614,-0.125,-0.082,-0.304,-0.203,0.411,-0.18,0.143,0.098,-0.069]],"bias":[-0.527,0.178,-0.066,0.415],"meta":{"trainedAt":"2026-11-24T19:36:41.451Z","docCount":30,"rowCount":411,"cvMacroF1":1,"perClassF1":{"table_header":1,"line_item":1,"totals_block":1,"footer_noise":1}}};
// @ML_ROW_MODEL_END
const ROW_HEADER_CUE_RE =
  /\b(?:qty|quantity|quantit[eé]|qt[eé]|description|item|part\s*(?:#|no\.?)?|sku|code|unit\s*price|price|prix|rate|taux|amount|montant|ext(?:ended)?|total|uom|unit|article)\b/gi;
const ROW_QTY_UNIT_RE =
  /^\s*\d{1,4}(?:\.\d{1,2})?\s+(?:[A-Za-z]|ea\b|each\b|pcs?\b|box(?:es)?\b|bx\b|pkg\b|hrs?\b|hours?\b|days?\b|sets?\b|kits?\b|units?\b|litres?\b|l\b|kg\b|rolls?\b|cases?\b|pairs?\b|lots?\b)|\b\d{1,4}(?:\.\d{1,2})?\s*(?:ea|each|pcs?|box|bx|pkg|hrs?|hours?|days?|sets?|kits?|units?|litres?|kg|rolls?|cases?|pairs?|x|@)\b/i;
const ROW_CODE_CUE_RE =
  /^\s*(?:\d{1,2}[.)]\s+)?(?:[A-Z]{2,5}[-_]\d{2,}|[A-Z]{1,3}\d{3,}|\d{4,6}\s+[A-Za-z])/;
const ROW_TOTALS_CUE_RE =
  /\b(?:sub\s*-?\s*total|sous\s*-?\s*total|grand\s+total|total\s+(?:due|paid|payable|cad|usd|amount|invoice|quote|estimate|charges?|taxes?|ttc|before|after)|balance\s+(?:due|forward|owing)|amount\s+(?:due|paid|owing|payable)|net\s+(?:total|amount|payable)|taxable\s+amount|gst\b|hst\b|pst\b|qst\b|tps\b|tvh\b|sales\s+tax|shipping\s*(?:&|and)?\s*handling|freight\s+total|discount\s+total)\b/i;
const ROW_FOOTER_NOISE_RE =
  /\b(?:remit(?:\s+payment)?\s+to|make\s+che?ques?\s+payable|payable\s+to|wire\s+transfer|direct\s+deposit|eft\s+(?:payment|details)|transit\s*(?:#|no\.?)?|institution\s*(?:#|no\.?)?|account\s*(?:#|no\.?)|routing|swift|iban|net\s+\d+\s+days|due\s+upon\s+receipt|overdue|late\s+(?:fee|charge|payment|interest)|interest\s+of\s+\d|minimum\s+order|restocking\s+fee|handling\s+charge|thank\s+you|merci|terms\s*(?:&|and)\s*conditions|valid\s+(?:for|until)|quote\s+valid|please\s+(?:remit|quote|reference|note|include)|all\s+prices|subject\s+to|warranty|page\s+\d+\s+of\s+\d+|gst\/hst\s*(?:#|no\.?|reg)|hst\s*(?:#|no\.?|reg)|business\s+number|\bbn\s*[:#]|p\.?o\.?\s+box|tel\s*[:.]?|phone\s*[:.]?|fax\s*[:.]?|e-?mail\s*[:.]?|questions\s+regarding|customer\s+service|bill\s+to|ship\s+to|sold\s+to|invoice\s+(?:to|address))\b|\b\d{1,5}\s+[A-Za-z0-9.'-]{2,20}(?:\s+[A-Za-z0-9.'-]{1,18}){0,2}\s+(?:street|st\.?|ave\.?|avenue|road|rd\.?|blvd\.?|boulevard|drive|dr\.?|lane|ln\.?|way|pkwy)\b|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|https?:\/\/|www\.|\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/i;
function countLineVisualCols(ln: TextLine): number {
  if (ln.spans.length <= 1) {
    return ln.text.trim().split(/\s{2,}/).filter(Boolean).length;
  }
  const sorted = [...ln.spans].sort((a, b) => a.x - b.x);
  const gapThr = Math.max(14, ln.fontSize * 1.15);
  let cols = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = sorted[i - 1].x + sorted[i - 1].w;
    if (sorted[i].x - prevEnd > gapThr) cols++;
  }
  return cols;
}
function extractLineRowFeatures(
  lines: TextLine[],
  idx: number,
  headerIdx: number,
): number[] {
  const ln = lines[idx];
  const txt = ln.text.trim();
  const pageLines = lines.filter((l) => l.page === ln.page);
  const maxY = Math.max(792, ...pageLines.map((l) => l.y1));
  const yNorm = Math.max(0, Math.min(1, ln.y / maxY));
  const x0Norm = Math.max(0, Math.min(1, ln.x0 / 612));
  const x1Norm = Math.max(0, Math.min(1, ln.x1 / 612));
  const cols = countLineVisualCols(ln);
  const colCountNorm = Math.min(1, cols / 6);
  const ms = findMoney(txt);
  const moneyCountNorm = Math.min(1, ms.length / 3);
  const tailTrim = txt.replace(/\s*(?:CAD|USD|\$)\s*$/i, "");
  const hasTrailingMoney =
    ms.length > 0 && ms[ms.length - 1].e >= tailTrim.length - 4 ? 1 : 0;
  const hasQtyOrUnitCue = ROW_QTY_UNIT_RE.test(txt) ? 1 : 0;
  const hasItemCodeCue = ROW_CODE_CUE_RE.test(txt) ? 1 : 0;

  const prev = idx > 0 && lines[idx - 1].page === ln.page ? lines[idx - 1] : null;
  const next =
    idx + 1 < lines.length && lines[idx + 1].page === ln.page
      ? lines[idx + 1]
      : null;
  const alignPrevX0 = prev && Math.abs(ln.x0 - prev.x0) <= 18 ? 1 : 0;
  const alignNextX0 = next && Math.abs(ln.x0 - next.x0) <= 18 ? 1 : 0;
  const prevHasMoney = prev ? findMoney(prev.text).length > 0 : false;
  const nextHasMoney = next ? findMoney(next.text).length > 0 : false;
  const alignAdjMoneyX1 =
    (prev && prevHasMoney && Math.abs(ln.x1 - prev.x1) <= 24) ||
    (next && nextHasMoney && Math.abs(ln.x1 - next.x1) <= 24)
      ? 1
      : 0;
  const fs = Math.max(8, ln.fontSize || 10);
  const gapAboveNorm = prev
    ? Math.max(0, Math.min(4, (ln.y0 - prev.y1) / fs)) / 4
    : 0.5;
  const gapBelowNorm = next
    ? Math.max(0, Math.min(4, (next.y0 - ln.y1) / fs)) / 4
    : 0.5;

  const hdrHits = (txt.match(ROW_HEADER_CUE_RE) || []).length;
  const hasTableHeaderCue =
    ms.length === 0 && hdrHits >= 2 && txt.length <= 120 ? 1 : 0;
  const hasTotalsCue =
    ROW_TOTALS_CUE_RE.test(txt) ||
    SUB_RE.test(txt) ||
    TAX_RE.test(txt) ||
    TOTAL_RE.test(txt)
      ? 1
      : 0;
  const hasFooterNoiseCue = ROW_FOOTER_NOISE_RE.test(txt) ? 1 : 0;
  const isBelowHeader = headerIdx >= 0 && idx > headerIdx ? 1 : 0;

  let hasTotalsAbove = 0;
  const scanStart = Math.max(headerIdx >= 0 ? headerIdx + 1 : 0, idx - 12);
  for (let k = scanStart; k < idx; k++) {
    if (lines[k].page !== ln.page) continue;
    const kt = lines[k].text.trim();
    if (
      (ROW_TOTALS_CUE_RE.test(kt) || SUB_RE.test(kt) || TOTAL_RE.test(kt)) &&
      findMoney(kt).length > 0
    ) {
      hasTotalsAbove = 1;
      break;
    }
  }

  const nonWs = txt.replace(/\s+/g, "");
  const nLen = Math.max(1, nonWs.length);
  const alphaRatio = (nonWs.match(/[A-Za-z]/g) || []).length / nLen;
  const digitRatio = (nonWs.match(/\d/g) || []).length / nLen;

  return [
    yNorm,
    x0Norm,
    x1Norm,
    colCountNorm,
    moneyCountNorm,
    hasTrailingMoney,
    hasQtyOrUnitCue,
    hasItemCodeCue,
    alignPrevX0,
    alignNextX0,
    alignAdjMoneyX1,
    gapAboveNorm,
    gapBelowNorm,
    hasTableHeaderCue,
    hasTotalsCue,
    hasFooterNoiseCue,
    isBelowHeader,
    hasTotalsAbove,
    alphaRatio,
    digitRatio,
  ];
}
function predictRowClassMl(
  lines: TextLine[],
  idx: number,
  headerIdx: number,
): { cls: string; prob: number; probs: Record<string, number> } | null {
  const m = ML_ROW_MODEL as CompactMlRowModel | null;
  if (!m || !m.classes || m.classes.length === 0) return null;
  const raw = extractLineRowFeatures(lines, idx, headerIdx);
  const D = m.mean.length;
  const x = new Array<number>(D);
  for (let i = 0; i < D; i++) {
    const sd = m.std[i] > 1e-6 ? m.std[i] : 1;
    x[i] = ((raw[i] ?? 0) - m.mean[i]) / sd;
  }
  const C = m.classes.length;
  const logits = new Array<number>(C);
  let maxL = -1e9;
  for (let c = 0; c < C; c++) {
    let s = m.bias[c] || 0;
    const w = m.weights[c];
    for (let i = 0; i < D; i++) s += (w[i] || 0) * x[i];
    logits[c] = s;
    if (s > maxL) maxL = s;
  }
  let sumE = 0;
  const exps = new Array<number>(C);
  for (let c = 0; c < C; c++) {
    exps[c] = Math.exp(logits[c] - maxL);
    sumE += exps[c];
  }
  const probs: Record<string, number> = {};
  let bestC = 0;
  let bestP = -1;
  for (let c = 0; c < C; c++) {
    const p = exps[c] / (sumE || 1);
    probs[m.classes[c]] = Math.round(p * 1000) / 1000;
    if (p > bestP) {
      bestP = p;
      bestC = c;
    }
  }
  return { cls: m.classes[bestC], prob: Math.round(bestP * 1000) / 1000, probs };
}
function extractLineItems(
  lines: TextLine[],
  subtotal: number,
  total: number,
): {
  items: LineItem[];
  from: string;
  sum: number;
  conf: ConfLevel;
} {
  const table = detectTableColumns(lines, TABLE_COLS, 3);
  const items: LineItem[] = [];
  let from = "";
  if (table) {
    from = "header";
    const stopRe =
      /^(?:sub\s*-?\s*total|sous\s*-?\s*total|gst\b|hst\b|pst\b|qst\b|tps\b|tvh\b|grand\s+total|total\s+due|notes?:|terms\s*(?:&|and)\s*conditions|page\s+\d+\s+of)/i;
    for (let i = table.headerIdx + 1; i < lines.length; i++) {
      const ln = lines[i];
      const trimmed = ln.text.trim();
      if (stopRe.test(trimmed)) {
        if (items.length > 0) break;
        continue;
      }
      if (/^[-=_]{4,}$/.test(trimmed)) continue;
      const rowMl = predictRowClassMl(lines, i, table.headerIdx);
      if (rowMl) {
        if (rowMl.cls === "totals_block" && rowMl.prob >= 0.62) {
          if (items.length > 0) break;
          continue;
        }
        if (rowMl.cls === "table_header" && rowMl.prob >= 0.72) continue;
        if (rowMl.cls === "footer_noise" && rowMl.prob >= 0.62) {
          if (items.length > 0 && ROW_FOOTER_NOISE_RE.test(trimmed)) continue;
          if (findMoney(trimmed).length === 0 || ROW_FOOTER_NOISE_RE.test(trimmed)) continue;
        }
      }
      const cells = assignCellsToColumns(ln.spans, table.cols);
      const amtMs = findMoney(cells.amount || "");
      const priceMs = findMoney(cells.unitPrice || "");
      const qty = cells.qty ? parseLeadingNum(cells.qty) : null;
      let amount = amtMs.length > 0 ? amtMs[amtMs.length - 1].v : null;
      let unitPrice = priceMs.length > 0 ? priceMs[priceMs.length - 1].v : null;
      const desc = (cells.desc || "").trim();
      if (amount === null && unitPrice === null) {
        if (
          items.length > 0 &&
          desc.length >= 3 &&
          !cells.code &&
          !qty &&
          !ROW_FOOTER_NOISE_RE.test(trimmed) &&
          !ROW_TOTALS_CUE_RE.test(trimmed) &&
          (!rowMl || (rowMl.cls !== "footer_noise" && rowMl.cls !== "totals_block")) &&
          items[items.length - 1].desc.length < 240
        ) {
          items[items.length - 1].desc += " " + desc;
        }
        continue;
      }
      if (amount === null && qty !== null && unitPrice !== null)
        amount = round2(qty * unitPrice);
      if (unitPrice === null && qty !== null && qty > 0 && amount !== null)
        unitPrice = round2(amount / qty);
      const why: string[] = [];
      let check = false;
      if (
        qty !== null &&
        unitPrice !== null &&
        amount !== null &&
        !nearMoney(round2(qty * unitPrice), amount, 0.03)
      ) {
        check = true;
        why.push("qty_x_price_mismatch");
      }
      const qtyCell = cells.qty || "";
      const uomFromQty = /^[\d.,]+\s+([A-Za-z]{1,6})$/.exec(qtyCell);
      items.push({
        page: ln.page,
        code: cells.code || "",
        desc,
        qty,
        qtyOrdered: null,
        qtyBackorder: null,
        uom: cells.uom || (uomFromQty ? uomFromQty[1].toUpperCase() : ""),
        unitPrice,
        amount,
        tax: cells.tax ? (findMoney(cells.tax)[0]?.v ?? null) : null,
        check,
        why,
      });
    }
  }
  if (items.length === 0) {
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const t = ln.text.trim();
      if (
        SUB_RE.test(t) ||
        TAX_RE.test(t) ||
        TOTAL_RE.test(t) ||
        CHARGE_RE.test(t) ||
        DISC_RE.test(t) ||
        ROW_TOTALS_CUE_RE.test(t) ||
        ROW_FOOTER_NOISE_RE.test(t)
      )
        continue;
      const rowMl = predictRowClassMl(lines, i, -1);
      if (
        rowMl &&
        rowMl.cls !== "line_item" &&
        rowMl.prob >= 0.58 &&
        (rowMl.probs.line_item ?? 0) < 0.35
      )
        continue;
      const ms = findMoney(t);
      if (ms.length === 0) continue;
      const lead = t.slice(0, ms[0].s).trim();
      if (lead.replace(/[^A-Za-z]/g, "").length < 4 || /:\s*$/.test(lead))
        continue;
      const amount = ms[ms.length - 1].v;
      const unitPrice = ms.length >= 2 ? ms[ms.length - 2].v : null;
      const qm = /\b(\d{1,4}(?:\.\d{1,2})?)\s*(?:x|@|EA|PCS|BOX)?\s*$/i.exec(
        lead,
      );
      const qty = qm ? parseFloat(qm[1]) : null;
      const desc = qm ? lead.slice(0, qm.index).trim() : lead;
      if (desc.length < 3) continue;
      from = "pattern";
      items.push({
        page: ln.page,
        code: "",
        desc,
        qty,
        qtyOrdered: null,
        qtyBackorder: null,
        uom: "",
        unitPrice,
        amount,
        tax: null,
        check: false,
        why: ["pattern_row"],
      });
    }
  }
  const sum = round2(items.reduce((acc, it) => acc + (it.amount ?? 0), 0));
  let conf: ConfLevel = "none";
  if (items.length > 0) {
    if (subtotal > 0 && nearMoney(sum, subtotal, 0.03))
      conf = items.some((x) => x.check) ? "medium" : "high";
    else if (total > 0 && nearMoney(sum, total, 0.03))
      conf = items.some((x) => x.check) ? "medium" : "high";
    else conf = from === "header" ? "medium" : "low";
  }
  return { items, from, sum, conf };
}
function extractWebListing(lines: TextLine[]): CommercialExtraction {
  const full = lines.map((l) => l.text).join("\n");
  let vendor = "";
  let vendorConf: ConfLevel = "none";
  const soldM = /(?:sold\s+by|vendu\s+par)\s*[:#]?\s*([^\n]+)/i.exec(full);
  if (soldM) {
    vendor = soldM[1]
      .split(/\s{2,}/)[0]
      .replace(/\s+(?:and fulfilled|fulfilled|returns?).*$/i, "")
      .trim()
      .slice(0, 60);
    vendorConf = vendor ? "medium" : "none";
  }
  if (!vendor) {
    const dm =
      /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]{3,}\.(?:ca|com|net|org))\b/i.exec(
        full,
      );
    if (dm) {
      vendor = dm[1];
      vendorConf = "low";
    }
  }
  let title = "";
  for (const ln of lines.slice(0, 14)) {
    const r = ln.text.replace(/\s+/g, " ").trim();
    if (/\$|\b(add to cart|buy now|sold by|in stock|free delivery)\b/i.test(r))
      continue;
    if (
      r.split(" ").filter((w) => /[A-Za-z]{2,}/.test(w)).length >= 3 &&
      r.length >= 16
    ) {
      title = r;
      break;
    }
  }
  const qm = /\b(?:qty|quantity|quantit[eé])\s*[:#]?\s*(\d{1,3})\b/i.exec(full);
  const qty = qm ? Math.max(1, parseInt(qm[1], 10)) : 1;
  let price = 0;
  const ms: MoneyMatch[] = lines.reduce<MoneyMatch[]>(
    (acc, l) => acc.concat(findMoney(l.text)),
    [],
  );
  if (ms.length > 0) {
    price = ms[0].v;
  } else {
    const raised = /\$\s*(\d{1,5})\s+(\d{2})\b/.exec(full);
    if (raised) price = parseAmount(`${raised[1]}.${raised[2]}`);
  }
  const amount = round2(price * qty);
  return {
    detectedType: "quote",
    kind: "quote",
    kindConf: "low",
    lang: detectLang(lines),
    currency: detectCurrency(lines),
    vendor,
    vendorConf,
    vendorBN: "",
    docNo: "",
    docDate: "",
    dateConf: "none",
    dateAmbiguous: false,
    validUntil: "",
    dueDate: "",
    poNumber: "",
    subtotal: amount,
    tax: 0,
    taxIncluded: false,
    total: amount,
    totalConf: price > 0 ? "low" : "none",
    amountPaid: 0,
    balanceDue: amount,
    paid: false,
    amountsFrom: "web",
    pages: "1",
    pageKinds: ["quote"],
    items:
      title || price > 0
        ? [
          {
            page: 1,
            code: "",
            desc: title,
            qty,
            qtyOrdered: null,
            qtyBackorder: null,
            uom: "",
            unitPrice: price || null,
            amount: amount || null,
            tax: null,
            check: true,
            why: ["web_listing"],
          },
        ]
        : [],
    itemsFrom: "web",
    itemsSum: amount,
    itemsConf: "low",
    warnings: [
      "web_listing",
      "no_tax_shown",
      ...(price === 0 ? ["no_total"] : []),
    ],
    docs: [],
  };
}
function extractCommercial(
  graph: LayoutGraph,
  detectedKind: string,
  kindConf: ConfLevel,
  pageKinds: string[],
  opts?: { expectedVendor?: string; expectedTotal?: number },
): { doc: CommercialExtraction; checks: CheckResult[] } {
  const lines = graph.lines;
  const checks: CheckResult[] = [];
  if (detectedKind === "web_listing") {
    const web = extractWebListing(lines);
    return { doc: web, checks };
  }
  const pageH = graph.pages[0]?.height || 792;
  const vend = extractVendor(lines, pageH);
  const ids = extractHeaderIds(lines);
  const tots = solveTotals(lines);
  const li = extractLineItems(lines, tots.subtotal, tots.total);

  // Milestone 2: Embedded 2D-Spatial ML Candidate Field Ranker (hybrid rescue)
  let mlFieldsOut: CommercialExtraction["mlFields"] = null;
  const fr = ML_FIELD_RANKER as CompactMlFieldRankerModel | null;
  if (fr) {
    const overrides: string[] = [];
    const vendCands = extractVendorCandidates(graph, detectedKind);
    const vendRank = scoreFieldCandidatesMl(fr.vendor, vendCands, true);
    const vendorIsTrap =
      !vend.vendor ||
      GOV_MASTHEAD_RE.test(vend.vendor) ||
      VENDOR_TITLE_TRAP_RE.test(normKernedLabel(vend.vendor)) ||
      BUYER_EXT_RE.test(vend.vendor) ||
      findDates(vend.vendor).length > 0;
    if (
      vendRank.best &&
      vendRank.prob >= 0.45 &&
      (vendorIsTrap ||
        vend.conf === "none" ||
        vend.conf === "low" ||
        (vend.conf === "medium" && vendRank.prob >= 0.65 && vendRank.best.value !== vend.vendor))
    ) {
      vend.vendor = vendRank.best.value;
      vend.conf = vendRank.prob >= 0.78 ? "high" : "medium";
      overrides.push("vendor");
    } else if (vend.vendor && findDates(vend.vendor).length > 0) {
      const cleanedV = cleanVendorCandidate(vend.vendor);
      if (cleanedV.length >= 3) {
        vend.vendor = cleanedV;
        overrides.push("vendor_cleaned");
      }
    }

    const moneyCands = extractMoneyCandidates(graph, detectedKind, li.sum);
    const taxRank = scoreFieldCandidatesMl(fr.tax, moneyCands, true);
    const totalRank = scoreFieldCandidatesMl(fr.total, moneyCands, true);

    const taxLooksWrong =
      (tots.total > 0 && tots.tax >= tots.total - 0.01) ||
      (tots.total === 0 && tots.tax > 0);
    if (taxLooksWrong) {
      if (taxRank.best && taxRank.prob >= 0.5 && (!totalRank.best || taxRank.best.value < totalRank.best.value)) {
        tots.tax = taxRank.best.value;
        overrides.push("tax");
      } else if (!taxRank.best || taxRank.noneProb >= 0.5) {
        tots.tax = 0;
        overrides.push("tax_cleared");
      }
    } else if (tots.tax === 0 && taxRank.best && taxRank.prob >= 0.55) {
      tots.tax = taxRank.best.value;
      overrides.push("tax");
    }

    const totalNeedsRescue =
      tots.total <= 0 ||
      tots.totalConf === "none" ||
      tots.totalConf === "low" ||
      (tots.totalConf === "medium" && totalRank.prob >= 0.72);
    if (totalRank.best && totalRank.prob >= 0.45 && totalNeedsRescue) {
      tots.total = totalRank.best.value;
      tots.totalConf = totalRank.prob >= 0.78 ? "high" : "medium";
      tots.amountsFrom = tots.amountsFrom ? `${tots.amountsFrom}+ml` : "ml_ranker";
      if (tots.balanceDue === 0) tots.balanceDue = round2(Math.max(0, tots.total - tots.amountPaid));
      overrides.push("total");
    }

    const docNoCands = extractDocNoCandidates(graph, detectedKind);
    const docNoRank = scoreFieldCandidatesMl(fr.docNo, docNoCands, true);
    if (!ids.docNo && docNoRank.best && docNoRank.prob >= 0.45) {
      ids.docNo = docNoRank.best.value;
      overrides.push("docNo");
    }

    const dateCands = extractDocDateCandidates(graph, detectedKind);
    const dateRank = scoreFieldCandidatesMl(fr.docDate, dateCands, true);
    const dateYear = ids.docDate ? parseInt(ids.docDate.slice(0, 4), 10) : 0;
    if (
      dateRank.best &&
      dateRank.prob >= 0.45 &&
      (!ids.docDate || dateYear < 2018 || (ids.dateConf === "low" && dateRank.prob >= 0.65))
    ) {
      ids.docDate = dateRank.best.value.iso;
      ids.dateAmbiguous = dateRank.best.value.ambiguous;
      ids.dateConf = dateRank.prob >= 0.75 && dateRank.best.value.sure ? "high" : "medium";
      overrides.push("docDate");
    }

    mlFieldsOut = {
      modelVersion: fr.version,
      vendorProb: vendRank.prob,
      totalProb: totalRank.prob,
      taxProb: taxRank.prob,
      docNoProb: docNoRank.prob,
      docDateProb: dateRank.prob,
      overrides,
    };
  }
  const anyOcr = graph.pages.some((p) => p.method === "ocr");
  const lang = detectLang(lines);
  const currency = detectCurrency(lines);
  const warnings: string[] = [];
  if (!vend.vendor) warnings.push("no_vendor");
  if (!ids.docDate) warnings.push("no_date");
  if (ids.dateAmbiguous) warnings.push("date_ambiguous");
  if (tots.total <= 0) warnings.push("no_total");
  if (li.items.length === 0) warnings.push("no_lines");
  if (currency === "USD") warnings.push("usd");
  if (tots.subtotal > 0 && tots.total > 0 && !tots.taxIncluded) {
    const bal = nearMoney(round2(tots.subtotal + tots.tax), tots.total, 0.05);
    if (!bal) warnings.push("totals_dont_balance");
    checks.push({
      id: "totals_balance",
      ok: bal,
      severity: bal ? "info" : "warn",
      expected: tots.total,
      actual: round2(tots.subtotal + tots.tax),
      message: bal
        ? "Subtotal + tax equals total"
        : "Subtotal + tax differs from total",
    });
  }
  if (li.items.length > 0 && (tots.subtotal > 0 || tots.total > 0)) {
    const target = tots.subtotal > 0 ? tots.subtotal : tots.total;
    const ok = nearMoney(li.sum, target, 0.05);
    if (!ok) warnings.push("lines_dont_add_up");
    checks.push({
      id: "items_sum_match",
      ok,
      severity: ok ? "info" : "warn",
      expected: target,
      actual: li.sum,
      message: ok
        ? "Line items sum matches document subtotal/total"
        : "Line items sum differs from subtotal/total",
    });
  }
  if (opts?.expectedVendor && vend.vendor) {
    const a = foldText(vend.vendor)
      .replace(/\b(inc|ltd|corp|llc|ltee|canada|co)\b/g, "")
      .trim();
    const b = foldText(opts.expectedVendor)
      .replace(/\b(inc|ltd|corp|llc|ltee|canada|co)\b/g, "")
      .trim();
    const match =
      a !== "" &&
      b !== "" &&
      (a.includes(b) || b.includes(a) || a.split(" ")[0] === b.split(" ")[0]);
    checks.push({
      id: "fcr_vendor_match",
      ok: match,
      severity: match ? "info" : "warn",
      expected: opts.expectedVendor,
      actual: vend.vendor,
      message: match
        ? "Vendor matches expected FCR vendor"
        : "Vendor differs from expected FCR vendor",
    });
  }
  if (opts?.expectedTotal && opts.expectedTotal > 0 && tots.total > 0) {
    const within = tots.total <= opts.expectedTotal + 0.02;
    checks.push({
      id: "fcr_amount_within_limit",
      ok: within,
      severity: within ? "info" : "error",
      expected: opts.expectedTotal,
      actual: tots.total,
      message: within
        ? "Invoice total within approved FCR amount"
        : "Invoice total exceeds approved FCR amount",
    });
  }
  const downConf = (c: ConfLevel): ConfLevel =>
    anyOcr && c === "high" ? "medium" : c;
  const pagesStr = graph.pages.length <= 1 ? "1" : `1-${graph.pages.length}`;
  const doc: CommercialExtraction = {
    detectedType: detectedKind,
    kind: detectedKind,
    kindConf: downConf(kindConf),
    lang,
    currency,
    vendor: vend.vendor,
    vendorConf: downConf(vend.conf),
    vendorBN: ids.vendorBN,
    docNo: ids.docNo,
    docDate: ids.docDate,
    dateConf: downConf(ids.dateConf),
    dateAmbiguous: ids.dateAmbiguous,
    validUntil: ids.validUntil,
    dueDate: ids.dueDate,
    poNumber: ids.poNumber,
    subtotal: tots.subtotal,
    tax: tots.tax,
    taxIncluded: tots.taxIncluded,
    total: tots.total,
    totalConf: downConf(tots.totalConf),
    amountPaid: tots.amountPaid,
    balanceDue: tots.balanceDue,
    paid: tots.total > 0 && tots.amountPaid >= tots.total - 0.02,
    amountsFrom: tots.amountsFrom,
    pages: pagesStr,
    pageKinds,
    items: li.items,
    itemsFrom: li.from,
    itemsSum: li.sum,
    itemsConf: downConf(li.conf),
    warnings,
    mlFields: mlFieldsOut,
    docs: [
      {
        n: 1,
        pages: pagesStr,
        kind: detectedKind,
        kindConf: downConf(kindConf),
        vendor: vend.vendor,
        total: tots.total,
        docNo: ids.docNo,
        docDate: ids.docDate,
        formNo: "",
        items: li.items,
        itemsSum: li.sum,
        itemsConf: downConf(li.conf),
      },
    ],
  };
  return { doc, checks };
}
const PSPC_FILE_RE = /\b([A-Z]\d{4}-\d{5,7}(?:\/\d{3}\/[A-Z]{2,3})?)\b/;
function extractContractOrSoa(
  graph: LayoutGraph,
  opts?: {
    total?: number;
    expectedSoaNo?: string;
    referenceDate?: string;
    fallbackVendor?: string;
  },
): { contract: ContractExtraction; checks: CheckResult[] } {
  const lines = graph.lines.map((l) => l.text);
  const full = lines.join("\n");
  const sources: string[] = [];
  let soaNumber = "";
  let contractNumber = "";
  let callUpNumber = "";
  let lpoNumber = "";
  let vendor = opts?.fallbackVendor || "";
  let effectiveDate = "";
  let expiryDate = "";
  let ceilingAmount: number | null = null;
  let paymentTerms = "";
  const finCoding = {
    fundCentre: "",
    costCentre: "",
    fund: "",
    gl: "",
    io: "",
  };
  for (const l of lines) {
    if (!soaNumber) {
      const m =
        /(?:Standing\s+Offer|SOA|Offre\s+[àa]\s+commandes?)[ \t]*(?:#|No\.?|Number|Num[eé]ro)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{4,32})/i.exec(
          l,
        );
      if (m && !/^(call|agreement|number|no|date)$/i.test(m[1])) {
        soaNumber = m[1].trim();
        sources.push("soa_label");
      } else {
        const pm = PSPC_FILE_RE.exec(l);
        if (pm && /SOA|STANDING\s+OFFER|W84|E60|EN5/i.test(l)) {
          soaNumber = pm[1];
          sources.push("pspc_ref");
        }
      }
    }
    if (!contractNumber) {
      const cm =
        /\b(?:Contract|Contrat)[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{4,32})/i.exec(
          l,
        );
      if (cm && !/^(date|amount|value|period|limit)$/i.test(cm[1])) {
        contractNumber = cm[1].trim();
        sources.push("contract_label");
      }
    }
    if (!callUpNumber) {
      const cum =
        /\b(?:Call[- ]?Up|Commande\s+subs[eé]quente|(?:PWGSC[-\s]?TPSGC|CF|FC)\s*942)[ \t]*(?:#|No\.?|Number|Num[eé]ro)?[ \t]*[:#]?[ \t]*([A-Z0-9][A-Z0-9\-\/]{1,26})/i.exec(
          l,
        );
      if (
        cum &&
        /\d/.test(cum[1]) &&
        !/^(against|limit|date|amount|form|942|call[- ]?up|call|commande|standing|offer)$/i.test(
          cum[1],
        )
      ) {
        callUpNumber = cum[1].trim();
        sources.push("callup_label");
      }
    }
    if (!lpoNumber) {
      const lm =
        /\b(?:LPO|Local\s+Purchase\s+Order|Purchase\s+Order|DND\s*2227|GC\s*[- ]?111)[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{2,24})/i.exec(
          l,
        );
      if (lm) {
        lpoNumber = lm[1].trim();
        sources.push("lpo_label");
      }
    }
    if (!vendor) {
      const vm =
        /^(?:Vendor|Supplier|Contractor|Offeror|Fournisseur|Entrepreneur)[ \t]*[:#][ \t]*([^\n]{2,80})/i.exec(
          l.trim(),
        );
      if (vm) vendor = vm[1].split(/\s{2,}/)[0].trim();
    }
    if (
      !effectiveDate &&
      /\b(?:effective\s*date|start\s*date|commencement|from|en\s+vigueur)\b/i.test(
        l,
      )
    ) {
      const ds = findDates(l);
      if (ds.length > 0) effectiveDate = ds[0].iso;
      if (ds.length >= 2 && !expiryDate) expiryDate = ds[1].iso;
    }
    if (
      !expiryDate &&
      /\b(?:expir(?:y|ation)|end\s*date|valid\s*(?:until|thru|to)|period\s+to|term\s+end|jusqu)\b/i.test(
        l,
      )
    ) {
      const ds = findDates(l);
      if (ds.length > 0) expiryDate = ds[ds.length - 1].iso;
    }
    if (
      ceilingAmount === null &&
      /\b(?:limitation\s+of\s+expenditure|call[- ]?up\s+limit|ceiling|maximum\s+(?:liability|amount|value)|contract\s+value|montant\s+maximal)\b/i.test(
        l,
      )
    ) {
      const ms = findMoney(l);
      if (ms.length > 0) ceilingAmount = round2(ms[ms.length - 1].v);
    }
    if (!paymentTerms) {
      const tm =
        /\b(?:Payment\s+Terms?|Terms?|Modalit[eé]s\s+de\s+paiement)[ \t]*[:#][ \t]*([^\n]{3,60})/i.exec(
          l,
        );
      if (tm) paymentTerms = tm[1].trim();
    }
    if (!finCoding.fundCentre) {
      const fc =
        /\bFund\s*Cent(?:re|er)[ \t]*[:#]?[ \t]*([A-Z0-9]{4,8})\b/i.exec(l);
      if (fc) finCoding.fundCentre = fc[1];
    }
    if (!finCoding.costCentre) {
      const cc =
        /\bCost\s*Cent(?:re|er)[ \t]*[:#]?[ \t]*([A-Z0-9]{4,8})\b/i.exec(l);
      if (cc) finCoding.costCentre = cc[1];
    }
    if (!finCoding.gl) {
      const gl = /\bG\/?L(?:\s*Acct)?[ \t]*[:#]?[ \t]*(\d{5,8})\b/i.exec(l);
      if (gl) finCoding.gl = gl[1];
    }
    if (!finCoding.io) {
      const io =
        /\b(?:Internal\s*Order|I\/?O)[ \t]*[:#]?[ \t]*([A-Z0-9]{5,12})\b/i.exec(
          l,
        );
      if (io) finCoding.io = io[1];
    }
  }
  if (!effectiveDate || !expiryDate) {
    const pm =
      /(?:Period|Term|P[eé]riode)[ \t]*[:#]?[^\n]*?(20\d{2}[-\/]\d{2}[-\/]\d{2})\s+(?:to|-|au)\s+(20\d{2}[-\/]\d{2}[-\/]\d{2})/i.exec(
        full,
      );
    if (pm) {
      if (!effectiveDate) effectiveDate = pm[1].replace(/\//g, "-");
      if (!expiryDate) expiryDate = pm[2].replace(/\//g, "-");
    }
  }
  const checks: CheckResult[] = [];
  const hasSoaOrContract = !!(soaNumber || contractNumber);
  checks.push({
    id: "soa_number_present",
    ok: hasSoaOrContract,
    severity: hasSoaOrContract ? "info" : "warn",
    actual: soaNumber || contractNumber || "",
    message: hasSoaOrContract
      ? `Reference ${soaNumber || contractNumber} extracted`
      : "No SOA or contract number detected",
  });
  if (expiryDate) {
    const refIso = opts?.referenceDate || new Date().toISOString().slice(0, 10);
    const active = expiryDate >= refIso;
    checks.push({
      id: "soa_not_expired",
      ok: active,
      severity: active ? "info" : "error",
      expected: `>= ${refIso}`,
      actual: expiryDate,
      message: active
        ? `Active through ${expiryDate}`
        : `Expired on ${expiryDate} (ref ${refIso})`,
    });
  }
  if (ceilingAmount !== null && opts?.total && opts.total > 0) {
    const ok = opts.total <= ceilingAmount + 0.02;
    checks.push({
      id: "contract_ceiling_ok",
      ok,
      severity: ok ? "info" : "error",
      expected: ceilingAmount,
      actual: round2(opts.total),
      message: ok
        ? "Total within contract/call-up ceiling"
        : "Total exceeds contract/call-up ceiling",
    });
  }
  if (opts?.expectedSoaNo) {
    const norm = (s: string): string =>
      s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const got = norm(soaNumber || contractNumber);
    const exp = norm(opts.expectedSoaNo);
    const ok =
      got !== "" && (got === exp || got.includes(exp) || exp.includes(got));
    checks.push({
      id: "invoice_soa_match",
      ok,
      severity: ok ? "info" : "warn",
      expected: opts.expectedSoaNo,
      actual: soaNumber || contractNumber || "",
      message: ok
        ? "Document matches expected SOA/Contract #"
        : "Document SOA/Contract # differs from expected",
    });
  }
  return {
    contract: {
      soaNumber,
      contractNumber,
      callUpNumber,
      lpoNumber,
      vendor,
      effectiveDate,
      expiryDate,
      ceilingAmount,
      paymentTerms,
      finCoding,
      sources,
    },
    checks,
  };
}
type FieldKind =
  | "text"
  | "multi"
  | "date"
  | "time"
  | "num"
  | "money"
  | "code"
  | "yesno"
  | "flag"
  | "check"
  | "rank"
  | "sig";
const F645_SPEC: readonly [string, string, FieldKind, string][] = [
  ["detailNo", "DetailNumber", "text", "Detail number"],
  ["licencePlate", "CFROrPlate", "text", "Licence plate"],
  ["name", "Name", "text", "A. Name"],
  ["rank", "Rank", "text", "Rank - Grade"],
  ["uic", "UIC", "code", "B. Unit"],
  ["unit", "UnitName", "text", "Name - Nom"],
  ["phone", "Number", "text", "C. Telephone"],
  ["local", "Local", "text", ""],
  ["dateRequired", "DateRequiredField", "date", ""],
  ["timeRequired", "DateRequiredTime", "time", ""],
  ["dateReturn", "ReturnDateField", "date", ""],
  ["timeReturn", "ReturnDateTime", "time", ""],
  ["dateAlternate", "AlternateDateField", "date", ""],
  ["timeAlternate", "AlternateDateTime", "time", ""],
  ["vehicle", "StaffCar", "check", "Staff car"],
  ["vehicle", "CargoPanel", "check", "Cargo panel"],
  ["vehicle", "Bus", "check", "Bus"],
  ["vehicle", "StationWagon", "check", "Station wagon"],
  ["vehicle", "MiniVan", "check", "Mini-van"],
  ["vehicle", "Truck", "check", "Truck"],
  ["vehicle", "PickUp", "check", "Pick-up"],
  ["vehicle", "SUV", "check", "SUV"],
  ["vehicle", "OtherTrans", "check", "Other"],
  ["passengers", "NumberOfPass", "num", "No. of passengers"],
  ["tons", "Tons", "num", "Tons"],
  ["otherVehicle", "OtherVehicle", "text", "F. Other vehicle"],
  ["services", "Duties", "multi", "G. Services"],
  ["driverRequired", "DriverRequiredField", "yesno", "H. Driver required"],
  ["reportTo", "ReportTo", "text", "I. Report to"],
  ["location", "Location", "text", "J. Location"],
  ["mayRent", "TransportField", "yesno", "K. Transport may rent"],
  ["fundCentre", "MandatoryNo.FC_No", "code", ""],
  ["costCentre", "MandatoryNo.CC_No", "code", ""],
  ["fund", "MandatoryNo.Fund_No", "code", ""],
  ["gl", "MandatoryNo.GL_No", "code", ""],
  ["fundsReservation", "MandatoryNo.Comit_No", "code", ""],
  ["line", "MandatoryNo.LN_No", "code", ""],
  ["io", "MandatoryNo.IO_No", "code", ""],
  [
    "eiaOtherMeans",
    "ExpInit.EIA_Obained",
    "flag",
    "M. Obtained by other means",
  ],
  ["eiaAmount", "ExpInit.EIA_Amount", "money", ""],
  ["eiaName", "ExpInit.EIA_Name", "text", "O. Name"],
  ["eiaPosition", "ExpInit.EIA_Pos", "text", "P. Position"],
  ["eiaDate", "ExpInit.EIA_Date", "date", "Q. Date"],
  ["eia", "ExpInit.EIA_Sig", "sig", "R. Signature"],
  ["s32Name", "CommitAuth.Sec32_Name", "text", "S. Name"],
  ["s32Position", "CommitAuth.Sec32_Pos", "text", "T. Position"],
  ["s32Date", "CommitAuth.Sec32_Date", "date", "U. Date"],
  ["s32", "CommitAuth.Sec32_Sig", "sig", "V. FAA Section 32"],
  [
    "tnApproved",
    "Info1_sf.RequestApprovedField",
    "yesno",
    "A. Request approved",
  ],
  ["tnDeclinedFor", "Info1_sf.LackOfAuthority", "check", "Lack of authority"],
  ["tnDeclinedFor", "Info1_sf.NoVehicle", "check", "No vehicle"],
  ["tnDeclinedFor", "Info1_sf.NoDriver", "check", "No driver"],
  ["tnDeclinedOther", "Info1_sf.Other", "text", "Other - Autre"],
  ["tnLicencePlate", "Info1_sf.CFR", "text", "C. Licence plate"],
  ["tnPO", "Info1_sf.PO", "text", "D. PO"],
  ["tnRentalAgency", "Info1_sf.RentalAgency", "text", "E. Rental agency"],
  ["tnDrivers", "Info1_sf.Driver", "text", "F. Driver"],
  ["tnAuthorizedRank", "Info1_sf.AuthorizedByRank", "rank", ""],
  ["tnAuthorizedDate", "Info1_sf.AuthorizedByDate", "date", ""],
  ["tn", "Info1_sf.Transportation_eSig", "sig", "Signature"],
];
const F645_RANKS =
  "Adm/Am|Gen/Gén|LGen/Lgén|VAdm/Vam|MGen/Mgén|RAdm/Cam|BGen/Bgén|Cmdre/Cmdre|Capt(N)/Captv|Col/Col|Cdr/Capf|LCol/Lcol|LCdr/Capc|Maj/Maj|Capt/Capt|Lt(N)/Ltv|Lt/Lt|SLt/Ens 1|2Lt/Slt|A/Slt/Ens 2|Esgn/Esgn|NCdt/Aspm|OCdt/Élof|CPO 1/PM 1|CWO/Adjuc|CPO 2/PM 2|MWO/Adjum|CSgt/Sgtf|PO 1/M 1|WO/Adj|PO 2/M 2|Sgt/Sgt|MBdr/Bdrc|MCpl/Cplc|MS/Matc|Bdr/Bdr|Cpl/Cpl|LS/Mat 1|AB/Mat 2|Avr/Avr|Cfn/Art|Dmr/Bat|Fus/Fus|Gdsm/Gd|Gnr/Artil|Mus/Mus|Ppr/Cornmsr|Pte/Sdt|Pte(T)/Sdt(F)|Rfn/Car|Sig/Sig|Spr/Sap|Tpr/Cvr|Volt/Volt|OS/Mat 3|Pte(B)/Sdt(C)|Pte(R)/Sdt(R)|Rgr/Rgr|Civilian/Civil".split(
    "|",
  );
function normDate(s: string): string {
  const iso = /(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(s);
  if (iso) return parseIsoDate(+iso[1], +iso[2], +iso[3]);
  const ds = findDates(s);
  return ds[0]?.iso || "";
}
function normMoney(s: string): string {
  const ms = findMoney(s);
  if (ms.length > 0) return ms[ms.length - 1].v.toFixed(2);
  const t = s.replace(/[^0-9.,\-]/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
  const v = parseFloat(t.replace(",", "."));
  return Number.isFinite(v) ? v.toFixed(2) : "";
}
function appendVal(
  data: Record<string, string>,
  key: string,
  val: string,
  sep = ", ",
): void {
  if (!val) return;
  data[key] = data[key] ? `${data[key]}${sep}${val}` : val;
}
function cleanRightOrBelowText(
  page: PageModel,
  anchor: Span,
  excludeRe: RegExp,
): string {
  const right = spansRightOf(page, anchor, 240, 8)
    .map((s) => s.text.trim())
    .filter((t) => t && !excludeRe.test(t));
  if (right.length > 0)
    return right
      .join(" ")
      .replace(/^[:\-\s]+/, "")
      .trim();
  const below = spansBelow(page, anchor, 32, 16)
    .filter(
      (s) =>
        Math.abs(s.y - (anchor.y + anchor.h)) < 22 &&
        !excludeRe.test(s.text.trim()),
    )
    .map((s) => s.text.trim());
  return below
    .join(" ")
    .replace(/^[:\-\s]+/, "")
    .trim();
}
function extractFlattened645(
  graph: LayoutGraph,
  data: Record<string, string>,
): void {
  const lines = graph.lines.filter((l) => l.page <= 2).map((l) => l.text);
  const full = lines.join("\n");
  const p1 = graph.pages[0];
  const matchOne = (re: RegExp): string => {
    const m = re.exec(full);
    return m ? (m[1] || "").trim() : "";
  };
  const byAnchor = (re: RegExp, stopRe: RegExp): string => {
    if (!p1) return "";
    const a = p1.spans.find((s) => re.test(s.text));
    return a ? cleanRightOrBelowText(p1, a, stopRe) : "";
  };
  data.detailNo =
    data.detailNo ||
    matchOne(/\bDetail\s+(?:no\.?|number|n[°o])\s*[:#]?\s*([A-Z0-9-]{2,20})/i);
  data.licencePlate =
    data.licencePlate ||
    matchOne(
      /\b(?:Licence\s+plate|CFR\s*\/?\s*Plate)\s*[:#]?\s*([A-Z0-9-]{2,15})/i,
    );
  data.name =
    data.name ||
    matchOne(
      /\bA\.\s*Name(?:\s*-\s*Nom)?\s*[:#]?\s*([A-Za-zÀ-ÿ'., -]{2,60}?)(?=\s+Rank|\s*\n|$)/i,
    ) ||
    byAnchor(/^A\.\s*Name/i, /Rank|Grade|B\.\s*Unit/i);
  data.rank =
    data.rank ||
    matchOne(
      /\bRank\s*(?:-\s*Grade)?\s*[:#]?\s*([A-Za-z0-9()\/ -]{2,20}?)(?=\s+B\.\s*Unit|\s*\n|$)/i,
    ) ||
    byAnchor(/^Rank\s*(?:-\s*Grade)?/i, /B\.\s*Unit|Name/i);
  data.uic = data.uic || matchOne(/\b(?:UIC|CIU)\s*[:#]?\s*(\d{4,6})\b/i);
  data.unit =
    data.unit ||
    matchOne(/\bB\.\s*Unit[^\n]*?(?:Name|Nom)\s*[:#]?\s*([^\n]{2,60})/i) ||
    byAnchor(/Unit\s*Name|^Name\s*-\s*Nom/i, /Telephone|C\./i);
  data.phone =
    data.phone ||
    matchOne(
      /\bC\.\s*Telephone[^\n]*?(\d{3}[-.\s]?\d{3}[-.\s]?\d{4}|\(\d{3}\)\s*\d{3}[-.\s]?\d{4})/i,
    );
  const dates = findDates(full);
  if (!data.dateRequired) {
    const reqLine = lines.find((l) =>
      /D\.\s*Date\s*required|Date\s*required/i.test(l),
    );
    if (reqLine) data.dateRequired = findDates(reqLine)[0]?.iso || "";
    else if (dates.length > 0) data.dateRequired = dates[0].iso;
  }
  if (!data.dateReturn) {
    const retLine = lines.find((l) =>
      /Return\s*date|Date\s*de\s*retour/i.test(l),
    );
    if (retLine) data.dateReturn = findDates(retLine)[0]?.iso || "";
  }
  const vehLabels = [
    "Staff car",
    "Cargo panel",
    "Bus",
    "Station wagon",
    "Mini-van",
    "Truck",
    "Pick-up",
    "SUV",
  ];
  if (!data.vehicle) {
    for (const v of vehLabels) {
      const esc = v.replace("-", "[- ]?");
      if (
        new RegExp(
          `(?:\\[\\s*[xX✓✔]\\s*\\]|[☑✅✓✔]|\\bX)\\s*${esc}\\b|\\b${esc}\\s*(?:\\[\\s*[xX✓✔]\\s*\\]|[☑✅✓✔])`,
          "i",
        ).test(full)
      ) {
        appendVal(data, "vehicle", v);
      }
    }
  }
  data.otherVehicle =
    data.otherVehicle ||
    matchOne(/\bF\.\s*Other\s+vehicle[^\n:]*:\s*([^\n]{2,60})/i);
  data.services =
    data.services ||
    matchOne(/\bG\.\s*Services[^\n:]*:\s*([^\n]{3,240})/i) ||
    byAnchor(/^G\.\s*Services/i, /^H\.\s*Driver/i);
  data.reportTo =
    data.reportTo ||
    matchOne(/\bI\.\s*Report\s+to[^\n:]*:\s*([^\n]{2,80})/i) ||
    byAnchor(/^I\.\s*Report\s+to/i, /^J\.\s*Location/i);
  data.location =
    data.location ||
    matchOne(/\bJ\.\s*Location[^\n:]*:\s*([^\n]{2,80})/i) ||
    byAnchor(/^J\.\s*Location/i, /^K\./i);
  if (!data.driverRequired) {
    const drv = /\bH\.\s*Driver\s+required[^\n]*?(yes|oui|no|non)\b/i.exec(
      full,
    );
    if (drv) data.driverRequired = /yes|oui/i.test(drv[1]) ? "yes" : "no";
  }
  if (!data.eiaAmount) {
    const eiaLine = lines.find((l) =>
      /\bEIA\b|Expenditure\s+Initiation|Engagement\s+des\s+d[eé]penses/i.test(
        l,
      ),
    );
    if (eiaLine) {
      const ms = findMoney(eiaLine);
      if (ms.length > 0) data.eiaAmount = ms[ms.length - 1].v.toFixed(2);
    }
  }
  if (!data.fundCentre)
    data.fundCentre = matchOne(/\bFund\s*Centre\s*[:#]?\s*([A-Z0-9]{4,8})\b/i);
  if (!data.costCentre)
    data.costCentre = matchOne(/\bCost\s*Centre\s*[:#]?\s*([A-Z0-9]{4,8})\b/i);
  if (!data.fund)
    data.fund = matchOne(
      /\bFund\b(?!\s*Centre|\s*Reserv)[^\n:]*:\s*([A-Z0-9]{3,6})\b/i,
    );
  if (!data.gl) data.gl = matchOne(/\bG\/?L\b[^\n:]*:\s*(\d{5,8})\b/i);
  if (!data.io)
    data.io = matchOne(
      /\bInternal\s*Order|\bI\/?O\b[^\n:]*:\s*([A-Z0-9]{5,12})\b/i,
    );
  if (!data.eiaSigned) {
    data.eiaSigned =
      /DIGITALLY\s+SIGNED|E-?SIGNED|ELECTRONICALLY\s+SIGNED/i.test(full)
        ? "yes"
        : "no";
  }
  if (!data.s32Signed) {
    data.s32Signed = /SECTION\s*32[^\n]*DIGITALLY\s+SIGNED/i.test(full)
      ? "yes"
      : "no";
  }
}
function extractDnd645(
  graph: LayoutGraph,
  formMeta: { no: string; edition: string; title: string },
): { form: Dnd645Extraction; checks: CheckResult[] } {
  const data: Record<string, string> = {};
  for (const [key, , kind] of F645_SPEC) {
    if (kind === "sig") {
      data[key + "Signed"] = "";
      data[key + "SignedBy"] = "";
      data[key + "SignedAt"] = "";
      data[key + "Cert"] = "";
    } else if (data[key] === undefined) {
      data[key] = "";
    }
  }
  const xfaVals = new Map<string, string[]>();
  const sigs = new Map<string, FormSignatureInfo>();
  let ownCount = 0;
  for (const p of graph.pages) {
    for (const f of p.fields) {
      if (f.type === "signature" && f.signature) {
        sigs.set(f.shortName, f.signature);
        continue;
      }
      if (
        f.type === "xfa" ||
        f.type === "text" ||
        f.type === "choice" ||
        f.type === "checkbox" ||
        f.type === "radio"
      ) {
        const v = (f.value || "").replace(/[ \t]+/g, " ").trim();
        if (!v) continue;
        ownCount++;
        const arr = xfaVals.get(f.shortName) || [];
        arr.push(v);
        xfaVals.set(f.shortName, arr);
      }
    }
  }
  const nextVal = (fieldName: string): string => {
    const arr = xfaVals.get(fieldName);
    return arr && arr.length > 0 ? arr.shift() || "" : "";
  };
  for (const [key, fName, kind, printed] of F645_SPEC) {
    if (kind === "sig") {
      const sig = sigs.get(fName);
      if (sig && sig.signed) {
        data[key + "Signed"] = "yes";
        data[key + "SignedBy"] = sig.signer;
        data[key + "SignedAt"] = sig.signedAt;
        data[key + "Cert"] = sig.issuer;
      } else {
        const xfaSig = nextVal(fName);
        if (xfaSig) {
          data[key + "Signed"] = "yes";
          data[key + "SignedBy"] = xfaSig;
        } else {
          data[key + "Signed"] = "no";
        }
      }
      continue;
    }
    const raw = nextVal(fName);
    if (!raw) continue;
    if (kind === "date") {
      appendVal(data, key, normDate(raw), "; ");
    } else if (kind === "time") {
      const tm = /(\d{1,2}:\d{2})/.exec(raw);
      appendVal(data, key, tm ? tm[1] : raw, "; ");
    } else if (kind === "money") {
      appendVal(data, key, normMoney(raw), ", ");
    } else if (kind === "num" || kind === "code") {
      appendVal(data, key, raw, ", ");
    } else if (kind === "yesno") {
      appendVal(
        data,
        key,
        raw === "1" || /^(yes|oui|true)$/i.test(raw)
          ? "yes"
          : raw === "2" || /^(no|non|false)$/i.test(raw)
            ? "no"
            : raw,
      );
    } else if (kind === "flag") {
      if (raw === "1" || /^(yes|oui|true|on)$/i.test(raw)) data[key] = "yes";
    } else if (kind === "check") {
      if (raw === "1" || /^(yes|on|true|x)$/i.test(raw))
        appendVal(data, key, printed || fName);
    } else if (kind === "rank") {
      const idx = /^\d+$/.test(raw) ? parseInt(raw, 10) : 0;
      appendVal(
        data,
        key,
        idx >= 1 && idx <= F645_RANKS.length ? F645_RANKS[idx - 1] : raw,
      );
    } else {
      appendVal(data, key, raw, kind === "multi" ? "\n" : ", ");
    }
  }
  if (ownCount < 3) {
    extractFlattened645(graph, data);
  }
  if (
    data.eiaSigned === "no" &&
    (data.eiaName || data.eiaPosition || data.eiaDate)
  )
    data.eiaSigned = "printed";
  if (
    data.s32Signed === "no" &&
    (data.s32Name || data.s32Position || data.s32Date)
  )
    data.s32Signed = "printed";
  const fcParts = [
    data.fundCentre,
    data.costCentre,
    data.fund,
    data.gl,
    data.fundsReservation,
    data.line,
    data.io,
  ].filter((x) => Boolean(x));
  data.finCode = fcParts.join(" · ");
  const formChecks: string[] = [];
  const checks: CheckResult[] = [];
  const fcEmpty = fcParts.length === 0;
  if (!fcEmpty) formChecks.push("fincode_already_filled");
  if (data.eiaSigned === "yes" || data.s32Signed === "yes")
    formChecks.push("already_signed");
  if (!data.eiaAmount) formChecks.push("no_eia_amount");
  checks.push({
    id: "dnd645_detected",
    ok: true,
    severity: "info",
    actual: formMeta.no || "DND 645",
    message: "Document identified as DND 645",
  });
  checks.push({
    id: "dnd645_fincode_empty",
    ok: fcEmpty,
    severity: fcEmpty ? "info" : "warn",
    expected: 0,
    actual: fcParts.length,
    message: fcEmpty
      ? "Financial code boxes are empty (ready for FMC issuance)"
      : `${fcParts.length}/7 financial code boxes already filled`,
  });
  checks.push({
    id: "dnd645_eia_amount_present",
    ok: !!data.eiaAmount && parseFloat(data.eiaAmount) > 0,
    severity: data.eiaAmount ? "info" : "warn",
    actual: data.eiaAmount || "0.00",
    message: data.eiaAmount
      ? `EIA amount $${data.eiaAmount}`
      : "No EIA amount found on form",
  });
  checks.push({
    id: "dnd645_unsigned_before_fincode",
    ok: data.eiaSigned !== "yes" && data.s32Signed !== "yes",
    severity:
      data.eiaSigned === "yes" || data.s32Signed === "yes" ? "warn" : "info",
    actual: `EIA=${data.eiaSigned || "no"}, S32=${data.s32Signed || "no"}`,
    message:
      data.eiaSigned === "yes" || data.s32Signed === "yes"
        ? "Form already carries digital signature prior to FMC fin code"
        : "Form not yet digitally signed",
  });
  const known =
    ownCount > 0 ||
    !!(data.name || data.unit || data.uic || data.eiaAmount || data.services);
  return {
    form: {
      no: formMeta.no || "DND 645",
      edition: formMeta.edition,
      title: formMeta.title || "Requisition for Mobile Support Equipment",
      known,
      fields: ownCount,
      data,
      checks: formChecks,
    },
    checks,
  };
}
function collectFormFieldLookup(
  graph: LayoutGraph,
): { fields: FormField[]; sigs: FormField[]; find: (re: RegExp) => string } {
  const fields: FormField[] = [];
  const sigs: FormField[] = [];
  for (const p of graph.pages) {
    for (const f of p.fields) {
      if (f.type === "signature") {
        sigs.push(f);
        continue;
      }
      if ((f.value || "").trim()) fields.push(f);
    }
  }
  const find = (re: RegExp): string => {
    for (const f of fields) {
      if (re.test(f.shortName) || re.test(f.name) || re.test(f.label)) {
        const v = f.value.replace(/[ \t]+/g, " ").trim();
        if (v) return v;
      }
    }
    return "";
  };
  return { fields, sigs, find };
}
function extractGc111(
  graph: LayoutGraph,
  formMeta: { no: string; edition: string; title: string },
  comm: { doc: CommercialExtraction; checks: CheckResult[] },
): { form: Dnd645Extraction; checks: CheckResult[] } {
  const { fields, sigs, find } = collectFormFieldLookup(graph);
  const full = graph.fullText;
  const grab = (re: RegExp): string => {
    const m = re.exec(full);
    return m ? (m[1] || "").trim() : "";
  };
  const poNumber =
    find(/po[_ -]?no|po[_ -]?num|purchase[_ -]?order|order[_ -]?no|gc111[_ -]?no/i) ||
    grab(/(?:Purchase\s+Order|PO|Bon\s+de\s+commande)[ \t]*(?:#|No\.?|Number|Num[eé]ro)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{2,28})/i) ||
    comm.doc.docNo ||
    "";
  const amendmentNo =
    find(/amend/i) ||
    grab(/Amendment[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9\-]{1,12})/i);
  const requisitionNo =
    find(/req(?:uisition)?[_ -]?(?:no|num|ref)|dnd[_ -]?2227/i) ||
    grab(/(?:Requisition|Client\s+Ref)[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{2,28})/i);
  const issueDate =
    normDate(find(/issue[_ -]?date|order[_ -]?date|^date$/i)) ||
    normDate(grab(/(?:Date\s+of\s+Issue|Issue\s+Date|Order\s+Date)[ \t]*[:#][ \t]*([^\n]{6,24})/i)) ||
    comm.doc.docDate ||
    "";
  const deliveryDate =
    normDate(find(/deliver/i)) ||
    normDate(grab(/Delivery\s+(?:Date|Required(?:\s+By)?)[ \t]*[:#][ \t]*([^\n]{6,24})/i));
  const vendor =
    find(/supplier|vendor|contractor/i) ||
    grab(/^(?:Supplier|Vendor|Contractor|Fournisseur)[ \t]*[:#][ \t]*([^\n]{2,80})/im) ||
    comm.doc.vendor ||
    "";
  const shipTo =
    find(/ship[_ -]?to|consignee/i) ||
    grab(/(?:Ship\s+To|Consignee)[ \t]*[:#][ \t]*([^\n]{2,100})/i);
  const billTo =
    find(/bill[_ -]?to|invoic(?:e|ing)[_ -]?to/i) ||
    grab(/(?:Bill\s+To|Invoicing\s+Address)[ \t]*[:#][ \t]*([^\n]{2,100})/i);
  const fundCentre =
    find(/fund[_ -]?cent/i) ||
    grab(/Fund\s*Cent(?:re|er)[ \t]*[:#]?[ \t]*([A-Z0-9]{4,8})\b/i);
  const costCentre =
    find(/cost[_ -]?cent/i) ||
    grab(/Cost\s*Cent(?:re|er)[ \t]*[:#]?[ \t]*([A-Z0-9]{4,8})\b/i);
  const gl =
    find(/^gl$|gl[_ -]?acct|object[_ -]?code/i) ||
    grab(/\bG\/?L(?:\s*Acct)?[ \t]*[:#]?[ \t]*(\d{5,8})\b/i);
  const io =
    find(/internal[_ -]?order|^io$/i) ||
    grab(/(?:Internal\s*Order|I\/?O)[ \t]*[:#]?[ \t]*([A-Z0-9]{5,12})\b/i);
  const s32Sig = sigs.find((s) => /s32|sec.*32|commit/i.test(s.shortName + " " + s.label));
  const s32Authority =
    (s32Sig?.signature?.signed ? s32Sig.signature.signer : "") ||
    find(/s32|section[_ -]?32|signing[_ -]?auth|contracting[_ -]?auth/i) ||
    grab(/Section\s+32[^:\n]{0,40}:[ \t]*([^\n]{2,60})/i);
  const fcParts = [fundCentre, costCentre, gl, io].filter(Boolean);
  const data: Record<string, string> = {
    poNumber,
    amendmentNo,
    requisitionNo,
    issueDate,
    deliveryDate,
    vendor,
    shipTo,
    billTo,
    fundCentre,
    costCentre,
    gl,
    io,
    finCode: fcParts.join(" · "),
    total: comm.doc.total > 0 ? comm.doc.total.toFixed(2) : "",
    s32Authority,
    s32Signed: s32Sig?.signature?.signed ? "yes" : s32Authority ? "printed" : "no",
  };
  const formChecks: string[] = [];
  const checks: CheckResult[] = [
    {
      id: "gc111_detected",
      ok: true,
      severity: "info",
      actual: "GC 111",
      message: "Document identified as GC 111 (Purchase Order)",
    },
    {
      id: "gc111_po_number_present",
      ok: poNumber !== "",
      severity: poNumber ? "info" : "warn",
      actual: poNumber,
      message: poNumber ? `PO # ${poNumber} extracted` : "No GC 111 PO number detected",
    },
  ];
  if (!poNumber) formChecks.push("no_po_number");
  if (fcParts.length === 0) formChecks.push("no_fincode");
  return {
    form: {
      no: "GC 111",
      edition: formMeta.edition,
      title: formMeta.title || "Government of Canada Purchase Order",
      known: fields.length > 0 || !!(poNumber || vendor || comm.doc.total > 0),
      fields: fields.length,
      data,
      checks: formChecks,
    },
    checks,
  };
}
function extractCf942(
  graph: LayoutGraph,
  formMeta: { no: string; edition: string; title: string },
  comm: { doc: CommercialExtraction; checks: CheckResult[] },
  contract: ContractExtraction | null,
): { form: Dnd645Extraction; checks: CheckResult[] } {
  const { fields, sigs, find } = collectFormFieldLookup(graph);
  const full = graph.fullText;
  const grab = (re: RegExp): string => {
    const m = re.exec(full);
    return m ? (m[1] || "").trim() : "";
  };
  const soaNumber =
    find(/standing[_ -]?offer|soa[_ -]?no|so[_ -]?num/i) ||
    contract?.soaNumber ||
    grab(/(?:Standing\s+Offer|SOA)[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{3,32})/i);
  const callUpNumber =
    find(/call[_ -]?up[_ -]?(?:no|num)/i) ||
    contract?.callUpNumber ||
    grab(/Call[- ]?Up[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{1,26})/i);
  const amendmentNo =
    find(/amend/i) ||
    grab(/Amendment[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9\-]{1,12})/i);
  const requisitionNo =
    find(/req(?:uisition)?[_ -]?(?:no|num|ref)|client[_ -]?ref/i) ||
    grab(/(?:Requisition|Client\s+Ref\.?)[ \t]*(?:#|No\.?|Number)?[ \t]*[:#][ \t]*([A-Z0-9][A-Z0-9\-\/]{2,28})/i);
  const pbn =
    find(/pbn|procurement[_ -]?business/i) ||
    grab(/(?:PBN|Procurement\s+Business\s+Number)[ \t]*[:#][ \t]*([A-Z0-9]{9,20})/i);
  const vendor =
    find(/supplier|vendor|offeror|contractor/i) ||
    contract?.vendor ||
    comm.doc.vendor ||
    "";
  const deliveryDate =
    normDate(find(/deliver/i)) ||
    normDate(grab(/Delivery\s+(?:Date|Required(?:\s+By)?)[ \t]*[:#][ \t]*([^\n]{6,24})/i));
  const fundCentre =
    find(/fund[_ -]?cent/i) || contract?.finCoding.fundCentre || "";
  const costCentre =
    find(/cost[_ -]?cent/i) || contract?.finCoding.costCentre || "";
  const gl = find(/^gl$|gl[_ -]?acct/i) || contract?.finCoding.gl || "";
  const io = find(/internal[_ -]?order|^io$/i) || contract?.finCoding.io || "";
  const s32Sig = sigs.find((s) => /s32|sec.*32|identified|approv/i.test(s.shortName + " " + s.label));
  const fcParts = [fundCentre, costCentre, gl, io].filter(Boolean);
  const formNo = formMeta.no === "CF 942" ? "CF 942" : "PWGSC-TPSGC 942";
  const data: Record<string, string> = {
    soaNumber,
    callUpNumber,
    amendmentNo,
    requisitionNo,
    pbn,
    vendor,
    deliveryDate,
    fundCentre,
    costCentre,
    gl,
    io,
    finCode: fcParts.join(" · "),
    ceilingAmount:
      contract?.ceilingAmount !== null && contract?.ceilingAmount !== undefined
        ? contract.ceilingAmount.toFixed(2)
        : "",
    total: comm.doc.total > 0 ? comm.doc.total.toFixed(2) : "",
    s32Signed: s32Sig?.signature?.signed ? "yes" : "no",
  };
  const formChecks: string[] = [];
  if (!soaNumber) formChecks.push("no_soa_number");
  if (!callUpNumber) formChecks.push("no_callup_number");
  const checks: CheckResult[] = [
    {
      id: "cf942_detected",
      ok: true,
      severity: "info",
      actual: formNo,
      message: `Document identified as ${formNo} (Call-up Against a Standing Offer)`,
    },
  ];
  return {
    form: {
      no: formNo,
      edition: formMeta.edition,
      title: formMeta.title || "Call-up Against a Standing Offer",
      known: fields.length > 0 || !!(soaNumber || callUpNumber || vendor),
      fields: fields.length,
      data,
      checks: formChecks,
    },
    checks,
  };
}
interface AriReceiptPartMeta {
  page: number;
  part?: number;
  parts?: number;
  box?: string;
  boxNorm?: [number, number, number, number];
  turned?: number;
  method: string;
  conf: number;
  text: string;
  pic?: string;
  spans?: Span[];
  width?: number;
  height?: number;
}
interface ReviewCrop {
  field: string;
  page: number;
  box: [number, number, number, number];
  value: string;
  conf: number;
  method: string;
  cropPngB64: string;
  needsReview: boolean;
}
interface CellRescueEntry {
  value: string;
  conf: number;
  method: string;
}
interface ScanVisionStats {
  removedHLines: number;
  removedVLines: number;
  colorInkPx: number;
  reocrCells: number;
  digitMlpCells: number;
  reviewCrops: number;
}
function ariOpOfFileName(fileName: string): "" | "S" | "I" | "R" | "M" | "J" {
  const m = /^ARI-([SIRMJ])~/i.exec(fileName || "");
  return m ? (m[1].toUpperCase() as "S" | "I" | "R" | "M" | "J") : "";
}
interface CompactMlDocModel {
  version: string;
  classes: string[];
  vocab: string[];
  idf: number[];
  structNames: string[];
  structMean: number[];
  structStd: number[];
  structScale: number;
  weights: number[][];
  bias: number[];
  meta?: {
    trainedAt: string;
    docCount: number;
    cvAccuracy: number;
    macroF1: number;
  };
}
// @ML_MODEL_START
const ML_DOC_MODEL: CompactMlDocModel = {"version":"ml-v1.0-n264-r196","classes":["dnd645","gc111","cf942","invoice","quote","receipt","gas_receipt","ari_sheet","ari_invoice","declaration","statement"],"vocab":["dnd_645","gc_111","subsequente_offre","fees_gl","quote","auth_code","odometer","activity_details","amount_prior","declaration","balance","mobile_support","canada_purchase","disponibles","item_fees","description_unit","receipt_store","pump","card_activity","invoice_due","statutory_declaration","opening","support_equipment","gc","fonds_disponibles","gl_amount","products","sales_receipt","hst_included","service_card","prior_taxes","solemnly","opening_balance","mobile","purchase_order","fournisseur_offre","invoice_bill","quotation","total_deposit","included_total","billed","invoice_facture","solemnly_declare","closing_balance","cargo","catalogue_number","canada_commande","item_authorized","online","supplies","regular_unleaded","desc","taxes_taxes","lost","statement","uic","codes_financiers","modalites","lpo","subject_change","credit_card","gas","date_trans","invoice_total","true","chequing","van","commande_achat","subsequente","hst_item","valid","transaction_record","total_paid","product_desc","canadian_tax","number_rank","closing","detail_number","achat","tpsgc","receipts","handling","hardware","esso","trans_date","facture_invoice","original_receipt","credited","requisition_mobile","canada_gouvernement","commande_subsequente","page_period","qty_price","receipt_number","fleet_card","billed_amount","hst_canadian","service_number","debited","autobus","commande_page","commandes","amount_subtotal","availability","receipt","fuel","date_client","tax_acct","statutory","debits","materiel","signature_signature","offre_commandes","invoice","account_name","store","litre","div_subdiv","ari","believing","account_opening","passengers","description_quantite","item_description","name_please","quote_valid","visa","mobil","location_product","ari_financial","declared","amounts_credited","soutien","canada_signature","pwgsc_tpsgc","total_hours","bill_ship","customer_copy","card_ending","trans_supplier","financial_services","misplaced","balance_total","driver_required","codes_codes","tpsgc_942","bill","qty","record","gas_bar","div","services_inc","perdu","statement_account","return_date","fab_item","fournisseur","subtotal_total","account_description","auth","odometer_approved","run_date","ari_inc","achat_carburant","statement_period","vehicle_type","government_gouvernement","call","register_form","online_quote","cheque","paid_cad","details_national","financiers_ari","act_declared","account","bus","item_catalogue","included_standing","signature_invoice","price_qty","transaction","per_litre","subdiv_trans","fuel_essence","amount_shown","branch","engagement","page_item","adresse","total_invoice","sales","credit","pump_regular","run","inc_invoice","avoir_paye","cash","heures","issue","modification","invoice_date","customer","chip","unleaded_price","gross_amount","acct","certify_paid","merchandise","passagers","fab","previous","register","account_account","interac","fleet","unit_driver","chrg","declaration_lost","posting","retour","autorisation_gc","securite","subtotal_hst","subject","shopping","pioneer","activity","qst_reg","lieu_receipt","recap","equipment","date_gc","biens_services","gl","soumission","approved_auth","cashier","model","reg_tps","lost_receipt","withdrawals","detail","prepare_ship","amendment","authorized","offer_subtotal","copy_thank","ultramar","driver_dnd","reg_tvq","receipt_lost","account_business","authorization_date","requis_declare","security","hours_quantity","phone","customer_receipt","approved_thank","make_model","total_vehicles","missing_receipt","account_statement","c:seng","c:trou","c:nibl","c:nses","c:quot","c:ardw","c:mete","c:vity","c:eanc","c:lara","c:open","c:argo","c:recu","c:dali","c:regi","c:otat","c:ceip","c:odom","c:tivi","c:arbu","c:emnl","c:alan","c:bile","c:alog","c:psgc","c:ipts","c:ilit","c:tore","c:earn","c:lled","c:asol","c:atut","c:debi","c:obus","c:mbre","c:moda","c:erif","c:dlin","c:lies","c:leet","c:scou","c:itta","c:sole","c:enin","c:mobi","c:espo","c:bseq","c:gist","c:ucts","c:actl","c:pion","c:bdiv","c:olin","c:ievi","c:clos","c:etou","c:amat","c:niss","c:pens","c:abil","c:oppi","c:ecor","c:gros","c:axes","c:misp","c:bits"],"idf":[4.015,2.969,2.969,3.444,2.969,5.481,4.788,3.584,3.689,4.182,4.015,4.015,2.996,3.024,3.444,3.584,5.481,4.182,3.584,3.689,4.788,4.634,4.015,2.866,3.024,3.535,3.535,5.481,4.97,3.584,3.689,4.97,4.634,3.807,2.842,3.024,3.535,3.807,5.481,5.193,3.535,3.747,4.97,4.788,4.182,3.114,3.053,3.584,3.444,4.383,5.193,3.635,3.747,4.182,3.872,4.182,3.114,2.996,3.212,3.941,4.634,4.383,3.635,3.584,5.193,4.97,4.182,3.114,2.866,3.535,3.146,4.634,4.277,3.635,3.807,5.193,4.182,4.182,3.024,2.866,3.635,3.807,5.193,3.872,3.635,3.807,5.193,5.193,4.182,3.146,2.866,3.872,3.807,5.193,4.5,3.689,3.807,5.193,5.193,4.277,3.146,2.842,3.747,4.015,3.322,3.083,3.689,3.807,4.277,5.193,4.277,3.146,2.842,1.916,4.015,4.5,5.481,3.689,3.635,5.481,5.193,4.277,3.053,2.891,4.095,4.015,4.383,5.481,3.689,3.747,5.481,5.193,4.277,3.179,2.891,4.095,3.872,4.788,5.481,3.689,3.747,5.481,5.193,4.277,3.179,2.891,2.709,2.942,4.015,5.481,3.635,3.747,5.481,5.193,4.277,3.179,2.819,3.535,4.095,4.634,5.481,3.635,3.872,5.481,5.193,4.277,3.179,2.709,4.182,4.095,4.634,5.481,3.747,3.872,5.481,3.053,3.872,3.179,2.916,4.182,4.095,3.872,5.481,3.747,3.872,5.481,4.97,4.182,3.179,2.891,4.182,3.584,3.807,5.481,3.584,3.872,5.481,4.97,4.383,2.916,2.891,2.842,3.248,5.481,5.481,3.807,3.689,5.481,5.481,4.383,3.024,2.891,3.941,4.015,5.481,3.689,3.807,3.941,5.481,5.481,4.383,3.212,2.891,2.842,2.502,5.481,4.788,3.361,3.941,5.481,5.481,3.635,3.212,2.891,2.648,4.277,5.481,5.193,3.872,3.941,5.481,5.481,3.872,3.212,2.773,2.303,4.277,5.481,5.193,3.872,3.941,5.481,5.481,4.5,3.212,2.819,4.5,2.916,5.481,5.193,3.872,3.941,5.193,5.481,4.015,3.083,3.024,2.916,2.866,5.193,4.5,3.361,3.872,3.941,4.634,4.182,3.114,2.996,2.628,3.535,2.796,4.788,3.322,3.941,4.97,3.872,3.635,2.996,2.866,3.489,3.689,3.941,4.634,3.248,4.095,4.277,4.5,4.277,2.996,2.969,3.322,3.635,3.444,3.635,3.489,3.689,4.277,4.277,3.535,2.969,2.842,3.322,3.535,5.481,4.788,3.146,3.941,5.481,4.182,4.383,3.284,2.819,2.236,3.807,5.481,3.747,3.179,2.916,5.481,5.193],"structNames":["logPages","aspectRatio","logChars","logLines","hasAcroFields","logFieldCount","hasSignatures","imageRatio","moneyPerPage","datesPerPage","hasTableHeader","hasTaxLine","hasFuelUnits","hasOrderOrQuoteWord"],"structMean":[0.813,0.916,7.423,4.042,0.25,1.037,0.364,0.521,10.686,2.939,0.689,0.765,0.197,0.682],"structStd":[0.868,0.349,1.445,0.944,0.433,1.839,0.481,0.39,16.177,3.938,0.463,0.424,0.398,0.466],"structScale":0.2,"weights":[[2.163,-0.198,-0.114,-0.07,-0.284,-0.051,-0.09,-0.117,-0.084,-0.354,-0.353,1.874,-0.146,-0.043,-0.07,-0.091,-0.056,-0.144,-0.117,-0.091,-0.123,-0.094,1.874,-0.508,-0.043,-0.092,-0.15,-0.058,-0.05,-0.174,-0.084,-0.09,-0.086,2.848,-0.253,-0.043,-0.065,-0.119,-0.118,-0.038,-0.126,-0.093,-0.09,-0.077,1.189,-0.084,-0.046,-0.058,-0.184,-0.184,-0.08,-0.108,-0.125,-0.159,-0.385,1.826,-0.081,-0.175,-0.098,-0.054,-0.154,-0.35,-0.091,-0.112,-0.099,-0.064,1.176,-0.068,-0.144,-0.082,0.144,-0.168,-0.244,-0.108,-0.092,-0.099,-0.122,1.526,-0.23,-0.152,-0.167,-0.104,-0.062,-0.378,-0.091,-0.08,-0.081,-0.077,0.907,-0.059,-0.144,-0.097,-0.063,-0.075,-0.182,-0.1,-0.089,-0.099,-0.077,1.332,-0.059,-0.258,-0.181,-0.039,-0.646,-0.459,-0.078,-0.092,-0.133,-0.305,1.332,-0.059,-0.236,-0.669,-0.057,-0.136,-0.061,-0.078,-0.109,-0.059,-0.054,0.751,-0.26,-0.154,-0.059,-0.051,-0.366,-0.054,-0.078,-0.085,-0.059,-0.075,1.332,-0.037,-0.123,-0.092,-0.063,-0.148,-0.051,-0.087,-0.085,-0.063,-0.082,0.511,-0.076,-0.115,-0.334,-0.484,-0.234,-0.056,-0.108,-0.085,-0.188,-0.102,1.776,-0.056,-0.192,-0.089,-0.046,-0.12,-0.033,-0.128,-0.06,-0.188,-0.052,0.778,-0.056,-0.436,-0.09,-0.046,-0.23,-0.051,-0.071,-0.06,-0.059,-0.388,1.94,-0.072,-0.057,-0.062,-0.046,-0.36,-0.061,-0.069,-0.071,-0.06,-0.137,1.289,-0.055,-0.092,-0.061,-0.224,-0.221,-0.051,-0.145,-0.065,-0.188,-0.118,0.606,-0.212,-0.094,-0.286,-0.325,-0.067,-0.048,-0.094,-0.111,-0.06,-0.088,0.37,-0.071,-0.075,-0.14,-0.072,-0.083,-0.331,-0.108,-0.087,-0.06,-0.11,0.37,-0.034,-0.093,-0.401,-0.153,-0.224,-0.268,-0.149,-0.049,-0.063,-0.095,1.53,-0.035,-0.091,-0.366,-0.243,-0.02,-0.077,-0.104,-0.054,-0.064,-0.057,1.616,-0.057,-0.158,0.007,-0.038,-0.021,-0.18,-0.095,-0.054,-0.065,-0.033,0.35,-0.031,-0.251,-0.057,0.04,-0.065,-0.073,-0.104,-0.034,-0.098,-0.057,0.749,-0.047,-0.019,0.206,-0.16,-0.028,-0.069,-0.067,-0.093,-0.168,-0.042,0.544,-0.038,-0.079,-0.141,-0.091,-0.288,-0.04,-0.077,-0.068,-0.041,-0.162,0.966,-0.052,-0.068,-0.081,-0.07,-0.08,-0.052,-0.086,-0.02,-0.068,-0.177,0.599,-0.048,-0.083,-0.093,-0.063,-0.09,-0.152,-0.044,-0.048,-0.325,-0.043,1.079,-0.065,-0.08,-0.087,-0.07,-0.021,-0.12,-0.059,-0.049,-0.027,-0.065,0.167,-0.022,-0.087,0.086,-0.043,-0.101,-0.173,-0.056,-0.173,-0.028,-0.137,-0.042,-0.047,0.281,0.343,0.733,0.66,0.432,-0.362,-0.132,0.19,-0.318,-0.527,-0.121,-0.266],[-0.167,3.05,-0.147,-0.099,-0.368,-0.061,-0.076,-0.112,-0.103,-0.334,-0.368,-0.122,2.184,-0.057,-0.099,-0.152,-0.082,-0.131,-0.112,-0.11,-0.102,-0.086,-0.122,2.141,-0.057,-0.126,-0.203,-0.089,-0.047,-0.167,-0.103,-0.074,-0.077,-0.195,3.251,-0.057,-0.092,-0.16,-0.101,-0.033,-0.124,-0.113,-0.074,-0.068,-0.086,1.153,-0.062,-0.08,0.115,0.784,-0.075,-0.103,-0.153,-0.152,-0.35,-0.124,1.12,-0.334,0.003,-0.1,-0.035,-0.311,-0.088,-0.134,-0.09,-0.056,-0.085,1.018,-0.182,-0.105,0.002,-0.166,-0.276,-0.103,-0.113,-0.09,-0.127,-0.124,1.905,-0.191,-0.2,-0.139,-0.104,-0.348,-0.088,-0.097,-0.078,-0.074,-0.062,0.799,-0.182,-0.122,-0.105,0.02,-0.154,-0.096,-0.109,-0.09,-0.074,-0.086,0.774,-0.332,-0.413,-0.081,-0.215,-0.432,-0.075,-0.113,-0.117,-0.273,-0.086,0.826,-0.306,-0.376,-0.087,0.089,-0.049,-0.075,-0.13,-0.047,-0.048,-0.059,1.006,-0.23,-0.081,-0.053,-0.333,-0.041,-0.075,-0.103,-0.047,-0.072,-0.086,0.48,-0.155,-0.115,-0.117,-0.137,-0.05,-0.084,-0.103,-0.057,-0.071,-0.039,1.012,-0.142,0.709,-0.008,-0.244,-0.054,-0.107,-0.103,-0.194,-0.089,-0.142,0.768,0.516,-0.114,-0.075,-0.024,-0.03,-0.143,-0.073,-0.194,-0.045,-0.052,0.689,-0.623,-0.112,-0.075,-0.241,-0.05,-0.068,-0.073,-0.047,-0.464,-0.238,0.906,-0.072,-0.082,-0.075,-0.387,-0.049,-0.066,-0.086,-0.051,-0.117,-0.101,0.693,-0.119,-0.083,-0.235,-0.159,-0.05,-0.162,-0.079,-0.194,-0.139,-0.046,1.606,0.668,-0.271,-0.188,0.017,-0.042,-0.09,-0.13,-0.051,-0.116,-0.028,0.991,-0.089,-0.186,-0.102,-0.106,-0.291,-0.104,-0.107,-0.051,-0.139,-0.028,0.458,-0.123,-0.071,0.462,-0.186,-0.186,-0.144,-0.059,-0.057,-0.12,-0.275,0.511,-0.118,-0.109,-0.34,0.081,-0.075,-0.099,-0.066,-0.065,-0.049,-0.162,0.798,0.223,0.188,-0.061,-0.026,-0.105,-0.091,-0.066,-0.058,-0.031,-0.026,0.408,-0.241,-0.076,-0.084,0.052,-0.055,-0.099,-0.041,-0.101,-0.049,-0.098,0.247,-0.026,-0.138,-0.207,-0.047,-0.058,-0.065,-0.176,0.109,-0.039,-0.039,0.338,-0.15,-0.082,-0.108,-0.051,-0.034,-0.075,-0.072,-0.033,-0.119,-0.682,0.61,-0.086,0.141,-0.105,0.232,-0.05,-0.047,-0.023,-0.064,-0.172,-0.039,0.257,-0.153,-0.122,-0.086,0.243,-0.134,-0.037,-0.059,-0.278,-0.044,-0.161,0.575,-0.1,-0.114,-0.094,0.036,-0.084,-0.061,-0.059,-0.021,-0.07,-0.013,0.237,0.232,0.019,-0.067,-0.084,-0.126,-0.059,-0.205,-0.025,-0.123,0.481,-0.121,0.631,0.656,0.64,0.567,0.293,-0.106,-0.098,-0.267,0.98,0.739,-0.166,1.046],[-0.163,-0.342,1.67,-0.065,-0.306,-0.044,-0.078,-0.121,-0.092,-0.258,-0.337,-0.122,-0.214,0.683,-0.065,-0.181,-0.047,-0.094,-0.121,-0.101,-0.094,-0.081,-0.122,-0.522,0.683,-0.083,-0.45,-0.055,-0.046,-0.179,-0.092,-0.069,-0.073,-0.197,-0.303,0.683,-0.061,-0.132,-0.093,-0.034,-0.131,-0.104,-0.069,-0.063,-0.081,-0.09,0.719,-0.053,-0.15,-0.202,-0.073,-0.112,-0.137,-0.179,-0.486,-0.118,-0.086,0.782,-0.141,-0.083,-0.126,-0.34,-0.094,-0.113,-0.073,-0.052,-0.081,-0.073,1.83,-0.072,-0.262,-0.138,-0.21,-0.112,-0.105,-0.073,-0.251,-0.116,-0.3,1.658,-0.136,-0.223,-0.066,-0.33,-0.094,-0.09,-0.06,-0.072,-0.058,-0.062,1.83,-0.085,-0.145,-0.063,-0.15,-0.103,-0.101,-0.073,-0.072,-0.088,-0.064,1.118,-0.245,-0.117,-0.677,-0.424,-0.081,-0.105,-0.177,-0.272,-0.088,-0.062,1.606,-1.047,-0.078,-0.135,-0.052,-0.081,-0.054,-0.045,-0.044,-0.053,-0.449,1.474,-0.059,-0.037,-0.439,-0.043,-0.081,-0.025,-0.045,-0.07,-0.088,-0.039,1.255,-0.082,-0.099,-0.116,-0.046,-0.089,-0.025,-0.048,-0.067,-0.032,-0.078,1.3,0.432,0.185,-0.305,-0.051,-0.113,-0.025,-0.127,-0.086,-0.129,-0.058,1.232,-0.081,-0.062,-0.109,-0.031,-0.133,-0.068,-0.127,-0.042,-0.049,-0.059,3.962,-0.081,-0.062,-0.211,-0.046,-0.073,-0.068,-0.045,-0.506,-0.24,-0.075,0.596,-0.059,-0.062,-0.325,-0.052,-0.071,-0.08,-0.047,-0.116,-0.099,-0.058,0.539,-0.06,-0.36,-0.356,-0.046,-0.166,-0.073,-0.127,-0.117,-0.036,0.508,0.469,-0.223,-0.372,-0.057,-0.044,-0.097,-0.14,-0.047,-0.092,-0.022,-0.102,0.583,-0.14,-0.09,-0.079,-0.268,-0.11,-0.1,-0.047,-0.11,-0.022,-0.036,0.497,-0.01,-0.277,-0.195,-0.2,-0.192,-0.056,-0.048,-0.095,-0.389,-0.036,0.517,-0.497,-0.279,-0.02,-0.053,-0.105,-0.062,-0.046,-0.046,-0.231,-0.06,0.679,-0.343,-0.05,-0.019,-0.117,-0.097,-0.062,-0.05,-0.031,-0.02,-0.032,0.955,-0.056,-0.898,-0.051,-0.069,-0.105,-0.037,-0.073,-0.046,-0.089,-0.036,0.308,-0.03,-0.188,-0.03,-0.08,-0.086,-0.203,-0.126,-0.037,-0.037,-0.04,0.352,-0.784,-0.162,-0.297,-0.035,-0.107,-0.05,-0.031,-0.169,-0.207,-0.1,0.746,-0.068,-0.212,-0.125,-0.05,-0.145,-0.022,-0.123,-0.16,-0.04,-0.049,0.346,-0.127,-0.136,-0.136,-0.123,-0.045,-0.088,-0.267,-0.066,-0.151,-0.146,0.377,-0.131,-0.212,-0.02,-0.09,-0.063,-0.066,-0.02,-0.153,-0.01,-0.023,0.554,-0.097,-0.135,-0.088,-0.222,0.192,-0.158,-0.022,-0.122,-0.269,0.207,0.151,0.109,0.631,0.517,0.271,-0.147,0.07,0.114,1.383,0.736,-0.198,0.979],[-0.259,-0.42,-0.143,1.045,0.02,-0.087,-0.091,-0.118,-0.404,-0.452,1.037,-0.26,-0.41,-0.052,1.045,-0.324,-0.069,-0.153,-0.118,-0.323,-0.159,-0.202,-0.26,-0.575,-0.052,1.355,-0.384,-0.137,-0.054,-0.176,-0.404,-0.133,-0.178,-0.387,-0.108,-0.052,0.972,-0.481,-0.239,-0.042,-0.16,-0.294,-0.133,-0.148,-0.133,-0.173,-0.056,0.866,0.7,-0.39,-0.084,-0.11,-0.589,-0.179,0.497,-0.22,-0.169,1.524,1.042,-0.197,-0.303,-0.61,-0.095,0.009,-0.15,-0.122,-0.134,-0.149,-0.173,0.802,-0.419,-0.24,-0.379,-0.11,-0.245,-0.15,-0.235,-0.186,-0.384,-0.18,1.154,0.705,-0.149,-0.462,-0.095,-0.231,-0.099,-0.182,-0.113,-0.115,-0.173,1.245,-0.205,-0.142,-0.173,-0.103,-0.236,-0.15,-0.182,-0.158,-0.115,-0.358,0.655,-0.114,-1.084,-0.764,-0.082,-0.245,-0.171,-0.31,-0.158,-0.127,-0.322,5.106,-0.237,-0.206,-0.063,-0.082,-0.305,-0.1,-0.101,-0.081,1.3,-0.376,0.765,-0.114,-0.501,-0.051,-0.082,-0.228,-0.1,-0.176,-0.158,-0.082,-0.146,1.188,0.003,-0.241,-0.056,-0.089,-0.228,-0.059,-0.198,-0.065,-0.159,-0.133,1.138,1.445,-0.321,-0.058,-0.175,-0.228,-0.241,-0.28,-0.205,-0.127,-0.276,0.75,-0.181,-0.193,-0.038,-0.157,-0.161,-0.241,-0.095,-0.091,-0.119,-0.758,1.162,-0.181,1.091,-0.056,-0.072,-0.161,-0.1,0.211,0.431,-0.152,-0.07,0.785,-0.181,-0.535,-0.063,-0.073,-0.182,-0.058,-0.299,0.068,-0.106,-0.121,0.785,-0.449,-0.397,-0.056,-0.179,-0.183,-0.241,-0.25,-0.067,-0.408,-0.133,1.358,0.114,-0.149,-0.051,-0.096,-0.275,-0.058,-0.153,-0.041,-0.154,-0.13,1.014,-0.26,-0.174,-0.721,-0.11,-0.2,-0.058,-0.172,-0.041,-0.068,-0.125,1.234,-0.359,-0.288,-0.282,-0.212,-0.103,-0.059,-0.151,0.696,-0.068,-0.12,1.917,-0.524,-0.032,-0.072,-0.103,-0.117,-0.081,-0.165,-0.231,-0.11,-0.385,0.932,-0.144,-0.031,-0.161,-0.096,-0.116,-0.06,-0.072,-0.038,-0.062,-0.309,0.726,-0.756,-0.144,-0.122,-0.103,-0.124,-0.12,-0.165,0.258,-0.059,-0.024,0.591,-0.092,-0.067,-0.065,-0.095,0.883,-0.235,-0.091,-0.061,-0.087,0.686,0.897,-0.25,0.001,-0.041,-0.107,-0.092,-0.06,0.434,-0.304,-0.104,-0.081,0.472,-0.178,-0.141,-0.063,-0.104,-0.042,-0.089,-0.246,-0.071,-0.062,0.673,0.444,0.266,-0.182,-0.324,-0.064,0.306,2.613,-0.092,-0.246,-0.125,-0.103,0.582,-0.176,-0.055,-0.127,-0.08,-0.083,-0.045,-0.123,-0.019,-0.042,-0.124,0.616,-0.102,-0.13,-0.226,-0.064,-0.515,-0.027,-0.14,-0.376,-0.225,-0.929,-0.366,-0.732,-0.649,-0.843,0.128,-0.617,-0.802,-0.11,0.235,-0.919,0.94],[-0.286,-0.757,-0.58,-0.284,3.214,-0.141,-0.098,-0.154,-0.125,-0.416,-1.055,-0.287,-0.387,-0.284,-0.284,1.59,-0.15,-0.08,-0.154,-0.126,-0.149,-0.142,-0.287,2.087,-0.284,-0.387,2.282,-0.292,-0.061,-0.229,-0.125,-0.105,-0.126,-0.314,-0.815,-0.284,-0.265,1.78,-0.167,-0.043,0.008,-0.126,-0.105,-0.107,-0.216,-0.229,-0.286,-0.247,0.196,-0.476,-0.1,-0.143,-0.189,0.021,-0.039,-0.327,-0.233,-0.632,-0.105,0.873,-0.363,-0.51,-0.123,-0.167,-0.151,-0.09,-0.205,-0.21,-0.475,-0.285,1.52,-0.282,-0.429,-0.143,-0.122,-0.151,0.453,-0.22,-0.509,-0.253,-0.329,0.573,-0.162,-0.574,-0.123,-0.108,-0.136,-0.127,-0.172,-0.173,-0.475,-0.174,0.841,-0.114,-0.215,-0.134,-0.118,-0.151,-0.127,-0.193,-0.152,1.432,1.215,0.635,-0.302,-0.535,-0.108,-0.122,0.188,-0.324,-0.193,-0.178,0.715,-0.575,0.94,-0.399,-0.061,-0.108,-0.18,-0.066,-0.072,-0.163,0.244,0.404,-0.11,0.61,-0.02,-0.053,-0.108,-0.145,-0.066,-0.123,-0.193,-0.077,-0.108,-0.153,0.833,-0.364,-0.061,-0.115,-0.144,-0.08,-0.121,-0.133,-0.213,-0.252,-0.181,2.144,0.003,-0.065,-0.168,-0.144,-0.173,-0.144,-0.309,-0.145,-0.004,0.136,0.747,-0.278,-0.037,-0.18,-0.079,-0.173,-0.074,-0.149,-0.107,0.495,-0.145,0.747,-0.845,-0.061,-0.094,-0.079,-0.066,1.442,-0.263,-0.165,-0.055,-0.113,0.747,-0.453,-0.061,-0.096,-0.093,-0.079,-0.2,-0.267,-0.132,0.342,-0.111,1.956,0.23,-0.061,-0.092,-0.085,-0.173,-0.103,-0.18,-0.057,-0.255,-0.54,1.366,-0.144,-0.061,-0.128,-0.031,-0.079,-0.136,-0.108,-0.122,-0.141,-0.119,0.678,-0.136,-0.281,-0.144,-0.115,-0.079,-0.157,-0.108,-0.103,0.408,0.041,1.253,2.368,-0.276,-0.001,-0.064,-0.08,-0.136,0.462,-0.127,0.353,2.933,3.064,-0.114,-0.309,-0.135,-0.071,-0.118,-0.094,0.095,-0.181,0.449,0.309,0.608,-0.108,-0.177,-0.128,-0.071,-0.082,-0.054,-0.107,-0.09,1.174,-0.094,3.618,-0.193,-0.149,-0.135,-0.048,-0.182,-0.094,-0.147,-0.081,-0.128,-0.16,1.894,-0.073,0.031,-0.001,-0.079,-0.269,-0.064,-0.098,-0.1,-0.285,0.715,1.023,-0.201,-0.044,0.118,-0.065,-0.047,-0.383,1.331,0.036,-0.114,-0.216,1.119,-0.034,-0.072,0.195,-0.026,0.22,-0.219,-0.087,-0.053,-0.239,0.045,0.528,-0.064,-0.132,0.087,-0.021,-0.295,0.031,-0.281,0.236,0.389,0.047,1.063,-0.12,-0.124,-0.078,0.026,-0.03,0.327,-0.049,-0.035,-0.002,-0.028,0.65,1.065,0.329,-0.16,1.246,-0.036,-0.146,0.028,0.182,0.189,-0.048,-0.777,-0.704,0.563,-0.271,0.216,-0.302,0.1,0.545,-0.519,0.557],[-0.304,-0.264,-0.113,-0.111,-0.575,0.99,-0.273,-0.13,-0.05,-0.851,-0.082,-0.287,-0.226,-0.035,-0.111,-0.206,1.047,-0.788,-0.13,-0.066,-0.333,-0.15,-0.287,-0.531,-0.035,-0.142,-0.268,1.122,-0.21,-0.197,-0.05,-0.265,-0.128,-0.477,-0.384,-0.035,-0.105,-0.216,1.907,-0.1,-0.138,-0.07,-0.265,-0.1,-0.163,-0.128,-0.036,-0.094,-0.265,2.019,-0.675,-0.121,-0.073,-0.563,-0.477,-0.27,-0.117,-0.201,-0.132,-0.078,1.133,-0.776,-0.095,-0.107,-0.259,-0.083,-0.163,-0.137,-0.136,0.322,-0.237,1.391,1.179,-0.121,-0.074,-0.259,-0.179,-0.193,-0.387,-0.126,-0.418,-0.206,1.053,-0.811,-0.095,-0.06,-0.337,-0.157,-0.128,-0.079,-0.136,-0.154,0.155,1.213,-0.843,-0.115,-0.071,-0.259,-0.157,-0.229,-0.075,-0.271,0.148,-0.062,2.646,-1.347,-0.086,-0.074,-0.322,-0.354,-0.229,-0.088,-0.246,-0.973,-0.079,1.244,-0.11,-0.086,-0.088,-0.104,-0.074,-0.075,-0.388,-0.247,-0.085,-0.095,3.32,-0.127,-0.086,-0.069,-0.104,-0.151,-0.229,-0.051,-0.103,-0.148,-0.096,1.038,-0.254,-0.09,-0.069,-0.293,-0.099,-0.045,-0.091,-0.093,-0.462,-0.265,0.872,-0.253,-0.172,-0.069,-0.256,-0.158,-0.216,-0.08,-0.227,-0.161,-0.062,0.349,-0.059,-0.212,-0.047,-0.256,-0.064,-0.118,-0.06,-0.528,-0.149,-0.062,1.654,-0.254,-0.079,-0.047,-0.104,-0.688,-0.446,-0.071,-0.05,-0.089,-0.062,0.534,-0.11,-0.076,-0.056,-0.16,1.007,-0.258,-0.055,-0.082,-0.086,0.771,0.766,-0.254,-0.242,-0.051,-0.256,-0.283,-0.053,-0.288,-0.118,-0.281,0.628,0.968,-0.489,-0.107,-0.089,-0.16,-0.225,-0.032,-0.14,-0.095,0.562,-0.138,0.599,-0.637,-0.118,-0.073,-0.16,-0.251,-0.032,-0.043,-0.085,0.167,-0.335,-0.254,-0.316,-0.166,-0.04,-0.293,-0.215,-0.434,-0.057,-0.081,-1.173,-0.317,0.302,-0.009,-0.12,-0.045,-0.239,-0.063,-0.226,-0.082,-0.205,-0.337,-0.05,0.28,-0.197,-0.11,-0.045,-0.34,-0.069,-0.03,-0.031,-0.236,-0.085,-0.907,0.962,-0.347,-0.12,-0.023,-0.394,-0.063,-0.152,-0.071,-0.016,-0.245,-0.309,0.474,-0.205,-0.075,-0.108,-0.434,-0.068,-0.074,-0.068,-0.09,0.017,-0.146,0.908,-0.123,-0.084,-0.089,-0.119,-0.056,-0.433,-0.095,-0.057,-0.233,-0.126,0.413,-0.244,-0.154,-0.016,-0.155,0.033,-0.103,-0.077,-0.096,0.121,-0.133,0.683,-0.323,-0.068,-0.083,-0.747,-0.069,-0.393,-0.108,-0.079,0.145,-0.124,0.344,-0.142,-0.063,-0.079,-0.047,-0.095,-0.014,-0.009,-0.102,-0.335,-0.054,-0.114,0.165,-0.06,-0.264,-0.132,-0.159,-1.604,-1.031,-1.124,-1.456,-0.755,-0.676,-1.261,1.695,-0.983,-1.195,-2.734,-1.572,-1.157,-2.558],[-0.2,-0.2,-0.111,-0.087,-0.335,-0.209,1.188,-0.254,-0.297,-0.548,-0.436,-0.181,-0.156,-0.041,-0.087,-0.125,-0.273,2.225,-0.254,-0.205,-0.264,-0.084,-0.181,-0.406,-0.041,-0.111,-0.186,-0.178,0.768,-0.357,-0.297,-0.133,-0.078,-0.294,-0.265,-0.041,-0.081,-0.153,-0.495,0.513,-0.264,-0.218,-0.133,-0.071,-0.115,-0.081,-0.046,-0.071,-0.138,-0.491,1.616,-0.249,-0.473,-0.392,-0.402,-0.18,-0.079,-0.182,-0.114,-0.072,-0.293,4.272,-0.223,-0.315,-0.08,-0.057,-0.114,-0.069,-0.139,-0.111,-0.167,0.535,1.552,-0.249,-0.201,-0.08,-0.123,-0.135,-0.222,-0.143,-0.157,-0.113,-0.18,3.624,-0.223,-0.191,-0.126,-0.067,-0.086,-0.058,-0.139,-0.101,-0.131,-0.188,1.141,-0.236,-0.195,-0.08,-0.067,-0.135,-0.056,-0.267,-0.287,-0.052,-0.249,3.171,-0.113,-0.201,-0.262,-0.269,-0.135,-0.055,-0.242,-0.567,-0.075,0.323,0.714,-0.113,-0.214,-0.049,-0.048,-0.071,-0.269,-0.175,-0.066,-0.065,0.001,0.619,-0.113,-0.175,-0.049,-0.065,-0.135,-0.034,-0.118,-0.093,-0.081,0.767,0.851,-0.222,-0.175,-0.209,-0.072,-0.047,-0.07,-0.107,-0.291,-0.594,1.562,0.886,-0.136,-0.175,-0.152,-0.084,-0.158,-0.052,-0.207,-0.116,-0.061,1.298,0.436,-0.252,-0.131,-0.152,-0.048,-0.075,-0.05,-0.444,-0.092,-0.061,-0.546,0.851,-0.108,-0.131,-0.049,-0.277,-0.265,-0.065,-0.058,-0.069,-0.061,0.836,0.714,-0.105,-0.156,-0.18,-0.445,-0.141,-0.054,-0.093,-0.068,-0.374,-0.445,0.851,-0.285,-0.141,-0.152,-0.216,-0.055,-0.22,-0.105,-0.253,0.843,-0.178,1.055,-0.213,-0.01,-0.18,-0.217,-0.034,-0.075,-0.07,-0.221,-0.082,-0.223,1.447,-0.273,-0.194,-0.18,-0.27,-0.034,-0.031,-0.096,-0.333,-0.181,-0.301,2.498,-0.276,-0.107,-0.209,-0.231,-0.327,-0.035,-0.092,-0.005,-0.256,-0.094,0.982,-0.173,-0.12,-0.06,-0.049,-0.176,-0.057,-0.161,-0.221,-0.052,0.022,1.631,-0.159,-0.119,-0.258,-0.03,-0.032,-0.029,-0.243,-0.064,0.075,-0.177,1.396,-0.173,-0.092,-0.136,-0.049,-0.1,-0.041,-0.019,0.075,-0.191,-0.081,0.79,-0.124,-0.125,-0.25,-0.038,-0.052,-0.035,-0.082,-0.188,0.148,-0.138,0.535,-0.134,-0.066,-0.06,-0.198,0.167,-0.056,-0.064,-0.077,-0.091,0.099,0.763,0.113,0.066,-0.129,-0.212,-0.061,-0.043,-0.086,-0.143,-0.077,-0.231,0.736,-0.055,-0.076,-0.353,-0.042,0.686,-0.072,-0.08,-0.119,-0.087,-0.045,1.124,-0.099,-0.006,-0.022,-0.067,-0.015,-0.018,-0.093,-0.178,-0.054,-0.136,0.901,-0.106,-0.161,-0.094,-0.121,-0.281,0.021,0.171,0.07,-0.061,-0.03,-0.324,0.645,0.09,-0.339,-0.859,0.68,1.707,-0.273],[-0.217,-0.211,-0.121,-0.071,-0.344,-0.067,-0.133,1.514,-0.115,-0.31,-0.46,-0.177,-0.163,-0.04,-0.071,-0.096,-0.081,-0.214,1.514,-0.117,-0.152,-0.105,-0.177,-0.414,-0.04,-0.093,-0.07,-0.08,-0.081,2.202,-0.115,-0.108,-0.097,-0.28,-0.295,-0.04,-0.066,-0.156,-0.159,-0.06,1.472,-0.117,-0.108,-0.089,-0.11,-0.065,-0.044,-0.059,-0.165,-0.218,-0.127,1.418,-0.171,-0.177,-0.072,-0.167,-0.063,-0.218,-0.094,-0.068,-0.179,-0.37,1.207,-0.145,-0.101,-0.073,-0.11,-0.054,-0.141,-0.091,-0.135,-0.242,-0.348,1.418,-0.115,-0.101,-0.11,-0.15,-0.241,-0.13,-0.167,-0.093,-0.082,0.074,1.207,-0.1,-0.086,-0.084,-0.082,-0.045,-0.141,-0.106,-0.076,-0.098,-0.257,1.321,-0.111,-0.101,-0.084,-0.129,-0.046,-0.249,-0.237,-0.035,-0.702,-0.246,0.939,-0.115,-0.145,-0.337,-0.129,-0.045,-0.232,-0.691,-0.077,-0.181,-0.086,0.939,-0.025,-0.068,-0.062,-0.065,-0.302,-0.186,-0.067,-0.054,-0.471,-0.072,0.939,-0.105,-0.068,-0.082,-0.129,-0.029,-0.101,-0.103,-0.081,-0.205,-0.079,1.16,-0.105,-0.08,-0.119,-0.04,-0.057,-0.097,-0.303,-0.442,-0.31,-0.086,0.894,-0.105,-0.195,-0.142,-0.168,-0.043,-0.214,-0.096,-0.061,-0.169,-0.054,0.841,-0.074,-0.195,-0.06,-0.07,-0.043,-0.46,-0.102,-0.061,-0.289,-0.079,0.85,-0.074,-0.068,-0.483,-0.273,-0.055,-0.045,-0.069,-0.061,-0.113,-0.086,0.832,-0.087,-0.078,-0.166,-0.137,-0.042,-0.08,-0.069,-0.253,-0.25,-0.079,0.81,-0.08,-0.195,-0.166,-0.045,-0.192,-0.108,-0.25,-0.429,-0.089,-0.079,1.244,-0.139,-0.078,-0.137,-0.027,-0.055,-0.07,-0.161,-0.087,-0.104,-0.143,1.418,-0.106,-0.078,-0.172,-0.027,-0.026,-0.081,-0.315,-0.142,-0.297,-0.159,1.368,-0.06,-0.08,-0.148,-0.288,-0.027,-0.079,-0.73,-0.318,-0.026,-0.114,1.242,-0.066,-0.063,-0.091,-0.166,-0.044,-0.168,-0.195,-0.049,-0.03,-0.219,1.143,-0.066,-0.085,-0.037,-0.026,-0.023,-0.196,-0.066,-0.398,-0.087,-0.107,1.242,-0.044,0.011,-0.091,-0.106,-0.04,-0.018,-0.143,-0.191,-0.037,-0.088,0.615,-0.119,-0.148,-0.047,-0.05,-0.032,-0.098,-0.063,-0.112,-0.311,-0.06,0.604,-0.072,-0.049,-0.204,-0.323,-0.037,-0.058,-0.079,-0.054,-0.089,-0.069,0.579,-0.029,-0.069,-0.201,-0.058,-0.04,-0.101,-0.1,-0.061,0.036,-0.072,0.333,-0.053,-0.371,-0.046,-0.245,-0.043,-0.073,-0.088,-0.033,-0.028,-0.072,0.466,-0.068,-0.03,-0.055,-0.012,-0.016,-0.097,-0.18,-0.034,-0.133,-0.189,0.545,-0.23,-0.036,-0.152,-0.243,0.036,-1.071,-1.32,-0.095,-0.063,-0.26,0.058,0.411,0.37,0.034,-0.196,0.689,-0.694],[-0.151,-0.212,-0.118,-0.125,-0.35,-0.038,-0.118,-0.156,1.498,-0.281,-0.4,-0.118,-0.155,-0.046,-0.125,-0.1,-0.042,-0.194,-0.156,1.366,-0.116,-0.09,-0.118,-0.368,-0.046,-0.148,-0.165,-0.047,-0.077,-0.219,1.498,-0.071,-0.084,-0.188,-0.288,-0.046,-0.113,-0.133,-0.091,-0.055,-0.17,1.368,-0.071,-0.077,-0.079,-0.099,-0.049,-0.093,-0.153,-0.155,-0.118,-0.146,2.26,-0.155,-0.366,-0.111,-0.097,-0.201,-0.152,-0.055,-0.134,-0.285,-0.125,1.387,-0.067,-0.064,-0.079,-0.081,-0.144,-0.119,-0.129,-0.157,-0.256,-0.146,1.296,-0.067,-0.116,-0.106,-0.21,-0.151,-0.211,-0.142,-0.05,-0.476,-0.125,1.158,-0.059,-0.07,-0.057,-0.069,-0.144,-0.168,-0.062,-0.07,-0.239,-0.132,1.253,-0.067,-0.07,-0.082,-0.069,-0.263,-0.264,-0.035,-0.69,1.227,-0.095,1.296,-0.124,-0.312,-0.082,-0.07,-0.24,1.273,-0.06,-0.129,-0.074,-0.095,1.376,-0.044,-0.055,-0.05,-0.299,-0.169,-0.096,-0.043,-0.312,-0.056,-0.095,1.148,-0.044,-0.068,-0.082,-0.044,-0.125,-0.172,-0.087,-0.205,-0.065,-0.121,1.146,-0.07,-0.081,-0.031,-0.09,-0.117,-0.389,-0.554,-0.3,-0.072,-0.118,1.146,-0.117,-0.103,-0.119,-0.068,-0.2,-0.066,-0.048,-0.265,-0.053,-0.167,0.842,-0.117,-0.053,-0.048,-0.066,-0.43,-0.165,-0.048,-0.299,-0.065,-0.083,0.842,-0.044,-0.417,-0.286,-0.087,-0.059,-0.094,-0.048,-0.384,-0.074,-0.084,0.989,-0.07,-0.102,-0.111,-0.066,-0.097,-0.103,-0.196,0.001,-0.065,-0.187,0.916,-0.117,-0.146,-0.035,-0.229,-0.099,1.215,-0.413,-0.049,-0.082,-0.127,1.213,-0.07,-0.118,-0.022,-0.083,-0.079,-0.198,-0.069,-0.064,0.986,-0.135,1.2,-0.07,-0.149,-0.022,-0.04,-0.098,0.297,-0.147,-0.187,-0.273,-0.184,0.662,-0.07,-0.129,-0.258,-0.041,-0.095,-0.616,-0.283,-0.018,-0.09,-0.115,0.737,-0.043,-0.056,-0.133,-0.068,-0.159,-0.267,-0.04,-0.017,-0.182,-0.104,0.733,-0.074,-0.03,-0.02,-0.037,-0.208,-0.09,-0.336,-0.047,-0.241,-0.115,0.532,-0.069,-0.056,-0.12,-0.037,-0.021,-0.139,-0.187,-0.023,-0.082,-0.083,0.226,-0.136,-0.041,-0.036,-0.04,-0.091,-0.109,-0.09,-0.328,-0.053,-0.091,0.06,-0.032,-0.182,-0.236,-0.059,-0.068,-0.101,-0.071,-0.077,-0.094,-0.104,0.168,-0.063,-0.172,-0.037,-0.038,-0.093,-0.119,-0.079,0.067,0.43,-0.05,0.247,-0.241,-0.041,-0.179,-0.07,-0.079,-0.121,-0.077,-0.018,-0.123,0.2,0.122,-0.02,-0.061,-0.01,-0.026,-0.09,-0.217,-0.042,-0.084,-0.203,-0.074,0.885,-0.032,-0.141,0.886,0.784,0.674,0.781,0.086,0.112,-0.024,-0.304,0.431,0.629,0.778,0.658,1.13,0.775],[-0.234,-0.252,-0.114,-0.072,-0.319,-0.141,-0.153,-0.138,-0.119,4.102,-0.445,-0.179,-0.17,-0.042,-0.072,-0.145,-0.135,-0.28,-0.138,-0.104,1.609,-0.092,-0.179,-0.48,-0.042,-0.096,-0.16,-0.134,-0.088,-0.212,-0.119,1.137,-0.086,-0.287,-0.287,-0.042,-0.067,-0.113,-0.235,-0.074,-0.145,-0.104,1.137,-0.08,-0.115,-0.108,-0.045,-0.06,-0.145,-0.434,-0.202,-0.13,-0.184,2.132,-0.348,-0.171,-0.103,-0.183,-0.107,-0.06,0.211,-0.4,-0.113,-0.164,1.182,-0.066,-0.115,-0.094,-0.145,-0.164,-0.145,-0.26,-0.286,-0.13,-0.097,1.182,-0.123,-0.164,0.791,-0.154,0.836,-0.102,-0.134,-0.441,-0.113,-0.089,1.17,-0.071,-0.082,-0.072,-0.145,-0.139,-0.078,-0.278,1.239,-0.122,-0.094,1.182,-0.071,-0.13,-0.071,-0.264,-0.229,-0.041,1.926,0.306,-0.094,-0.097,1.414,-0.301,-0.13,-0.074,-0.241,-0.726,-0.067,-0.265,-0.114,-0.094,-0.116,0.633,-0.056,-0.075,-0.304,-0.159,-0.08,-0.047,-0.46,-0.083,-0.094,-0.092,0.633,-0.07,-0.13,-0.046,-0.124,-0.132,-0.07,-0.19,-0.14,-0.109,-0.092,1.021,-0.087,-0.044,-0.093,-0.114,-0.256,-0.494,-0.355,-0.141,-0.117,-0.092,1.773,-0.113,-0.182,-0.073,-0.222,-0.083,-0.054,-0.283,-0.073,-0.185,-0.064,1.773,-0.054,-0.068,-0.067,-0.454,-0.13,-0.054,-0.386,-0.14,-0.087,-0.064,0.633,-0.056,-0.268,-0.087,-0.056,-0.084,-0.054,-0.206,-0.114,-0.085,-0.075,0.835,-0.124,-0.133,-0.066,-0.091,-0.082,-0.351,0.038,-0.14,-0.209,-0.068,1.773,-0.174,-0.048,-0.245,-0.12,-0.218,-0.456,-0.188,-0.11,-0.118,-0.115,0.835,-0.148,-0.029,-0.097,-0.079,-0.263,-0.075,-0.148,0.631,-0.142,-0.091,0.835,-0.185,-0.029,-0.04,-0.094,-0.319,0.126,-0.239,-0.253,-0.172,-0.051,1.021,-0.159,-0.294,-0.046,-0.09,-0.729,-0.264,-0.033,-0.082,-0.13,-0.056,0.862,-0.062,-0.196,-0.074,-0.162,-0.234,-0.044,-0.026,-0.17,-0.122,-0.056,1.146,-0.032,-0.027,-0.037,-0.212,-0.078,-0.071,-0.188,-0.178,-0.13,-0.042,1.305,-0.062,-0.108,0.206,-0.019,0.127,-0.173,-0.06,-0.093,-0.077,-0.099,1.813,-0.042,-0.053,-0.041,-0.082,-0.143,-0.088,0.758,-0.069,-0.086,0.566,0.511,-0.204,-0.02,-0.068,-0.069,0.344,-0.093,-0.139,-0.071,-0.094,-0.021,0.627,-0.199,-0.058,0.197,-0.086,0.029,-0.063,-0.189,0.274,-0.05,-0.05,0.554,-0.044,0.062,-0.081,-0.081,-0.068,-0.075,-0.054,-0.114,-0.066,-0.068,0.285,-0.066,-0.013,-0.024,-0.1,0.28,-0.043,-0.107,-0.02,-0.065,-0.215,0.459,-0.135,-0.212,0.008,0.02,-0.145,0.319,0.218,1.253,-1.118,-0.173,-0.117,-0.137,-0.818,-0.239,-0.341],[-0.183,-0.196,-0.11,-0.06,-0.355,-0.152,-0.079,-0.214,-0.11,-0.318,2.894,-0.14,-0.157,-0.044,-0.06,-0.169,-0.112,-0.146,-0.214,-0.124,-0.115,1.127,-0.14,-0.421,-0.044,-0.078,-0.245,-0.053,-0.053,-0.298,-0.11,-0.088,1.014,-0.233,-0.254,-0.044,-0.055,-0.116,-0.209,-0.033,-0.221,-0.13,-0.088,0.88,-0.091,-0.096,-0.049,-0.05,0.188,-0.253,-0.081,-0.196,-0.165,-0.195,2.43,-0.136,-0.093,-0.179,-0.103,-0.105,0.243,-0.32,-0.16,-0.139,-0.111,0.725,-0.091,-0.082,-0.15,-0.095,-0.171,-0.273,-0.302,-0.196,-0.132,-0.111,0.933,-0.131,-0.212,-0.177,-0.205,-0.155,-0.064,0.122,-0.16,-0.113,-0.107,0.982,-0.067,-0.066,-0.15,-0.1,-0.132,-0.204,-0.167,-0.18,-0.128,-0.111,0.982,-0.101,-0.066,-0.288,-0.163,-0.059,-0.007,-0.498,-0.127,-0.132,-0.15,3.056,-0.101,-0.067,-0.258,-0.756,-0.124,-0.204,-0.044,-0.127,-0.154,-0.051,0.615,-0.059,-0.28,-0.183,-0.062,-0.051,-0.419,-0.039,-0.127,-0.12,-0.051,0.954,-0.101,-0.042,-0.152,-0.096,-0.143,-0.202,-0.049,-0.153,-0.119,-0.062,0.996,-0.037,-0.084,-0.131,-0.064,-0.933,-0.369,-0.051,0.32,-0.119,-0.128,1.301,-0.148,-0.064,-0.206,-0.081,-0.098,-0.207,-0.028,0.717,-0.086,-0.128,0.587,-0.057,-0.061,-0.324,-0.095,-0.098,0.301,-0.049,-0.114,-0.086,-0.051,1.627,-0.09,-0.078,-0.074,-0.063,-0.098,1.393,-0.044,-0.107,-0.103,-0.053,0.698,-0.108,-0.061,-0.104,-0.063,-0.284,0.793,-0.049,0.857,-0.092,-0.128,1.712,-0.043,-0.265,-0.105,-0.251,-0.767,-0.063,-0.049,-0.173,-0.173,-0.053,1.43,-0.026,-0.093,0.243,-0.147,0.298,0.519,-0.392,-0.174,-0.127,-0.053,1.714,-0.026,-0.037,-0.111,-0.29,-0.248,-0.195,-0.286,0.129,-0.072,-0.062,1.477,-0.423,-0.04,-0.103,-0.626,-0.238,-0.025,-0.101,-0.158,-0.08,-0.085,0.732,-0.19,-0.065,0.047,0.162,-0.08,-0.024,-0.123,-0.14,-0.079,-0.073,0.419,-0.024,-0.034,-0.235,-0.06,-0.283,-0.061,-0.056,-0.158,-0.047,-0.144,0.732,-0.088,-0.039,-0.02,-0.144,-0.195,-0.029,-0.08,0.058,-0.108,-0.157,0.507,-0.042,0.142,-0.081,-0.118,-0.124,-0.052,-0.035,0.038,-0.053,-0.039,1.243,-0.259,-0.075,-0.08,-0.102,-0.119,-0.06,0,-0.152,-0.035,-0.087,1.724,-0.046,-0.044,-0.083,0.065,-0.095,-0.137,-0.181,-0.007,-0.075,-0.29,0.456,-0.171,-0.101,-0.09,-0.046,-0.116,-0.019,-0.129,-0.098,0.33,-0.023,0.428,-0.012,-0.022,-0.093,0.032,-0.074,-0.088,-0.237,-0.095,-0.21,-0.028,1.375,1.632,0.186,1.006,1.376,0.013,0.048,-0.1,-0.219,0.785,1.719,0.882,-0.481,-0.207,-0.165]],"bias":[-0.074,-0.076,-0.07,0.075,0.087,0.203,-0.017,0.056,-0.09,-0.067,-0.027],"meta":{"trainedAt":"2026-11-24T19:36:35.748Z","docCount":264,"cvAccuracy":0.92,"macroF1":0.901}};
// @ML_MODEL_END
const ML_ALLOW_CODES = new Set([
  "645", "111", "942", "2227", "s32", "s34", "gst", "hst", "tps", "tvh",
  "qst", "pst", "pbn", "soa", "lpo", "ari", "po", "io", "gl", "uic",
  "dnd", "mdn", "gc", "cf", "fc",
]);
const ML_STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "are", "was", "were",
  "will", "have", "has", "not", "but", "all", "any", "can", "our", "your",
  "les", "des", "une", "pour", "avec", "dans", "par", "sur", "que", "qui",
  "est", "sont", "aux", "vous", "votre", "notre",
]);
function tokenizeMlText(rawText: string): string[] {
  const cleaned = (rawText || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/g, " ")
    .replace(/https?:\/\/\S+|www\.\S+/g, " ")
    .replace(/\$[\d,.]+/g, " ")
    .replace(/\bsec(?:tion|\.)?\s*32\b/g, " s32 ")
    .replace(/\bsec(?:tion|\.)?\s*34\b/g, " s34 ")
    .replace(/\b\d{5,}[-/\s]?\d*\b/g, " ");
  const rawTokens = cleaned.match(/[a-z0-9]+/g) || [];
  const uni: string[] = [];
  for (const tok of rawTokens) {
    if (ML_ALLOW_CODES.has(tok)) {
      uni.push(tok);
      continue;
    }
    if (/^[a-z]{3,22}$/.test(tok) && !ML_STOP_WORDS.has(tok)) {
      uni.push(tok);
    }
  }
  const out = [...uni];
  for (let i = 0; i + 1 < uni.length; i++) {
    out.push(`${uni[i]}_${uni[i + 1]}`);
  }
  for (const w of uni) {
    if (w.length >= 5 && /^[a-z]+$/.test(w)) {
      for (let i = 0; i + 4 <= w.length; i++) {
        out.push(`c:${w.slice(i, i + 4)}`);
      }
    }
  }
  return out;
}
function extractMlStructFeatures(graph: LayoutGraph): number[] {
  const nPages = Math.max(1, graph.pages.length);
  const p0 = graph.pages[0];
  const aspectRatio = p0 && p0.height > 0 ? p0.width / p0.height : 612 / 792;
  const full = graph.fullText || "";
  const compactChars = full.replace(/\s+/g, "").length;
  let fieldCount = 0;
  let hasSig = 0;
  let imgPages = 0;
  for (const p of graph.pages) {
    if (p.hasRaster || p.imageCount > 0) imgPages++;
    for (const f of p.fields) {
      if (f.type === "signature") hasSig = 1;
      else if ((f.value || "").trim()) fieldCount++;
    }
  }
  const moneyMatches = (full.match(/\$?\d{1,3}(?:,\d{3})*\.\d{2}\b/g) || []).length;
  const dateMatches = findDates(full).length;
  const hasTableHeader =
    /\b(?:qty|quantity|description|unit\s+price|extended|montant|quantit[eé]|prix\s+unitaire|gross\s+amount|billed\s+amount)\b/i.test(
      full,
    )
      ? 1
      : 0;
  const hasTaxLine = TAX_RE.test(full) ? 1 : 0;
  const hasFuelUnits =
    /\b(?:litres?|liters?|pump|pompe|unleaded|diesel|gas\s+bar|fuel)\b|\d\.\d{3}\s*\/?\s*l\b/i.test(
      full,
    )
      ? 1
      : 0;
  const hasOrderOrQuoteWord =
    /\b(?:purchase\s+order|bon\s+de\s+commande|standing\s+offer|call[- ]?up|invoice|facture|quotation|quote|soumission|devis)\b/i.test(
      full,
    )
      ? 1
      : 0;
  return [
    Math.log(nPages),
    aspectRatio,
    Math.log(1 + compactChars),
    Math.log(1 + graph.lines.length),
    fieldCount > 0 ? 1 : 0,
    Math.log(1 + fieldCount),
    hasSig,
    imgPages / nPages,
    moneyMatches / nPages,
    dateMatches / nPages,
    hasTableHeader,
    hasTaxLine,
    hasFuelUnits,
    hasOrderOrQuoteWord,
  ];
}
function predictDocumentMl(
  graph: LayoutGraph,
): { kind: string; prob: number; probs: Record<string, number>; modelVersion: string } | null {
  const m = ML_DOC_MODEL;
  if (!m || m.classes.length === 0 || m.vocab.length === 0) return null;
  const vocabIdx = new Map<string, number>();
  for (let i = 0; i < m.vocab.length; i++) vocabIdx.set(m.vocab[i], i);
  const vLen = m.vocab.length;
  const sLen = m.structMean.length;
  const vec = new Float64Array(vLen + sLen);
  const toks = tokenizeMlText(graph.fullText || "");
  const tf = new Map<number, number>();
  for (const t of toks) {
    const idx = vocabIdx.get(t);
    if (idx !== undefined) tf.set(idx, (tf.get(idx) || 0) + 1);
  }
  let normSq = 0;
  for (const [idx, cnt] of Array.from(tf.entries())) {
    const mult = m.vocab[idx].startsWith("c:") ? 0.45 : 1.0;
    const w = (1 + Math.log(cnt)) * m.idf[idx] * mult;
    vec[idx] = w;
    normSq += w * w;
  }
  if (normSq > 0) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (const idx of Array.from(tf.keys())) vec[idx] *= invNorm;
  }
  const struct = extractMlStructFeatures(graph);
  let structNormSq = 0;
  const sVals = new Float64Array(sLen);
  for (let i = 0; i < sLen; i++) {
    const raw = i < struct.length && Number.isFinite(struct[i]) ? struct[i] : 0;
    const z = (raw - m.structMean[i]) / (m.structStd[i] || 1);
    const clipped = Math.max(-3, Math.min(3, z));
    sVals[i] = clipped;
    structNormSq += clipped * clipped;
  }
  const sInv = structNormSq > 0 ? m.structScale / Math.sqrt(structNormSq) : 0;
  for (let i = 0; i < sLen; i++) {
    vec[vLen + i] = sVals[i] * sInv;
  }
  const logits: number[] = [];
  let maxLogit = -Infinity;
  for (let c = 0; c < m.classes.length; c++) {
    let s = m.bias[c] || 0;
    const wc = m.weights[c];
    for (let f = 0; f < vec.length; f++) {
      if (vec[f] !== 0) s += wc[f] * vec[f];
    }
    logits.push(s);
    if (s > maxLogit) maxLogit = s;
  }
  const exps = logits.map((v) => Math.exp(v - maxLogit));
  let sum = 0;
  for (const e of exps) sum += e;
  let bestIdx = 0;
  const probs: Record<string, number> = {};
  for (let c = 0; c < m.classes.length; c++) {
    const p = exps[c] / (sum || 1);
    probs[m.classes[c]] = Math.round(p * 1000) / 1000;
    if (p > exps[bestIdx] / (sum || 1)) bestIdx = c;
  }
  return {
    kind: m.classes[bestIdx],
    prob: probs[m.classes[bestIdx]],
    probs,
    modelVersion: m.version,
  };
}
// =============================================================================
// MILESTONE 2: Embedded 2D-Spatial ML Candidate Field Ranker (zero PII/vocab)
// =============================================================================
interface MlFieldRankerHead {
  featureNames: string[];
  mean: number[];
  std: number[];
  weights: number[];
  bias: number;
}
interface CompactMlFieldRankerModel {
  version: string;
  vendor: MlFieldRankerHead;
  total: MlFieldRankerHead;
  tax: MlFieldRankerHead;
  docNo: MlFieldRankerHead;
  docDate: MlFieldRankerHead;
  meta?: {
    trainedAt: string;
    docCount: number;
    top1Acc: Record<string, number>;
  };
}
// @ML_FIELD_RANKER_START
const ML_FIELD_RANKER: CompactMlFieldRankerModel | null = {"version":"ml-fields-v1.0-n125-r101","vendor":{"featureNames":["yNorm","isTopBand","isFooterBand","xLeftNorm","fontSizeRatio","hasCorpSuffix","hasExplicitVendorLabel","aboveAddressOrPhone","isGovMasthead","isBuyerOrBillTo","isDocTitleOrFieldLabel","isPersonNameShape","isAllCapsShort","wordCountNorm","digitRatio","isUnderBuyerHeader","isUnderVendorHeader","isGovForm"],"mean":[0.405,0.357,0.282,0.382,0.984,0.055,0.036,0.13,0.019,0.033,0.292,0.063,0.126,0.332,0.081,0.065,0.021,0.427],"std":[0.268,0.479,0.45,0.283,0.239,0.229,0.187,0.337,0.136,0.179,0.454,0.243,0.332,0.245,0.19,0.246,0.145,0.495],"weights":[-3.142,-0.91,0.849,-0.087,0.197,0.705,0.342,1.492,-0.974,-1.496,-2.151,0.918,0.601,1.148,-0.264,-1.511,1.765,-0.042],"bias":-0.357},"total":{"featureNames":["yNorm","isLastPage","xRightNorm","fontSizeRatio","hasStrongTotal","hasGenericTotal","hasTotalInclTax","hasSubLabel","hasTaxOnly","hasLineItemContext","hasAuxLabel","matchesSubPlusTax","matchesItemsOrSub","isMaxOnPage","taxRatioInRange","labelIsAbove"],"mean":[0.501,0.512,0.705,1.004,0.053,0.109,0,0.14,0.108,0.276,0.011,0.043,0.209,0.189,0.184,0.039],"std":[0.18,0.5,0.257,0.197,0.225,0.312,1,0.347,0.31,0.447,0.105,0.203,0.407,0.391,0.388,0.193],"weights":[0.605,-1.481,2.165,0.775,0.858,1.321,0,1.178,-0.359,-1.271,-0.141,-0.06,-0.072,1.636,-0.702,1.261],"bias":-1.386},"tax":{"featureNames":["yNorm","isLastPage","xRightNorm","fontSizeRatio","hasStrongTotal","hasGenericTotal","hasTotalInclTax","hasSubLabel","hasTaxOnly","hasLineItemContext","hasAuxLabel","matchesSubPlusTax","matchesItemsOrSub","isMaxOnPage","taxRatioInRange","labelIsAbove"],"mean":[0.525,0.748,0.73,1.028,0.101,0.125,0,0.179,0.133,0.288,0.015,0.084,0.31,0.191,0.26,0.011],"std":[0.182,0.434,0.22,0.131,0.301,0.331,1,0.384,0.339,0.453,0.121,0.278,0.463,0.393,0.439,0.105],"weights":[-0.432,-1.605,1.725,0.679,0.13,-1.411,0,-0.965,2.433,-2.719,-0.09,-0.258,-1.5,-1.495,0.276,-0.379],"bias":-1.553},"docNo":{"featureNames":["yNorm","xRightNorm","hasPrimaryLeft","hasPrimaryAbove","hasPoOrAcct","isTaxOrPhone","isFormNo","hasAlphaPrefix","hasHyphenOrUnder","isPure4to8Digits","isStandaloneCode","isStarredCode","isDateNearby","isQuoteOrInvDoc"],"mean":[0.269,0.475,0.081,0.065,0.144,0.102,0,0.222,0.174,0.678,0.336,0.002,0.068,0.902],"std":[0.13,0.281,0.272,0.247,0.351,0.303,1,0.416,0.379,0.467,0.472,0.047,0.251,0.297],"weights":[-1.861,0.926,2.6,0.965,-0.992,-0.673,0,1.015,0.762,-0.387,1.87,0.554,-1.164,0.125],"bias":0.926},"docDate":{"featureNames":["yNorm","isTopHeader","hasPrimaryLeft","hasPrimaryAbove","hasExpiry","hasEvent","hasFormEdition","yearRecent","isInTableRow","isFirstHeader","isSure","xRightNorm"],"mean":[0.281,0.714,0.079,0.133,0.108,0.079,0.005,0.985,0.103,0.443,0.911,0.659],"std":[0.199,0.452,0.269,0.34,0.311,0.269,0.07,0.121,0.305,0.497,0.284,0.253],"weights":[-0.615,-0.384,0.217,-0.155,-1.262,0.045,0.207,-0.082,-0.81,2.386,0.586,0.314],"bias":-3.848},"meta":{"trainedAt":"2026-11-24T19:36:40.691Z","docCount":125,"top1Acc":{"vendor":0.866,"total":0.938,"tax":0.825,"docNo":0.947,"docDate":0.968}}};
// @ML_FIELD_RANKER_END
interface SpatialSegment {
  page: number;
  lineIndex: number;
  y: number;
  x0: number;
  x1: number;
  fontSize: number;
  text: string;
}
interface FieldCandidate<T> {
  value: T;
  label: string;
  page: number;
  y: number;
  features: number[];
}
function normKernedLabel(s: string): string {
  return (s || "")
    .replace(/\bsubt\s*ot\s*al\b/gi, "subtotal")
    .replace(/\bda\s*te\b/gi, "date")
    .replace(/\bto\s*tal\b/gi, "total")
    .replace(/\bin\s*voi\s*ce\b/gi, "invoice")
    .replace(/\s+/g, " ")
    .trim();
}
function splitLineSegments(line: TextLine): SpatialSegment[] {
  const out: SpatialSegment[] = [];
  const pushSplitSpaces = (
    text: string,
    x0: number,
    x1: number,
    fontSize: number,
  ): void => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const parts = trimmed.split(/\s{2,}/);
    if (parts.length <= 1) {
      out.push({
        page: line.page,
        lineIndex: line.lineIndex,
        y: line.y,
        x0,
        x1: Math.max(x0 + 8, x1),
        fontSize,
        text: trimmed,
      });
      return;
    }
    const spanW = Math.max(10, x1 - x0);
    const totalLen = Math.max(1, trimmed.length);
    let cursor = 0;
    for (const p of parts) {
      const clean = p.trim();
      if (!clean) continue;
      const idx = trimmed.indexOf(clean, cursor);
      const start = idx >= 0 ? idx : cursor;
      const end = start + clean.length;
      cursor = end;
      const sx0 = x0 + (start / totalLen) * spanW;
      const sx1 = x0 + (end / totalLen) * spanW;
      out.push({
        page: line.page,
        lineIndex: line.lineIndex,
        y: line.y,
        x0: sx0,
        x1: Math.max(sx0 + 6, sx1),
        fontSize,
        text: clean,
      });
    }
  };
  if (line.spans && line.spans.length > 0) {
    const sorted = [...line.spans].sort((a, b) => a.x - b.x);
    const gapThr = Math.max(18, line.fontSize * 1.9);
    let curText = "";
    let curX0 = 0;
    let curX1 = 0;
    let curFs = line.fontSize;
    for (const sp of sorted) {
      const st = sp.text;
      if (!st.trim()) continue;
      const spX0 = sp.x;
      const spX1 = sp.x + Math.max(sp.w, st.length * sp.fontSize * 0.45);
      if (!curText) {
        curText = st;
        curX0 = spX0;
        curX1 = spX1;
        curFs = sp.fontSize || line.fontSize;
      } else if (spX0 - curX1 > gapThr) {
        pushSplitSpaces(curText, curX0, curX1, curFs);
        curText = st;
        curX0 = spX0;
        curX1 = spX1;
        curFs = sp.fontSize || line.fontSize;
      } else {
        const needSp =
          spX0 - curX1 > Math.max(1.8, curFs * 0.18) &&
          !curText.endsWith(" ") &&
          !st.startsWith(" ");
        curText += (needSp ? " " : "") + st;
        curX1 = Math.max(curX1, spX1);
        curFs = Math.max(curFs, sp.fontSize || line.fontSize);
      }
    }
    if (curText) pushSplitSpaces(curText, curX0, curX1, curFs);
  } else {
    pushSplitSpaces(line.text, line.x0 || 0, line.x1 || 560, line.fontSize || 10);
  }
  return out;
}
function buildPageSegments(graph: LayoutGraph): Map<number, SpatialSegment[]> {
  const byPage = new Map<number, SpatialSegment[]>();
  for (const l of graph.lines) {
    let arr = byPage.get(l.page);
    if (!arr) {
      arr = [];
      byPage.set(l.page, arr);
    }
    for (const seg of splitLineSegments(l)) arr.push(seg);
  }
  return byPage;
}
function findColumnHeaderAbove(
  pageSegs: SpatialSegment[],
  x0: number,
  x1: number,
  y: number,
  maxDy = 46,
  skipMoneyOnly = true,
): string {
  const midX = (x0 + x1) * 0.5;
  const segW = Math.max(20, x1 - x0);
  let bestText = "";
  let bestScore = Infinity;
  for (const prev of pageSegs) {
    const dy = y - prev.y;
    if (dy < 4 || dy > maxDy) continue;
    const t = normKernedLabel(prev.text);
    if (!t || t.length < 2) continue;
    if (skipMoneyOnly && /^[\s$CADUSD0-9.,%-]+$/i.test(t)) continue;
    if (skipMoneyOnly && /^(?:deposit|dep\.?)\s*#?\s*\d+$/i.test(t)) continue;
    const pMid = (prev.x0 + prev.x1) * 0.5;
    const pW = Math.max(20, prev.x1 - prev.x0);
    const overlap = Math.min(x1, prev.x1) - Math.max(x0, prev.x0);
    const centerDist = Math.abs(pMid - midX);
    if (overlap < -28 && centerDist > Math.max(58, (segW + pW) * 0.6)) continue;
    // Prefer closest vertical line above, then tightest horizontal alignment
    const sc = dy * 1.4 + centerDist * 0.7 - (overlap > 0 ? 18 : 0);
    if (sc < bestScore) {
      bestScore = sc;
      bestText = t;
    }
  }
  return bestText;
}
function findAlignedBelowTexts(
  pageSegs: SpatialSegment[],
  seg: SpatialSegment,
  maxDy = 60,
): string[] {
  const res: SpatialSegment[] = [];
  for (const nxt of pageSegs) {
    const dy = nxt.y - seg.y;
    if (dy < 4 || dy > maxDy) continue;
    const overlap = Math.min(seg.x1, nxt.x1) - Math.max(seg.x0, nxt.x0);
    if (overlap >= -24 || Math.abs(nxt.x0 - seg.x0) <= 36) {
      res.push(nxt);
    }
  }
  res.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  return res.slice(0, 4).map((r) => r.text);
}
function findLeftSameLineText(
  pageSegs: SpatialSegment[],
  seg: SpatialSegment,
): string {
  const lefts = pageSegs
    .filter(
      (s) =>
        s !== seg &&
        Math.abs(s.y - seg.y) <= 4.5 &&
        s.x1 <= seg.x0 + 8 &&
        seg.x0 - s.x1 <= 480,
    )
    .sort((a, b) => a.x0 - b.x0);
  return normKernedLabel(lefts.map((s) => s.text).join(" "));
}
function medianFontSizeOf(graph: LayoutGraph): number {
  const sizes = graph.lines
    .map((l) => l.fontSize)
    .filter((fs) => fs > 0)
    .sort((a, b) => a - b);
  return sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 10;
}
const GOV_MASTHEAD_RE =
  /^(?:government|gouvernement|of\s+canada|du\s+canada|public\s+works|travaux\s+publics|department\s+of\s+national\s+defence|minist[eè]re\s+de\s+la\s+d[eé]fense|canadian\s+armed\s+forces|national\s+defence|d[eé]fense\s+nationale|i[.+*i]\s*of\s*canada)\b|\b(?:of\s*canada\s+du\s*canada|government\s+of\s+canada|gouvernement\s+du\s+canada|public\s+works\s+and\s+government)\b/i;
const VENDOR_TITLE_TRAP_RE =
  /^(?:\*{1,3}\s*authorized|authorized\s+expenses|invoice|facture|tax\s+invoice|commercial\s+invoice|receipt|re[cç]u|sales\s+receipt|quotation|quote|estimate|soumission|devis|purchase\s+order|commande\s+d['’]achat|call[- ]?up|statement|statutory\s+declaration|da\s*te|date|name|address|adresse|bill\s*to|ship\s*to|sold\s*to|send\s+\d+|attention|attn|timesheet|expense\s+register|account\s+manager|sales\s+rep|event\s+name|event\s+quote|event\s+location|type\s+of\s+function|nmso\b|to\s*:\s*-?\s*[aà]|originator|standing\s+offer|order\s+no|financial\s+codes|page\s+\d|currency|subtotal|total|gst|hst|qst|pst|thank\s+you|please\s+supply|issued\s+by|important|item\s+no|are\s+required|is\s+required|only\s+goods|the\s+contractor|this\s+number)\b/i;
const BUYER_EXT_RE =
  /\b(department\s+of\s+national\s+defence|minist[eè]re\s+de\s+la\s+d[eé]fense|32\s*cbg|32\s*gbc|32\s+canadian\s+brigade|7th\s+toronto|moss\s+park|denison\s+armour|yukon\s+l(?:ane|n)|garrison\s+officers['’]?\s+ball|canadian\s+armed\s+forces|forces\s+arm[eé]es|receiver\s+general|pwgsc|pspc|regional\s+payment|dnd\b|caf\b|4\s*cdsg)\b/i;
const ADDRESS_HINT_RE =
  /\b(?:\d{1,5}\s+[a-z0-9.\-]+\s+(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|way|cres|crescent|ct|court|pl|place|pkwy|rue|boul)\b|[A-Z]\d[A-Z]\s*\d[A-Z]\d|tel(?:ephone)?\.?\s*[:#]|phone\s*[:#]|fax\s*[:#]|gst\s*#|hst\s*#|qst\s*#|www\.|@)\b/i;
const VENDOR_HEADER_RE =
  /\b(?:to\s*:\s*-?\s*[aà]|^to\s*-\s*[aà]$|vendor(?:\s+name)?|supplier(?:\s+name)?|fournisseur|offeror|sold\s+by|vendu\s+par|contractor)\b/i;
const BUYER_HEADER_RE =
  /\b(?:bill\s*to|ship\s*to|sold\s*to|consignee|originator|initiateur|attention|attn|facturer\s*[àa]|exp[eé]dier\s*[àa]|destinataire|prepared\s+for|contact|personne-ressource|customer|client|invoicing\s+address|send\s+\d+\s+copies)\b/i;

function cleanVendorCandidate(raw: string): string {
  let s = raw
    .replace(/^(?:vendor|supplier|fournisseur|from|sold\s+by|vendu\s+par|name)\s*[:#]\s*/i, "")
    .trim();
  // Strip trailing dates (e.g. "Jordan Avery Monday, September 28, 2026" or "Alex Rivera 30-Jun-26")
  const ds = findDates(s);
  if (ds.length > 0 && ds[0].s >= 4) {
    s = s
      .slice(0, ds[0].s)
      .replace(/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s*$/i, "")
      .trim();
  }
  s = s.replace(/\s+(?:tel|phone|fax|gst|hst|invoice|quote)\b.*$/i, "").trim();
  return s.replace(/^[:\-–—\s]+|[:\-–—\s]+$/g, "").trim();
}
function extractVendorCandidates(
  graph: LayoutGraph,
  detectedKind: string,
): FieldCandidate<string>[] {
  const p0 = graph.pages[0];
  const pageH = p0?.height || 792;
  const pageW = p0?.width || 612;
  const medFs = medianFontSizeOf(graph);
  const byPage = buildPageSegments(graph);
  const p1Segs = byPage.get(1) || [];
  const isGovForm =
    detectedKind === "gc111" ||
    detectedKind === "cf942" ||
    detectedKind === "dnd645" ||
    detectedKind === "soa" ||
    detectedKind === "contract"
      ? 1
      : 0;

  const seen = new Set<string>();
  const cands: FieldCandidate<string>[] = [];

  for (const seg of p1Segs) {
    const yNorm = Math.max(0, Math.min(1, seg.y / pageH));
    // Consider header/upper-half OR bottom footer letterhead (like Liberty Grand)
    if (yNorm > 0.55 && yNorm < 0.62) continue;

    const rawTrim = seg.text.trim();
    const cleaned = cleanVendorCandidate(rawTrim);
    if (cleaned.length < 3 || cleaned.length > 88) continue;
    // Skip pure addresses, postal codes, phone numbers, pure digits/money, or single generic country/province words
    if (/^\d{1,5}(?:\s*-\s*\d{1,5})?\s+[A-Za-z]/.test(cleaned)) continue;
    if (/^[A-Z]\d[A-Z]\s*\d[A-Z]\d$/i.test(cleaned)) continue;
    if (/^(?:canada|ontario|quebec|alberta|toronto|ottawa|mississauga|vaughan|scarborough|dartmouth|kanata)(?:,\s*(?:on|qc|ab|bc|ns|canada))?$/i.test(cleaned)) continue;
    if (/^\$?[\d,.\s/%-]+$/.test(cleaned)) continue;
    if (/^(?:tel|phone|fax|email|www\.|http|\(\d{3}\)|\d{3}[-\s]\d{3}[-\s]\d{4})/i.test(cleaned)) continue;
    if (/@/.test(cleaned) && !/\s/.test(cleaned)) continue;

    const dedupKey = `${cleaned.toLowerCase()}@${Math.round(seg.y / 12)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const leftLbl = findLeftSameLineText(p1Segs, seg);
    const aboveLbl = findColumnHeaderAbove(p1Segs, seg.x0, seg.x1, seg.y, 44, true);
    const belowLines = findAlignedBelowTexts(p1Segs, seg, 60);
    const belowJoined = belowLines.join(" | ");

    const hasExplicitVendorLabel =
      /^(?:vendor|supplier|fournisseur|sold\s+by|vendu\s+par)\s*[:#]/i.test(rawTrim) ||
      (VENDOR_HEADER_RE.test(leftLbl) && !BUYER_HEADER_RE.test(leftLbl))
        ? 1
        : 0;
    const isUnderVendorHeader =
      VENDOR_HEADER_RE.test(aboveLbl) && !BUYER_HEADER_RE.test(aboveLbl) ? 1 : 0;
    const isUnderBuyerHeader =
      BUYER_HEADER_RE.test(aboveLbl) ||
      BUYER_HEADER_RE.test(leftLbl) ||
      /^(?:bill\s*to|ship\s*to|sold\s*to|attention|attn|event\s+name|account\s+manager|sales\s+rep)\s*[:#]/i.test(rawTrim)
        ? 1
        : 0;
    const isGovMasthead = GOV_MASTHEAD_RE.test(cleaned) ? 1 : 0;
    const isBuyerOrBillTo = BUYER_EXT_RE.test(cleaned) ? 1 : 0;
    const isDocTitleOrFieldLabel =
      VENDOR_TITLE_TRAP_RE.test(normKernedLabel(cleaned)) ||
      /^[a-z]/.test(cleaned) ||
      /:\s*$/.test(rawTrim) ||
      (/^[A-Z]{2,}\s*[:#]\s*\S+/.test(rawTrim) && !hasExplicitVendorLabel)
        ? 1
        : 0;
    const hasCorpSuffix =
      CORP_RE.test(cleaned) ||
      /\b(?:enterprises|complex|entertainment|networks|hospitality|restaurant|motors|electric|mechanical|printing|security|logistics|communications)\b/i.test(
        cleaned,
      )
        ? 1
        : 0;
    const aboveAddressOrPhone = ADDRESS_HINT_RE.test(belowJoined) ? 1 : 0;
    const words = cleaned.split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
    const isPersonNameShape =
      words.length >= 2 &&
      words.length <= 3 &&
      words.every((w) => /^[A-Z][a-z]{1,18}$/.test(w)) &&
      !isDocTitleOrFieldLabel &&
      !isGovMasthead &&
      !isBuyerOrBillTo
        ? 1
        : 0;
    const isAllCapsShort =
      /[A-Z]{3}/.test(cleaned) &&
      cleaned === cleaned.toUpperCase() &&
      words.length >= 2 &&
      words.length <= 6
        ? 1
        : 0;
    const digits = (cleaned.match(/\d/g) || []).length;
    const digitRatio = digits / Math.max(1, cleaned.length);
    const xLeftNorm = Math.max(0, Math.min(1, seg.x0 / pageW));
    const fontSizeRatio = Math.min(3, seg.fontSize / Math.max(6, medFs));

    cands.push({
      value: cleaned.slice(0, 90),
      label: aboveLbl || leftLbl || "",
      page: seg.page,
      y: seg.y,
      features: [
        yNorm,
        yNorm < 0.25 ? 1 : 0,
        yNorm > 0.62 ? 1 : 0,
        xLeftNorm,
        fontSizeRatio,
        hasCorpSuffix,
        hasExplicitVendorLabel,
        aboveAddressOrPhone,
        isGovMasthead,
        isBuyerOrBillTo,
        isDocTitleOrFieldLabel,
        isPersonNameShape,
        isAllCapsShort,
        Math.min(words.length, 8) / 8,
        digitRatio,
        isUnderBuyerHeader,
        isUnderVendorHeader,
        isGovForm,
      ],
    });
  }
  return cands;
}

const STRONG_TOTAL_LBL_RE =
  /\b(?:grand\s+total|invoice\s+total|quote\s+total|total\s+due|balance\s+due|amount\s+due|montant\s+total|total\s+payable|total\s+[àa]\s+payer|total\s+cad|total\s+usd|estimated\s+total(?:\s+cost)?|prix\s+total\s+pr[eé]vu|amount\s*-\s*montant)\b/i;
const TOTAL_INCL_TAX_RE =
  /\b(?:total|montant|estimated\s+total|prix\s+total)\b.*\b(?:incl(?:uding|\.|uded)?|with|avec)\b.*\b(?:gst|hst|tps|tvh|tax)/i;
const TAX_ONLY_LBL_RE =
  /\b(?:hst|gst|pst|qst|tps|tvh|tvq|sales\s*tax|taxe?s?\s*(?:\(\d|@|\d+%)|hst\s+tax|gst\s+tax)\b/i;
const SUBTOTAL_LBL_RE =
  /\b(?:sub\s*-?\s*total|sous\s*-?\s*total|sales\s+subtotal|gross\s+price|net\s+amount|before\s+tax|avant\s+taxes?|merchandise\s+subtotal)\b/i;
const ZERO_OR_AUX_LBL_RE =
  /\b(?:discount|escompte|rabais|ehf|shipping|freight|handling|delivery|unit\s+price|prix\s+unitaire|rate|deposit\s+\d|previous\s+value|subject\s+to)\b/i;

function extractMoneyCandidates(
  graph: LayoutGraph,
  detectedKind: string,
  itemsSum: number,
): FieldCandidate<number>[] {
  const nPages = Math.max(1, graph.pages.length);
  const medFs = medianFontSizeOf(graph);
  const byPage = buildPageSegments(graph);

  // Collect raw money occurrences across all pages (cap to last 3 + first 2 pages for huge docs)
  interface RawMoneyCand {
    val: number;
    page: number;
    y: number;
    yNorm: number;
    xRightNorm: number;
    fontSizeRatio: number;
    sameLabel: string;
    aboveLabel: string;
    fullRowText: string;
    isSyntheticSum: boolean;
  }
  const raw: RawMoneyCand[] = [];
  const pageMax = new Map<number, number>();
  let bestSub = 0;
  let bestTax = 0;
  let grossSum = 0;
  const grossSeenRows = new Set<string>();

  for (const p of graph.pages) {
    if (nPages > 6 && p.page > 2 && p.page < nPages - 2) continue;
    const pageH = p.height || 792;
    const pageW = p.width || 612;
    const segs = byPage.get(p.page) || [];

    for (const seg of segs) {
      const ms = findMoney(seg.text);
      if (ms.length === 0) continue;
      const leftSegText = findLeftSameLineText(segs, seg);
      const rowSegs = segs.filter((s) => Math.abs(s.y - seg.y) <= 4.5);
      const fullRowText = normKernedLabel(rowSegs.map((s) => s.text).join(" "));

      for (const m of ms) {
        if (m.v <= 0 || m.v > 50_000_000) continue;
        // Skip percentages masquerading near money (e.g. "13.000 %")
        const afterStr = seg.text.slice(m.e, m.e + 4).trim();
        if (afterStr.startsWith("%")) continue;

        const segLen = Math.max(1, seg.text.length);
        const segW = Math.max(12, seg.x1 - seg.x0);
        const mx0 = seg.x0 + (m.s / segLen) * segW;
        const mx1 = seg.x0 + (m.e / segLen) * segW;

        const inlineLeft = normKernedLabel(
          seg.text.slice(0, m.s).replace(/[:\-$(\s]+$/, ""),
        );
        const sameLabel = inlineLeft || leftSegText;
        const aboveLabel = findColumnHeaderAbove(segs, mx0, mx1, seg.y, 56, true);
        const combinedLbl = `${sameLabel} ${aboveLabel}`.trim();

        const prevMax = pageMax.get(p.page) || 0;
        if (m.v > prevMax) pageMax.set(p.page, m.v);

        if (SUBTOTAL_LBL_RE.test(combinedLbl) && !STRONG_TOTAL_LBL_RE.test(combinedLbl)) {
          if (m.v > bestSub) bestSub = m.v;
          if (/^gross\s+price\b/i.test(sameLabel)) {
            const rKey = `${p.page}:${Math.round(seg.y / 3)}`;
            if (!grossSeenRows.has(rKey)) {
              grossSeenRows.add(rKey);
              // Take last money value on the Gross Price row (extended price)
              const rowMs = findMoney(fullRowText);
              grossSum = round2(grossSum + (rowMs.length > 0 ? rowMs[rowMs.length - 1].v : m.v));
            }
          }
        }
        if (
          TAX_ONLY_LBL_RE.test(combinedLbl) &&
          !TOTAL_INCL_TAX_RE.test(combinedLbl) &&
          !STRONG_TOTAL_LBL_RE.test(combinedLbl) &&
          !/subject\s+to/i.test(combinedLbl)
        ) {
          const refBase = Math.max(bestSub, grossSum);
          if (m.v > bestTax && (refBase === 0 || m.v < refBase * 0.35)) {
            bestTax = m.v;
          }
        }

        raw.push({
          val: m.v,
          page: p.page,
          y: seg.y,
          yNorm: Math.max(0, Math.min(1, seg.y / pageH)),
          xRightNorm: Math.max(0, Math.min(1, mx1 / pageW)),
          fontSizeRatio: Math.min(3, seg.fontSize / Math.max(6, medFs)),
          sameLabel,
          aboveLabel,
          fullRowText,
          isSyntheticSum: false,
        });
      }
    }
  }

  // If we found both subtotal (or summed Gross Prices on multi-line CF 942) and tax but no printed sum,
  // add a synthetic computed subtotal+tax candidate so the Total ranker can pick it cleanly!
  const effectiveSub =
    grossSum > bestSub && bestTax > 0 && bestTax / grossSum >= 0.04 && bestTax / grossSum <= 0.17
      ? grossSum
      : bestSub;
  if (effectiveSub > 0 && bestTax > 0) {
    const comp = round2(effectiveSub + bestTax);
    const hasExact = raw.some((r) => nearMoney(r.val, comp, 0.05));
    if (!hasExact) {
      raw.push({
        val: comp,
        page: nPages,
        y: 620,
        yNorm: 0.78,
        xRightNorm: 0.9,
        fontSizeRatio: 1.0,
        sameLabel: "computed total",
        aboveLabel: "grand total",
        fullRowText: "computed subtotal plus tax",
        isSyntheticSum: true,
      });
    }
  }

  const refSub = effectiveSub > 0 ? effectiveSub : itemsSum > 0 ? itemsSum : 0;
  const globalMax = Math.max(1, ...Array.from(pageMax.values()));
  const cands: FieldCandidate<number>[] = [];

  for (const r of raw) {
    const lbl = `${r.sameLabel} | ${r.aboveLabel}`.trim();
    const hasTotalInclTax = TOTAL_INCL_TAX_RE.test(lbl) ? 1 : 0;
    const hasStrongTotal =
      (STRONG_TOTAL_LBL_RE.test(r.sameLabel) || STRONG_TOTAL_LBL_RE.test(r.aboveLabel)) &&
      !SUBTOTAL_LBL_RE.test(r.sameLabel)
        ? 1
        : 0;
    const hasSubLabel =
      (SUBTOTAL_LBL_RE.test(r.sameLabel) ||
        (!r.sameLabel && SUBTOTAL_LBL_RE.test(r.aboveLabel))) &&
      !STRONG_TOTAL_LBL_RE.test(r.sameLabel) &&
      !STRONG_TOTAL_LBL_RE.test(r.aboveLabel)
        ? 1
        : 0;
    const hasTaxOnly =
      (TAX_ONLY_LBL_RE.test(r.sameLabel) ||
        (!r.sameLabel && TAX_ONLY_LBL_RE.test(r.aboveLabel))) &&
      !hasTotalInclTax &&
      !hasStrongTotal &&
      !/subject\s+to/i.test(lbl)
        ? 1
        : 0;
    const hasGenericTotal =
      !hasSubLabel &&
      !hasTaxOnly &&
      !NOT_TOTAL_RE.test(lbl) &&
      !ZERO_OR_AUX_LBL_RE.test(r.sameLabel || r.aboveLabel) &&
      (/\btotal\b/i.test(r.sameLabel) ||
        (/\btotal\b/i.test(r.aboveLabel) && !/\b(?:sub|discount|ehf|tax)\b/i.test(r.aboveLabel)))
        ? 1
        : 0;
    const hasAuxLabel =
      ZERO_OR_AUX_LBL_RE.test(r.sameLabel || r.aboveLabel) && !hasStrongTotal ? 1 : 0;
    const hasLineItemContext =
      !hasStrongTotal &&
      !hasGenericTotal &&
      !hasSubLabel &&
      !hasTaxOnly &&
      (/\b(?:ea|each|qty|hrs?|hours?|rehearsal|pack|unit|box)\b/i.test(r.fullRowText) ||
        /^\s*\d{1,4}\s+[A-Za-z]/.test(r.fullRowText))
        ? 1
        : 0;
    const matchesSubPlusTax =
      effectiveSub > 0 && bestTax > 0 && nearMoney(r.val, round2(effectiveSub + bestTax), 0.05) ? 1 : 0;
    const matchesItemsOrSub =
      (refSub > 0 && nearMoney(r.val, refSub, 0.05)) ||
      (refSub > 0 && nearMoney(r.val, round2(refSub * 1.13), 0.1))
        ? 1
        : 0;
    const isMaxOnPage = nearMoney(r.val, pageMax.get(r.page) || globalMax, 0.02) ? 1 : 0;
    const ratioToRef = refSub > 0 ? r.val / refSub : globalMax > 0 ? r.val / globalMax : 0;
    const taxRatioInRange =
      (refSub > 0 && ratioToRef >= 0.045 && ratioToRef <= 0.165) ||
      (refSub === 0 && globalMax > r.val && r.val / globalMax >= 0.04 && r.val / globalMax <= 0.145)
        ? 1
        : 0;
    const labelIsAbove = !r.sameLabel && !!r.aboveLabel ? 1 : 0;

    cands.push({
      value: r.val,
      label: lbl,
      page: r.page,
      y: r.y,
      features: [
        r.yNorm,
        r.page === nPages ? 1 : 0,
        r.xRightNorm,
        r.fontSizeRatio,
        hasStrongTotal,
        hasGenericTotal,
        hasTotalInclTax,
        hasSubLabel,
        hasTaxOnly,
        hasLineItemContext,
        hasAuxLabel,
        matchesSubPlusTax,
        matchesItemsOrSub,
        isMaxOnPage,
        taxRatioInRange,
        labelIsAbove,
      ],
    });
  }
  return cands;
}

const DOC_NO_PRIMARY_LBL_RE =
  /\b(?:invoice\s*(?:no\.?|#|number|num[eé]ro)?|inv\.?\s*#|facture\s*(?:no\.?|#|num[eé]ro)?|quote\s*(?:no\.?|#|number)?|quotation\s*(?:no\.?|#|number)?|estimate\s*(?:no\.?|#)|soumission\s*(?:no\.?|#)|receipt\s*(?:no\.?|#|number)|order\s*(?:no\.?|#|number)|call[- ]?up\s*(?:no\.?|#)|document\s*(?:no\.?|#)|^number$)\b/i;
const DOC_NO_PO_OR_ACCT_LBL_RE =
  /\b(?:contract|lpo|standing\s+offer|soa|account|sold\s+to\s+account|vendor\s+no|customer\s+ref|requisition|gst|hst|qst|tps|tvq|tel|telephone|fax|phone|postal|item\s+no|catalogue|gl\b|fund|cost\s+centre|uic)\b/i;

function extractDocNoCandidates(
  graph: LayoutGraph,
  detectedKind: string,
): FieldCandidate<string>[] {
  const p0 = graph.pages[0];
  const pageH = p0?.height || 792;
  const pageW = p0?.width || 612;
  const byPage = buildPageSegments(graph);
  const p1Segs = byPage.get(1) || [];
  const seen = new Set<string>();
  const cands: FieldCandidate<string>[] = [];

  for (const seg of p1Segs) {
    const yNorm = Math.max(0, Math.min(1, seg.y / pageH));
    if (yNorm > 0.55) continue;

    const cleanSeg = normKernedLabel(seg.text);
    const leftSeg = findLeftSameLineText(p1Segs, seg);
    const aboveSeg = findColumnHeaderAbove(p1Segs, seg.x0, seg.x1, seg.y, 40, false);

    // Match compound order/invoice numbers like "W3658 - 4502733805", "Q-0178182-1", "041126-TGOB", "PC_030979", "SQO2158977", "1017", "CP-02-26"
    const re =
      /\b([A-Z]\d{3,5}\s*-\s*\d{6,12}|[A-Z]{1,4}[-_][A-Z0-9]{2,14}(?:[-_][A-Z0-9]{1,8})?|\d{4,8}-[A-Z0-9]{2,8}|[A-Z]{2,5}\d{4,10}|\d{4,10})\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleanSeg)) !== null) {
      const val = m[1].replace(/\s+/g, "").trim();
      if (val.length < 3 || val.length > 26 || !/\d/.test(val)) continue;
      if (seen.has(val)) continue;

      const inlineBefore = cleanSeg.slice(0, m.index).trim();
      const leftCtx = `${leftSeg} ${inlineBefore}`.trim();
      const aboveCtx = aboveSeg;
      const allCtx = `${leftCtx} ${aboveCtx} ${cleanSeg}`.trim();

      // Skip obvious dates, month-year tokens, money, years, Canadian postal codes, phone numbers, page X of Y
      if (/^(?:19|20)\d{2}$/.test(val)) continue;
      if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[-_/]\d{2,4}$/i.test(val)) continue;
      if (/^\d{1,2}[-_/](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i.test(val)) continue;
      if (/^\d{4}[-/.]\d{2}[-/.]\d{2}$/.test(val)) continue;
      if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(val)) continue;
      if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/i.test(val)) continue;
      if (/^\d{3}-\d{3}-\d{4}$/.test(val) || /^\d{3}-\d{4}$/.test(val)) continue;
      if (/^\d{9}$/.test(val) && /\b(?:gst|hst|qst|tps|tvq)\b/i.test(allCtx)) continue;
      if (cleanSeg[m.index - 1] === "$") continue;

      seen.add(val);
      const hasPrimaryLeft =
        DOC_NO_PRIMARY_LBL_RE.test(leftCtx) && !DOC_NO_PO_OR_ACCT_LBL_RE.test(inlineBefore)
          ? 1
          : 0;
      const hasPrimaryAbove =
        !inlineBefore &&
        DOC_NO_PRIMARY_LBL_RE.test(aboveCtx) &&
        !DOC_NO_PO_OR_ACCT_LBL_RE.test(aboveCtx)
          ? 1
          : 0;
      const hasPoOrAcct =
        DOC_NO_PO_OR_ACCT_LBL_RE.test(inlineBefore || aboveCtx) ? 1 : 0;
      const isTaxOrPhone =
        /\b(?:gst|hst|qst|tps|tvq|tel|telephone|fax|phone|rt\d{4}|7540-21)\b/i.test(allCtx) ||
        /\(\d{3}\)/.test(cleanSeg)
          ? 1
          : 0;
      const isFormNo =
        /^(?:645|111|942|2227|7540-21)/.test(val) || /\b(?:gc|dnd|cf|pwgsc)\s*$/i.test(inlineBefore)
          ? 1
          : 0;
      const hasAlphaPrefix = /^[A-Z]{1,4}[-_0-9]/i.test(val) ? 1 : 0;
      const hasHyphenOrUnder = /[-_/]/.test(val) ? 1 : 0;
      const isPure4to8Digits = /^\d{4,8}$/.test(val) ? 1 : 0;
      const isStandaloneCode = cleanSeg.replace(/\*/g, "").trim() === val ? 1 : 0;
      const isStarredCode = seg.text.includes(`*${val}*`) ? 1 : 0;
      const isDateNearby = findDates(cleanSeg).length > 0 ? 1 : 0;
      const xRightNorm = Math.max(0, Math.min(1, seg.x1 / pageW));
      const isQuoteOrInvDoc =
        detectedKind === "invoice" ||
        detectedKind === "quote" ||
        detectedKind === "receipt" ||
        detectedKind === "cf942" ||
        detectedKind === "gc111"
          ? 1
          : 0;

      cands.push({
        value: val,
        label: inlineBefore || aboveCtx || leftSeg,
        page: seg.page,
        y: seg.y,
        features: [
          yNorm,
          xRightNorm,
          hasPrimaryLeft,
          hasPrimaryAbove,
          hasPoOrAcct,
          isTaxOrPhone,
          isFormNo,
          hasAlphaPrefix,
          hasHyphenOrUnder,
          isPure4to8Digits,
          isStandaloneCode,
          isStarredCode,
          isDateNearby,
          isQuoteOrInvDoc,
        ],
      });
    }
  }
  return cands;
}

const DOC_DATE_PRIMARY_LBL_RE =
  /\b(?:invoice\s*date|quote\s*date|receipt\s*date|order\s*date|date\s+of\s+issue|issue\s*date|date\s+de\s+(?:facture|soumission|commande|la\s+demande)|^date$|^date\s*[:#])\b/i;
const DOC_DATE_EXPIRY_LBL_RE =
  /\b(?:valid\s*(?:until|thru|to)|expir(?:es|y|ation)|deadline|due\s*date|payment\s*due|echeance|[eé]ch[eé]ance|required\s*(?:by|date)|delivery\s*date|requis\s+le|demand[eé]\s+pour)\b/i;
const DOC_DATE_EVENT_LBL_RE =
  /\b(?:event\s*date|date\s+of\s+function|date\s+rec['’]?d|period|from|to|rehearsal|amendment\s+date)\b/i;

function extractDocDateCandidates(
  graph: LayoutGraph,
  _detectedKind: string,
): FieldCandidate<{ iso: string; sure: boolean; ambiguous: boolean }>[] {
  const p0 = graph.pages[0];
  const pageH = p0?.height || 792;
  const pageW = p0?.width || 612;
  const byPage = buildPageSegments(graph);
  const p1Segs = byPage.get(1) || [];
  const cands: FieldCandidate<{ iso: string; sure: boolean; ambiguous: boolean }>[] = [];
  let headerIdx = 0;

  for (const seg of p1Segs) {
    const cleanSeg = normKernedLabel(seg.text);
    const ds = findDates(cleanSeg);
    if (ds.length === 0) continue;
    const yNorm = Math.max(0, Math.min(1, seg.y / pageH));
    const leftSeg = findLeftSameLineText(p1Segs, seg);
    const aboveSeg = findColumnHeaderAbove(p1Segs, seg.x0, seg.x1, seg.y, 44, false);
    const rowSegs = p1Segs.filter((s) => Math.abs(s.y - seg.y) <= 4.5);
    const fullRow = normKernedLabel(rowSegs.map((s) => s.text).join(" "));

    for (const d of ds) {
      const year = parseInt(d.iso.slice(0, 4), 10) || 0;
      const inlineBefore = cleanSeg.slice(0, d.s).trim();
      const leftCtx = `${leftSeg} ${inlineBefore}`.trim();
      const hasPrimaryLeft =
        DOC_DATE_PRIMARY_LBL_RE.test(inlineBefore || leftSeg) &&
        !DOC_DATE_EXPIRY_LBL_RE.test(inlineBefore || leftSeg)
          ? 1
          : 0;
      const hasPrimaryAbove =
        DOC_DATE_PRIMARY_LBL_RE.test(aboveSeg) && !DOC_DATE_EXPIRY_LBL_RE.test(aboveSeg) ? 1 : 0;
      const hasExpiry =
        DOC_DATE_EXPIRY_LBL_RE.test(leftCtx) || DOC_DATE_EXPIRY_LBL_RE.test(aboveSeg) ? 1 : 0;
      const hasEvent =
        DOC_DATE_EVENT_LBL_RE.test(leftCtx) || DOC_DATE_EVENT_LBL_RE.test(aboveSeg) ? 1 : 0;
      const hasFormEdition =
        /\b(?:gc\s*111|dnd\s*645|version|edition|supersedes|copyright)\b/i.test(fullRow) ||
        /\(\d{4}-\d{2}\)/.test(cleanSeg) ||
        year < 2018
          ? 1
          : 0;
      const isInTableRow =
        yNorm > 0.3 && (findMoney(fullRow).length > 0 || /^\s*\d{1,3}\s+/.test(fullRow)) ? 1 : 0;
      const yearRecent = year >= 2019 && year <= 2031 ? 1 : 0;
      const isFirstHeader = headerIdx === 0 && yNorm < 0.45 && !hasExpiry && !hasFormEdition ? 1 : 0;
      if (yNorm < 0.45 && !hasExpiry && !hasFormEdition) headerIdx++;
      const xRightNorm = Math.max(0, Math.min(1, seg.x1 / pageW));

      cands.push({
        value: { iso: d.iso, sure: d.sure, ambiguous: d.ambiguous },
        label: inlineBefore || aboveSeg || leftSeg,
        page: seg.page,
        y: seg.y,
        features: [
          yNorm,
          yNorm < 0.35 ? 1 : 0,
          hasPrimaryLeft,
          hasPrimaryAbove,
          hasExpiry,
          hasEvent,
          hasFormEdition,
          yearRecent,
          isInTableRow,
          isFirstHeader,
          d.sure ? 1 : 0,
          xRightNorm,
        ],
      });
    }
  }
  return cands;
}

function scoreFieldCandidatesMl<T>(
  head: MlFieldRankerHead,
  cands: FieldCandidate<T>[],
  allowNone: boolean,
): { best: FieldCandidate<T> | null; prob: number; noneProb: number } {
  if (cands.length === 0) return { best: null, prob: 0, noneProb: 1 };
  const logits: number[] = [];
  let maxLogit = allowNone ? head.bias : -Infinity;
  for (const c of cands) {
    let s = 0;
    for (let i = 0; i < head.weights.length; i++) {
      const raw = i < c.features.length && Number.isFinite(c.features[i]) ? c.features[i] : 0;
      const z = (raw - head.mean[i]) / (head.std[i] || 1);
      const clipped = Math.max(-4, Math.min(4, z));
      s += head.weights[i] * clipped;
    }
    logits.push(s);
    if (s > maxLogit) maxLogit = s;
  }
  const exps = logits.map((v) => Math.exp(v - maxLogit));
  const noneExp = allowNone ? Math.exp(head.bias - maxLogit) : 0;
  let sum = noneExp;
  for (const e of exps) sum += e;
  let bestIdx = 0;
  for (let i = 1; i < exps.length; i++) {
    if (exps[i] > exps[bestIdx]) bestIdx = i;
  }
  const bestProb = Math.round((exps[bestIdx] / (sum || 1)) * 1000) / 1000;
  const noneProb = Math.round((noneExp / (sum || 1)) * 1000) / 1000;
  if (allowNone && noneProb >= bestProb) {
    return { best: null, prob: bestProb, noneProb };
  }
  return { best: cands[bestIdx], prob: bestProb, noneProb };
}
function matchesRequestedProfile(profile: DocProfile, primaryKind: string): boolean {
  if (profile === "dnd645") return primaryKind === "dnd645";
  if (profile === "gc111")
    return primaryKind === "gc111" || primaryKind === "purchase_order";
  if (profile === "cf942")
    return primaryKind === "cf942" || primaryKind === "soa";
  if (profile === "invoice")
    return primaryKind === "invoice" || primaryKind === "ari_invoice";
  if (profile === "quote")
    return (
      primaryKind === "quote" ||
      primaryKind === "web_listing" ||
      primaryKind === "soa" ||
      primaryKind === "contract" ||
      primaryKind === "cf942"
    );
  if (profile === "soa" || profile === "contract")
    return (
      primaryKind === "soa" ||
      primaryKind === "contract" ||
      primaryKind === "cf942"
    );
  if (profile === "gas_receipt")
    return primaryKind === "gas_receipt" || primaryKind === "declaration";
  if (profile === "receipt" || profile === "declaration")
    return (
      primaryKind === "receipt" ||
      primaryKind === "gas_receipt" ||
      primaryKind === "declaration"
    );
  if (profile === "ari_sheet") return primaryKind === "ari_sheet";
  if (profile === "ari_invoice") return primaryKind === "ari_invoice";
  return true;
}
interface PacketPageEval {
  page: number;
  kind: string;
  conf: ConfLevel;
  titled: boolean;
  formNo: string;
  chars: number;
  startsPageOne: boolean;
  isContPageNo: boolean;
  ml: { kind: string; prob: number; probs: Record<string, number>; modelVersion: string } | null;
}
interface PacketSegment {
  pages: number[];
  kind: string;
  conf: ConfLevel;
}
interface PacketDocument {
  index: number;
  pages: number[];
  pageRange: string;
  part?: number;
  parts?: number;
  box?: [number, number, number, number];
  turned?: number;
  cropPngB64?: string;
  kind: string;
  kindConf: ConfLevel;
  ml: { kind: string; prob: number; probs: Record<string, number>; override: boolean; modelVersion: string } | null;
  vendor: string;
  docNo: string;
  docDate: string;
  subtotal: number;
  tax: number;
  total: number;
  chars: number;
  form: Dnd645Extraction | null;
  contract: ContractExtraction | null;
  ariSheet: Record<string, unknown> | null;
  ariInvoice: Record<string, unknown> | null;
  fuelReceipt: AriReceiptValues | null;
  itemsCount: number;
  text: string;
}
function formatPageRange(pages: number[]): string {
  if (pages.length === 0) return "";
  if (pages.length === 1) return String(pages[0]);
  let contiguous = true;
  for (let i = 1; i < pages.length; i++) {
    if (pages[i] !== pages[i - 1] + 1) {
      contiguous = false;
      break;
    }
  }
  return contiguous ? `${pages[0]}-${pages[pages.length - 1]}` : pages.join(",");
}
function isSinglePagePacketItem(kind: string): boolean {
  return kind === "gas_receipt" || kind === "receipt" || kind === "declaration";
}
function buildPartPageGraph(
  pageNo: number,
  spans: Span[],
  width: number,
  height: number,
  method: "native" | "ocr",
  conf: number,
  textOverride?: string,
  rotate = 0,
): LayoutGraph {
  const partPage: PageModel = {
    page: pageNo,
    width: Math.max(1, width || 612),
    height: Math.max(1, height || 792),
    rotate,
    method,
    conf,
    spans,
    fields: [],
    hasRaster: method === "ocr",
    imageCount: method === "ocr" ? 1 : 0,
    maskCount: 0,
    rasterPieces: [],
  };
  const g = buildLayoutGraph([partPage]);
  if (textOverride !== undefined) {
    g.pageText.set(pageNo, textOverride);
    g.fullText = textOverride;
  }
  return g;
}
function isWholePageNonReceiptForm(fullText: string): boolean {
  return /\b(?:dnd\s*[- ]?\s*645|mdn\s*[- ]?\s*645|gc\s*[- ]?\s*111|pwgsc\s*[- ]?\s*942|tpsgc\s*[- ]?\s*942|cf\s*[- ]?\s*942|fc\s*[- ]?\s*942|purchase\s+order|bon\s+de\s+commande|call[- ]?up\s+against|standing\s+offer|service\s+card\s+activity|opening\s+balance|closing\s+balance|amount\s+prior\s+to\s+taxes|mobile\s+support\s+equipment)\b/i.test(
    fullText || "",
  );
}
function isStandaloneReceiptSegment(segGraph: LayoutGraph): boolean {
  const txt = segGraph.fullText || "";
  if (txt.replace(/\s+/g, "").length < 22) return false;
  if (isWholePageNonReceiptForm(txt)) return false;
  const rc = classifyPage(segGraph.lines, []);
  if (
    rc.kind === "dnd645" ||
    rc.kind === "gc111" ||
    rc.kind === "cf942" ||
    rc.kind === "ari_sheet" ||
    rc.kind === "ari_invoice" ||
    rc.kind === "statement"
  ) {
    return false;
  }
  const ml = predictDocumentMl(segGraph);
  if (
    ml &&
    ml.prob >= 0.72 &&
    (ml.kind === "dnd645" ||
      ml.kind === "gc111" ||
      ml.kind === "cf942" ||
      ml.kind === "ari_sheet" ||
      ml.kind === "ari_invoice" ||
      ml.kind === "statement")
  ) {
    return false;
  }
  const hasMoney =
    segGraph.lines.some((ln) => findMoney(ln.text).length > 0) ||
    /(?:\$\s*)?\d{1,5}(?:,\d{3})*\.\d{2}\b/.test(txt);
  const hasFuel =
    /\b(?:litres?|liters?|pump|pompe|unleaded|diesel|essence|fuel|carburant|esso|petro|shell|ultramar|pioneer|irving|mobil|costco)\b|\d\.\d{3}\s*\/?\s*l\b/i.test(
      txt,
    );
  const hasDecl =
    /\b(?:solemnly|solennellement|misplaced|egare|lost\s+receipt|recu\s+perdu|in\s+lieu|statutory\s+declaration)\b/i.test(
      txt,
    );
  const hasReceiptCue =
    /\b(?:receipt|recu|total\s+paid|total\s+paye|subtotal|sous[- ]?total|hst|gst|tps|tvh|tvq|visa|mastercard|debit|interac|approved|approuve|cashier|store\s*#|pump|change\s+due|card\s+ending|auth\s+code|thank\s+you)\b/i.test(
      txt,
    );
  const ak = ariKindOf(txt);
  const kindOk =
    isSinglePagePacketItem(rc.kind) ||
    (ml !== null && isSinglePagePacketItem(ml.kind) && ml.prob >= 0.42) ||
    ((ak === "Receipt" || ak === "Declaration") && (hasMoney || hasFuel || hasDecl));
  return kindOk && (hasMoney || hasDecl) && (hasReceiptCue || hasFuel || hasDecl);
}
function splitNativeSpanClusters(
  spans: Span[],
  pageW: number,
  pageH: number,
  depth: number,
): Span[][] {
  if (depth >= 3 || spans.length < 8) return [spans];
  const minW = pageW * 0.14;
  const minH = pageH * 0.1;
  const bbox = (arr: Span[]): [number, number, number, number] => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const s of arr) {
      if (s.x < x0) x0 = s.x;
      if (s.y < y0) y0 = s.y;
      if (s.x + s.w > x1) x1 = s.x + s.w;
      if (s.y + s.h > y1) y1 = s.y + s.h;
    }
    return [x0, y0, x1, y1];
  };

  // Find best vertical gutter (side-by-side receipts)
  const byX = spans.slice().sort((a, b) => a.x - b.x);
  let bestVGap = 0;
  let bestVIdx = -1;
  let maxRight = byX[0].x + byX[0].w;
  const vMinGap = Math.max(22, pageW * 0.055);
  for (let i = 1; i < byX.length; i++) {
    const gap = byX[i].x - maxRight;
    if (gap >= vMinGap && i >= 3 && byX.length - i >= 3 && gap > bestVGap) {
      const lb = bbox(byX.slice(0, i));
      const rb = bbox(byX.slice(i));
      if (
        lb[2] - lb[0] >= minW &&
        lb[3] - lb[1] >= minH &&
        rb[2] - rb[0] >= minW &&
        rb[3] - rb[1] >= minH
      ) {
        bestVGap = gap;
        bestVIdx = i;
      }
    }
    if (byX[i].x + byX[i].w > maxRight) maxRight = byX[i].x + byX[i].w;
  }

  // Find best horizontal gutter (stacked receipts)
  const byY = spans.slice().sort((a, b) => a.y - b.y);
  let bestHGap = 0;
  let bestHIdx = -1;
  let maxBot = byY[0].y + byY[0].h;
  const hMinGap = Math.max(26, pageH * 0.055);
  for (let i = 1; i < byY.length; i++) {
    const gap = byY[i].y - maxBot;
    if (gap >= hMinGap && i >= 3 && byY.length - i >= 3 && gap > bestHGap) {
      const tb = bbox(byY.slice(0, i));
      const bb = bbox(byY.slice(i));
      if (
        tb[2] - tb[0] >= minW &&
        tb[3] - tb[1] >= minH &&
        bb[2] - bb[0] >= minW &&
        bb[3] - bb[1] >= minH
      ) {
        bestHGap = gap;
        bestHIdx = i;
      }
    }
    if (byY[i].y + byY[i].h > maxBot) maxBot = byY[i].y + byY[i].h;
  }

  const vScore = bestVIdx > 0 ? bestVGap / Math.max(1, pageW) : 0;
  const hScore = bestHIdx > 0 ? bestHGap / Math.max(1, pageH) : 0;
  if (vScore === 0 && hScore === 0) return [spans];
  if (vScore >= hScore && bestVIdx > 0) {
    return [
      ...splitNativeSpanClusters(byX.slice(0, bestVIdx), pageW, pageH, depth + 1),
      ...splitNativeSpanClusters(byX.slice(bestVIdx), pageW, pageH, depth + 1),
    ];
  }
  return [
    ...splitNativeSpanClusters(byY.slice(0, bestHIdx), pageW, pageH, depth + 1),
    ...splitNativeSpanClusters(byY.slice(bestHIdx), pageW, pageH, depth + 1),
  ];
}
function splitNativePageReceipts(page: PageModel): AriReceiptPartMeta[] {
  if (page.method === "ocr" || page.fields.length > 0 || page.spans.length < 8) return [];
  const fullGraph = buildLayoutGraph([page]);
  if (isWholePageNonReceiptForm(fullGraph.fullText)) return [];
  const W = Math.max(1, page.width || 612);
  const H = Math.max(1, page.height || 792);
  const clusters = splitNativeSpanClusters(page.spans, W, H, 0);
  if (clusters.length < 2 || clusters.length > 8) return [];

  const r3 = (v: number): number => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
  const valid: {
    y0: number;
    x0: number;
    boxNorm: [number, number, number, number];
    spans: Span[];
    w: number;
    h: number;
    text: string;
  }[] = [];

  for (const cl of clusters) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const s of cl) {
      if (s.x < x0) x0 = s.x;
      if (s.y < y0) y0 = s.y;
      if (s.x + s.w > x1) x1 = s.x + s.w;
      if (s.y + s.h > y1) y1 = s.y + s.h;
    }
    const padX = Math.min(12, W * 0.02);
    const padY = Math.min(12, H * 0.015);
    const bx0 = Math.max(0, x0 - padX);
    const by0 = Math.max(0, y0 - padY);
    const bx1 = Math.min(W, x1 + padX);
    const by1 = Math.min(H, y1 + padY);
    const cw = Math.max(20, bx1 - bx0);
    const ch = Math.max(20, by1 - by0);
    const rebased: Span[] = cl.map((s) => ({
      ...s,
      x: Math.max(0, s.x - bx0),
      y: Math.max(0, s.y - by0),
    }));
    const partGraph = buildPartPageGraph(page.page, rebased, cw, ch, "native", page.conf);
    if (!isStandaloneReceiptSegment(partGraph)) continue;
    valid.push({
      y0: by0,
      x0: bx0,
      boxNorm: [r3(bx0 / W), r3(by0 / H), r3(bx1 / W), r3(by1 / H)],
      spans: rebased,
      w: cw,
      h: ch,
      text: partGraph.fullText,
    });
  }

  if (valid.length < 2) return [];
  valid.sort((a, b) => (Math.abs(a.y0 - b.y0) > H * 0.12 ? a.y0 - b.y0 : a.x0 - b.x0));
  return valid.map((v, idx) => ({
    page: page.page,
    part: idx + 1,
    parts: valid.length,
    box: v.boxNorm.join(","),
    boxNorm: v.boxNorm,
    turned: 0,
    method: "native",
    conf: page.conf,
    text: v.text,
    spans: v.spans,
    width: v.w,
    height: v.h,
  }));
}
function segmentPacketPages(graph: LayoutGraph): {
  pageEvals: PacketPageEval[];
  pageKinds: string[];
  segments: PacketSegment[];
} {
  const pageEvals: PacketPageEval[] = [];
  for (let i = 0; i < graph.pages.length; i++) {
    const p = graph.pages[i];
    const pLines = graph.pageLines.get(p.page) || [];
    const pText = graph.pageText.get(p.page) || "";
    const pChars = pText.replace(/\s+/g, "").length;
    const rc = classifyPage(pLines, p.fields);
    const subGraph: LayoutGraph = {
      pages: [p],
      lines: pLines,
      pageLines: new Map([[p.page, pLines]]),
      pageText: new Map([[p.page, pText]]),
      fullText: pText,
    };
    const ml = pChars >= 25 ? predictDocumentMl(subGraph) : null;
    let kind = rc.kind;
    let conf: ConfLevel = rc.conf;
    let titled = rc.titled;
    if (ml && ml.prob >= 0.62) {
      const mlIsGovForm =
        ml.kind === "dnd645" || ml.kind === "gc111" || ml.kind === "cf942";
      const hasCommercialInvCue =
        /\b(?:invoice|facture|subtotal|balance\s+due|bill\s+to|amount\s+due|payment\s+method)\b/i.test(pText);
      const hasDnd645Cue =
        /\b(?:dnd\s*[- ]?\s*645|mdn\s*[- ]?\s*645|mobile\s+support|materiel\s+mobile|detail\s+number|requesting\s+unit|uic\b|mse\b|requisition\s+for\s+mobile)\b/i.test(pText);
      const govFormBlocked =
        mlIsGovForm &&
        ((ml.kind === "dnd645" && (ml.prob < 0.65 || (hasCommercialInvCue && !hasDnd645Cue))) ||
          (kind === "invoice" && conf !== "low"));
      const canRescue =
        !govFormBlocked &&
        (conf === "low" ||
          !titled ||
          (kind === "form" && mlIsGovForm) ||
          (kind === "purchase_order" && ml.kind === "gc111") ||
          (kind === "soa" && ml.kind === "cf942") ||
          (kind === "receipt" && ml.kind === "gas_receipt"));
      if (canRescue && ml.kind !== kind) {
        kind = ml.kind;
        conf = ml.prob >= 0.8 ? "high" : "medium";
        if (ml.prob >= 0.78) titled = true;
      }
    }
    const startsPageOne = /\bpage\s+1\s*(?:of|\/|de)\s*\d+\b/i.test(pText);
    const isContPageNo = /\bpage\s+(?:[2-9]|\d{2,})\s*(?:of|\/|de)\s*\d+\b/i.test(pText);
    pageEvals.push({
      page: p.page,
      kind,
      conf,
      titled,
      formNo: rc.formNo,
      chars: pChars,
      startsPageOne,
      isContPageNo,
      ml,
    });
  }

  const segments: PacketSegment[] = [];
  for (let i = 0; i < pageEvals.length; i++) {
    const ev = pageEvals[i];
    if (segments.length === 0) {
      segments.push({ pages: [ev.page], kind: ev.kind, conf: ev.conf });
      continue;
    }
    const cur = segments[segments.length - 1];
    const prevPageObj = graph.pages[i - 1];
    const curPageObj = graph.pages[i];
    const isBlankOrNoise =
      (ev.chars < 30 && (!curPageObj || curPageObj.fields.length === 0)) ||
      (!ev.titled && ev.conf === "low");
    const isAriInvCont =
      cur.kind === "ari_invoice" &&
      ev.kind === "invoice" &&
      !ev.startsPageOne &&
      (!ev.ml || ev.ml.kind === "ari_invoice");
    const isContOfMultiPage =
      ev.isContPageNo &&
      !isSinglePagePacketItem(ev.kind) &&
      (ev.kind === cur.kind || !ev.titled || ev.conf !== "high");

    let startNew = false;
    if (isBlankOrNoise || isAriInvCont || isContOfMultiPage) {
      startNew = false;
    } else if (isSinglePagePacketItem(ev.kind) || isSinglePagePacketItem(cur.kind)) {
      startNew = true;
    } else if (ev.kind !== cur.kind) {
      startNew = ev.titled || ev.conf !== "low";
    } else if (ev.startsPageOne && cur.pages.length >= 1) {
      // Explicit "Page 1 of N" restarts a new same-kind document back-to-back
      const prevChars = (graph.pageText.get(prevPageObj?.page || 0) || "").replace(/\s+/g, "").length;
      if (prevChars >= 40) startNew = true;
    }

    if (startNew) {
      segments.push({ pages: [ev.page], kind: ev.kind, conf: ev.conf });
    } else {
      cur.pages.push(ev.page);
      if (cur.conf === "low" && ev.conf !== "low") {
        cur.kind = ev.kind;
        cur.conf = ev.conf;
      }
    }
  }

  // Propagate resolved segment kind onto continuation pages so UI page badges stay clean
  const pageKindMap = new Map<number, string>();
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    for (let j = 0; j < seg.pages.length; j++) {
      pageKindMap.set(seg.pages[j], seg.kind);
    }
  }
  const pageKinds = pageEvals.map((ev) => pageKindMap.get(ev.page) || ev.kind);
  return { pageEvals, pageKinds, segments };
}
interface SegmentExtractionBundle {
  effectiveKind: string;
  compatKind: string;
  effectiveConf: ConfLevel;
  requestedKindMatch: boolean;
  is645: boolean;
  mlPred: { kind: string; prob: number; probs: Record<string, number>; modelVersion: string } | null;
  mlOverride: boolean;
  comm: { doc: CommercialExtraction; checks: CheckResult[] };
  formOut: Dnd645Extraction | null;
  contractOut: ContractExtraction | null;
  ariSheetOut: Record<string, unknown> | null;
  ariInvoiceOut: Record<string, unknown> | null;
  fuelReceiptOut: AriReceiptValues | null;
  allChecks: CheckResult[];
}
function extractDocumentSegment(
  graph: LayoutGraph,
  opts: V3Options,
  extra?: {
    cellRescues?: Record<string, CellRescueEntry>;
  },
  overridePageKinds?: string[],
): SegmentExtractionBundle {
  const cls = classifyDocument(graph, opts.profile);
  const mlPred = predictDocumentMl(graph);
  const firstPageClass = cls.pageClasses[0];
  let effectiveKind = cls.primaryKind;
  let effectiveConf = cls.primaryConf;
  let mlOverride = false;
  if (mlPred && mlPred.prob >= 0.55) {
    const mlIsGovForm =
      mlPred.kind === "dnd645" ||
      mlPred.kind === "gc111" ||
      mlPred.kind === "cf942";
    const hasCommercialInvCue =
      /\b(?:invoice|facture|subtotal|balance\s+due|bill\s+to|amount\s+due|payment\s+method)\b/i.test(
        graph.fullText,
      );
    const hasDnd645Cue =
      /\b(?:dnd\s*[- ]?\s*645|mdn\s*[- ]?\s*645|mobile\s+support|materiel\s+mobile|detail\s+number|requesting\s+unit|uic\b|mse\b|requisition\s+for\s+mobile)\b/i.test(
        graph.fullText,
      );
    const govFormBlocked =
      mlIsGovForm &&
      ((mlPred.kind === "dnd645" &&
        (mlPred.prob < 0.65 || (hasCommercialInvCue && !hasDnd645Cue))) ||
        (effectiveKind === "invoice" && effectiveConf !== "low"));
    const canRescue =
      !govFormBlocked &&
      (effectiveConf === "low" ||
        (firstPageClass && !firstPageClass.titled) ||
        (effectiveKind === "form" && mlIsGovForm) ||
        (effectiveKind === "purchase_order" && mlPred.kind === "gc111") ||
        (effectiveKind === "soa" && mlPred.kind === "cf942") ||
        (effectiveKind === "receipt" && mlPred.kind === "gas_receipt"));
    if (canRescue && mlPred.kind !== effectiveKind) {
      effectiveKind = mlPred.kind;
      effectiveConf = mlPred.prob >= 0.8 ? "high" : "medium";
      mlOverride = true;
    }
  }
  const requestedKindMatch = mlOverride
    ? matchesRequestedProfile(opts.profile, effectiveKind)
    : cls.requestedKindMatch;
  const allFields: FormField[] = graph.pages.reduce<FormField[]>(
    (acc, p) => acc.concat(p.fields),
    [],
  );
  const formMeta = detectFormNumber(graph.fullText, allFields);
  const is645 = effectiveKind === "dnd645" || /645/.test(formMeta.no);
  const isGc111 = effectiveKind === "gc111" || formMeta.no === "GC 111";
  const isCf942 =
    effectiveKind === "cf942" ||
    formMeta.no === "PWGSC-TPSGC 942" ||
    formMeta.no === "CF 942";
  const wantContract =
    opts.profile === "soa" ||
    opts.profile === "contract" ||
    opts.profile === "cf942" ||
    effectiveKind === "soa" ||
    effectiveKind === "contract" ||
    isCf942 ||
    /\b(standing\s+offer|soa\s*(?:#|no)|call[- ]?up|limitation\s+of\s+expenditure|(?:pwgsc[-\s]?tpsgc|cf|fc)\s*942)\b/i.test(
      graph.fullText,
    );
  const comm = extractCommercial(
    graph,
    effectiveKind,
    effectiveConf,
    overridePageKinds || cls.pageClasses.map((c) => c.kind),
    { expectedVendor: opts.expectedVendor, expectedTotal: opts.expectedTotal },
  );
  let formOut: Dnd645Extraction | null = null;
  const allChecks: CheckResult[] = [...comm.checks];
  let contractOut: ContractExtraction | null = null;
  if (wantContract) {
    const cs = extractContractOrSoa(graph, {
      total: comm.doc.total,
      expectedSoaNo: opts.expectedSoaNo,
      referenceDate: opts.referenceDate,
      fallbackVendor: comm.doc.vendor,
    });
    contractOut = cs.contract;
    for (const c of cs.checks) allChecks.push(c);
  }
  if (is645 || effectiveKind === "form") {
    const f645 = extractDnd645(graph, formMeta);
    formOut = f645.form;
    for (const c of f645.checks) allChecks.push(c);
  } else if (isGc111 || opts.profile === "gc111") {
    const f111 = extractGc111(graph, formMeta, comm);
    formOut = f111.form;
    for (const c of f111.checks) allChecks.push(c);
  } else if (isCf942 || opts.profile === "cf942") {
    const f942 = extractCf942(graph, formMeta, comm, contractOut);
    formOut = f942.form;
    for (const c of f942.checks) allChecks.push(c);
  }
  let ariSheetOut: Record<string, unknown> | null = null;
  let ariInvoiceOut: Record<string, unknown> | null = null;
  let fuelReceiptOut: AriReceiptValues | null = null;
  if (effectiveKind === "ari_sheet") {
    ariSheetOut = extractAriSheet(graph);
    if (!comm.doc.vendor || GOV_MASTHEAD_RE.test(comm.doc.vendor)) {
      comm.doc.vendor = "ARI / Holman Fleet";
      comm.doc.vendorConf = "high";
    }
    const gTot = Number(ariSheetOut.billed || ariSheetOut.totalGross || ariSheetOut.gross || 0);
    if (gTot > 0 && comm.doc.total <= 0) {
      comm.doc.total = gTot;
      comm.doc.totalConf = "high";
    }
    const gTax = Number(ariSheetOut.hst || 0);
    if (gTax > 0 && comm.doc.tax <= 0) {
      comm.doc.tax = gTax;
    }
    if (!comm.doc.docDate && typeof ariSheetOut.runDate === "string" && ariSheetOut.runDate) {
      comm.doc.docDate = ariSheetOut.runDate;
      comm.doc.dateConf = "high";
    }
    if (!comm.doc.dueDate && typeof ariSheetOut.dueDate === "string" && ariSheetOut.dueDate) {
      comm.doc.dueDate = ariSheetOut.dueDate;
    }
  } else if (effectiveKind === "ari_invoice") {
    ariInvoiceOut = extractAriInvoice(graph);
    if (!comm.doc.docNo && typeof ariInvoiceOut.invoiceNo === "string" && ariInvoiceOut.invoiceNo) {
      comm.doc.docNo = ariInvoiceOut.invoiceNo;
    }
    if (typeof ariInvoiceOut.beforeTax === "number" && ariInvoiceOut.beforeTax > 0 && comm.doc.subtotal <= 0) {
      comm.doc.subtotal = ariInvoiceOut.beforeTax;
    }
    if (typeof ariInvoiceOut.taxes === "number" && ariInvoiceOut.taxes > 0 && comm.doc.tax <= 0) {
      comm.doc.tax = ariInvoiceOut.taxes;
    }
    if (typeof ariInvoiceOut.total === "number" && ariInvoiceOut.total > 0 && comm.doc.total <= 0) {
      comm.doc.total = ariInvoiceOut.total;
      comm.doc.totalConf = "high";
    }
    if (!comm.doc.docDate && typeof ariInvoiceOut.invoiceDate === "string" && ariInvoiceOut.invoiceDate) {
      comm.doc.docDate = ariInvoiceOut.invoiceDate;
      comm.doc.dateConf = "high";
    }
    if (!comm.doc.dueDate && typeof ariInvoiceOut.dueDate === "string" && ariInvoiceOut.dueDate) {
      comm.doc.dueDate = ariInvoiceOut.dueDate;
    }
    if (!comm.doc.vendor || GOV_MASTHEAD_RE.test(comm.doc.vendor)) {
      comm.doc.vendor = /holman/i.test(graph.fullText) ? "Holman Fleet Services" : "ARI Financial Services Inc.";
      comm.doc.vendorConf = "high";
    }
  } else if (effectiveKind === "gas_receipt" || effectiveKind === "declaration") {
    const anyOcrDoc = graph.pages.some((p) => p.method === "ocr");
    fuelReceiptOut = extractAriReceiptValues(
      graph.fullText,
      effectiveKind === "declaration" ? "Declaration" : "Receipt",
      !anyOcrDoc,
    );
    if (fuelReceiptOut.station && (!comm.doc.vendor || VENDOR_TITLE_TRAP_RE.test(comm.doc.vendor))) {
      comm.doc.vendor = fuelReceiptOut.station;
      comm.doc.vendorConf = "medium";
    }
    if (fuelReceiptOut.total !== null && comm.doc.total <= 0) {
      comm.doc.total = fuelReceiptOut.total;
      comm.doc.totalConf = "medium";
    }
    if (fuelReceiptOut.hst !== null && comm.doc.tax <= 0) {
      comm.doc.tax = fuelReceiptOut.hst;
    }
    if (fuelReceiptOut.date && !comm.doc.docDate) {
      comm.doc.docDate = fuelReceiptOut.date;
      comm.doc.dateConf = "medium";
    }
  }
  if (extra?.cellRescues) {
    const cr = extra.cellRescues;
    const pickRescue = (k: string): string => {
      const e = cr[k];
      return e && e.conf >= 55 && e.value ? e.value.trim() : "";
    };
    const rTotal = pickRescue("total") || pickRescue("eiaAmount");
    if (rTotal && comm.doc.total <= 0) {
      const m = findMoney(rTotal)[0];
      if (m && m.v > 0) {
        comm.doc.total = m.v;
        comm.doc.totalConf = (cr.total?.conf ?? cr.eiaAmount?.conf ?? 0) >= 75 ? "high" : "medium";
      }
    }
    const rSub = pickRescue("subtotal");
    if (rSub && comm.doc.subtotal <= 0) {
      const m = findMoney(rSub)[0];
      if (m && m.v > 0) comm.doc.subtotal = m.v;
    }
    const rDate = pickRescue("docDate");
    if (rDate && !comm.doc.docDate) {
      const nd = normDate(rDate) || findDates(rDate)[0]?.iso || "";
      if (nd) {
        comm.doc.docDate = nd;
        comm.doc.dateConf = (cr.docDate?.conf ?? 0) >= 75 ? "high" : "medium";
      }
    }
    const rPo = pickRescue("poNumber");
    if (rPo && !comm.doc.docNo) {
      comm.doc.docNo = rPo.replace(/[^A-Z0-9\-\/]/gi, "");
    }
    if (formOut && formOut.data) {
      const fd = formOut.data;
      const fillForm = (key: string, val: string): void => {
        if (val && !fd[key]) fd[key] = val;
      };
      fillForm("fundCentre", pickRescue("fundCentre").replace(/[^A-Z0-9]/gi, ""));
      fillForm("costCentre", pickRescue("costCentre").replace(/[^A-Z0-9]/gi, ""));
      fillForm("fund", pickRescue("fund").replace(/[^A-Z0-9]/gi, ""));
      fillForm("uic", pickRescue("uic").replace(/[^A-Z0-9]/gi, ""));
      fillForm("gl", pickRescue("gl").replace(/[^0-9]/g, ""));
      fillForm("poNumber", rPo.replace(/[^A-Z0-9\-\/]/gi, ""));
      fillForm("requisitionNo", pickRescue("requisitionNo").replace(/[^A-Z0-9\-\/]/gi, ""));
      if (rDate) fillForm("issueDate", normDate(rDate) || findDates(rDate)[0]?.iso || "");
      const rEia = pickRescue("eiaAmount") || pickRescue("total");
      if (rEia && !fd.eiaAmount) {
        const m = findMoney(rEia)[0];
        if (m && m.v > 0) fd.eiaAmount = m.v.toFixed(2);
      }
      if (comm.doc.total > 0 && fd.total !== undefined && !fd.total) {
        fd.total = comm.doc.total.toFixed(2);
      }
      const fcParts = [fd.fundCentre, fd.costCentre, fd.fund, fd.gl, fd.fundsReservation, fd.line, fd.io].filter(Boolean);
      if (fcParts.length > 0 && !fd.finCode) fd.finCode = fcParts.join(" · ");
    }
    if (fuelReceiptOut) {
      const rLit = pickRescue("litres");
      if (rLit && fuelReceiptOut.litres === null) {
        const n = parseFloat(rLit.replace(/[^0-9.]/g, ""));
        if (Number.isFinite(n) && n > 0 && n < 1000) fuelReceiptOut.litres = n;
      }
      if (comm.doc.total > 0 && fuelReceiptOut.total === null) fuelReceiptOut.total = comm.doc.total;
      if (comm.doc.docDate && !fuelReceiptOut.date) fuelReceiptOut.date = comm.doc.docDate;
    }
  }
  const compatKind = is645 ? "form" : comm.doc.kind;
  return {
    effectiveKind,
    compatKind,
    effectiveConf,
    requestedKindMatch,
    is645,
    mlPred,
    mlOverride,
    comm,
    formOut,
    contractOut,
    ariSheetOut,
    ariInvoiceOut,
    fuelReceiptOut,
    allChecks,
  };
}
function buildEnvelope(
  graph: LayoutGraph,
  opts: V3Options,
  telemetry: V3Telemetry,
  extra?: {
    ariParts?: AriReceiptPartMeta[];
    samePageParts?: AriReceiptPartMeta[];
    totalPageCount?: number;
    splitCount?: number;
    nextPending?: number;
    stitchedNote?: string;
    pictureNote?: string;
    flags?: string;
    reviewCrops?: ReviewCrop[];
    cellRescues?: Record<string, CellRescueEntry>;
    visionStats?: ScanVisionStats;
    needsOcrPages?: number[];
  },
): Record<string, unknown> {
  const ari = ariOpOfFileName(opts.fileName);
  const msObj = {
    total: telemetry.totalMs,
    native: telemetry.nativeMs,
    vision: telemetry.visionMs,
    ocr: telemetry.ocrMs,
  };
  if (ari === "S") {
    const sheet = extractAriSheet(graph);
    return {
      schemaVersion: "3.0",
      engine: "v3-clean-sheet",
      ...sheet,
      ms: msObj,
      telemetry,
    };
  }
  if (ari === "I") {
    const inv = extractAriInvoice(graph);
    return {
      schemaVersion: "3.0",
      engine: "v3-clean-sheet",
      ...inv,
      ms: msObj,
      telemetry,
    };
  }
  if (ari === "R") {
    const items: AriReceiptPartMeta[] =
      extra?.ariParts && extra.ariParts.length > 0
        ? extra.ariParts
        : graph.pages.map((p) => ({
          page: p.page,
          method: p.method,
          conf: p.conf,
          text: fillBlankRunsWithFields(
            graph.pageText.get(p.page) || "",
            p.fields,
          ),
        }));
    const read: Record<string, unknown>[] = items.map(
      (item: AriReceiptPartMeta): Record<string, unknown> => {
        const txt: string = item.text.replace(/[ \t]+\n/g, "\n").trim();
        let kind = ariKindOf(txt);
        const words = ariWordScore(txt);
        const isOcr = /ocr/i.test(item.method);
        const origPage = graph.pages.find((p) => p.page === item.page);
        const subGraph: LayoutGraph =
          item.spans && item.spans.length > 0
            ? buildPartPageGraph(
                item.page,
                item.spans,
                item.width || origPage?.width || 612,
                item.height || origPage?.height || 792,
                isOcr ? "ocr" : "native",
                item.conf,
                txt,
                item.turned || 0,
              )
            : {
                pages: graph.pages.filter((p) => p.page === item.page),
                lines: graph.lines.filter((l) => l.page === item.page),
                pageLines: new Map([
                  [item.page, graph.pageLines.get(item.page) || []],
                ]),
                pageText: new Map([[item.page, txt]]),
                fullText: txt,
              };
        const mlPart = predictDocumentMl(subGraph);
        let mlWarning = "";
        if (mlPart && mlPart.prob >= 0.65) {
          if (kind === "Receipt" && mlPart.kind === "declaration" && mlPart.prob >= 0.7) {
            kind = "Declaration";
          } else if (kind === "Receipt" && mlPart.kind === "statement") {
            mlWarning = "looks_like_statement";
          } else if (kind === "Receipt" && mlPart.kind === "ari_invoice" && mlPart.prob >= 0.75) {
            mlWarning = "looks_like_ari_invoice";
          }
        }
        const entry: Record<string, unknown> = {
          page: item.page,
          method: item.method,
          conf: Math.round(item.conf),
          kind,
          words,
          chars: txt.length,
          text: txt.slice(0, 6000),
          flags: extra?.flags || "",
          q: words,
          retry: "",
        };
        if (mlPart) {
          entry.mlKind = mlPart.kind;
          entry.mlProb = mlPart.prob;
          if (mlWarning) entry.mlWarning = mlWarning;
        }
        if (item.part !== undefined) {
          entry.part = item.part;
          entry.parts = item.parts;
          entry.box = item.box || "";
          entry.turned = item.turned || 0;
        }
        if (kind === "Receipt" || kind === "Declaration") {
          const vals = extractAriReceiptValues(txt, kind, !isOcr);
          // Milestone 2 fallback for messy OCR picture receipts when regex misses key fields
          const fr = ML_FIELD_RANKER as CompactMlFieldRankerModel | null;
          const mlRescued: string[] = [];
          if (fr && (vals.total === null || !vals.date || vals.hst === null || !vals.station)) {
            const pKind = kind === "Declaration" ? "declaration" : "gas_receipt";
            if (vals.total === null || vals.hst === null) {
              const mCands = extractMoneyCandidates(subGraph, pKind, 0);
              if (vals.total === null) {
                const tr = scoreFieldCandidatesMl(fr.total, mCands, true);
                if (tr.best && tr.prob >= 0.45) {
                  vals.total = tr.best.value;
                  mlRescued.push("total");
                }
              }
              if (vals.hst === null) {
                const tx = scoreFieldCandidatesMl(fr.tax, mCands, true);
                if (tx.best && tx.prob >= 0.5 && (vals.total === null || tx.best.value < vals.total)) {
                  vals.hst = tx.best.value;
                  mlRescued.push("hst");
                }
              }
            }
            if (!vals.date) {
              const dr = scoreFieldCandidatesMl(fr.docDate, extractDocDateCandidates(subGraph, pKind), true);
              if (dr.best && dr.prob >= 0.45) {
                vals.date = dr.best.value.iso;
                mlRescued.push("date");
              }
            }
            if (!vals.station) {
              const vr = scoreFieldCandidatesMl(fr.vendor, extractVendorCandidates(subGraph, pKind), true);
              if (vr.best && vr.prob >= 0.5) {
                vals.station = vr.best.value;
                mlRescued.push("station");
              }
            }
          }
          if (mlRescued.length > 0) {
            vals.missing = vals.missing.filter((k) => !mlRescued.includes(k));
          }
          entry.vdate = vals.date;
          entry.vstation = vals.station;
          entry.vcard = vals.card4;
          entry.vtrans = vals.trans;
          entry.vsure = vals.sure.join(",");
          entry.vmissing = vals.missing.join(",");
          if (mlRescued.length > 0) entry.vmlRescued = mlRescued.join(",");
          if (vals.total !== null) entry.vtotal = vals.total;
          if (vals.litres !== null) entry.vlit = vals.litres;
          if (vals.price !== null) entry.vprice = vals.price;
          if (vals.hst !== null) entry.vhst = vals.hst;
        } else if (kind === "Sheet") {
          const partSheet = extractAriSheet(subGraph);
          entry.sheet = JSON.stringify(partSheet);
          entry.sheetRows = Array.isArray(partSheet.rows)
            ? partSheet.rows.length
            : 0;
        }
        if (item.pic) entry.pic = item.pic;
        return entry;
      },
    );
    const out: Record<string, unknown> = {
      schemaVersion: "3.0",
      engine: "v3-clean-sheet",
      ok: read.length > 0,
      version: "G4xG8 v3",
      ari: "receipt",
      pages: extra?.totalPageCount || graph.pages.length,
      stitched: extra?.stitchedNote || "",
      read,
      ms: msObj,
      telemetry,
    };
    if (extra?.splitCount !== undefined) out.split = extra.splitCount;
    if (extra?.nextPending !== undefined) out.next = extra.nextPending;
    const sheetParts: Record<string, unknown>[] = read.filter(
      (r) =>
        r.kind === "Sheet" &&
        !/ocr/i.test(String(r.method)) &&
        typeof r.sheet === "string",
    );
    if (sheetParts.length > 0) {
      out.joined = JSON.stringify(
        joinAriSheets(
          JSON.stringify({
            parts: sheetParts.map((sp) => ({
              name: opts.fileName.slice(6),
              page: sp.page,
              turn: 0,
              part: JSON.parse(String(sp.sheet)),
            })),
          }),
        ),
      );
    }
    return out;
  }
  let packetDocs: PacketDocument[] | undefined;
  let packetPageKinds: string[] | undefined;
  let primary: SegmentExtractionBundle;
  let samePageSplitTotal = extra?.splitCount;

  if (opts.profile === "auto" && graph.pages.length >= 1) {
    const partsByPage = new Map<number, AriReceiptPartMeta[]>();
    if (extra?.samePageParts && extra.samePageParts.length > 0) {
      for (const sp of extra.samePageParts) {
        const arr = partsByPage.get(sp.page) || [];
        arr.push(sp);
        partsByPage.set(sp.page, arr);
      }
    }
    for (const p of graph.pages) {
      if (partsByPage.has(p.page)) continue;
      const nativeParts = splitNativePageReceipts(p);
      if (nativeParts.length >= 2) {
        partsByPage.set(p.page, nativeParts);
      }
    }
    if (partsByPage.size > 0 && samePageSplitTotal === undefined) {
      let totParts = 0;
      for (const arr of partsByPage.values()) totParts += arr.length;
      samePageSplitTotal = totParts;
    }

    let baseSegments: PacketSegment[];
    if (graph.pages.length >= 2) {
      const packet = segmentPacketPages(graph);
      packetPageKinds = packet.pageKinds;
      baseSegments = packet.segments;
    } else {
      baseSegments = [{ pages: [graph.pages[0].page], kind: "", conf: "low" }];
    }

    type ExpandedUnit =
      | { kind: "pages"; pages: number[] }
      | { kind: "part"; page: number; part: AriReceiptPartMeta };
    const expanded: ExpandedUnit[] = [];
    for (const seg of baseSegments) {
      let run: number[] = [];
      for (const pNo of seg.pages) {
        const pParts = partsByPage.get(pNo);
        if (pParts && pParts.length >= 2) {
          if (run.length > 0) {
            expanded.push({ kind: "pages", pages: run });
            run = [];
          }
          for (const pt of pParts) expanded.push({ kind: "part", page: pNo, part: pt });
        } else {
          run.push(pNo);
        }
      }
      if (run.length > 0) expanded.push({ kind: "pages", pages: run });
    }

    if (expanded.length >= 2) {
      const segResults: SegmentExtractionBundle[] = [];
      packetDocs = [];
      for (let i = 0; i < expanded.length; i++) {
        const unit = expanded[i];
        let segGraph: LayoutGraph;
        let segPages: number[];
        let partMeta: AriReceiptPartMeta | undefined;
        if (unit.kind === "part") {
          partMeta = unit.part;
          segPages = [unit.page];
          const origP = graph.pages.find((p) => p.page === unit.page);
          segGraph = buildPartPageGraph(
            unit.page,
            partMeta.spans || [],
            partMeta.width || origP?.width || 612,
            partMeta.height || origP?.height || 792,
            /ocr/i.test(partMeta.method) ? "ocr" : "native",
            partMeta.conf,
            partMeta.text,
            partMeta.turned || 0,
          );
        } else {
          segPages = unit.pages;
          segGraph = buildSubGraph(graph.pages, unit.pages);
        }
        const segBundle = extractDocumentSegment(
          segGraph,
          opts,
          i === 0 ? extra : undefined,
        );
        segResults.push(segBundle);
        const segChars = segGraph.fullText.replace(/\s+/g, "").length;
        const pDoc: PacketDocument = {
          index: i + 1,
          pages: segPages,
          pageRange: formatPageRange(segPages),
          kind: segBundle.is645 ? "dnd645" : segBundle.effectiveKind,
          kindConf: segBundle.effectiveConf,
          ml: segBundle.mlPred
            ? {
                kind: segBundle.mlPred.kind,
                prob: segBundle.mlPred.prob,
                probs: segBundle.mlPred.probs,
                override: segBundle.mlOverride,
                modelVersion: segBundle.mlPred.modelVersion,
              }
            : null,
          vendor: segBundle.comm.doc.vendor,
          docNo: segBundle.comm.doc.docNo,
          docDate: segBundle.comm.doc.docDate,
          subtotal: segBundle.comm.doc.subtotal,
          tax: segBundle.comm.doc.tax,
          total: segBundle.comm.doc.total,
          chars: segChars,
          form: segBundle.formOut,
          contract: segBundle.contractOut,
          ariSheet: segBundle.ariSheetOut,
          ariInvoice: segBundle.ariInvoiceOut,
          fuelReceipt: segBundle.fuelReceiptOut,
          itemsCount: segBundle.comm.doc.items.length,
          text: segGraph.fullText.slice(0, 12000),
        };
        if (partMeta) {
          if (partMeta.part !== undefined) pDoc.part = partMeta.part;
          if (partMeta.parts !== undefined) pDoc.parts = partMeta.parts;
          if (partMeta.boxNorm) pDoc.box = partMeta.boxNorm;
          if (partMeta.turned) pDoc.turned = partMeta.turned;
          if (partMeta.pic) {
            const sep = partMeta.pic.indexOf(";");
            pDoc.cropPngB64 = sep >= 0 ? partMeta.pic.slice(sep + 1) : partMeta.pic;
          }
        }
        packetDocs.push(pDoc);
      }
      primary = segResults[0];
    } else {
      primary = extractDocumentSegment(graph, opts, extra, packetPageKinds);
    }
  } else {
    primary = extractDocumentSegment(graph, opts, extra);
  }

  const {
    compatKind,
    requestedKindMatch,
    mlPred,
    mlOverride,
    comm,
    formOut,
    contractOut,
    ariSheetOut,
    ariInvoiceOut,
    fuelReceiptOut,
    allChecks,
  } = primary;
  if (packetPageKinds && packetPageKinds.length === graph.pages.length) {
    comm.doc.pageKinds = packetPageKinds;
    comm.doc.pages = formatPageRange(graph.pages.map((p) => p.page));
  }
  let debugLayout: Record<string, unknown> | undefined;
  if (opts.returnCrops) {
    const p1 = graph.pages[0];
    const pw = Math.max(1, p1?.width || 612);
    const ph = Math.max(1, p1?.height || 792);
    const r3 = (v: number): number => Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
    const p1Spans = (p1?.spans || []).slice(0, 500).map((sp) => ({
      x: r3(sp.x / pw),
      y: r3(sp.y / ph),
      w: r3(sp.w / pw),
      h: r3(sp.h / ph),
      text: sp.text,
      conf: Math.round(sp.conf),
      source: sp.source,
    }));
    const p1Segs = buildPageSegments(graph).get(1) || [];
    const fieldBoxes: { field: string; value: string; x0: number; y0: number; x1: number; y1: number }[] = [];
    const addBox = (field: string, value: string, seg: SpatialSegment | undefined): void => {
      if (!seg) return;
      const hPt = Math.max(10, seg.fontSize * 1.25);
      fieldBoxes.push({
        field,
        value,
        x0: r3(seg.x0 / pw),
        y0: r3(Math.max(0, seg.y - hPt * 0.2) / ph),
        x1: r3(seg.x1 / pw),
        y1: r3((seg.y + hPt) / ph),
      });
    };
    if (comm.doc.vendor) {
      const vLow = comm.doc.vendor.toLowerCase();
      const vSeg =
        p1Segs.find((s) => s.text.toLowerCase().includes(vLow)) ||
        p1Segs.find((s) => vLow.includes(s.text.trim().toLowerCase()) && s.text.trim().length >= 5);
      addBox("vendor", comm.doc.vendor, vSeg);
    }
    if (comm.doc.docNo) {
      const dLow = comm.doc.docNo.toLowerCase();
      addBox("docNo", comm.doc.docNo, p1Segs.find((s) => s.text.toLowerCase().includes(dLow)));
    }
    if (comm.doc.docDate) {
      addBox(
        "docDate",
        comm.doc.docDate,
        p1Segs.find((s) => findDates(normKernedLabel(s.text)).some((d) => d.iso === comm.doc.docDate)),
      );
    }
    if (comm.doc.total > 0) {
      const totMatches = p1Segs.filter((s) => findMoney(s.text).some((m) => nearMoney(m.v, comm.doc.total, 0.01)));
      addBox("total", comm.doc.total.toFixed(2), totMatches[totMatches.length - 1]);
    }
    if (comm.doc.tax > 0) {
      const taxMatches = p1Segs.filter((s) => findMoney(s.text).some((m) => nearMoney(m.v, comm.doc.tax, 0.01)));
      addBox("tax", comm.doc.tax.toFixed(2), taxMatches[taxMatches.length - 1]);
    }
    debugLayout = {
      pages: graph.pages.map((p) => ({
        page: p.page,
        width: Math.round(p.width),
        height: Math.round(p.height),
        rotate: p.rotate || 0,
        method: p.method,
        conf: Math.round(p.conf),
      })),
      spans: p1Spans,
      fieldBoxes,
    };
  }
  const chars = graph.fullText.replace(/\s+/g, "").length;
  const ok =
    chars >= 20 ||
    (formOut !== null && formOut.known) ||
    (contractOut !== null &&
      !!(contractOut.soaNumber || contractOut.contractNumber));
  const envOut: Record<string, unknown> = {
    schemaVersion: "3.0",
    engine: "v3-clean-sheet",
    ok,
    version: "G4xG8 v3",
    profile: opts.profile,
    requestedKindMatch,
    docType: opts.profile === "auto" ? compatKind : opts.profile,
    ...comm.doc,
    kind: compatKind,
    ml: mlPred
      ? {
          kind: mlPred.kind,
          prob: mlPred.prob,
          probs: mlPred.probs,
          override: mlOverride,
          modelVersion: mlPred.modelVersion,
        }
      : null,
    chars,
    source: graph.pages.some((p) => p.method === "ocr")
      ? "ocr"
      : formOut && formOut.fields > 0
        ? "form+native"
        : "native",
    form: formOut,
    contract: contractOut,
    ariSheet: ariSheetOut,
    ariInvoice: ariInvoiceOut,
    fuelReceipt: fuelReceiptOut,
    checks: allChecks,
    email: null,
    slip: null,
    ms: msObj,
    telemetry,
  };
  if (debugLayout) envOut.debugLayout = debugLayout;
  if (packetDocs && packetDocs.length >= 2) {
    envOut.isPacket = true;
    envOut.packetDocCount = packetDocs.length;
    envOut.documents = packetDocs;
  }
  if (samePageSplitTotal !== undefined && samePageSplitTotal >= 2) {
    envOut.split = samePageSplitTotal;
  }
  if (extra?.needsOcrPages && extra.needsOcrPages.length > 0) {
    envOut.needsOcrPages = extra.needsOcrPages;
  }
  if (extra?.reviewCrops && extra.reviewCrops.length > 0) {
    envOut.reviewCrops = extra.reviewCrops;
    envOut.needsReview = true;
  }
  if (extra?.visionStats) {
    envOut.vision = extra.visionStats;
  }
  return envOut;
}
class PdfName {
  readonly v: string;
  constructor(v: string) {
    this.v = v;
  }
}
class PdfRef {
  readonly obj: number;
  readonly gen: number;
  constructor(obj: number, gen: number) {
    this.obj = obj;
    this.gen = gen;
  }
}
class PdfStr {
  readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
  }
}
class PdfDict {
  readonly m: Map<string, PdfVal>;
  constructor(m?: Map<string, PdfVal>) {
    this.m = m || new Map<string, PdfVal>();
  }
  get(k: string): PdfVal {
    return this.m.get(k) ?? null;
  }
  has(k: string): boolean {
    return this.m.has(k);
  }
}
class PdfStream {
  readonly dict: PdfDict;
  readonly raw: Uint8Array;
  readonly objNum: number;
  readonly genNum: number;
  constructor(dict: PdfDict, raw: Uint8Array, objNum: number, genNum = 0) {
    this.dict = dict;
    this.raw = raw;
    this.objNum = objNum;
    this.genNum = genNum;
  }
}
class PdfOp {
  readonly op: string;
  constructor(op: string) {
    this.op = op;
  }
}
type PdfVal =
  | null
  | boolean
  | number
  | PdfName
  | PdfRef
  | PdfStr
  | PdfDict
  | PdfStream
  | PdfOp
  | PdfVal[];
const CH_WS = /* @__PURE__ */ (() => {
  const t = new Uint8Array(256);
  t[0] = t[9] = t[10] = t[12] = t[13] = t[32] = 1;
  return t;
})();
const CH_DELIM = /* @__PURE__ */ (() => {
  const t = new Uint8Array(256);
  for (const ch of "()<>[]{}/%") t[ch.charCodeAt(0)] = 1;
  return t;
})();
const PDF_DOC_HIGH: Record<number, number> = {
  0x80: 0x2022,
  0x81: 0x2020,
  0x82: 0x2021,
  0x83: 0x2026,
  0x84: 0x2014,
  0x85: 0x2013,
  0x86: 0x0192,
  0x87: 0x2044,
  0x88: 0x2039,
  0x89: 0x203a,
  0x8a: 0x2212,
  0x8b: 0x2030,
  0x8c: 0x201e,
  0x8d: 0x201c,
  0x8e: 0x201d,
  0x8f: 0x2018,
  0x90: 0x2019,
  0x91: 0x201a,
  0x92: 0x2122,
  0x93: 0xfb01,
  0x94: 0xfb02,
  0x95: 0x0141,
  0x96: 0x0152,
  0x97: 0x0160,
  0x98: 0x0178,
  0x99: 0x017d,
  0x9a: 0x0131,
  0x9b: 0x0142,
  0x9c: 0x0153,
  0x9d: 0x0161,
  0x9e: 0x017e,
  0xa0: 0x20ac,
};
function decodePdfTextBytes(b: Uint8Array): string {
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    let s = "";
    for (let i = 2; i + 1 < b.length; i += 2) {
      const code = (b[i] << 8) | b[i + 1];
      if (code === 0) continue;
      s += String.fromCharCode(code);
    }
    return s;
  }
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
    let s = "";
    for (let i = 3; i < b.length; i++) s += String.fromCharCode(b[i]);
    return s;
  }
  let s = "";
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (PDF_DOC_HIGH[c] !== undefined)
      s += String.fromCharCode(PDF_DOC_HIGH[c]);
    else s += String.fromCharCode(c);
  }
  return s;
}
class PdfLexer {
  readonly b: Uint8Array;
  p: number;
  readonly end: number;
  constructor(b: Uint8Array, start = 0, end = b.length) {
    this.b = b;
    this.p = start;
    this.end = end;
  }
  skipWS(): void {
    const b = this.b;
    while (this.p < this.end) {
      const c = b[this.p];
      if (CH_WS[c]) {
        this.p++;
      } else if (c === 37) {
        // '%' comment
        while (this.p < this.end && b[this.p] !== 10 && b[this.p] !== 13)
          this.p++;
      } else {
        break;
      }
    }
  }
  peekByte(): number {
    this.skipWS();
    return this.p < this.end ? this.b[this.p] : -1;
  }
  readWord(): string {
    const b = this.b;
    const s = this.p;
    while (this.p < this.end && !CH_WS[b[this.p]] && !CH_DELIM[b[this.p]])
      this.p++;
    return latin1(b, s, this.p);
  }
  private readLiteralString(): PdfStr {
    const b = this.b;
    this.p++;
    const out: number[] = [];
    let depth = 1;
    while (this.p < this.end) {
      let c = b[this.p++];
      if (c === 92) {
        if (this.p >= this.end) break;
        c = b[this.p++];
        if (c === 110) out.push(10);
        else if (c === 114) out.push(13);
        else if (c === 116) out.push(9);
        else if (c === 98) out.push(8);
        else if (c === 102) out.push(12);
        else if (c === 13) {
          if (this.p < this.end && b[this.p] === 10) this.p++;
        } else if (c === 10) {
          /* escaped newline */
        } else if (c >= 48 && c <= 55) {
          let oct = c - 48;
          for (
            let k = 0;
            k < 2 && this.p < this.end && b[this.p] >= 48 && b[this.p] <= 55;
            k++
          ) {
            oct = (oct << 3) | (b[this.p++] - 48);
          }
          out.push(oct & 0xff);
        } else {
          out.push(c);
        }
      } else if (c === 40) {
        depth++;
        out.push(c);
      } else if (c === 41) {
        if (--depth === 0) break;
        out.push(c);
      } else if (c === 13) {
        out.push(10);
        if (this.p < this.end && b[this.p] === 10) this.p++;
      } else {
        out.push(c);
      }
    }
    return new PdfStr(new Uint8Array(out));
  }
  private readHexString(): PdfStr {
    const b = this.b;
    this.p++;
    const out: number[] = [];
    let hi = -1;
    while (this.p < this.end) {
      const c = b[this.p++];
      if (c === 62) break;
      let v = -1;
      if (c >= 48 && c <= 57) v = c - 48;
      else if (c >= 65 && c <= 70) v = c - 55;
      else if (c >= 97 && c <= 102) v = c - 87;
      if (v < 0) continue;
      if (hi < 0) hi = v;
      else {
        out.push((hi << 4) | v);
        hi = -1;
      }
    }
    if (hi >= 0) out.push(hi << 4);
    return new PdfStr(new Uint8Array(out));
  }
  private readName(): PdfName {
    const b = this.b;
    this.p++;
    let s = "";
    while (this.p < this.end && !CH_WS[b[this.p]] && !CH_DELIM[b[this.p]]) {
      const c = b[this.p++];
      if (c === 35 && this.p + 1 < this.end) {
        const v = parseInt(latin1(b, this.p, this.p + 2), 16);
        if (Number.isFinite(v)) {
          s += String.fromCharCode(v);
          this.p += 2;
          continue;
        }
      }
      s += String.fromCharCode(c);
    }
    return new PdfName(s);
  }
  readObject(depth = 0): PdfVal {
    if (depth > 80) throw new Error("pdf_nesting");
    this.skipWS();
    if (this.p >= this.end) return new PdfOp("EOF");
    const b = this.b;
    const c = b[this.p];
    if (c === 47) return this.readName();
    if (c === 40) return this.readLiteralString();
    if (c === 60) {
      if (this.p + 1 < this.end && b[this.p + 1] === 60) {
        this.p += 2;
        const d = new PdfDict();
        for (; ;) {
          this.skipWS();
          if (this.p >= this.end) break;
          if (
            b[this.p] === 62 &&
            this.p + 1 < this.end &&
            b[this.p + 1] === 62
          ) {
            this.p += 2;
            break;
          }
          const k = this.readObject(depth + 1);
          if (k instanceof PdfName) {
            const v = this.readObject(depth + 1);
            if (v instanceof PdfOp) {
              if (v.op === ">>" || v.op === "EOF") break;
              d.m.set(k.v, null);
              continue;
            }
            d.m.set(k.v, v);
          } else if (
            k instanceof PdfOp &&
            (k.op === "EOF" || k.op === "endobj" || k.op === "stream")
          ) {
            break;
          }
        }
        return d;
      }
      return this.readHexString();
    }
    if (c === 91) {
      this.p++;
      const arr: PdfVal[] = [];
      for (; ;) {
        this.skipWS();
        if (this.p >= this.end) break;
        if (b[this.p] === 93) {
          this.p++;
          break;
        }
        const v = this.readObject(depth + 1);
        if (v instanceof PdfOp) {
          if (v.op === "R" && arr.length >= 2) {
            const g = arr.pop();
            const n = arr.pop();
            if (typeof n === "number" && typeof g === "number") {
              arr.push(new PdfRef(n, g));
              continue;
            }
          }
          if (v.op === "EOF" || v.op === "endobj") break;
          continue;
        }
        arr.push(v);
      }
      return arr;
    }
    if (c === 62 && this.p + 1 < this.end && b[this.p + 1] === 62) {
      this.p += 2;
      return new PdfOp(">>");
    }
    if (c === 93 || c === 41 || c === 62 || c === 123 || c === 125) {
      this.p++;
      return new PdfOp(String.fromCharCode(c));
    }
    const tok = this.readWord();
    if (!tok) {
      this.p++;
      return new PdfOp("?");
    }
    if (tok === "true") return true;
    if (tok === "false") return false;
    if (tok === "null") return null;
    const c0 = tok.charCodeAt(0);
    if ((c0 >= 48 && c0 <= 57) || c0 === 45 || c0 === 43 || c0 === 46) {
      const n = Number(tok);
      if (Number.isFinite(n)) {
        if (/^\d+$/.test(tok)) {
          const save = this.p;
          this.skipWS();
          const gTok = this.readWord();
          if (/^\d+$/.test(gTok)) {
            this.skipWS();
            const rTok = this.readWord();
            if (rTok === "R") return new PdfRef(n, Number(gTok));
          }
          this.p = save;
        }
        return n;
      }
    }
    return new PdfOp(tok);
  }
}
interface PdfPageNode {
  pageNo: number;
  dict: PdfDict;
  mediaBox: [number, number, number, number];
  cropBox: [number, number, number, number];
  rotate: number;
  resources: PdfDict;
}
interface DecodedStream {
  data: Uint8Array;
  terminalFilter: string;
  parms: Record<string, number | boolean>;
}
function decodeAsciiHex(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let hi = -1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === 62) break;
    let v = -1;
    if (c >= 48 && c <= 57) v = c - 48;
    else if (c >= 65 && c <= 70) v = c - 55;
    else if (c >= 97 && c <= 102) v = c - 87;
    if (v < 0) continue;
    if (hi < 0) hi = v;
    else {
      out.push((hi << 4) | v);
      hi = -1;
    }
  }
  if (hi >= 0) out.push(hi << 4);
  return new Uint8Array(out);
}
function decodeAscii85(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  const grp = [0, 0, 0, 0, 0];
  let cnt = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === 126 && i + 1 < src.length && src[i + 1] === 62) break; // ~>
    if (c <= 32) continue;
    if (c === 122 && cnt === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    if (c < 33 || c > 117) continue;
    grp[cnt++] = c - 33;
    if (cnt === 5) {
      let v =
        (((grp[0] * 85 + grp[1]) * 85 + grp[2]) * 85 + grp[3]) * 85 + grp[4];
      out.push(
        (v >>> 24) & 0xff,
        (v >>> 16) & 0xff,
        (v >>> 8) & 0xff,
        v & 0xff,
      );
      cnt = 0;
    }
  }
  if (cnt > 1) {
    for (let k = cnt; k < 5; k++) grp[k] = 84;
    let v =
      (((grp[0] * 85 + grp[1]) * 85 + grp[2]) * 85 + grp[3]) * 85 + grp[4];
    for (let k = 0; k < cnt - 1; k++) out.push((v >>> (24 - k * 8)) & 0xff);
  }
  return new Uint8Array(out);
}
function decodeRunLength(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < src.length) {
    const len = src[i++];
    if (len === 128) break;
    if (len < 128) {
      const count = len + 1;
      for (let k = 0; k < count && i < src.length; k++) out.push(src[i++]);
    } else if (i < src.length) {
      const v = src[i++];
      const count = 257 - len;
      for (let k = 0; k < count; k++) out.push(v);
    }
  }
  return new Uint8Array(out);
}
const PDF_STD_PAD = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);
const MD5_SHIFT = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = /* @__PURE__ */ (() => {
  const k = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  return k;
})();
function md5Bytes(msg: Uint8Array): Uint8Array {
  const len = msg.length;
  const padLen = (((len + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, (len << 3) >>> 0, true);
  dv.setUint32(padLen - 4, (len >>> 29) >>> 0, true);
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < padLen; off += 64) {
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) & 15;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) & 15;
      }
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
      const s = MD5_SHIFT[i];
      const rot = ((sum << s) | (sum >>> (32 - s))) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, a0, true);
  odv.setUint32(4, b0, true);
  odv.setUint32(8, c0, true);
  odv.setUint32(12, d0, true);
  return out;
}
function rc4Crypt(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  let j = 0;
  const klen = key.length;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % klen]) & 255;
    const t = s[i];
    s[i] = s[j];
    s[j] = t;
  }
  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    const t = s[i];
    s[i] = s[j];
    s[j] = t;
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}
const AES_SBOX = new Uint8Array([
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]);
const AES_INV_SBOX = /* @__PURE__ */ (() => {
  const inv = new Uint8Array(256);
  for (let i = 0; i < 256; i++) inv[AES_SBOX[i]] = i;
  return inv;
})();
const AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];
function aesMul(a: number, b: number): number {
  let p = 0;
  let aa = a;
  let bb = b;
  for (let i = 0; i < 8; i++) {
    if (bb & 1) p ^= aa;
    const hi = aa & 0x80;
    aa = (aa << 1) & 0xff;
    if (hi) aa ^= 0x1b;
    bb >>= 1;
  }
  return p;
}
function aes128ExpandKey(key: Uint8Array): Uint8Array {
  const rk = new Uint8Array(176);
  rk.set(key.subarray(0, 16));
  for (let i = 16, r = 0; i < 176; i += 4) {
    let t0 = rk[i - 4];
    let t1 = rk[i - 3];
    let t2 = rk[i - 2];
    let t3 = rk[i - 1];
    if ((i & 15) === 0) {
      const tmp = t0;
      t0 = AES_SBOX[t1] ^ AES_RCON[r++];
      t1 = AES_SBOX[t2];
      t2 = AES_SBOX[t3];
      t3 = AES_SBOX[tmp];
    }
    rk[i] = rk[i - 16] ^ t0;
    rk[i + 1] = rk[i - 15] ^ t1;
    rk[i + 2] = rk[i - 14] ^ t2;
    rk[i + 3] = rk[i - 13] ^ t3;
  }
  return rk;
}
function aes128DecryptBlock(rk: Uint8Array, inp: Uint8Array, inOff: number, out: Uint8Array, outOff: number): void {
  const s = new Uint8Array(16);
  for (let i = 0; i < 16; i++) s[i] = inp[inOff + i] ^ rk[160 + i];
  for (let round = 9; round >= 0; round--) {
    // InvShiftRows
    let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
    // InvSubBytes + AddRoundKey
    const kOff = round * 16;
    for (let i = 0; i < 16; i++) s[i] = AES_INV_SBOX[s[i]] ^ rk[kOff + i];
    // InvMixColumns (all rounds except round 0)
    if (round > 0) {
      for (let c = 0; c < 4; c++) {
        const j = c * 4;
        const a0 = s[j], a1 = s[j + 1], a2 = s[j + 2], a3 = s[j + 3];
        s[j] = aesMul(a0, 14) ^ aesMul(a1, 11) ^ aesMul(a2, 13) ^ aesMul(a3, 9);
        s[j + 1] = aesMul(a0, 9) ^ aesMul(a1, 14) ^ aesMul(a2, 11) ^ aesMul(a3, 13);
        s[j + 2] = aesMul(a0, 13) ^ aesMul(a1, 9) ^ aesMul(a2, 14) ^ aesMul(a3, 11);
        s[j + 3] = aesMul(a0, 11) ^ aesMul(a1, 13) ^ aesMul(a2, 9) ^ aesMul(a3, 14);
      }
    }
  }
  out.set(s, outOff);
}
function aes128CbcDecrypt(key: Uint8Array, ivAndCipher: Uint8Array): Uint8Array {
  if (ivAndCipher.length <= 16) return new Uint8Array(0);
  const cipherLen = Math.floor((ivAndCipher.length - 16) / 16) * 16;
  if (cipherLen <= 0) return new Uint8Array(0);
  const rk = aes128ExpandKey(key);
  const out = new Uint8Array(cipherLen);
  const block = new Uint8Array(16);
  for (let off = 0; off < cipherLen; off += 16) {
    aes128DecryptBlock(rk, ivAndCipher, 16 + off, block, 0);
    for (let i = 0; i < 16; i++) {
      out[off + i] = block[i] ^ ivAndCipher[off + i];
    }
  }
  const pad = out[cipherLen - 1];
  if (pad >= 1 && pad <= 16 && pad <= cipherLen) {
    let validPad = true;
    for (let i = 1; i <= pad; i++) {
      if (out[cipherLen - i] !== pad) {
        validPad = false;
        break;
      }
    }
    if (validPad) return out.subarray(0, cipherLen - pad);
  }
  return out;
}
type PdfCryptMethod = "none" | "rc4" | "aes128";
class PdfSecurityHandler {
  readonly fileKey: Uint8Array;
  readonly keyLen: number;
  readonly stmMethod: PdfCryptMethod;
  readonly strMethod: PdfCryptMethod;
  readonly encryptMetadata: boolean;
  constructor(
    fileKey: Uint8Array,
    stmMethod: PdfCryptMethod,
    strMethod: PdfCryptMethod,
    encryptMetadata: boolean,
  ) {
    this.fileKey = fileKey;
    this.keyLen = fileKey.length;
    this.stmMethod = stmMethod;
    this.strMethod = strMethod;
    this.encryptMetadata = encryptMetadata;
  }
  static fromDocument(doc: PdfDocument, encDict: PdfDict): PdfSecurityHandler {
    const filter = doc.nameOf(encDict.get("Filter")) || "Standard";
    if (filter !== "Standard") {
      throw new Error(`encrypted_pdf_unsupported_filter_${filter}`);
    }
    const v = doc.numOf(encDict.get("V"), 0);
    const r = doc.numOf(encDict.get("R"), 2);
    if (v >= 5 || r >= 5) {
      throw new Error("encrypted_pdf_aes256_unsupported");
    }
    if (v !== 1 && v !== 2 && v !== 4) {
      throw new Error(`encrypted_pdf_unsupported_v${v}`);
    }
    const rawMeta = doc.resolve(encDict.get("EncryptMetadata"));
    const encryptMetadata = typeof rawMeta === "boolean" ? rawMeta : true;
    const cfDict = doc.dictOf(encDict.get("CF"));
    const resolveMethod = (cfName: string): { method: PdfCryptMethod; bits: number } => {
      if (v < 4) return { method: "rc4", bits: doc.numOf(encDict.get("Length"), v === 1 ? 40 : 128) };
      if (!cfName || cfName === "Identity") return { method: "none", bits: 128 };
      const sub = cfDict ? doc.dictOf(cfDict.get(cfName)) : null;
      const cfm = sub ? doc.nameOf(sub.get("CFM")) : "";
      const subLen = sub ? doc.numOf(sub.get("Length"), 16) : 16;
      const bits = subLen <= 32 ? subLen * 8 : subLen;
      if (cfm === "AESV2") return { method: "aes128", bits };
      if (cfm === "V2") return { method: "rc4", bits };
      if (cfm === "None") return { method: "none", bits };
      throw new Error(`encrypted_pdf_unsupported_cfm_${cfm}`);
    };
    const stmF = resolveMethod(doc.nameOf(encDict.get("StmF")));
    const strF = resolveMethod(doc.nameOf(encDict.get("StrF")));
    const bits = doc.numOf(encDict.get("Length"), stmF.bits || 40);
    const keyLen = Math.max(5, Math.min(16, Math.floor(bits / 8)));
    const oObj = doc.resolve(encDict.get("O"));
    const uObj = doc.resolve(encDict.get("U"));
    const oBytes = oObj instanceof PdfStr ? oObj.b : new Uint8Array(0);
    const uBytes = uObj instanceof PdfStr ? uObj.b : new Uint8Array(0);
    const pVal = doc.numOf(encDict.get("P"), 0) | 0;
    const idArr = doc.arrOf(doc.trailer.get("ID"));
    const id0 = idArr.length > 0 && idArr[0] instanceof PdfStr ? idArr[0].b : new Uint8Array(0);
    const extraMeta = r >= 4 && !encryptMetadata ? 4 : 0;
    const seed = new Uint8Array(32 + oBytes.length + 4 + id0.length + extraMeta);
    let pos = 0;
    seed.set(PDF_STD_PAD, pos); pos += 32;
    seed.set(oBytes, pos); pos += oBytes.length;
    seed[pos++] = pVal & 0xff;
    seed[pos++] = (pVal >>> 8) & 0xff;
    seed[pos++] = (pVal >>> 16) & 0xff;
    seed[pos++] = (pVal >>> 24) & 0xff;
    seed.set(id0, pos); pos += id0.length;
    if (extraMeta) {
      seed[pos++] = 0xff; seed[pos++] = 0xff; seed[pos++] = 0xff; seed[pos++] = 0xff;
    }
    let hash = md5Bytes(seed);
    if (r >= 3) {
      for (let i = 0; i < 50; i++) hash = md5Bytes(hash.subarray(0, keyLen));
    }
    const fileKey = hash.subarray(0, keyLen);
    // Verify empty user password against /U
    let matched = false;
    if (r === 2) {
      const check = rc4Crypt(fileKey, PDF_STD_PAD);
      matched = uBytes.length >= 32;
      for (let i = 0; matched && i < 32; i++) {
        if (check[i] !== uBytes[i]) matched = false;
      }
    } else {
      const uSeed = new Uint8Array(32 + id0.length);
      uSeed.set(PDF_STD_PAD, 0);
      uSeed.set(id0, 32);
      let check = rc4Crypt(fileKey, md5Bytes(uSeed));
      const tmpK = new Uint8Array(keyLen);
      for (let i = 1; i <= 19; i++) {
        for (let b = 0; b < keyLen; b++) tmpK[b] = fileKey[b] ^ i;
        check = rc4Crypt(tmpK, check);
      }
      matched = uBytes.length >= 16;
      for (let i = 0; matched && i < 16; i++) {
        if (check[i] !== uBytes[i]) matched = false;
      }
    }
    if (!matched) {
      throw new Error("encrypted_pdf_password_required");
    }
    return new PdfSecurityHandler(fileKey, stmF.method, strF.method, encryptMetadata);
  }
  decryptBytes(
    data: Uint8Array,
    objNum: number,
    genNum: number,
    method: PdfCryptMethod,
  ): Uint8Array {
    if (method === "none" || data.length === 0) return data;
    const isAes = method === "aes128";
    const keyInput = new Uint8Array(this.keyLen + 5 + (isAes ? 4 : 0));
    keyInput.set(this.fileKey, 0);
    let p = this.keyLen;
    keyInput[p++] = objNum & 0xff;
    keyInput[p++] = (objNum >>> 8) & 0xff;
    keyInput[p++] = (objNum >>> 16) & 0xff;
    keyInput[p++] = genNum & 0xff;
    keyInput[p++] = (genNum >>> 8) & 0xff;
    if (isAes) {
      keyInput[p++] = 0x73; // 's'
      keyInput[p++] = 0x41; // 'A'
      keyInput[p++] = 0x6c; // 'l'
      keyInput[p++] = 0x54; // 'T'
    }
    const objKeyLen = Math.min(this.keyLen + 5, 16);
    const objKey = md5Bytes(keyInput).subarray(0, objKeyLen);
    return isAes ? aes128CbcDecrypt(objKey, data) : rc4Crypt(objKey, data);
  }
}
class PdfDocument {
  readonly b: Uint8Array;
  private readonly objOffs = new Map<number, number>();
  private readonly objStmLoc = new Map<
    number,
    { stmObj: number; idx: number }
  >();
  private readonly cache = new Map<number, PdfVal>();
  private readonly objStmCache = new Map<number, Map<number, PdfVal>>();
  trailer: PdfDict = new PdfDict();
  private sec: PdfSecurityHandler | null = null;
  private encryptObjNum = -1;
  constructor(b: Uint8Array) {
    this.b = b;
  }
  open(): void {
    const hdr = latin1(this.b, 0, Math.min(1024, this.b.length));
    if (!hdr.includes("%PDF-")) throw new Error("not_pdf");
    const sx = this.findStartXref();
    if (sx > 0) {
      try {
        this.loadXrefChain(sx);
      } catch {
        this.scanObjectsFallback();
      }
    }
    if (this.objOffs.size === 0 && this.objStmLoc.size === 0) {
      this.scanObjectsFallback();
    }
    this.initSecurity();
  }
  private initSecurity(): void {
    const encRaw = this.trailer.get("Encrypt");
    if (!encRaw) return;
    if (encRaw instanceof PdfRef) this.encryptObjNum = encRaw.obj;
    const encDict = this.dictOf(encRaw);
    if (!encDict) return;
    this.sec = PdfSecurityHandler.fromDocument(this, encDict);
    // Clear any objects cached before decryption was initialized (except /Encrypt)
    for (const k of Array.from(this.cache.keys())) {
      if (k !== this.encryptObjNum) this.cache.delete(k);
    }
    this.objStmCache.clear();
  }
  private decryptVal(val: PdfVal, objNum: number, genNum: number): PdfVal {
    if (!this.sec || this.sec.strMethod === "none") return val;
    if (val instanceof PdfStr) {
      return new PdfStr(
        this.sec.decryptBytes(val.b, objNum, genNum, this.sec.strMethod),
      );
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        val[i] = this.decryptVal(val[i], objNum, genNum);
      }
      return val;
    }
    if (val instanceof PdfDict) {
      for (const [k, v] of Array.from(val.m.entries())) {
        val.m.set(k, this.decryptVal(v, objNum, genNum));
      }
      return val;
    }
    return val;
  }
  private findStartXref(): number {
    const tailStart = Math.max(0, this.b.length - 4096);
    const tail = latin1(this.b, tailStart, this.b.length);
    const idx = tail.lastIndexOf("startxref");
    if (idx < 0) return -1;
    const m = /startxref\s+(\d+)/.exec(tail.slice(idx));
    return m ? parseInt(m[1], 10) : -1;
  }
  private loadXrefChain(startOff: number): void {
    let off = startOff;
    const seen = new Set<number>();
    let first = true;
    while (off > 0 && off < this.b.length && !seen.has(off)) {
      seen.add(off);
      const lex = new PdfLexer(this.b, off, this.b.length);
      lex.skipWS();
      const head = latin1(this.b, lex.p, Math.min(this.b.length, lex.p + 16));
      if (head.startsWith("xref")) {
        const tr = this.parseClassicXref(lex.p);
        if (first) {
          this.trailer = tr;
          first = false;
        }
        const prev = this.numOf(tr.get("Prev"), 0);
        const hyb = this.numOf(tr.get("XRefStm"), 0);
        if (hyb > 0 && !seen.has(hyb)) {
          try {
            this.parseXrefStream(hyb, false);
          } catch {
            /* ignore */
          }
        }
        off = prev;
      } else {
        const tr = this.parseXrefStream(lex.p, first);
        if (first) {
          this.trailer = tr;
          first = false;
        }
        off = this.numOf(tr.get("Prev"), 0);
      }
    }
  }
  private parseClassicXref(off: number): PdfDict {
    const lex = new PdfLexer(this.b, off, this.b.length);
    lex.readWord(); // "xref"
    for (; ;) {
      lex.skipWS();
      const w = lex.readWord();
      if (!w || w === "trailer") break;
      const startObj = parseInt(w, 10);
      lex.skipWS();
      const count = parseInt(lex.readWord(), 10);
      if (!Number.isFinite(startObj) || !Number.isFinite(count)) break;
      for (let i = 0; i < count; i++) {
        lex.skipWS();
        const oStr = lex.readWord();
        lex.skipWS();
        lex.readWord(); // gen
        lex.skipWS();
        const st = lex.readWord();
        const objOffset = parseInt(oStr, 10);
        const objNum = startObj + i;
        if (st === "n" && objOffset > 0 && !this.objOffs.has(objNum)) {
          this.objOffs.set(objNum, objOffset);
        }
      }
    }
    const tr = lex.readObject(0);
    return tr instanceof PdfDict ? tr : new PdfDict();
  }
  private parseXrefStream(off: number, setTrailer: boolean): PdfDict {
    const parsed = this.readIndirectAt(off);
    const stm = parsed instanceof PdfStream ? parsed : null;
    if (!stm) throw new Error("bad_xref_stm");
    if (setTrailer) this.trailer = stm.dict;
    const dec = this.decodeStream(stm).data;
    const wArr = this.arrOf(stm.dict.get("W")).map((x) => this.numOf(x, 0));
    const w0 = wArr[0] ?? 1;
    const w1 = wArr[1] ?? 0;
    const w2 = wArr[2] ?? 0;
    const recLen = w0 + w1 + w2;
    const size = this.numOf(stm.dict.get("Size"), 0);
    const idxRaw = this.arrOf(stm.dict.get("Index"));
    const ranges: number[] =
      idxRaw.length >= 2 ? idxRaw.map((x) => this.numOf(x, 0)) : [0, size];
    const readUintBE = (buf: Uint8Array, pos: number, len: number): number => {
      let v = 0;
      for (let i = 0; i < len; i++) v = v * 256 + buf[pos + i];
      return v;
    };
    let p = 0;
    for (let r = 0; r + 1 < ranges.length; r += 2) {
      const base = ranges[r];
      const count = ranges[r + 1];
      for (let i = 0; i < count && p + recLen <= dec.length; i++) {
        const t = w0 === 0 ? 1 : readUintBE(dec, p, w0);
        const f1 = readUintBE(dec, p + w0, w1);
        const f2 = readUintBE(dec, p + w0 + w1, w2);
        const objNum = base + i;
        if (t === 1 && f1 > 0 && !this.objOffs.has(objNum)) {
          this.objOffs.set(objNum, f1);
        } else if (
          t === 2 &&
          !this.objOffs.has(objNum) &&
          !this.objStmLoc.has(objNum)
        ) {
          this.objStmLoc.set(objNum, { stmObj: f1, idx: f2 });
        }
        p += recLen;
      }
    }
    return stm.dict;
  }
  private scanObjectsFallback(): void {
    const b = this.b;
    const n = b.length;
    for (let i = 0; i < n - 8; i++) {
      if (b[i] < 48 || b[i] > 57) continue;
      if (i > 0 && b[i - 1] !== 10 && b[i - 1] !== 13 && b[i - 1] !== 32)
        continue;
      const snip = latin1(b, i, Math.min(n, i + 32));
      const m = /^(\d{1,7})\s+(\d{1,4})\s+obj\b/.exec(snip);
      if (m) {
        const num = parseInt(m[1], 10);
        if (!this.objOffs.has(num)) this.objOffs.set(num, i);
        i += m[0].length;
      }
    }
    for (let i = Math.max(0, n - 8192); i < n - 7; i++) {
      if (b[i] === 116 && latin1(b, i, i + 7) === "trailer") {
        const lex = new PdfLexer(b, i + 7, n);
        const tr = lex.readObject(0);
        if (tr instanceof PdfDict) {
          this.trailer = tr;
          break;
        }
      }
    }
    if (!this.trailer.has("Root")) {
      for (const objNum of Array.from(this.objOffs.keys())) {
        const v = this.get(new PdfRef(objNum, 0));
        if (v instanceof PdfDict && this.nameOf(v.get("Type")) === "Catalog") {
          this.trailer.m.set("Root", new PdfRef(objNum, 0));
          break;
        }
      }
    }
  }
  private readIndirectAt(off: number): PdfVal {
    const lex = new PdfLexer(this.b, off, this.b.length);
    const num = lex.readObject(0);
    const gen = lex.readObject(0);
    const op = lex.readObject(0);
    const objNum = typeof num === "number" ? num : 0;
    const genNum = typeof gen === "number" ? gen : 0;
    if (!(op instanceof PdfOp) || op.op !== "obj") return null;
    let val = lex.readObject(0);
    lex.skipWS();
    const isStream =
      val instanceof PdfDict &&
      latin1(this.b, lex.p, Math.min(this.b.length, lex.p + 6)) === "stream";
    if (this.sec && objNum !== this.encryptObjNum) {
      const dictType =
        val instanceof PdfDict && val.get("Type") instanceof PdfName
          ? (val.get("Type") as PdfName).v
          : "";
      const skipDictDecrypt =
        dictType === "XRef" ||
        (dictType === "Metadata" && !this.sec.encryptMetadata);
      if (!skipDictDecrypt) {
        val = this.decryptVal(val, objNum, genNum);
      }
    }
    if (isStream && val instanceof PdfDict) {
      lex.p += 6;
      if (this.b[lex.p] === 13 && this.b[lex.p + 1] === 10) lex.p += 2;
      else if (this.b[lex.p] === 10 || this.b[lex.p] === 13) lex.p += 1;
      const start = lex.p;
      let len = this.numOf(this.resolve(val.get("Length")), -1);
      if (len < 0 || start + len > this.b.length) {
        len = this.findEndStream(start) - start;
      }
      const raw = this.b.subarray(start, Math.max(start, start + len));
      return new PdfStream(val, raw, objNum, genNum);
    }
    return val;
  }
  private findEndStream(start: number): number {
    const b = this.b;
    const n = b.length;
    for (let i = start; i <= n - 9; i++) {
      if (
        b[i] === 101 &&
        b[i + 1] === 110 &&
        b[i + 2] === 100 &&
        b[i + 3] === 115 &&
        b[i + 4] === 116 &&
        b[i + 5] === 114 &&
        b[i + 6] === 101 &&
        b[i + 7] === 97 &&
        b[i + 8] === 109
      ) {
        let e = i;
        if (e > start && b[e - 1] === 10) e--;
        if (e > start && b[e - 1] === 13) e--;
        return e;
      }
    }
    return n;
  }
  private loadObjStm(stmObj: number): Map<number, PdfVal> {
    const hit = this.objStmCache.get(stmObj);
    if (hit) return hit;
    const map = new Map<number, PdfVal>();
    this.objStmCache.set(stmObj, map);
    const stm = this.get(new PdfRef(stmObj, 0));
    if (!(stm instanceof PdfStream)) return map;
    const data = this.decodeStream(stm).data;
    const count = this.numOf(stm.dict.get("N"), 0);
    const first = this.numOf(stm.dict.get("First"), 0);
    const hdrLex = new PdfLexer(data, 0, Math.min(data.length, first));
    const pairs: { num: number; off: number }[] = [];
    for (let i = 0; i < count; i++) {
      const n = hdrLex.readObject(0);
      const o = hdrLex.readObject(0);
      if (typeof n === "number" && typeof o === "number")
        pairs.push({ num: n, off: first + o });
    }
    for (let i = 0; i < pairs.length; i++) {
      const end = i + 1 < pairs.length ? pairs[i + 1].off : data.length;
      const valLex = new PdfLexer(
        data,
        pairs[i].off,
        Math.min(data.length, end),
      );
      map.set(pairs[i].num, valLex.readObject(0));
    }
    return map;
  }
  resolve(v: PdfVal): PdfVal {
    let cur = v;
    for (let hop = 0; hop < 8 && cur instanceof PdfRef; hop++) {
      cur = this.get(cur);
    }
    return cur;
  }
  get(v: PdfVal): PdfVal {
    if (!(v instanceof PdfRef)) return v;
    const cached = this.cache.get(v.obj);
    if (cached !== undefined) return cached;
    const off = this.objOffs.get(v.obj);
    if (off !== undefined) {
      const val = this.readIndirectAt(off);
      this.cache.set(v.obj, val);
      return val;
    }
    const loc = this.objStmLoc.get(v.obj);
    if (loc !== undefined) {
      const stmMap = this.loadObjStm(loc.stmObj);
      const val = stmMap.get(v.obj) ?? null;
      this.cache.set(v.obj, val);
      return val;
    }
    return null;
  }
  dictOf(v: PdfVal): PdfDict | null {
    const r = this.resolve(v);
    if (r instanceof PdfDict) return r;
    if (r instanceof PdfStream) return r.dict;
    return null;
  }
  arrOf(v: PdfVal): PdfVal[] {
    const r = this.resolve(v);
    return Array.isArray(r) ? r : [];
  }
  nameOf(v: PdfVal): string {
    const r = this.resolve(v);
    return r instanceof PdfName ? r.v : "";
  }
  numOf(v: PdfVal, dflt = 0): number {
    const r = this.resolve(v);
    return typeof r === "number" && Number.isFinite(r) ? r : dflt;
  }
  strText(v: PdfVal): string {
    const r = this.resolve(v);
    return r instanceof PdfStr
      ? decodePdfTextBytes(r.b)
      : r instanceof PdfName
        ? r.v
        : "";
  }
  decodeStream(stm: PdfStream): DecodedStream {
    let cur = stm.raw;
    const rawFilter = this.resolve(stm.dict.get("Filter"));
    const filters: string[] = Array.isArray(rawFilter)
      ? rawFilter.map((f) => this.nameOf(f)).filter((x) => Boolean(x))
      : rawFilter instanceof PdfName
        ? [rawFilter.v]
        : [];
    const dpRaw = this.resolve(stm.dict.get("DecodeParms"));
    const dpList: (PdfDict | null)[] = Array.isArray(dpRaw)
      ? dpRaw.map((x) => this.dictOf(x))
      : [this.dictOf(dpRaw)];
    if (this.sec && stm.objNum !== this.encryptObjNum) {
      const stmType = this.nameOf(stm.dict.get("Type"));
      const hasIdentityCrypt =
        filters[0] === "Crypt" &&
        (!dpList[0] || !dpList[0].has("Name") || this.nameOf(dpList[0].get("Name")) === "Identity");
      const skipStmDecrypt =
        stmType === "XRef" ||
        (stmType === "Metadata" && !this.sec.encryptMetadata) ||
        hasIdentityCrypt;
      if (!skipStmDecrypt) {
        cur = this.sec.decryptBytes(cur, stm.objNum, stm.genNum, this.sec.stmMethod);
      }
    }
    const parmsOut: Record<string, number | boolean> = {};
    let terminalFilter = "";
    for (let i = 0; i < filters.length; i++) {
      const f = filters[i];
      if (f === "Crypt") continue;
      const dp = dpList[i] ?? dpList[0] ?? null;
      if (f === "FlateDecode" || f === "Fl") {
        cur = inflateZlib(cur, cur.length * 4 + 64);
        const pred = dp ? this.numOf(dp.get("Predictor"), 1) : 1;
        if (pred > 1) {
          const cols = dp ? this.numOf(dp.get("Columns"), 1) : 1;
          const colors = dp ? this.numOf(dp.get("Colors"), 1) : 1;
          const bpc = dp ? this.numOf(dp.get("BitsPerComponent"), 8) : 8;
          cur = unfilterPredictor(cur, cols, colors, bpc, pred);
        }
      } else if (f === "ASCIIHexDecode" || f === "AHx") {
        cur = decodeAsciiHex(cur);
      } else if (f === "ASCII85Decode" || f === "A85") {
        cur = decodeAscii85(cur);
      } else if (f === "RunLengthDecode" || f === "RL") {
        cur = decodeRunLength(cur);
      } else {
        terminalFilter = f;
        if (dp) {
          for (const k of ["K", "Columns", "Rows"]) {
            if (dp.has(k)) parmsOut[k] = this.numOf(dp.get(k), 0);
          }
          for (const k of [
            "EndOfLine",
            "EncodedByteAlign",
            "EndOfBlock",
            "BlackIs1",
          ]) {
            const pv = this.resolve(dp.get(k));
            if (typeof pv === "boolean") parmsOut[k] = pv;
          }
        }
        break;
      }
    }
    return { data: cur, terminalFilter, parms: parmsOut };
  }
  mergeResourceDicts(parent: PdfDict, child: PdfDict | null): PdfDict {
    if (!child) return parent;
    const m = new Map<string, PdfVal>(parent.m);
    const subKeys = new Set([
      "Font",
      "XObject",
      "ExtGState",
      "ColorSpace",
      "Properties",
    ]);
    for (const [k, v] of Array.from(child.m.entries())) {
      if (subKeys.has(k)) {
        const pd = this.dictOf(m.get(k) ?? null);
        const cd = this.dictOf(v);
        if (pd && cd) {
          const mergedSub = new Map<string, PdfVal>(pd.m);
          for (const [sk, sv] of Array.from(cd.m.entries()))
            mergedSub.set(sk, sv);
          m.set(k, new PdfDict(mergedSub));
          continue;
        }
      }
      m.set(k, v);
    }
    return new PdfDict(m);
  }
  findAllImageStreams(maxCount = 32): PdfStream[] {
    const out: PdfStream[] = [];
    for (const objNum of Array.from(this.objOffs.keys())) {
      if (out.length >= maxCount) break;
      const v = this.get(new PdfRef(objNum, 0));
      if (
        v instanceof PdfStream &&
        this.nameOf(v.dict.get("Subtype")) === "Image"
      ) {
        out.push(v);
      }
    }
    return out;
  }
  collectPages(maxPages = 200): PdfPageNode[] {
    const root = this.dictOf(this.trailer.get("Root"));
    if (!root) return [];
    const pagesRoot = this.dictOf(root.get("Pages"));
    if (!pagesRoot) return [];
    const out: PdfPageNode[] = [];
    const readBox = (v: PdfVal): [number, number, number, number] | null => {
      const a = this.arrOf(v).map((x) => this.numOf(x, NaN));
      if (a.length < 4 || a.some((n) => !Number.isFinite(n))) return null;
      return [
        Math.min(a[0], a[2]),
        Math.min(a[1], a[3]),
        Math.max(a[0], a[2]),
        Math.max(a[1], a[3]),
      ];
    };
    const walk = (
      node: PdfDict,
      inhMedia: [number, number, number, number],
      inhCrop: [number, number, number, number] | null,
      inhRot: number,
      inhRes: PdfDict,
      depth: number,
    ): void => {
      if (depth > 32 || out.length >= maxPages) return;
      const media = readBox(node.get("MediaBox")) ?? inhMedia;
      const crop = readBox(node.get("CropBox")) ?? inhCrop;
      const rot = node.has("Rotate")
        ? ((this.numOf(node.get("Rotate"), 0) % 360) + 360) % 360
        : inhRot;
      const res = this.mergeResourceDicts(
        inhRes,
        this.dictOf(node.get("Resources")),
      );
      const kids = this.arrOf(node.get("Kids"));
      if (kids.length > 0 && this.nameOf(node.get("Type")) !== "Page") {
        for (const k of kids) {
          const kd = this.dictOf(k);
          if (kd) walk(kd, media, crop, rot, res, depth + 1);
          if (out.length >= maxPages) break;
        }
        return;
      }
      if (this.nameOf(node.get("Type")) === "Page" || !node.has("Kids")) {
        out.push({
          pageNo: out.length + 1,
          dict: node,
          mediaBox: media,
          cropBox: crop ?? media,
          rotate: rot,
          resources: res,
        });
      }
    };
    walk(pagesRoot, [0, 0, 612, 792], null, 0, new PdfDict(), 0);
    return out;
  }
}
const WIN_ANSI_HIGH: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};
const MAC_ROMAN_HIGH =
  "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";
const GLYPH_NAMES: Record<string, string> = {
  space: " ",
  exclam: "!",
  quotedbl: '"',
  numbersign: "#",
  dollar: "$",
  percent: "%",
  ampersand: "&",
  quotesingle: "'",
  parenleft: "(",
  parenright: ")",
  asterisk: "*",
  plus: "+",
  comma: ",",
  hyphen: "-",
  minus: "-",
  period: ".",
  slash: "/",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  colon: ":",
  semicolon: ";",
  less: "<",
  equal: "=",
  greater: ">",
  question: "?",
  at: "@",
  bracketleft: "[",
  backslash: "\\",
  bracketright: "]",
  asciicircum: "^",
  underscore: "_",
  grave: "`",
  braceleft: "{",
  bar: "|",
  braceright: "}",
  asciitilde: "~",
  bullet: "•",
  endash: "–",
  emdash: "—",
  quoteleft: "‘",
  quoteright: "’",
  quotedblleft: "“",
  quotedblright: "”",
  quotesinglbase: "‚",
  quotedblbase: "„",
  guillemotleft: "«",
  guillemotright: "»",
  ellipsis: "…",
  Euro: "€",
  cent: "¢",
  sterling: "£",
  yen: "¥",
  degree: "°",
  plusminus: "±",
  multiply: "×",
  divide: "÷",
  section: "§",
  copyright: "©",
  registered: "®",
  trademark: "™",
  fi: "fi",
  fl: "fl",
  ff: "ff",
  ffi: "ffi",
  ffl: "ffl",
  Agrave: "À",
  Aacute: "Á",
  Acircumflex: "Â",
  Adieresis: "Ä",
  Ccedilla: "Ç",
  Egrave: "È",
  Eacute: "É",
  Ecircumflex: "Ê",
  Edieresis: "Ë",
  Igrave: "Ì",
  Iacute: "Í",
  Icircumflex: "Î",
  Idieresis: "Ï",
  Ntilde: "Ñ",
  Ograve: "Ò",
  Oacute: "Ó",
  Ocircumflex: "Ô",
  Odieresis: "Ö",
  Ugrave: "Ù",
  Uacute: "Ú",
  Ucircumflex: "Û",
  Udieresis: "Ü",
  agrave: "à",
  aacute: "á",
  acircumflex: "â",
  adieresis: "ä",
  ccedilla: "ç",
  egrave: "è",
  eacute: "é",
  ecircumflex: "ê",
  edieresis: "ë",
  igrave: "ì",
  iacute: "í",
  icircumflex: "î",
  idieresis: "ï",
  ntilde: "ñ",
  ograve: "ò",
  oacute: "ó",
  ocircumflex: "ô",
  odieresis: "ö",
  ugrave: "ù",
  uacute: "ú",
  ucircumflex: "û",
  udieresis: "ü",
  ydieresis: "ÿ",
  OE: "Œ",
  oe: "œ",
  nonbreakingspace: " ",
  nbspace: " ",
  sfthyphen: "-",
};
function glyphToStr(name: string): string {
  if (GLYPH_NAMES[name] !== undefined) return GLYPH_NAMES[name];
  if (name.length === 1) return name;
  const uni =
    /^uni([0-9A-Fa-f]{4})$/.exec(name) || /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (uni) return String.fromCodePoint(parseInt(uni[1], 16));
  return "";
}
interface PdfFontInfo {
  isTwoByte: boolean;
  cmap: Map<number, string> | null;
  singleTable: string[] | null;
  widths: number[] | null;
  firstChar: number;
  defaultWidth: number;
}
function hexToUtf16(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  if (bytes.length === 1) return String.fromCharCode(bytes[0]);
  let s = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const cu = (bytes[i] << 8) | bytes[i + 1];
    if (cu !== 0) s += String.fromCharCode(cu);
  }
  if (bytes.length % 2 === 1) s += String.fromCharCode(bytes[bytes.length - 1]);
  return s;
}
function bytesToIntBE(b: Uint8Array): number {
  let v = 0;
  for (let i = 0; i < b.length; i++) v = (v << 8) | b[i];
  return v >>> 0;
}
function parseToUnicodeCMap(data: Uint8Array): {
  map: Map<number, string>;
  twoByte: boolean;
} {
  const map = new Map<number, string>();
  let twoByte = false;
  const lex = new PdfLexer(data, 0, data.length);
  const stack: PdfVal[] = [];
  for (; ;) {
    const tok = lex.readObject(0);
    if (tok instanceof PdfOp) {
      if (tok.op === "EOF") break;
      if (tok.op === "begincodespacerange") {
        stack.length = 0;
      } else if (tok.op === "endcodespacerange") {
        for (let i = 0; i + 1 < stack.length; i += 2) {
          const a = stack[i];
          if (a instanceof PdfStr && a.b.length >= 2) twoByte = true;
        }
        stack.length = 0;
      } else if (tok.op === "beginbfchar" || tok.op === "beginbfrange") {
        stack.length = 0;
      } else if (tok.op === "endbfchar") {
        for (let i = 0; i + 1 < stack.length; i += 2) {
          const src = stack[i];
          const dst = stack[i + 1];
          if (src instanceof PdfStr && dst instanceof PdfStr) {
            if (src.b.length >= 2) twoByte = true;
            map.set(bytesToIntBE(src.b), hexToUtf16(dst.b));
          }
        }
        stack.length = 0;
      } else if (tok.op === "endbfrange") {
        for (let i = 0; i + 2 < stack.length; i += 3) {
          const loObj = stack[i];
          const hiObj = stack[i + 1];
          const tgt = stack[i + 2];
          if (!(loObj instanceof PdfStr) || !(hiObj instanceof PdfStr))
            continue;
          if (loObj.b.length >= 2) twoByte = true;
          const lo = bytesToIntBE(loObj.b);
          const hi = bytesToIntBE(hiObj.b);
          const cap = Math.min(hi, lo + 4096);
          if (tgt instanceof PdfStr) {
            let base = bytesToIntBE(tgt.b);
            const byteLen = Math.max(2, tgt.b.length);
            for (let c = lo; c <= cap; c++, base++) {
              if (byteLen <= 2) map.set(c, String.fromCharCode(base));
              else map.set(c, String.fromCodePoint(base));
            }
          } else if (Array.isArray(tgt)) {
            for (let c = lo, k = 0; c <= cap && k < tgt.length; c++, k++) {
              const item = tgt[k];
              if (item instanceof PdfStr) map.set(c, hexToUtf16(item.b));
            }
          }
        }
        stack.length = 0;
      }
    } else {
      stack.push(tok);
      if (stack.length > 8192) stack.splice(0, 4096);
    }
  }
  return { map, twoByte };
}
function buildBaseEncodingTable(encName: string): string[] {
  const tbl = new Array<string>(256);
  for (let i = 0; i < 256; i++) {
    if (encName === "MacRomanEncoding") {
      tbl[i] =
        i < 128
          ? i >= 32
            ? String.fromCharCode(i)
            : ""
          : MAC_ROMAN_HIGH.charAt(i - 128) || "";
    } else {
      if (i < 32) tbl[i] = "";
      else if (i < 128) tbl[i] = String.fromCharCode(i);
      else if (WIN_ANSI_HIGH[i] !== undefined)
        tbl[i] = String.fromCharCode(WIN_ANSI_HIGH[i]);
      else tbl[i] = String.fromCharCode(i);
    }
  }
  return tbl;
}
function parseFontInfo(doc: PdfDocument, fontDict: PdfDict): PdfFontInfo {
  const subtype = doc.nameOf(fontDict.get("Subtype"));
  const encRaw = fontDict.get("Encoding");
  const encName = encRaw instanceof PdfName ? encRaw.v : "";
  const isCid = subtype === "Type0";
  let isTwoByte =
    isCid &&
    (encName.includes("Identity-H") ||
      encName.includes("Identity-V") ||
      encName.includes("UCS"));
  let cmap: Map<number, string> | null = null;
  const toUni = doc.resolve(fontDict.get("ToUnicode"));
  if (toUni instanceof PdfStream) {
    try {
      const parsed = parseToUnicodeCMap(doc.decodeStream(toUni).data);
      if (parsed.map.size > 0) {
        cmap = parsed.map;
        if (isCid && parsed.twoByte) isTwoByte = true;
      }
    } catch {
      /* fallback below */
    }
  }
  let singleTable: string[] | null = null;
  const encDict = doc.dictOf(encRaw);
  if (encDict) {
    const base = doc.nameOf(encDict.get("BaseEncoding")) || "WinAnsiEncoding";
    singleTable = buildBaseEncodingTable(base);
    const diffs = doc.arrOf(encDict.get("Differences"));
    let code = 0;
    for (const d of diffs) {
      if (typeof d === "number") code = d | 0;
      else if (d instanceof PdfName && code >= 0 && code < 256) {
        const g = glyphToStr(d.v);
        if (g) singleTable[code] = g;
        code++;
      }
    }
  } else if (!isTwoByte) {
    singleTable = buildBaseEncodingTable(encName || "WinAnsiEncoding");
  }
  let widths: number[] | null = null;
  let firstChar = 0;
  let defaultWidth = 520;
  if (!isCid) {
    firstChar = doc.numOf(fontDict.get("FirstChar"), 0);
    const ws = doc.arrOf(fontDict.get("Widths"));
    if (ws.length > 0) widths = ws.map((w) => doc.numOf(w, 500));
  } else {
    const descs = doc.arrOf(fontDict.get("DescendantFonts"));
    const d0 = descs.length > 0 ? doc.dictOf(descs[0]) : null;
    if (d0) defaultWidth = doc.numOf(d0.get("DW"), 520);
  }
  return { isTwoByte, cmap, singleTable, widths, firstChar, defaultWidth };
}
function decodeFontStr(
  bytes: Uint8Array,
  font: PdfFontInfo | null,
): { text: string; widthEm: number } {
  if (!font) {
    const t = decodePdfTextBytes(bytes);
    return { text: t, widthEm: t.length * 0.52 };
  }
  let text = "";
  let wThousandths = 0;
  if (font.isTwoByte) {
    const step = bytes.length >= 2 && bytes.length % 2 === 0 ? 2 : 1;
    for (let i = 0; i < bytes.length; i += step) {
      const code = step === 2 ? (bytes[i] << 8) | bytes[i + 1] : bytes[i];
      const mapped = font.cmap?.get(code);
      if (mapped !== undefined) {
        text += mapped;
      } else if (
        step === 2 &&
        bytes[i] >= 32 &&
        bytes[i] < 127 &&
        bytes[i + 1] >= 32 &&
        bytes[i + 1] < 127
      ) {
        text += String.fromCharCode(bytes[i], bytes[i + 1]);
      } else if (code >= 32 && code < 127) {
        text += String.fromCharCode(code);
      } else if (code > 255) {
        text += String.fromCharCode(code);
      }
      wThousandths += font.defaultWidth;
    }
  } else {
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      const mapped = font.cmap?.get(c);
      if (mapped !== undefined) {
        text += mapped;
      } else if (font.singleTable) {
        text += font.singleTable[c] || "";
      } else if (c >= 32) {
        text += String.fromCharCode(c);
      }
      if (font.widths) {
        const idx = c - font.firstChar;
        wThousandths +=
          idx >= 0 && idx < font.widths.length ? font.widths[idx] : 500;
      } else {
        wThousandths +=
          c === 32
            ? 280
            : c === 73 || c === 105 || c === 108 || c === 46
              ? 280
              : 520;
      }
    }
  }
  return { text, widthEm: wThousandths / 1000 };
}
type Mat6 = [number, number, number, number, number, number];
function mulMat(m1: Mat6, m2: Mat6): Mat6 {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}
function applyMat(m: Mat6, x: number, y: number): [number, number] {
  return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
}
function readColorInfo(
  doc: PdfDocument,
  csVal: PdfVal,
): {
  cs: string;
  comps: number;
  palette: Uint8Array | null;
  paletteComps: number;
} {
  const r = doc.resolve(csVal);
  if (r instanceof PdfName) {
    if (r.v === "DeviceRGB" || r.v === "CalRGB")
      return { cs: r.v, comps: 3, palette: null, paletteComps: 0 };
    if (r.v === "DeviceCMYK")
      return { cs: r.v, comps: 4, palette: null, paletteComps: 0 };
    return {
      cs: r.v || "DeviceGray",
      comps: 1,
      palette: null,
      paletteComps: 0,
    };
  }
  if (Array.isArray(r) && r.length > 0) {
    const kind = doc.nameOf(r[0]);
    if (kind === "Indexed" && r.length >= 4) {
      const base = readColorInfo(doc, r[1]);
      const lutObj = doc.resolve(r[3]);
      let pal: Uint8Array | null = null;
      if (lutObj instanceof PdfStr) pal = lutObj.b;
      else if (lutObj instanceof PdfStream) pal = doc.decodeStream(lutObj).data;
      return {
        cs: "Indexed",
        comps: 1,
        palette: pal,
        paletteComps: base.comps,
      };
    }
    if (kind === "ICCBased" && r.length >= 2) {
      const sd = doc.dictOf(r[1]);
      const n = sd ? doc.numOf(sd.get("N"), 3) : 3;
      return { cs: "ICCBased", comps: n, palette: null, paletteComps: 0 };
    }
    if (kind === "CalRGB")
      return { cs: "CalRGB", comps: 3, palette: null, paletteComps: 0 };
  }
  return { cs: "DeviceGray", comps: 1, palette: null, paletteComps: 0 };
}
function toTopLeft(
  px: number,
  py: number,
  crop: [number, number, number, number],
  rotate: number,
): [number, number] {
  const cw = crop[2] - crop[0];
  const ch = crop[3] - crop[1];
  const lx = px - crop[0];
  const ly = py - crop[1];
  if (rotate === 90) return [ly, lx];
  if (rotate === 180) return [cw - lx, ly];
  if (rotate === 270) return [ch - ly, cw - lx];
  return [lx, ch - ly];
}
function isInlineImageEnd(b: Uint8Array, pos: number): boolean {
  if (pos + 2 > b.length || b[pos] !== 69 || b[pos + 1] !== 73) return false;
  const prev = pos > 0 ? b[pos - 1] : 32;
  const next = pos + 2 < b.length ? b[pos + 2] : 32;
  return prev <= 32 && (next <= 32 || pos + 2 === b.length);
}
function extractPageModel(
  doc: PdfDocument,
  page: PdfPageNode,
  fontCache: Map<object, PdfFontInfo>,
): PageModel {
  const crop = page.cropBox;
  const rot = page.rotate;
  const pageW =
    rot === 90 || rot === 270 ? crop[3] - crop[1] : crop[2] - crop[0];
  const pageH =
    rot === 90 || rot === 270 ? crop[2] - crop[0] : crop[3] - crop[1];
  const rawSpans: Span[] = [];
  const rasterPieces: RasterPiece[] = [];
  const seenPieceObjs = new Set<number>();
  let imageCount = 0;
  let maskCount = 0;
  const addImageXObject = (
    xobj: PdfStream,
    curCtm: Mat6,
    curFillRgb: [number, number, number],
  ): void => {
    imageCount++;
    const isMask = doc.resolve(xobj.dict.get("ImageMask")) === true;
    if (isMask) maskCount++;
    const w = doc.numOf(xobj.dict.get("Width"), 0);
    const h = doc.numOf(xobj.dict.get("Height"), 0);
    if (w <= 0 || h <= 0) return;
    try {
      const cs = isMask
        ? { cs: "DeviceGray", comps: 1, palette: null, paletteComps: 0 }
        : readColorInfo(doc, xobj.dict.get("ColorSpace"));
      const dec = doc.decodeStream(xobj);
      const decArr = doc.arrOf(xobj.dict.get("Decode"));
      seenPieceObjs.add(xobj.objNum);
      rasterPieces.push({
        objNum: xobj.objNum,
        width: w,
        height: h,
        bpc: doc.numOf(xobj.dict.get("BitsPerComponent"), isMask ? 1 : 8),
        colorSpace: cs.cs,
        components: cs.comps,
        palette: cs.palette,
        paletteComps: cs.paletteComps,
        isMask,
        decodeInvert:
          decArr.length >= 2 &&
          doc.numOf(decArr[0], 0) > doc.numOf(decArr[1], 1),
        filter: dec.terminalFilter,
        parms: dec.parms,
        rawStream: dec.data,
        ctm: [...curCtm],
        fillRgb: [...curFillRgb],
      });
    } catch {
      /* ignore unreadable image stream */
    }
  };
  interface GState {
    ctm: Mat6;
    fillRgb: [number, number, number];
  }
  const walkContent = (
    streams: Uint8Array[],
    res: PdfDict,
    initCtm: Mat6,
    depth: number,
  ): void => {
    if (depth > 8 || streams.length === 0) return;
    let combined: Uint8Array;
    if (streams.length === 1) {
      combined = streams[0];
    } else {
      let tot = 0;
      for (const s of streams) tot += s.length + 1;
      combined = new Uint8Array(tot);
      let o = 0;
      for (const s of streams) {
        combined.set(s, o);
        o += s.length;
        combined[o++] = 10;
      }
    }
    const fontsDict = doc.dictOf(res.get("Font"));
    const xobjDict = doc.dictOf(res.get("XObject"));
    const resolveFont = (name: string): PdfFontInfo | null => {
      if (!fontsDict) return null;
      const refOrDict = fontsDict.get(name);
      const fd = doc.dictOf(refOrDict);
      if (!fd) return null;
      let hit = fontCache.get(fd);
      if (!hit) {
        hit = parseFontInfo(doc, fd);
        fontCache.set(fd, hit);
      }
      return hit;
    };
    const gStack: GState[] = [];
    let ctm: Mat6 = [...initCtm];
    let fillRgb: [number, number, number] = [0, 0, 0];
    let inText = false;
    let tm: Mat6 = [1, 0, 0, 1, 0, 0];
    let tlm: Mat6 = [1, 0, 0, 1, 0, 0];
    let fontSize = 11;
    let fontInfo: PdfFontInfo | null = null;
    let tc = 0;
    let tw = 0;
    let tz = 100;
    let tl = 0;
    const emitText = (bytes: Uint8Array): void => {
      const { text, widthEm } = decodeFontStr(bytes, fontInfo);
      if (text) {
        const effMat = mulMat(tm, ctm);
        const hVec = Math.hypot(effMat[2], effMat[3]) || 1;
        const sizePt = Math.max(2, Math.abs(fontSize * hVec));
        const [bx, by] = applyMat(effMat, 0, 0);
        const [x0, yBase] = toTopLeft(bx, by, crop, rot);
        const wPt = Math.max(0.5, widthEm * sizePt * (tz / 100));
        if (/\S/.test(text)) {
          rawSpans.push({
            page: page.pageNo,
            x: x0,
            y: yBase - sizePt * 0.82,
            w: wPt,
            h: sizePt * 1.05,
            fontSize: sizePt,
            text,
            conf: 100,
            source: "native",
          });
        }
      }
      const adv =
        (widthEm * fontSize +
          (text.length * tc + (text.includes(" ") ? tw : 0))) *
        (tz / 100);
      tm = mulMat([1, 0, 0, 1, adv, 0], tm);
    };
    const lex = new PdfLexer(combined, 0, combined.length);
    const args: PdfVal[] = [];
    for (; ;) {
      const obj = lex.readObject(0);
      if (obj instanceof PdfOp) {
        const op = obj.op;
        if (op === "EOF") break;
        if (op === "BI") {
          const idDict = new PdfDict();
          for (; ;) {
            const k = lex.readObject(0);
            if (k instanceof PdfOp && (k.op === "ID" || k.op === "EOF")) break;
            if (k instanceof PdfName) idDict.m.set(k.v, lex.readObject(0));
          }
          if (
            lex.p < combined.length &&
            (combined[lex.p] === 32 ||
              combined[lex.p] === 10 ||
              combined[lex.p] === 13)
          )
            lex.p++;
          const dataStart = lex.p;
          while (lex.p < combined.length && !isInlineImageEnd(combined, lex.p))
            lex.p++;
          imageCount++;
          const w = doc.numOf(idDict.get("W") || idDict.get("Width"), 0);
          const h = doc.numOf(idDict.get("H") || idDict.get("Height"), 0);
          const isMask =
            idDict.get("IM") === true || idDict.get("ImageMask") === true;
          if (isMask) maskCount++;
          const rawImg = combined.subarray(dataStart, lex.p);
          if (lex.p + 2 <= combined.length) lex.p += 2;
          if (w > 0 && h > 0) {
            const decArr = doc.arrOf(idDict.get("D") || idDict.get("Decode"));
            rasterPieces.push({
              objNum: -rasterPieces.length - 1,
              width: w,
              height: h,
              bpc: doc.numOf(
                idDict.get("BPC") || idDict.get("BitsPerComponent"),
                isMask ? 1 : 8,
              ),
              colorSpace:
                doc.nameOf(idDict.get("CS") || idDict.get("ColorSpace")) ||
                "DeviceGray",
              components: 1,
              palette: null,
              paletteComps: 0,
              isMask,
              decodeInvert:
                decArr.length >= 2 &&
                doc.numOf(decArr[0], 0) > doc.numOf(decArr[1], 1),
              filter: doc.nameOf(idDict.get("F") || idDict.get("Filter")),
              parms: {},
              rawStream: rawImg,
              ctm: [...ctm],
              fillRgb: [...fillRgb],
            });
          }
          args.length = 0;
          continue;
        }
        if (op === "q") {
          gStack.push({ ctm: [...ctm], fillRgb: [...fillRgb] });
        } else if (op === "Q") {
          const prev = gStack.pop();
          if (prev) {
            ctm = prev.ctm;
            fillRgb = prev.fillRgb;
          }
        } else if (op === "cm" && args.length >= 6) {
          const n = args
            .slice(-6)
            .map((x) => (typeof x === "number" ? x : 0)) as Mat6;
          ctm = mulMat(n, ctm);
        } else if (op === "g" && args.length >= 1) {
          const v =
            typeof args[args.length - 1] === "number"
              ? (args[args.length - 1] as number)
              : 0;
          fillRgb = [v, v, v];
        } else if (op === "rg" && args.length >= 3) {
          fillRgb = [
            Number(args[args.length - 3]) || 0,
            Number(args[args.length - 2]) || 0,
            Number(args[args.length - 1]) || 0,
          ];
        } else if (op === "k" && args.length >= 4) {
          const c = Number(args[args.length - 4]) || 0;
          const m = Number(args[args.length - 3]) || 0;
          const y = Number(args[args.length - 2]) || 0;
          const k = Number(args[args.length - 1]) || 0;
          fillRgb = [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
        } else if (op === "BT") {
          inText = true;
          tm = [1, 0, 0, 1, 0, 0];
          tlm = [1, 0, 0, 1, 0, 0];
        } else if (op === "ET") {
          inText = false;
        } else if (op === "Tf" && args.length >= 2) {
          const fn = args[args.length - 2];
          const fs = args[args.length - 1];
          if (fn instanceof PdfName) fontInfo = resolveFont(fn.v);
          if (typeof fs === "number" && fs > 0) fontSize = fs;
        } else if (op === "Tc" && args.length >= 1) {
          tc = typeof args[0] === "number" ? args[0] : 0;
        } else if (op === "Tw" && args.length >= 1) {
          tw = typeof args[0] === "number" ? args[0] : 0;
        } else if (op === "Tz" && args.length >= 1) {
          tz = typeof args[0] === "number" && args[0] > 0 ? args[0] : 100;
        } else if (op === "TL" && args.length >= 1) {
          tl = typeof args[0] === "number" ? args[0] : 0;
        } else if (op === "Tm" && args.length >= 6) {
          const n = args
            .slice(-6)
            .map((x) => (typeof x === "number" ? x : 0)) as Mat6;
          tm = [...n];
          tlm = [...n];
        } else if ((op === "Td" || op === "TD") && args.length >= 2) {
          const tx = Number(args[args.length - 2]) || 0;
          const ty = Number(args[args.length - 1]) || 0;
          if (op === "TD") tl = -ty;
          tlm = mulMat([1, 0, 0, 1, tx, ty], tlm);
          tm = [...tlm];
        } else if (op === "T*") {
          tlm = mulMat([1, 0, 0, 1, 0, -tl], tlm);
          tm = [...tlm];
        } else if (inText && op === "Tj" && args.length >= 1) {
          const s = args[args.length - 1];
          if (s instanceof PdfStr) emitText(s.b);
        } else if (inText && op === "'" && args.length >= 1) {
          tlm = mulMat([1, 0, 0, 1, 0, -tl], tlm);
          tm = [...tlm];
          const s = args[args.length - 1];
          if (s instanceof PdfStr) emitText(s.b);
        } else if (inText && op === '"' && args.length >= 3) {
          tw = Number(args[args.length - 3]) || 0;
          tc = Number(args[args.length - 2]) || 0;
          tlm = mulMat([1, 0, 0, 1, 0, -tl], tlm);
          tm = [...tlm];
          const s = args[args.length - 1];
          if (s instanceof PdfStr) emitText(s.b);
        } else if (inText && op === "TJ" && args.length >= 1) {
          const arr = Array.isArray(args[args.length - 1])
            ? (args[args.length - 1] as PdfVal[])
            : [];
          for (const elem of arr) {
            if (elem instanceof PdfStr) {
              emitText(elem.b);
            } else if (typeof elem === "number") {
              const deltaPt = -(elem / 1000) * fontSize * (tz / 100);
              tm = mulMat([1, 0, 0, 1, deltaPt, 0], tm);
            }
          }
        } else if (op === "Do" && args.length >= 1 && xobjDict) {
          const xn = args[args.length - 1];
          if (xn instanceof PdfName) {
            const xobj = doc.resolve(xobjDict.get(xn.v));
            if (xobj instanceof PdfStream) {
              const sub = doc.nameOf(xobj.dict.get("Subtype"));
              if (sub === "Form") {
                const matArr = doc
                  .arrOf(xobj.dict.get("Matrix"))
                  .map((x) => doc.numOf(x, 0));
                const fMat: Mat6 =
                  matArr.length >= 6
                    ? (matArr.slice(0, 6) as Mat6)
                    : [1, 0, 0, 1, 0, 0];
                const fRes = doc.mergeResourceDicts(
                  res,
                  doc.dictOf(xobj.dict.get("Resources")),
                );
                try {
                  const fBytes = doc.decodeStream(xobj).data;
                  walkContent([fBytes], fRes, mulMat(fMat, ctm), depth + 1);
                } catch {
                  /* skip corrupt Form XObject stream */
                }
              } else if (sub === "Image") {
                addImageXObject(xobj, ctm, fillRgb);
              }
            }
          }
        }
        args.length = 0;
      } else {
        args.push(obj);
        if (args.length > 64) args.shift();
      }
    }
  };
  const streams: Uint8Array[] = [];
  const collectContentStreams = (val: PdfVal, depth: number): void => {
    if (depth > 6 || !val) return;
    const r = doc.resolve(val);
    if (r instanceof PdfStream) {
      try {
        streams.push(doc.decodeStream(r).data);
      } catch {
        /* ignore */
      }
    } else if (Array.isArray(r)) {
      for (const item of r) collectContentStreams(item, depth + 1);
    }
  };
  collectContentStreams(page.dict.get("Contents"), 0);
  walkContent(streams, page.resources, [1, 0, 0, 1, 0, 0], 0);
  rawSpans.sort((a, b) => (Math.abs(a.y - b.y) > 2.2 ? a.y - b.y : a.x - b.x));
  const merged: Span[] = [];
  for (const sp of rawSpans) {
    const prev = merged.length > 0 ? merged[merged.length - 1] : null;
    if (
      prev &&
      Math.abs(prev.y - sp.y) <= Math.max(2.2, prev.fontSize * 0.28) &&
      sp.x >= prev.x - 1.5 &&
      sp.x - (prev.x + prev.w) <= Math.max(5.5, prev.fontSize * 0.65)
    ) {
      const gap = sp.x - (prev.x + prev.w);
      const needSpace =
        gap > prev.fontSize * 0.2 &&
        !prev.text.endsWith(" ") &&
        !sp.text.startsWith(" ");
      prev.text += (needSpace ? " " : "") + sp.text;
      prev.w = Math.max(prev.w, sp.x + sp.w - prev.x);
      prev.h = Math.max(prev.h, sp.h);
    } else {
      merged.push({ ...sp });
    }
  }
  if (merged.length === 0 && rasterPieces.length === 0) {
    const fullMat: Mat6 = [
      crop[2] - crop[0],
      0,
      0,
      crop[3] - crop[1],
      crop[0],
      crop[1],
    ];
    const xo = doc.dictOf(page.resources.get("XObject"));
    if (xo) {
      for (const ref of Array.from(xo.m.values())) {
        const xobj = doc.resolve(ref);
        if (
          xobj instanceof PdfStream &&
          doc.nameOf(xobj.dict.get("Subtype")) === "Image" &&
          !seenPieceObjs.has(xobj.objNum)
        ) {
          const w = doc.numOf(xobj.dict.get("Width"), 0);
          const h = doc.numOf(xobj.dict.get("Height"), 0);
          if (w > 32 && h > 32) addImageXObject(xobj, fullMat, [0, 0, 0]);
        }
      }
    }
    if (rasterPieces.length === 0 && page.pageNo === 1) {
      for (const xobj of doc.findAllImageStreams(8)) {
        if (seenPieceObjs.has(xobj.objNum)) continue;
        const w = doc.numOf(xobj.dict.get("Width"), 0);
        const h = doc.numOf(xobj.dict.get("Height"), 0);
        if (w > 32 && h > 32) addImageXObject(xobj, fullMat, [0, 0, 0]);
      }
    }
  }
  return {
    page: page.pageNo,
    width: pageW,
    height: pageH,
    rotate: rot,
    cropBox: crop,
    method: "native",
    conf: 100,
    spans: merged,
    fields: [],
    hasRaster: rasterPieces.length > 0,
    imageCount,
    maskCount,
    rasterPieces,
  };
}
function normalizeFormShortName(raw: string): string {
  return raw
    .replace(/\[\d+\]/g, "")
    .replace(/^(?:xfa\.|datasets\.|data\.|form\d*\.|Page\d+\.)+/i, "")
    .replace(/\.body(?:\.[a-z]+)*$/i, "")
    .trim();
}
function parsePdfDate(s: string): string {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s.trim());
  if (!m) return s.trim();
  const y = m[1];
  const mo = m[2] || "01";
  const d = m[3] || "01";
  const hh = m[4] || "00";
  const mm = m[5] || "00";
  const ss = m[6] || "00";
  return m[4] ? `${y}-${mo}-${d}T${hh}:${mm}:${ss}` : `${y}-${mo}-${d}`;
}
function scanSignatureCn(sigDict: PdfDict, doc: PdfDocument): string {
  const rawName = doc.strText(sigDict.get("Name")).trim();
  if (rawName) return rawName;
  const cObj = doc.resolve(sigDict.get("Contents"));
  if (!(cObj instanceof PdfStr)) return "";
  const ascii = latin1(cObj.b, 0, Math.min(cObj.b.length, 32768)).replace(
    /[^\x20-\x7e]+/g,
    "\n",
  );
  const lines = ascii
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x.length >= 3);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/@forces\.gc\.ca\b|@ecn\.|@canada\.ca\b/i.test(l)) return l;
  }
  const ignore =
    /Canada|Government|Shared Services|National Defence|Entrust|DigiCert|GlobalSign|sha256|rsaEncryption|pkcs/i;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (
      /^[A-Z][A-Za-z' -]{3,40}$/.test(l) &&
      l.includes(" ") &&
      !ignore.test(l)
    )
      return l;
  }
  return "";
}
function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCodePoint(parseInt(h, 16)),
    );
}
function parseXfaDatasets(xml: string, out: FormField[]): void {
  const mData = /<(?:xfa:)?data\b[^>]*>([\s\S]*?)<\/(?:xfa:)?data>/i.exec(xml);
  const body = mData ? mData[1] : xml;
  const stack: { tag: string; hasChildren: boolean; text: string }[] = [];
  const tokenRe =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(body)) !== null) {
    if (m[1] !== undefined) {
      if (stack.length > 0) stack[stack.length - 1].text += m[1];
      continue;
    }
    if (m[6] !== undefined) {
      if (stack.length > 0)
        stack[stack.length - 1].text += decodeXmlEntities(m[6]);
      continue;
    }
    const isClose = m[2] === "/";
    const rawTag = m[3] || "";
    const tag = rawTag.includes(":") ? rawTag.split(":").pop()! : rawTag;
    const selfClose = m[5] === "/";
    if (!isClose) {
      if (stack.length > 0) stack[stack.length - 1].hasChildren = true;
      stack.push({ tag, hasChildren: false, text: "" });
      if (selfClose) stack.pop();
    } else {
      const top = stack.pop();
      if (!top) continue;
      const val = top.text.replace(/[ \t]+/g, " ").trim();
      const lower = top.tag.toLowerCase();
      if (
        val !== "" ||
        (!top.hasChildren && lower !== "datasets" && lower !== "data")
      ) {
        const pathParts = stack.map((s) => s.tag).concat([top.tag]);
        const fullName = pathParts.join(".");
        const shortName = normalizeFormShortName(fullName);
        if (val !== "") {
          out.push({
            page: 1,
            name: fullName,
            shortName,
            label: top.tag,
            type: "xfa",
            value: val,
            bbox: null,
          });
        }
      }
    }
  }
}
function extractFormFields(
  doc: PdfDocument,
  pages: PdfPageNode[],
): FormField[] {
  const root = doc.dictOf(doc.trailer.get("Root"));
  if (!root) return [];
  const acro = doc.dictOf(root.get("AcroForm"));
  if (!acro) return [];
  const pageRefToNo = new Map<PdfDict, PdfPageNode>();
  for (const p of pages) pageRefToNo.set(p.dict, p);
  const out: FormField[] = [];
  const seenSig = new Set<string>();
  const toTopRect = (
    rectVal: PdfVal,
    pNode: PdfPageNode | null,
  ): [number, number, number, number] | null => {
    const a = doc.arrOf(rectVal).map((x) => doc.numOf(x, NaN));
    if (a.length < 4 || a.some((n) => !Number.isFinite(n))) return null;
    const crop = pNode ? pNode.cropBox : [0, 0, 612, 792];
    const ch = crop[3] - crop[1];
    const x0 = Math.min(a[0], a[2]) - crop[0];
    const x1 = Math.max(a[0], a[2]) - crop[0];
    const y0 = ch - (Math.max(a[1], a[3]) - crop[1]);
    const y1 = ch - (Math.min(a[1], a[3]) - crop[1]);
    return [x0, y0, x1, y1];
  };
  const walkField = (
    fVal: PdfVal,
    parentName: string,
    inhType: string,
    inhLabel: string,
    depth: number,
  ): void => {
    if (depth > 24) return;
    const fd = doc.dictOf(fVal);
    if (!fd) return;
    const tName = doc.strText(fd.get("T")).trim();
    const fullName = parentName
      ? tName
        ? `${parentName}.${tName}`
        : parentName
      : tName;
    const ft = doc.nameOf(fd.get("FT")) || inhType;
    const label = doc.strText(fd.get("TU")).trim() || inhLabel;
    const kids = doc.arrOf(fd.get("Kids"));
    if (
      kids.length > 0 &&
      !fd.has("V") &&
      !fd.has("AS") &&
      ft !== "Btn" &&
      ft !== "Sig"
    ) {
      for (const k of kids) walkField(k, fullName, ft, label, depth + 1);
      return;
    }
    let pNode: PdfPageNode | null = null;
    const pDict = doc.dictOf(fd.get("P"));
    if (pDict && pageRefToNo.has(pDict)) pNode = pageRefToNo.get(pDict)!;
    if (!pNode && kids.length > 0) {
      const k0 = doc.dictOf(kids[0]);
      const kp = k0 ? doc.dictOf(k0.get("P")) : null;
      if (kp && pageRefToNo.has(kp)) pNode = pageRefToNo.get(kp)!;
    }
    const rect =
      toTopRect(fd.get("Rect"), pNode) ||
      (kids.length > 0
        ? toTopRect(doc.dictOf(kids[0])?.get("Rect") ?? null, pNode)
        : null);
    const shortName = normalizeFormShortName(fullName);
    const pageNo = pNode ? pNode.pageNo : 1;
    if (ft === "Sig") {
      const vDict = doc.dictOf(fd.get("V"));
      let sig: FormSignatureInfo = {
        signed: false,
        signer: "",
        signedAt: "",
        issuer: "",
      };
      if (vDict) {
        const signer = scanSignatureCn(vDict, doc);
        const signedAt = parsePdfDate(doc.strText(vDict.get("M")));
        const issuer = doc.strText(vDict.get("Reason")).trim();
        const hasBytes =
          doc.arrOf(vDict.get("ByteRange")).length >= 4 ||
          vDict.has("Contents");
        sig = { signed: hasBytes || signer !== "", signer, signedAt, issuer };
      }
      if (!seenSig.has(fullName)) {
        seenSig.add(fullName);
        out.push({
          page: pageNo,
          name: fullName,
          shortName,
          label,
          type: "signature",
          value: sig.signed ? sig.signer || "[signed]" : "",
          bbox: rect,
          signature: sig,
        });
      }
      return;
    }
    if (ft === "Btn") {
      const ff = doc.numOf(fd.get("Ff"), 0);
      const isRadio = (ff & (1 << 15)) !== 0;
      const vRaw = doc.nameOf(fd.get("V")) || doc.strText(fd.get("V"));
      const asRaw = doc.nameOf(fd.get("AS"));
      const picked = vRaw || asRaw;
      const checked = picked !== "" && picked.toLowerCase() !== "off";
      out.push({
        page: pageNo,
        name: fullName,
        shortName,
        label,
        type: isRadio ? "radio" : "checkbox",
        value: checked ? picked : "",
        checked,
        bbox: rect,
      });
      return;
    }
    const vObj = doc.resolve(fd.get("V"));
    let val = "";
    if (Array.isArray(vObj))
      val = vObj
        .map((x) => doc.strText(x))
        .filter((x) => Boolean(x))
        .join(", ");
    else val = doc.strText(vObj).trim();
    if (val !== "" || label !== "" || fullName !== "") {
      out.push({
        page: pageNo,
        name: fullName,
        shortName,
        label,
        type: ft === "Ch" ? "choice" : "text",
        value: val,
        bbox: rect,
      });
    }
    if (kids.length > 0) {
      for (const k of kids) {
        const kd = doc.dictOf(k);
        if (kd && (kd.has("T") || kd.has("V")))
          walkField(k, fullName, ft, label, depth + 1);
      }
    }
  };
  for (const f of doc.arrOf(acro.get("Fields"))) {
    walkField(f, "", "", "", 0);
  }
  const xfaVal = doc.resolve(acro.get("XFA"));
  if (xfaVal instanceof PdfStream) {
    try {
      parseXfaDatasets(utf8Decode(doc.decodeStream(xfaVal).data), out);
    } catch {
      /* ignore */
    }
  } else if (Array.isArray(xfaVal)) {
    for (let i = 0; i + 1 < xfaVal.length; i += 2) {
      const segName = doc.strText(xfaVal[i]).toLowerCase();
      if (segName.includes("datasets") || segName.includes("data")) {
        const stm = doc.resolve(xfaVal[i + 1]);
        if (stm instanceof PdfStream) {
          try {
            parseXfaDatasets(utf8Decode(doc.decodeStream(stm).data), out);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }
  return out;
}
interface ParsedMode {
  baseMode: string;
  pageNum: number;
  pageList: number[];
  part: number;
  all: boolean;
  from: number;
  tableMode: boolean;
  manualRotDeg: number;
  hintNativeOnly: boolean;
  flags: string;
}
function parseModeFlags(mode: string): ParsedMode {
  const raw = (mode || "").trim();
  const empty: ParsedMode = {
    baseMode: raw || "auto",
    pageNum: 0,
    pageList: [],
    part: 0,
    all: false,
    from: 1,
    tableMode: false,
    manualRotDeg: 0,
    hintNativeOnly: false,
    flags: "",
  };
  if (!raw || /^skip$/i.test(raw)) return { ...empty, baseMode: "skip" };
  if (/^plan$/i.test(raw)) return { ...empty, baseMode: "plan" };
  if (
    /^\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)+$/.test(raw) ||
    /^\d+-\d+$/.test(raw)
  ) {
    const set = new Set<number>();
    for (const seg of raw.split(",")) {
      const rm = /^(\d+)-(\d+)$/.exec(seg.trim());
      if (rm) {
        const a = Math.max(1, Number(rm[1]));
        const b = Math.max(a, Number(rm[2]));
        for (let p = a; p <= b && set.size < 120; p++) set.add(p);
      } else {
        const n = Number(seg.trim());
        if (n >= 1) set.add(n);
      }
    }
    return {
      ...empty,
      baseMode: "pages",
      pageList: Array.from(set).sort((a, b) => a - b),
    };
  }
  const m = /^(?:ocr:)?(\d+)(?:\.(\d+))?(?:\*(\d*))?([uslrn]*)$/.exec(raw);
  if (!m) return empty;
  const flags = m[4] || "";
  const rotTurns =
    ((flags.includes("u") ? 2 : 0) +
      (flags.includes("r") ? 1 : 0) +
      (flags.includes("l") ? 3 : 0)) %
    4;
  return {
    baseMode: `ocr:${m[1]}`,
    pageNum: Number(m[1]),
    pageList: [],
    part: m[2] ? Number(m[2]) : 0,
    all: m[3] !== undefined && !m[2],
    from: m[3] ? Math.max(1, Number(m[3])) : 1,
    tableMode: flags.includes("s"),
    manualRotDeg: rotTurns * 90,
    hintNativeOnly: flags.includes("n"),
    flags: flags.replace(/n/g, ""),
  };
}
function parseV3Options(
  mode: string,
  fileName: string,
  pdfBase64: string,
  maxOcrPages?: number,
  docType?: string,
): V3Options {
  let profile: DocProfile = "auto";
  let lang: "en" | "fr" | "bilingual" | undefined;
  let expectedVendor: string | undefined;
  let expectedTotal: number | undefined;
  let expectedSoaNo: string | undefined;
  let referenceDate: string | undefined;
  let returnCrops = false;
  let timeBudgetMs: number | undefined;
  let cleanFileName = fileName || "";
  const applyJsonOpts = (rawJson: string): void => {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (typeof parsed.profile === "string" && parsed.profile)
        profile = parsed.profile as DocProfile;
      else if (typeof parsed.docType === "string" && parsed.docType)
        profile = parsed.docType as DocProfile;
      if (
        parsed.lang === "en" ||
        parsed.lang === "fr" ||
        parsed.lang === "bilingual"
      )
        lang = parsed.lang;
      if (typeof parsed.expectedVendor === "string")
        expectedVendor = parsed.expectedVendor;
      if (typeof parsed.expectedTotal === "number")
        expectedTotal = parsed.expectedTotal;
      if (typeof parsed.expectedSoaNo === "string")
        expectedSoaNo = parsed.expectedSoaNo;
      if (typeof parsed.referenceDate === "string")
        referenceDate = parsed.referenceDate;
      if (typeof parsed.returnCrops === "boolean")
        returnCrops = parsed.returnCrops;
      if (typeof parsed.timeBudgetMs === "number" && parsed.timeBudgetMs > 0)
        timeBudgetMs = parsed.timeBudgetMs;
    } catch {
      /* ignore */
    }
  };
  const dt = (docType || "").trim();
  if (dt.startsWith("{")) applyJsonOpts(dt);
  else if (dt) profile = dt.toLowerCase() as DocProfile;
  const prefixMatch = /^V3~(\{[\s\S]*?\}|[A-Za-z0-9_-]+)~([\s\S]*)$/.exec(
    cleanFileName,
  );
  if (prefixMatch) {
    const spec = prefixMatch[1].trim();
    cleanFileName = prefixMatch[2];
    if (spec.startsWith("{")) applyJsonOpts(spec);
    else if (spec) profile = spec.toLowerCase() as DocProfile;
  }
  const defaultBudgetMs = ariOpOfFileName(cleanFileName) === "R" ? 38000 : 42000;
  return {
    mode: mode || "auto",
    fileName: cleanFileName,
    rawBase64: pdfBase64 || "",
    profile,
    lang,
    expectedVendor,
    expectedTotal,
    expectedSoaNo,
    referenceDate,
    returnCrops,
    maxOcrPages:
      typeof maxOcrPages === "number" && maxOcrPages > 0 ? maxOcrPages : 0,
    timeBudgetMs: timeBudgetMs ?? defaultBudgetMs,
  };
}
function tryQuickAriJsonOp(fileName: string, t0: number): string | null {
  const op = ariOpOfFileName(fileName);
  if (op !== "M" && op !== "J") return null;
  const payload = fileName.slice(6);
  const res = op === "M" ? matchAriGlobal(payload) : joinAriSheets(payload);
  res.schemaVersion = "3.0";
  res.engine = "v3-clean-sheet";
  const elapsed = Date.now() - t0;
  res.readMs = elapsed;
  res.ms = { total: elapsed, native: 0, vision: 0, ocr: 0 };
  return JSON.stringify(res);
}
function buildSubGraph(
  allPages: PageModel[],
  keepPages: number[],
): LayoutGraph {
  const keepSet = new Set(keepPages);
  const subPages = allPages.filter((p) => keepSet.has(p.page));
  const subGraph = buildLayoutGraph(subPages);
  for (const pm of subPages) {
    if (pm.fields.length > 0) {
      const baseText = subGraph.pageText.get(pm.page) || "";
      const filledText = fillBlankRunsWithFields(baseText, pm.fields);
      if (filledText !== baseText) subGraph.pageText.set(pm.page, filledText);
    }
  }
  subGraph.fullText = subPages
    .map((p) => subGraph.pageText.get(p.page) || "")
    .filter((x) => Boolean(x))
    .join("\n");
  return subGraph;
}
function extractNativePdfPages(
  rawBytes: Uint8Array,
  maxPages = 120,
): {
  doc: PdfDocument;
  pages: PageModel[];
  graph: LayoutGraph;
  needsOcrPages: number[];
} {
  const doc = new PdfDocument(rawBytes);
  doc.open();
  const pageNodes = doc.collectPages(maxPages);
  const fontCache: Map<object, PdfFontInfo> = new Map<object, PdfFontInfo>();
  const pages = pageNodes.map((pn) => extractPageModel(doc, pn, fontCache));
  const fields = extractFormFields(doc, pageNodes);
  for (const f of fields) {
    const pm = pages[f.page - 1] || pages[0];
    if (pm) pm.fields.push(f);
  }
  for (const pm of pages) {
    if (pm.fields.length > 0 && pm.spans.length === 0) pm.method = "form";
  }
  const graph = buildLayoutGraph(pages);
  for (const pm of pages) {
    if (pm.fields.length > 0) {
      const baseText = graph.pageText.get(pm.page) || "";
      const filledText = fillBlankRunsWithFields(baseText, pm.fields);
      if (filledText !== baseText) {
        graph.pageText.set(pm.page, filledText);
      }
    }
  }
  graph.fullText = pages
    .map((p) => graph.pageText.get(p.page) || "")
    .filter((x) => Boolean(x))
    .join("\n");
  const needsOcrPages: number[] = [];
  for (const pm of pages) {
    const txtLen = (graph.pageText.get(pm.page) || "").replace(
      /\s+/g,
      "",
    ).length;
    const xfaCount = pm.fields.filter((f) => f.value.trim() !== "").length;
    if (txtLen < 20 && xfaCount < 2 && (pm.hasRaster || pm.imageCount > 0)) {
      needsOcrPages.push(pm.page);
    }
  }
  return { doc, pages, graph, needsOcrPages };
}
function buildFastNativeResult(
  opts: V3Options,
  rawBytes: Uint8Array,
  t0: number,
): string {
  const pm = parseModeFlags(opts.mode);
  if (pm.baseMode === "skip") {
    return JSON.stringify({
      schemaVersion: "3.0",
      engine: "v3-clean-sheet",
      ok: true,
      status: "skipped",
      code: "skipped",
    });
  }
  const tDec0 = Date.now();
  const { pages, graph, needsOcrPages } = extractNativePdfPages(rawBytes);
  const decMs = Date.now() - tDec0;
  if (pm.baseMode === "plan") {
    return JSON.stringify({
      schemaVersion: "3.0",
      engine: "v3-clean-sheet",
      ok: true,
      status: "planned",
      code: "planned",
      pages: pages.length,
      file: { pages: pages.length },
      ocrPages: needsOcrPages,
      needsOcrPages,
      plan: pages.map((p) => ({
        page: p.page,
        method: needsOcrPages.includes(p.page) ? "ocr" : p.method,
      })),
    });
  }
  if (pm.manualRotDeg !== 0 || pm.tableMode) {
    return JSON.stringify({
      schemaVersion: "3.0",
      ok: false,
      status: "needs_ocr",
      code: "needs_ocr",
      pages: pages.length,
      needsOcrPages,
    });
  }
  if (pm.pageList.length > 0) {
    const validList = pm.pageList.filter((p) => p >= 1 && p <= pages.length);
    if (
      validList.length === 0 ||
      validList.some((p) => needsOcrPages.includes(p))
    ) {
      return JSON.stringify({
        schemaVersion: "3.0",
        ok: false,
        status: "needs_ocr",
        code: "needs_ocr",
        pages: pages.length,
        needsOcrPages,
      });
    }
    const subGraph = buildSubGraph(pages, validList);
    const now = Date.now();
    const env = buildEnvelope(
      subGraph,
      opts,
      {
        totalMs: now - t0,
        decodeMs: decMs,
        nativeMs: decMs,
        visionMs: 0,
        ocrMs: 0,
        extractMs: now - t0 - decMs,
        ocrUsed: false,
        pagesProcessed: validList.length,
        spansExtracted: subGraph.pages.reduce((a, p) => a + p.spans.length, 0),
      },
      { totalPageCount: pages.length },
    );
    return JSON.stringify(env);
  }
  if (pm.pageNum > 0 && needsOcrPages.includes(pm.pageNum)) {
    return JSON.stringify({
      schemaVersion: "3.0",
      ok: false,
      status: "needs_ocr",
      code: "needs_ocr",
      pages: pages.length,
      needsOcrPages,
    });
  }
  if (
    pm.pageNum === 0 &&
    needsOcrPages.length > 0 &&
    (graph.fullText.replace(/\s+/g, "").length < 20 ||
      needsOcrPages.length === pages.length)
  ) {
    return JSON.stringify({
      schemaVersion: "3.0",
      ok: false,
      status: "needs_ocr",
      code: "needs_ocr",
      pages: pages.length,
      needsOcrPages,
    });
  }
  let ariParts: AriReceiptPartMeta[] | undefined;
  let pagesProcessed = pages.length;
  if (pm.pageNum > 0 && ariOpOfFileName(opts.fileName) === "R") {
    const includeAllNative =
      pm.pageNum === 1 && pm.all && needsOcrPages.length === 0;
    const selected = includeAllNative
      ? pages
      : pages.filter((p) => p.page === pm.pageNum);
    pagesProcessed = selected.length;
    ariParts = selected.map((p) => ({
      page: p.page,
      method: p.method,
      conf: p.conf,
      text: fillBlankRunsWithFields(graph.pageText.get(p.page) || "", p.fields),
    }));
  }
  const now = Date.now();
  const env = buildEnvelope(
    graph,
    opts,
    {
      totalMs: now - t0,
      decodeMs: decMs,
      nativeMs: decMs,
      visionMs: 0,
      ocrMs: 0,
      extractMs: now - t0 - decMs,
      ocrUsed: false,
      pagesProcessed,
      spansExtracted: pages.reduce((a, p) => a + p.spans.length, 0),
    },
    {
      ariParts,
      totalPageCount: pages.length,
      needsOcrPages: needsOcrPages.length > 0 ? needsOcrPages : undefined,
    },
  );
  return JSON.stringify(env);
}
function decodeBase64Input(b64: string): Uint8Array {
  let bytes = b64ToBytes(b64);
  if (bytes.length >= 16) {
    const head = latin1(bytes, 0, Math.min(8, bytes.length));
    if (
      head.startsWith("JVBER") ||
      head.startsWith("iVBOR") ||
      head.startsWith("/9j/") ||
      head.startsWith("data:")
    ) {
      bytes = b64ToBytes(latin1(bytes));
    }
  }
  return bytes;
}
// @NATIVE_MAIN_START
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
  void engineJs;
  void engineWasm;
  void langEng;
  void langFra;
  const t0 = Date.now();
  try {
    const opts = parseV3Options(
      mode,
      fileName,
      pdfBase64,
      maxOcrPages,
      docType,
    );
    const quick = tryQuickAriJsonOp(opts.fileName, t0);
    if (quick !== null) return quick;
    const pm = parseModeFlags(opts.mode);
    if (pm.baseMode === "skip") {
      return JSON.stringify({
        schemaVersion: "3.0",
        engine: "v3-clean-sheet",
        ok: true,
        status: "skipped",
        code: "skipped",
      });
    }
    const raw = decodeBase64Input(opts.rawBase64);
    const isPng =
      raw.length >= 4 &&
      raw[0] === 0x89 &&
      raw[1] === 0x50 &&
      raw[2] === 0x4e &&
      raw[3] === 0x47;
    const isJpeg =
      raw.length >= 3 && raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff;
    if (isPng || isJpeg) {
      if (pm.baseMode === "plan") {
        return JSON.stringify({
          schemaVersion: "3.0",
          engine: "v3-clean-sheet",
          ok: true,
          status: "planned",
          code: "planned",
          format: isPng ? "png" : "jpeg",
          pages: 1,
          file: { pages: 1 },
          ocrPages: [1],
          needsOcrPages: [1],
          plan: [{ page: 1, method: "ocr" }],
        });
      }
      return JSON.stringify({
        schemaVersion: "3.0",
        ok: false,
        status: "needs_ocr",
        code: "needs_ocr",
        format: isPng ? "png" : "jpeg",
        pages: 1,
      });
    }
    return buildFastNativeResult(opts, raw, t0);
  } catch (e) {
    const msg = String(e);
    const code = msg.includes("encrypted_pdf") ? "encrypted_pdf" : "internal";
    return JSON.stringify({
      schemaVersion: "3.0",
      ok: false,
      code,
      message: msg,
      readMs: Date.now() - t0,
    });
  }
}
// @NATIVE_MAIN_END
