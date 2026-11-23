import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const PDF_PADDING = Buffer.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

function md5(buf: Buffer): Buffer {
  return createHash('md5').update(buf).digest();
}

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    const t = s[i]; s[i] = s[j]; s[j] = t;
  }
  const out = Buffer.alloc(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    const t = s[i]; s[i] = s[j]; s[j] = t;
    out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

function padPwd(pwd: string): Buffer {
  const raw = Buffer.from(pwd, 'latin1');
  if (raw.length >= 32) return raw.subarray(0, 32);
  return Buffer.concat([raw, PDF_PADDING.subarray(0, 32 - raw.length)]);
}

function pdfEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export interface TextLineSpec {
  text: string;
  x?: number;
  y?: number;
  size?: number;
}

export interface FormFieldSpec {
  name: string;
  value: string;
  type?: 'Tx' | 'Btn' | 'Ch';
  rect?: [number, number, number, number];
}

export interface BuildPdfOptions {
  pages: (string[] | TextLineSpec[])[];
  fields?: FormFieldSpec[];
  compress?: boolean;
  encrypt?: {
    method: 'rc4-128' | 'aes-128';
    userPassword?: string;
    ownerPassword?: string;
    encryptMetadata?: boolean;
  };
}

/**
 * Builds a minimal ISO 32000-1 compliant PDF buffer for deterministic unit tests,
 * supporting FlateDecode streams, AcroForm fields, RC4-128 (V2/R3), and AES-128 (V4/R4).
 */
export function buildTestPdf(opts: BuildPdfOptions): Buffer {
  const objects: { num: number; dict?: string; stream?: Buffer; raw?: string; isEncrypt?: boolean }[] = [];
  const nextObj = () => objects.length + 1;

  // Reserve 1=Catalog, 2=Pages, 3=Font
  const catalogNum = nextObj();
  objects.push({ num: catalogNum });
  const pagesNum = nextObj();
  objects.push({ num: pagesNum });
  const fontNum = nextObj();
  objects.push({ num: fontNum, raw: '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>' });

  const pageNums: number[] = [];
  for (const pageLines of opts.pages) {
    const contentLines: string[] = [];
    let curY = 740;
    for (const item of pageLines) {
      const spec: TextLineSpec = typeof item === 'string' ? { text: item } : item;
      const x = spec.x ?? 48;
      const y = spec.y ?? curY;
      const size = spec.size ?? 10;
      contentLines.push(`BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${pdfEscape(spec.text)}) Tj ET`);
      curY -= 16;
    }
    const rawContent = Buffer.from(contentLines.join('\n'), 'latin1');
    const useFlate = opts.compress !== false;
    const streamData = useFlate ? deflateSync(rawContent) : rawContent;
    const contentNum = nextObj();
    objects.push({
      num: contentNum,
      dict: useFlate ? '/Filter/FlateDecode' : '',
      stream: streamData,
    });
    const pageNum = nextObj();
    pageNums.push(pageNum);
    objects.push({
      num: pageNum,
      raw: `<</Type/Page/Parent ${pagesNum} 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 ${fontNum} 0 R>>>>/Contents ${contentNum} 0 R>>`,
    });
  }

  let acroRef = '';
  if (opts.fields && opts.fields.length > 0) {
    const fieldNums: number[] = [];
    for (const f of opts.fields) {
      const fn = nextObj();
      fieldNums.push(fn);
      const ft = f.type ?? 'Tx';
      const rect = f.rect ?? [50, 600, 250, 618];
      const vPart = ft === 'Btn' ? `/V/${f.value}/AS/${f.value}` : `/V(${pdfEscape(f.value)})`;
      objects.push({
        num: fn,
        raw: `<</FT/${ft}/T(${pdfEscape(f.name)})${vPart}/P ${pageNums[0]} 0 R/Rect[${rect.join(' ')}]>>`,
      });
    }
    const acroNum = nextObj();
    objects.push({
      num: acroNum,
      raw: `<</Fields[${fieldNums.map((n) => `${n} 0 R`).join(' ')}]>>`,
    });
    acroRef = `/AcroForm ${acroNum} 0 R`;
  }

  objects[catalogNum - 1].raw = `<</Type/Catalog/Pages ${pagesNum} 0 R${acroRef}>>`;
  objects[pagesNum - 1].raw = `<</Type/Pages/Count ${pageNums.length}/Kids[${pageNums.map((n) => `${n} 0 R`).join(' ')}]>>`;

  const fileId = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  let encryptRef = '';

  if (opts.encrypt) {
    const isAes = opts.encrypt.method === 'aes-128';
    const V = isAes ? 4 : 2;
    const R = isAes ? 4 : 3;
    const P = -1852; // print allowed, copy/modify disallowed
    const encMeta = opts.encrypt.encryptMetadata ?? true;

    // Algorithm 3: Compute O value
    let oHash = md5(padPwd(opts.encrypt.ownerPassword ?? 'owner-lock'));
    for (let i = 0; i < 50; i++) oHash = md5(oHash);
    const oKey = oHash.subarray(0, 16);
    let O = padPwd(opts.encrypt.userPassword ?? '');
    for (let i = 0; i < 20; i++) {
      const k = Buffer.alloc(16);
      for (let b = 0; b < 16; b++) k[b] = oKey[b] ^ i;
      O = rc4(k, O);
    }

    // Algorithm 2: Compute encryption key
    const pBuf = Buffer.alloc(4);
    pBuf.writeInt32LE(P, 0);
    const keyParts = [padPwd(opts.encrypt.userPassword ?? ''), O, pBuf, fileId];
    if (R >= 4 && !encMeta) keyParts.push(Buffer.from([0xff, 0xff, 0xff, 0xff]));
    let fKey = md5(Buffer.concat(keyParts));
    for (let i = 0; i < 50; i++) fKey = md5(fKey.subarray(0, 16));
    const fileKey = fKey.subarray(0, 16);

    // Algorithm 5: Compute U value (R >= 3)
    const uHash = md5(Buffer.concat([PDF_PADDING, fileId]));
    let U16 = rc4(fileKey, uHash);
    for (let i = 1; i <= 19; i++) {
      const k = Buffer.alloc(16);
      for (let b = 0; b < 16; b++) k[b] = fileKey[b] ^ i;
      U16 = rc4(k, U16);
    }
    const U = Buffer.concat([U16, Buffer.alloc(16, 0)]);

    const deriveObjKey = (objNum: number, genNum = 0): Buffer => {
      const suffix = Buffer.from([
        objNum & 0xff,
        (objNum >> 8) & 0xff,
        (objNum >> 16) & 0xff,
        genNum & 0xff,
        (genNum >> 8) & 0xff,
      ]);
      const parts = isAes ? [fileKey, suffix, Buffer.from('sAlT', 'ascii')] : [fileKey, suffix];
      return md5(Buffer.concat(parts)).subarray(0, 16);
    };

    const encryptData = (objNum: number, data: Buffer): Buffer => {
      const k = deriveObjKey(objNum, 0);
      if (!isAes) return rc4(k, data);
      const iv = randomBytes(16);
      const cipher = createCipheriv('aes-128-cbc', k, iv);
      return Buffer.concat([iv, cipher.update(data), cipher.final()]);
    };

    // Encrypt all object streams & field literal strings
    for (const obj of objects) {
      if (obj.stream) {
        obj.stream = encryptData(obj.num, obj.stream);
      } else if (obj.raw && obj.raw.includes('/FT/')) {
        // Encrypt literal strings inside AcroForm field dictionaries (/T(...) and /V(...))
        obj.raw = obj.raw.replace(/\/(T|V)\(([^)]*)\)/g, (_m, k: string, inner: string) => {
          const enc = encryptData(obj.num, Buffer.from(inner, 'latin1')).toString('hex').toUpperCase();
          return `/${k}<${enc}>`;
        });
      }
    }

    const encNum = nextObj();
    encryptRef = `/Encrypt ${encNum} 0 R`;
    const cfPart = isAes
      ? `/CF<</StdCF<</Length 16/CFM/AESV2/AuthEvent/DocOpen>>>>/StmF/StdCF/StrF/StdCF/EncryptMetadata ${encMeta ? 'true' : 'false'}`
      : '';
    objects.push({
      num: encNum,
      isEncrypt: true,
      raw: `<</Filter/Standard/V ${V}/R ${R}/Length 128${cfPart}/O<${O.toString('hex').toUpperCase()}>/U<${U.toString('hex').toUpperCase()}>/P ${P}>>`,
    });
  }

  // Assemble PDF bytes
  const chunks: Buffer[] = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let offset = chunks[0].length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    let body: Buffer;
    if (obj.stream) {
      const hdr = Buffer.from(
        `${obj.num} 0 obj\n<<${obj.dict || ''}/Length ${obj.stream.length}>>\nstream\n`,
        'latin1',
      );
      const ftr = Buffer.from('\nendstream\nendobj\n', 'latin1');
      body = Buffer.concat([hdr, obj.stream, ftr]);
    } else {
      body = Buffer.from(`${obj.num} 0 obj\n${obj.raw}\nendobj\n`, 'latin1');
    }
    chunks.push(body);
    offset += body.length;
  }

  const xrefStart = offset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const idHex = fileId.toString('hex').toUpperCase();
  xrefLines.push(
    `trailer\n<</Size ${objects.length + 1}/Root ${catalogNum} 0 R${encryptRef}/ID[<${idHex}><${idHex}>]>>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );
  chunks.push(Buffer.from(xrefLines.join(''), 'latin1'));
  return Buffer.concat(chunks);
}
