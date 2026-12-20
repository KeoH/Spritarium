// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { ToolbarComponent } from './toolbar.component';

describe('ToolbarComponent', () => {
  let store: EditorStoreService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    store.newProject('Toolbar_Test', 16, 16);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('renders all tool buttons, switches active tool, commits floating selection, and swaps colors', () => {
    const fixture = TestBed.createComponent(ToolbarComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const toolButtons = el.querySelectorAll<HTMLButtonElement>('.tool-btn');
    expect(toolButtons.length).toBe(15);

    const commitSpy = vi.spyOn(store, 'commitFloatingSelection');
    const comp = fixture.componentInstance;

    // Selecting 'select' should NOT commit floating selection
    comp.selectTool('select');
    fixture.detectChanges();
    expect(store.activeTool()).toBe('select');
    expect(commitSpy).not.toHaveBeenCalled();

    // Clicking a drawing button commits floating selection and sets aria-pressed
    toolButtons[0].click();
    fixture.detectChanges();
    expect(store.activeTool()).toBe('pencil');
    expect(commitSpy).toHaveBeenCalledWith(true);
    expect(toolButtons[0].getAttribute('aria-pressed')).toBe('true');

    // Color swatches and swap button
    store.primaryColor.set('#ff0000');
    store.secondaryColor.set('#00ff00');
    fixture.detectChanges();
    (el.querySelector('.swap-btn') as HTMLButtonElement).click();
    expect(store.primaryColor()).toBe('#00ff00');
    expect(store.secondaryColor()).toBe('#ff0000');

    (el.querySelector('.swatch.primary') as HTMLButtonElement).click();
    expect(store.primaryColor()).toBe('#ff0000');
    (el.querySelector('.swatch.secondary') as HTMLButtonElement).click();
    expect(store.primaryColor()).toBe('#00ff00');

    fixture.destroy();
  });
});
