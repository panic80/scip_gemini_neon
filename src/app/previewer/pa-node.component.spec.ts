import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { PowerFxRuntime } from '../../previewer/powerfx/runtime';
import { PaControlNode } from '../../previewer/types';
import { PaNodeComponent } from './pa-node.component';

function control(control: string, properties: Record<string, string> = {}, children: PaControlNode[] = []): PaControlNode {
  return { control, name: control.replace('/', ''), properties, children };
}

function render(node: PaControlNode, inspect = false) {
  const runtime = new PowerFxRuntime();
  const action = vi.spyOn(runtime, 'evalAction');
  const fixture = TestBed.createComponent(PaNodeComponent);
  const inspected = vi.fn();
  fixture.componentInstance.inspectSelect.subscribe(inspected);
  fixture.componentRef.setInput('node', node);
  fixture.componentRef.setInput('runtime', runtime);
  fixture.componentRef.setInput('inspectMode', inspect);
  fixture.detectChanges();
  return { fixture, action, inspected, runtime, el: fixture.nativeElement.querySelector('.pa-ctrl') as HTMLElement };
}

function key(el: HTMLElement, value: string, repeat = false) {
  const event = new KeyboardEvent('keydown', { key: value, repeat, bubbles: true, cancelable: true });
  el.dispatchEvent(event);
  return event;
}

describe('Money screen preview layout', () => {
  it('uses logical border-box widths when the preview is zoomed and observes remounted controls', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { callbacks.push(callback); }
      observe() { /* the test delivers the browser's measurement below */ }
      disconnect = disconnect;
    });
    try {
      const { runtime, fixture, el } = render(control('GroupContainer', { Visible: '=!varHidden' }));
      const entry = { target: el, borderBoxSize: [{ inlineSize: 1096, blockSize: 270 }] };
      callbacks[0]([entry as unknown as ResizeObserverEntry], {} as ResizeObserver);
      expect(runtime.controls.get('GroupContainer')?.width).toBe(1096);
      runtime.evalAction('=Set(varHidden, true)');
      fixture.componentRef.setInput('renderTick', runtime.version);
      fixture.detectChanges();
      expect(disconnect).toHaveBeenCalled();
      runtime.evalAction('=Set(varHidden, false)');
      fixture.componentRef.setInput('renderTick', runtime.version);
      fixture.detectChanges();
      expect(callbacks).toHaveLength(2);
      fixture.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('measures the expanded child in its own row, without reserving space for hidden details', () => {
    const panel = control('Rectangle', {
      Y: '=Parent.TemplateHeight', Height: '=ThisItem.More', Visible: '=ThisItem.Open',
    });
    const gallery = control('Gallery', {
      TemplateSize: '=82', Items: '=Table({Open: true, More: 196}, {Open: false, More: 196})',
      Height: '=CountRows(Self.AllItems) * Self.TemplateHeight + 196',
    }, [panel]);
    gallery.variant = 'VariableHeight';
    const { el, runtime } = render(gallery);
    expect(el.style.height).toBe('360px');
    const rows = el.querySelectorAll<HTMLElement>('.pa-gallery-item');
    expect(Array.from(rows, row => row.style.height)).toEqual(['278px', '82px']);
    expect(runtime.diagnostics).toEqual([]);
  });

  it('restores search defaults before the next render', () => {
    const { el, runtime } = render(control('Classic/TextInput', { Default: '="original"' }));
    (el as HTMLInputElement).value = 'test account';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    expect(runtime.evalFormula('=ClassicTextInput.Text')).toBe('test account');
    runtime.evalAction('=Reset(ClassicTextInput)');
    expect(runtime.evalFormula('=ClassicTextInput.Text')).toBe('original');
  });

  it('exposes the compact menu as an actionable, named button', () => {
    const { el, runtime } = render(control('Classic/Icon@2.5.0', {
      Icon: '=Icon.Hamburger', AccessibleLabel: '="Menu"', OnSelect: '=Set(varNavOpen,true)',
    }));
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('aria-label')).toBe('Menu');
    el.click();
    expect(runtime.vars.get('varNavOpen')).toBe(true);
  });
});

describe('Preview control activation', () => {
  it.each(['Label', 'Rectangle', 'Image', 'HtmlViewer'])('activates a %s once per click or keyboard press', kind => {
    const { el, action, runtime } = render(control(kind, {
      OnSelect: '=Set(wasSelected, true)', AccessibleLabel: '="Choose receipt"',
    }));
    expect(el.getAttribute('role')).toBe('button');
    expect(el.getAttribute('aria-label')).toBe('Choose receipt');
    expect(el.tabIndex).toBe(0);
    el.focus();
    expect(document.activeElement).toBe(el);
    expect(key(el, 'Tab').defaultPrevented).toBe(false);
    expect(key(el, 'Enter').defaultPrevented).toBe(true);
    key(el, 'Enter', true);
    expect(action).toHaveBeenCalledTimes(1);
    expect(runtime.vars.get('wasSelected')).toBe(true);
    expect(key(el, ' ').defaultPrevented).toBe(true);
    expect(action).toHaveBeenCalledTimes(2);
    el.click();
    expect(action).toHaveBeenCalledTimes(3);
  });

  it.each(['Label', 'Rectangle', 'Image', 'HtmlViewer', 'Gallery', 'GroupContainer', 'PDFViewer', 'ModernAttachments', 'Other'])(
    'keeps the passive %s out of the tab order except when inspecting', kind => {
      const { fixture, el, action, inspected } = render(control(kind));
      expect(el.hasAttribute('tabindex')).toBe(false);
      expect(el.hasAttribute('role')).toBe(false);
      expect(key(el, ' ').defaultPrevented).toBe(false);
      fixture.componentRef.setInput('inspectMode', true);
      fixture.detectChanges();
      expect(el.tabIndex).toBe(0);
      expect(el.getAttribute('aria-label')).toBe('Inspect ' + kind);
      key(el, 'Enter');
      expect(inspected).toHaveBeenCalledTimes(1);
      expect(action).not.toHaveBeenCalled();
      fixture.componentRef.setInput('inspectMode', false);
      fixture.detectChanges();
      expect(el.hasAttribute('tabindex')).toBe(false);
    },
  );

  it.each(['Disabled', 'View'])('prevents both selection paths when the control is %s', mode => {
    const { el, action } = render(control('Image', { DisplayMode: '=DisplayMode.' + mode, OnSelect: '=Set(hit, true)' }));
    expect(el.hasAttribute('tabindex')).toBe(false);
    el.click();
    key(el, 'Enter');
    expect(action).not.toHaveBeenCalled();
  });

  it('ignores native link activation inside an HTML action', () => {
    const { el, action } = render(control('HtmlViewer', {
      HtmlText: '="<a href=""#details"">Details</a> <b>Receipt</b>"', OnSelect: '=Set(hit, true)',
    }));
    const link = el.querySelector('a')!;
    expect(key(link, 'Enter').defaultPrevented).toBe(false);
    link.click();
    expect(action).not.toHaveBeenCalled();
    el.querySelector('b')!.click();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('keeps the native button as the only activation target inside an inspected group', () => {
    const button = control('Classic/Button', { Text: '="Review"', OnSelect: '=Set(hit, true)' });
    const { el, inspected, action } = render(control('GroupContainer', {}, [button]), true);
    const child = el.querySelector('button')!;
    expect(key(child, ' ').defaultPrevented).toBe(false);
    expect(inspected).not.toHaveBeenCalled();
    child.click();
    expect(inspected).toHaveBeenCalledExactlyOnceWith(button);
    expect(action).not.toHaveBeenCalled();
  });

  it('inspects a checkbox label exactly once without toggling the value', () => {
    const box = control('Classic/CheckBox', { Text: '="Confirm"', OnCheck: '=Set(hit, true)' });
    const { el, inspected, action } = render(control('GroupContainer', {}, [box]), true);
    el.querySelector('span')!.click();
    expect(inspected).toHaveBeenCalledExactlyOnceWith(box);
    expect(el.querySelector('input')!.checked).toBe(false);
    expect(action).not.toHaveBeenCalled();
  });
});
