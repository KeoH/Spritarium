import { inject, Injectable, signal } from '@angular/core';
import { getTotalFrameCount, SpriteProject } from '../models/project.models';
import { FileIoService } from './file-io.service';

export interface RecentProjectEntry {
  /** Unique key: disk filePath if saved/opened from disk, otherwise `local:${projectId}` */
  key: string;
  projectId: string;
  name: string;
  filePath?: string;
  width: number;
  height: number;
  frameCount: number;
  lastOpenedAt: number;
  hasLocalSnapshot: boolean;
}

const STORAGE_KEY = 'spritarium.recent_projects.v1';
const MAX_RECENT_PROJECTS = 25;
const IDB_NAME = 'spritarium-recent-db';
const IDB_STORE = 'snapshots';
const IDB_VERSION = 1;

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Formats a file path into a VS Code-style parent directory string (e.g. `~/Proyectos/sprites`).
 */
export function formatRecentDirectory(filePath: string, homeDir?: string | null): string {
  const normalized = filePath.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  let dir = lastSlash > 0 ? normalized.slice(0, lastSlash) : lastSlash === 0 ? '/' : '';

  if (!dir) return '';

  if (homeDir) {
    const cleanHome = homeDir.replace(/\\/g, '/').replace(/\/+$/, '');
    if (cleanHome && (dir === cleanHome || dir.startsWith(`${cleanHome}/`))) {
      dir = `~${dir.slice(cleanHome.length)}`;
    }
  } else {
    // Fallback heuristic for POSIX /home/<user> or /Users/<user> when homeDir is not yet resolved
    const homeMatch = dir.match(/^\/(?:home|Users)\/[^/]+(\/.*)?$/);
    if (homeMatch) {
      dir = `~${homeMatch[1] ?? ''}`;
    }
  }

  return dir || '~';
}

export function buildRecentEntryKey(projectId: string, filePath?: string | null): string {
  return filePath?.trim() ? filePath.trim() : `local:${projectId}`;
}

@Injectable({ providedIn: 'root' })
export class RecentProjectsService {
  private readonly fileIo = inject(FileIoService);

  readonly entries = signal<RecentProjectEntry[]>(this.readStoredEntries());
  readonly homeDir = signal<string | null>(null);

  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor() {
    if (isTauriRuntime()) {
      void this.resolveHomeDir();
    }
  }

  private async resolveHomeDir(): Promise<void> {
    try {
      const { homeDir } = await import('@tauri-apps/api/path');
      const resolved = await homeDir();
      if (resolved) {
        this.homeDir.set(resolved);
      }
    } catch {
      // Fallback heuristic handles formatting cleanly
    }
  }

  formatDirectory(filePath?: string): string {
    if (!filePath) return '';
    return formatRecentDirectory(filePath, this.homeDir());
  }

  hasEntry(projectId: string, filePath?: string | null): boolean {
    const key = buildRecentEntryKey(projectId, filePath);
    const localKey = `local:${projectId}`;
    return this.entries().some((e) => e.key === key || e.key === localKey);
  }

  async recordProject(proj: SpriteProject, filePath?: string | null): Promise<void> {
    const cleanPath = filePath?.trim() || undefined;
    const key = buildRecentEntryKey(proj.id, cleanPath);
    const localKey = `local:${proj.id}`;

    let serialized: string | null = null;
    try {
      serialized = this.fileIo.serializeProject(proj);
    } catch {
      serialized = null;
    }

    const storedSnapshot = serialized !== null ? await this.putSnapshot(key, serialized) : false;

    // If an unsaved local project was just saved to disk, remove its old local snapshot
    if (cleanPath && localKey !== key) {
      void this.deleteSnapshot(localKey);
    }

    const nextEntry: RecentProjectEntry = {
      key,
      projectId: proj.id,
      name: proj.name,
      filePath: cleanPath,
      width: proj.width,
      height: proj.height,
      frameCount: getTotalFrameCount(proj),
      lastOpenedAt: Date.now(),
      hasLocalSnapshot: storedSnapshot,
    };

    const existing = this.entries();
    const filtered = existing.filter((e) => {
      if (e.key === key) return false;
      // Deduplicate previous unsaved local entry for the same project once saved to disk
      if (cleanPath && e.key === localKey) return false;
      return true;
    });

    const merged = [nextEntry, ...filtered];
    const trimmed = merged.slice(0, MAX_RECENT_PROJECTS);
    const dropped = merged.slice(MAX_RECENT_PROJECTS);
    for (const old of dropped) {
      void this.deleteSnapshot(old.key);
    }

    this.entries.set(trimmed);
    this.writeStoredEntries(trimmed);
  }

  async updateTrackedSnapshot(proj: SpriteProject, filePath?: string | null): Promise<void> {
    if (!this.hasEntry(proj.id, filePath)) return;
    await this.recordProject(proj, filePath);
  }

  async loadSnapshot(key: string): Promise<string | null> {
    const db = await this.openDb();
    if (!db) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => {
          resolve(typeof req.result === 'string' ? req.result : null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  removeEntry(key: string): void {
    const next = this.entries().filter((e) => e.key !== key);
    this.entries.set(next);
    this.writeStoredEntries(next);
    void this.deleteSnapshot(key);
  }

  clearAll(): void {
    const current = this.entries();
    this.entries.set([]);
    this.writeStoredEntries([]);
    for (const entry of current) {
      void this.deleteSnapshot(entry.key);
    }
  }

  private readStoredEntries(): RecentProjectEntry[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (item): item is RecentProjectEntry =>
            item &&
            typeof item === 'object' &&
            typeof item.key === 'string' &&
            typeof item.projectId === 'string' &&
            typeof item.name === 'string' &&
            typeof item.width === 'number' &&
            typeof item.height === 'number' &&
            typeof item.lastOpenedAt === 'number'
        )
        .map((item) => ({
          ...item,
          frameCount: typeof item.frameCount === 'number' ? item.frameCount : 1,
          hasLocalSnapshot: Boolean(item.hasLocalSnapshot),
        }))
        .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
        .slice(0, MAX_RECENT_PROJECTS);
    } catch {
      return [];
    }
  }

  private writeStoredEntries(list: RecentProjectEntry[]): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota / private mode errors
    }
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
            db.createObjectStore(IDB_STORE);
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

  private async putSnapshot(key: string, json: string): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(json, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  private async deleteSnapshot(key: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
