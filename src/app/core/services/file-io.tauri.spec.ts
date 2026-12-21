// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBlankProject } from '../utils/demo-project';

const invokeMock = vi.fn();
const saveMock = vi.fn();
const openMock = vi.fn();
const writeTextFileMock = vi.fn();
const readTextFileMock = vi.fn();
const writeFileMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: saveMock,
  open: openMock,
}));

vi.mock('@tauri-apps/plugin-fs', () => ({
  writeTextFile: writeTextFileMock,
  readTextFile: readTextFileMock,
  writeFile: writeFileMock,
}));

import { FileIoService } from './file-io.service';

describe('FileIoService (Tauri runtime)', () => {
  const service = new FileIoService();

  beforeEach(() => {
    vi.clearAllMocks();
    (window as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {};
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    });
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'];
    vi.restoreAllMocks();
  });

  it('saves directly via invoke when existingPath is set and saveAs is false', async () => {
    const proj = createBlankProject('Hero', 8, 8);
    const res = await service.saveProjectFile(proj, {
      existingPath: '/home/u/hero.spritarium.json',
      saveAs: false,
    });
    expect(res).toEqual({ saved: true, filePath: '/home/u/hero.spritarium.json' });
    expect(invokeMock).toHaveBeenCalledWith('write_project_file', {
      path: '/home/u/hero.spritarium.json',
      content: expect.any(String),
    });
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('opens Save dialog and writes via writeTextFile when saveAs is true or new file', async () => {
    const proj = createBlankProject('Hero', 8, 8);
    saveMock.mockResolvedValueOnce(null);
    expect(await service.saveProjectFile(proj, { saveAs: true })).toEqual({ saved: false });

    saveMock.mockResolvedValueOnce('/tmp/saved.spritarium.json');
    expect(await service.saveProjectFile(proj)).toEqual({
      saved: true,
      filePath: '/tmp/saved.spritarium.json',
    });
    expect(saveMock).toHaveBeenLastCalledWith({
      defaultPath: 'Hero.spritarium.json',
      filters: [{ name: 'Proyecto Spritarium', extensions: ['json', 'spritarium'] }],
    });
    expect(writeTextFileMock).toHaveBeenCalledWith(
      '/tmp/saved.spritarium.json',
      expect.any(String)
    );
  });

  it('opens project via dialog and via direct path', async () => {
    const proj = createBlankProject('DiskProj', 8, 8);
    const json = service.serializeProject(proj);

    openMock.mockResolvedValueOnce(null);
    expect(await service.openProjectFile()).toBeNull();
    expect(openMock).toHaveBeenLastCalledWith({
      multiple: false,
      filters: [{ name: 'Proyecto Spritarium', extensions: ['spritarium', 'json'] }],
    });

    openMock.mockResolvedValueOnce('/tmp/disk.spritarium.json');
    readTextFileMock.mockResolvedValueOnce(json);
    const opened = await service.openProjectFile();
    expect(opened?.filePath).toBe('/tmp/disk.spritarium.json');
    expect(opened?.project.name).toBe('DiskProj');

    openMock.mockResolvedValueOnce('/tmp/chr_paco.spritarium');
    readTextFileMock.mockResolvedValueOnce(json);
    const openedSpritarium = await service.openProjectFile();
    expect(openedSpritarium?.filePath).toBe('/tmp/chr_paco.spritarium');
    expect(openedSpritarium?.project.name).toBe('DiskProj');

    invokeMock.mockResolvedValueOnce(json);
    const direct = await service.openProjectFromPath('/tmp/disk.spritarium.json');
    expect(direct.name).toBe('DiskProj');
    expect(invokeMock).toHaveBeenCalledWith('read_project_file', {
      path: '/tmp/disk.spritarium.json',
    });
  });

  it('picks palette file via Tauri dialog', async () => {
    openMock.mockResolvedValueOnce(null);
    expect(await service.pickPaletteFile()).toBeNull();

    openMock.mockResolvedValueOnce('/tmp/palettes/sunset.hex');
    readTextFileMock.mockResolvedValueOnce('ff0000\n00ff00\n');
    const picked = await service.pickPaletteFile();
    expect(picked).toEqual({
      filename: 'sunset.hex',
      colors: ['#ff0000', '#00ff00'],
    });
  });

  it('exports single and batch assets to disk in Tauri runtime', async () => {
    const proj = createBlankProject('TauriHero', 8, 8);

    // Single spritesheet cancelled
    saveMock.mockResolvedValueOnce(null);
    expect(
      await service.exportAsset(proj, 0, {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: true,
        animationId: null,
      })
    ).toBe(false);

    // Single spritesheet saved with JSON
    saveMock
      .mockResolvedValueOnce('/tmp/out/sheet.png')
      .mockResolvedValueOnce('/tmp/out/sheet.json');
    expect(
      await service.exportAsset(proj, 0, {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: true,
        animationId: null,
      })
    ).toBe(true);
    expect(writeFileMock).toHaveBeenCalledWith('/tmp/out/sheet.png', expect.any(Uint8Array));
    expect(writeTextFileMock).toHaveBeenCalledWith('/tmp/out/sheet.json', expect.any(String));

    // Batch export cancelled when directory picker returns null
    openMock.mockResolvedValueOnce(null);
    expect(
      await service.exportAsset(proj, 0, {
        format: 'png-sequence',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: false,
        animationId: null,
      })
    ).toBe(false);

    // Batch spritesheet splitByAnimation writes PNG + JSON into chosen directory
    openMock.mockResolvedValueOnce('/tmp/batch/');
    expect(
      await service.exportAsset(proj, 0, {
        format: 'spritesheet',
        layout: 'horizontal',
        scale: 1,
        padding: 0,
        includeJson: true,
        animationId: null,
        splitByAnimation: true,
      })
    ).toBe(true);
    expect(writeFileMock).toHaveBeenCalledWith(
      '/tmp/batch/TauriHero_Idle_sheet.png',
      expect.any(Uint8Array)
    );
    expect(writeTextFileMock).toHaveBeenCalledWith(
      '/tmp/batch/TauriHero_Idle_sheet.json',
      expect.any(String)
    );
  });
});
