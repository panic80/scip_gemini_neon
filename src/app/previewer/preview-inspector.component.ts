import { Component, EventEmitter, Input, Output } from '@angular/core';
import { PowerFxRuntime } from '../../previewer/powerfx/runtime';
import { PaControlNode } from '../../previewer/types';

export type InspectorTab = 'state' | 'control' | 'diag';

@Component({
  selector: 'app-preview-inspector',
  standalone: true,
  template: `
    <aside class="inspector" aria-label="Preview inspector">
      <div class="insp-tabs">
        <button type="button" [class.active]="inspTab === 'state'" [attr.aria-pressed]="inspTab === 'state'" (click)="inspTabChange.emit('state')">State</button>
        <button type="button" [class.active]="inspTab === 'control'" [attr.aria-pressed]="inspTab === 'control'" (click)="inspTabChange.emit('control')">Control</button>
        <button type="button" [class.active]="inspTab === 'diag'" [attr.aria-pressed]="inspTab === 'diag'" (click)="inspTabChange.emit('diag')">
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
            <div class="insp-mono muted">{{ sourceFile }}</div>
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
  `,
  styles: [
    `
      :host {
        display: flex;
        flex: none;
        min-height: 0;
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
export class PreviewInspectorComponent {
  @Input({ required: true }) runtime!: PowerFxRuntime;
  @Input() sourceFile?: string;
  @Input() selectedNode: PaControlNode | null = null;
  @Input() inspTab: InspectorTab = 'state';
  @Output() inspTabChange = new EventEmitter<InspectorTab>();

  toggleLanguage() {
    const next = this.runtime.vars.get('varDOALanguage') === 'FR' ? 'EN' : 'FR';
    this.runtime.evalAction(`=Set(varDOALanguage, "${next}")`, {}, 'Inspector.Lang');
  }

  toggleFeedbackMode() {
    const next = !this.runtime.vars.get('varTstFb');
    this.runtime.evalAction(`=Set(varTstFb, ${next})`, {}, 'Inspector.Feedback');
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
