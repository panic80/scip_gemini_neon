import { Expr, NamedFormulaDef, parseFormula, parseNamedFormulas } from './parser';
import { ControlMetrics, EvalDiagnostic, NotifyEntry, PaControlNode, PaScreen } from '../types';

export interface EvalScope {
  thisItem?: Record<string, unknown>;
  thisRecord?: Record<string, unknown>;
  aliases?: Record<string, unknown>;
  locals?: Record<string, unknown>;
  parent?: {
    Width: number;
    Height: number;
    TemplateWidth?: number;
    TemplateHeight?: number;
  };
  self?: {
    name: string;
    properties: Record<string, string>;
    metrics?: ControlMetrics;
    getProp?: (prop: string) => unknown;
  };
}

export const POWER_ENUMS: Record<string, Record<string, unknown>> = {
  Color: {
    White: '#FFFFFF',
    Black: '#000000',
    Transparent: 'rgba(0,0,0,0)',
    Red: '#FF0000',
    Green: '#008000',
    Blue: '#0000FF',
    Gray: '#808080',
    LightGray: '#D3D3D3',
    DarkGray: '#A9A9A9',
    Navy: '#000080',
    Orange: '#FFA500',
    Yellow: '#FFFF00',
  },
  Font: {
    'Segoe UI': '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif',
    'Open Sans': '"Open Sans", "Segoe UI", sans-serif',
    Lato: 'Lato, "Segoe UI", sans-serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    'Courier New': '"Courier New", Consolas, monospace',
    Consolas: 'Consolas, "Courier New", monospace',
    Arial: 'Arial, Helvetica, sans-serif',
    Verdana: 'Verdana, sans-serif',
  },
  FontWeight: {
    Lighter: 300,
    Normal: 400,
    Semibold: 600,
    Bold: 700,
  },
  Align: {
    Left: 'left',
    Center: 'center',
    Right: 'right',
    Justify: 'justify',
  },
  VerticalAlign: {
    Top: 'flex-start',
    Middle: 'center',
    Bottom: 'flex-end',
  },
  LayoutDirection: {
    Horizontal: 'row',
    Vertical: 'column',
  },
  LayoutAlignItems: {
    Start: 'flex-start',
    Center: 'center',
    End: 'flex-end',
    Stretch: 'stretch',
  },
  LayoutJustifyContent: {
    Start: 'flex-start',
    Center: 'center',
    End: 'flex-end',
    SpaceBetween: 'space-between',
  },
  AlignInContainer: {
    SetByContainer: 'auto',
    Start: 'flex-start',
    Center: 'center',
    End: 'flex-end',
    Stretch: 'stretch',
  },
  LayoutOverflow: {
    Hide: 'hidden',
    Scroll: 'auto',
  },
  LayoutMode: {
    Auto: 'auto',
    Manual: 'manual',
  },
  BorderStyle: {
    None: 'none',
    Solid: 'solid',
    Dashed: 'dashed',
    Dotted: 'dotted',
  },
  DropShadow: {
    None: 'none',
    Light: '0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06)',
    Regular: '0 4px 10px rgba(0,0,0,0.12)',
    Semibold: '0 6px 16px rgba(0,0,0,0.16)',
    Bold: '0 10px 24px rgba(0,0,0,0.22)',
    ExtraBold: '0 16px 32px rgba(0,0,0,0.28)',
  },
  DisplayMode: {
    Edit: 'Edit',
    Disabled: 'Disabled',
    View: 'View',
  },
  TextMode: {
    SingleLine: 'SingleLine',
    MultiLine: 'MultiLine',
    Password: 'Password',
  },
  Appearance: {
    Outline: 'Outline',
    FilledDarker: 'FilledDarker',
    FilledLighter: 'FilledLighter',
  },
  MatchOptions: {
    Complete: '^c$',
    BeginsWith: '^c',
    EndsWith: 'c$',
    Contains: 'c',
    IgnoreCase: 'i',
    Multiline: 'm',
    DotAll: 's',
  },
  SortOrder: {
    Ascending: 'Ascending',
    Descending: 'Descending',
  },
  ScreenTransition: {
    None: 'None',
    Fade: 'Fade',
    Cover: 'Cover',
    UnCover: 'UnCover',
  },
  NotificationType: {
    Information: 'info',
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
  TimeUnit: {
    Milliseconds: 'Milliseconds',
    Seconds: 'Seconds',
    Minutes: 'Minutes',
    Hours: 'Hours',
    Days: 'Days',
    Months: 'Months',
    Quarters: 'Quarters',
    Years: 'Years',
  },
  StartOfWeek: {
    Sunday: 1,
    Monday: 2,
    MondayZero: 11,
    Tuesday: 12,
    Wednesday: 13,
    Thursday: 14,
    Friday: 15,
    Saturday: 16,
  },
  ImagePosition: {
    Fit: 'contain',
    Fill: 'cover',
    Stretch: 'fill',
    Center: 'none',
    Tile: 'none',
  },
  Overflow: {
    Hidden: 'hidden',
    Scroll: 'auto',
  },
};

export function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

export function isTruthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === 0 || v === '') return false;
  return true;
}

export function toNumber(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isNaN(v) ? 0 : v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isNaN(n) ? 0 : n;
}

export function toStringVal(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Number.isNaN(v) ? '' : String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return v.toISOString();
  return '';
}

function asTable(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.map((item) =>
    item !== null && typeof item === 'object' && !Array.isArray(item) && !(item instanceof Date)
      ? (item as Record<string, unknown>)
      : { Value: item }
  );
}

function fxEquals(a: unknown, b: unknown): boolean {
  if (isBlank(a) && isBlank(b)) return true;
  if (isBlank(a) || isBlank(b)) return false;
  if (typeof a === 'string' && typeof b === 'string') {
    return a.toLowerCase() === b.toLowerCase();
  }
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (typeof a === 'number' && typeof b === 'number') {
    return a === b;
  }
  return a === b;
}

function fxCompare(a: unknown, b: unknown): number {
  if (isBlank(a) && isBlank(b)) return 0;
  if (isBlank(a)) return -1;
  if (isBlank(b)) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  const sa = toStringVal(a).toLowerCase();
  const sb = toStringVal(b).toLowerCase();
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function parseHexColor(input: string): [number, number, number, number] | null {
  const s = input.trim();
  if (!s.startsWith('#')) return null;
  const h = s.slice(1);
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
      1,
    ];
  }
  if (h.length === 6) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      1,
    ];
  }
  if (h.length === 8) {
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      parseInt(h.slice(6, 8), 16) / 255,
    ];
  }
  return null;
}

function formatDate(d: Date, fmt: string, lang?: string): string {
  const isFR = (lang || '').toLowerCase().startsWith('fr');
  const monthsShortEN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthsShortFR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const monthsLongEN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthsLongFR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const daysShortEN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const daysShortFR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const daysLongEN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const daysLongFR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const pad2 = (n: number) => String(n).padStart(2, '0');

  return fmt.replace(/yyyy|yy|mmmm|mmm|mm|dddd|ddd|dd|\bd\b|hh|HH|ss/g, (tok) => {
    switch (tok) {
      case 'yyyy': return String(d.getFullYear());
      case 'yy': return String(d.getFullYear()).slice(-2);
      case 'mmmm': return (isFR ? monthsLongFR : monthsLongEN)[d.getMonth()];
      case 'mmm': return (isFR ? monthsShortFR : monthsShortEN)[d.getMonth()];
      case 'mm': return pad2(d.getMonth() + 1);
      case 'dddd': return (isFR ? daysLongFR : daysLongEN)[d.getDay()];
      case 'ddd': return (isFR ? daysShortFR : daysShortEN)[d.getDay()];
      case 'dd': return pad2(d.getDate());
      case 'd': return String(d.getDate());
      case 'hh':
      case 'HH': return pad2(d.getHours());
      case 'ss': return pad2(d.getSeconds());
      default: return tok;
    }
  });
}

function formatNumber(n: number, fmt: string, lang?: string): string {
  const isFR = (lang || '').toLowerCase().startsWith('fr');
  const hasDollar = fmt.includes('$');
  const hasPercent = fmt.includes('%');
  const value = hasPercent ? n * 100 : n;
  const decMatch = fmt.match(/\.([0#]+)/);
  const decimals = decMatch ? decMatch[1].length : 0;
  const formatted = new Intl.NumberFormat(isFR ? 'fr-CA' : 'en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: fmt.includes(','),
  }).format(value);
  if (hasDollar) return (value < 0 ? '-' : '') + '$' + formatted.replace(/^-/, '');
  if (hasPercent) return formatted + '%';
  return formatted;
}

export class PowerFxRuntime {
  vars = new Map<string, unknown>();
  collections = new Map<string, Record<string, unknown>[]>();
  dataSources = new Map<string, Record<string, unknown>[]>();
  namedFormulas = new Map<string, NamedFormulaDef>();
  udfs = new Map<string, NamedFormulaDef>();
  controls = new Map<string, ControlMetrics>();
  controlNodes = new Map<string, PaControlNode>();
  controlInputValues = new Map<string, unknown>();
  params = new Map<string, string>();
  user = {
    Email: 'albert.kim@ecn.forces.gc.ca',
    FullName: 'WO Albert Kim',
    Image: '',
  };

  appWidth = 1366;
  appHeight = 768;
  activeScreen = 'scrTestIntro';
  navStack: string[] = [];
  notifications: NotifyEntry[] = [];
  diagnostics: EvalDiagnostic[] = [];
  version = 0;

  private notifySeq = 1;
  private nextId = 5000;
  private formulaCache = new Map<string, unknown>();
  private evaluatingFormulas = new Set<string>();
  private onNavigateCb?: (screenName: string) => void;
  private onStateChangeCb?: () => void;

  setCallbacks(cbs: { onNavigate?: (s: string) => void; onStateChange?: () => void }) {
    this.onNavigateCb = cbs.onNavigate;
    this.onStateChangeCb = cbs.onStateChange;
  }

  loadScreens(screens: PaScreen[]) {
    this.controlNodes.clear();
    const walk = (nodes: PaControlNode[]) => {
      for (const n of nodes) {
        this.controlNodes.set(n.name, n);
        if (n.children.length > 0) walk(n.children);
      }
    };
    for (const s of screens) walk(s.children);
  }

  loadDataSources(sources: Record<string, Record<string, unknown>[]>) {
    this.dataSources.clear();
    for (const [k, rows] of Object.entries(sources)) {
      this.dataSources.set(k, rows.map((r) => ({ ...r })));
    }
    this.invalidateCache();
  }

  loadAppFormulas(rawFormulas: string) {
    this.namedFormulas.clear();
    this.udfs.clear();
    const defs = parseNamedFormulas(rawFormulas);
    for (const def of defs) {
      if (def.params !== undefined) {
        this.udfs.set(def.name, def);
      } else {
        this.namedFormulas.set(def.name, def);
      }
    }
    this.invalidateCache();
  }

  runOnStart(rawOnStart: string) {
    if (!rawOnStart?.trim()) return;
    this.evalFormula(rawOnStart, {}, 'App.OnStart');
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

  updateControlMetrics(name: string, patch: Partial<ControlMetrics>, silent = false) {
    const prev = this.controls.get(name) ?? { width: 0, height: 0 };
    const next = { ...prev, ...patch };
    const changed =
      Math.abs((prev.width ?? 0) - (next.width ?? 0)) > 0.5 ||
      Math.abs((prev.height ?? 0) - (next.height ?? 0)) > 0.5 ||
      prev.visible !== next.visible ||
      prev.text !== next.text ||
      prev.selected !== next.selected;
    this.controls.set(name, next);
    if (changed && !silent) {
      this.bumpVersion();
    }
  }

  setControlValue(name: string, val: unknown) {
    this.controlInputValues.set(name, val);
    this.bumpVersion();
  }

  clearDiagnostics() {
    this.diagnostics = [];
  }

  private recordDiagnostic(context: string, formula: string, err: unknown) {
    if (this.diagnostics.length > 80) return;
    const msg = err instanceof Error ? err.message : String(err);
    const exists = this.diagnostics.some((d) => d.context === context && d.error === msg);
    if (!exists) {
      this.diagnostics.push({ context, formula: formula.slice(0, 140), error: msg });
    }
  }

  evalFormula(raw: string, scope: EvalScope = {}, context = ''): unknown {
    if (raw === undefined || raw === null) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return '';
    if (!trimmed.startsWith('=')) {
      // Plain YAML literal (not a formula)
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

  evalAction(raw: string, scope: EvalScope = {}, context = ''): void {
    if (!raw?.trim()) return;
    this.evalFormula(raw, scope, context);
    this.bumpVersion();
  }

  evalNamedFormula(name: string): unknown {
    if (this.formulaCache.has(name)) {
      return this.formulaCache.get(name);
    }
    if (this.evaluatingFormulas.has(name)) {
      return null; // cycle guard
    }
    const def = this.namedFormulas.get(name);
    if (!def) return undefined;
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

  evalExpr(expr: Expr, scope: EvalScope): unknown {
    switch (expr.type) {
      case 'literal':
        return expr.value;

      case 'ident':
        return this.resolveIdent(expr.name, scope);

      case 'unary': {
        const v = this.evalExpr(expr.arg, scope);
        if (expr.op === '!') return !isTruthy(v);
        if (expr.op === '-') return -toNumber(v);
        if (expr.op === '+') return +toNumber(v);
        return v;
      }

      case 'binary':
        return this.evalBinary(expr.op, expr.left, expr.right, scope);

      case 'member':
        return this.evalMember(expr.object, expr.property, scope);

      case 'call':
        return this.evalCall(expr.callee, expr.args, scope);

      case 'record': {
        const rec: Record<string, unknown> = {};
        for (const f of expr.fields) {
          rec[f.key] = this.evalExpr(f.value, scope);
        }
        return rec;
      }

      case 'array':
        return expr.items.map((item) => ({ Value: this.evalExpr(item, scope) }));

      case 'as':
        return this.evalExpr(expr.expr, scope);

      case 'chain':
      case 'block': {
        let last: unknown = null;
        for (const st of expr.statements) {
          last = this.evalExpr(st, scope);
        }
        return last;
      }
    }
  }

  private resolveIdent(name: string, scope: EvalScope): unknown {
    if (name === 'Self' && scope.self) {
      return this.makeSelfProxy(scope.self);
    }
    if (name === 'Parent' && scope.parent) {
      return scope.parent;
    }
    if (name === 'ThisItem' && scope.thisItem !== undefined) {
      return scope.thisItem;
    }
    if (name === 'ThisRecord' && scope.thisRecord !== undefined) {
      return scope.thisRecord;
    }
    if (name === 'App') {
      return {
        Width: this.appWidth,
        Height: this.appHeight,
        ActiveScreen: { Name: this.activeScreen },
      };
    }

    // Aliases (from `As x`)
    if (scope.aliases && name in scope.aliases) {
      return scope.aliases[name];
    }

    // Lexical locals (With / UDF params)
    if (scope.locals && name in scope.locals) {
      return scope.locals[name];
    }

    // Current record fields (Filter / ForAll / LookUp / Concat / Sort)
    if (scope.thisRecord && typeof scope.thisRecord === 'object' && name in scope.thisRecord) {
      return scope.thisRecord[name];
    }

    // Gallery ThisItem implicit lookup (if not shadowed)
    if (scope.thisItem && typeof scope.thisItem === 'object' && name in scope.thisItem) {
      return scope.thisItem[name];
    }

    // Built-in enums (Color, Font, LayoutDirection, etc.)
    if (name in POWER_ENUMS) {
      return POWER_ENUMS[name];
    }

    // Variables
    if (this.vars.has(name)) {
      return this.vars.get(name);
    }

    // Collections
    if (this.collections.has(name)) {
      return this.collections.get(name);
    }

    // SharePoint Data Sources
    if (this.dataSources.has(name)) {
      return this.dataSources.get(name);
    }

    // Named Formulas
    if (this.namedFormulas.has(name)) {
      return this.evalNamedFormula(name);
    }

    // Control reference (e.g. hxTIFbHead.Height, hxTIFbText.Text, hxDHHead.HtmlText, hxIODrawer.Visible)
    if (this.controls.has(name) || this.controlNodes.has(name)) {
      return this.makeControlObject(name);
    }

    // Unset var* or col* defaults cleanly to Blank / empty array
    if (name.startsWith('col')) return [];
    if (name.startsWith('scr')) return { Name: name };
    return null;
  }

  private makeSelfProxy(self: NonNullable<EvalScope['self']>): Record<string, unknown> {
    const metrics = self.metrics ?? this.controls.get(self.name) ?? { width: 0, height: 0 };
    const inputVal = this.controlInputValues.get(self.name);
    return {
      Width: metrics.width,
      Height: metrics.height,
      X: metrics.x ?? 0,
      Y: metrics.y ?? 0,
      Visible: metrics.visible ?? true,
      Text: inputVal !== undefined && typeof inputVal === 'string'
        ? inputVal
        : metrics.text ?? (self.getProp ? self.getProp('Text') : ''),
      Selected: inputVal !== undefined && typeof inputVal === 'object'
        ? inputVal
        : metrics.selected ?? null,
      Value: inputVal !== undefined ? inputVal : metrics.value ?? '',
      AllItems: metrics.allItems ?? [],
      __self: self,
    };
  }

  private makeControlObject(name: string): Record<string, unknown> {
    const m = this.controls.get(name) ?? { width: 0, height: 0 };
    const inputVal = this.controlInputValues.get(name);
    const node = this.controlNodes.get(name);
    const base: Record<string, unknown> = {
      Width: m.width,
      Height: m.height,
      X: m.x ?? 0,
      Y: m.y ?? 0,
      Visible: m.visible ?? true,
      Text: inputVal !== undefined && typeof inputVal === 'string' ? inputVal : (m.text ?? ''),
      Selected: inputVal !== undefined && typeof inputVal === 'object' ? inputVal : (m.selected ?? null),
      Value: inputVal !== undefined ? inputVal : (m.value ?? ''),
      AllItems: m.allItems ?? [],
      __controlName: name,
    };
    if (node) {
      base['__node'] = node;
    }
    return base;
  }

  private evalMember(objExpr: Expr, property: string, scope: EvalScope): unknown {
    // Fast path for Self.<prop> so Self.Text inside Width formula works cleanly!
    if (objExpr.type === 'ident' && objExpr.name === 'Self' && scope.self) {
      if (property === 'Text' && scope.self.getProp) {
        const inputVal = this.controlInputValues.get(scope.self.name);
        if (typeof inputVal === 'string') return inputVal;
        return scope.self.getProp('Text');
      }
      if (property === 'Selected') {
        const inputVal = this.controlInputValues.get(scope.self.name);
        if (inputVal !== undefined) return inputVal;
      }
    }

    const obj = this.evalExpr(objExpr, scope);
    if (obj === null || obj === undefined) return null;

    // Power Fx column extraction: table.ColumnName -> array of values
    if (Array.isArray(obj)) {
      return obj.map((row) =>
        row && typeof row === 'object' ? (row as Record<string, unknown>)[property] : undefined
      );
    }

    if (typeof obj === 'object') {
      const rec = obj as Record<string, unknown>;
      // Lazy-evaluate control properties like hxDHHead.HtmlText even when the control is hidden
      if (rec['__node'] && !(property in rec)) {
        const ctrlNode = rec['__node'] as PaControlNode;
        if (ctrlNode.properties[property] !== undefined) {
          return this.evalFormula(ctrlNode.properties[property], {}, `${ctrlNode.name}.${property}`);
        }
      }
      if (property in rec) return rec[property];
      // Case-insensitive fallback for SharePoint / Power Fx properties
      const lower = property.toLowerCase();
      for (const k of Object.keys(rec)) {
        if (k.toLowerCase() === lower) return rec[k];
      }
      if (objExpr.type === 'ident' && objExpr.name === 'Self' && scope.self?.getProp) {
        const key = Object.keys(scope.self.properties).find(k => k.toLowerCase() === lower);
        if (key !== undefined) return scope.self.getProp(key);
      }
    }
    return null;
  }

  private evalBinary(op: string, leftExpr: Expr, rightExpr: Expr, scope: EvalScope): unknown {
    // Short-circuit logical ops
    if (op === '&&') {
      return isTruthy(this.evalExpr(leftExpr, scope)) && isTruthy(this.evalExpr(rightExpr, scope));
    }
    if (op === '||') {
      return isTruthy(this.evalExpr(leftExpr, scope)) || isTruthy(this.evalExpr(rightExpr, scope));
    }

    const left = this.evalExpr(leftExpr, scope);
    const right = this.evalExpr(rightExpr, scope);

    switch (op) {
      case '&':
        return toStringVal(left) + toStringVal(right);
      case '+':
        return toNumber(left) + toNumber(right);
      case '-':
        return toNumber(left) - toNumber(right);
      case '*':
        return toNumber(left) * toNumber(right);
      case '/': {
        const d = toNumber(right);
        return d === 0 ? 0 : toNumber(left) / d;
      }
      case '^':
        return Math.pow(toNumber(left), toNumber(right));
      case '=':
        return fxEquals(left, right);
      case '<>':
        return !fxEquals(left, right);
      case '<':
        return fxCompare(left, right) < 0;
      case '<=':
        return fxCompare(left, right) <= 0;
      case '>':
        return fxCompare(left, right) > 0;
      case '>=':
        return fxCompare(left, right) >= 0;
      case 'in':
      case 'exactin': {
        const exact = op === 'exactin';
        if (Array.isArray(right)) {
          return right.some((item) => {
            const val =
              item && typeof item === 'object' && 'Value' in (item as Record<string, unknown>)
                ? (item as Record<string, unknown>)['Value']
                : item;
            if (exact && typeof left === 'string' && typeof val === 'string') {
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

  private evalCall(callee: Expr, args: Expr[], scope: EvalScope): unknown {
    // Handle connector calls like Office365Users.SearchUser(...) gracefully
    if (callee.type === 'member') {
      const target = callee.object.type === 'ident' ? callee.object.name : '';
      const method = callee.property;
      if (target.toLowerCase() === 'g4xg8getrequestdocument' && method.toLowerCase() === 'run' && args.length === 1) {
        const id = this.evalExpr(args[0], scope);
        const doc = this.dataSources.get('G4xG8 Request Documents')?.find(row => row.ID === id);
        return doc?.content ? { contenttype: doc.contenttype, content: doc.content } : null;
      }
      if (target.includes('Office365Users') && method.startsWith('SearchUser')) {
        return [
          { DisplayName: 'WO Albert Kim', Mail: 'albert.kim@ecn.forces.gc.ca', JobTitle: 'G8 Fin Ops' },
          { DisplayName: 'Maj Sarah Chen', Mail: 'sarah.chen@ecn.forces.gc.ca', JobTitle: 'DCO 32 CBG' },
          { DisplayName: 'Capt Marc Tremblay', Mail: 'marc.tremblay@ecn.forces.gc.ca', JobTitle: 'Adjt QOR of C' },
        ];
      }
      return null;
    }

    if (callee.type !== 'ident') return null;
    const rawName = callee.name;
    const fn = rawName.toLowerCase();

    // Check UDFs first
    const udf = this.udfs.get(rawName);
    if (udf) {
      const locals: Record<string, unknown> = { ...(scope.locals ?? {}) };
      (udf.params ?? []).forEach((p, idx) => {
        locals[p] = args[idx] ? this.evalExpr(args[idx], scope) : null;
      });
      return this.evalExpr(udf.expr, { ...scope, locals });
    }

    switch (fn) {
      // ---- Control flow & logic ----
      case 'if': {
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

      case 'switch': {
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

      case 'coalesce': {
        for (const a of args) {
          const v = this.evalExpr(a, scope);
          if (!isBlank(v)) return v;
        }
        return null;
      }

      case 'isblank':
        return isBlank(args[0] ? this.evalExpr(args[0], scope) : null);

      case 'isempty': {
        const v = args[0] ? this.evalExpr(args[0], scope) : null;
        return !Array.isArray(v) || v.length === 0;
      }

      case 'blank':
        return null;

      case 'not':
        return !isTruthy(args[0] ? this.evalExpr(args[0], scope) : false);

      case 'and':
        return args.every((a) => isTruthy(this.evalExpr(a, scope)));

      case 'or':
        return args.some((a) => isTruthy(this.evalExpr(a, scope)));

      case 'iferror': {
        for (let i = 0; i < args.length; i++) {
          try {
            const v = this.evalExpr(args[i], scope);
            if (typeof v === 'number' && Number.isNaN(v)) continue;
            return v;
          } catch {
            continue;
          }
        }
        return null;
      }

      case 'iserror': {
        try {
          const v = args[0] ? this.evalExpr(args[0], scope) : null;
          return typeof v === 'number' && Number.isNaN(v);
        } catch {
          return true;
        }
      }

      // ---- Scope ----
      case 'with': {
        if (args.length < 2) return null;
        const recVal = this.evalExpr(args[0], scope);
        const locals = {
          ...(scope.locals ?? {}),
          ...(recVal && typeof recVal === 'object' ? (recVal as Record<string, unknown>) : {}),
        };
        return this.evalExpr(args[1], { ...scope, locals });
      }

      // ---- Tables & Collections ----
      case 'table': {
        const out: Record<string, unknown>[] = [];
        for (const a of args) {
          const v = this.evalExpr(a, scope);
          if (Array.isArray(v)) {
            out.push(...asTable(v));
          } else if (v && typeof v === 'object') {
            out.push(v as Record<string, unknown>);
          } else if (!isBlank(v)) {
            out.push({ Value: v });
          }
        }
        return out;
      }

      case 'forall': {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const result: unknown[] = [];
        for (const row of rows) {
          const rowScope = this.pushRowScope(scope, row, alias);
          result.push(this.evalExpr(args[1], rowScope));
        }
        return result;
      }

      case 'filter': {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const conds = args.slice(1);
        return rows.filter((row) => {
          const rowScope = this.pushRowScope(scope, row, alias);
          return conds.every((c) => isTruthy(this.evalExpr(c, rowScope)));
        });
      }

      case 'lookup': {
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

      case 'sort': {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const order = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : 'Ascending';
        const dir = order === 'Descending' ? -1 : 1;
        return [...rows].sort((a, b) => {
          const va = this.evalExpr(args[1], this.pushRowScope(scope, a, alias));
          const vb = this.evalExpr(args[1], this.pushRowScope(scope, b, alias));
          return fxCompare(va, vb) * dir;
        });
      }

      case 'sortbycolumns': {
        if (args.length < 2) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const specs: { col: string; dir: number }[] = [];
        for (let i = 1; i < args.length; i += 2) {
          const col = toStringVal(this.evalExpr(args[i], scope));
          const ord = args[i + 1] ? toStringVal(this.evalExpr(args[i + 1], scope)) : 'Ascending';
          specs.push({ col, dir: ord === 'Descending' ? -1 : 1 });
        }
        return [...rows].sort((a, b) => {
          for (const s of specs) {
            const cmp = fxCompare(a[s.col], b[s.col]) * s.dir;
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }

      case 'distinct': {
        if (args.length < 2) return [];
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const seen = new Set<string>();
        const out: { Value: unknown }[] = [];
        for (const row of rows) {
          const val = this.evalExpr(args[1], this.pushRowScope(scope, row, alias));
          const key = isBlank(val) ? '__BLANK__' : typeof val === 'string' ? val.toLowerCase() : String(val);
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ Value: val });
          }
        }
        return out;
      }

      case 'addcolumns': {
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

      case 'dropcolumns': {
        if (args.length < 2) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const dropSet = new Set(args.slice(1).map((a) => this.extractColumnName(a, scope)));
        return rows.map((row) => {
          const copy: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(row)) {
            if (!dropSet.has(k)) copy[k] = v;
          }
          return copy;
        });
      }

      case 'ungroup': {
        if (args.length < 2) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const colName = this.extractColumnName(args[1], scope);
        const out: Record<string, unknown>[] = [];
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

      case 'groupby': {
        if (args.length < 3) return [];
        const { rows } = this.evalTableArg(args[0], scope);
        const keyCols = args.slice(1, -1).map((a) => this.extractColumnName(a, scope));
        const groupCol = this.extractColumnName(args[args.length - 1], scope);
        const groups = new Map<string, { keys: Record<string, unknown>; rows: Record<string, unknown>[] }>();
        for (const row of rows) {
          const sig = keyCols.map((k) => toStringVal(row[k]).toLowerCase()).join('\u0000');
          let g = groups.get(sig);
          if (!g) {
            const keys: Record<string, unknown> = {};
            for (const k of keyCols) keys[k] = row[k];
            g = { keys, rows: [] };
            groups.set(sig, g);
          }
          g.rows.push(row);
        }
        return Array.from(groups.values()).map((g) => ({ ...g.keys, [groupCol]: g.rows }));
      }

      case 'first': {
        const { rows } = this.evalTableArg(args[0], scope);
        return rows[0] ?? null;
      }
      case 'last': {
        const { rows } = this.evalTableArg(args[0], scope);
        return rows[rows.length - 1] ?? null;
      }
      case 'firstn': {
        const { rows } = this.evalTableArg(args[0], scope);
        const n = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        return rows.slice(0, Math.max(0, n));
      }
      case 'lastn': {
        const { rows } = this.evalTableArg(args[0], scope);
        const n = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        return n <= 0 ? [] : rows.slice(-n);
      }
      case 'index': {
        const { rows } = this.evalTableArg(args[0], scope);
        const idx = toNumber(this.evalExpr(args[1], scope)) - 1;
        return rows[idx] ?? null;
      }
      case 'countrows': {
        const { rows } = this.evalTableArg(args[0], scope);
        return rows.length;
      }
      case 'countif': {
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
      case 'sum': {
        if (args.length < 2) return 0;
        const { rows, alias } = this.evalTableArg(args[0], scope);
        let total = 0;
        for (const row of rows) {
          total += toNumber(this.evalExpr(args[1], this.pushRowScope(scope, row, alias)));
        }
        return total;
      }
      case 'average': {
        if (args.length < 2) return 0;
        const { rows, alias } = this.evalTableArg(args[0], scope);
        if (rows.length === 0) return 0;
        let total = 0;
        for (const row of rows) {
          total += toNumber(this.evalExpr(args[1], this.pushRowScope(scope, row, alias)));
        }
        return total / rows.length;
      }
      case 'min': {
        if (args.length === 2 && Array.isArray(this.evalExpr(args[0], scope))) {
          const { rows, alias } = this.evalTableArg(args[0], scope);
          const nums = rows.map((r) => toNumber(this.evalExpr(args[1], this.pushRowScope(scope, r, alias))));
          return nums.length ? Math.min(...nums) : 0;
        }
        return Math.min(...args.map((a) => toNumber(this.evalExpr(a, scope))));
      }
      case 'max': {
        if (args.length === 2 && Array.isArray(this.evalExpr(args[0], scope))) {
          const { rows, alias } = this.evalTableArg(args[0], scope);
          const nums = rows
            .map((r) => this.evalExpr(args[1], this.pushRowScope(scope, r, alias)))
            .filter((v) => !isBlank(v))
            .map(toNumber);
          return nums.length ? Math.max(...nums) : null;
        }
        return Math.max(...args.map((a) => toNumber(this.evalExpr(a, scope))));
      }
      case 'sequence': {
        const count = Math.max(0, toNumber(this.evalExpr(args[0], scope)));
        const start = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        const step = args[2] ? toNumber(this.evalExpr(args[2], scope)) : 1;
        return Array.from({ length: count }, (_, idx) => ({ Value: start + idx * step }));
      }

      // ---- Strings ----
      case 'concat': {
        if (args.length < 2) return '';
        const { rows, alias } = this.evalTableArg(args[0], scope);
        const sep = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : '';
        return rows.map((row) => toStringVal(this.evalExpr(args[1], this.pushRowScope(scope, row, alias)))).join(sep);
      }
      case 'concatenate':
        return args.map((a) => toStringVal(this.evalExpr(a, scope))).join('');
      case 'split': {
        const str = toStringVal(this.evalExpr(args[0], scope));
        const sep = args[1] ? toStringVal(this.evalExpr(args[1], scope)) : '';
        if (!str) return [];
        return str.split(sep).map((Value) => ({ Value }));
      }
      case 'trim':
        return toStringVal(this.evalExpr(args[0], scope)).trim().replace(/\s+/g, ' ');
      case 'trimends':
        return toStringVal(this.evalExpr(args[0], scope)).trim();
      case 'lower':
        return toStringVal(this.evalExpr(args[0], scope)).toLowerCase();
      case 'upper':
        return toStringVal(this.evalExpr(args[0], scope)).toUpperCase();
      case 'proper':
        return toStringVal(this.evalExpr(args[0], scope)).replace(/\b\w/g, (c) => c.toUpperCase());
      case 'len':
        return toStringVal(this.evalExpr(args[0], scope)).length;
      case 'left': {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const n = toNumber(this.evalExpr(args[1], scope));
        return s.slice(0, Math.max(0, n));
      }
      case 'right': {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const n = toNumber(this.evalExpr(args[1], scope));
        return n <= 0 ? '' : s.slice(-n);
      }
      case 'mid': {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const start = Math.max(1, toNumber(this.evalExpr(args[1], scope))) - 1;
        if (args[2]) {
          const count = Math.max(0, toNumber(this.evalExpr(args[2], scope)));
          return s.slice(start, start + count);
        }
        return s.slice(start);
      }
      case 'find': {
        const needle = toStringVal(this.evalExpr(args[0], scope));
        const hay = toStringVal(this.evalExpr(args[1], scope));
        const start = args[2] ? Math.max(1, toNumber(this.evalExpr(args[2], scope))) - 1 : 0;
        const idx = hay.indexOf(needle, start);
        return idx === -1 ? null : idx + 1;
      }
      case 'substitute': {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const oldStr = toStringVal(this.evalExpr(args[1], scope));
        const newStr = toStringVal(this.evalExpr(args[2], scope));
        if (!oldStr) return s;
        return s.split(oldStr).join(newStr);
      }
      case 'ismatch': {
        if (args.length < 2 || args.length > 3) throw new Error('IsMatch expects two or three arguments');
        const text = toStringVal(this.evalExpr(args[0], scope));
        // Power Fx requires a constant pattern. Never treat a control's text as executable regex.
        const pattern = args[1];
        if (pattern.type !== 'literal' || typeof pattern.value !== 'string') {
          throw new Error('IsMatch requires a literal regular expression in preview');
        }
        const options = args[2] ? this.evalExpr(args[2], scope) : POWER_ENUMS['MatchOptions']['Complete'];
        if (typeof options !== 'string' || !/^[cims^$]+$/.test(options)) {
          throw new Error('Unsupported IsMatch options');
        }
        // Group alternatives so the default full-string match applies to every branch.
        const start = options.includes('^') ? '^' : '';
        const end = options.includes('$') ? '$' : '';
        const flags = ['i', 'm', 's'].filter(flag => options.includes(flag)).join('');
        return new RegExp(`${start}(?:${pattern.value})${end}`, 'u' + flags).test(text);
      }
      case 'startswith': {
        const s = toStringVal(this.evalExpr(args[0], scope)).toLowerCase();
        const p = toStringVal(this.evalExpr(args[1], scope)).toLowerCase();
        return s.startsWith(p);
      }
      case 'endswith': {
        const s = toStringVal(this.evalExpr(args[0], scope)).toLowerCase();
        const p = toStringVal(this.evalExpr(args[1], scope)).toLowerCase();
        return s.endsWith(p);
      }
      case 'char':
      case 'unichar':
        return String.fromCodePoint(toNumber(this.evalExpr(args[0], scope)));
      case 'encodeurl':
        return encodeURIComponent(toStringVal(this.evalExpr(args[0], scope)));
      case 'plaintext':
        return toStringVal(this.evalExpr(args[0], scope)).replace(/<[^>]+>/g, '');
      case 'text': {
        const v = this.evalExpr(args[0], scope);
        if (isBlank(v)) return '';
        const fmt = args[1] ? toStringVal(this.evalExpr(args[1], scope)) : '';
        const lang = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : '';
        if (v instanceof Date) {
          return fmt ? formatDate(v, fmt, lang) : v.toLocaleDateString();
        }
        if (typeof v === 'string' && fmt && /^\d{4}-\d{2}-\d{2}/.test(v)) {
          const dt = new Date(v);
          if (!Number.isNaN(dt.getTime())) return formatDate(dt, fmt, lang);
        }
        if (typeof v === 'number' && fmt) {
          return formatNumber(v, fmt, lang);
        }
        return toStringVal(v);
      }
      case 'value': {
        const raw = toStringVal(this.evalExpr(args[0], scope)).replace(/[$,\s]/g, '');
        if (!raw) return null;
        const n = Number(raw);
        if (Number.isNaN(n)) throw new Error('Invalid number');
        return n;
      }

      // ---- Math ----
      case 'abs':
        return Math.abs(toNumber(this.evalExpr(args[0], scope)));
      case 'round': {
        const n = toNumber(this.evalExpr(args[0], scope));
        const d = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 0;
        const f = Math.pow(10, d);
        return Math.round(n * f) / f;
      }
      case 'roundup': {
        const n = toNumber(this.evalExpr(args[0], scope));
        const d = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 0;
        const f = Math.pow(10, d);
        return Math.ceil(n * f) / f;
      }
      case 'rounddown':
      case 'int': {
        const n = toNumber(this.evalExpr(args[0], scope));
        return Math.floor(n);
      }
      case 'mod':
        return toNumber(this.evalExpr(args[0], scope)) % toNumber(this.evalExpr(args[1], scope));

      // ---- Dates ----
      case 'now':
        return new Date();
      case 'today': {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
      }
      case 'date':
        return new Date(
          toNumber(this.evalExpr(args[0], scope)),
          toNumber(this.evalExpr(args[1], scope)) - 1,
          toNumber(this.evalExpr(args[2], scope))
        );
      case 'datetime':
        return new Date(
          toNumber(this.evalExpr(args[0], scope)),
          toNumber(this.evalExpr(args[1], scope)) - 1,
          toNumber(this.evalExpr(args[2], scope)),
          args[3] ? toNumber(this.evalExpr(args[3], scope)) : 0,
          args[4] ? toNumber(this.evalExpr(args[4], scope)) : 0,
          args[5] ? toNumber(this.evalExpr(args[5], scope)) : 0
        );
      case 'datevalue': {
        const v = this.evalExpr(args[0], scope);
        if (v instanceof Date) return v;
        const raw = toStringVal(v).trim();
        const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
        if (isoDay) return new Date(Number(isoDay[1]), Number(isoDay[2]) - 1, Number(isoDay[3]));
        const dt = new Date(raw);
        return Number.isNaN(dt.getTime()) ? null : dt;
      }
      case 'dateadd': {
        const base = this.evalExpr(args[0], scope);
        const d = base instanceof Date ? new Date(base.getTime()) : new Date(toStringVal(base));
        const delta = toNumber(this.evalExpr(args[1], scope));
        const unit = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : 'Days';
        if (unit === 'Days') d.setDate(d.getDate() + delta);
        else if (unit === 'Months') d.setMonth(d.getMonth() + delta);
        else if (unit === 'Years') d.setFullYear(d.getFullYear() + delta);
        else if (unit === 'Hours') d.setHours(d.getHours() + delta);
        return d;
      }
      case 'datediff': {
        const a = this.evalExpr(args[0], scope);
        const b = this.evalExpr(args[1], scope);
        const da = a instanceof Date ? a : new Date(toStringVal(a));
        const db = b instanceof Date ? b : new Date(toStringVal(b));
        const diffMs = db.getTime() - da.getTime();
        const unit = args[2] ? toStringVal(this.evalExpr(args[2], scope)) : 'Days';
        if (unit === 'Days') return Math.round(diffMs / 86400000);
        if (unit === 'Hours') return Math.round(diffMs / 3600000);
        if (unit === 'Minutes') return Math.round(diffMs / 60000);
        return Math.round(diffMs / 1000);
      }
      case 'year': {
        const d = this.evalExpr(args[0], scope);
        return (d instanceof Date ? d : new Date(toStringVal(d))).getFullYear();
      }
      case 'month': {
        const d = this.evalExpr(args[0], scope);
        return (d instanceof Date ? d : new Date(toStringVal(d))).getMonth() + 1;
      }
      case 'day': {
        const d = this.evalExpr(args[0], scope);
        return (d instanceof Date ? d : new Date(toStringVal(d))).getDate();
      }
      case 'weekday': {
        const v = this.evalExpr(args[0], scope);
        const d = v instanceof Date ? v : new Date(toStringVal(v));
        if (Number.isNaN(d.getTime())) return 1;
        const start = args[1] ? toNumber(this.evalExpr(args[1], scope)) : 1;
        const dow = d.getDay(); // 0=Sun..6=Sat
        if (start === 2) return dow === 0 ? 7 : dow;
        if (start === 11) return (dow + 6) % 7;
        if (start >= 12 && start <= 16) {
          const base = start - 10; // 12=Tue(2)..16=Sat(6)
          return ((dow - base + 7) % 7) + 1;
        }
        return dow + 1; // Sunday=1..Saturday=7
      }

      // ---- Colors ----
      case 'colorvalue': {
        const s = toStringVal(this.evalExpr(args[0], scope));
        const parsed = parseHexColor(s);
        if (parsed) {
          return parsed[3] < 1
            ? `rgba(${parsed[0]},${parsed[1]},${parsed[2]},${parsed[3].toFixed(3)})`
            : s;
        }
        return s || 'transparent';
      }
      case 'rgba': {
        const r = Math.round(toNumber(this.evalExpr(args[0], scope)));
        const g = Math.round(toNumber(this.evalExpr(args[1], scope)));
        const b = Math.round(toNumber(this.evalExpr(args[2], scope)));
        const a = args[3] ? toNumber(this.evalExpr(args[3], scope)) : 1;
        return `rgba(${r}, ${g}, ${b}, ${a})`;
      }
      case 'colorfade': {
        const c = toStringVal(this.evalExpr(args[0], scope));
        const delta = toNumber(this.evalExpr(args[1], scope));
        const p = parseHexColor(c);
        if (!p) return c;
        const adj = (ch: number) =>
          delta >= 0
            ? Math.round(ch + (255 - ch) * delta)
            : Math.round(ch * (1 + delta));
        return `rgba(${adj(p[0])},${adj(p[1])},${adj(p[2])},${p[3]})`;
      }

      // ---- App / User ----
      case 'user':
        return this.user;
      case 'param': {
        const key = toStringVal(this.evalExpr(args[0], scope));
        return this.params.get(key) ?? null;
      }

      // ---- Behavioral / State Mutations ----
      case 'set': {
        if (args.length < 2 || args[0].type !== 'ident') return null;
        const varName = args[0].name;
        const val = this.evalExpr(args[1], scope);
        this.vars.set(varName, val);
        this.invalidateCache();
        return val;
      }
      case 'updatecontext': {
        const rec = this.evalExpr(args[0], scope);
        if (rec && typeof rec === 'object') {
          for (const [k, v] of Object.entries(rec as Record<string, unknown>)) {
            this.vars.set(k, v);
          }
          this.invalidateCache();
        }
        return null;
      }
      case 'clearcollect': {
        if (args.length < 1 || args[0].type !== 'ident') return [];
        const colName = args[0].name;
        const rows: Record<string, unknown>[] = [];
        for (const a of args.slice(1)) {
          const v = this.evalExpr(a, scope);
          if (Array.isArray(v)) rows.push(...asTable(v).map((r) => ({ ...r })));
          else if (v && typeof v === 'object') rows.push({ ...(v as Record<string, unknown>) });
        }
        this.collections.set(colName, rows);
        this.invalidateCache();
        return rows;
      }
      case 'collect': {
        if (args.length < 2 || args[0].type !== 'ident') return [];
        const colName = args[0].name;
        const existing = this.collections.get(colName) ?? [];
        for (const a of args.slice(1)) {
          const v = this.evalExpr(a, scope);
          if (Array.isArray(v)) existing.push(...asTable(v).map((r) => ({ ...r })));
          else if (v && typeof v === 'object') existing.push({ ...(v as Record<string, unknown>) });
        }
        this.collections.set(colName, existing);
        this.invalidateCache();
        return existing;
      }
      case 'clear': {
        if (args[0]?.type === 'ident') {
          this.collections.set(args[0].name, []);
          this.invalidateCache();
        }
        return null;
      }
      case 'defaults':
        return { __isDefault: true };
      case 'patch': {
        if (args.length < 3 || args[0].type !== 'ident') return null;
        const dsName = args[0].name;
        const list = this.dataSources.get(dsName) ?? this.collections.get(dsName) ?? [];
        const baseRec = this.evalExpr(args[1], scope) as Record<string, unknown> | null;
        const updateRec = (this.evalExpr(args[2], scope) as Record<string, unknown>) ?? {};
        let saved: Record<string, unknown>;
        if (!baseRec || baseRec['__isDefault']) {
          saved = { ID: this.nextId++, Created: new Date(), Modified: new Date(), ...updateRec };
          list.push(saved);
        } else {
          const idx = list.findIndex((r) => r === baseRec || (r['ID'] !== undefined && r['ID'] === baseRec['ID']));
          saved = { ...baseRec, ...updateRec, Modified: new Date() };
          if (idx >= 0) list[idx] = saved;
          else list.push(saved);
        }
        if (this.dataSources.has(dsName)) this.dataSources.set(dsName, list);
        else this.collections.set(dsName, list);
        this.invalidateCache();
        return saved;
      }
      case 'remove': {
        if (args.length < 2 || args[0].type !== 'ident') return null;
        const dsName = args[0].name;
        const list = this.dataSources.get(dsName) ?? this.collections.get(dsName) ?? [];
        const target = this.evalExpr(args[1], scope);
        const targets = Array.isArray(target) ? target : [target];
        const targetIds = new Set(targets.map((t) => (t && typeof t === 'object' ? (t as Record<string, unknown>)['ID'] : t)));
        const kept = list.filter((r) => !targets.includes(r) && !targetIds.has(r['ID']));
        if (this.dataSources.has(dsName)) this.dataSources.set(dsName, kept);
        else this.collections.set(dsName, kept);
        this.invalidateCache();
        return null;
      }
      case 'removeif': {
        if (args.length < 2 || args[0].type !== 'ident') return null;
        const dsName = args[0].name;
        const list = this.dataSources.get(dsName) ?? this.collections.get(dsName) ?? [];
        const kept = list.filter((row) => !isTruthy(this.evalExpr(args[1], this.pushRowScope(scope, row))));
        if (this.dataSources.has(dsName)) this.dataSources.set(dsName, kept);
        else this.collections.set(dsName, kept);
        this.invalidateCache();
        return null;
      }
      case 'refresh':
        this.invalidateCache();
        return null;
      case 'reset': {
        if (args[0]?.type === 'ident') {
          this.controlInputValues.delete(args[0].name);
          this.invalidateCache();
        }
        return null;
      }
      case 'concurrent': {
        for (const a of args) {
          this.evalExpr(a, scope);
        }
        return null;
      }
      case 'select': {
        const ctrlName =
          args[0]?.type === 'ident'
            ? args[0].name
            : toStringVal((this.evalExpr(args[0], scope) as Record<string, unknown> | null)?.['__controlName']);
        if (ctrlName) {
          const ctrlNode = this.controlNodes.get(ctrlName);
          if (ctrlNode?.properties['OnSelect']) {
            this.evalFormula(ctrlNode.properties['OnSelect'], scope, `Select(${ctrlName})`);
            this.invalidateCache();
          }
        }
        return null;
      }
      case 'navigate': {
        const target = args[0]?.type === 'ident' ? args[0].name : toStringVal(this.evalExpr(args[0], scope));
        if (target) {
          this.navStack.push(this.activeScreen);
          this.activeScreen = target;
          this.invalidateCache();
          this.onNavigateCb?.(target);
        }
        return true;
      }
      case 'back': {
        const prev = this.navStack.pop();
        if (prev) {
          this.activeScreen = prev;
          this.invalidateCache();
          this.onNavigateCb?.(prev);
        } else {
          this.pushNotify('Back() — no previous screen in stack', 'info');
        }
        return true;
      }
      case 'notify': {
        const msg = toStringVal(this.evalExpr(args[0], scope));
        const kind = (args[1] ? toStringVal(this.evalExpr(args[1], scope)) : 'info') as NotifyEntry['type'];
        this.pushNotify(msg, kind || 'info');
        return null;
      }
      case 'launch': {
        const url = toStringVal(this.evalExpr(args[0], scope));
        this.pushNotify(`Launch(${url})`, 'info');
        return null;
      }
      default:
        return null;
    }
  }

  pushNotify(message: string, type: NotifyEntry['type'] = 'info') {
    this.notifications = [
      { id: this.notifySeq++, message, type },
      ...this.notifications.slice(0, 4),
    ];
  }

  dismissNotify(id: number) {
    this.notifications = this.notifications.filter((n) => n.id !== id);
    this.bumpVersion();
  }

  private evalTableArg(arg: Expr, scope: EvalScope): { rows: Record<string, unknown>[]; alias?: string } {
    if (arg.type === 'as') {
      const val = this.evalExpr(arg.expr, scope);
      return { rows: asTable(val), alias: arg.alias };
    }
    const val = this.evalExpr(arg, scope);
    return { rows: asTable(val) };
  }

  private pushRowScope(scope: EvalScope, row: Record<string, unknown>, alias?: string): EvalScope {
    const aliases = alias ? { ...(scope.aliases ?? {}), [alias]: row } : scope.aliases;
    return {
      ...scope,
      thisRecord: row,
      aliases,
    };
  }

  private extractColumnName(expr: Expr, scope: EvalScope): string {
    if (expr.type === 'ident') return expr.name;
    return toStringVal(this.evalExpr(expr, scope));
  }
}
