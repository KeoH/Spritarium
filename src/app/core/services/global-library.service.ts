import { Injectable, signal } from '@angular/core';

export interface GlobalLibraryFrameB64 {
  id: string;
  durationMs: number;
  pixelsB64: string;
}

export interface GlobalLibraryItem {
  id: string;
  name: string;
  width: number;
  height: number;
  folder: string;
  tags: string[];
  framesB64: GlobalLibraryFrameB64[];
  createdAt: number;
  updatedAt: number;
}

const IDB_NAME = 'spritarium-global-library';
const IDB_STORE = 'components';
const IDB_VERSION = 1;
const LS_FALLBACK_KEY = 'spritarium.global_library.v1';

function isValidFrame(value: unknown): value is GlobalLibraryFrameB64 {
  if (!value || typeof value !== 'object') return false;
  const frame = value as Record<string, unknown>;
  return (
    typeof frame['id'] === 'string' &&
    typeof frame['durationMs'] === 'number' &&
    typeof frame['pixelsB64'] === 'string'
  );
}

function isValidLibraryItem(value: unknown): value is GlobalLibraryItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item['id'] === 'string' &&
    typeof item['name'] === 'string' &&
    typeof item['width'] === 'number' &&
    typeof item['height'] === 'number' &&
    typeof item['folder'] === 'string' &&
    Array.isArray(item['tags']) &&
    item['tags'].every((tag) => typeof tag === 'string') &&
    Array.isArray(item['framesB64']) &&
    item['framesB64'].every(isValidFrame) &&
    typeof item['createdAt'] === 'number' &&
    typeof item['updatedAt'] === 'number'
  );
}

function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function normalizeItem(item: GlobalLibraryItem): GlobalLibraryItem {
  return {
    id: item.id,
    name: item.name.trim() || item.name,
    width: item.width,
    height: item.height,
    folder: item.folder.trim(),
    tags: normalizeTags(item.tags),
    framesB64: item.framesB64.map((frame) => ({
      id: frame.id,
      durationMs: frame.durationMs,
      pixelsB64: frame.pixelsB64,
    })),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function sortItems(items: GlobalLibraryItem[]): GlobalLibraryItem[] {
  return [...items].sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.name.localeCompare(b.name);
  });
}

@Injectable({ providedIn: 'root' })
export class GlobalLibraryService {
  readonly items = signal<GlobalLibraryItem[]>([]);

  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private hasLoaded = false;

  async load(): Promise<GlobalLibraryItem[]> {
    const fromIdb = await this.getAllIdb();
    const rawItems = fromIdb !== null ? fromIdb : this.readLocalFallback();
    const normalized = sortItems(rawItems.filter(isValidLibraryItem).map(normalizeItem));
    this.hasLoaded = true;
    this.items.set(normalized);
    return normalized;
  }

  async saveComponent(item: GlobalLibraryItem): Promise<void> {
    if (!this.hasLoaded) {
      await this.load();
    }
    const normalized = normalizeItem(item);
    const next = sortItems([
      normalized,
      ...this.items().filter((existing) => existing.id !== normalized.id),
    ]);

    const storedInIdb = await this.putIdb(normalized);
    if (!storedInIdb) {
      this.writeLocalFallback(next);
    }

    this.items.set(next);
  }

  async deleteComponent(id: string): Promise<void> {
    if (!this.hasLoaded) {
      await this.load();
    }
    const next = this.items().filter((item) => item.id !== id);
    const deletedInIdb = await this.deleteIdb(id);
    if (!deletedInIdb) {
      this.writeLocalFallback(next);
    }
    this.items.set(next);
  }

  async updateComponentMeta(
    id: string,
    patch: Partial<Pick<GlobalLibraryItem, 'name' | 'folder' | 'tags'>>
  ): Promise<void> {
    let existing = this.items().find((item) => item.id === id);
    if (!existing && !this.hasLoaded) {
      await this.load();
      existing = this.items().find((item) => item.id === id);
    }
    if (!existing) return;

    const updated: GlobalLibraryItem = normalizeItem({
      ...existing,
      name: patch.name !== undefined ? patch.name : existing.name,
      folder: patch.folder !== undefined ? patch.folder : existing.folder,
      tags: patch.tags !== undefined ? patch.tags : existing.tags,
      updatedAt: Date.now(),
    });

    await this.saveComponent(updated);
  }

  getFolders(): string[] {
    const folders = new Set<string>();
    for (const item of this.items()) {
      const folder = item.folder.trim();
      if (folder) {
        folders.add(folder);
      }
    }
    return Array.from(folders).sort((a, b) => a.localeCompare(b));
  }

  search(query: string, folder?: string | null): GlobalLibraryItem[] {
    const folderFilter = folder?.trim() || '';
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 0);

    return this.items().filter((item) => {
      if (folderFilter && item.folder.toLowerCase() !== folderFilter.toLowerCase()) {
        return false;
      }
      if (tokens.length === 0) {
        return true;
      }
      const haystack = [item.name, item.folder, ...item.tags].join(' ').toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      this.dbPromise = Promise.resolve(null);
      return this.dbPromise;
    }

    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  private async getAllIdb(): Promise<GlobalLibraryItem[] | null> {
    const db = await this.openDb();
    if (!db) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        if (typeof store.getAll === 'function') {
          const req = store.getAll();
          req.onsuccess = () => {
            resolve(Array.isArray(req.result) ? (req.result as GlobalLibraryItem[]) : []);
          };
          req.onerror = () => resolve(null);
        } else {
          const collected: GlobalLibraryItem[] = [];
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              collected.push(cursor.value as GlobalLibraryItem);
              cursor.continue();
            } else {
              resolve(collected);
            }
          };
          req.onerror = () => resolve(null);
        }
      } catch {
        resolve(null);
      }
    });
  }

  private async putIdb(item: GlobalLibraryItem): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(item);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  private async deleteIdb(id: string): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  private readLocalFallback(): GlobalLibraryItem[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as GlobalLibraryItem[]) : [];
    } catch {
      return [];
    }
  }

  private writeLocalFallback(items: GlobalLibraryItem[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }
}
