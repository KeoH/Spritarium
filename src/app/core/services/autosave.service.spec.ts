// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutosaveRecoveryData, AutosaveService } from './autosave.service';

function makeSampleRecovery(overrides: Partial<AutosaveRecoveryData> = {}): AutosaveRecoveryData {
  return {
    projectName: 'Hero_Walk',
    width: 32,
    height: 32,
    filePath: '/home/keoh/Proyectos/hero.spritarium.json',
    savedAt: 1_700_000_000_000,
    serializedProject: '{"version":1,"name":"Hero_Walk"}',
    ...overrides,
  };
}

function createMockIndexedDb(options: { failOpen?: boolean } = {}) {
  const stores = new Map<string, Map<string, unknown>>();

  const api = {
    open: (_name: string, _version?: number) => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        if (options.failOpen) {
          (req['onerror'] as (() => void) | undefined)?.();
          return;
        }
        const db = {
          objectStoreNames: {
            contains: (storeName: string) => stores.has(storeName),
          },
          createObjectStore: (storeName: string) => {
            if (!stores.has(storeName)) {
              stores.set(storeName, new Map());
            }
          },
          transaction: (storeName: string) => {
            if (!stores.has(storeName)) {
              stores.set(storeName, new Map());
            }
            const storeMap = stores.get(storeName)!;
            const tx: Record<string, unknown> = {};
            const completeLater = () => {
              queueMicrotask(() => (tx['oncomplete'] as (() => void) | undefined)?.());
            };
            tx['objectStore'] = () => ({
              put: (value: unknown, key: string) => {
                storeMap.set(key, value);
                completeLater();
              },
              get: (key: string) => {
                const getReq: Record<string, unknown> = {};
                queueMicrotask(() => {
                  getReq['result'] = storeMap.get(key);
                  (getReq['onsuccess'] as (() => void) | undefined)?.();
                });
                return getReq;
              },
              delete: (key: string) => {
                storeMap.delete(key);
                completeLater();
              },
            });
            return tx;
          },
        };
        req['result'] = db;
        (req['onupgradeneeded'] as (() => void) | undefined)?.();
        (req['onsuccess'] as (() => void) | undefined)?.();
      });
      return req;
    },
  };

  return { api, stores };
}

describe('AutosaveService', () => {
  const originalIndexedDb = globalThis.indexedDB;

  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
  });

  it('saves, reads meta, loads full recovery, and clears using localStorage fallback when IndexedDB is unavailable', async () => {
    const service = new AutosaveService();

    expect(service.lastAutosaveAt()).toBeNull();
    expect(await service.hasRecovery()).toBe(false);
    expect(await service.getRecoveryMeta()).toBeNull();
    expect(await service.loadRecovery()).toBeNull();

    const sample = makeSampleRecovery();
    await service.saveRecovery(sample);

    expect(service.lastAutosaveAt()).toBe(sample.savedAt);
    expect(await service.hasRecovery()).toBe(true);

    const meta = await service.getRecoveryMeta();
    expect(meta).toEqual({
      projectName: 'Hero_Walk',
      width: 32,
      height: 32,
      filePath: '/home/keoh/Proyectos/hero.spritarium.json',
      savedAt: sample.savedAt,
    });
    expect('serializedProject' in (meta as object)).toBe(false);

    // Persists across fresh service instances
    const reloaded = new AutosaveService();
    expect(await reloaded.loadRecovery()).toEqual(sample);

    await reloaded.clearRecovery();
    expect(reloaded.lastAutosaveAt()).toBeNull();
    expect(await reloaded.hasRecovery()).toBe(false);
    expect(await reloaded.loadRecovery()).toBeNull();
  });

  it('handles corrupted localStorage payloads gracefully', async () => {
    localStorage.setItem('spritarium.autosave.latest.v1', '{invalid json');
    const service = new AutosaveService();
    expect(await service.loadRecovery()).toBeNull();

    localStorage.setItem('spritarium.autosave.latest.v1', JSON.stringify({ projectName: 123 }));
    expect(await service.hasRecovery()).toBe(false);
  });

  it('debounces scheduleAutosave and supports cancelScheduled and ngOnDestroy', async () => {
    vi.useFakeTimers();
    const service = new AutosaveService();

    const firstGetter = vi.fn(() => makeSampleRecovery({ projectName: 'First', savedAt: 100 }));
    const secondGetter = vi.fn(() => makeSampleRecovery({ projectName: 'Second', savedAt: 200 }));

    service.scheduleAutosave(firstGetter, 500);
    vi.advanceTimersByTime(300);
    service.scheduleAutosave(secondGetter, 500);

    vi.advanceTimersByTime(499);
    expect(firstGetter).not.toHaveBeenCalled();
    expect(secondGetter).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await vi.runAllTimersAsync();

    expect(firstGetter).not.toHaveBeenCalled();
    expect(secondGetter).toHaveBeenCalledTimes(1);
    expect(service.lastAutosaveAt()).toBe(200);
    expect((await service.getRecoveryMeta())?.projectName).toBe('Second');

    // cancelScheduled aborts pending save
    const cancelledGetter = vi.fn(() => makeSampleRecovery({ projectName: 'Cancelled', savedAt: 300 }));
    service.scheduleAutosave(cancelledGetter, 400);
    service.cancelScheduled();
    vi.advanceTimersByTime(500);
    expect(cancelledGetter).not.toHaveBeenCalled();
    expect(service.lastAutosaveAt()).toBe(200);

    // Null getter does not overwrite existing autosave
    const nullGetter = vi.fn(() => null);
    service.scheduleAutosave(nullGetter, 100);
    vi.advanceTimersByTime(100);
    expect(nullGetter).toHaveBeenCalledTimes(1);
    expect(service.lastAutosaveAt()).toBe(200);

    // ngOnDestroy cancels pending autosave
    const destroyGetter = vi.fn(() => makeSampleRecovery({ projectName: 'AfterDestroy', savedAt: 400 }));
    service.scheduleAutosave(destroyGetter, 300);
    service.ngOnDestroy();
    vi.advanceTimersByTime(400);
    expect(destroyGetter).not.toHaveBeenCalled();
  });

  it('uses IndexedDB (spritarium-autosave / recovery / latest) when available and falls back if IDB fails', async () => {
    const mock = createMockIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mock.api,
      configurable: true,
      writable: true,
    });

    const service = new AutosaveService();
    const sample = makeSampleRecovery({ filePath: null, savedAt: 5000 });
    await service.saveRecovery(sample);

    expect(mock.stores.get('recovery')?.get('latest')).toEqual(sample);
    expect(localStorage.getItem('spritarium.autosave.latest.v1')).toBeNull();
    expect(await service.loadRecovery()).toEqual(sample);

    await service.clearRecovery();
    expect(mock.stores.get('recovery')?.has('latest')).toBe(false);
    expect(await service.hasRecovery()).toBe(false);

    // Failing IDB open falls back cleanly to localStorage
    const failingMock = createMockIndexedDb({ failOpen: true });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: failingMock.api,
      configurable: true,
      writable: true,
    });

    const fallbackService = new AutosaveService();
    await fallbackService.saveRecovery(sample);
    expect(await fallbackService.loadRecovery()).toEqual(sample);
  });
});
