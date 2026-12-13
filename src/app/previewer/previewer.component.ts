import { CommonModule, isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  afterNextRender,
  inject,
} from '@angular/core';
import { PaAppProject, PaControlNode, PaScreen } from '../../previewer/types';
import { PowerFxRuntime, toStringVal } from '../../previewer/powerfx/runtime';
import { createDefaultFixtures } from '../../previewer/fixtures';
import { PaNodeComponent } from './pa-node.component';
import { InspectorTab, PreviewInspectorComponent } from './preview-inspector.component';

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
  imports: [CommonModule, PaNodeComponent, PreviewInspectorComponent],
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

      <!-- Reserve space for notifications so they cannot obscure canvas navigation. -->
      <div class="pa-notify-stack" role="status" aria-atomic="false">
        @for (n of runtime.notifications; track n.id) {
          <div class="pa-notify-banner" [attr.data-kind]="n.type" #banner>
            <span [id]="'notice-text-' + n.id">{{ n.message }}</span>
            <button type="button" aria-label="Dismiss notification" [attr.aria-describedby]="'notice-text-' + n.id"
              (click)="dismissNotice(n.id, banner)">&times;</button>
          </div>
        }
      </div>

      <!-- Workspace Body -->
      <div class="studio-body">
        <!-- Canvas Viewport Area -->
        <main class="canvas-area" #canvasArea tabindex="-1">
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
          <app-preview-inspector
            [runtime]="runtime"
            [sourceFile]="currentScreen?.sourceFile"
            [selectedNode]="selectedNode"
            [(inspTab)]="inspTab"
          />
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
        flex: none;
        max-height: 24vh;
        overflow-y: auto;
        overflow-wrap: anywhere;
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
        flex: none;
        width: 32px;
        height: 32px;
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
  inspTab: InspectorTab = 'state';
  selectedNode: PaControlNode | null = null;
  renderTick = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const area = this.canvasArea?.nativeElement;
      if (!area || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.recomputeScale());
      observer.observe(area);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  dismissNotice(id: number, banner: HTMLElement) {
    const sibling = banner.nextElementSibling ?? banner.previousElementSibling;
    (sibling?.querySelector('button') ?? this.canvasArea?.nativeElement)?.focus();
    this.runtime.dismissNotify(id);
  }

  ngOnInit() {
    this.runtime.setCallbacks({
      onNavigate: (target) => {
        if (this.project?.screens.some((s) => s.name === target)) {
          this.selectScreen(target);
          return;
        }
        this.runtime.pushNotify(`Navigate(${target}) — screen not found in project`, 'warning');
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
    this.selectedNode = null;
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

  private tick() {
    this.renderTick++;
    this.cdr.markForCheck();
  }

  get appScreens(): PaScreen[] {
    return (this.project?.screens ?? []).filter((s) => s.group === 'app');
  }

  get currentScreen(): PaScreen | null {
    return this.project?.screens.find((s) => s.name === this.activeScreenName) ?? null;
  }

  get screenFill(): string {
    const scr = this.currentScreen;
    if (!scr?.properties['Fill']) return '#F3F5F8';
    return toStringVal(this.runtime.evalFormula(scr.properties['Fill'], {}, `${scr.name}.Fill`)) || '#F3F5F8';
  }
}
