import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlankProject } from '../utils/demo-project';
import { EditorStoreService } from './editor-store.service';
import { FileIoService } from './file-io.service';
import {
  formatRecentDirectory,
  RecentProjectsService,
} from './recent-projects.service';

describe('RecentProjectsService, Welcome Flow & Unsaved Changes', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('formats parent directories cleanly with ~ shorthand like VS Code', () => {
    expect(
      formatRecentDirectory('/home/keoh/Proyectos/hero.spritarium.json', '/home/keoh')
    ).toBe('~/Proyectos');
    expect(
      formatRecentDirectory('/home/keoh/hero.spritarium.json', '/home/keoh/')
    ).toBe('~');
    expect(
      formatRecentDirectory('/home/keoh/Proyectos/php/slime.spritarium.json', null)
    ).toBe('~/Proyectos/php');
    expect(
      formatRecentDirectory('C:\\Users\\alex\\Sprites\\boss.spritarium.json', 'C:\\Users\\alex')
    ).toBe('~/Sprites');
  });

  it('starts on the welcome screen without auto-loading the example project', () => {
    const store = TestBed.inject(EditorStoreService);
    const recents = TestBed.inject(RecentProjectsService);

    expect(store.hasActiveProject()).toBe(false);
    expect(store.hasUnsavedChanges()).toBe(false);
    expect(store.project().name).not.toBe('Heroe_Slime');
    expect(recents.entries().length).toBe(0);
  });

  it('does not auto-save edits, tracks unsaved changes across undo/redo, and clears dirty flag only on explicit save', async () => {
    const fileIo = TestBed.inject(FileIoService);
    const saveSpy = vi
      .spyOn(fileIo, 'saveProjectFile')
      .mockResolvedValueOnce({ saved: false })
      .mockResolvedValueOnce({
        saved: true,
        filePath: '/home/keoh/Proyectos/hero.spritarium.json',
      });

    const store = TestBed.inject(EditorStoreService);
    const recents = TestBed.inject(RecentProjectsService);

    // Brand-new project starts clean and is NOT auto-added to recents before saving
    store.newProject('Hero_Idle', 32, 32);
    expect(store.hasActiveProject()).toBe(true);
    expect(store.hasUnsavedChanges()).toBe(false);
    expect(recents.entries().length).toBe(0);

    // Making an edit marks the project dirty without calling saveProjectFile
    store.addLayer('Espada');
    expect(store.hasUnsavedChanges()).toBe(true);
    expect(saveSpy).not.toHaveBeenCalled();

    // Undoing back to the initial clean state clears hasUnsavedChanges
    store.undo();
    expect(store.hasUnsavedChanges()).toBe(false);

    // Redoing restores the unsaved state
    store.redo();
    expect(store.hasUnsavedChanges()).toBe(true);

    // Cancelling the Save dialog keeps hasUnsavedChanges = true
    expect(await store.saveCurrentProject(false)).toBe(false);
    expect(store.hasUnsavedChanges()).toBe(true);
    expect(recents.entries().length).toBe(0);

    // Completing an explicit Save clears hasUnsavedChanges and records the project in recents
    expect(await store.saveCurrentProject(false)).toBe(true);
    expect(store.hasUnsavedChanges()).toBe(false);
    expect(store.currentFilePath()).toBe('/home/keoh/Proyectos/hero.spritarium.json');
    expect(recents.entries().length).toBe(1);
    expect(recents.entries()[0].name).toBe('Hero_Idle');

    // Undoing past the saved state marks dirty; branching history cannot restore clean state
    store.undo();
    expect(store.hasUnsavedChanges()).toBe(true);
    store.addFrame(false);
    expect(store.hasUnsavedChanges()).toBe(true);
    store.undo();
    expect(store.hasUnsavedChanges()).toBe(true);

    // Non-undoable rename marks dirty too
    store.renameProject('Hero_Renamed');
    expect(store.hasUnsavedChanges()).toBe(true);

    // Returning to welcome clears active project & dirty flag
    store.closeProjectToWelcome();
    expect(store.hasActiveProject()).toBe(false);
    expect(store.hasUnsavedChanges()).toBe(false);
  });

  it('orders recents most-recent-first, deduplicates local drafts when saved to disk, and supports removal', async () => {
    const recents = TestBed.inject(RecentProjectsService);

    const first = createBlankProject('Hero_Idle', 32, 32);
    await recents.recordProject(first, null);
    expect(recents.entries().length).toBe(1);

    // Saving the same project to disk replaces its local entry instead of duplicating it
    await recents.recordProject(first, '/home/keoh/Proyectos/hero.spritarium.json');
    expect(recents.entries().length).toBe(1);
    expect(recents.entries()[0].filePath).toBe('/home/keoh/Proyectos/hero.spritarium.json');

    const second = createBlankProject('Boss_Walk', 64, 64);
    await recents.recordProject(second, '/home/keoh/Proyectos/boss.spritarium.json');
    expect(recents.entries().map((e) => e.name)).toEqual(['Boss_Walk', 'Hero_Idle']);

    recents.removeEntry('/home/keoh/Proyectos/boss.spritarium.json');
    expect(recents.entries().map((e) => e.name)).toEqual(['Hero_Idle']);
  });

  it('allows explicitly opening the example project without polluting recents', async () => {
    const store = TestBed.inject(EditorStoreService);
    const recents = TestBed.inject(RecentProjectsService);

    store.loadDemoProject();
    await Promise.resolve();

    expect(store.hasActiveProject()).toBe(true);
    expect(store.hasUnsavedChanges()).toBe(false);
    expect(store.project().name).toBe('Heroe_Slime');
    expect(recents.entries().length).toBe(0);
  });
});
