import type { ArtistInfo, AudioFormat, LyricLine, LyricsStatus } from '../types/player';

const DB_NAME = 'vox-offline-db';
const DB_VERSION = 1;

const STORE_LYRICS = 'lyrics';
const STORE_ARTISTS = 'artists';
const STORE_TRACK_META = 'trackMeta';
const STORE_LOCAL_TRACKS = 'localTracks';
const STORE_KV = 'kv';

export interface StoredLyricsRecord {
  readonly key: string;
  readonly status: LyricsStatus;
  readonly lines: readonly LyricLine[];
  readonly plainText: string | null;
  readonly sourceLabel: string;
  readonly updatedAt: number;
}

export interface StoredArtistRecord extends ArtistInfo {
  readonly key: string;
  readonly updatedAt: number;
}

export interface StoredTrackMetaRecord {
  readonly key: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly coverDataUrl?: string;
  readonly updatedAt: number;
}

export interface StoredLocalTrackRecord {
  readonly id: string;
  readonly fingerprint: string;
  readonly originalFilename: string;
  readonly fileSize: number;
  readonly fileType: string;
  readonly audioBlob: Blob;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly duration: number;
  readonly format: AudioFormat;
  readonly specLabel: string;
  readonly coverDataUrl: string | null;
  readonly hasEmbeddedCover: boolean;
  readonly trackNumber?: number;
  readonly waveformPeaks: readonly number[];
  readonly importedAt: number;
}

export interface StoredPlaylistSnapshot {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly trackIds: readonly string[];
  readonly customCoverUrl?: string;
}

export interface StoredLibrarySnapshot {
  readonly favoriteIds: readonly string[];
  readonly playlists: readonly StoredPlaylistSnapshot[];
  readonly updatedAt: number;
}

class OfflineCacheDatabase {
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private open(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_LYRICS)) {
            db.createObjectStore(STORE_LYRICS, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_ARTISTS)) {
            db.createObjectStore(STORE_ARTISTS, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_TRACK_META)) {
            db.createObjectStore(STORE_TRACK_META, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_LOCAL_TRACKS)) {
            db.createObjectStore(STORE_LOCAL_TRACKS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_KV)) {
            db.createObjectStore(STORE_KV, { keyPath: 'key' });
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

  private async getOne<T>(storeName: string, key: string): Promise<T | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async putOne<T>(storeName: string, value: T): Promise<boolean> {
    const db = await this.open();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  public async requestPersistentStorage(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    try {
      const already = navigator.storage.persisted
        ? await navigator.storage.persisted()
        : false;
      if (already) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }

  private async deleteOne(storeName: string, key: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async getAll<T>(storeName: string): Promise<T[]> {
    const db = await this.open();
    if (!db) return [];
    return new Promise<T[]>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  // --- Lyrics ---
  public getLyrics(key: string): Promise<StoredLyricsRecord | null> {
    return this.getOne<StoredLyricsRecord>(STORE_LYRICS, key);
  }

  public putLyrics(record: StoredLyricsRecord): Promise<boolean> {
    return this.putOne(STORE_LYRICS, record);
  }

  // --- Artist Info ---
  public getArtist(key: string): Promise<StoredArtistRecord | null> {
    return this.getOne<StoredArtistRecord>(STORE_ARTISTS, key);
  }

  public putArtist(record: StoredArtistRecord): Promise<boolean> {
    return this.putOne(STORE_ARTISTS, record);
  }

  // --- Enriched Track Metadata ---
  public getTrackMeta(fingerprint: string): Promise<StoredTrackMetaRecord | null> {
    return this.getOne<StoredTrackMetaRecord>(STORE_TRACK_META, fingerprint);
  }

  public putTrackMeta(record: StoredTrackMetaRecord): Promise<boolean> {
    return this.putOne(STORE_TRACK_META, record);
  }

  public deleteTrackMeta(fingerprint: string): Promise<void> {
    return this.deleteOne(STORE_TRACK_META, fingerprint);
  }

  // --- Persisted Local Audio Files ---
  public getLocalTrack(id: string): Promise<StoredLocalTrackRecord | null> {
    return this.getOne<StoredLocalTrackRecord>(STORE_LOCAL_TRACKS, id);
  }

  public getAllLocalTracks(): Promise<StoredLocalTrackRecord[]> {
    return this.getAll<StoredLocalTrackRecord>(STORE_LOCAL_TRACKS);
  }

  public putLocalTrack(record: StoredLocalTrackRecord): Promise<boolean> {
    return this.putOne(STORE_LOCAL_TRACKS, record);
  }

  public deleteLocalTrack(id: string): Promise<void> {
    return this.deleteOne(STORE_LOCAL_TRACKS, id);
  }

  public async updateLocalTrackMeta(
    id: string,
    patch: {
      title?: string;
      artist?: string;
      album?: string;
      coverDataUrl?: string | null;
      hasEmbeddedCover?: boolean;
    }
  ): Promise<boolean> {
    const existing = await this.getOne<StoredLocalTrackRecord>(STORE_LOCAL_TRACKS, id);
    if (!existing) return false;
    return this.putOne(STORE_LOCAL_TRACKS, {
      ...existing,
      title: patch.title ?? existing.title,
      artist: patch.artist ?? existing.artist,
      album: patch.album ?? existing.album,
      coverDataUrl:
        patch.coverDataUrl !== undefined ? patch.coverDataUrl : existing.coverDataUrl,
      hasEmbeddedCover:
        patch.hasEmbeddedCover !== undefined ? patch.hasEmbeddedCover : existing.hasEmbeddedCover,
    });
  }

  // --- Library Snapshot (Playlists + Custom Covers + Favorites) ---
  public async getLibrarySnapshot(): Promise<StoredLibrarySnapshot | null> {
    const row = await this.getOne<{ key: string; value: StoredLibrarySnapshot }>(
      STORE_KV,
      'library-snapshot'
    );
    return row?.value ?? null;
  }

  public putLibrarySnapshot(snapshot: StoredLibrarySnapshot): Promise<boolean> {
    return this.putOne(STORE_KV, { key: 'library-snapshot', value: snapshot });
  }
}

export const offlineCacheDb = new OfflineCacheDatabase();
