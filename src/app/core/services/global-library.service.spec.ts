// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GlobalLibraryItem, GlobalLibraryService } from './global-library.service';

function makeItem(overrides: Partial<GlobalLibraryItem> = {}): GlobalLibraryItem {
  return {
    id: 'comp-1',
    name: 'Hero Idle',
    width: 16,
    height: 16,
    folder: 'Characters',
    tags: ['hero', 'idle'],
    framesB64: [
      { id: 'f1', durationMs: 120, pixelsB64: 'AAAA' },
      { id: 'f2', durationMs: 120, pixelsB64: 'BBBB' },
    ],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function createMockIndexedDb(options: { failOpen?: boolean } = {}) {
  const stores = new Map<string, Map<string, GlobalLibraryItem>>();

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
              getAll: () => {
                const getReq: Record<string, unknown> = {};
                queueMicrotask(() => {
                  getReq['result'] = Array.from(storeMap.values());
                  (getReq['onsuccess'] as (() => void) | undefined)?.();
                });
                return getReq;
              },
              put: (value: GlobalLibraryItem) => {
                storeMap.set(value.id, value);
                completeLater();
              },
              delete: (id: string) => {
                storeMap.delete(id);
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

describe('GlobalLibraryService', () => {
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
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
  });

  it('saves, loads, upserts, updates metadata, and deletes items with localStorage fallback', async () => {
    const service = new GlobalLibraryService();
    expect(await service.load()).toEqual([]);
    expect(service.items()).toEqual([]);

    const hero = makeItem({
      id: 'hero-1',
      name: '  Knight  ',
      folder: ' Characters ',
      tags: ['Player', 'player', '  RPG  ', ''],
      updatedAt: 2000,
    });
    const crate = makeItem({
      id: 'prop-1',
      name: 'Wooden Crate',
      folder: 'Props',
      tags: ['wood', 'destructible'],
      updatedAt: 3000,
    });

    await service.saveComponent(hero);
    await service.saveComponent(crate);

    // Sorted by updatedAt descending
    expect(service.items().map((i) => i.id)).toEqual(['prop-1', 'hero-1']);
    expect(service.items()[1].name).toBe('Knight');
    expect(service.items()[1].folder).toBe('Characters');
    expect(service.items()[1].tags).toEqual(['Player', 'RPG']);

    // Persists across fresh instances and does not clobber if saveComponent runs before load()
    const freshService = new GlobalLibraryService();
    const torch = makeItem({ id: 'fx-1', name: 'Torch Flame', folder: 'FX', tags: ['fire'], updatedAt: 4000 });
    await freshService.saveComponent(torch);
    expect(freshService.items().map((i) => i.id)).toEqual(['fx-1', 'prop-1', 'hero-1']);

    // Update metadata
    await freshService.updateComponentMeta('hero-1', {
      name: 'Paladin',
      folder: 'Heroes',
      tags: ['holy', 'shield'],
    });
    const updatedHero = freshService.items().find((i) => i.id === 'hero-1')!;
    expect(updatedHero.name).toBe('Paladin');
    expect(updatedHero.folder).toBe('Heroes');
    expect(updatedHero.tags).toEqual(['holy', 'shield']);
    expect(updatedHero.updatedAt).toBeGreaterThanOrEqual(2000);

    // Non-existent id update is a safe no-op
    await freshService.updateComponentMeta('missing-id', { name: 'Ghost' });
    expect(freshService.items().length).toBe(3);

    // Delete component
    await freshService.deleteComponent('prop-1');
    expect(freshService.items().map((i) => i.id)).toEqual(['hero-1', 'fx-1']);

    // Verify deletion persisted
    const reloaded = new GlobalLibraryService();
    const loaded = await reloaded.load();
    expect(loaded.map((i) => i.id)).toEqual(['hero-1', 'fx-1']);
  });

  it('lists sorted unique non-empty folders and supports query + folder search', async () => {
    const service = new GlobalLibraryService();
    await service.saveComponent(
      makeItem({ id: '1', name: 'Slime Jump', folder: 'Enemies', tags: ['boss', 'green'], updatedAt: 100 })
    );
    await service.saveComponent(
      makeItem({ id: '2', name: 'Hero Slash', folder: 'Characters', tags: ['sword', 'attack'], updatedAt: 200 })
    );
    await service.saveComponent(
      makeItem({ id: '3', name: 'Slime Idle', folder: 'Enemies', tags: ['green'], updatedAt: 300 })
    );
    await service.saveComponent(
      makeItem({ id: '4', name: 'Loose Tile', folder: '', tags: ['ground'], updatedAt: 400 })
    );

    expect(service.getFolders()).toEqual(['Characters', 'Enemies']);

    expect(service.search('').length).toBe(4);
    expect(service.search('', null).length).toBe(4);
    expect(service.search('', 'Enemies').map((i) => i.id)).toEqual(['3', '1']);
    expect(service.search('slime').map((i) => i.id)).toEqual(['3', '1']);
    expect(service.search('slime boss').map((i) => i.id)).toEqual(['1']);
    expect(service.search('sword', 'Characters').map((i) => i.id)).toEqual(['2']);
    expect(service.search('sword', 'Enemies')).toEqual([]);
  });

  it('uses IndexedDB when available and falls back gracefully when IndexedDB open fails', async () => {
    const mock = createMockIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mock.api,
      configurable: true,
      writable: true,
    });

    const service = new GlobalLibraryService();
    const item = makeItem({ id: 'idb-1', name: 'IDB Coin', folder: 'Pickups', tags: ['gold'] });
    await service.saveComponent(item);

    expect(mock.stores.get('components')?.get('idb-1')?.name).toBe('IDB Coin');

    const service2 = new GlobalLibraryService();
    const loaded = await service2.load();
    expect(loaded.map((i) => i.id)).toEqual(['idb-1']);

    await service2.deleteComponent('idb-1');
    expect(mock.stores.get('components')?.size).toBe(0);

    // Fallback when IDB fails to open
    const failingMock = createMockIndexedDb({ failOpen: true });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: failingMock.api,
      configurable: true,
      writable: true,
    });

    const fallbackService = new GlobalLibraryService();
    await fallbackService.saveComponent(item);
    const verifyFallback = new GlobalLibraryService();
    expect((await verifyFallback.load()).map((i) => i.id)).toEqual(['idb-1']);
  });
});
