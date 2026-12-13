#!/usr/bin/env node

// src/mcp.ts
import { writeFileSync } from "node:fs";
import { resolve as resolve2 } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// src/yaml-loader.ts
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import YAML from "yaml";

// src/fixture-dates.ts
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
var TEXT_DATES = /* @__PURE__ */ new Map([
  ["G4xG8 ARI Receipts", /* @__PURE__ */ new Set(["RDate", "GSRDate", "BillMonth"])],
  ["G4xG8 ARI Lines", /* @__PURE__ */ new Set(["TransDate"])],
  ["G4xG8 ARI Bills", /* @__PURE__ */ new Set(["RunDate", "DueDate", "BillMonth"])]
]);
function dateFromText(value) {
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T00:00:00" : value);
}
function hydrateDates(value) {
  if (value instanceof Date) return value;
  if (typeof value === "string" && ISO_DATE_RE.test(value)) {
    const date = dateFromText(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  if (Array.isArray(value)) return value.map(hydrateDates);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, hydrateDates(field)]));
  }
  return value;
}
function hydrateFixtureRow(source, row) {
  const textDates = TEXT_DATES.get(source);
  return Object.fromEntries(Object.entries(row).map(([key, field]) => [
    key,
    textDates?.has(key) ? field : hydrateDates(field)
  ]));
}

// src/yaml-loader.ts
var SKIP_DIRS = /* @__PURE__ */ new Set(["node_modules", ".git", "dist", "build", ".angular", ".next", ".cache"]);
function normalizeControlEntry(entry) {
  const keys = Object.keys(entry);
  if (keys.length === 0) return null;
  const name = keys[0];
  const body = entry[name] ?? {};
  const rawProps = body["Properties"] ?? {};
  const properties = {};
  for (const [pk, pv] of Object.entries(rawProps)) {
    if (pv !== void 0 && pv !== null) {
      properties[pk] = String(pv);
    }
  }
  const rawChildren = Array.isArray(body["Children"]) ? body["Children"] : [];
  const children = [];
  for (const child of rawChildren) {
    if (child && typeof child === "object") {
      const parsed = normalizeControlEntry(child);
      if (parsed) children.push(parsed);
    }
  }
  return {
    name,
    control: String(body["Control"] ?? ""),
    variant: body["Variant"] ? String(body["Variant"]) : void 0,
    properties,
    children
  };
}
function parseScreenFile(filePath, group) {
  const content = readFileSync(filePath, "utf8");
  const doc = YAML.parse(content);
  if (!doc || typeof doc !== "object") return [];
  const screensObj = doc["Screens"] ?? null;
  if (!screensObj || typeof screensObj !== "object") return [];
  const out = [];
  for (const [screenName, screenBodyRaw] of Object.entries(screensObj)) {
    const body = screenBodyRaw ?? {};
    const rawProps = body["Properties"] ?? {};
    const properties = {};
    for (const [pk, pv] of Object.entries(rawProps)) {
      if (pv !== void 0 && pv !== null) properties[pk] = String(pv);
    }
    const rawChildren = Array.isArray(body["Children"]) ? body["Children"] : [];
    const children = [];
    for (const child of rawChildren) {
      if (child && typeof child === "object") {
        const parsed = normalizeControlEntry(child);
        if (parsed) children.push(parsed);
      }
    }
    out.push({
      name: screenName,
      sourceFile: filePath,
      group,
      properties,
      children
    });
  }
  return out;
}
function findPaYamlFiles(dir, maxDepth = 4, depth = 0) {
  if (depth > maxDepth || !existsSync(dir)) return [];
  const results = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") && entry.name !== ".") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        results.push(...findPaYamlFiles(full, maxDepth, depth + 1));
      }
    } else if (entry.isFile() && entry.name.endsWith(".pa.yaml")) {
      results.push(full);
    }
  }
  return results;
}
function findNearbyAppYaml(startFile) {
  let dir = dirname(startFile);
  for (let i = 0; i < 4; i++) {
    const direct = join(dir, "App.pa.yaml");
    if (existsSync(direct)) return direct;
    const inSrc = join(dir, "Src", "App.pa.yaml");
    if (existsSync(inSrc)) return inSrc;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}
function readPreviewAsset(fixturesFile, name, suffix) {
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || !name.endsWith(suffix)) return;
  try {
    const directory = join(realpathSync(dirname(fixturesFile)), "preview-documents");
    const path = realpathSync(join(directory, name));
    if (dirname(path) === directory && statSync(path).isFile()) return readFileSync(path);
  } catch {
  }
  return void 0;
}
function loadDocumentFixture(row, fixturesFile) {
  if (!row.PreviewPdf) return row;
  const pdf = readPreviewAsset(fixturesFile, row.PreviewPdf, ".pdf");
  if (!pdf) return row;
  const pages = Array.isArray(row.PreviewPages) ? row.PreviewPages : [];
  const previewPages = pages.map((page) => {
    const bytes = readPreviewAsset(fixturesFile, page?.file, ".webp");
    return bytes ? { ...page, src: "data:image/webp;base64," + bytes.toString("base64") } : null;
  });
  return {
    ...row,
    contenttype: "application/pdf",
    content: pdf.toString("base64"),
    // A partial set of rendered pages must never stand in for the whole PDF.
    PreviewPages: previewPages.every(Boolean) ? previewPages : []
  };
}
function loadFixtures(targetPath, appFile, explicitFixturesPath) {
  const candidates = [];
  if (explicitFixturesPath) {
    candidates.push(resolve(explicitFixturesPath));
  }
  const resolvedTarget = resolve(targetPath);
  const targetDir = existsSync(resolvedTarget) && statSync(resolvedTarget).isFile() ? dirname(resolvedTarget) : resolvedTarget;
  candidates.push(join(targetDir, "preview.fixtures.json"));
  if (appFile) {
    const srcDir = dirname(appFile);
    candidates.push(join(srcDir, "preview.fixtures.json"));
    candidates.push(join(dirname(srcDir), "preview.fixtures.json"));
  }
  candidates.push(join(dirname(targetDir), "preview.fixtures.json"));
  for (const file of candidates) {
    if (existsSync(file) && statSync(file).isFile()) {
      try {
        const raw = JSON.parse(readFileSync(file, "utf8"));
        const hydrated = {};
        for (const [dsName, rows] of Object.entries(raw)) {
          if (Array.isArray(rows)) {
            hydrated[dsName] = rows.map((r) => {
              const row = hydrateFixtureRow(dsName, r);
              return dsName === "G4xG8 Request Documents" && row ? loadDocumentFixture(row, file) : row;
            });
          }
        }
        return { fixtures: hydrated, fixturesFile: file };
      } catch {
      }
    }
  }
  return { fixtures: {}, fixturesFile: null };
}
function loadPowerAppsProject(inputPath, explicitFixturesPath) {
  const resolved = resolve(inputPath);
  if (!existsSync(resolved)) {
    throw new Error(`Path does not exist: ${resolved}`);
  }
  const stat = statSync(resolved);
  let appFile = null;
  let screenFiles = [];
  const componentFiles = [];
  if (stat.isFile()) {
    if (basename(resolved) === "App.pa.yaml") {
      appFile = resolved;
      const dir = dirname(resolved);
      for (const f of readdirSync(dir)) {
        if (f.endsWith(".pa.yaml") && f !== "App.pa.yaml" && !f.startsWith("_")) {
          screenFiles.push({ file: join(dir, f), group: "app" });
        }
      }
    } else {
      screenFiles.push({ file: resolved, group: "app" });
      appFile = findNearbyAppYaml(resolved);
    }
  } else {
    const allFiles = findPaYamlFiles(resolved, 4).sort();
    appFile = allFiles.find((f) => basename(f) === "App.pa.yaml") ?? null;
    const appDir = appFile ? dirname(appFile) : null;
    for (const f of allFiles) {
      const base = basename(f);
      if (base === "App.pa.yaml" || base.startsWith("_")) continue;
      if (f.includes("/Components/") || f.includes("\\Components\\")) {
        componentFiles.push(f);
        continue;
      }
      const isPrimary = !appDir || dirname(f) === appDir;
      screenFiles.push({ file: f, group: isPrimary ? "app" : "experiment" });
    }
  }
  let formulas = "";
  let onStart = "";
  let startScreen = "";
  const appProps = {};
  if (appFile && existsSync(appFile)) {
    const doc = YAML.parse(readFileSync(appFile, "utf8"));
    const appObj = doc?.["App"] ?? {};
    const rawProps = appObj["Properties"] ?? {};
    for (const [k, v] of Object.entries(rawProps)) {
      if (v !== void 0 && v !== null) appProps[k] = String(v);
    }
    formulas = appProps["Formulas"] ?? "";
    onStart = appProps["OnStart"] ?? "";
    startScreen = appProps["StartScreen"] ?? "";
  }
  const screens = [];
  const seenNames = /* @__PURE__ */ new Set();
  screenFiles.sort((a, b) => a.group === b.group ? a.file.localeCompare(b.file) : a.group === "app" ? -1 : 1);
  for (const { file, group } of screenFiles) {
    try {
      const parsed = parseScreenFile(file, group);
      for (const s of parsed) {
        if (seenNames.has(s.name)) {
          s.name = `${s.name} (${basename(file, ".pa.yaml")})`;
        }
        seenNames.add(s.name);
        screens.push(s);
      }
    } catch {
    }
  }
  const components = {};
  for (const cf of componentFiles) {
    try {
      const doc = YAML.parse(readFileSync(cf, "utf8"));
      const defs = doc?.["ComponentDefinitions"] ?? {};
      for (const [cname, cbody] of Object.entries(defs)) {
        const parsed = normalizeControlEntry({ [cname]: cbody });
        if (parsed) components[cname] = parsed;
      }
    } catch {
    }
  }
  const { fixtures, fixturesFile } = loadFixtures(resolved, appFile, explicitFixturesPath);
  return {
    project: {
      app: {
        sourceFile: appFile ?? "",
        formulas,
        onStart,
        startScreen,
        properties: appProps
      },
      screens,
      components,
      loadedAt: (/* @__PURE__ */ new Date()).toISOString()
    },
    fixtures,
    fixturesFile,
    resolvedPath: resolved
  };
}

// src/powerfx/parser.ts
var TWO_CHAR_OPS = /* @__PURE__ */ new Set(["<=", ">=", "<>", "&&", "||"]);
var SINGLE_CHAR_OPS = /* @__PURE__ */ new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "!", "%"]);
var PUNCT = /* @__PURE__ */ new Set(["(", ")", "{", "}", "[", "]", ",", ":", ";", "."]);
function tokenize(input) {
  const tokens = [];
  let i = 0;
  const len = input.length;
  while (i < len) {
    const ch = input[i];
    if (ch === " " || ch === "	" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === "/" && input[i + 1] === "/") {
      i += 2;
      while (i < len && input[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && input[i + 1] === "*") {
      i += 2;
      while (i < len && !(input[i] === "*" && input[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === '"') {
      const start = i;
      i++;
      let str = "";
      while (i < len) {
        if (input[i] === '"') {
          if (input[i + 1] === '"') {
            str += '"';
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          str += input[i++];
        }
      }
      tokens.push({ kind: "string", value: str, pos: start });
      continue;
    }
    if (ch === "'") {
      const start = i;
      i++;
      let name = "";
      while (i < len) {
        if (input[i] === "'") {
          if (input[i + 1] === "'") {
            name += "'";
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          name += input[i++];
        }
      }
      tokens.push({ kind: "ident", value: name, pos: start });
      continue;
    }
    if (ch >= "0" && ch <= "9" || ch === "." && i + 1 < len && input[i + 1] >= "0" && input[i + 1] <= "9") {
      const start = i;
      while (i < len && input[i] >= "0" && input[i] <= "9") i++;
      if (i < len && input[i] === "." && i + 1 < len && input[i + 1] >= "0" && input[i + 1] <= "9") {
        i++;
        while (i < len && input[i] >= "0" && input[i] <= "9") i++;
      }
      if (i < len && (input[i] === "e" || input[i] === "E")) {
        i++;
        if (i < len && (input[i] === "+" || input[i] === "-")) i++;
        while (i < len && input[i] >= "0" && input[i] <= "9") i++;
      }
      tokens.push({ kind: "number", value: input.slice(start, i), pos: start });
      continue;
    }
    if (i + 1 < len && TWO_CHAR_OPS.has(input.slice(i, i + 2))) {
      tokens.push({ kind: "op", value: input.slice(i, i + 2), pos: i });
      i += 2;
      continue;
    }
    if (PUNCT.has(ch)) {
      tokens.push({ kind: "punct", value: ch, pos: i });
      i++;
      continue;
    }
    if (SINGLE_CHAR_OPS.has(ch)) {
      tokens.push({ kind: "op", value: ch, pos: i });
      i++;
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(input[i])) i++;
      tokens.push({ kind: "ident", value: input.slice(start, i), pos: start });
      continue;
    }
    i++;
  }
  tokens.push({ kind: "eof", value: "", pos: len });
  return tokens;
}
function isIdentStart(ch) {
  return ch >= "a" && ch <= "z" || ch >= "A" && ch <= "Z" || ch === "_" || ch === "@" || ch.charCodeAt(0) > 127;
}
function isIdentPart(ch) {
  return isIdentStart(ch) || ch >= "0" && ch <= "9";
}
var Parser = class {
  constructor(tokens) {
    this.tokens = tokens;
  }
  pos = 0;
  peek(offset = 0) {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }
  next() {
    const t = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }
  match(kind, value) {
    const t = this.peek();
    if (t.kind === kind && (value === void 0 || t.value === value)) {
      this.next();
      return true;
    }
    return false;
  }
  matchKeyword(kw) {
    const t = this.peek();
    if (t.kind === "ident" && t.value.toLowerCase() === kw.toLowerCase()) {
      this.next();
      return true;
    }
    return false;
  }
  parseChain() {
    const statements = [];
    while (this.peek().kind !== "eof" && !(this.peek().kind === "punct" && this.peek().value === "}")) {
      if (this.match("punct", ";")) continue;
      statements.push(this.parseOr());
      if (!this.match("punct", ";")) break;
    }
    if (statements.length === 0) return { type: "literal", value: null };
    if (statements.length === 1) return statements[0];
    return { type: "chain", statements };
  }
  parseSingle() {
    return this.parseOr();
  }
  parseOr() {
    let left = this.parseAnd();
    while (this.peek().kind === "op" && this.peek().value === "||" || this.peek().kind === "ident" && this.peek().value.toLowerCase() === "or") {
      this.next();
      const right = this.parseAnd();
      left = { type: "binary", op: "||", left, right };
    }
    return left;
  }
  parseAnd() {
    let left = this.parseComparison();
    while (this.peek().kind === "op" && this.peek().value === "&&" || this.peek().kind === "ident" && this.peek().value.toLowerCase() === "and") {
      this.next();
      const right = this.parseComparison();
      left = { type: "binary", op: "&&", left, right };
    }
    return left;
  }
  parseComparison() {
    let left = this.parseConcat();
    while (true) {
      const t = this.peek();
      if (t.kind === "op" && (t.value === "=" || t.value === "<>" || t.value === "<" || t.value === "<=" || t.value === ">" || t.value === ">=")) {
        this.next();
        const right = this.parseConcat();
        left = { type: "binary", op: t.value, left, right };
      } else if (t.kind === "ident" && (t.value.toLowerCase() === "in" || t.value.toLowerCase() === "exactin")) {
        const op = t.value.toLowerCase();
        this.next();
        const right = this.parseConcat();
        left = { type: "binary", op, left, right };
      } else {
        break;
      }
    }
    return left;
  }
  parseConcat() {
    let left = this.parseAdd();
    while (this.peek().kind === "op" && this.peek().value === "&") {
      this.next();
      const right = this.parseAdd();
      left = { type: "binary", op: "&", left, right };
    }
    return left;
  }
  parseAdd() {
    let left = this.parseMul();
    while (this.peek().kind === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next().value;
      const right = this.parseMul();
      left = { type: "binary", op, left, right };
    }
    return left;
  }
  parseMul() {
    let left = this.parsePower();
    while (this.peek().kind === "op" && (this.peek().value === "*" || this.peek().value === "/")) {
      const op = this.next().value;
      const right = this.parsePower();
      left = { type: "binary", op, left, right };
    }
    return left;
  }
  parsePower() {
    let left = this.parseUnary();
    while (this.peek().kind === "op" && this.peek().value === "^") {
      this.next();
      const right = this.parseUnary();
      left = { type: "binary", op: "^", left, right };
    }
    return left;
  }
  parseUnary() {
    const t = this.peek();
    if (t.kind === "op" && (t.value === "!" || t.value === "-" || t.value === "+")) {
      this.next();
      return { type: "unary", op: t.value, arg: this.parseUnary() };
    }
    if (t.kind === "ident" && t.value.toLowerCase() === "not") {
      if (!(this.peek(1).kind === "punct" && this.peek(1).value === "(")) {
        this.next();
        return { type: "unary", op: "!", arg: this.parseUnary() };
      }
    }
    return this.parsePostfix();
  }
  parsePostfix() {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match("punct", ".")) {
        const prop = this.next();
        expr = { type: "member", object: expr, property: prop.value };
      } else if (this.match("punct", "(")) {
        const args = [];
        if (!(this.peek().kind === "punct" && this.peek().value === ")")) {
          while (true) {
            args.push(this.parseChain());
            if (!this.match("punct", ",")) break;
          }
        }
        this.match("punct", ")");
        expr = { type: "call", callee: expr, args };
      } else if (this.peek().kind === "op" && this.peek().value === "%") {
        this.next();
        expr = { type: "binary", op: "/", left: expr, right: { type: "literal", value: 100 } };
      } else if (this.matchKeyword("as")) {
        const alias = this.next().value;
        expr = { type: "as", expr, alias };
      } else {
        break;
      }
    }
    return expr;
  }
  parsePrimary() {
    const t = this.peek();
    if (t.kind === "number") {
      this.next();
      return { type: "literal", value: Number(t.value) };
    }
    if (t.kind === "string") {
      this.next();
      return { type: "literal", value: t.value };
    }
    if (t.kind === "ident") {
      this.next();
      const lower = t.value.toLowerCase();
      if (lower === "true") return { type: "literal", value: true };
      if (lower === "false") return { type: "literal", value: false };
      return { type: "ident", name: t.value };
    }
    if (this.match("punct", "(")) {
      const inner = this.parseChain();
      this.match("punct", ")");
      return inner;
    }
    if (this.match("punct", "[")) {
      const items = [];
      if (!(this.peek().kind === "punct" && this.peek().value === "]")) {
        while (true) {
          items.push(this.parseOr());
          if (!this.match("punct", ",")) break;
        }
      }
      this.match("punct", "]");
      return { type: "array", items };
    }
    if (this.match("punct", "{")) {
      if (this.match("punct", "}")) {
        return { type: "record", fields: [] };
      }
      const first = this.peek(0);
      const second = this.peek(1);
      if ((first.kind === "ident" || first.kind === "string") && second.kind === "punct" && second.value === ":") {
        const fields = [];
        while (this.peek().kind !== "eof" && !(this.peek().kind === "punct" && this.peek().value === "}")) {
          const keyTok = this.next();
          this.match("punct", ":");
          const value = this.parseOr();
          fields.push({ key: keyTok.value, value });
          if (!this.match("punct", ",")) break;
        }
        this.match("punct", "}");
        return { type: "record", fields };
      } else {
        const statements = [];
        while (this.peek().kind !== "eof" && !(this.peek().kind === "punct" && this.peek().value === "}")) {
          if (this.match("punct", ";")) continue;
          statements.push(this.parseOr());
          this.match("punct", ";");
        }
        this.match("punct", "}");
        return { type: "block", statements };
      }
    }
    this.next();
    return { type: "literal", value: null };
  }
};
var exprCache = /* @__PURE__ */ new Map();
function parseFormula(raw) {
  const cleaned = raw.trim().startsWith("=") ? raw.trim().slice(1) : raw;
  const cached = exprCache.get(cleaned);
  if (cached) return cached;
  const tokens = tokenize(cleaned);
  const parser = new Parser(tokens);
  const ast = parser.parseChain();
  exprCache.set(cleaned, ast);
  return ast;
}
function parseNamedFormulas(rawFormulas) {
  const src = rawFormulas.trim().startsWith("=") ? rawFormulas.trim().slice(1) : rawFormulas;
  const tokens = tokenize(src);
  const defs = [];
  let i = 0;
  const len = tokens.length;
  while (i < len && tokens[i].kind !== "eof") {
    if (tokens[i].kind === "punct" && tokens[i].value === ";") {
      i++;
      continue;
    }
    if (tokens[i].kind !== "ident") {
      i++;
      continue;
    }
    const name = tokens[i].value;
    i++;
    let params;
    if (i < len && tokens[i].kind === "punct" && tokens[i].value === "(") {
      params = [];
      i++;
      while (i < len && !(tokens[i].kind === "punct" && tokens[i].value === ")")) {
        if (tokens[i].kind === "ident") {
          params.push(tokens[i].value);
          i++;
          if (i < len && tokens[i].kind === "punct" && tokens[i].value === ":") {
            i++;
            if (i < len && tokens[i].kind === "ident") i++;
          }
        }
        if (i < len && tokens[i].kind === "punct" && tokens[i].value === ",") {
          i++;
        } else if (i < len && !(tokens[i].kind === "punct" && tokens[i].value === ")")) {
          i++;
        }
      }
      if (i < len && tokens[i].kind === "punct" && tokens[i].value === ")") i++;
      if (i < len && tokens[i].kind === "punct" && tokens[i].value === ":") {
        i++;
        if (i < len && tokens[i].kind === "ident") i++;
      }
    }
    if (i < len && tokens[i].kind === "op" && tokens[i].value === "=") {
      i++;
    } else {
      while (i < len && !(tokens[i].kind === "punct" && tokens[i].value === ";")) i++;
      continue;
    }
    const bodyStart = i;
    let depthParen = 0;
    let depthBrace = 0;
    let depthBracket = 0;
    while (i < len && tokens[i].kind !== "eof") {
      const t = tokens[i];
      if (t.kind === "punct") {
        if (t.value === "(") depthParen++;
        else if (t.value === ")") depthParen = Math.max(0, depthParen - 1);
        else if (t.value === "{") depthBrace++;
        else if (t.value === "}") depthBrace = Math.max(0, depthBrace - 1);
        else if (t.value === "[") depthBracket++;
        else if (t.value === "]") depthBracket = Math.max(0, depthBracket - 1);
        else if (t.value === ";" && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
          break;
        }
      }
      i++;
    }
    const bodyTokens = tokens.slice(bodyStart, i);
    bodyTokens.push({ kind: "eof", value: "", pos: tokens[i]?.pos ?? src.length });
    const rawStartPos = tokens[bodyStart]?.pos ?? 0;
    const rawEndPos = tokens[i]?.pos ?? src.length;
    const parser = new Parser(bodyTokens);
    const expr = parser.parseChain();
    defs.push({
      name,
      params,
      expr,
      raw: src.slice(rawStartPos, rawEndPos).trim()
    });
    if (i < len && tokens[i].kind === "punct" && tokens[i].value === ";") {
      i++;
    }
  }
  return defs;
}

// src/powerfx/format-date.ts
function formatDate(d, fmt, lang) {
  const isFR = (lang || "").toLowerCase().startsWith("fr");
  const monthsShortEN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthsShortFR = ["janv.", "f\xE9vr.", "mars", "avr.", "mai", "juin", "juil.", "ao\xFBt", "sept.", "oct.", "nov.", "d\xE9c."];
  const monthsLongEN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthsLongFR = ["janvier", "f\xE9vrier", "mars", "avril", "mai", "juin", "juillet", "ao\xFBt", "septembre", "octobre", "novembre", "d\xE9cembre"];
  const daysShortEN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const daysShortFR = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  const daysLongEN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const daysLongFR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const pad2 = (n) => String(n).padStart(2, "0");
  return fmt.replace(/yyyy|yy|mmmm|mmm|mm|dddd|ddd|dd|\bd\b|hh|ss/gi, (tok, offset) => {
    switch (tok.toLowerCase()) {
      case "yyyy":
        return String(d.getFullYear());
      case "yy":
        return String(d.getFullYear()).slice(-2);
      case "mmmm":
        return (isFR ? monthsLongFR : monthsLongEN)[d.getMonth()];
      case "mmm":
        return (isFR ? monthsShortFR : monthsShortEN)[d.getMonth()];
      case "mm": {
        const minutes = /hh?:?$/i.test(fmt.slice(0, offset)) || /^:?ss?/i.test(fmt.slice(offset + 2));
        return pad2(minutes ? d.getMinutes() : d.getMonth() + 1);
      }
      case "dddd":
        return (isFR ? daysLongFR : daysLongEN)[d.getDay()];
      case "ddd":
        return (isFR ? daysShortFR : daysShortEN)[d.getDay()];
      case "dd":
        return pad2(d.getDate());
      case "d":
        return String(d.getDate());
      case "hh":
        return pad2(d.getHours());
      case "ss":
        return pad2(d.getSeconds());
      default:
        return tok;
    }
  });
}

// src/powerfx/runtime.ts
var POWER_ENUMS = {
  Color: {
    White: "#FFFFFF",
    Black: "#000000",
    Transparent: "rgba(0,0,0,0)",
    Red: "#FF0000",
    Green: "#008000",
    Blue: "#0000FF",
    Gray: "#808080",
    LightGray: "#D3D3D3",
    DarkGray: "#A9A9A9",
    Navy: "#000080",
    Orange: "#FFA500",
    Yellow: "#FFFF00"
  },
  Font: {
    "Segoe UI": '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif',
    "Open Sans": '"Open Sans", "Segoe UI", sans-serif',
    Lato: 'Lato, "Segoe UI", sans-serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    "Courier New": '"Courier New", Consolas, monospace',
    Consolas: 'Consolas, "Courier New", monospace',
    Arial: "Arial, Helvetica, sans-serif",
    Verdana: "Verdana, sans-serif"
  },
  FontWeight: {
    Lighter: 300,
    Normal: 400,
    Semibold: 600,
    Bold: 700
  },
  Align: {
    Left: "left",
    Center: "center",
    Right: "right",
    Justify: "justify"
  },
  VerticalAlign: {
    Top: "flex-start",
    Middle: "center",
    Bottom: "flex-end"
  },
  LayoutDirection: {
    Horizontal: "row",
    Vertical: "column"
  },
  LayoutAlignItems: {
    Start: "flex-start",
    Center: "center",
    End: "flex-end",
    Stretch: "stretch"
  },
  LayoutJustifyContent: {
    Start: "flex-start",
    Center: "center",
    End: "flex-end",
    SpaceBetween: "space-between"
  },
  AlignInContainer: {
    SetByContainer: "auto",
    Start: "flex-start",
    Center: "center",
    End: "flex-end",
    Stretch: "stretch"
  },
  LayoutOverflow: {
    Hide: "hidden",
    Scroll: "auto"
  },
  LayoutMode: {
    Auto: "auto",
    Manual: "manual"
  },
  BorderStyle: {
    None: "none",
    Solid: "solid",
    Dashed: "dashed",
    Dotted: "dotted"
  },
  DropShadow: {
    None: "none",
    Light: "0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06)",
    Regular: "0 4px 10px rgba(0,0,0,0.12)",
    Semibold: "0 6px 16px rgba(0,0,0,0.16)",
    Bold: "0 10px 24px rgba(0,0,0,0.22)",
    ExtraBold: "0 16px 32px rgba(0,0,0,0.28)"
  },
  DisplayMode: {
    Edit: "Edit",
    Disabled: "Disabled",
    View: "View"
  },
  TextMode: {
    SingleLine: "SingleLine",
    MultiLine: "MultiLine",
    Password: "Password"
  },
  Appearance: {
    Outline: "Outline",
    FilledDarker: "FilledDarker",
    FilledLighter: "FilledLighter"
  },
  MatchOptions: {
    Complete: "^c$",
    BeginsWith: "^c",
    EndsWith: "c$",
    Contains: "c",
    IgnoreCase: "i",
    Multiline: "m",
    DotAll: "s"
  },
  SortOrder: {
    Ascending: "Ascending",
    Descending: "Descending"
  },
  ScreenTransition: {
    None: "None",
    Fade: "Fade",
    Cover: "Cover",
    UnCover: "UnCover"
  },
  NotificationType: {
    Information: "info",
    Success: "success",
    Warning: "warning",
    Error: "error"
  },
  TimeUnit: {
    Milliseconds: "Milliseconds",
    Seconds: "Seconds",
    Minutes: "Minutes",
    Hours: "Hours",
    Days: "Days",
    Months: "Months",
    Quarters: "Quarters",
    Years: "Years"
  },
  StartOfWeek: {
    Sunday: 1,
    Monday: 2,
    MondayZero: 11,
    Tuesday: 12,
    Wednesday: 13,
    Thursday: 14,
    Friday: 15,
    Saturday: 16
  },
  ImagePosition: {
    Fit: "contain",
    Fill: "cover",
    Stretch: "fill",
    Center: "none",
    Tile: "none"
  },
  Overflow: {
    Hidden: "hidden",
    Scroll: "auto"
  }
};
function isBlank(v) {
  return v === null || v === void 0 || v === "" || typeof v === "number" && Number.isNaN(v);
}
function isTruthy(v) {
  if (v === null || v === void 0 || v === false || v === 0 || v === "") return false;
  return true;
}
function toNumber(v) {
  if (v === null || v === void 0 || v === "") return 0;
  if (typeof v === "number") return Number.isNaN(v) ? 0 : v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  const n = Number(String(v).replace(/,/g, "").trim());
  return Number.isNaN(n) ? 0 : n;
}
function toStringVal(v) {
  if (v === null || v === void 0) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return Number.isNaN(v) ? "" : String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return v.toISOString();
  return "";
}
function asTable(v) {
  if (!Array.isArray(v)) return [];
  return v.map(
    (item) => item !== null && typeof item === "object" && !Array.isArray(item) && !(item instanceof Date) ? item : { Value: item }
  );
}
function fxEquals(a, b) {
  if (isBlank(a) && isBlank(b)) return true;
  if (isBlank(a) || isBlank(b)) return false;
  if (typeof a === "string" && typeof b === "string") {
    return a.toLowerCase() === b.toLowerCase();
  }
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (typeof a === "number" && typeof b === "number") {
    return a === b;
  }
  return a === b;
}
function fxCompare(a, b) {
  if (isBlank(a) && isBlank(b)) return 0;
  if (isBlank(a)) return -1;
  if (isBlank(b)) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  const sa = toStringVal(a).toLowerCase();
  const sb = toStringVal(b).toLowerCase();
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function parseHexColor(input) {
  const s = input.trim();
  if (!s.startsWith("#")) return null;
  const h = s.slice(1);
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
      1
    ];
  }
  if (h.length === 6) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      1
    ];
  }
  if (h.length === 8) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      parseInt(h.slice(6, 8), 16) / 255
    ];
  }
  return null;
}
function formatNumber(n, fmt, lang) {
  const isFR = (lang || "").toLowerCase().startsWith("fr");
  const hasDollar = fmt.includes("$");
  const hasPercent = fmt.includes("%");
  const value = hasPercent ? n * 100 : n;
  const decMatch = fmt.match(/\.([0#]+)/);
  const decimals = decMatch ? decMatch[1].length : 0;
  const formatted = new Intl.NumberFormat(isFR ? "fr-CA" : "en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: fmt.includes(",")
  }).format(value);
  if (hasDollar) return (value < 0 ? "-" : "") + "$" + formatted.replace(/^-/, "");
  if (hasPercent) return formatted + "%";
  return formatted;
}
var PowerFxRuntime = class {
  vars = /* @__PURE__ */ new Map();
  collections = /* @__PURE__ */ new Map();
  dataSources = /* @__PURE__ */ new Map();
  namedFormulas = /* @__PURE__ */ new Map();
  udfs = /* @__PURE__ */ new Map();
  controls = /* @__PURE__ */ new Map();
  controlNodes = /* @__PURE__ */ new Map();
  controlInputValues = /* @__PURE__ */ new Map();
  params = /* @__PURE__ */ new Map();
  user = {
    Email: "albert.kim@ecn.forces.gc.ca",
    FullName: "WO Albert Kim",
    Image: ""
  };
  appWidth = 1366;
  appHeight = 768;
  activeScreen = "scrTestIntro";
  navStack = [];
  notifications = [];
  diagnostics = [];
  version = 0;
  notifySeq = 1;
  nextId = 5e3;
  formulaCache = /* @__PURE__ */ new Map();
  evaluatingFormulas = /* @__PURE__ */ new Set();
  onNavigateCb;
  onStateChangeCb;
  setCallbacks(cbs) {
    this.onNavigateCb = cbs.onNavigate;
    this.onStateChangeCb = cbs.onStateChange;
  }
  loadScreens(screens) {
    this.controlNodes.clear();
    const walk = (nodes) => {
      for (const n of nodes) {
        this.controlNodes.set(n.name, n);
        if (n.children.length > 0) walk(n.children);
      }
    };
    for (const s of screens) walk(s.children);
  }
  loadDataSources(sources) {
    this.dataSources.clear();
    for (const [k, rows] of Object.entries(sources)) {
      this.dataSources.set(k, rows.map((r) => hydrateFixtureRow(k, r)));
    }
    this.invalidateCache();
  }
  loadAppFormulas(rawFormulas) {
    this.namedFormulas.clear();
    this.udfs.clear();
    const defs = parseNamedFormulas(rawFormulas);
    for (const def of defs) {
      if (def.params !== void 0) {
        this.udfs.set(def.name, def);
      } else {
        this.namedFormulas.set(def.name, def);
      }
    }
    this.invalidateCache();
  }
  runOnStart(rawOnStart) {
    if (!rawOnStart?.trim()) return;
    this.evalFormula(rawOnStart, {}, "App.OnStart");
    this.bumpVersion();
  }
  invalidateCache() {
    this.formulaCache.clear();
  }
  bumpVersion() {
    this.version++;
    this.formulaCache.clear();
    this.onStateChangeCb?.();
  }
  updateControlMetrics(name, patch, silent = false) {
    const prev = this.controls.get(name) ?? { width: 0, height: 0 };
    const next = { ...prev, ...patch };
    const changed = Math.abs((prev.width ?? 0) - (next.width ?? 0)) > 0.5 || Math.abs((prev.height ?? 0) - (next.height ?? 0)) > 0.5 || prev.visible !== next.visible || prev.text !== next.text || prev.selected !== next.selected;
    this.controls.set(name, next);
    if (changed && !silent) {
      this.bumpVersion();
    }
  }
  setControlValue(name, val) {
    this.controlInputValues.set(name, val);
    this.bumpVersion();
  }
  clearDiagnostics() {
    this.diagnostics = [];
  }
  recordDiagnostic(context, formula, err) {
    if (this.diagnostics.length > 80) return;
    const msg = err instanceof Error ? err.message : String(err);
    const exists = this.diagnostics.some((d) => d.context === context && d.error === msg);
    if (!exists) {
      this.diagnostics.push({ context, formula: formula.slice(0, 140), error: msg });
    }
  }
  evalFormula(raw, scope = {}, context = "") {
    if (raw === void 0 || raw === null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return "";
    if (!trimmed.startsWith("=")) {
      return raw;
    }
    try {
      const ast = parseFormula(trimmed);
      return this.evalExpr(ast, scope);
    } catch (err) {
      this.recordDiagnostic(context, trimmed, err);
      return null;
    }
  }
  evalAction(raw, scope = {}, context = "") {
    if (!raw?.trim()) return;
    this.evalFormula(raw, scope, context);
    this.bumpVersion();
  }
  evalNamedFormula(name) {
    if (this.formulaCache.has(name)) {
      return this.formulaCache.get(name);
    }
    if (this.evaluatingFormulas.has(name)) {
      return null;
    }
    const def = this.namedFormulas.get(name);
    if (!def) return void 0;
    this.evaluatingFormulas.add(name);
    try {
      const val = this.evalExpr(def.expr, {});
      this.formulaCache.set(name, val);
      return val;
    } catch (err) {
      this.recordDiagnostic(`App.Formulas.${name}`, def.raw, err);
      return null;
    } finally {
      this.evaluatingFormulas.delete(name);
    }
  }
  evalExpr(expr, scope) {
    switch (expr.type) {
      case "literal":
        return expr.value;
      case "ident":
        return this.resolveIdent(expr.name, scope);
      case "unary": {
        const v = this.evalExpr(expr.arg, scope);
        if (expr.op === "!") return !isTruthy(v);
        if (expr.op === "-") return -toNumber(v);
        if (expr.op === "+") return +toNumber(v);
        return v;
      }
      case "binary":
        return this.evalBinary(expr.op, expr.left, expr.right, scope);
      case "member":
        return this.evalMember(expr.object, expr.property, scope);
      case "call":
        return this.evalCall(expr.callee, expr.args, scope);
      case "record": {
        const rec = {};
        for (const f of expr.fields) {
          rec[f.key] = this.evalExpr(f.value, scope);
        }
        return rec;
      }
      case "array":
        return expr.items.map((item) => ({ Value: this.evalExpr(item, scope) }));
      case "as":
        return this.evalExpr(expr.expr, scope);
      case "chain":
      case "block": {
        let last = null;
        for (const st of expr.statements) {
          last = this.evalExpr(st, scope);
        }
        return last;
      }
    }
  }
  resolveIdent(name, scope) {
    if (name === "Self" && scope.self) {
      return this.makeSelfProxy(scope.self);
    }
    if (name === "Parent" && scope.parent) {
      return scope.parent;
    }
    if (name === "ThisItem" && scope.thisItem !== void 0) {
      return scope.thisItem;
    }
    if (name === "ThisRecord" && scope.thisRecord !== void 0) {
      return scope.thisRecord;
    }
    if (name === "App") {
      return {
        Width: this.appWidth,
        Height: this.appHeight,
        ActiveScreen: { Name: this.activeScreen }
      };
    }
    if (scope.aliases && name in scope.aliases) {
      return scope.aliases[name];
    }
    if (scope.locals && name in scope.locals) {
      return scope.locals[name];
    }
    if (scope.thisRecord && typeof scope.thisRecord === "object" && name in scope.thisRecord) {
      return scope.thisRecord[name];
    }
    if (scope.thisItem && typeof scope.thisItem === "object" && name in scope.thisItem) {
      return scope.thisItem[name];
    }
    if (name in POWER_ENUMS) {
      return POWER_ENUMS[name];
    }
    if (this.vars.has(name)) {
      return this.vars.get(name);
    }
    if (this.collections.has(name)) {
      return this.collections.get(name);
    }
    if (this.dataSources.has(name)) {
      return this.dataSources.get(name);
    }
    if (this.namedFormulas.has(name)) {
      return this.evalNamedFormula(name);
    }
    if (this.controls.has(name) || this.controlNodes.has(name)) {
      return this.makeControlObject(name);
    }
    if (name.startsWith("col")) return [];
    if (name.startsWith("scr")) return { Name: name };
    return null;
  }
  makeSelfProxy(self) {
    const metrics = self.metrics ?? this.controls.get(self.name) ?? { width: 0, height: 0 };
    const inputVal = this.controlInputValues.get(self.name);
    return {
      Width: metrics.width,
      Height: metrics.height,
      X: metrics.x ?? 0,
      Y: metrics.y ?? 0,
      Visible: metrics.visible ?? true,
      Text: inputVal !== void 0 && typeof inputVal === "string" ? inputVal : metrics.text ?? (self.getProp ? self.getProp("Text") : ""),
      Selected: inputVal !== void 0 && typeof inputVal === "object" ? inputVal : metrics.selected ?? null,
      Value: inputVal !== void 0 ? inputVal : metrics.value ?? "",
      AllItems: metrics.allItems ?? [],
      __self: self
    };
  }
  makeControlObject(name) {
    const m = this.controls.get(name) ?? { width: 0, height: 0 };
    const inputVal = this.controlInputValues.get(name);
    const node = this.controlNodes.get(name);
    const base = {
      Width: m.width,
      Height: m.height,
      X: m.x ?? 0,
      Y: m.y ?? 0,
      Visible: m.visible ?? true,
      Text: inputVal !== void 0 && typeof inputVal === "string" ? inputVal : m.text ?? "",
      Selected: inputVal !== void 0 && typeof inputVal === "object" ? inputVal : m.selected ?? null,
      Value: inputVal !== void 0 ? inputVal : m.value ?? "",
      AllItems: m.allItems ?? [],
      __controlName: name
    };
    if (node) {
      base["__node"] = node;
    }
    return base;
  }
  evalMember(objExpr, property, scope) {
    if (objExpr.type === "ident" && objExpr.name === "Self" && scope.self) {
      if (property === "TemplateHeight" && scope.self.properties["TemplateSize"]) {
        const gallery = this.controlNodes.get(scope.self.name);
        if (gallery?.control.startsWith("Gallery") && gallery.variant !== "Horizontal") {
          return scope.self.getProp ? scope.self.getProp("TemplateSize") : this.evalFormula(scope.self.properties["TemplateSize"], scope, gallery.name + ".TemplateSize");
        }
      }
      if (property === "Text" && scope.self.getProp) {
        const inputVal = this.controlInputValues.get(scope.self.name);
        if (typeof inputVal === "string") return inputVal;
        return scope.self.getProp("Text");
      }
      if (property === "Selected") {
        const inputVal = this.controlInputValues.get(scope.self.name);
        if (inputVal !== void 0) return inputVal;
      }
    }
    const obj = this.evalExpr(objExpr, scope);
    if (obj === null || obj === void 0) return null;
    if (Array.isArray(obj)) {
      return obj.map(
        (row) => row && typeof row === "object" ? row[property] : void 0
      );
    }
    if (typeof obj === "object") {
      const rec = obj;
      if (rec["__node"] && !(property in rec)) {
        const ctrlNode = rec["__node"];
        if (ctrlNode.properties[property] !== void 0) {
          return this.evalFormula(ctrlNode.properties[property], {}, `${ctrlNode.name}.${property}`);
        }
      }
      if (property in rec) return rec[property];
      const lower = property.toLowerCase();
      for (const k of Object.keys(rec)) {
        if (k.toLowerCase() === lower) return rec[k];
      }
      if (objExpr.type === "ident" && objExpr.name === "Self" && scope.self?.getProp) {
        const key = Object.keys(scope.self.properties).find((k) => k.toLowerCase() === lower);
        if (key !== void 0) return scope.self.getProp(key);
      }
    }
    return null;
  }
  evalBinary(op, leftExpr, rightExpr, scope) {
    if (op === "&&") {
      return isTruthy(this.evalExpr(leftExpr, scope)) && isTruthy(this.evalExpr(rightExpr, scope));
    }
    if (op === "||") {
      return isTruthy(this.evalExpr(leftExpr, scope)) || isTruthy(this.evalExpr(rightExpr, scope));
    }
    const left = this.evalExpr(leftExpr, scope);
    const right = this.evalExpr(rightExpr, scope);
    switch (op) {
      case "&":
        return toStringVal(left) + toStringVal(right);
      case "+":
        return toNumber(left) + toNumber(right);
      case "-":
        return toNumber(left) - toNumber(right);
      case "*":
        return toNumber(left) * toNumber(right);
      case "/": {
        const d = toNumber(right);
        return d === 0 ? 0 : toNumber(left) / d;
      }
      case "^":
        return Math.pow(toNumber(left), toNumber(right));
      case "=":
        return fxEquals(left, right);
      case "<>":
        return !fxEquals(left, right);
      case "<":
        return fxCompare(left, right) < 0;
      case "<=":
        return fxCompare(left, right) <= 0;
      case ">":
        return fxCompare(left, right) > 0;
      case ">=":
        return fxCompare(left, right) >= 0;
      case "in":
      case "exactin": {
        const exact = op === "exactin";
        if (Array.isArray(right)) {
          return right.some((item) => {
            const val = item && typeof item === "object" && "Value" in item ? item["Value"] : item;
            if (exact && typeof left === "string" && typeof val === "string") {
              return left === val;
            }
            return fxEquals(left, val);
          });
        }
        const needle = toStringVal(left);
        const hay = toStringVal(right);
        if (!needle) return true;
        return exact ? hay.includes(needle) : hay.toLowerCase().includes(needle.toLowerCase());
      }
      default:
        return null;
    }
  }
  evalCall(callee, args, scope) {
    if (callee.type === "member") {
      const target = callee.object.type === "ident" ? callee.object.name : "";
      const method = callee.property;
      if (target.toLowerCase() === "g4xg8getrequestdocument" && method.toLowerCase() === "run" && args.length === 1) {
        const id = this.evalExpr(args[0], scope);
        const doc = this.dataSources.get("G4xG8 Request Documents")?.find((row) => row.ID === id);
        return doc?.content ? { contenttype: doc.contenttype, content: doc.content } : null;
      }
      if (target.includes("Office365Users") && method.startsWith("SearchUser")) {
        return [
          { DisplayName: "WO Albert Kim", Mail: "albert.kim@ecn.forces.gc.ca", JobTitle: "G8 Fin Ops" },
          { DisplayName: "Maj Sarah Chen", Mail: "sarah.chen@ecn.forces.gc.ca", JobTitle: "DCO 32 CBG" },
          { DisplayName: "Capt Marc Tremblay", Mail: "marc.tremblay@ecn.forces.gc.ca", JobTitle: "Adjt QOR of C" }
        ];
      }
      return null;
    }
    if (callee.type !== "ident") return null;
    const rawName = callee.name;
    const fn = rawName.toLowerCase();
    const udf = this.udfs.get(rawName);
    if (udf) {
      const locals = {};
      (udf.params ?? []).forEach((p, idx) => {
        locals[p] = args[idx] ? this.evalExpr(args[idx], scope) : null;
      });
      return this.evalExpr(udf.expr, { locals });
    }
    switch (fn) {
      // ---- Control flow & logic ----
      case "if": {
        for (let i = 0; i < args.length; i += 2) {
          if (i === args.length - 1) {
            return this.evalExpr(args[i], scope);
          }
          if (isTruthy(this.evalExpr(args[i], scope))) {
            return this.evalExpr(args[i + 1], scope);
          }
        }
        return null;
      }
      case "switch": {
        if (args.length < 2) return null;
        const target = this.evalExpr(args[0], scope);
        for (let i = 1; i < args.length; i += 2) {
          if (i === args.length - 1) {
            return this.evalExpr(args[i], scope);
          }
          const match = this.evalExpr(args[i], scope);
          if (fxEquals(target, match)) {
            return this.evalExpr(args[i + 1], scope);
          }
        }
        return null;
      }
      case "coalesce": {
        for (const a of args) {
          const v = this.evalExpr(a, scope);
          if (!isBlank(v)) return v;
        }
        return null;
      }
      case "isblank":
        return isBlank(args[0] ? this.evalExpr(args[0], scope) : null);
      case "isempty": {
        const v = args[0] ? this.evalExpr(args[0], scope) : null;
        return !Array.isArray(v) || v.length === 0;
      }
      case "blank":
        return null;
      case "not":
        return !isTruthy(args[0] ? this.evalExpr(args[0], scope) : false);
      case "and":
        return args.every((a) => isTruthy(this.evalExpr(a, scope)));
      case "or":
        return args.some((a) => isTruthy(this.evalExpr(a, scope)));
      case "iferror": {
        for (let i = 0; i < args.length; i++) {
          try {
            const v = this.evalExpr(args[i], scope);
            if (typeof v === "number" && Number.isNaN(v)) continue;
            return v;
          } catch {
            continue;
          }
        }
        return null;
      }
      case "iserror": {
        try {
          const v = args[0] ? this.evalExpr(args[0], scope) : null;
          return typeof v === "number" && Number.isNaN(v);
        } catch {
          return true;
        }
      }
      // ---- Scope ----
      case "with": {
        if (args.length < 2) return null;
        const recVal = this.evalExpr(args[0], scope);
        const locals = {
          ...scope.locals ?? {},
          ...recVal && typeof recVal === "object" ? recVal : {}
        };
        return this.evalExpr(args[1], { ...scope, locals });
      }
      // ---- Tables & Collections ----
      case "table": {
        const out = [];
        for (const a of args) {
          const v = this.evalExpr(a, scope);
          if (Array.isArray(v)) {
            out.push(...asTable(v));
          } else if (v && typeof v === "object") {
            out.push(v);
          } else if (!isBlank(v)) {
            out.push({ Value: v });
          }
        }
        return out;
      }
      case "forall": {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const result = [];
        for (const row of rows) {
          const rowScope = this.pushRowScope(scope, row, alias);
          result.push(this.evalExpr(args[1], rowScope));
        }
        return result;
      }
      case "filter": {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const conds = args.slice(1);
        return rows.filter((row) => {
          const rowScope = this.pushRowScope(scope, row, alias);
          return conds.every((c) => isTruthy(this.evalExpr(c, rowScope)));
        });
      }
      case "lookup": {
        if (args.length < 2) return null;
        const { rows, alias } = this.evalTableArg(args[0], scope);
        for (const row of rows) {
          const rowScope = this.pushRowScope(scope, row, alias);
          if (isTruthy(this.evalExpr(args[1], rowScope))) {
            return args[2] ? this.evalExpr(args[2], rowScope) : row;
          }
        }
        return null;
      }
      case "sort": {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const order = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : "Ascending";
        const dir = order === "Descending" ? -1 : 1;
        return [...rows].sort((a, b) => {
          const va = this.evalExpr(args[1], this.pushRowScope(scope, a, alias));
          const vb = this.evalExpr(args[1], this.pushRowScope(scope, b, alias));
          return fxCompare(va, vb) * dir;
        });
      }
      case "sortbycolumns": {
        if (args.length < 2) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const specs = [];
        for (let i = 1; i < args.length; i += 2) {
          const col = toStringVal(this.evalExpr(args[i], scope));
          const ord = args[i + 1] ? toStringVal(this.evalExpr(args[i + 1], scope)) : "Ascending";
          specs.push({ col, dir: ord === "Descending" ? -1 : 1 });
        }
        return [...rows].sort((a, b) => {
          for (const s of specs) {
            const cmp = fxCompare(a[s.col], b[s.col]) * s.dir;
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }
      case "distinct": {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const seen = /* @__PURE__ */ new Set();
        const out = [];
        for (const row of rows) {
          const val = this.evalExpr(args[1], this.pushRowScope(scope, row, alias));
          const key = isBlank(val) ? "__BLANK__" : typeof val === "string" ? val.toLowerCase() : String(val);
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ Value: val });
          }
        }
        return out;
      }
      case "addcolumns": {
        if (args.length < 3) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        return rows.map((row) => {
          const copy = { ...row };
          const rowScope = this.pushRowScope(scope, copy, alias);
          for (let i = 1; i + 1 < args.length; i += 2) {
            const colName = this.extractColumnName(args[i], scope);
            copy[colName] = this.evalExpr(args[i + 1], rowScope);
          }
          return copy;
        });
      }
      case "dropcolumns": {
        if (args.length < 2) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const dropSet = new Set(args.slice(1).map((a) => this.extractColumnName(a, scope)));
        return rows.map((row) => {
          const copy = {};
          for (const [k, v] of Object.entries(row)) {
            if (!dropSet.has(k)) copy[k] = v;
          }
          return copy;
        });
      }
      case "ungroup": {
        if (args.length < 2) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const colName = this.extractColumnName(args[1], scope);
        const out = [];
        for (const row of rows) {
          const inner = row[colName];
          if (Array.isArray(inner)) {
            for (const sub of asTable(inner)) {
              out.push({ ...sub });
            }
          }
        }
        return out;
      }
      case "groupby": {
        if (args.length < 3) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const keyCols = args.slice(1, -1).map((a) => this.extractColumnName(a, scope));
        const groupCol = this.extractColumnName(args[args.length - 1], scope);
        const groups = /* @__PURE__ */ new Map();
        for (const row of rows) {
          const sig = keyCols.map((k) => toStringVal(row[k]).toLowerCase()).join("\0");
          let g = groups.get(sig);
          if (!g) {
            const keys = {};
            for (const k of keyCols) keys[k] = row[k];
            g = { keys, rows: [] };
            groups.set(sig, g);
          }
          g.rows.push(row);
        }
        return Array.from(groups.values()).map((g) => ({ ...g.keys, [groupCol]: g.rows }));
      }
      case "first": {
        const { rows } = this.evalTableArg(args[0], scope);
        return rows[0] ?? null;
      }
      case "last": {
        const { rows } = this.evalTableArg(args[0], scope);
        return rows[rows.length - 1] ?? null;
      }
      case "firstn": {
        const { rows } = this.evalTableArg(args[0], scope);
        const n = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        return rows.slice(0, Math.max(0, n));
      }
      case "lastn": {
        const { rows } = this.evalTableArg(args[0], scope);
        const n = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        return n <= 0 ? [] : rows.slice(-n);
      }
      case "index": {
        const { rows } = this.evalTableArg(args[0], scope);
        const idx = toNumber(this.evalExpr(args[1], scope)) - 1;
        return rows[idx] ?? null;
      }
      case "countrows": {
        const { rows } = this.evalTableArg(args[0], scope);
        return rows.length;
      }
      case "countif": {
        if (args.length < 2) return 0;
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const conds = args.slice(1);
        let c = 0;
        for (const row of rows) {
          const rowScope = this.pushRowScope(scope, row, alias);
          if (conds.every((cond) => isTruthy(this.evalExpr(cond, rowScope)))) c++;
        }
        return c;
      }
      case "sum": {
        if (args.length < 2) return 0;
        const { rows, alias } = this.evalTableArg(args[0], scope);
        let total = 0;
        for (const row of rows) {
          total += toNumber(this.evalExpr(args[1], this.pushRowScope(scope, row, alias)));
        }
        return total;
      }
      case "average": {
        if (args.length < 2) return 0;
        const { rows, alias } = this.evalTableArg(args[0], scope);
        if (rows.length === 0) return 0;
        let total = 0;
        for (const row of rows) {
          total += toNumber(this.evalExpr(args[1], this.pushRowScope(scope, row, alias)));
        }
        return total / rows.length;
      }
      case "min": {
        if (args.length === 2 && Array.isArray(this.evalExpr(args[0], scope))) {
          const { rows, alias } = this.evalTableArg(args[0], scope);
          const nums = rows.map((r) => toNumber(this.evalExpr(args[1], this.pushRowScope(scope, r, alias))));
          return nums.length ? Math.min(...nums) : 0;
        }
        return Math.min(...args.map((a) => toNumber(this.evalExpr(a, scope))));
      }
      case "max": {
        if (args.length === 2 && Array.isArray(this.evalExpr(args[0], scope))) {
          const { rows, alias } = this.evalTableArg(args[0], scope);
          const nums = rows.map((r) => this.evalExpr(args[1], this.pushRowScope(scope, r, alias))).filter((v) => !isBlank(v)).map(toNumber);
          return nums.length ? Math.max(...nums) : null;
        }
        return Math.max(...args.map((a) => toNumber(this.evalExpr(a, scope))));
      }
      case "sequence": {
        const count = Math.max(0, toNumber(this.evalExpr(args[0], scope)));
        const start = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        const step = args[2] ? toNumber(this.evalExpr(args[2], scope)) : 1;
        return Array.from({ length: count }, (_, idx) => ({ Value: start + idx * step }));
      }
      // ---- Strings ----
      case "concat": {
        if (args.length < 2) return "";
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const sep = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : "";
        return rows.map((row) => toStringVal(this.evalExpr(args[1], this.pushRowScope(scope, row, alias)))).join(sep);
      }
      case "concatenate":
        return args.map((a) => toStringVal(this.evalExpr(a, scope))).join("");
      case "split": {
        const str = toStringVal(this.evalExpr(args[0], scope));
        const sep = args[1] ? toStringVal(this.evalExpr(args[1], scope)) : "";
        if (!str) return [];
        return str.split(sep).map((Value) => ({ Value }));
      }
      case "trim":
        return toStringVal(this.evalExpr(args[0], scope)).trim().replace(/\s+/g, " ");
      case "trimends":
        return toStringVal(this.evalExpr(args[0], scope)).trim();
      case "lower":
        return toStringVal(this.evalExpr(args[0], scope)).toLowerCase();
      case "upper":
        return toStringVal(this.evalExpr(args[0], scope)).toUpperCase();
      case "proper":
        return toStringVal(this.evalExpr(args[0], scope)).replace(/\b\w/g, (c) => c.toUpperCase());
      case "len":
        return toStringVal(this.evalExpr(args[0], scope)).length;
      case "left": {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const n = toNumber(this.evalExpr(args[1], scope));
        return s.slice(0, Math.max(0, n));
      }
      case "right": {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const n = toNumber(this.evalExpr(args[1], scope));
        return n <= 0 ? "" : s.slice(-n);
      }
      case "mid": {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const start = Math.max(1, toNumber(this.evalExpr(args[1], scope))) - 1;
        if (args[2]) {
          const count = Math.max(0, toNumber(this.evalExpr(args[2], scope)));
          return s.slice(start, start + count);
        }
        return s.slice(start);
      }
      case "find": {
        const needle = toStringVal(this.evalExpr(args[0], scope));
        const hay = toStringVal(this.evalExpr(args[1], scope));
        const start = args[2] ? Math.max(1, toNumber(this.evalExpr(args[2], scope))) - 1 : 0;
        const idx = hay.indexOf(needle, start);
        return idx === -1 ? null : idx + 1;
      }
      case "substitute": {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const oldStr = toStringVal(this.evalExpr(args[1], scope));
        const newStr = toStringVal(this.evalExpr(args[2], scope));
        if (!oldStr) return s;
        return s.split(oldStr).join(newStr);
      }
      case "ismatch": {
        if (args.length < 2 || args.length > 3) throw new Error("IsMatch expects two or three arguments");
        const text = toStringVal(this.evalExpr(args[0], scope));
        const pattern = args[1];
        if (pattern.type !== "literal" || typeof pattern.value !== "string") {
          throw new Error("IsMatch requires a literal regular expression in preview");
        }
        const options = args[2] ? this.evalExpr(args[2], scope) : POWER_ENUMS["MatchOptions"]["Complete"];
        if (typeof options !== "string" || !/^[cims^$]+$/.test(options)) {
          throw new Error("Unsupported IsMatch options");
        }
        const start = options.includes("^") ? "^" : "";
        const end = options.includes("$") ? "$" : "";
        const flags = ["i", "m", "s"].filter((flag) => options.includes(flag)).join("");
        return new RegExp(`${start}(?:${pattern.value})${end}`, "u" + flags).test(text);
      }
      case "startswith": {
        const s = toStringVal(this.evalExpr(args[0], scope)).toLowerCase();
        const p = toStringVal(this.evalExpr(args[1], scope)).toLowerCase();
        return s.startsWith(p);
      }
      case "endswith": {
        const s = toStringVal(this.evalExpr(args[0], scope)).toLowerCase();
        const p = toStringVal(this.evalExpr(args[1], scope)).toLowerCase();
        return s.endsWith(p);
      }
      case "char":
      case "unichar":
        return String.fromCodePoint(toNumber(this.evalExpr(args[0], scope)));
      case "encodeurl":
        return encodeURIComponent(toStringVal(this.evalExpr(args[0], scope)));
      case "plaintext":
        return toStringVal(this.evalExpr(args[0], scope)).replace(/<[^>]+>/g, "");
      case "text": {
        const v = this.evalExpr(args[0], scope);
        if (isBlank(v)) return "";
        const fmt = args[1] ? toStringVal(this.evalExpr(args[1], scope)) : "";
        const lang = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : "";
        if (v instanceof Date) {
          return fmt ? formatDate(v, fmt, lang) : v.toLocaleDateString();
        }
        if (typeof v === "string" && fmt && /^\d{4}-\d{2}-\d{2}/.test(v)) {
          const dt = dateFromText(v);
          if (!Number.isNaN(dt.getTime())) return formatDate(dt, fmt, lang);
        }
        if (typeof v === "number" && fmt) {
          return formatNumber(v, fmt, lang);
        }
        return toStringVal(v);
      }
      case "value": {
        const raw = toStringVal(this.evalExpr(args[0], scope)).replace(/[$,\s]/g, "");
        if (!raw) return null;
        const n = Number(raw);
        if (Number.isNaN(n)) throw new Error("Invalid number");
        return n;
      }
      // ---- Math ----
      case "abs":
        return Math.abs(toNumber(this.evalExpr(args[0], scope)));
      case "round": {
        const n = toNumber(this.evalExpr(args[0], scope));
        const d = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 0;
        const f = Math.pow(10, d);
        return Math.round(n * f) / f;
      }
      case "roundup": {
        const n = toNumber(this.evalExpr(args[0], scope));
        const d = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 0;
        const f = Math.pow(10, d);
        return Math.ceil(n * f) / f;
      }
      case "rounddown":
      case "int": {
        const n = toNumber(this.evalExpr(args[0], scope));
        return Math.floor(n);
      }
      case "mod":
        return toNumber(this.evalExpr(args[0], scope)) % toNumber(this.evalExpr(args[1], scope));
      // ---- Dates ----
      case "now":
        return /* @__PURE__ */ new Date();
      case "today": {
        const d = /* @__PURE__ */ new Date();
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
      }
      case "date":
        return new Date(
          toNumber(this.evalExpr(args[0], scope)),
          toNumber(this.evalExpr(args[1], scope)) - 1,
          toNumber(this.evalExpr(args[2], scope))
        );
      case "datetime":
        return new Date(
          toNumber(this.evalExpr(args[0], scope)),
          toNumber(this.evalExpr(args[1], scope)) - 1,
          toNumber(this.evalExpr(args[2], scope)),
          args[3] ? toNumber(this.evalExpr(args[3], scope)) : 0,
          args[4] ? toNumber(this.evalExpr(args[4], scope)) : 0,
          args[5] ? toNumber(this.evalExpr(args[5], scope)) : 0
        );
      case "datevalue": {
        const v = this.evalExpr(args[0], scope);
        if (v instanceof Date) return v;
        const raw = toStringVal(v).trim();
        const dt = dateFromText(raw);
        return Number.isNaN(dt.getTime()) ? null : dt;
      }
      case "dateadd": {
        const base = this.evalExpr(args[0], scope);
        const d = base instanceof Date ? new Date(base.getTime()) : dateFromText(toStringVal(base));
        const delta = toNumber(this.evalExpr(args[1], scope));
        const unit = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : "Days";
        if (unit === "Days") d.setDate(d.getDate() + delta);
        else if (unit === "Months") d.setMonth(d.getMonth() + delta);
        else if (unit === "Years") d.setFullYear(d.getFullYear() + delta);
        else if (unit === "Hours") d.setHours(d.getHours() + delta);
        return d;
      }
      case "datediff": {
        const a = this.evalExpr(args[0], scope);
        const b = this.evalExpr(args[1], scope);
        const da = a instanceof Date ? a : dateFromText(toStringVal(a));
        const db = b instanceof Date ? b : dateFromText(toStringVal(b));
        const diffMs = db.getTime() - da.getTime();
        const unit = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : "Days";
        if (unit === "Days") return Math.round(diffMs / 864e5);
        if (unit === "Hours") return Math.round(diffMs / 36e5);
        if (unit === "Minutes") return Math.round(diffMs / 6e4);
        return Math.round(diffMs / 1e3);
      }
      case "year": {
        const d = this.evalExpr(args[0], scope);
        return (d instanceof Date ? d : dateFromText(toStringVal(d))).getFullYear();
      }
      case "month": {
        const d = this.evalExpr(args[0], scope);
        return (d instanceof Date ? d : dateFromText(toStringVal(d))).getMonth() + 1;
      }
      case "day": {
        const d = this.evalExpr(args[0], scope);
        return (d instanceof Date ? d : dateFromText(toStringVal(d))).getDate();
      }
      case "weekday": {
        const v = this.evalExpr(args[0], scope);
        const d = v instanceof Date ? v : dateFromText(toStringVal(v));
        if (Number.isNaN(d.getTime())) return 1;
        const start = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        const dow = d.getDay();
        if (start === 2) return dow === 0 ? 7 : dow;
        if (start === 11) return (dow + 6) % 7;
        if (start >= 12 && start <= 16) {
          const base = start - 10;
          return (dow - base + 7) % 7 + 1;
        }
        return dow + 1;
      }
      // ---- Colors ----
      case "colorvalue": {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const parsed = parseHexColor(s);
        if (parsed) {
          return parsed[3] < 1 ? `rgba(${parsed[0]},${parsed[1]},${parsed[2]},${parsed[3].toFixed(3)})` : s;
        }
        return s || "transparent";
      }
      case "rgba": {
        const r = Math.round(toNumber(this.evalExpr(args[0], scope)));
        const g = Math.round(toNumber(this.evalExpr(args[1], scope)));
        const b = Math.round(toNumber(this.evalExpr(args[2], scope)));
        const a = args[3] ? toNumber(this.evalExpr(args[3], scope)) : 1;
        return `rgba(${r}, ${g}, ${b}, ${a})`;
      }
      case "colorfade": {
        const c = toStringVal(this.evalExpr(args[0], scope));
        const delta = toNumber(this.evalExpr(args[1], scope));
        const p = parseHexColor(c);
        if (!p) return c;
        const adj = (ch) => delta >= 0 ? Math.round(ch + (255 - ch) * delta) : Math.round(ch * (1 + delta));
        return `rgba(${adj(p[0])},${adj(p[1])},${adj(p[2])},${p[3]})`;
      }
      // ---- App / User ----
      case "user":
        return this.user;
      case "param": {
        const key = toStringVal(this.evalExpr(args[0], scope));
        return this.params.get(key) ?? null;
      }
      // ---- Behavioral / State Mutations ----
      case "set": {
        if (args.length < 2 || args[0].type !== "ident") return null;
        const varName = args[0].name;
        const val = this.evalExpr(args[1], scope);
        this.vars.set(varName, val);
        this.invalidateCache();
        return val;
      }
      case "updatecontext": {
        const rec = this.evalExpr(args[0], scope);
        if (rec && typeof rec === "object") {
          for (const [k, v] of Object.entries(rec)) {
            this.vars.set(k, v);
          }
          this.invalidateCache();
        }
        return null;
      }
      case "clearcollect": {
        if (args.length < 1 || args[0].type !== "ident") return [];
        const colName = args[0].name;
        const rows = [];
        for (const a of args.slice(1)) {
          const v = this.evalExpr(a, scope);
          if (Array.isArray(v)) rows.push(...asTable(v).map((r) => ({ ...r })));
          else if (v && typeof v === "object") rows.push({ ...v });
        }
        this.collections.set(colName, rows);
        this.invalidateCache();
        return rows;
      }
      case "collect": {
        if (args.length < 2 || args[0].type !== "ident") return [];
        const colName = args[0].name;
        const existing = this.collections.get(colName) ?? [];
        for (const a of args.slice(1)) {
          const v = this.evalExpr(a, scope);
          if (Array.isArray(v)) existing.push(...asTable(v).map((r) => ({ ...r })));
          else if (v && typeof v === "object") existing.push({ ...v });
        }
        this.collections.set(colName, existing);
        this.invalidateCache();
        return existing;
      }
      case "clear": {
        if (args[0]?.type === "ident") {
          this.collections.set(args[0].name, []);
          this.invalidateCache();
        }
        return null;
      }
      case "defaults":
        return { __isDefault: true };
      case "patch": {
        if (args.length < 3 || args[0].type !== "ident") return null;
        const dsName = args[0].name;
        const list = this.dataSources.get(dsName) ?? this.collections.get(dsName) ?? [];
        const baseRec = this.evalExpr(args[1], scope);
        const updateRec = this.evalExpr(args[2], scope) ?? {};
        let saved;
        if (!baseRec || baseRec["__isDefault"]) {
          saved = { ID: this.nextId++, Created: /* @__PURE__ */ new Date(), Modified: /* @__PURE__ */ new Date(), ...updateRec };
          list.push(saved);
        } else {
          const idx = list.findIndex((r) => r === baseRec || r["ID"] !== void 0 && r["ID"] === baseRec["ID"]);
          saved = { ...baseRec, ...updateRec, Modified: /* @__PURE__ */ new Date() };
          if (idx >= 0) list[idx] = saved;
          else list.push(saved);
        }
        if (this.dataSources.has(dsName)) this.dataSources.set(dsName, list);
        else this.collections.set(dsName, list);
        this.invalidateCache();
        return saved;
      }
      case "remove": {
        if (args.length < 2 || args[0].type !== "ident") return null;
        const dsName = args[0].name;
        const list = this.dataSources.get(dsName) ?? this.collections.get(dsName) ?? [];
        const target = this.evalExpr(args[1], scope);
        const targets = Array.isArray(target) ? target : [target];
        const targetIds = new Set(targets.map((t) => t && typeof t === "object" ? t["ID"] : t));
        const kept = list.filter((r) => !targets.includes(r) && !targetIds.has(r["ID"]));
        if (this.dataSources.has(dsName)) this.dataSources.set(dsName, kept);
        else this.collections.set(dsName, kept);
        this.invalidateCache();
        return null;
      }
      case "removeif": {
        if (args.length < 2 || args[0].type !== "ident") return null;
        const dsName = args[0].name;
        const list = this.dataSources.get(dsName) ?? this.collections.get(dsName) ?? [];
        const kept = list.filter((row) => !isTruthy(this.evalExpr(args[1], this.pushRowScope(scope, row))));
        if (this.dataSources.has(dsName)) this.dataSources.set(dsName, kept);
        else this.collections.set(dsName, kept);
        this.invalidateCache();
        return null;
      }
      case "refresh":
        this.invalidateCache();
        return null;
      case "reset": {
        if (args[0]?.type === "ident") {
          const name = args[0].name;
          this.controlInputValues.delete(name);
          this.invalidateCache();
          const target = this.controlNodes.get(name);
          if (target && /^(Classic\/TextInput|ModernTextInput)/.test(target.control)) {
            const initial = target.properties["Default"] ?? target.properties["Value"] ?? '=""';
            const text = toStringVal(this.evalFormula(initial, { self: target }, name + ".Default"));
            this.updateControlMetrics(name, { text }, true);
            this.invalidateCache();
          }
        }
        return null;
      }
      case "concurrent": {
        for (const a of args) {
          this.evalExpr(a, scope);
        }
        return null;
      }
      case "select": {
        const ctrlName = args[0]?.type === "ident" ? args[0].name : toStringVal(this.evalExpr(args[0], scope)?.["__controlName"]);
        if (ctrlName) {
          const ctrlNode = this.controlNodes.get(ctrlName);
          if (ctrlNode?.properties["OnSelect"]) {
            this.evalFormula(ctrlNode.properties["OnSelect"], scope, `Select(${ctrlName})`);
            this.invalidateCache();
          }
        }
        return null;
      }
      case "navigate": {
        const target = args[0]?.type === "ident" ? args[0].name : toStringVal(this.evalExpr(args[0], scope));
        if (target) {
          this.navStack.push(this.activeScreen);
          this.activeScreen = target;
          this.invalidateCache();
          this.onNavigateCb?.(target);
        }
        return true;
      }
      case "back": {
        const prev = this.navStack.pop();
        if (prev) {
          this.activeScreen = prev;
          this.invalidateCache();
          this.onNavigateCb?.(prev);
        } else {
          this.pushNotify("Back() \u2014 no previous screen in stack", "info");
        }
        return true;
      }
      case "notify": {
        const msg = toStringVal(this.evalExpr(args[0], scope));
        const kind = args[1] ? toStringVal(this.evalExpr(args[1], scope)) : "info";
        this.pushNotify(msg, kind || "info");
        return null;
      }
      case "launch": {
        const url = toStringVal(this.evalExpr(args[0], scope));
        this.pushNotify(`Launch(${url})`, "info");
        return null;
      }
      default:
        return null;
    }
  }
  pushNotify(message, type = "info") {
    this.notifications = [
      { id: this.notifySeq++, message, type },
      ...this.notifications.slice(0, 4)
    ];
  }
  dismissNotify(id) {
    this.notifications = this.notifications.filter((n) => n.id !== id);
    this.bumpVersion();
  }
  evalTableArg(arg, scope) {
    if (arg.type === "as") {
      const val2 = this.evalExpr(arg.expr, scope);
      return { rows: asTable(val2), alias: arg.alias };
    }
    const val = this.evalExpr(arg, scope);
    return { rows: asTable(val) };
  }
  pushRowScope(scope, row, alias) {
    const aliases = alias ? { ...scope.aliases ?? {}, [alias]: row } : scope.aliases;
    return {
      ...scope,
      thisRecord: row,
      aliases
    };
  }
  extractColumnName(expr, scope) {
    if (expr.type === "ident") return expr.name;
    return toStringVal(this.evalExpr(expr, scope));
  }
};

// src/server.ts
import { createServer } from "node:http";
import { execSync } from "node:child_process";
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { dirname as dirname2, join as join2 } from "node:path";
import { fileURLToPath } from "node:url";
var __dirname = dirname2(fileURLToPath(import.meta.url));
var VIEWER_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
  background: #0d1117; color: #e6edf3;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
#app, .studio-root { display: flex; flex-direction: column; width: 100%; height: 100%; }
.studio-bar {
  flex: none; height: 48px; background: #161b22; border-bottom: 1px solid #30363d;
  display: flex; align-items: center; justify-content: space-between; padding: 0 14px; gap: 12px;
}
.bar-left, .bar-right { display: flex; align-items: center; gap: 8px; min-width: 0; }
.studio-badge {
  background: #10283f; color: #fff; font-weight: 700; font-size: 11px; letter-spacing: 0.06em;
  padding: 4px 8px; border-radius: 5px; border: 1px solid #2b4c73;
}
.studio-title { display: flex; align-items: baseline; gap: 6px; margin-right: 6px; }
.title-main { font-size: 13px; font-weight: 600; color: #f0f6fc; white-space: nowrap; }
.title-sub { font-size: 11px; color: #8b949e; }
.studio-select {
  height: 30px; background: #0d1117; color: #e6edf3; border: 1px solid #30363d;
  border-radius: 6px; padding: 0 8px; font-size: 12px; font-family: inherit; outline: none; cursor: pointer;
}
.studio-select.compact { max-width: 118px; }
.studio-select:focus { border-color: #388bfd; }
.studio-btn {
  height: 30px; padding: 0 11px; border-radius: 6px; border: 1px solid #30363d;
  background: #21262d; color: #e6edf3; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
}
.studio-btn:hover:not(:disabled) { background: #30363d; }
.studio-btn.active { background: #1f6feb; border-color: #388bfd; color: #fff; }
.studio-btn.primary { background: #238636; border-color: #2ea043; color: #fff; }
.studio-btn.primary:hover:not(:disabled) { background: #2ea043; }
.studio-body { flex: 1; min-height: 0; display: flex; }
.canvas-area {
  flex: 1; min-width: 0; overflow: auto; display: flex; align-items: flex-start; justify-content: center;
  padding: 20px; background: radial-gradient(circle at 50% 0%, #171d26 0%, #0d1117 100%);
}
.canvas-scale-wrapper {
  position: relative; flex: none;
  box-shadow: 0 20px 50px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.08);
  border-radius: 4px; overflow: hidden;
}
.pa-canvas-frame { position: relative; transform-origin: top left; overflow: hidden; color: #14253b; }
.pa-notify-stack { flex: none; max-height: 24vh; overflow-y: auto; overflow-wrap: anywhere; }
.pa-notify-banner {
  display: flex; align-items: center; justify-content: space-between; padding: 9px 16px;
  font-size: 13px; font-family: 'Segoe UI', sans-serif; background: #eef4ff; color: #14253b;
  border-bottom: 1px solid #b6d0fa;
}
.pa-notify-banner[data-kind='success'] { background: #e6f2ea; color: #0f5132; border-bottom-color: #a7d7b8; }
.pa-notify-banner[data-kind='error'] { background: #fdecea; color: #b42318; border-bottom-color: #f5c2c0; }
.pa-notify-banner[data-kind='warning'] { background: #fff4db; color: #7a4b00; border-bottom-color: #f1d7a0; }
.pa-notify-banner button { flex: none; width: 32px; height: 32px; border: 0; background: transparent; color: inherit; font-size: 16px; cursor: pointer; }
.loading-card, .error-card {
  margin-top: 60px; padding: 20px 24px; border-radius: 8px;
  background: #161b22; border: 1px solid #30363d; max-width: 600px;
}
.error-card { border-color: #f85149; }
.error-title { font-weight: 600; color: #ff7b72; margin-bottom: 8px; }
.inspector {
  width: 320px; flex: none; background: #161b22; border-left: 1px solid #30363d;
  display: flex; flex-direction: column; min-height: 0;
}
.insp-tabs { display: flex; border-bottom: 1px solid #30363d; }
.insp-tabs button {
  flex: 1; height: 36px; border: 0; background: transparent; color: #8b949e;
  font-size: 12px; font-weight: 600; cursor: pointer; border-bottom: 2px solid transparent;
}
.insp-tabs button.active { color: #f0f6fc; border-bottom-color: #1f6feb; }
.insp-body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 14px; }
.insp-section { display: flex; flex-direction: column; gap: 6px; }
.insp-h { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #8b949e; }
.insp-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; word-break: break-all; }
.muted { color: #8b949e; }
.insp-kv {
  display: flex; justify-content: space-between; gap: 8px; font-size: 12px;
  padding: 4px 6px; border-radius: 4px; background: #0d1117; border: 1px solid #21262d;
}
.kv-k { color: #79c0ff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
.kv-v {
  color: #e6edf3; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.insp-empty { font-size: 12px; color: #8b949e; line-height: 1.5; }
.insp-empty.ok { color: #3fb950; }
.prop-card { padding: 6px 8px; border-radius: 5px; background: #0d1117; border: 1px solid #21262d; }
.prop-name { font-size: 11px; font-weight: 600; color: #79c0ff; }
.prop-raw {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: #c9d1d9;
  margin-top: 2px; white-space: pre-wrap; word-break: break-word; max-height: 120px; overflow: auto;
}
.diag-card { padding: 8px; border-radius: 5px; background: #1c1214; border: 1px solid #6e2b2b; font-size: 11px; }
.diag-ctx { font-weight: 600; color: #ff7b72; }
.diag-err { color: #ffa198; margin-top: 2px; }
.diag-fx { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #8b949e; margin-top: 4px; word-break: break-word; }

/* Power Apps Canvas Controls */
.pa-ctrl { box-sizing: border-box; font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; }
.pa-container { position: relative; }
.pa-htmlviewer { overflow-wrap: break-word; }
.pa-link { display: inline-flex; align-items: center; color: #0f766e; text-decoration: underline; text-underline-offset: 3px; }
.pa-link:hover { color: #115e59; }
.pa-link:focus-visible { outline: 2px solid #0f766e; outline-offset: 2px; }
.pa-link[aria-disabled="true"] { color: #64748b; text-decoration: none; }
.pa-label { display: flex; overflow: hidden; white-space: pre-wrap; word-break: break-word; }
.pa-button {
  display: inline-flex; align-items: center; cursor: pointer; user-select: none; outline: none;
  line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  transition: background-color 80ms ease, color 80ms ease;
}
.pa-button:disabled { cursor: not-allowed; }
.pa-button:focus-visible { outline: 2px solid #1f5fbf; outline-offset: -2px; }
.pa-gallery { position: relative; overflow-x: hidden; }
.pa-gallery-item { position: relative; flex: none; overflow: hidden; }
.pa-input { outline: none; font-family: inherit; }
.pa-input:focus { border-color: #1f5fbf !important; box-shadow: 0 0 0 1px #1f5fbf; }
.pa-textarea { resize: none; }
.pa-dropdown { outline: none; font-family: inherit; cursor: pointer; }
.pa-dropdown:focus { border-color: #1f5fbf !important; box-shadow: 0 0 0 1px #1f5fbf; }
.pa-checkbox { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; }
.pa-pdf-viewer { overflow: auto; overscroll-behavior: contain; background: #e7edee; color: #24383d; padding: 10px; }
.pa-pdf-viewer:focus-visible { outline: 2px solid #08766d; outline-offset: -2px; }
.pa-pdf-viewer a { display: block; width: fit-content; margin: 0 auto 8px; color: #075e58; font-size: 13px; }
.pa-pdf-viewer img { display: block; width: 100%; max-width: 600px; height: auto; margin: 0 auto 12px; box-shadow: 0 1px 4px #23383b40; }
.pa-attach-stub {
  display: flex; align-items: center; padding: 0 12px; border: 1px dashed #94a3b8;
  border-radius: 6px; background: #f8fafc; color: #475569; font-size: 12px;
}
.pa-inspectable:hover { outline: 1.5px dashed #38bdf8 !important; outline-offset: -1px; }
.pa-selected-inspect { outline: 2px solid #f59e0b !important; outline-offset: -1px; }
`;
function readViewerScript() {
  const candidates = [
    join2(__dirname, "viewer.js"),
    join2(__dirname, "../dist/viewer.js")
  ];
  for (const p of candidates) {
    if (existsSync2(p)) return readFileSync2(p, "utf8");
  }
  throw new Error("viewer.js bundle not found. Run `npm run build` in pa-preview-mcp.");
}
function detectTailscaleIp() {
  const cmds = [
    "tailscale ip -4",
    "/Applications/Tailscale.app/Contents/MacOS/Tailscale ip -4"
  ];
  for (const cmd of cmds) {
    try {
      const out = execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1500 }).trim();
      const first = out.split(/\s+/)[0];
      if (first && /^\d+\.\d+\.\d+\.\d+$/.test(first)) return first;
    } catch {
    }
  }
  return null;
}
function buildStandaloneHtml(options) {
  const bundle = loadPowerAppsProject(options.projectPath, options.fixturesPath);
  const viewerJs = readViewerScript();
  const payload = JSON.stringify({
    project: bundle.project,
    fixtures: bundle.fixtures,
    fixturesFile: bundle.fixturesFile,
    initialScreen: options.screen,
    initialVars: options.vars,
    initialWidth: options.width ?? 1366,
    initialHeight: options.height ?? 768,
    standalone: true
  }).replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Power Apps Preview${options.screen ? ` \u2014 ${options.screen}` : ""}</title>
<style>${VIEWER_CSS}</style>
</head>
<body>
<div id="app"></div>
<script>window.__PA_BUNDLE__ = ${payload};</script>
<script>${viewerJs}</script>
</body>
</html>`;
}
var activeServers = /* @__PURE__ */ new Map();
async function startPreviewServer(options) {
  const initialBundle = loadPowerAppsProject(options.projectPath, options.fixturesPath);
  const desiredPort = options.port ?? 4205;
  const existing = activeServers.get(desiredPort);
  if (existing) {
    existing.projectPath = options.projectPath;
    existing.fixturesPath = options.fixturesPath;
    existing.fixturesFile = initialBundle.fixturesFile;
    existing.initialScreen = options.screen;
    const qs2 = options.screen ? `?screen=${encodeURIComponent(options.screen)}` : "";
    existing.localUrl = `http://localhost:${desiredPort}/${qs2}`;
    const tsIp2 = detectTailscaleIp();
    existing.tailscaleUrl = tsIp2 ? `http://${tsIp2}:${desiredPort}/${qs2}` : null;
    return existing;
  }
  const viewerJs = readViewerScript();
  const htmlShell = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Power Apps .pa.yaml Live Previewer</title>
<style>${VIEWER_CSS}</style>
</head>
<body>
<div id="app"></div>
<script src="/viewer.js"></script>
</body>
</html>`;
  const state = {
    port: desiredPort,
    projectPath: options.projectPath,
    fixturesPath: options.fixturesPath,
    fixturesFile: initialBundle.fixturesFile,
    initialScreen: options.screen,
    localUrl: "",
    tailscaleUrl: null,
    server: null
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url || "/", `http://localhost:${state.port}`);
    if (url.pathname.startsWith("/preview-documents/")) {
      const name = url.pathname.slice("/preview-documents/".length);
      const bytes = state.fixturesFile && readPreviewAsset(state.fixturesFile, name, ".pdf");
      if (!bytes) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="' + name + '"',
        "Content-Length": bytes.length,
        "Cache-Control": "no-cache"
      });
      res.end(req.method === "HEAD" ? void 0 : bytes);
      return;
    }
    if (url.pathname === "/api/project") {
      try {
        const fresh = loadPowerAppsProject(state.projectPath, state.fixturesPath);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(
          JSON.stringify({
            project: fresh.project,
            fixtures: fresh.fixtures,
            fixturesFile: fresh.fixturesFile,
            initialScreen: state.initialScreen
          })
        );
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: String(err) }));
      }
      return;
    }
    if (url.pathname === "/viewer.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(viewerJs);
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(htmlShell);
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(desiredPort, () => {
      server.removeListener("error", rejectListen);
      resolveListen();
    });
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : desiredPort;
  const qs = options.screen ? `?screen=${encodeURIComponent(options.screen)}` : "";
  const tsIp = detectTailscaleIp();
  state.port = actualPort;
  state.server = server;
  state.localUrl = `http://localhost:${actualPort}/${qs}`;
  state.tailscaleUrl = tsIp ? `http://${tsIp}:${actualPort}/${qs}` : null;
  activeServers.set(actualPort, state);
  return state;
}
async function stopPreviewServer(port) {
  const stopped = [];
  const targets = port !== void 0 ? [port] : Array.from(activeServers.keys());
  for (const p of targets) {
    const entry = activeServers.get(p);
    if (!entry) continue;
    await new Promise((resolveClose) => entry.server.close(() => resolveClose()));
    activeServers.delete(p);
    stopped.push(p);
  }
  return stopped;
}

// src/mcp.ts
function countControls(nodes) {
  let total = 0;
  for (const n of nodes) {
    total += 1 + countControls(n.children);
  }
  return total;
}
function walkControls(nodes, fn) {
  for (const n of nodes) {
    fn(n);
    if (n.children.length > 0) walkControls(n.children, fn);
  }
}
function validateProjectPowerFx(options) {
  const bundle = loadPowerAppsProject(options.path, options.fixturesPath);
  const rt = new PowerFxRuntime();
  rt.loadScreens(bundle.project.screens);
  rt.loadDataSources(bundle.fixtures);
  rt.loadAppFormulas(bundle.project.app.formulas);
  rt.runOnStart(bundle.project.app.onStart);
  if (options.vars) {
    for (const [k, v] of Object.entries(options.vars)) {
      rt.vars.set(k, v);
    }
    rt.invalidateCache();
  }
  const targetScreens = options.screen ? bundle.project.screens.filter((s) => s.name === options.screen) : bundle.project.screens;
  const visualProps = ["Visible", "Width", "Height", "X", "Y", "Fill", "Color", "Text", "HtmlText", "Items"];
  let controlsChecked = 0;
  let propertiesEvaluated = 0;
  for (const scr of targetScreens) {
    rt.activeScreen = scr.name;
    walkControls(scr.children, (ctrl) => {
      controlsChecked++;
      for (const prop of visualProps) {
        if (ctrl.properties[prop] !== void 0) {
          propertiesEvaluated++;
          rt.evalFormula(
            ctrl.properties[prop],
            { parent: { Width: 1366, Height: 768, TemplateWidth: 600, TemplateHeight: 64 } },
            `${scr.name}.${ctrl.name}.${prop}`
          );
        }
      }
    });
  }
  return {
    resolvedPath: bundle.resolvedPath,
    fixturesFile: bundle.fixturesFile,
    screensChecked: targetScreens.map((s) => s.name),
    controlsChecked,
    propertiesEvaluated,
    diagnosticCount: rt.diagnostics.length,
    diagnostics: rt.diagnostics
  };
}
function createMcpServer() {
  const server = new McpServer({
    name: "pa-preview-mcp",
    version: "0.1.0"
  });
  server.tool(
    "list_screens",
    "List all Power Apps Canvas screens, components, and control counts found in an unpacked .pa.yaml directory or file.",
    {
      path: z.string().describe("Absolute or relative path to a Power Apps project directory, Src/ folder, or single .pa.yaml file.")
    },
    async ({ path }) => {
      const bundle = loadPowerAppsProject(path);
      const summary = {
        resolvedPath: bundle.resolvedPath,
        appYaml: bundle.project.app.sourceFile || null,
        fixturesFile: bundle.fixturesFile,
        components: Object.keys(bundle.project.components),
        screens: bundle.project.screens.map((s) => ({
          name: s.name,
          group: s.group,
          controlCount: countControls(s.children),
          sourceFile: s.sourceFile
        }))
      };
      return {
        content: [{ type: "text", text: JSON.stringify(summary, null, 2) }]
      };
    }
  );
  server.tool(
    "preview_start",
    "Start (or switch) a live interactive Power Apps .pa.yaml preview server. Returns both localhost and Tailscale URLs (when Tailscale is available). Reads .pa.yaml fresh from disk on every Reload YAML.",
    {
      path: z.string().describe("Path to unpacked Power Apps repo, Src/ folder, or .pa.yaml file."),
      screen: z.string().optional().describe("Optional screen name to open initially."),
      port: z.number().int().min(1024).max(65535).optional().describe("Port to listen on (default 4205; pass 0 for ephemeral)."),
      fixturesPath: z.string().optional().describe("Optional path to a JSON file mapping SharePoint/Dataverse data source names to arrays of sample rows.")
    },
    async ({ path, screen, port, fixturesPath }) => {
      const running = await startPreviewServer({
        projectPath: path,
        screen,
        port,
        fixturesPath
      });
      const bundle = loadPowerAppsProject(path, fixturesPath);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "running",
                port: running.port,
                localUrl: running.localUrl,
                tailscaleUrl: running.tailscaleUrl,
                fixturesFile: bundle.fixturesFile,
                screens: bundle.project.screens.map((s) => s.name)
              },
              null,
              2
            )
          }
        ]
      };
    }
  );
  server.tool(
    "preview_stop",
    "Stop one or all running Power Apps preview HTTP servers started by this MCP session.",
    {
      port: z.number().int().optional().describe("Optional port to stop. Omit to stop all running preview servers.")
    },
    async ({ port }) => {
      const stopped = await stopPreviewServer(port);
      return {
        content: [{ type: "text", text: JSON.stringify({ stoppedPorts: stopped }, null, 2) }]
      };
    }
  );
  server.tool(
    "validate_powerfx",
    "Evaluate App.Formulas, App.OnStart, and visual Power Fx formulas across one or all screens in a .pa.yaml project and return any evaluation diagnostics.",
    {
      path: z.string().describe("Path to unpacked Power Apps repo, Src/ folder, or .pa.yaml file."),
      screen: z.string().optional().describe("Optional single screen name to validate. Omit to sweep all screens."),
      fixturesPath: z.string().optional().describe("Optional path to a preview.fixtures.json file."),
      vars: z.record(z.unknown()).optional().describe('Optional Power Fx global variables to override before evaluating (e.g. {"varDOALanguage": "FR"}).')
    },
    async ({ path, screen, fixturesPath, vars }) => {
      const report = validateProjectPowerFx({ path, screen, fixturesPath, vars });
      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }]
      };
    }
  );
  server.tool(
    "export_html",
    "Export a self-contained single-file interactive HTML preview of a Power Apps .pa.yaml project (no server required; works offline or in inline HTML renderers).",
    {
      path: z.string().describe("Path to unpacked Power Apps repo, Src/ folder, or .pa.yaml file."),
      outputPath: z.string().describe("Absolute path where the standalone .html file should be written."),
      screen: z.string().optional().describe("Optional initial screen name."),
      fixturesPath: z.string().optional().describe("Optional path to a preview.fixtures.json file."),
      width: z.number().int().optional().describe("Initial canvas width in px (default 1366)."),
      height: z.number().int().optional().describe("Initial canvas height in px (default 768)."),
      vars: z.record(z.unknown()).optional().describe("Optional initial Power Fx global variables.")
    },
    async ({ path, outputPath, screen, fixturesPath, width, height, vars }) => {
      const html = buildStandaloneHtml({
        projectPath: path,
        screen,
        fixturesPath,
        width,
        height,
        vars
      });
      const out = resolve2(outputPath);
      writeFileSync(out, html, "utf8");
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ writtenTo: out, bytes: Buffer.byteLength(html, "utf8") }, null, 2)
          }
        ]
      };
    }
  );
  return server;
}
async function main() {
  const args = process.argv.slice(2);
  const serveIdx = args.indexOf("--serve");
  if (serveIdx !== -1) {
    const projectPath = args[serveIdx + 1] || process.cwd();
    const portIdx = args.indexOf("--port");
    const port = portIdx !== -1 ? Number(args[portIdx + 1]) : 4205;
    const screenIdx = args.indexOf("--screen");
    const screen = screenIdx !== -1 ? args[screenIdx + 1] : void 0;
    const fixturesIdx = args.indexOf("--fixtures");
    const fixturesPath = fixturesIdx !== -1 ? args[fixturesIdx + 1] : void 0;
    const running = await startPreviewServer({ projectPath, port, screen, fixturesPath });
    console.log(`Power Apps Previewer running:`);
    console.log(`  Local:     ${running.localUrl}`);
    if (running.tailscaleUrl) console.log(`  Tailscale: ${running.tailscaleUrl}`);
    return;
  }
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
var isDirectRun = process.argv[1] && (process.argv[1].endsWith("/mcp.js") || process.argv[1].endsWith("\\mcp.js") || process.argv[1].endsWith("pa-preview-mcp"));
if (isDirectRun) {
  main().catch((err) => {
    console.error("[pa-preview-mcp] Fatal error:", err);
    process.exit(1);
  });
}
export {
  createMcpServer,
  validateProjectPowerFx
};
