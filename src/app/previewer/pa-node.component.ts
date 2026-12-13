import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { NgStyle } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { PaControlNode } from '../../previewer/types';
import { EvalScope, PowerFxRuntime, isTruthy, toNumber, toStringVal } from '../../previewer/powerfx/runtime';

// Power Apps pt -> CSS px conversion factor (1pt = 96/72 = 1.3333px)
const PT_TO_PX = 96 / 72;

@Component({
  selector: 'app-pa-node',
  standalone: true,
  imports: [NgStyle],
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
    @if (isVisible) {
      @switch (controlKind) {
        <!-- GroupContainer (AutoLayout & ManualLayout) -->
        @case ('GroupContainer') {
          <div
            #hostEl
            class="pa-ctrl pa-container"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="containerStyle"
            [attr.data-pa-name]="node.name"
            [attr.data-pa-control]="node.control"
            [attr.role]="inspectMode ? 'group' : null"
            [attr.aria-label]="inspectLabel"
            [attr.tabindex]="inspectMode ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onInspectClick($event)"
          >
            @for (child of node.children; track child.name) {
              <app-pa-node
                [node]="child"
                [runtime]="runtime"
                [renderTick]="renderTick"
                [parentLayout]="isAutoLayout ? 'auto' : 'manual'"
                [parentDirection]="layoutDirection"
                [parentSize]="childParentSize"
                [thisItem]="thisItem"
                [inspectMode]="inspectMode"
                [selectedControlName]="selectedControlName"
                (inspectSelect)="inspectSelect.emit($event)"
              />
            }
          </div>
        }

        <!-- HtmlViewer -->
        @case ('HtmlViewer') {
          <div
            #hostEl
            class="pa-ctrl pa-htmlviewer"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="htmlViewerStyle"
            [attr.data-pa-name]="node.name"
            [attr.data-pa-control]="node.control"
            [innerHTML]="safeHtml"
            [attr.role]="canSelect ? 'button' : null"
            [attr.aria-label]="actionLabel"
            [attr.tabindex]="canSelect ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onControlSelect($event)"
          ></div>
        }

        <!-- Label -->
        @case ('Label') {
          <div
            #hostEl
            class="pa-ctrl pa-label"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="labelStyle"
            [attr.data-pa-name]="node.name"
            [attr.data-pa-control]="node.control"
            [attr.role]="canSelect ? 'button' : null"
            [attr.aria-label]="actionLabel"
            [attr.tabindex]="canSelect ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onControlSelect($event)"
          >{{ textValue }}</div>
        }

        <!-- Classic/Button -->
        @case ('Button') {
          <button
            #hostEl
            type="button"
            class="pa-ctrl pa-button"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [disabled]="!canSelect"
            [attr.aria-label]="actionLabel"
            [title]="tooltipValue"
            [ngStyle]="buttonStyle"
            [attr.data-pa-name]="node.name"
            [attr.data-pa-control]="node.control"
            (mouseenter)="hovered = true"
            (mouseleave)="hovered = false; pressed = false"
            (mousedown)="pressed = true"
            (mouseup)="pressed = false"
            (click)="onControlSelect($event)"
          >{{ textValue }}</button>
        }

        <!-- Gallery (Vertical, Horizontal, VariableHeight) -->
        @case ('Gallery') {
          <div
            #hostEl
            class="pa-ctrl pa-gallery"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="galleryStyle"
            [attr.data-pa-name]="node.name"
            [attr.data-pa-control]="node.control"
            [attr.role]="inspectMode ? 'group' : null"
            [attr.aria-label]="inspectLabel"
            [attr.tabindex]="inspectMode ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onInspectClick($event)"
          >
            @for (item of galleryItems; track $index) {
              <div class="pa-gallery-item" [ngStyle]="galleryItemStyle(item)">
                @for (child of node.children; track child.name) {
                  <app-pa-node
                    [node]="child"
                    [runtime]="runtime"
                    [renderTick]="renderTick"
                    [parentLayout]="'manual'"
                    [parentSize]="galleryTemplateParentSize"
                    [thisItem]="item"
                    [inspectMode]="inspectMode"
                    [selectedControlName]="selectedControlName"
                    (inspectSelect)="inspectSelect.emit($event)"
                  />
                }
              </div>
            }
          </div>
        }

        <!-- Classic/TextInput & ModernTextInput -->
        @case ('TextInput') {
          @if (isMultiLine) {
            <textarea
              #hostEl
              class="pa-ctrl pa-input pa-textarea"
              [class.pa-inspectable]="inspectMode"
              [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
              [disabled]="isDisabled && !inspectMode"
              [placeholder]="hintTextValue"
              [value]="inputTextValue"
              [ngStyle]="inputStyle"
              [attr.data-pa-name]="node.name"
              (input)="onTextInput($event)"
              (click)="onInspectClick($event)"
            ></textarea>
          } @else {
            <input
              #hostEl
              [type]="inputType"
              class="pa-ctrl pa-input"
              [class.pa-inspectable]="inspectMode"
              [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
              [disabled]="isDisabled && !inspectMode"
              [placeholder]="hintTextValue"
              [value]="inputTextValue"
              [ngStyle]="inputStyle"
              [attr.data-pa-name]="node.name"
              (input)="onTextInput($event)"
              (click)="onInspectClick($event)"
            />
          }
        }

        <!-- ModernDropdown & Classic/DropDown -->
        @case ('Dropdown') {
          <select
            #hostEl
            class="pa-ctrl pa-dropdown"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [disabled]="isDisabled && !inspectMode"
            [ngStyle]="dropdownStyle"
            [attr.data-pa-name]="node.name"
            [value]="selectedDropdownIndex"
            (change)="onDropdownChange($event)"
            (click)="onInspectClick($event)"
          >
            @for (opt of dropdownItems; track $index) {
              <option [value]="$index">{{ formatDropdownOption(opt) }}</option>
            }
          </select>
        }

        <!-- Image -->
        @case ('Image') {
          <img
            #hostEl
            class="pa-ctrl pa-image"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [src]="imageSrc"
            [alt]="tooltipValue || node.name"
            [ngStyle]="imageStyle"
            [attr.data-pa-name]="node.name"
            [attr.role]="canSelect ? 'button' : null"
            [attr.aria-label]="actionLabel"
            [attr.tabindex]="canSelect ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onControlSelect($event)"
          />
        }

        <!-- Rectangle -->
        @case ('Rectangle') {
          <div
            #hostEl
            class="pa-ctrl pa-rect"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="rectStyle"
            [attr.data-pa-name]="node.name"
            [attr.role]="canSelect ? 'button' : null"
            [attr.aria-label]="actionLabel"
            [attr.tabindex]="canSelect ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onControlSelect($event)"
          ></div>
        }

        <!-- CheckBox -->
        @case ('CheckBox') {
          <label
            #hostEl
            class="pa-ctrl pa-checkbox"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="checkboxStyle"
            [attr.data-pa-name]="node.name"
          >
            <input
              type="checkbox"
              [checked]="checkboxValue"
              [disabled]="isDisabled && !inspectMode"
              (click)="onInspectClick($event)"
              (change)="onCheckboxChange($event)"
            />
            <span>{{ textValue }}</span>
          </label>
        }

        <!-- DatePicker -->
        @case ('DatePicker') {
          <input
            #hostEl
            type="date"
            class="pa-ctrl pa-input"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [disabled]="isDisabled && !inspectMode"
            [ngStyle]="inputStyle"
            [attr.data-pa-name]="node.name"
            (click)="onInspectClick($event)"
          />
        }

        <!-- Slider -->
        @case ('Slider') {
          <input
            #hostEl
            type="range"
            class="pa-ctrl"
            [ngStyle]="baseBoxStyle"
            [attr.data-pa-name]="node.name"
            (click)="onInspectClick($event)"
          />
        }

        <!-- PDFViewer -->
        @case ('PDFViewer') {
          <div
            #hostEl
            class="pa-ctrl pa-pdf-stub"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="pdfStyle"
            [attr.data-pa-name]="node.name"
            [attr.role]="inspectMode ? 'button' : null"
            [attr.aria-label]="inspectLabel"
            [attr.tabindex]="inspectMode ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onInspectClick($event)"
          >
            <div class="pa-pdf-badge">PDFViewer · {{ node.name }}</div>
            <div class="pa-pdf-sub">Live SharePoint / Blob PDF preview placeholder</div>
          </div>
        }

        <!-- ModernAttachments -->
        @case ('Attachments') {
          <div
            #hostEl
            class="pa-ctrl pa-attach-stub"
            [class.pa-inspectable]="inspectMode"
            [class.pa-selected-inspect]="inspectMode && selectedControlName === node.name"
            [ngStyle]="baseBoxStyle"
            [attr.data-pa-name]="node.name"
            [attr.role]="inspectMode ? 'button' : null"
            [attr.aria-label]="inspectLabel"
            [attr.tabindex]="inspectMode ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onInspectClick($event)"
          >
            <span>Attach file ({{ node.name }})</span>
          </div>
        }

        <!-- Timer (invisible non-visual control) -->
        @case ('Timer') {
          <!-- Timer control has no visual footprint -->
        }

        <!-- Fallback for CanvasComponent / other controls -->
        @default {
          <div
            #hostEl
            class="pa-ctrl pa-fallback"
            [ngStyle]="baseBoxStyle"
            [attr.data-pa-name]="node.name"
            [attr.role]="inspectMode ? 'button' : null"
            [attr.aria-label]="inspectLabel"
            [attr.tabindex]="inspectMode ? 0 : null"
            (keydown)="onActivationKey($event)"
            (click)="onInspectClick($event)"
          ></div>
        }
      }
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .pa-ctrl {
        box-sizing: border-box;
        font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif;
      }
      .pa-container {
        position: relative;
      }
      .pa-htmlviewer {
        overflow-wrap: break-word;
      }
      .pa-htmlviewer :where(div, p, ol, ul) {
        box-sizing: border-box;
      }
      .pa-label {
        display: flex;
        overflow: hidden;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .pa-button {
        display: inline-flex;
        align-items: center;
        cursor: pointer;
        user-select: none;
        outline: none;
        line-height: 1.2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        transition: background-color 80ms ease, color 80ms ease;
      }
      .pa-button:disabled {
        cursor: not-allowed;
      }
      .pa-button:focus-visible, .pa-ctrl[tabindex="0"]:focus-visible {
        outline: 2px solid #1f5fbf;
        outline-offset: -2px;
      }
      .pa-gallery {
        position: relative;
        overflow-x: hidden;
      }
      .pa-gallery-item {
        position: relative;
        flex: none;
        overflow: hidden;
      }
      .pa-input {
        outline: none;
        font-family: inherit;
      }
      .pa-input:focus {
        border-color: #1f5fbf !important;
        box-shadow: 0 0 0 1px #1f5fbf;
      }
      .pa-textarea {
        resize: none;
      }
      .pa-dropdown {
        outline: none;
        font-family: inherit;
        cursor: pointer;
      }
      .pa-dropdown:focus {
        border-color: #1f5fbf !important;
        box-shadow: 0 0 0 1px #1f5fbf;
      }
      .pa-checkbox {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
        user-select: none;
      }
      .pa-pdf-stub {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        background: #1d222d;
        color: #cbd5e1;
        border: 1px dashed #475569;
        border-radius: 6px;
        font-size: 12px;
      }
      .pa-pdf-badge {
        font-weight: 600;
        color: #f8fafc;
      }
      .pa-pdf-sub {
        font-size: 11px;
        color: #94a3b8;
      }
      .pa-attach-stub {
        display: flex;
        align-items: center;
        padding: 0 12px;
        border: 1px dashed #94a3b8;
        border-radius: 6px;
        background: #f8fafc;
        color: #475569;
        font-size: 12px;
      }
      .pa-inspectable:hover {
        outline: 1.5px dashed #38bdf8 !important;
        outline-offset: -1px;
      }
      .pa-selected-inspect {
        outline: 2px solid #f59e0b !important;
        outline-offset: -1px;
      }
    `,
  ],
})
export class PaNodeComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) node!: PaControlNode;
  @Input({ required: true }) runtime!: PowerFxRuntime;
  @Input() renderTick = 0;
  @Input() parentLayout: 'auto' | 'manual' = 'manual';
  @Input() parentDirection: 'row' | 'column' = 'column';
  @Input() parentSize: { Width: number; Height: number; TemplateWidth?: number; TemplateHeight?: number } = {
    Width: 1366,
    Height: 768,
  };
  @Input() thisItem?: Record<string, unknown>;
  @Input() inspectMode = false;
  @Input() selectedControlName: string | null = null;
  @Output() inspectSelect = new EventEmitter<PaControlNode>();

  private hostEl?: ElementRef<HTMLElement>;

  hovered = false;
  pressed = false;

  private sanitizer = inject(DomSanitizer);
  private resizeObs?: ResizeObserver;
  private selfEvalGuard = new Set<string>();

  // Visibility can change after initialization, for example when the user
  // switches views. Observe the currently mounted element, including on return.
  @ViewChild('hostEl')
  set mountedElement(ref: ElementRef<HTMLElement> | undefined) {
    this.resizeObs?.disconnect();
    this.hostEl = ref;
    if (ref) this.observeSize(ref.nativeElement);
  }

  ngOnChanges() {
    this.syncMetricsFromProps();
  }

  ngOnDestroy() {
    this.resizeObs?.disconnect();
  }

  private observeSize(el: HTMLElement) {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        // Power Fx uses logical canvas pixels. Client rectangles already include
        // the preview's zoom, which would shrink nested controls a second time.
        const box = entry.borderBoxSize?.[0];
        const width = Math.round(box?.inlineSize ?? el.offsetWidth);
        const height = Math.round(box?.blockSize ?? el.offsetHeight);
        if (width > 0 || height > 0) {
          const isAutoHeight = isTruthy(this.evalProp('AutoHeight', false));
          const prev = this.runtime.controls.get(this.node.name);
          const heightDiff = Math.abs((prev?.height ?? 0) - height);
          const widthDiff = Math.abs((prev?.width ?? 0) - width);
          const containerResized = !this.thisItem && widthDiff > 2 &&
            (this.controlKind === 'GroupContainer' || this.controlKind === 'Gallery');
          if ((isAutoHeight && heightDiff > 1) || widthDiff > 2 || heightDiff > 2) {
            this.runtime.updateControlMetrics(
              this.node.name,
              { width, height, visible: this.isVisible },
              !isAutoHeight && !containerResized
            );
          }
        }
      }
    });
    this.resizeObs.observe(el);
  }

  private syncMetricsFromProps() {
    if (!this.node || !this.runtime) return;
    const prev = this.runtime.controls.get(this.node.name);
    if (this.controlKind === 'Gallery') {
      this.runtime.updateControlMetrics(this.node.name, { allItems: this.galleryItems }, true);
    }
    const w = this.evalNumProp('Width');
    const h = this.evalNumProp('Height');
    const patch: Record<string, unknown> = { visible: this.isVisible };
    if (this.parentLayout === 'manual') {
      patch['x'] = this.evalNumProp('X') ?? 0;
      patch['y'] = this.evalNumProp('Y') ?? 0;
    }
    if (w !== null) patch['width'] = w;
    if (h !== null && !isTruthy(this.evalProp('AutoHeight', false))) patch['height'] = h;
    if (this.controlKind === 'TextInput') {
      // Input overrides live in controlInputValues. Reset() immediately falls
      // back to this default even if a parent reads Text before the input renders.
      patch['text'] = toStringVal(this.evalProp('Default', this.evalProp('Value', '')));
    }
    if (this.controlKind === 'Dropdown' && !this.runtime.controlInputValues.has(this.node.name)) {
      const def = this.evalProp('Default', null);
      if (def !== null) patch['selected'] = def;
    }
    this.runtime.updateControlMetrics(this.node.name, patch, true);
    if (this.controlKind === 'Gallery' && this.node.variant === 'VariableHeight' &&
        !this.thisItem && patch['visible'] && h !== null && prev?.height !== h) {
      // Its parent may already have sized itself from this gallery's height.
      queueMicrotask(() => this.runtime.bumpVersion());
    }
  }

  get isMenuIcon(): boolean {
    return this.node.control.startsWith('Classic/Icon') && this.node.properties['Icon']?.trim() === '=Icon.Hamburger';
  }

  get controlKind(): string {
    const c = this.node.control || '';
    if (c.startsWith('GroupContainer')) return 'GroupContainer';
    if (c.startsWith('HtmlViewer')) return 'HtmlViewer';
    if (c.startsWith('Label')) return 'Label';
    if (c.startsWith('Classic/Button') || c.startsWith('Button') || this.isMenuIcon) return 'Button';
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

  private makeScope(): EvalScope {
    return {
      thisItem: this.thisItem,
      thisRecord: this.thisItem,
      parent: this.parentSize,
      self: {
        name: this.node.name,
        properties: this.node.properties,
        metrics: this.runtime.controls.get(this.node.name),
        getProp: (prop: string) => {
          if (prop === 'TemplateHeight' && this.controlKind === 'Gallery') {
            prop = this.isHorizontalGallery ? 'Height' : 'TemplateSize';
          }
          if (this.selfEvalGuard.has(prop)) return '';
          this.selfEvalGuard.add(prop);
          try {
            return this.evalProp(prop, '');
          } finally {
            this.selfEvalGuard.delete(prop);
          }
        },
      },
    };
  }

  evalProp(prop: string, fallback: unknown = null): unknown {
    const raw = this.node.properties[prop];
    if (raw === undefined) return fallback;
    const val = this.runtime.evalFormula(raw, this.makeScope(), `${this.node.name}.${prop}`);
    return val === undefined || val === null ? fallback : val;
  }

  evalNumProp(prop: string): number | null {
    const raw = this.node.properties[prop];
    if (raw === undefined) return null;
    const val = this.runtime.evalFormula(raw, this.makeScope(), `${this.node.name}.${prop}`);
    if (val === null || val === undefined || val === '') return null;
    return toNumber(val);
  }

  get isVisible(): boolean {
    if (this.node.properties['Visible'] === undefined) return true;
    return isTruthy(this.evalProp('Visible', true));
  }

  get isDisabled(): boolean {
    const dm = toStringVal(this.evalProp('DisplayMode', 'Edit'));
    return dm === 'Disabled';
  }

  get canSelect(): boolean {
    return this.inspectMode || (!!this.node.properties['OnSelect'] && this.evalProp('DisplayMode', 'Edit') === 'Edit');
  }

  get inspectLabel(): string | null {
    return this.inspectMode ? 'Inspect ' + this.node.name : null;
  }

  get actionLabel(): string | null {
    if (this.inspectMode) return this.inspectLabel;
    if (!this.canSelect) return null;
    const label = toStringVal(this.evalProp('AccessibleLabel', ''));
    // Keep visible button/label text and embedded HTML as the default accessible name.
    if (label || this.controlKind === 'HtmlViewer' || this.textValue) return label || null;
    return this.tooltipValue || this.node.name;
  }

  get isAutoLayout(): boolean {
    return this.node.variant === 'AutoLayout' || toStringVal(this.evalProp('LayoutMode', '')) === 'auto';
  }

  get layoutDirection(): 'row' | 'column' {
    const dir = toStringVal(this.evalProp('LayoutDirection', 'column'));
    return dir === 'row' ? 'row' : 'column';
  }

  get childParentSize() {
    const measured = this.runtime.controls.get(this.node.name);
    const w = this.evalNumProp('Width') ?? measured?.width ?? this.parentSize.Width;
    const h = this.evalNumProp('Height') ?? measured?.height ?? this.parentSize.Height;
    return { Width: w, Height: h };
  }

  // ---- Layout positioning inside either AutoLayout (Flexbox) or ManualLayout (Absolute) ----
  get baseBoxStyle(): Record<string, string> {
    const s: Record<string, string> = {};
    const w = this.evalNumProp('Width');
    const h = this.evalNumProp('Height');
    const isAutoH = isTruthy(this.evalProp('AutoHeight', false));

    if (this.parentLayout === 'manual') {
      s['position'] = 'absolute';
      const x = this.evalNumProp('X') ?? 0;
      const y = this.evalNumProp('Y') ?? 0;
      s['left'] = `${x}px`;
      s['top'] = `${y}px`;
      if (w !== null) s['width'] = `${w}px`;
      if (h !== null && !isAutoH) s['height'] = `${h}px`;
    } else {
      // Child inside AutoLayout flex container
      const fillPortions = this.evalNumProp('FillPortions');
      const alignIn = toStringVal(this.evalProp('AlignInContainer', ''));
      const minW = this.evalNumProp('LayoutMinWidth');
      const minH = this.evalNumProp('LayoutMinHeight');

      if (minW !== null) s['minWidth'] = `${minW}px`;
      if (minH !== null) s['minHeight'] = `${minH}px`;
      if (alignIn && alignIn !== 'auto') s['alignSelf'] = alignIn;

      // Determine flex-grow vs explicit size along main axis
      if (this.parentDirection === 'row') {
        if (fillPortions !== null && fillPortions > 0) {
          s['flex'] = `${fillPortions} 1 0%`;
        } else if (w !== null) {
          s['flex'] = `0 0 ${w}px`;
          s['width'] = `${w}px`;
        } else if (fillPortions === null) {
          // Power Apps default FillPortions in AutoLayout is 1 when Width isn't set
          s['flex'] = '1 1 0%';
        } else {
          s['flex'] = '0 0 auto';
        }
        if (h !== null && !isAutoH) s['height'] = `${h}px`;
      } else {
        // Parent is vertical column
        if (fillPortions !== null && fillPortions > 0) {
          s['flex'] = `${fillPortions} 1 0%`;
        } else if (isAutoH) {
          s['flex'] = '0 0 auto';
          s['height'] = 'auto';
        } else if (h !== null) {
          s['flex'] = `0 0 ${h}px`;
          s['height'] = `${h}px`;
        } else if (fillPortions === null && this.controlKind === 'GroupContainer') {
          s['flex'] = '1 1 0%';
        } else {
          s['flex'] = '0 0 auto';
        }
        if (w !== null) s['width'] = `${w}px`;
      }
    }

    // Padding
    const pt = this.evalNumProp('PaddingTop');
    const pr = this.evalNumProp('PaddingRight');
    const pb = this.evalNumProp('PaddingBottom');
    const pl = this.evalNumProp('PaddingLeft');
    if (pt !== null) s['paddingTop'] = `${pt}px`;
    if (pr !== null) s['paddingRight'] = `${pr}px`;
    if (pb !== null) s['paddingBottom'] = `${pb}px`;
    if (pl !== null) s['paddingLeft'] = `${pl}px`;

    // Border
    const bt = this.evalNumProp('BorderThickness');
    const bc = toStringVal(this.evalProp('BorderColor', ''));
    const bs = toStringVal(this.evalProp('BorderStyle', 'solid'));
    if (bt !== null && bt > 0) {
      s['border'] = `${bt}px ${bs || 'solid'} ${bc || 'transparent'}`;
    } else if (bt === 0) {
      s['border'] = 'none';
    }

    // Border radius
    const rtl = this.evalNumProp('RadiusTopLeft');
    const rtr = this.evalNumProp('RadiusTopRight');
    const rbr = this.evalNumProp('RadiusBottomRight');
    const rbl = this.evalNumProp('RadiusBottomLeft');
    if (rtl !== null || rtr !== null || rbr !== null || rbl !== null) {
      s['borderRadius'] = `${rtl ?? 0}px ${rtr ?? 0}px ${rbr ?? 0}px ${rbl ?? 0}px`;
    }

    // Shadow
    const shadow = toStringVal(this.evalProp('DropShadow', ''));
    if (shadow && shadow !== 'none') s['boxShadow'] = shadow;

    // Fill
    const fill = toStringVal(this.evalProp('Fill', ''));
    if (fill) s['backgroundColor'] = fill;

    return s;
  }

  get containerStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    if (this.isAutoLayout) {
      s['display'] = 'flex';
      s['flexDirection'] = this.layoutDirection;
      const gap = this.evalNumProp('LayoutGap');
      if (gap !== null) s['gap'] = `${gap}px`;
      const align = toStringVal(this.evalProp('LayoutAlignItems', 'flex-start'));
      if (align) s['alignItems'] = align;
      const justify = toStringVal(this.evalProp('LayoutJustifyContent', 'flex-start'));
      if (justify) s['justifyContent'] = justify;
      if (isTruthy(this.evalProp('LayoutWrap', false))) {
        s['flexWrap'] = 'wrap';
      }
      const ox = toStringVal(this.evalProp('LayoutOverflowX', 'hidden'));
      const oy = toStringVal(this.evalProp('LayoutOverflowY', 'hidden'));
      s['overflowX'] = ox || 'hidden';
      s['overflowY'] = oy || 'hidden';
    } else {
      s['position'] = this.parentLayout === 'manual' ? 'absolute' : 'relative';
      s['overflow'] = 'hidden';
    }
    return s;
  }

  get htmlViewerStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const isAutoH = isTruthy(this.evalProp('AutoHeight', false));
    if (isAutoH) {
      s['height'] = 'auto';
      s['overflow'] = 'visible';
    } else {
      s['overflow'] = 'auto';
    }
    return s;
  }

  get safeHtml(): SafeHtml {
    const html = toStringVal(this.evalProp('HtmlText', ''));
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  get textValue(): string {
    return this.isMenuIcon ? '☰' : toStringVal(this.evalProp('Text', ''));
  }

  get tooltipValue(): string {
    return toStringVal(this.evalProp('Tooltip', ''));
  }

  get labelStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const color = toStringVal(this.evalProp('Color', '#14253B'));
    const sizePt = this.evalNumProp('Size') ?? 10.5;
    const fw = this.evalProp('FontWeight', 400);
    const align = toStringVal(this.evalProp('Align', 'left'));
    const valign = toStringVal(this.evalProp('VerticalAlign', 'center'));
    const font = toStringVal(this.evalProp('Font', ''));

    s['color'] = color;
    s['fontSize'] = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
    s['fontWeight'] = String(fw);
    if (font) s['fontFamily'] = font;
    s['justifyContent'] = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
    s['textAlign'] = align;
    s['alignItems'] = valign;
    if (this.node.properties['OnSelect']) s['cursor'] = 'pointer';
    return s;
  }

  get buttonStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const sizePt = this.evalNumProp('Size') ?? (this.isMenuIcon ? 15 : 10.5);
    const fw = this.evalProp('FontWeight', 600);
    const align = toStringVal(this.evalProp('Align', 'center'));
    const font = toStringVal(this.evalProp('Font', ''));

    let bg = toStringVal(this.evalProp('Fill', this.isMenuIcon ? 'transparent' : '#14253B'));
    let fg = toStringVal(this.evalProp('Color', this.isMenuIcon ? '#14253B' : '#FFFFFF'));

    if (this.isDisabled) {
      bg = toStringVal(this.evalProp('DisabledFill', '#C9D1DC'));
      fg = toStringVal(this.evalProp('DisabledColor', '#FFFFFF'));
      const dbc = toStringVal(this.evalProp('DisabledBorderColor', ''));
      if (dbc && s['border'] && s['border'] !== 'none') {
        const bt = this.evalNumProp('BorderThickness') ?? 1;
        s['border'] = `${bt}px solid ${dbc}`;
      }
    } else if (this.pressed) {
      bg = toStringVal(this.evalProp('PressedFill', bg));
      fg = toStringVal(this.evalProp('PressedColor', fg));
    } else if (this.hovered) {
      bg = toStringVal(this.evalProp('HoverFill', bg));
      fg = toStringVal(this.evalProp('HoverColor', fg));
    }

    s['backgroundColor'] = bg;
    s['color'] = fg;
    s['fontSize'] = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
    s['fontWeight'] = String(fw);
    if (font) s['fontFamily'] = font;
    s['justifyContent'] = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
    if (!s['height']) s['height'] = '40px';
    if (!s['paddingLeft'] && align === 'center') {
      s['paddingLeft'] = '12px';
      s['paddingRight'] = '12px';
    }
    return s;
  }

  // ---- Gallery ----
  get galleryItems(): Record<string, unknown>[] {
    const items = this.evalProp('Items', []);
    if (!Array.isArray(items)) return [];
    return items.map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : { Value: x }));
  }

  get isHorizontalGallery(): boolean {
    return this.node.variant === 'Horizontal';
  }

  get galleryStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const showScroll = isTruthy(this.evalProp('ShowScrollbar', true));
    const wrapCount = this.evalNumProp('WrapCount') ?? 1;
    if (wrapCount > 1) {
      s['display'] = 'grid';
      s['gridTemplateColumns'] = `repeat(${wrapCount}, minmax(0, 1fr))`;
      const pad = this.evalNumProp('TemplatePadding') ?? 0;
      if (pad > 0) s['gap'] = `${pad}px`;
    } else {
      s['display'] = 'flex';
      s['flexDirection'] = this.isHorizontalGallery ? 'row' : 'column';
    }
    s['overflowY'] = showScroll && !this.isHorizontalGallery ? 'auto' : 'hidden';
    s['overflowX'] = showScroll && this.isHorizontalGallery ? 'auto' : 'hidden';
    return s;
  }

  get galleryTemplateSize(): number {
    return this.evalNumProp('TemplateSize') ?? 64;
  }

  get galleryTemplateParentSize() {
    const measured = this.runtime.controls.get(this.node.name);
    const w = this.evalNumProp('Width') ?? measured?.width ?? this.parentSize.Width;
    const h = this.evalNumProp('Height') ?? measured?.height ?? this.parentSize.Height;
    const tpl = this.galleryTemplateSize;
    const wrapCount = this.evalNumProp('WrapCount') ?? 1;
    const tplW = this.isHorizontalGallery ? tpl : Math.floor(w / Math.max(1, wrapCount));
    const tplH = this.isHorizontalGallery ? h : tpl;
    return {
      Width: w,
      Height: h,
      TemplateWidth: tplW,
      TemplateHeight: tplH,
    };
  }

  galleryItemStyle(item: Record<string, unknown>): Record<string, string> {
    const tpl = this.galleryTemplateSize;
    const pad = this.evalNumProp('TemplatePadding') ?? 0;
    if (this.isHorizontalGallery) {
      return { width: `${tpl}px`, height: '100%', padding: `${pad}px` };
    }
    let height = tpl;
    if (this.node.variant === 'VariableHeight') {
      // Absolutely positioned children do not give CSS auto-height a size.
      // Evaluate each visible child's bottom in the current row's scope.
      const parent = this.galleryTemplateParentSize;
      for (const child of this.node.children) {
        const scope = { parent, self: child, thisItem: item, thisRecord: item };
        const value = (key: string) =>
          this.runtime.evalFormula(child.properties[key], scope, child.name + '.' + key);
        if (child.properties['Visible'] && !isTruthy(value('Visible'))) continue;
        const y = child.properties['Y'] ? toNumber(value('Y')) : 0;
        const h = child.properties['Height'] ? toNumber(value('Height')) : 0;
        if (Number.isFinite(y + h)) height = Math.max(height, y + h);
      }
    }
    return { width: '100%', height: `${height}px`, padding: `${pad}px` };
  }

  // ---- TextInput ----
  get isMultiLine(): boolean {
    return toStringVal(this.evalProp('Mode', 'SingleLine')) === 'MultiLine';
  }

  get inputType(): string {
    return toStringVal(this.evalProp('Mode', 'SingleLine')) === 'Password' ? 'password' : 'text';
  }

  get hintTextValue(): string {
    return toStringVal(this.evalProp('HintText', this.evalProp('Placeholder', '')));
  }

  get inputTextValue(): string {
    if (this.runtime.controlInputValues.has(this.node.name)) {
      return toStringVal(this.runtime.controlInputValues.get(this.node.name));
    }
    return toStringVal(this.evalProp('Default', this.evalProp('Value', '')));
  }

  get inputStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const sizePt = this.evalNumProp('Size') ?? 10.5;
    s['fontSize'] = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
    s['color'] = toStringVal(this.evalProp('Color', '#14253B'));
    s['backgroundColor'] = toStringVal(this.evalProp('Fill', '#FFFFFF'));
    if (!s['border']) {
      s['border'] = `1px solid ${toStringVal(this.evalProp('BorderColor', '#B8C2CF'))}`;
    }
    if (!s['borderRadius']) s['borderRadius'] = '6px';
    if (!s['paddingLeft']) s['paddingLeft'] = '10px';
    if (!s['paddingRight']) s['paddingRight'] = '10px';
    if (!s['paddingTop']) s['paddingTop'] = this.isMultiLine ? '8px' : '4px';
    if (!s['paddingBottom']) s['paddingBottom'] = this.isMultiLine ? '8px' : '4px';
    return s;
  }

  // ---- Dropdown ----
  get dropdownItems(): Record<string, unknown>[] {
    const items = this.evalProp('Items', []);
    if (!Array.isArray(items)) return [];
    return items.map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : { Value: x }));
  }

  formatDropdownOption(item: Record<string, unknown>): string {
    if (this.node.properties['ItemDisplayText']) {
      const val = this.runtime.evalFormula(
        this.node.properties['ItemDisplayText'],
        { ...this.makeScope(), thisItem: item, thisRecord: item },
        `${this.node.name}.ItemDisplayText`
      );
      return toStringVal(val);
    }
    return toStringVal(item['Label'] ?? item['T'] ?? item['Title'] ?? item['Value'] ?? item['Key'] ?? '');
  }

  get selectedDropdownIndex(): number {
    const items = this.dropdownItems;
    if (items.length === 0) return 0;
    const current =
      this.runtime.controlInputValues.get(this.node.name) ??
      this.evalProp('Default', null);
    if (current && typeof current === 'object') {
      const rec = current as Record<string, unknown>;
      const key = rec['Key'] ?? rec['K'] ?? rec['Value'];
      const idx = items.findIndex((it) => (it['Key'] ?? it['K'] ?? it['Value']) === key);
      if (idx >= 0) return idx;
    } else if (current !== null && current !== undefined) {
      const idx = items.findIndex((it) => (it['Key'] ?? it['K'] ?? it['Value'] ?? it['Label']) === current);
      if (idx >= 0) return idx;
    }
    return 0;
  }

  get dropdownStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const sizePt = this.evalNumProp('Size') ?? 10;
    s['fontSize'] = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
    s['color'] = toStringVal(this.evalProp('Color', '#14253B'));
    s['backgroundColor'] = toStringVal(this.evalProp('Fill', '#FFFFFF'));
    if (!s['border']) {
      s['border'] = `1px solid ${toStringVal(this.evalProp('BorderColor', '#B8C2CF'))}`;
    }
    if (!s['borderRadius']) s['borderRadius'] = '4px';
    s['padding'] = '0 10px';
    if (!s['height']) s['height'] = '36px';
    return s;
  }

  // ---- Image / Rect / CheckBox / PDF ----
  get imageSrc(): string {
    return toStringVal(this.evalProp('Image', ''));
  }

  get imageStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    s['objectFit'] = toStringVal(this.evalProp('ImagePosition', 'contain'));
    if (this.node.properties['OnSelect']) s['cursor'] = 'pointer';
    return s;
  }

  get rectStyle(): Record<string, string> {
    return { ...this.baseBoxStyle };
  }

  get checkboxValue(): boolean {
    if (this.runtime.controlInputValues.has(this.node.name)) {
      return isTruthy(this.runtime.controlInputValues.get(this.node.name));
    }
    return isTruthy(this.evalProp('Default', false));
  }

  get checkboxStyle(): Record<string, string> {
    const s = { ...this.baseBoxStyle };
    const sizePt = this.evalNumProp('Size') ?? 10.5;
    s['fontSize'] = `${(sizePt * PT_TO_PX).toFixed(2)}px`;
    s['color'] = toStringVal(this.evalProp('Color', '#14253B'));
    return s;
  }

  get pdfStyle(): Record<string, string> {
    return { ...this.baseBoxStyle };
  }

  // ---- Events ----
  // Native buttons and inputs already handle activation. Never handle their keys on a parent.
  onActivationKey(ev: KeyboardEvent) {
    if (ev.target !== ev.currentTarget || ev.defaultPrevented || ev.isComposing ||
        ev.altKey || ev.ctrlKey || ev.metaKey || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    const el = ev.currentTarget as HTMLElement;
    if (el.tabIndex !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!ev.repeat) el.click();
  }

  onInspectClick(ev: MouseEvent) {
    if (!this.inspectMode) return;
    // A click on checkbox text is forwarded to its native input by the label.
    if (ev.target instanceof Element && ev.target.closest('.pa-ctrl') !== this.hostEl?.nativeElement) return;
    ev.stopPropagation();
    ev.preventDefault();
    this.inspectSelect.emit(this.node);
  }

  onControlSelect(ev: MouseEvent) {
    if (this.inspectMode) return this.onInspectClick(ev);
    if (!this.canSelect || ev.defaultPrevented) return;
    if (ev.target !== ev.currentTarget && ev.target instanceof Element &&
        ev.target.closest('a[href], button, input, select, textarea')) return;
    ev.stopPropagation();
    this.runtime.evalAction(this.node.properties['OnSelect'], this.makeScope(), `${this.node.name}.OnSelect`);
  }

  onTextInput(ev: Event) {
    const val = (ev.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.runtime.setControlValue(this.node.name, val);
    if (this.node.properties['OnChange']) {
      this.runtime.evalAction(this.node.properties['OnChange'], this.makeScope(), `${this.node.name}.OnChange`);
    }
  }

  onDropdownChange(ev: Event) {
    const idx = Number((ev.target as HTMLSelectElement).value);
    const chosen = this.dropdownItems[idx] ?? null;
    this.runtime.setControlValue(this.node.name, chosen);
    this.runtime.updateControlMetrics(this.node.name, { selected: chosen }, true);
    if (this.node.properties['OnChange']) {
      this.runtime.evalAction(this.node.properties['OnChange'], this.makeScope(), `${this.node.name}.OnChange`);
    }
  }

  onCheckboxChange(ev: Event) {
    const checked = (ev.target as HTMLInputElement).checked;
    this.runtime.setControlValue(this.node.name, checked);
    const actionProp = checked ? 'OnCheck' : 'OnUncheck';
    if (this.node.properties[actionProp]) {
      this.runtime.evalAction(this.node.properties[actionProp], this.makeScope(), `${this.node.name}.${actionProp}`);
    }
  }
}
