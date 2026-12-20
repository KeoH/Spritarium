// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '../../core/i18n/i18n.service';
import { EditorStoreService } from '../../core/services/editor-store.service';
import { RecentProjectEntry, RecentProjectsService } from '../../core/services/recent-projects.service';
import { WelcomeScreenComponent } from './welcome-screen.component';

function makeEntry(i: number, filePath?: string): RecentProjectEntry {
  return {
    key: filePath ?? `local:p${i}`,
    projectId: `p${i}`,
    name: `Proj_${i}`,
    filePath,
    width: 32,
    height: 32,
    frameCount: i === 1 ? 1 : 3,
    lastOpenedAt: 1000 + i,
    hasLocalSnapshot: true,
  };
}

describe('WelcomeScreenComponent', () => {
  let store: EditorStoreService;
  let i18n: I18nService;
  let recents: RecentProjectsService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    store = TestBed.inject(EditorStoreService);
    i18n = TestBed.inject(I18nService);
    recents = TestBed.inject(RecentProjectsService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('renders empty state, start actions, EN/ES strings, and recovery banner flows', async () => {
    const fixture = TestBed.createComponent(WelcomeScreenComponent);
    const cmp = fixture.componentInstance;
    const newSpy = vi.fn();
    cmp.openNewProject.subscribe(newSpy);

    store.pendingRecovery.set({
      projectName: 'Crashed_Hero',
      width: 32,
      height: 32,
      filePath: null,
      savedAt: Date.now(),
    });
    fixture.detectChanges();

    expect(cmp.formatSavedTime(Date.now())).toBeTruthy();

    // Restore failure shows error banner
    vi.spyOn(store, 'restoreAutosaveRecovery').mockResolvedValueOnce(false);
    await cmp.onRestoreRecovery();
    expect(cmp.errorState()?.message).toContain('Could not restore');

    // Spanish restore failure + dismiss
    i18n.setLanguage('es');
    vi.spyOn(store, 'restoreAutosaveRecovery').mockResolvedValueOnce(false);
    await cmp.onRestoreRecovery();
    expect(cmp.errorState()?.message).toContain('No se pudo restaurar');

    const dismissSpy = vi.spyOn(store, 'dismissAutosaveRecovery').mockResolvedValue();
    await cmp.onDismissRecovery();
    expect(dismissSpy).toHaveBeenCalledTimes(1);

    // Open project & demo actions
    const openSpy = vi.spyOn(store, 'openProjectViaDialog').mockResolvedValue(false);
    await cmp.onOpenProject();
    expect(openSpy).toHaveBeenCalledTimes(1);

    const demoSpy = vi.spyOn(store, 'loadDemoProject').mockImplementation(() => {});
    cmp.onOpenDemo();
    expect(demoSpy).toHaveBeenCalledTimes(1);

    (fixture.nativeElement.querySelector('.start-action') as HTMLButtonElement).click();
    expect(newSpy).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('handles >10 recents, tooltips, EN/ES location labels, open error, remove, and clear', async () => {
    const list: RecentProjectEntry[] = [];
    for (let i = 1; i <= 12; i++) {
      list.push(makeEntry(i, i % 2 === 0 ? `/home/keoh/Sprites/p${i}.json` : undefined));
    }
    recents.entries.set(list);

    const fixture = TestBed.createComponent(WelcomeScreenComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    expect(cmp.visibleEntries()).toHaveLength(10);
    cmp.showAll.set(true);
    fixture.detectChanges();
    expect(cmp.visibleEntries()).toHaveLength(12);

    // Location & tooltip in EN and ES
    expect(cmp.formatLocation(list[0])).toContain('1 frame');
    expect(cmp.formatLocation(list[2])).toContain('3 frames');
    expect(cmp.formatLocation(list[1])).toBe('~/Sprites');
    expect(cmp.buildTooltip(list[1])).toContain('/home/keoh/Sprites/p2.json');
    expect(cmp.buildTooltip(list[0])).toContain('stored locally');

    i18n.setLanguage('es');
    expect(cmp.formatLocation(list[0])).toContain('1 fotograma');
    expect(cmp.formatLocation(list[2])).toContain('3 fotogramas');
    expect(cmp.buildTooltip(list[0])).toContain('guardado localmente');

    // Open recent failure sets errorState with entryKey
    vi.spyOn(store, 'openRecentProject').mockResolvedValueOnce({ ok: false });
    await cmp.onOpenRecent(list[0]);
    expect(cmp.errorState()?.entryKey).toBe(list[0].key);

    // Remove entry clears matching error
    cmp.onRemoveEntry(list[0].key);
    expect(cmp.errorState()).toBeNull();
    expect(recents.entries()).toHaveLength(11);

    // Failed entry removal helper
    cmp.errorState.set({ message: 'err', entryKey: list[1].key });
    cmp.removeFailedEntry(list[1].key);
    expect(cmp.errorState()).toBeNull();
    expect(recents.entries()).toHaveLength(10);

    // Clear all recents
    cmp.onClearRecents();
    expect(recents.entries()).toHaveLength(0);
    expect(cmp.showAll()).toBe(false);
    fixture.destroy();
  });
});
