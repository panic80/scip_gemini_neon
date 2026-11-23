// Power Fx Lexer & Recursive-Descent Parser
// Supports expressions, statement chains (;), named formulas, UDFs, single-quoted identifiers,
// records, tables, As aliases, and all operators used in Canvas App .pa.yaml files.

export type TokenKind =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'punct'
  | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  pos: number;
}

export type Expr =
  | { type: 'literal'; value: string | number | boolean | null }
  | { type: 'ident'; name: string }
  | { type: 'unary'; op: string; arg: Expr }
  | { type: 'binary'; op: string; left: Expr; right: Expr }
  | { type: 'member'; object: Expr; property: string }
  | { type: 'call'; callee: Expr; args: Expr[] }
  | { type: 'record'; fields: { key: string; value: Expr }[] }
  | { type: 'array'; items: Expr[] }
  | { type: 'as'; expr: Expr; alias: string }
  | { type: 'chain'; statements: Expr[] }
  | { type: 'block'; statements: Expr[] };

export interface NamedFormulaDef {
  name: string;
  params?: string[];
  expr: Expr;
  raw: string;
}

const TWO_CHAR_OPS = new Set(['<=', '>=', '<>', '&&', '||']);
const SINGLE_CHAR_OPS = new Set(['+', '-', '*', '/', '^', '&', '=', '<', '>', '!', '%']);
const PUNCT = new Set(['(', ')', '{', '}', '[', ']', ',', ':', ';', '.']);

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    // Line comment //
    if (ch === '/' && input[i + 1] === '/') {
      i += 2;
      while (i < len && input[i] !== '\n') i++;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && input[i + 1] === '*') {
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // String literal "..." ("" escapes quote)
    if (ch === '"') {
      const start = i;
      i++;
      let str = '';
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
      tokens.push({ kind: 'string', value: str, pos: start });
      continue;
    }

    // Single-quoted identifier '...' ('' escapes single quote)
    if (ch === "'") {
      const start = i;
      i++;
      let name = '';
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
      tokens.push({ kind: 'ident', value: name, pos: start });
      continue;
    }

    // Number literal
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < len && input[i + 1] >= '0' && input[i + 1] <= '9')) {
      const start = i;
      while (i < len && input[i] >= '0' && input[i] <= '9') i++;
      if (i < len && input[i] === '.' && i + 1 < len && input[i + 1] >= '0' && input[i + 1] <= '9') {
        i++;
        while (i < len && input[i] >= '0' && input[i] <= '9') i++;
      }
      if (i < len && (input[i] === 'e' || input[i] === 'E')) {
        i++;
        if (i < len && (input[i] === '+' || input[i] === '-')) i++;
        while (i < len && input[i] >= '0' && input[i] <= '9') i++;
      }
      tokens.push({ kind: 'number', value: input.slice(start, i), pos: start });
      continue;
    }

    // Two-character operators
    if (i + 1 < len && TWO_CHAR_OPS.has(input.slice(i, i + 2))) {
      tokens.push({ kind: 'op', value: input.slice(i, i + 2), pos: i });
      i += 2;
      continue;
    }

    // Punctuation
    if (PUNCT.has(ch)) {
      tokens.push({ kind: 'punct', value: ch, pos: i });
      i++;
      continue;
    }

    // Single-char operators
    if (SINGLE_CHAR_OPS.has(ch)) {
      tokens.push({ kind: 'op', value: ch, pos: i });
      i++;
      continue;
    }

    // Identifier / keyword
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(input[i])) i++;
      tokens.push({ kind: 'ident', value: input.slice(start, i), pos: start });
      continue;
    }

    // Unknown char: skip safely
    i++;
  }

  tokens.push({ kind: 'eof', value: '', pos: len });
  return tokens;
}

function isIdentStart(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    ch === '_' ||
    ch === '@' ||
    ch.charCodeAt(0) > 127
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    const t = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }

  private match(kind: TokenKind, value?: string): boolean {
    const t = this.peek();
    if (t.kind === kind && (value === undefined || t.value === value)) {
      this.next();
      return true;
    }
    return false;
  }

  private matchKeyword(kw: string): boolean {
    const t = this.peek();
    if (t.kind === 'ident' && t.value.toLowerCase() === kw.toLowerCase()) {
      this.next();
      return true;
    }
    return false;
  }

  parseChain(): Expr {
    const statements: Expr[] = [];
    while (this.peek().kind !== 'eof' && !(this.peek().kind === 'punct' && this.peek().value === '}')) {
      if (this.match('punct', ';')) continue;
      statements.push(this.parseOr());
      if (!this.match('punct', ';')) break;
    }
    if (statements.length === 0) return { type: 'literal', value: null };
    if (statements.length === 1) return statements[0];
    return { type: 'chain', statements };
  }

  parseSingle(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (
      (this.peek().kind === 'op' && this.peek().value === '||') ||
      (this.peek().kind === 'ident' && this.peek().value.toLowerCase() === 'or')
    ) {
      this.next();
      const right = this.parseAnd();
      left = { type: 'binary', op: '||', left, right };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseComparison();
    while (
      (this.peek().kind === 'op' && this.peek().value === '&&') ||
      (this.peek().kind === 'ident' && this.peek().value.toLowerCase() === 'and')
    ) {
      this.next();
      const right = this.parseComparison();
      left = { type: 'binary', op: '&&', left, right };
    }
    return left;
  }

  private parseComparison(): Expr {
    let left = this.parseConcat();
    while (true) {
      const t = this.peek();
      if (t.kind === 'op' && (t.value === '=' || t.value === '<>' || t.value === '<' || t.value === '<=' || t.value === '>' || t.value === '>=')) {
        this.next();
        const right = this.parseConcat();
        left = { type: 'binary', op: t.value, left, right };
      } else if (t.kind === 'ident' && (t.value.toLowerCase() === 'in' || t.value.toLowerCase() === 'exactin')) {
        const op = t.value.toLowerCase();
        this.next();
        const right = this.parseConcat();
        left = { type: 'binary', op, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseConcat(): Expr {
    let left = this.parseAdd();
    while (this.peek().kind === 'op' && this.peek().value === '&') {
      this.next();
      const right = this.parseAdd();
      left = { type: 'binary', op: '&', left, right };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.peek().kind === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value;
      const right = this.parseMul();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parsePower();
    while (this.peek().kind === 'op' && (this.peek().value === '*' || this.peek().value === '/')) {
      const op = this.next().value;
      const right = this.parsePower();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  private parsePower(): Expr {
    let left = this.parseUnary();
    while (this.peek().kind === 'op' && this.peek().value === '^') {
      this.next();
      const right = this.parseUnary();
      left = { type: 'binary', op: '^', left, right };
    }
    return left;
  }

  private parseUnary(): Expr {
    const t = this.peek();
    if (t.kind === 'op' && (t.value === '!' || t.value === '-' || t.value === '+')) {
      this.next();
      return { type: 'unary', op: t.value, arg: this.parseUnary() };
    }
    if (t.kind === 'ident' && t.value.toLowerCase() === 'not') {
      // Distinguish unary Not x vs function Not(x)
      if (!(this.peek(1).kind === 'punct' && this.peek(1).value === '(')) {
        this.next();
        return { type: 'unary', op: '!', arg: this.parseUnary() };
      }
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('punct', '.')) {
        const prop = this.next();
        expr = { type: 'member', object: expr, property: prop.value };
      } else if (this.match('punct', '(')) {
        const args: Expr[] = [];
        if (!(this.peek().kind === 'punct' && this.peek().value === ')')) {
          while (true) {
            // Arguments can be statement chains (e.g. inside If(cond, Set(a,1); Set(b,2)))
            args.push(this.parseChain());
            if (!this.match('punct', ',')) break;
          }
        }
        this.match('punct', ')');
        expr = { type: 'call', callee: expr, args };
      } else if (this.peek().kind === 'op' && this.peek().value === '%') {
        this.next();
        expr = { type: 'binary', op: '/', left: expr, right: { type: 'literal', value: 100 } };
      } else if (this.matchKeyword('as')) {
        const alias = this.next().value;
        expr = { type: 'as', expr, alias };
      } else {
        break;
      }
    }
    return expr;
  }

  private parsePrimary(): Expr {
    const t = this.peek();

    if (t.kind === 'number') {
      this.next();
      return { type: 'literal', value: Number(t.value) };
    }

    if (t.kind === 'string') {
      this.next();
      return { type: 'literal', value: t.value };
    }

    if (t.kind === 'ident') {
      this.next();
      const lower = t.value.toLowerCase();
      if (lower === 'true') return { type: 'literal', value: true };
      if (lower === 'false') return { type: 'literal', value: false };
      return { type: 'ident', name: t.value };
    }

    // Parenthesized expression (can contain chain)
    if (this.match('punct', '(')) {
      const inner = this.parseChain();
      this.match('punct', ')');
      return inner;
    }

    // Array / Single-column Table literal: [a, b, c]
    if (this.match('punct', '[')) {
      const items: Expr[] = [];
      if (!(this.peek().kind === 'punct' && this.peek().value === ']')) {
        while (true) {
          items.push(this.parseOr());
          if (!this.match('punct', ',')) break;
        }
      }
      this.match('punct', ']');
      return { type: 'array', items };
    }

    // Record literal { k: v, ... } OR UDF block { stmt1; stmt2 }
    if (this.match('punct', '{')) {
      if (this.match('punct', '}')) {
        return { type: 'record', fields: [] };
      }
      // Lookahead: if `<ident|string> :`, it's a record literal; otherwise a statement block
      const first = this.peek(0);
      const second = this.peek(1);
      if ((first.kind === 'ident' || first.kind === 'string') && second.kind === 'punct' && second.value === ':') {
        const fields: { key: string; value: Expr }[] = [];
        while (this.peek().kind !== 'eof' && !(this.peek().kind === 'punct' && this.peek().value === '}')) {
          const keyTok = this.next();
          this.match('punct', ':');
          const value = this.parseOr();
          fields.push({ key: keyTok.value, value });
          if (!this.match('punct', ',')) break;
        }
        this.match('punct', '}');
        return { type: 'record', fields };
      } else {
        const statements: Expr[] = [];
        while (this.peek().kind !== 'eof' && !(this.peek().kind === 'punct' && this.peek().value === '}')) {
          if (this.match('punct', ';')) continue;
          statements.push(this.parseOr());
          this.match('punct', ';');
        }
        this.match('punct', '}');
        return { type: 'block', statements };
      }
    }

    // Fallback
    this.next();
    return { type: 'literal', value: null };
  }
}

const exprCache = new Map<string, Expr>();

export function parseFormula(raw: string): Expr {
  const cleaned = raw.trim().startsWith('=') ? raw.trim().slice(1) : raw;
  const cached = exprCache.get(cleaned);
  if (cached) return cached;
  const tokens = tokenize(cleaned);
  const parser = new Parser(tokens);
  const ast = parser.parseChain();
  exprCache.set(cleaned, ast);
  return ast;
}

/**
 * Parses App.Formulas (semicolon-separated named formulas and User-Defined Functions).
 * Handles:
 *   name = expr;
 *   Func(a: Number, b: Text): Boolean = expr;
 *   Proc(a: Text): Void = { stmt1; stmt2 };
 */
export function parseNamedFormulas(rawFormulas: string): NamedFormulaDef[] {
  const src = rawFormulas.trim().startsWith('=') ? rawFormulas.trim().slice(1) : rawFormulas;
  const tokens = tokenize(src);
  const defs: NamedFormulaDef[] = [];

  let i = 0;
  const len = tokens.length;

  while (i < len && tokens[i].kind !== 'eof') {
    // Skip stray semicolons
    if (tokens[i].kind === 'punct' && tokens[i].value === ';') {
      i++;
      continue;
    }

    if (tokens[i].kind !== 'ident') {
      i++;
      continue;
    }

    const name = tokens[i].value;
    i++;

    let params: string[] | undefined;

    // Optional UDF parameter list: (a: Type, b: Type): ReturnType
    if (i < len && tokens[i].kind === 'punct' && tokens[i].value === '(') {
      params = [];
      i++; // consume '('
      while (i < len && !(tokens[i].kind === 'punct' && tokens[i].value === ')')) {
        if (tokens[i].kind === 'ident') {
          params.push(tokens[i].value);
          i++;
          // optional ': Type'
          if (i < len && tokens[i].kind === 'punct' && tokens[i].value === ':') {
            i++;
            if (i < len && tokens[i].kind === 'ident') i++;
          }
        }
        if (i < len && tokens[i].kind === 'punct' && tokens[i].value === ',') {
          i++;
        } else if (i < len && !(tokens[i].kind === 'punct' && tokens[i].value === ')')) {
          i++;
        }
      }
      if (i < len && tokens[i].kind === 'punct' && tokens[i].value === ')') i++;
      // Optional ': ReturnType'
      if (i < len && tokens[i].kind === 'punct' && tokens[i].value === ':') {
        i++;
        if (i < len && tokens[i].kind === 'ident') i++;
      }
    }

    // Expect '='
    if (i < len && tokens[i].kind === 'op' && tokens[i].value === '=') {
      i++;
    } else {
      // Skip until next top-level ';'
      while (i < len && !(tokens[i].kind === 'punct' && tokens[i].value === ';')) i++;
      continue;
    }

    // Collect tokens of the body until top-level ';'
    const bodyStart = i;
    let depthParen = 0;
    let depthBrace = 0;
    let depthBracket = 0;

    while (i < len && tokens[i].kind !== 'eof') {
      const t = tokens[i];
      if (t.kind === 'punct') {
        if (t.value === '(') depthParen++;
        else if (t.value === ')') depthParen = Math.max(0, depthParen - 1);
        else if (t.value === '{') depthBrace++;
        else if (t.value === '}') depthBrace = Math.max(0, depthBrace - 1);
        else if (t.value === '[') depthBracket++;
        else if (t.value === ']') depthBracket = Math.max(0, depthBracket - 1);
        else if (t.value === ';' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
          break;
        }
      }
      i++;
    }

    const bodyTokens = tokens.slice(bodyStart, i);
    bodyTokens.push({ kind: 'eof', value: '', pos: tokens[i]?.pos ?? src.length });
    const rawStartPos = tokens[bodyStart]?.pos ?? 0;
    const rawEndPos = tokens[i]?.pos ?? src.length;

    const parser = new Parser(bodyTokens);
    const expr = parser.parseChain();

    defs.push({
      name,
      params,
      expr,
      raw: src.slice(rawStartPos, rawEndPos).trim(),
    });

    if (i < len && tokens[i].kind === 'punct' && tokens[i].value === ';') {
      i++;
    }
  }

  return defs;
}
