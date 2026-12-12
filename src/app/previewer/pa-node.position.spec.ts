import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { PowerFxRuntime } from '../../previewer/powerfx/runtime';
import { PaNodeComponent } from './pa-node.component';

it('exposes a manually positioned panel to sibling formulas even when only its offset changes', () => {
  const runtime = new PowerFxRuntime();
  const fixture = TestBed.createComponent(PaNodeComponent);
  fixture.componentRef.setInput('runtime', runtime);
  fixture.componentRef.setInput('node', {
    name: 'panel', control: 'HtmlViewer@2.1.0', children: [],
    properties: { X: '=Parent.Width - 320', Y: '=Parent.Height - 140', Width: '=300', Height: '=120' },
  });
  for (const [Width, Height] of [[1366, 768], [390, 844]]) {
    fixture.componentRef.setInput('parentSize', { Width, Height });
    fixture.detectChanges();
    expect(runtime.evalFormula('=panel.X + panel.Width')).toBe(Width - 20);
    expect(runtime.evalFormula('=panel.Y + panel.Height')).toBe(Height - 20);
  }
});
