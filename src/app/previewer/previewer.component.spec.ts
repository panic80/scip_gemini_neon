import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { PreviewerComponent } from './previewer.component';

describe('Preview notifications', () => {
  it('keeps notices outside the app and moves focus when each native button is activated', () => {
    TestBed.configureTestingModule({ providers: [{ provide: HttpClient, useValue: {} }] });
    const fixture = TestBed.createComponent(PreviewerComponent);
    const component = fixture.componentInstance;
    vi.spyOn(component, 'loadProject').mockImplementation(() => undefined);
    fixture.detectChanges();
    component.runtime.evalAction('=Notify("First"); Notify("Second", NotificationType.Warning)');
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const stack = root.querySelector<HTMLElement>('.pa-notify-stack')!;
    const area = root.querySelector('main')!;
    expect(stack.getAttribute('role')).toBe('status');
    expect(area.contains(stack)).toBe(false);
    expect(stack.nextElementSibling?.contains(area)).toBe(true);
    const buttons = stack.querySelectorAll('button');
    expect(buttons.length).toBe(2);
    expect(buttons[0].tabIndex).toBe(0);
    expect(buttons[0].getAttribute('aria-label')).toBe('Dismiss notification');
    expect(root.querySelector('#' + buttons[0].getAttribute('aria-describedby'))?.textContent).toBe('Second');

    buttons[0].focus();
    buttons[0].click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(buttons[1]);
    expect(stack.querySelectorAll('button').length).toBe(1);
    buttons[1].click();
    fixture.detectChanges();
    expect(stack.querySelectorAll('button').length).toBe(0);
    expect(document.activeElement).toBe(area);
  });
});

describe('Preview inspector', () => {
  function openInspector() {
    TestBed.configureTestingModule({ providers: [{ provide: HttpClient, useValue: {} }] });
    const fixture = TestBed.createComponent(PreviewerComponent);
    const component = fixture.componentInstance;
    vi.spyOn(component, 'loadProject').mockImplementation(() => undefined);
    component.project = {
      app: {
        sourceFile: 'App.pa.yaml', properties: {}, startScreen: '=scrTestIntro',
        formulas: '=tstOn = LookUp(colSettings, Key = "TestMode").Value = "true";',
        onStart: '=ClearCollect(colSettings, \'G4xG8 Settings\')',
      },
      screens: ['scrTestIntro', 'scrARIGuidedCalendar'].map(name => ({
        name, group: 'app', sourceFile: name + '.pa.yaml', properties: {}, children: [],
      })),
      components: {}, loadedAt: '',
    };
    component.inspectorOpen = true;
    component.loading = false;
    fixture.detectChanges();
    component.resetState();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const click = (label: string) => {
      const button = Array.from(root.querySelectorAll('aside button')).find(b => b.textContent.trim() === label);
      expect(button, label).toBeDefined();
      (button as HTMLButtonElement).click();
      fixture.detectChanges();
    };
    const select = () => {
      component.onSelectControl({ name: 'SampleLabel', control: 'Label', children: [], properties: { Text: '="Sample"' } });
      fixture.detectChanges();
      expect(root.querySelector('aside')?.textContent).toContain('SampleLabel');
    };
    return { fixture, component, root, click, select };
  }

  it('keeps the state actions, selected control and diagnostics connected to the canvas', () => {
    const { component, click, select, root } = openInspector();
    click('Lang: EN');
    expect(component.runtime.vars.get('varDOALanguage')).toBe('FR');
    click('TestMode: true');
    expect(component.runtime.evalNamedFormula('tstOn')).toBe(false);
    click('varTstFb: false');
    expect(component.runtime.vars.get('varTstFb')).toBe(true);
    click('Log (0)');
    expect(component.inspTab).toBe('diag');
    expect(root.querySelector('aside')?.textContent).toContain('Zero formula evaluation errors.');
    select();
    expect(component.inspTab).toBe('control');
    click('State');
    expect(root.querySelector('aside')?.textContent).toContain('scrTestIntro.pa.yaml');
  });

  it('drops the previous control on Power Fx navigation and on a fresh YAML load', () => {
    const { fixture, component, select, root } = openInspector();
    select();
    component.runtime.evalAction('=Navigate(scrARIGuidedCalendar)');
    fixture.detectChanges();
    expect(component.currentScreen?.name).toBe('scrARIGuidedCalendar');
    expect(root.querySelector('aside')?.textContent).not.toContain('SampleLabel');
    select();
    component.resetState();
    fixture.detectChanges();
    expect(root.querySelector('aside')?.textContent).not.toContain('SampleLabel');
  });
});
