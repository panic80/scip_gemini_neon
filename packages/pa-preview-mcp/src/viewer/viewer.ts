// Standalone zero-dependency Power Apps .pa.yaml Canvas Studio Viewer
// Works in both live HTTP server mode (/api/project) and offline single-file HTML mode (window.__PA_BUNDLE__).

import { PaAppProject, PaControlNode, PaScreen } from '../types';
import { EvalScope, PowerFxRuntime, isTruthy, toNumber, toStringVal } from '../powerfx/runtime';
import { visiblePdfPages } from './pdf-pages';

const PT_TO_PX = 96 / 72;

interface ViewportPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

const VIEWPORTS: ViewportPreset[] = [
  { id: '1366x768', label: '1366 × 768 (Studio)', width: 1366, height: 768 },
  { id: '1440x900', label: '1440 × 900 (Desktop)', width: 1440, height: 900 },
  { id: '1280x720', label: '1280 × 720 (HD)', width: 1280, height: 720 },
  { id: '900x768', label: '900 × 768 (Tablet)', width: 900, height: 768 },
  { id: '390x844', label: '390 × 844 (Phone)', width: 390, height: 844 },
];

interface EmbeddedBundle {
  project: PaAppProject;
  fixtures: Record<string, Record<string, unknown>[]>;
  fixturesFile?: string | null;
  initialScreen?: string;
  initialVars?: Record<string, unknown>;
  initialWidth?: number;
  initialHeight?: number;
  standalone?: boolean;
}

declare global {
  interface Window {
    __PA_BUNDLE__?: EmbeddedBundle;
  }
}

function getControlKind(control: string): string {
  const c = control || '';
  if (c.startsWith('GroupContainer')) return 'GroupContainer';
  if (c.startsWith('HtmlViewer')) return 'HtmlViewer';
  if (c.startsWith('ModernLink@')) return 'Link';
  if (c.startsWith('Label')) return 'Label';
  if (c.startsWith('Classic/Button') || c.startsWith('Button')) return 'Button';
  if (c.startsWith('Gallery')) return 'Gallery';
  if (c.startsWith('Classic/TextInput') || c.startsWith('ModernTextInput')) return 'TextInput';
  if (c.startsWith('ModernDropdown') || c.startsWith('Classic/DropDown')) return 'Dropdown';
  if (c.startsWith('Image')) return 'Image';
  if (c.startsWith('Rectangle')) return 'Rectangle';
  if (c.startsWith('Classic/CheckBox')) return 'CheckBox';
  if (c.startsWith('Classic/DatePicker')) return 'DatePicker';
  if (c.startsWith('Classic/Slider')) return 'Slider';
  if (c.startsWith('PDFViewer')) return 'PDFViewer';
  if (c.startsWith('ModernAttachments')) return 'Attachments';
  if (c.startsWith('Timer')) return 'Timer';
  return 'Other';
}

class StudioPreviewer {
  readonly runtime = new PowerFxRuntime();
  project: PaAppProject | null = null;
  fixtures: Record<string, Record<string, unknown>[]> = {};
  fixturesFile: string | null = null;
  activeScreenName = '';
  viewportId = '1366x768';
  zoomMode = 'fit';
  computedScale = 1;
  inspectMode = false;
  inspectorOpen = false;
  inspTab: 'state' | 'control' | 'diag' = 'state';
  selectedNode: PaControlNode | null = null;
  standalone = false;

  private readonly embeddedPdfUrls = new Map<string, string>();
  private activeObservers: ResizeObserver[] = [];
  private renderScheduled = false;
  private rootEl: HTMLElement;

  constructor(rootEl: HTMLElement) {
    this.rootEl = rootEl;
    this.runtime.setCallbacks({
      onNavigate: (target) => {
        if (this.project?.screens.some((s) => s.name === target)) {
          this.activeScreenName = target;
          this.runScreenOnVisible();
        } else {
          this.runtime.pushNotify(`Navigate(${target}) — screen not in loaded project`, 'warning');
        }
        this.scheduleRender();
      },
      onStateChange: () => {
        this.scheduleRender();
      },
    });
    window.addEventListener('resize', () => this.updateScaleOnly());
  }

  async boot() {
    this.renderShell();
    if (window.__PA_BUNDLE__) {
      const b = window.__PA_BUNDLE__;
      this.standalone = Boolean(b.standalone);
      this.project = b.project;
      this.fixtures = b.fixtures || {};
      this.fixturesFile = b.fixturesFile ?? null;
      if (b.initialWidth && b.initialHeight) {
        this.runtime.appWidth = b.initialWidth;
        this.runtime.appHeight = b.initialHeight;
        const match = VIEWPORTS.find((v) => v.width === b.initialWidth && v.height === b.initialHeight);
        if (match) this.viewportId = match.id;
      }
      this.initRuntime(false, b.initialScreen, b.initialVars);
      return;
    }
    await this.loadFromServer(false);
  }

  async loadFromServer(preserveScreen: boolean) {
    const reloadBtn = document.getElementById('btnReload') as HTMLButtonElement | null;
    if (reloadBtn) {
      reloadBtn.disabled = true;
      reloadBtn.textContent = 'Loading…';
    }
    try {
      const res = await fetch('/api/project', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      const data = (await res.json()) as {
        project: PaAppProject;
        fixtures: Record<string, Record<string, unknown>[]>;
        fixturesFile: string | null;
        initialScreen?: string;
      };
      this.project = data.project;
      this.fixtures = data.fixtures || {};
      this.fixturesFile = data.fixturesFile ?? null;
      const urlScreen = new URLSearchParams(window.location.search).get('screen') || data.initialScreen;
      this.initRuntime(preserveScreen, urlScreen || undefined);
    } catch (err) {
      const canvas = document.getElementById('canvasArea');
      if (canvas) {
        canvas.innerHTML = `<div class="error-card"><div class="error-title">Failed to load Power Apps YAML</div><pre>${this.esc(String(err))}</pre></div>`;
      }
    } finally {
      if (reloadBtn) {
        reloadBtn.disabled = false;
        reloadBtn.textContent = 'Reload YAML';
      }
    }
  }

  private initRuntime(
    preserveScreen: boolean,
    preferredScreen?: string,
    initialVars?: Record<string, unknown>
  ) {
    if (!this.project) return;
    this.runtime.clearDiagnostics();
    this.runtime.controls.clear();
    this.runtime.controlInputValues.clear();
    this.runtime.vars.clear();
    this.runtime.collections.clear();
    this.runtime.notifications = [];

    this.runtime.loadScreens(this.project.screens);
    this.runtime.loadDataSources(this.fixtures);
    this.runtime.loadAppFormulas(this.project.app.formulas);
    this.runtime.runOnStart(this.project.app.onStart);

    if (initialVars) {
      for (const [k, v] of Object.entries(initialVars)) {
        this.runtime.vars.set(k, v);
      }
      this.runtime.invalidateCache();
    }

    if (preferredScreen && this.project.screens.some((s) => s.name === preferredScreen)) {
      this.activeScreenName = preferredScreen;
    } else if (!preserveScreen || !this.project.screens.some((s) => s.name === this.activeScreenName)) {
      const start = this.runtime.evalFormula(this.project.app.startScreen, {}, 'App.StartScreen') as
        | { Name?: string }
        | string
        | null;
      const startName = typeof start === 'string' ? start : start?.Name;
      if (startName && this.project.screens.some((s) => s.name === startName)) {
        this.activeScreenName = startName;
      } else {
        this.activeScreenName = this.project.screens[0]?.name ?? '';
      }
    }

    this.runtime.activeScreen = this.activeScreenName;
    this.runScreenOnVisible();
    this.syncToolbar();
    this.renderCanvas();
    this.renderInspector();
  }

  private runScreenOnVisible() {
    const scr = this.currentScreen;
    if (scr?.properties['OnVisible']) {
      this.runtime.evalAction(scr.properties['OnVisible'], {}, `${scr.name}.OnVisible`);
    }
  }

  get currentScreen(): PaScreen | null {
    return this.project?.screens.find((s) => s.name === this.activeScreenName) ?? null;
  }

  private scheduleRender() {
    if (this.renderScheduled) return;
    this.renderScheduled = true;
    requestAnimationFrame(() => {
      this.renderScheduled = false;
      this.syncToolbar();
      this.renderCanvas();
      this.renderInspector();
    });
  }

  private renderShell() {
    this.rootEl.innerHTML = `
      <div class="studio-root">
        <header class="studio-bar">
          <div class="bar-left">
            <div class="studio-badge">PA.YAML</div>
            <div class="studio-title">
              <span class="title-main">Power Apps Previewer</span>
              <span class="title-sub" id="screenCount"></span>
            </div>
            <select class="studio-select" id="selScreen" aria-label="Active screen"></select>
            <select class="studio-select" id="selViewport" aria-label="Viewport size">
              ${VIEWPORTS.map((v) => `<option value="${v.id}">${v.label}</option>`).join('')}
            </select>
            <select class="studio-select compact" id="selZoom" aria-label="Zoom">
              <option value="fit">Fit</option>
              <option value="1">100%</option>
              <option value="0.75">75%</option>
              <option value="0.5">50%</option>
            </select>
          </div>
          <div class="bar-right">
            <button type="button" class="studio-btn" id="btnInspect">Inspect</button>
            <button type="button" class="studio-btn" id="btnReset">Reset State</button>
            <button type="button" class="studio-btn primary" id="btnReload">Reload YAML</button>
            <button type="button" class="studio-btn" id="btnInspector">Inspector</button>
          </div>
        </header>
        <div class="pa-notify-stack" id="notifications" role="status" aria-atomic="false"></div>
        <div class="studio-body">
          <main class="canvas-area" id="canvasArea" tabindex="-1">
            <div class="loading-card">Loading Power Apps .pa.yaml project…</div>
          </main>
          <aside class="inspector" id="inspector" style="display:none"></aside>
        </div>
      </div>`;

    document.getElementById('selScreen')?.addEventListener('change', (e) => {
      this.activeScreenName = (e.target as HTMLSelectElement).value;
      this.runtime.activeScreen = this.activeScreenName;
      this.selectedNode = null;
      this.runScreenOnVisible();
      this.scheduleRender();
    });

    document.getElementById('selViewport')?.addEventListener('change', (e) => {
      this.viewportId = (e.target as HTMLSelectElement).value;
      const vp = VIEWPORTS.find((v) => v.id === this.viewportId) ?? VIEWPORTS[0];
      this.runtime.appWidth = vp.width;
      this.runtime.appHeight = vp.height;
      this.runtime.bumpVersion();
    });

    document.getElementById('selZoom')?.addEventListener('change', (e) => {
      this.zoomMode = (e.target as HTMLSelectElement).value;
      this.updateScaleOnly();
    });

    document.getElementById('btnInspect')?.addEventListener('click', () => {
      this.inspectMode = !this.inspectMode;
      if (this.inspectMode) {
        this.inspectorOpen = true;
        this.inspTab = 'control';
      }
      this.syncToolbar();
      this.renderCanvas();
      this.renderInspector();
    });

    document.getElementById('btnReset')?.addEventListener('click', () => {
      this.initRuntime(true);
      this.runtime.pushNotify('State and fixtures reset.', 'info');
      this.scheduleRender();
    });

    document.getElementById('btnReload')?.addEventListener('click', () => {
      if (this.standalone) {
        this.initRuntime(true);
      } else {
        void this.loadFromServer(true);
      }
    });

    document.getElementById('btnInspector')?.addEventListener('click', () => {
      this.inspectorOpen = !this.inspectorOpen;
      this.syncToolbar();
      this.renderInspector();
      this.updateScaleOnly();
    });
  }

  private syncToolbar() {
    const countEl = document.getElementById('screenCount');
    if (countEl && this.project) {
      countEl.textContent = `${this.project.screens.length} screens`;
    }

    const selScreen = document.getElementById('selScreen') as HTMLSelectElement | null;
    if (selScreen && this.project) {
      const appScreens = this.project.screens.filter((s) => s.group === 'app');
      const expScreens = this.project.screens.filter((s) => s.group === 'experiment');
      let html = '';
      if (appScreens.length > 0) {
        html += `<optgroup label="App Screens">${appScreens
          .map((s) => `<option value="${this.esc(s.name)}">${this.esc(s.name)}</option>`)
          .join('')}</optgroup>`;
      }
      if (expScreens.length > 0) {
        html += `<optgroup label="Additional / Experiments">${expScreens
          .map((s) => `<option value="${this.esc(s.name)}">${this.esc(s.name)}</option>`)
          .join('')}</optgroup>`;
      }
      if (selScreen.innerHTML !== html) selScreen.innerHTML = html;
      selScreen.value = this.activeScreenName;
    }

    const selVp = document.getElementById('selViewport') as HTMLSelectElement | null;
    if (selVp) selVp.value = this.viewportId;

    const btnInspect = document.getElementById('btnInspect');
    btnInspect?.classList.toggle('active', this.inspectMode);

    const btnInspector = document.getElementById('btnInspector');
    btnInspector?.classList.toggle('active', this.inspectorOpen);

    const btnReload = document.getElementById('btnReload') as HTMLButtonElement | null;
    if (btnReload && this.standalone) btnReload.style.display = 'none';

    const inspEl = document.getElementById('inspector');
    if (inspEl) inspEl.style.display = this.inspectorOpen ? 'flex' : 'none';
  }

  private computeScale(): number {
    if (this.zoomMode !== 'fit') return Number(this.zoomMode) || 1;
    const area = document.getElementById('canvasArea');
    if (!area) return 1;
    const availW = Math.max(320, area.clientWidth - 40);
    const availH = Math.max(320, area.clientHeight - 40);
    const scale = Math.min(availW / this.runtime.appWidth, availH / this.runtime.appHeight);
    return Math.min(1, Math.max(0.35, scale));
  }

  private updateScaleOnly() {
    this.computedScale = this.computeScale();
    const wrap = document.querySelector('.canvas-scale-wrapper') as HTMLElement | null;
    const frame = document.querySelector('.pa-canvas-frame') as HTMLElement | null;
    if (wrap && frame) {
      wrap.style.width = `${this.runtime.appWidth * this.computedScale}px`;
      wrap.style.height = `${this.runtime.appHeight * this.computedScale}px`;
      frame.style.transform = `scale(${this.computedScale})`;
    }
    const fitOpt = document.querySelector('#selZoom option[value="fit"]');
    if (fitOpt) fitOpt.textContent = `Fit (${Math.round(this.computedScale * 100)}%)`;
  }

  private cleanupObservers() {
    for (const obs of this.activeObservers) obs.disconnect();
    this.activeObservers = [];
  }

  private renderNotifications(area: HTMLElement) {
    const stack = document.getElementById('notifications');
    if (!stack) return;
    // Reuse existing notices so typing in the canvas does not replay announcements.
    const notices = this.runtime.notifications;
    for (const banner of Array.from(stack.children)) {
      if (!notices.some(n => 'notice-' + n.id === banner.id)) banner.remove();
    }
    for (const n of [...notices].reverse()) {
      if (document.getElementById('notice-' + n.id)) continue;
      const banner = document.createElement('div');
      banner.id = 'notice-' + n.id;
      banner.className = 'pa-notify-banner';
      banner.dataset['kind'] = n.type;
      const msg = document.createElement('span');
      msg.id = 'notice-text-' + n.id;
      msg.textContent = n.message;
      const close = document.createElement('button');
      close.type = 'button';
      close.setAttribute('aria-label', 'Dismiss notification');
      close.setAttribute('aria-describedby', msg.id);
      close.textContent = '×';
      close.addEventListener('click', () => {
        const sibling = banner.nextElementSibling ?? banner.previousElementSibling;
        (sibling?.querySelector('button') ?? area).focus();
        this.runtime.dismissNotify(n.id);
      });
      banner.append(msg, close);
      stack.prepend(banner);
      stack.scrollTop = 0;
    }
  }

  private renderCanvas() {
    this.cleanupObservers();
    const area = document.getElementById('canvasArea');
    const scr = this.currentScreen;
    if (!area || !scr) return;
    // Reserve space before fitting the preview. Alerts must not cover app navigation.
    this.renderNotifications(area);

    // Save focus & scroll state across re-renders
    const activeEl = document.activeElement as HTMLElement | null;
    const activeName = activeEl?.getAttribute?.('data-pa-name') ?? null;
    const selStart = (activeEl as HTMLInputElement | null)?.selectionStart ?? null;
    const selEnd = (activeEl as HTMLInputElement | null)?.selectionEnd ?? null;
    const scrollPositions = new Map<string, { top: number; left: number }>();
    area.querySelectorAll('[data-pa-name]').forEach((el) => {
      if (el.scrollTop > 0 || el.scrollLeft > 0) {
        scrollPositions.set(el.getAttribute('data-pa-name')!, {
          top: el.scrollTop,
          left: el.scrollLeft,
        });
      }
    });

    this.computedScale = this.computeScale();
    const fitOpt = document.querySelector('#selZoom option[value="fit"]');
    if (fitOpt) fitOpt.textContent = `Fit (${Math.round(this.computedScale * 100)}%)`;

    const fill = scr.properties['Fill']
      ? toStringVal(this.runtime.evalFormula(scr.properties['Fill'], {}, `${scr.name}.Fill`)) || '#F3F5F8'
      : '#F3F5F8';

    const wrap = document.createElement('div');
    wrap.className = 'canvas-scale-wrapper';
    wrap.style.width = `${this.runtime.appWidth * this.computedScale}px`;
    wrap.style.height = `${this.runtime.appHeight * this.computedScale}px`;

    const frame = document.createElement('div');
    frame.className = 'pa-canvas-frame';
    frame.style.width = `${this.runtime.appWidth}px`;
    frame.style.height = `${this.runtime.appHeight}px`;
    frame.style.backgroundColor = fill;
    frame.style.transform = `scale(${this.computedScale})`;

    const screenParent = { Width: this.runtime.appWidth, Height: this.runtime.appHeight };
    for (const child of scr.children) {
      const el = this.buildControl(child, 'manual', 'column', screenParent, undefined);
      if (el) frame.appendChild(el);
    }

    wrap.appendChild(frame);
    area.innerHTML = '';
    area.appendChild(wrap);

    // Restore scroll positions
    scrollPositions.forEach((pos, name) => {
      const target = area.querySelector(`[data-pa-name="${CSS.escape(name)}"]`);
      if (target) {
        target.scrollTop = pos.top;
        target.scrollLeft = pos.left;
      }
    });

    // Restore focus for TextInput typing
    if (activeName) {
      const target = area.querySelector(`[data-pa-name="${CSS.escape(activeName)}"]`) as
        | HTMLInputElement
        | HTMLTextAreaElement
        | null;
      if (target && typeof target.focus === 'function') {
        target.focus();
        if (selStart !== null && typeof target.setSelectionRange === 'function') {
          try {
            target.setSelectionRange(selStart, selEnd ?? selStart);
          } catch {
            // ignore non-selectable inputs
          }
        }
      }
    }
  }

  private buildControl(
    node: PaControlNode,
    parentLayout: 'auto' | 'manual',
    parentDirection: 'row' | 'column',
    parentSize: { Width: number; Height: number; TemplateWidth?: number; TemplateHeight?: number },
    thisItem?: Record<string, unknown>
  ): HTMLElement | null {
    const selfGuard = new Set<string>();
    const makeScope = (): EvalScope => ({
      thisItem,
      thisRecord: thisItem,
      parent: parentSize,
      self: {
        name: node.name,
        properties: node.properties,
        metrics: this.runtime.controls.get(node.name),
        getProp: (prop: string) => {
          if (selfGuard.has(prop)) return '';
          selfGuard.add(prop);
          try {
            return evalProp(prop, '');
          } finally {
            selfGuard.delete(prop);
          }
        },
      },
    });

    const evalProp = (prop: string, fallback: unknown = null): unknown => {
      const raw = node.properties[prop];
      if (raw === undefined) return fallback;
      const v = this.runtime.evalFormula(raw, makeScope(), `${node.name}.${prop}`);
      return v === undefined || v === null ? fallback : v;
    };

    const evalNum = (prop: string): number | null => {
      const raw = node.properties[prop];
      if (raw === undefined) return null;
      const v = this.runtime.evalFormula(raw, makeScope(), `${node.name}.${prop}`);
      if (v === null || v === undefined || v === '') return null;
      return toNumber(v);
    };

    const visible = node.properties['Visible'] === undefined ? true : isTruthy(evalProp('Visible', true));
    if (!visible) {
      this.runtime.updateControlMetrics(node.name, { visible: false }, true);
      return null;
    }

    const kind = getControlKind(node.control);
    if (kind === 'Timer') return null;

    const isAutoH = isTruthy(evalProp('AutoHeight', false));
    const isDisabled = toStringVal(evalProp('DisplayMode', 'Edit')) === 'Disabled';

    const w = evalNum('Width');
    const h = evalNum('Height');
    const previousGallery = kind === 'Gallery' ? this.runtime.controls.get(node.name) : undefined;
    const patch: Record<string, unknown> = { visible: true };
    if (w !== null && w > 0) patch['width'] = w;
    if (h !== null && h > 0 && !isAutoH) patch['height'] = h;
    this.runtime.updateControlMetrics(node.name, patch, true);

    const applyBaseBox = (el: HTMLElement) => {
      el.classList.add('pa-ctrl');
      el.setAttribute('data-pa-name', node.name);
      el.setAttribute('data-pa-control', node.control);
      if (this.inspectMode) {
        el.classList.add('pa-inspectable');
        if (this.selectedNode?.name === node.name) el.classList.add('pa-selected-inspect');
      }

      const st = el.style;
      if (parentLayout === 'manual') {
        st.position = 'absolute';
        const x = evalNum('X') ?? 0;
        const y = evalNum('Y') ?? 0;
        // Other controls use these coordinates in formulas such as panel.X + panel.Width.
        this.runtime.updateControlMetrics(node.name, { x, y }, true);
        st.left = `${x}px`;
        st.top = `${y}px`;
        if (w !== null) st.width = `${w}px`;
        if (h !== null && !isAutoH) st.height = `${h}px`;
      } else {
        const fillPortions = evalNum('FillPortions');
        const alignIn = toStringVal(evalProp('AlignInContainer', ''));
        const minW = evalNum('LayoutMinWidth');
        const minH = evalNum('LayoutMinHeight');
        if (minW !== null) st.minWidth = `${minW}px`;
        if (minH !== null) st.minHeight = `${minH}px`;
        if (alignIn && alignIn !== 'auto') st.alignSelf = alignIn;

        if (parentDirection === 'row') {
          if (fillPortions !== null && fillPortions > 0) st.flex = `${fillPortions} 1 0%`;
          else if (w !== null) {
            st.flex = `0 0 ${w}px`;
            st.width = `${w}px`;
          } else if (fillPortions === null) st.flex = '1 1 0%';
          else st.flex = '0 0 auto';
          if (h !== null && !isAutoH) st.height = `${h}px`;
        } else {
          if (fillPortions !== null && fillPortions > 0) st.flex = `${fillPortions} 1 0%`;
          else if (isAutoH) {
            st.flex = '0 0 auto';
            st.height = 'auto';
          } else if (h !== null) {
            st.flex = `0 0 ${h}px`;
            st.height = `${h}px`;
          } else if (fillPortions === null && (kind === 'GroupContainer' || kind === 'Gallery')) {
            st.flex = '1 1 0%';
          } else {
            st.flex = '0 0 auto';
          }
          if (w !== null) st.width = `${w}px`;
        }
      }

      const pt = evalNum('PaddingTop');
      const pr = evalNum('PaddingRight');
      const pb = evalNum('PaddingBottom');
      const pl = evalNum('PaddingLeft');
      if (pt !== null) st.paddingTop = `${pt}px`;
      if (pr !== null) st.paddingRight = `${pr}px`;
      if (pb !== null) st.paddingBottom = `${pb}px`;
      if (pl !== null) st.paddingLeft = `${pl}px`;

      const bt = evalNum('BorderThickness');
      const bc = toStringVal(evalProp('BorderColor', ''));
      const bs = toStringVal(evalProp('BorderStyle', 'solid'));
      if (bt !== null && bt > 0) st.border = `${bt}px ${bs || 'solid'} ${bc || 'transparent'}`;
      else if (bt === 0) st.border = 'none';

      const rtl = evalNum('RadiusTopLeft');
      const rtr = evalNum('RadiusTopRight');
      const rbr = evalNum('RadiusBottomRight');
      const rbl = evalNum('RadiusBottomLeft');
      if (rtl !== null || rtr !== null || rbr !== null || rbl !== null) {
        st.borderRadius = `${rtl ?? 0}px ${rtr ?? 0}px ${rbr ?? 0}px ${rbl ?? 0}px`;
      }

      const shadow = toStringVal(evalProp('DropShadow', ''));
      if (shadow && shadow !== 'none') st.boxShadow = shadow;

      const fill = toStringVal(evalProp('Fill', ''));
      if (fill) st.backgroundColor = fill;

      if (typeof ResizeObserver !== 'undefined') {
        const obs = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const rect = entry.target.getBoundingClientRect();
            const unscaledW = Math.round(rect.width / (this.computedScale || 1));
            const unscaledH = Math.round(rect.height / (this.computedScale || 1));
            if (unscaledW > 0 || unscaledH > 0) {
              const prev = this.runtime.controls.get(node.name);
              const prevW = prev?.width ?? 0;
              const prevH = prev?.height ?? 0;
              const hDiff = Math.abs(prevH - unscaledH);
              const wDiff = Math.abs(prevW - unscaledW);
              const needsLayoutPass =
                (isAutoH && hDiff > 1) ||
                ((kind === 'GroupContainer' || kind === 'Gallery') && (wDiff > 2 || (prevW === 0 && unscaledW > 0)));
              if (needsLayoutPass || wDiff > 2 || hDiff > 2) {
                this.runtime.updateControlMetrics(
                  node.name,
                  { width: unscaledW, height: unscaledH, visible: true },
                  !needsLayoutPass
                );
              }
            }
          }
        });
        obs.observe(el);
        this.activeObservers.push(obs);
      }
    };

    const bindInspect = (el: HTMLElement) => {
      if (!this.inspectMode) return;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.selectedNode = node;
        this.inspectorOpen = true;
        this.inspTab = 'control';
        this.syncToolbar();
        this.renderCanvas();
        this.renderInspector();
      });
    };

    // ---- Control-specific DOM ----
    if (kind === 'GroupContainer') {
      const el = document.createElement('div');
      el.className = 'pa-container';
      applyBaseBox(el);
      const isAuto = node.variant === 'AutoLayout' || toStringVal(evalProp('LayoutMode', '')) === 'auto';
      const dir = toStringVal(evalProp('LayoutDirection', 'column')) === 'row' ? 'row' : 'column';
      if (isAuto) {
        el.style.display = 'flex';
        el.style.flexDirection = dir;
        const gap = evalNum('LayoutGap');
        if (gap !== null) el.style.gap = `${gap}px`;
        el.style.alignItems = toStringVal(evalProp('LayoutAlignItems', 'flex-start'));
        el.style.justifyContent = toStringVal(evalProp('LayoutJustifyContent', 'flex-start'));
        if (isTruthy(evalProp('LayoutWrap', false))) el.style.flexWrap = 'wrap';
        el.style.overflowX = toStringVal(evalProp('LayoutOverflowX', 'hidden')) || 'hidden';
        el.style.overflowY = toStringVal(evalProp('LayoutOverflowY', 'hidden')) || 'hidden';
      } else {
        el.style.position = parentLayout === 'manual' ? 'absolute' : 'relative';
        el.style.overflow = 'hidden';
      }
      bindInspect(el);

      const measured = this.runtime.controls.get(node.name);
      const padX = (evalNum('PaddingLeft') ?? 0) + (evalNum('PaddingRight') ?? 0);
      const padY = (evalNum('PaddingTop') ?? 0) + (evalNum('PaddingBottom') ?? 0);
      const childParent = {
        Width: Math.max(0, (w || measured?.width || parentSize.Width) - padX),
        Height: Math.max(0, (h || measured?.height || parentSize.Height) - padY),
      };
      for (const child of node.children) {
        const cel = this.buildControl(child, isAuto ? 'auto' : 'manual', dir, childParent, thisItem);
        if (cel) el.appendChild(cel);
      }
      return el;
    }

    if (kind === 'HtmlViewer') {
      const el = document.createElement('div');
      el.className = 'pa-htmlviewer';
      applyBaseBox(el);
      el.style.overflow = isAutoH ? 'visible' : 'auto';
      if (isAutoH) el.style.height = 'auto';
      el.innerHTML = toStringVal(evalProp('HtmlText', ''));
      if (this.inspectMode) {
        bindInspect(el);
      } else if (node.properties['OnSelect']) {
        el.addEventListener('click', () => {
          this.runtime.evalAction(node.properties['OnSelect'], makeScope(), `${node.name}.OnSelect`);
        });
      }
      return el;
    }

    if (kind === 'Link') {
      const link = document.createElement('a');
      link.className = 'pa-link';
      applyBaseBox(link);
      link.textContent = toStringVal(evalProp('Text', ''));
      const label = toStringVal(evalProp('AccessibleLabel', ''));
      if (label) link.setAttribute('aria-label', label);
      link.style.fontSize = (evalNum('Size') ?? 14) + 'px';
      link.style.fontWeight = String(evalProp('FontWeight', 400));
      if (!isTruthy(evalProp('Wrap', true))) link.style.whiteSpace = 'nowrap';

      const href = this.resolveLink(toStringVal(evalProp('URL', '')));
      if (this.inspectMode) {
        bindInspect(link);
      } else if (href && !isDisabled) {
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else {
        link.setAttribute('role', 'link');
        link.setAttribute('aria-disabled', 'true');
      }
      return link;
    }

    if (kind === 'Label') {
      const el = document.createElement('div');
      el.className = 'pa-label';
      applyBaseBox(el);
      const sizePt = evalNum('Size') ?? 10.5;
      const align = toStringVal(evalProp('Align', 'left'));
      el.style.color = toStringVal(evalProp('Color', '#14253B'));
      el.style.fontSize = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
      el.style.fontWeight = String(evalProp('FontWeight', 400));
      const font = toStringVal(evalProp('Font', ''));
      if (font) el.style.fontFamily = font;
      el.style.justifyContent = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
      el.style.textAlign = align;
      el.style.alignItems = toStringVal(evalProp('VerticalAlign', 'center'));
      el.textContent = toStringVal(evalProp('Text', ''));
      if (this.inspectMode) bindInspect(el);
      else if (node.properties['OnSelect']) {
        el.style.cursor = 'pointer';
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.runtime.evalAction(node.properties['OnSelect'], makeScope(), `${node.name}.OnSelect`);
        });
      }
      return el;
    }

    // A classic hamburger icon is the only drawer opener in compact layouts.
    // Render it as a real button so preview users can navigate by keyboard too.
    const menuIcon = node.control.startsWith('Classic/Icon') && node.properties['Icon']?.trim() === '=Icon.Hamburger';
    if (kind === 'Button' || menuIcon) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pa-button';
      el.disabled = isDisabled && !this.inspectMode;
      el.title = toStringVal(evalProp('Tooltip', ''));
      applyBaseBox(el);

      const sizePt = evalNum('Size') ?? (menuIcon ? 15 : 10.5);
      const align = toStringVal(evalProp('Align', 'center'));
      const baseBg = isDisabled ? toStringVal(evalProp('DisabledFill', '#C9D1DC')) : toStringVal(evalProp('Fill', menuIcon ? 'transparent' : '#14253B'));
      const baseFg = isDisabled ? toStringVal(evalProp('DisabledColor', '#FFFFFF')) : toStringVal(evalProp('Color', menuIcon ? '#14253B' : '#FFFFFF'));
      const hoverBg = toStringVal(evalProp('HoverFill', baseBg));
      const hoverFg = toStringVal(evalProp('HoverColor', baseFg));
      const pressBg = toStringVal(evalProp('PressedFill', baseBg));
      const pressFg = toStringVal(evalProp('PressedColor', baseFg));

      el.style.backgroundColor = baseBg;
      el.style.color = baseFg;
      el.style.fontSize = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
      el.style.fontWeight = String(evalProp('FontWeight', 600));
      const font = toStringVal(evalProp('Font', ''));
      if (font) el.style.fontFamily = font;
      el.style.justifyContent = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
      if (!el.style.height) el.style.height = '40px';
      if (!el.style.paddingLeft && align === 'center') {
        el.style.paddingLeft = '12px';
        el.style.paddingRight = '12px';
      }
      el.textContent = menuIcon ? '☰' : toStringVal(evalProp('Text', ''));
      const label = toStringVal(evalProp('AccessibleLabel', menuIcon ? el.title || 'Menu' : ''));
      if (label) el.setAttribute('aria-label', label);
      if (menuIcon && !el.style.border) el.style.border = 'none';

      if (!isDisabled) {
        el.addEventListener('mouseenter', () => {
          el.style.backgroundColor = hoverBg;
          el.style.color = hoverFg;
        });
        el.addEventListener('mouseleave', () => {
          el.style.backgroundColor = baseBg;
          el.style.color = baseFg;
        });
        el.addEventListener('mousedown', () => {
          el.style.backgroundColor = pressBg;
          el.style.color = pressFg;
        });
        el.addEventListener('mouseup', () => {
          el.style.backgroundColor = hoverBg;
          el.style.color = hoverFg;
        });
      }

      if (this.inspectMode) {
        bindInspect(el);
      } else if (!isDisabled && node.properties['OnSelect']) {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.runtime.evalAction(node.properties['OnSelect'], makeScope(), `${node.name}.OnSelect`);
        });
      }
      return el;
    }

    if (kind === 'Gallery') {
      const el = document.createElement('div');
      el.className = 'pa-gallery';
      applyBaseBox(el);
      const isHoriz = node.variant === 'Horizontal';
      const isVarH = node.variant === 'VariableHeight';
      const wrapCount = evalNum('WrapCount') ?? 1;
      const tplSize = evalNum('TemplateSize') ?? 64;
      const tplPad = evalNum('TemplatePadding') ?? 0;
      const showScroll = isTruthy(evalProp('ShowScrollbar', true));

      if (wrapCount > 1) {
        el.style.display = 'grid';
        el.style.gridTemplateColumns = `repeat(${wrapCount}, minmax(0, 1fr))`;
        // Power Apps keeps every wrapped row at TemplateSize; it never stretches rows to fill the gallery.
        el.style.gridAutoRows = `${tplSize}px`;
        el.style.alignContent = 'start';
        if (tplPad > 0) el.style.gap = `${tplPad}px`;
      } else {
        el.style.display = 'flex';
        el.style.flexDirection = isHoriz ? 'row' : 'column';
      }
      el.style.overflowY = showScroll && !isHoriz ? 'auto' : 'hidden';
      el.style.overflowX = showScroll && isHoriz ? 'auto' : 'hidden';

      const rawItems = evalProp('Items', []);
      const items: Record<string, unknown>[] = Array.isArray(rawItems)
        ? rawItems.map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : { Value: x }))
        : [];
      this.runtime.updateControlMetrics(node.name, { allItems: items }, true);
      // Self.AllItems becomes current here, after the enclosing layout has
      // already measured the gallery. Let dependent heights settle on change.
      if (isVarH && !thisItem && h !== null && (
        previousGallery?.allItems?.length !== items.length ||
        (h > 0 && Math.abs((previousGallery?.height ?? 0) - h) > 1)
      )) this.scheduleRender();

      const measured = this.runtime.controls.get(node.name);
      const gw = w || measured?.width || parentSize.Width;
      const gh = h || measured?.height || parentSize.Height;
      const tplParent = {
        Width: gw,
        Height: gh,
        TemplateWidth: isHoriz ? tplSize : Math.floor(gw / Math.max(1, wrapCount)),
        TemplateHeight: isHoriz ? gh : tplSize,
      };

      for (const item of items) {
        const rowEl = document.createElement('div');
        rowEl.className = 'pa-gallery-item';
        if (isHoriz) {
          rowEl.style.width = `${tplSize}px`;
          rowEl.style.height = '100%';
        } else {
          rowEl.style.width = '100%';
          if (isVarH) {
            rowEl.style.height = 'auto';
            rowEl.style.minHeight = `${tplSize}px`;
          } else {
            rowEl.style.height = `${tplSize}px`;
          }
        }
        if (tplPad > 0) rowEl.style.padding = `${tplPad}px`;

        // Absolute children don't contribute to CSS auto height. The template
        // is the minimum: each expanded row ends below its last visible control.
        let itemHeight = tplSize;
        for (const child of node.children) {
          const cel = this.buildControl(child, 'manual', 'column', tplParent, item);
          if (!cel) continue;
          rowEl.appendChild(cel);
          if (isVarH) {
            const bottom = parseFloat(cel.style.top) + parseFloat(cel.style.height);
            if (Number.isFinite(bottom)) itemHeight = Math.max(itemHeight, bottom);
          }
        }
        if (isVarH) rowEl.style.minHeight = `${itemHeight}px`;
        el.appendChild(rowEl);
      }

      bindInspect(el);
      return el;
    }

    if (kind === 'TextInput') {
      const mode = toStringVal(evalProp('Mode', 'SingleLine'));
      const isMulti = mode === 'MultiLine';
      const el = document.createElement(isMulti ? 'textarea' : 'input') as HTMLInputElement | HTMLTextAreaElement;
      el.className = isMulti ? 'pa-input pa-textarea' : 'pa-input';
      if (!isMulti && el instanceof HTMLInputElement) {
        el.type = mode === 'Password' ? 'password' : 'text';
      }
      el.disabled = isDisabled && !this.inspectMode;
      el.placeholder = toStringVal(evalProp('HintText', evalProp('Placeholder', '')));
      const curText = this.runtime.controlInputValues.has(node.name)
        ? toStringVal(this.runtime.controlInputValues.get(node.name))
        : toStringVal(evalProp('Default', evalProp('Value', '')));
      el.value = curText;
      this.runtime.updateControlMetrics(node.name, { text: curText }, true);

      applyBaseBox(el);
      const sizePt = evalNum('Size') ?? 10.5;
      el.style.fontSize = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
      el.style.color = toStringVal(evalProp('Color', '#14253B'));
      el.style.backgroundColor = toStringVal(evalProp('Fill', '#FFFFFF'));
      if (!el.style.border) el.style.border = `1px solid ${toStringVal(evalProp('BorderColor', '#B8C2CF'))}`;
      if (!el.style.borderRadius) el.style.borderRadius = '6px';
      if (!el.style.paddingLeft) el.style.paddingLeft = '10px';
      if (!el.style.paddingRight) el.style.paddingRight = '10px';
      if (!el.style.paddingTop) el.style.paddingTop = isMulti ? '8px' : '4px';
      if (!el.style.paddingBottom) el.style.paddingBottom = isMulti ? '8px' : '4px';

      el.addEventListener('input', () => {
        this.runtime.setControlValue(node.name, el.value);
        this.runtime.updateControlMetrics(node.name, { text: el.value }, true);
        if (node.properties['OnChange']) {
          this.runtime.evalAction(node.properties['OnChange'], makeScope(), `${node.name}.OnChange`);
        }
      });
      bindInspect(el);
      return el;
    }

    if (kind === 'Dropdown') {
      const el = document.createElement('select');
      el.className = 'pa-dropdown';
      el.disabled = isDisabled && !this.inspectMode;
      applyBaseBox(el);
      const sizePt = evalNum('Size') ?? 10;
      el.style.fontSize = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
      el.style.color = toStringVal(evalProp('Color', '#14253B'));
      el.style.backgroundColor = toStringVal(evalProp('Fill', '#FFFFFF'));
      if (!el.style.border) el.style.border = `1px solid ${toStringVal(evalProp('BorderColor', '#B8C2CF'))}`;
      if (!el.style.borderRadius) el.style.borderRadius = '4px';
      el.style.padding = '0 10px';
      if (!el.style.height) el.style.height = '36px';

      const rawItems = evalProp('Items', []);
      const items: Record<string, unknown>[] = Array.isArray(rawItems)
        ? rawItems.map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : { Value: x }))
        : [];

      const current = this.runtime.controlInputValues.get(node.name) ?? evalProp('Default', null);
      let selIdx = 0;
      items.forEach((it, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        if (node.properties['ItemDisplayText']) {
          opt.textContent = toStringVal(
            this.runtime.evalFormula(
              node.properties['ItemDisplayText'],
              { ...makeScope(), thisItem: it, thisRecord: it },
              `${node.name}.ItemDisplayText`
            )
          );
        } else {
          opt.textContent = toStringVal(it['Label'] ?? it['T'] ?? it['Title'] ?? it['Value'] ?? it['Key'] ?? '');
        }
        el.appendChild(opt);
        if (current && typeof current === 'object') {
          const rec = current as Record<string, unknown>;
          const key = rec['Key'] ?? rec['K'] ?? rec['Value'];
          if ((it['Key'] ?? it['K'] ?? it['Value']) === key) selIdx = idx;
        } else if (current !== null && current !== undefined) {
          if ((it['Key'] ?? it['K'] ?? it['Value'] ?? it['Label']) === current) selIdx = idx;
        }
      });
      el.value = String(selIdx);
      if (items[selIdx]) this.runtime.updateControlMetrics(node.name, { selected: items[selIdx] }, true);

      el.addEventListener('change', () => {
        const chosen = items[Number(el.value)] ?? null;
        this.runtime.setControlValue(node.name, chosen);
        this.runtime.updateControlMetrics(node.name, { selected: chosen }, true);
        if (node.properties['OnChange']) {
          this.runtime.evalAction(node.properties['OnChange'], makeScope(), `${node.name}.OnChange`);
        }
      });
      bindInspect(el);
      return el;
    }

    if (kind === 'Image') {
      const el = document.createElement('img');
      el.className = 'pa-image';
      el.src = toStringVal(evalProp('Image', ''));
      el.alt = toStringVal(evalProp('Tooltip', node.name));
      applyBaseBox(el);
      el.style.objectFit = toStringVal(evalProp('ImagePosition', 'contain'));
      if (this.inspectMode) bindInspect(el);
      else if (node.properties['OnSelect']) {
        el.style.cursor = 'pointer';
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.runtime.evalAction(node.properties['OnSelect'], makeScope(), `${node.name}.OnSelect`);
        });
      }
      return el;
    }

    if (kind === 'Rectangle') {
      const el = document.createElement('div');
      applyBaseBox(el);
      bindInspect(el);
      return el;
    }

    if (kind === 'CheckBox') {
      const el = document.createElement('label');
      el.className = 'pa-checkbox';
      applyBaseBox(el);
      const sizePt = evalNum('Size') ?? 10.5;
      el.style.fontSize = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
      el.style.color = toStringVal(evalProp('Color', '#14253B'));
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = this.runtime.controlInputValues.has(node.name)
        ? isTruthy(this.runtime.controlInputValues.get(node.name))
        : isTruthy(evalProp('Default', false));
      cb.disabled = isDisabled && !this.inspectMode;
      cb.addEventListener('change', () => {
        this.runtime.setControlValue(node.name, cb.checked);
        const prop = cb.checked ? 'OnCheck' : 'OnUncheck';
        if (node.properties[prop]) {
          this.runtime.evalAction(node.properties[prop], makeScope(), `${node.name}.${prop}`);
        }
      });
      const span = document.createElement('span');
      span.textContent = toStringVal(evalProp('Text', ''));
      el.append(cb, span);
      bindInspect(el);
      return el;
    }

    if (kind === 'PDFViewer') {
      const el = this.renderPdf(toStringVal(evalProp('Document', '')), evalNum('Page'));
      applyBaseBox(el);
      bindInspect(el);
      return el;
    }

    if (kind === 'Attachments') {
      const el = document.createElement('div');
      el.className = 'pa-attach-stub';
      applyBaseBox(el);
      el.textContent = `Attach file (${node.name})`;
      bindInspect(el);
      return el;
    }

    // CanvasComponent with Html input (e.g. cmpColDrag table header components)
    if (node.properties['Html']) {
      const compEl = document.createElement('div');
      compEl.className = 'pa-htmlviewer';
      applyBaseBox(compEl);
      compEl.style.width = '100%';
      compEl.style.overflow = 'hidden';
      compEl.innerHTML = toStringVal(evalProp('Html', ''));
      bindInspect(compEl);
      return compEl;
    }

    const fallback = document.createElement('div');
    applyBaseBox(fallback);
    bindInspect(fallback);
    return fallback;
  }

  private renderInspector() {
    const el = document.getElementById('inspector');
    if (!el || !this.inspectorOpen) return;

    const tabs = `
      <div class="insp-tabs">
        <button type="button" data-tab="state" class="${this.inspTab === 'state' ? 'active' : ''}">State</button>
        <button type="button" data-tab="control" class="${this.inspTab === 'control' ? 'active' : ''}">Control</button>
        <button type="button" data-tab="diag" class="${this.inspTab === 'diag' ? 'active' : ''}">Log (${this.runtime.diagnostics.length})</button>
      </div>`;

    let body = '';
    if (this.inspTab === 'state') {
      const vars = Array.from(this.runtime.vars.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      const cols = Array.from(this.runtime.collections.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      body = `
        <div class="insp-section">
          <div class="insp-h">Source File</div>
          <div class="insp-mono muted">${this.esc(this.currentScreen?.sourceFile || '')}</div>
          ${this.fixturesFile ? `<div class="insp-h" style="margin-top:6px">Fixtures</div><div class="insp-mono muted">${this.esc(this.fixturesFile)}</div>` : ''}
        </div>
        <div class="insp-section">
          <div class="insp-h">Variables (${vars.length})</div>
          ${vars.length === 0 ? '<div class="insp-empty">No variables set yet.</div>' : vars.map(([k, v]) => `<div class="insp-kv"><span class="kv-k">${this.esc(k)}</span><span class="kv-v">${this.esc(this.fmtVal(v))}</span></div>`).join('')}
        </div>
        <div class="insp-section">
          <div class="insp-h">Collections (${cols.length})</div>
          ${cols.map(([k, v]) => `<div class="insp-kv"><span class="kv-k">${this.esc(k)}</span><span class="kv-v">${v.length} rows</span></div>`).join('')}
        </div>`;
    } else if (this.inspTab === 'control') {
      if (!this.selectedNode) {
        body = `<div class="insp-empty">Enable <b>Inspect</b> in the top bar and click any control on the canvas to inspect its YAML properties and measured dimensions.</div>`;
      } else {
        const m = this.runtime.controls.get(this.selectedNode.name);
        const props = Object.entries(this.selectedNode.properties);
        body = `
          <div class="insp-section">
            <div class="insp-h">${this.esc(this.selectedNode.name)}</div>
            <div class="insp-mono muted">${this.esc(this.selectedNode.control)}${this.selectedNode.variant ? ` · ${this.esc(this.selectedNode.variant)}` : ''}</div>
            ${m ? `<div class="insp-mono muted">Measured: ${m.width}×${m.height}px</div>` : ''}
          </div>
          <div class="insp-section">
            <div class="insp-h">Properties (${props.length})</div>
            ${props.map(([k, v]) => `<div class="prop-card"><div class="prop-name">${this.esc(k)}</div><div class="prop-raw">${this.esc(v)}</div></div>`).join('')}
          </div>`;
      }
    } else {
      body = `
        <div class="insp-section">
          <div class="insp-h">Power Fx Diagnostics</div>
          ${this.runtime.diagnostics.length === 0
            ? '<div class="insp-empty ok">Zero formula evaluation errors.</div>'
            : this.runtime.diagnostics.map((d) => `<div class="diag-card"><div class="diag-ctx">${this.esc(d.context)}</div><div class="diag-err">${this.esc(d.error)}</div><div class="diag-fx">${this.esc(d.formula)}</div></div>`).join('')}
        </div>`;
    }

    el.innerHTML = `${tabs}<div class="insp-body">${body}</div>`;
    el.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.inspTab = (btn as HTMLElement).dataset['tab'] as 'state' | 'control' | 'diag';
        this.renderInspector();
      });
    });
  }

  private fmtVal(v: unknown): string {
    if (v === null || v === undefined) return 'Blank()';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return `[${v.length} items]`;
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }

  private resolveLink(value: string): string | undefined {
    if (!value) return;
    try {
      if (this.standalone && value.startsWith('/preview-documents/')) {
        const cached = this.embeddedPdfUrls.get(value);
        if (cached) return cached;
        const doc = this.fixtures['G4xG8 Request Documents']?.find(row =>
          typeof row.PreviewPdf === 'string' && '/preview-documents/' + encodeURIComponent(row.PreviewPdf) === value);
        if (doc?.contenttype !== 'application/pdf' || typeof doc.content !== 'string') return;
        const bytes = Uint8Array.from(atob(doc.content), char => char.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        this.embeddedPdfUrls.set(value, url);
        return url;
      }
      const url = new URL(value, document.baseURI);
      if (['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) return url.href;
    } catch {
      // Leave malformed links unavailable in the preview.
    }
    return undefined;
  }

  private renderPdf(source: string, pageNumber: number | null): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'pa-pdf-viewer';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'PDF preview');
    el.tabIndex = 0;

    const prefix = 'data:application/pdf;base64,';
    if (!source.startsWith(prefix + 'JVBERi0')) {
      el.textContent = 'No PDF content is available in this preview.';
      return el;
    }

    const content = source.slice(prefix.length);
    const doc = this.fixtures['G4xG8 Request Documents']?.find(row => row.content === content);
    const name = typeof doc?.PreviewPdf === 'string' ? doc.PreviewPdf : 'document.pdf';
    const original = document.createElement('a');
    original.textContent = 'Open original PDF';
    if (!this.standalone && doc?.PreviewPdf) {
      original.href = '/preview-documents/' + encodeURIComponent(name);
      original.target = '_blank';
      original.rel = 'noopener';
    } else {
      original.href = source;
      original.download = name;
      original.textContent = 'Download PDF';
    }
    el.appendChild(original);

    const pages = Array.isArray(doc?.PreviewPages) ? doc.PreviewPages : [];
    const visible = visiblePdfPages(pages, pageNumber);
    if (pageNumber !== null && !visible.length) {
      el.appendChild(document.createTextNode('This page has no preview. Open the original PDF to check it.'));
    }
    for (const page of visible) {
      if (typeof page?.src !== 'string' || !page.src.startsWith('data:image/webp;base64,')) continue;
      const img = document.createElement('img');
      img.alt = String(page.alt ?? '');
      img.width = Number(page.width);
      img.height = Number(page.height);
      img.src = page.src;
      el.appendChild(img);
    }
    return el;
  }

  private esc(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

const root = document.getElementById('app');
if (root) {
  const studio = new StudioPreviewer(root);
  void studio.boot();
}
