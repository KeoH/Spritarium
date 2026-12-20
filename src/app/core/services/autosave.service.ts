import { Injectable, OnDestroy, signal } from '@angular/core';

export interface AutosaveRecoveryMeta {
  projectName: string;
  width: number;
  height: number;
  filePath: string | null;
  savedAt: number;
}

export interface AutosaveRecoveryData extends AutosaveRecoveryMeta {
  serializedProject: string;
}

const IDB_NAME = 'spritarium-autosave';
const IDB_STORE = 'recovery';
const IDB_KEY = 'latest';
const IDB_VERSION = 1;
const LS_FALLBACK_KEY = 'spritarium.autosave.latest.v1';
const DEFAULT_AUTOSAVE_DELAY_MS = 2000;

function isValidRecoveryData(value: unknown): value is AutosaveRecoveryData {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec['projectName'] === 'string' &&
    typeof rec['width'] === 'number' &&
    typeof rec['height'] === 'number' &&
    (typeof rec['filePath'] === 'string' || rec['filePath'] === null) &&
    typeof rec['savedAt'] === 'number' &&
    typeof rec['serializedProject'] === 'string'
  );
}

@Injectable({ providedIn: 'root' })
export class AutosaveService implements OnDestroy {
  readonly lastAutosaveAt = signal<number | null>(null);

  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private scheduledTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnDestroy(): void {
    this.cancelScheduled();
  }

  async saveRecovery(data: AutosaveRecoveryData): Promise<void> {
    const payload: AutosaveRecoveryData = {
      projectName: data.projectName,
      width: data.width,
      height: data.height,
      filePath: data.filePath,
      savedAt: data.savedAt,
      serializedProject: data.serializedProject,
    };

    const storedInIdb = await this.putIdb(payload);
    if (storedInIdb) {
      this.removeLocalFallback();
    } else {
      this.writeLocalFallback(payload);
    }

    this.lastAutosaveAt.set(payload.savedAt);
  }

  async loadRecovery(): Promise<AutosaveRecoveryData | null> {
    const fromIdb = await this.getIdb();
    if (fromIdb) {
      return fromIdb;
    }
    return this.readLocalFallback();
  }

  async getRecoveryMeta(): Promise<AutosaveRecoveryMeta | null> {
    const data = await this.loadRecovery();
    if (!data) return null;
    return {
      projectName: data.projectName,
      width: data.width,
      height: data.height,
      filePath: data.filePath,
      savedAt: data.savedAt,
    };
  }

  async clearRecovery(): Promise<void> {
    await this.deleteIdb();
    this.removeLocalFallback();
    this.lastAutosaveAt.set(null);
  }

  async hasRecovery(): Promise<boolean> {
    return (await this.getRecoveryMeta()) !== null;
  }

  scheduleAutosave(
    getter: () => AutosaveRecoveryData | null,
    delayMs = DEFAULT_AUTOSAVE_DELAY_MS
  ): void {
    this.cancelScheduled();
    const safeDelay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : DEFAULT_AUTOSAVE_DELAY_MS;
    this.scheduledTimer = setTimeout(() => {
      this.scheduledTimer = null;
      let snapshot: AutosaveRecoveryData | null = null;
      try {
        snapshot = getter();
      } catch {
        snapshot = null;
      }
      if (snapshot) {
        void this.saveRecovery(snapshot);
      }
    }, safeDelay);
  }

  cancelScheduled(): void {
    if (this.scheduledTimer !== null) {
      clearTimeout(this.scheduledTimer);
      this.scheduledTimer = null;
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

  private async putIdb(data: AutosaveRecoveryData): Promise<boolean> {
    const db = await this.openDb();
    if (!db) return false;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(data, IDB_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  private async getIdb(): Promise<AutosaveRecoveryData | null> {
    const db = await this.openDb();
    if (!db) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => {
          resolve(isValidRecoveryData(req.result) ? req.result : null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async deleteIdb(): Promise<void> {
    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private readLocalFallback(): AutosaveRecoveryData | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return isValidRecoveryData(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private writeLocalFallback(data: AutosaveRecoveryData): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }

  private removeLocalFallback(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.removeItem(LS_FALLBACK_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
}
