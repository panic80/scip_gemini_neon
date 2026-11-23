import { CommonModule, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  inject,
} from '@angular/core';
import { PaAppProject, PaControlNode, PaScreen } from '../../previewer/types';
import { PowerFxRuntime, toStringVal } from '../../previewer/powerfx/runtime';
import { createDefaultFixtures } from '../../previewer/fixtures';
import { PaNodeComponent } from './pa-node.component';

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

@Component({
  selector: 'app-previewer',
  standalone: true,
  imports: [CommonModule, PaNodeComponent],
  template: `
    <div class="studio-root">
      <!-- Top Studio Chrome Bar -->
      <header class="studio-bar">
        <div class="bar-left">
          <div class="studio-badge">PA.YAML</div>
          <div class="studio-title">
            <span class="title-main">G4xG8 Live Previewer</span>
            @if (project) {
              <span class="title-sub">{{ project.screens.length }} screens</span>
            }
          </div>

          <!-- Screen Selector -->
          @if (project) {
            <select
              class="studio-select"
              aria-label="Active screen"
              [value]="activeScreenName"
              (change)="selectScreen($any($event.target).value)"
            >
              <optgroup label="App Screens (Src/)">
                @for (s of appScreens; track s.name) {
                  <option [value]="s.name">{{ s.name }}</option>
                }
              </optgroup>
              @if (experimentScreens.length > 0) {
                <optgroup label="ARI Experiments (powerapps/scrAri/)">
                  @for (s of experimentScreens; track s.name) {
                    <option [value]="s.name">{{ s.name }}</option>
                  }
                </optgroup>
              }
            </select>
          }

          <!-- Viewport Selector -->
          <select
            class="studio-select"
            aria-label="Viewport size"
            [value]="viewportId"
            (change)="selectViewport($any($event.target).value)"
          >
            @for (vp of viewports; track vp.id) {
              <option [value]="vp.id">{{ vp.label }}</option>
            }
          </select>

          <!-- Zoom Selector -->
          <select
            class="studio-select compact"
            aria-label="Zoom"
            [value]="zoomMode"
            (change)="setZoomMode($any($event.target).value)"
          >
            <option value="fit">Fit ({{ Math.round(computedScale * 100) }}%)</option>
            <option value="1">100%</option>
            <option value="0.75">75%</option>
            <option value="0.5">50%</option>
          </select>
        </div>

        <div class="bar-right">
          <button
            type="button"
            class="studio-btn"
            [class.active]="inspectMode"
            (click)="toggleInspect()"
            title="Click any control on the canvas to inspect its YAML & evaluated formulas"
          >
            Inspect
          </button>
          <button
            type="button"
            class="studio-btn"
            (click)="resetState()"
            title="Reset all variables, collections, and mock SharePoint data"
          >
            Reset State
          </button>
          <button
            type="button"
            class="studio-btn primary"
            [disabled]="loading"
            (click)="loadProject(true)"
            title="Re-read all .pa.yaml files from disk"
          >
            {{ loading ? 'Loading…' : 'Reload YAML' }}
          </button>
          <button
            type="button"
            class="studio-btn"
            [class.active]="inspectorOpen"
            (click)="inspectorOpen = !inspectorOpen"
          >
            Inspector
          </button>
        </div>
      </header>

      <!-- Workspace Body -->
      <div class="studio-body">
        <!-- Canvas Viewport Area -->
        <main class="canvas-area" #canvasArea>
          @if (loadError) {
            <div class="error-card">
              <div class="error-title">Failed to load Power Apps YAML</div>
              <pre>{{ loadError }}</pre>
            </div>
          } @else if (!currentScreen) {
            <div class="loading-card">Loading Power Apps .pa.yaml project…</div>
          } @else {
            <div
              class="canvas-scale-wrapper"
              [style.width.px]="runtime.appWidth * computedScale"
              [style.height.px]="runtime.appHeight * computedScale"
            >
              <div
                class="pa-canvas-frame"
                [style.width.px]="runtime.appWidth"
                [style.height.px]="runtime.appHeight"
                [style.backgroundColor]="screenFill"
                [style.transform]="'scale(' + computedScale + ')'"
              >
                <!-- Power Apps Notify() toast strip -->
                @if (runtime.notifications.length > 0) {
                  <div class="pa-notify-stack">
                    @for (n of runtime.notifications; track n.id) {
                      <div class="pa-notify-banner" [attr.data-kind]="n.type">
                        <span>{{ n.message }}</span>
                        <button type="button" (click)="runtime.dismissNotify(n.id)">&times;</button>
                      </div>
                    }
                  </div>
                }

                <!-- Render screen's root children directly from YAML -->
                @for (child of currentScreen.children; track child.name) {
                  <app-pa-node
                    [node]="child"
                    [runtime]="runtime"
                    [renderTick]="renderTick"
                    [parentLayout]="'manual'"
                    [parentSize]="{ Width: runtime.appWidth, Height: runtime.appHeight }"
                    [inspectMode]="inspectMode"
                    [selectedControlName]="selectedNode?.name ?? null"
                    (inspectSelect)="onSelectControl($event)"
                  />
                }
              </div>
            </div>
          }
        </main>

        <!-- Collapsible Right Inspector Drawer -->
        @if (inspectorOpen) {
          <aside class="inspector">
            <div class="insp-tabs">
              <button type="button" [class.active]="inspTab === 'state'" (click)="inspTab = 'state'">State</button>
              <button type="button" [class.active]="inspTab === 'control'" (click)="inspTab = 'control'">Control</button>
              <button type="button" [class.active]="inspTab === 'diag'" (click)="inspTab = 'diag'">
                Log ({{ runtime.diagnostics.length }})
              </button>
            </div>

            <div class="insp-body">
              @if (inspTab === 'state') {
                <div class="insp-section">
                  <div class="insp-h">Quick Actions</div>
                  <div class="insp-quick">
                    <button type="button" class="mini-btn" (click)="toggleLanguage()">
                      Lang: {{ runtime.vars.get('varDOALanguage') || 'EN' }}
                    </button>
                    <button type="button" class="mini-btn" (click)="toggleTestMode()">
                      TestMode: {{ isTestModeOn ? 'true' : 'false' }}
                    </button>
                    <button type="button" class="mini-btn" (click)="toggleFeedbackMode()">
                      varTstFb: {{ runtime.vars.get('varTstFb') ? 'true' : 'false' }}
                    </button>
                  </div>
                </div>

                <div class="insp-section">
                  <div class="insp-h">Source File</div>
                  <div class="insp-mono muted">{{ currentScreen?.sourceFile }}</div>
                </div>

                <div class="insp-section">
                  <div class="insp-h">Variables ({{ varEntries.length }})</div>
                  @if (varEntries.length === 0) {
                    <div class="insp-empty">No variables set yet.</div>
                  } @else {
                    @for (v of varEntries; track v[0]) {
                      <div class="insp-kv">
                        <span class="kv-k">{{ v[0] }}</span>
                        <span class="kv-v">{{ formatVal(v[1]) }}</span>
                      </div>
                    }
                  }
                </div>

                <div class="insp-section">
                  <div class="insp-h">Collections ({{ collectionEntries.length }})</div>
                  @for (c of collectionEntries; track c[0]) {
                    <div class="insp-kv">
                      <span class="kv-k">{{ c[0] }}</span>
                      <span class="kv-v">{{ c[1].length }} rows</span>
                    </div>
                  }
                </div>
              }

              @if (inspTab === 'control') {
                @if (!selectedNode) {
                  <div class="insp-empty">
                    Enable <b>Inspect</b> in the top bar and click any control on the canvas to view its YAML properties and live evaluated Power Fx values.
                  </div>
                } @else {
                  <div class="insp-section">
                    <div class="insp-h">{{ selectedNode.name }}</div>
                    <div class="insp-mono muted">
                      {{ selectedNode.control }}
                      @if (selectedNode.variant) { · {{ selectedNode.variant }} }
                    </div>
                    @if (selectedMetrics) {
                      <div class="insp-mono muted">
                        Measured: {{ selectedMetrics.width }}×{{ selectedMetrics.height }}px
                      </div>
                    }
                  </div>
                  <div class="insp-section">
                    <div class="insp-h">Properties ({{ selectedPropEntries.length }})</div>
                    @for (p of selectedPropEntries; track p[0]) {
                      <div class="prop-card">
                        <div class="prop-name">{{ p[0] }}</div>
                        <div class="prop-raw">{{ p[1] }}</div>
                      </div>
                    }
                  </div>
                }
              }

              @if (inspTab === 'diag') {
                <div class="insp-section">
                  <div class="insp-h">Power Fx Diagnostics</div>
                  @if (runtime.diagnostics.length === 0) {
                    <div class="insp-empty ok">Zero formula evaluation errors.</div>
                  } @else {
                    @for (d of runtime.diagnostics; track $index) {
                      <div class="diag-card">
                        <div class="diag-ctx">{{ d.context }}</div>
                        <div class="diag-err">{{ d.error }}</div>
                        <div class="diag-fx">{{ d.formula }}</div>
                      </div>
                    }
                  }
                </div>
              }
            </div>
          </aside>
        }
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        height: 100vh;
        overflow: hidden;
        background: #0d1117;
        color: #e6edf3;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }
      .studio-root {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .studio-bar {
        flex: none;
        height: 48px;
        background: #161b22;
        border-bottom: 1px solid #30363d;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 14px;
        gap: 12px;
      }
      .bar-left,
      .bar-right {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .studio-badge {
        background: #10283f;
        color: #fff;
        font-weight: 700;
        font-size: 11px;
        letter-spacing: 0.06em;
        padding: 4px 8px;
        border-radius: 5px;
        border: 1px solid #2b4c73;
      }
      .studio-title {
        display: flex;
        align-items: baseline;
        gap: 6px;
        margin-right: 6px;
      }
      .title-main {
        font-size: 13px;
        font-weight: 600;
        color: #f0f6fc;
        white-space: nowrap;
      }
      .title-sub {
        font-size: 11px;
        color: #8b949e;
      }
      .studio-select {
        height: 30px;
        background: #0d1117;
        color: #e6edf3;
        border: 1px solid #30363d;
        border-radius: 6px;
        padding: 0 8px;
        font-size: 12px;
        font-family: inherit;
        outline: none;
        cursor: pointer;
      }
      .studio-select.compact {
        max-width: 118px;
      }
      .studio-select:focus {
        border-color: #388bfd;
      }
      .studio-btn {
        height: 30px;
        padding: 0 11px;
        border-radius: 6px;
        border: 1px solid #30363d;
        background: #21262d;
        color: #e6edf3;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
      }
      .studio-btn:hover:not(:disabled) {
        background: #30363d;
      }
      .studio-btn.active {
        background: #1f6feb;
        border-color: #388bfd;
        color: #fff;
      }
      .studio-btn.primary {
        background: #238636;
        border-color: #2ea043;
        color: #fff;
      }
      .studio-btn.primary:hover:not(:disabled) {
        background: #2ea043;
      }
      .studio-body {
        flex: 1;
        min-height: 0;
        display: flex;
      }
      .canvas-area {
        flex: 1;
        min-width: 0;
        overflow: auto;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding: 20px;
        background: radial-gradient(circle at 50% 0%, #171d26 0%, #0d1117 100%);
      }
      .canvas-scale-wrapper {
        position: relative;
        flex: none;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08);
        border-radius: 4px;
        overflow: hidden;
      }
      .pa-canvas-frame {
        position: relative;
        transform-origin: top left;
        overflow: hidden;
        color: #14253b;
      }
      .pa-notify-stack {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        z-index: 1000;
        display: flex;
        flex-direction: column;
      }
      .pa-notify-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 16px;
        font-size: 13px;
        font-family: 'Segoe UI', sans-serif;
        background: #eef4ff;
        color: #14253b;
        border-bottom: 1px solid #b6d0fa;
      }
      .pa-notify-banner[data-kind='success'] {
        background: #e6f2ea;
        color: #0f5132;
        border-bottom-color: #a7d7b8;
      }
      .pa-notify-banner[data-kind='error'] {
        background: #fdecea;
        color: #b42318;
        border-bottom-color: #f5c2c0;
      }
      .pa-notify-banner[data-kind='warning'] {
        background: #fff4db;
        color: #7a4b00;
        border-bottom-color: #f1d7a0;
      }
      .pa-notify-banner button {
        border: 0;
        background: transparent;
        color: inherit;
        font-size: 16px;
        cursor: pointer;
      }
      .loading-card,
      .error-card {
        margin-top: 60px;
        padding: 20px 24px;
        border-radius: 8px;
        background: #161b22;
        border: 1px solid #30363d;
        max-width: 600px;
      }
      .error-card {
        border-color: #f85149;
      }
      .error-title {
        font-weight: 600;
        color: #ff7b72;
        margin-bottom: 8px;
      }
      .inspector {
        width: 320px;
        flex: none;
        background: #161b22;
        border-left: 1px solid #30363d;
        display: flex;
        flex-direction: column;
        min-height: 0;
      }
      .insp-tabs {
        display: flex;
        border-bottom: 1px solid #30363d;
      }
      .insp-tabs button {
        flex: 1;
        height: 36px;
        border: 0;
        background: transparent;
        color: #8b949e;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border-bottom: 2px solid transparent;
      }
      .insp-tabs button.active {
        color: #f0f6fc;
        border-bottom-color: #1f6feb;
      }
      .insp-body {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .insp-section {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .insp-h {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #8b949e;
      }
      .insp-quick {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .mini-btn {
        font-size: 11px;
        padding: 4px 8px;
        border-radius: 5px;
        border: 1px solid #30363d;
        background: #21262d;
        color: #c9d1d9;
        cursor: pointer;
      }
      .mini-btn:hover {
        background: #30363d;
      }
      .insp-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        word-break: break-all;
      }
      .muted {
        color: #8b949e;
      }
      .insp-kv {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        padding: 4px 6px;
        border-radius: 4px;
        background: #0d1117;
        border: 1px solid #21262d;
      }
      .kv-k {
        color: #79c0ff;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
      }
      .kv-v {
        color: #e6edf3;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        max-width: 150px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .insp-empty {
        font-size: 12px;
        color: #8b949e;
        line-height: 1.5;
      }
      .insp-empty.ok {
        color: #3fb950;
      }
      .prop-card {
        padding: 6px 8px;
        border-radius: 5px;
        background: #0d1117;
        border: 1px solid #21262d;
      }
      .prop-name {
        font-size: 11px;
        font-weight: 600;
        color: #79c0ff;
      }
      .prop-raw {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        color: #c9d1d9;
        margin-top: 2px;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 120px;
        overflow: auto;
      }
      .diag-card {
        padding: 8px;
        border-radius: 5px;
        background: #1c1214;
        border: 1px solid #6e2b2b;
        font-size: 11px;
      }
      .diag-ctx {
        font-weight: 600;
        color: #ff7b72;
      }
      .diag-err {
        color: #ffa198;
        margin-top: 2px;
      }
      .diag-fx {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        color: #8b949e;
        margin-top: 4px;
        word-break: break-word;
      }
    `,
  ],
})
export class PreviewerComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private platformId = inject(PLATFORM_ID);

  @ViewChild('canvasArea') canvasArea?: ElementRef<HTMLElement>;

  readonly Math = Math;
  readonly viewports = VIEWPORTS;
  readonly runtime = new PowerFxRuntime();

  project: PaAppProject | null = null;
  activeScreenName = 'scrTestIntro';
  viewportId = '1366x768';
  zoomMode = 'fit';
  computedScale = 1;
  loading = false;
  loadError: string | null = null;
  inspectMode = false;
  inspectorOpen = false;
  inspTab: 'state' | 'control' | 'diag' = 'state';
  selectedNode: PaControlNode | null = null;
  renderTick = 0;

  ngOnInit() {
    this.runtime.setCallbacks({
      onNavigate: (target) => {
        if (this.project?.screens.some((s) => s.name === target)) {
          this.activeScreenName = target;
          this.runScreenOnVisible();
        } else {
          this.runtime.pushNotify(`Navigate(${target}) — screen not found in project`, 'warning');
        }
        this.tick();
      },
      onStateChange: () => {
        this.tick();
      },
    });

    if (isPlatformBrowser(this.platformId)) {
      this.loadProject(false);
    }
  }

  @HostListener('window:resize')
  onWindowResize() {
    this.recomputeScale();
  }

  loadProject(preserveScreen: boolean) {
    this.loading = true;
    this.loadError = null;
    this.http.get<PaAppProject>('/api/powerapps/project').subscribe({
      next: (proj) => {
        this.project = proj;
        this.loading = false;
        this.initRuntime(preserveScreen);
        setTimeout(() => this.recomputeScale(), 0);
      },
      error: (err) => {
        this.loading = false;
        this.loadError = err?.message || String(err);
        this.cdr.markForCheck();
      },
    });
  }

  private initRuntime(preserveScreen: boolean) {
    if (!this.project) return;
    this.runtime.clearDiagnostics();
    this.runtime.controls.clear();
    this.runtime.controlInputValues.clear();
    this.runtime.vars.clear();
    this.runtime.collections.clear();
    this.runtime.notifications = [];

    this.runtime.loadDataSources(createDefaultFixtures());
    this.runtime.loadAppFormulas(this.project.app.formulas);
    this.runtime.runOnStart(this.project.app.onStart);

    if (!preserveScreen || !this.project.screens.some((s) => s.name === this.activeScreenName)) {
      // Evaluate App.StartScreen or default to scrTestIntro
      const start = this.runtime.evalFormula(this.project.app.startScreen, {}, 'App.StartScreen') as
        | { Name?: string }
        | string
        | null;
      const startName = typeof start === 'string' ? start : start?.Name;
      if (startName && this.project.screens.some((s) => s.name === startName)) {
        this.activeScreenName = startName;
      } else {
        this.activeScreenName = this.project.screens[0]?.name ?? 'scrTestIntro';
      }
    }

    this.runtime.activeScreen = this.activeScreenName;
    this.runScreenOnVisible();
    this.tick();
  }

  private runScreenOnVisible() {
    const scr = this.currentScreen;
    if (scr?.properties['OnVisible']) {
      this.runtime.evalAction(scr.properties['OnVisible'], {}, `${scr.name}.OnVisible`);
    }
  }

  selectScreen(name: string) {
    this.activeScreenName = name;
    this.runtime.activeScreen = name;
    this.selectedNode = null;
    this.runScreenOnVisible();
    this.tick();
  }

  selectViewport(id: string) {
    this.viewportId = id;
    const vp = VIEWPORTS.find((v) => v.id === id) ?? VIEWPORTS[0];
    this.runtime.appWidth = vp.width;
    this.runtime.appHeight = vp.height;
    this.runtime.bumpVersion();
    this.recomputeScale();
  }

  setZoomMode(mode: string) {
    this.zoomMode = mode;
    this.recomputeScale();
  }

  recomputeScale() {
    if (this.zoomMode !== 'fit') {
      this.computedScale = Number(this.zoomMode) || 1;
      this.cdr.markForCheck();
      return;
    }
    const el = this.canvasArea?.nativeElement;
    if (!el) {
      this.computedScale = 1;
      return;
    }
    const availW = Math.max(320, el.clientWidth - 40);
    const availH = Math.max(320, el.clientHeight - 40);
    const scaleW = availW / this.runtime.appWidth;
    const scaleH = availH / this.runtime.appHeight;
    this.computedScale = Math.min(1, Math.max(0.35, Math.min(scaleW, scaleH)));
    this.cdr.markForCheck();
  }

  toggleInspect() {
    this.inspectMode = !this.inspectMode;
    if (this.inspectMode) {
      this.inspectorOpen = true;
      this.inspTab = 'control';
      setTimeout(() => this.recomputeScale(), 0);
    }
  }

  resetState() {
    this.initRuntime(true);
    this.runtime.pushNotify('State and mock SharePoint data reset.', 'info');
    this.tick();
  }

  onSelectControl(node: PaControlNode) {
    this.selectedNode = node;
    this.inspectorOpen = true;
    this.inspTab = 'control';
    this.cdr.markForCheck();
  }

  toggleLanguage() {
    const next = this.runtime.vars.get('varDOALanguage') === 'FR' ? 'EN' : 'FR';
    this.runtime.evalAction(`=Set(varDOALanguage, "${next}")`, {}, 'Inspector.Lang');
    this.tick();
  }

  toggleFeedbackMode() {
    const next = !this.runtime.vars.get('varTstFb');
    this.runtime.evalAction(`=Set(varTstFb, ${next})`, {}, 'Inspector.Feedback');
    this.tick();
  }

  toggleTestMode() {
    const next = this.isTestModeOn ? 'false' : 'true';
    const ds = this.runtime.dataSources.get('G4xG8 Settings') ?? [];
    for (const row of ds) {
      if (row['Key'] === 'TestMode') {
        row['Value'] = next;
        row['SettingValue'] = next;
      }
    }
    this.runtime.collections.set(
      'colSettings',
      ds.map((r) => ({ ...r }))
    );
    this.runtime.bumpVersion();
  }

  private tick() {
    this.renderTick++;
    this.cdr.markForCheck();
  }

  get appScreens(): PaScreen[] {
    return (this.project?.screens ?? []).filter((s) => s.group === 'app');
  }

  get experimentScreens(): PaScreen[] {
    return (this.project?.screens ?? []).filter((s) => s.group === 'experiment');
  }

  get currentScreen(): PaScreen | null {
    return this.project?.screens.find((s) => s.name === this.activeScreenName) ?? null;
  }

  get screenFill(): string {
    const scr = this.currentScreen;
    if (!scr?.properties['Fill']) return '#F3F5F8';
    return toStringVal(this.runtime.evalFormula(scr.properties['Fill'], {}, `${scr.name}.Fill`)) || '#F3F5F8';
  }

  get isTestModeOn(): boolean {
    return Boolean(this.runtime.evalNamedFormula('tstOn'));
  }

  get varEntries(): [string, unknown][] {
    return Array.from(this.runtime.vars.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }

  get collectionEntries(): [string, Record<string, unknown>[]][] {
    return Array.from(this.runtime.collections.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }

  get selectedMetrics() {
    return this.selectedNode ? this.runtime.controls.get(this.selectedNode.name) ?? null : null;
  }

  get selectedPropEntries(): [string, string][] {
    return this.selectedNode ? Object.entries(this.selectedNode.properties) : [];
  }

  formatVal(v: unknown): string {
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
}
