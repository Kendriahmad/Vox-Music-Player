import type { AudioEngine } from '../audio/AudioEngine';
import { createInitialDemoTracks } from '../audio/DemoSynthGenerator';
import {
  buildVoxMediaAudioUrl,
  buildVoxMediaCoverUrl,
  isTauriRuntime,
  loadNativeLibrary,
  removeNativeTrack,
  saveNativeLibrary,
  scanDeviceMusicLibrary,
  scanNativeAudioPaths,
  type IngestedFileEntry,
  type NativeLibrarySnapshot,
  type NativeScanResult,
  type NativeScannedTrack,
  type NativeTrackRecord,
} from '../platform/tauriBridge';
import type { ArtistInfoService } from '../services/ArtistInfoService';
import { fitImageFileToSquareDataUrl, urlToCompactCoverDataUrl } from '../services/ImageCropper';
import type { LyricsService } from '../services/LyricsService';
import { parseLocalAudioFile } from '../services/MetadataParser';
import {
  offlineCacheDb,
  type StoredLibrarySnapshot,
  type StoredLocalTrackRecord,
} from '../services/OfflineCacheDb';
import { createMinimalSleeveDataUrl } from '../services/ProceduralArt';
import { cleanTrackMetadata, enrichTrackMetadata } from '../services/TrackEnrichmentService';
import type { IngestNotice, Playlist, Track } from '../types/player';
import { buildBalancedShuffleOrder } from '../utils/shuffleDeck';

export type CollectionFilter = 'all' | 'local' | 'demo';

export interface PlaylistStoreState {
  readonly tracks: readonly Track[];
  readonly playlists: readonly Playlist[];
  readonly favoriteIds: readonly string[];
  readonly queueIds: readonly string[];
  readonly playbackContextId: string;
  readonly playbackOrderIds: readonly string[];
  readonly playbackCursor: number;
  readonly activeFilter: CollectionFilter;
  readonly searchQuery: string;
  readonly isIngesting: boolean;
  readonly offlineSavedPlaylistCount: number;
  readonly offlineSavedLocalCount: number;
  readonly notice: IngestNotice | null;
}

type Listener = () => void;

const LIBRARY_STORAGE_KEY = 'vox.library.v1';

interface PersistedLibraryData {
  favoriteIds?: string[];
  trackOrderIds?: string[];
  playlists?: Array<{
    id: string;
    name: string;
    description: string;
    trackIds: string[];
    customCoverUrl?: string;
  }>;
}

function moveIdRelative(
  ids: readonly string[],
  draggedId: string,
  targetId: string,
  insertAfter: boolean
): string[] | null {
  if (draggedId === targetId) return null;
  const fromIdx = ids.indexOf(draggedId);
  const origTargetIdx = ids.indexOf(targetId);
  if (fromIdx < 0 || origTargetIdx < 0) return null;

  const next = [...ids];
  next.splice(fromIdx, 1);
  const targetIdx = next.indexOf(targetId);
  if (targetIdx < 0) return null;

  const insertIdx = insertAfter ? targetIdx + 1 : targetIdx;
  next.splice(insertIdx, 0, draggedId);

  let changed = false;
  for (let i = 0; i < next.length; i += 1) {
    if (next[i] !== ids[i]) {
      changed = true;
      break;
    }
  }
  return changed ? next : null;
}

function applySavedTrackOrder(
  tracks: readonly Track[],
  savedOrderIds?: readonly string[]
): Track[] {
  if (!Array.isArray(savedOrderIds) || savedOrderIds.length === 0) {
    return [...tracks];
  }
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const ordered: Track[] = [];
  const placed = new Set<string>();
  for (const id of savedOrderIds) {
    const track = byId.get(id);
    if (track && !placed.has(id)) {
      ordered.push(track);
      placed.add(id);
    }
  }
  const unplaced = tracks.filter((t) => !placed.has(t.id));
  return [...unplaced, ...ordered];
}

function loadPersistedLibrary(): PersistedLibraryData {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedLibraryData;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export class PlaylistStore {
  private readonly engine: AudioEngine;
  private readonly lyrics: LyricsService;
  private readonly artistInfo: ArtistInfoService;
  private readonly listeners = new Set<Listener>();
  private noticeTimer: number | null = null;
  private historyIds: string[] = [];
  private isPlayingManualQueue = false;
  private readonly localBlobCache = new Map<string, Blob>();
  private readonly pendingLocalSaves = new Map<string, Promise<boolean>>();
  private readonly deletedTrackIds = new Set<string>();
  private readonly rawPersistedLibrary: PersistedLibraryData;
  private isHydrated = false;
  private isAutoSyncing = false;
  private pendingPersistAfterHydrate = false;
  private userMutatedLibraryBeforeHydrate = false;

  private state: PlaylistStoreState;

  constructor(engine: AudioEngine, lyrics: LyricsService, artistInfo: ArtistInfoService) {
    this.engine = engine;
    this.lyrics = lyrics;
    this.artistInfo = artistInfo;

    const initialTracks = createInitialDemoTracks();
    const validIds = new Set(initialTracks.map((t) => t.id));
    const t0 = initialTracks[0]?.id;
    const t1 = initialTracks[1]?.id;
    const t2 = initialTracks[2]?.id;
    const t3 = initialTracks[3]?.id;
    const t4 = initialTracks[4]?.id;

    const defaultCustomPlaylists: Playlist[] = [
      {
        id: 'late-hours',
        name: 'Late Hours',
        description: 'Synth pulses and quiet highway rotation',
        coverUrl: createMinimalSleeveDataUrl('Late Hours', 'VOX', 'Set 01', 0),
        trackIds: [t0, t1, t3].filter((id): id is string => Boolean(id)),
      },
      {
        id: 'deep-focus',
        name: 'Deep Focus',
        description: 'Uninterrupted ambient and dream-pop sessions',
        coverUrl: createMinimalSleeveDataUrl('Deep Focus', 'VOX', 'Set 02', 1),
        trackIds: [t2, t4, t0].filter((id): id is string => Boolean(id)),
      },
      {
        id: 'analog-tape',
        name: 'Analog Tape',
        description: 'Warm instrumental textures and slow progressions',
        coverUrl: createMinimalSleeveDataUrl('Analog Tape', 'VOX', 'Set 03', 3),
        trackIds: [t4, t2, t1].filter((id): id is string => Boolean(id)),
      },
    ];

    const localVaultPlaylist: Playlist = {
      id: 'local-vault',
      name: 'Local Files',
      description: 'FLAC, WAV, and MP3 tracks imported from your device',
      coverUrl: createMinimalSleeveDataUrl('Local Files', 'VOX', 'Disk', 5),
      trackIds: [],
      isSystem: true,
    };

    const persisted = loadPersistedLibrary();
    this.rawPersistedLibrary = persisted;
    const restoredPlaylists: Playlist[] =
      Array.isArray(persisted.playlists) && persisted.playlists.length > 0
        ? [
            ...persisted.playlists.map((p, idx) => ({
              id: p.id,
              name: p.name,
              description: p.description || 'Custom playlist',
              coverUrl:
                p.customCoverUrl ||
                createMinimalSleeveDataUrl(
                  p.name,
                  'VOX',
                  `Set ${String(idx + 1).padStart(2, '0')}`,
                  idx % 6
                ),
              customCover: Boolean(p.customCoverUrl),
              trackIds: Array.isArray(p.trackIds)
                ? p.trackIds.filter((id) => validIds.has(id))
                : [],
            })),
            localVaultPlaylist,
          ]
        : [...defaultCustomPlaylists, localVaultPlaylist];

    const restoredFavorites: string[] = Array.isArray(persisted.favoriteIds)
      ? persisted.favoriteIds.filter((id) => validIds.has(id))
      : [t0, t2].filter((id): id is string => Boolean(id));

    const initialShuffle = this.engine.getSnapshot().shuffle;
    const first = initialTracks[0];
    const initialOrderIds = initialShuffle
      ? buildBalancedShuffleOrder(initialTracks, { pinnedFirstId: first?.id ?? null })
      : initialTracks.map((t) => t.id);

    this.state = {
      tracks: initialTracks,
      playlists: restoredPlaylists,
      favoriteIds: restoredFavorites,
      queueIds: [],
      playbackContextId: 'all',
      playbackOrderIds: initialOrderIds,
      playbackCursor: first ? Math.max(0, initialOrderIds.indexOf(first.id)) : 0,
      activeFilter: 'all',
      searchQuery: '',
      isIngesting: false,
      offlineSavedPlaylistCount: 0,
      offlineSavedLocalCount: 0,
      notice: null,
    };

    this.engine.setCallbacks({
      onTrackEnded: () => {
        void this.nextTrack(true);
      },
      onTrackError: (trackId, reason) => {
        this.markTrackError(trackId, reason);
      },
      onSleepTimerElapsed: () => {
        this.postNotice('neutral', 'Sleep timer finished — playback paused', 4500);
      },
    });

    this.engine.subscribe(() => {
      const playerSnap = this.engine.getSnapshot();
      this.lyrics.syncPlaybackTime(playerSnap.currentTime);
    });

    if (first) {
      void this.engine.loadTrack(first, false);
      void this.lyrics.fetchForTrack(first, 0);
      void this.artistInfo.fetchForArtist(first.artist);
    }

    // Hydrate saved local tracks, custom playlist covers, and playlists on startup
    void this.hydrateFromPersistence();
  }

  private async hydrateFromPersistence(): Promise<void> {
    if (isTauriRuntime()) {
      await this.hydrateFromNativeStore();
      return;
    }
    await this.hydrateFromOfflineDb();
  }

  private async hydrateFromNativeStore(): Promise<void> {
    try {
      const snapshot = await loadNativeLibrary();
      const restoredLocal: Track[] = (snapshot?.tracks ?? [])
        .filter((rec) => !this.deletedTrackIds.has(rec.id))
        .sort((a, b) => b.importedAt - a.importedAt)
        .map((rec) => {
          const coverUrl = rec.coverFilename
            ? buildVoxMediaCoverUrl(rec.coverFilename)
            : rec.coverDataUrl || createMinimalSleeveDataUrl(rec.title, rec.artist, rec.album);
          return {
            id: rec.id,
            filePath: rec.filePath,
            coverFilename: rec.coverFilename ?? undefined,
            fingerprint: rec.fingerprint,
            originalFilename: rec.originalFilename,
            title: rec.title,
            artist: rec.artist,
            album: rec.album,
            duration: rec.duration,
            src: buildVoxMediaAudioUrl(rec.id),
            format: rec.format,
            specLabel: rec.specLabel,
            coverUrl,
            hasEmbeddedCover: rec.hasEmbeddedCover,
            trackNumber: rec.trackNumber ?? undefined,
            fileSize: rec.fileSize,
            isDemo: false,
            waveformPeaks: rec.waveformPeaks,
          };
        });

      const existingIds = new Set(this.state.tracks.map((t) => t.id));
      const newLocal = restoredLocal.filter((t) => !existingIds.has(t.id));
      const mergedTracks = applySavedTrackOrder(
        [...newLocal, ...this.state.tracks],
        this.rawPersistedLibrary.trackOrderIds
      );
      const allValidIds = new Set(mergedTracks.map((t) => t.id));
      const localIds = mergedTracks.filter((t) => !t.isDemo).map((t) => t.id);

      let nextPlaylists = this.state.playlists;
      let nextFavorites = this.state.favoriteIds;

      const localVault = this.state.playlists.find((p) => p.id === 'local-vault') ?? {
        id: 'local-vault',
        name: 'Local Files',
        description: 'FLAC, WAV, MP3, M4A, and OGG tracks from your device',
        coverUrl: createMinimalSleeveDataUrl('Local Files', 'VOX', 'Disk', 5),
        trackIds: [],
        isSystem: true,
      };

      const hasNativeLibrary = Boolean(
        snapshot &&
          (snapshot.playlists.length > 0 ||
            snapshot.tracks.length > 0 ||
            snapshot.updatedAt > 0)
      );

      if (!this.userMutatedLibraryBeforeHydrate) {
        if (hasNativeLibrary && snapshot) {
          const restoredCustom: Playlist[] = snapshot.playlists.map((p, idx) => ({
            id: p.id,
            name: p.name,
            description: p.description || 'Custom playlist',
            coverUrl:
              p.customCoverUrl ||
              createMinimalSleeveDataUrl(
                p.name,
                'VOX',
                `Set ${String(idx + 1).padStart(2, '0')}`,
                idx % 6
              ),
            customCover: Boolean(p.customCoverUrl),
            trackIds: p.trackIds.filter((id) => allValidIds.has(id)),
          }));
          nextPlaylists = [...restoredCustom, { ...localVault, trackIds: localIds }];
          nextFavorites = snapshot.favoriteIds.filter((id) => allValidIds.has(id));
        } else if (newLocal.length > 0) {
          nextPlaylists = this.state.playlists.map((p) =>
            p.id === 'local-vault' ? { ...p, trackIds: localIds } : p
          );
        }
      } else if (newLocal.length > 0) {
        nextPlaylists = this.state.playlists.map((p) =>
          p.id === 'local-vault' ? { ...p, trackIds: localIds } : p
        );
      }

      const customCount = nextPlaylists.filter((p) => !p.isSystem).length;
      this.updateState({
        tracks: mergedTracks,
        playlists: nextPlaylists,
        favoriteIds: nextFavorites,
        offlineSavedPlaylistCount: customCount,
        offlineSavedLocalCount: restoredLocal.length,
      });

      if (newLocal.length > 0 || hasNativeLibrary) {
        this.reconcilePlaybackOrder();

        const playerSnap = this.engine.getSnapshot();
        const firstLocal = newLocal[0];
        if (firstLocal && !playerSnap.isPlaying && playerSnap.currentTime === 0) {
          await this.selectTrack(firstLocal.id, false, 'all', false);
        }

        if (newLocal.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
          void this.enrichTracksInBackground(newLocal);
        }
      }
    } catch {
      // Fall back gracefully if native store is unreadable
    } finally {
      this.isHydrated = true;
      if (this.pendingPersistAfterHydrate) {
        this.pendingPersistAfterHydrate = false;
        this.persistLibrary();
      }
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void this.autoSyncOfflineMetadata();
      }
    }
  }

  private async hydrateFromOfflineDb(): Promise<void> {
    try {
      void offlineCacheDb.requestPersistentStorage();
      const [storedLocalTracks, storedSnapshot] = await Promise.all([
        offlineCacheDb.getAllLocalTracks(),
        offlineCacheDb.getLibrarySnapshot(),
      ]);

      const restoredLocal: Track[] = storedLocalTracks
        .filter((rec) => !this.deletedTrackIds.has(rec.id))
        .sort((a, b) => b.importedAt - a.importedAt)
        .map((rec) => {
          const objectUrl = URL.createObjectURL(rec.audioBlob);
          const coverUrl =
            rec.coverDataUrl || createMinimalSleeveDataUrl(rec.title, rec.artist, rec.album);
          return {
            id: rec.id,
            fingerprint: rec.fingerprint,
            originalFilename: rec.originalFilename,
            title: rec.title,
            artist: rec.artist,
            album: rec.album,
            duration: rec.duration,
            src: objectUrl,
            format: rec.format,
            specLabel: rec.specLabel,
            coverUrl,
            hasEmbeddedCover: rec.hasEmbeddedCover,
            trackNumber: rec.trackNumber,
            fileSize: rec.fileSize,
            isDemo: false,
            waveformPeaks: rec.waveformPeaks,
          };
        });

      const existingIds = new Set(this.state.tracks.map((t) => t.id));
      const newLocal = restoredLocal.filter((t) => !existingIds.has(t.id));
      const mergedTracks = applySavedTrackOrder(
        [...newLocal, ...this.state.tracks],
        this.rawPersistedLibrary.trackOrderIds
      );
      const allValidIds = new Set(mergedTracks.map((t) => t.id));
      const localIds = mergedTracks.filter((t) => !t.isDemo).map((t) => t.id);

      let nextPlaylists = this.state.playlists;
      let nextFavorites = this.state.favoriteIds;

      const localVault = this.state.playlists.find((p) => p.id === 'local-vault') ?? {
        id: 'local-vault',
        name: 'Local Files',
        description: 'FLAC, WAV, and MP3 tracks imported from your device',
        coverUrl: createMinimalSleeveDataUrl('Local Files', 'VOX', 'Disk', 5),
        trackIds: [],
        isSystem: true,
      };

      if (!this.userMutatedLibraryBeforeHydrate) {
        if (storedSnapshot) {
          const restoredCustom: Playlist[] = storedSnapshot.playlists.map((p, idx) => ({
            id: p.id,
            name: p.name,
            description: p.description || 'Custom playlist',
            coverUrl:
              p.customCoverUrl ||
              createMinimalSleeveDataUrl(
                p.name,
                'VOX',
                `Set ${String(idx + 1).padStart(2, '0')}`,
                idx % 6
              ),
            customCover: Boolean(p.customCoverUrl),
            trackIds: p.trackIds.filter((id) => allValidIds.has(id)),
          }));

          nextPlaylists = [...restoredCustom, { ...localVault, trackIds: localIds }];
          nextFavorites = storedSnapshot.favoriteIds.filter((id) => allValidIds.has(id));
        } else if (
          Array.isArray(this.rawPersistedLibrary.playlists) &&
          this.rawPersistedLibrary.playlists.length > 0
        ) {
          // Fallback to localStorage mirror while preserving local track IDs that just hydrated
          const restoredCustom: Playlist[] = this.rawPersistedLibrary.playlists.map((p, idx) => ({
            id: p.id,
            name: p.name,
            description: p.description || 'Custom playlist',
            coverUrl:
              p.customCoverUrl ||
              createMinimalSleeveDataUrl(
                p.name,
                'VOX',
                `Set ${String(idx + 1).padStart(2, '0')}`,
                idx % 6
              ),
            customCover: Boolean(p.customCoverUrl),
            trackIds: Array.isArray(p.trackIds)
              ? p.trackIds.filter((id) => allValidIds.has(id))
              : [],
          }));
          nextPlaylists = [...restoredCustom, { ...localVault, trackIds: localIds }];
          if (Array.isArray(this.rawPersistedLibrary.favoriteIds)) {
            nextFavorites = this.rawPersistedLibrary.favoriteIds.filter((id) =>
              allValidIds.has(id)
            );
          }
        } else if (newLocal.length > 0) {
          nextPlaylists = this.state.playlists.map((p) =>
            p.id === 'local-vault' ? { ...p, trackIds: localIds } : p
          );
        }
      } else if (newLocal.length > 0) {
        nextPlaylists = this.state.playlists.map((p) =>
          p.id === 'local-vault' ? { ...p, trackIds: localIds } : p
        );
      }

      this.updateState({
        tracks: mergedTracks,
        playlists: nextPlaylists,
        favoriteIds: nextFavorites,
        offlineSavedPlaylistCount: storedSnapshot?.playlists.length ?? 0,
        offlineSavedLocalCount: restoredLocal.length,
      });

      if (newLocal.length > 0 || storedSnapshot) {
        this.reconcilePlaybackOrder();

        // If user hasn't started playing yet and has restored local tracks, load the first local track gently
        const playerSnap = this.engine.getSnapshot();
        const firstLocal = newLocal[0];
        if (firstLocal && !playerSnap.isPlaying && playerSnap.currentTime === 0) {
          await this.selectTrack(firstLocal.id, false, 'all', false);
        }

        // Quietly enrich any restored tracks & prefetch offline info when online
        if (newLocal.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
          void this.enrichTracksInBackground(newLocal);
        }
      }
    } catch {
      // Ignore offline hydration issues cleanly
    } finally {
      this.isHydrated = true;
      if (this.pendingPersistAfterHydrate) {
        this.pendingPersistAfterHydrate = false;
        this.persistLibrary();
      }
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void this.autoSyncOfflineMetadata();
      }
    }
  }

  private async refreshOfflineCounts(): Promise<{ playlists: number; localTracks: number }> {
    const [storedLocal, storedSnapshot] = await Promise.all([
      offlineCacheDb.getAllLocalTracks(),
      offlineCacheDb.getLibrarySnapshot(),
    ]);
    const counts = {
      playlists: storedSnapshot?.playlists.length ?? 0,
      localTracks: storedLocal.length,
    };
    this.updateState({
      offlineSavedPlaylistCount: counts.playlists,
      offlineSavedLocalCount: counts.localTracks,
    });
    return counts;
  }

  private buildLibrarySnapshot(): {
    snapshot: StoredLibrarySnapshot;
    customPlaylists: Playlist[];
  } {
    const customPlaylists = this.state.playlists.filter((p) => !p.isSystem);
    const snapshot: StoredLibrarySnapshot = {
      favoriteIds: [...this.state.favoriteIds],
      playlists: customPlaylists.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        trackIds: [...p.trackIds],
        customCoverUrl: p.customCover ? p.coverUrl : undefined,
      })),
      updatedAt: Date.now(),
    };
    return { snapshot, customPlaylists };
  }

  private writeLibraryLocalStorageMirror(customPlaylists: readonly Playlist[]): void {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedLibraryData = {
        favoriteIds: [...this.state.favoriteIds],
        trackOrderIds: this.state.tracks.map((t) => t.id),
        playlists: customPlaylists.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          trackIds: [...p.trackIds],
          customCoverUrl: p.customCover && p.coverUrl.length < 180_000 ? p.coverUrl : undefined,
        })),
      };
      window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // If localStorage is full (e.g. many large covers), fall back without inline covers (IndexedDB holds them all)
      try {
        const slim: PersistedLibraryData = {
          favoriteIds: [...this.state.favoriteIds],
          trackOrderIds: this.state.tracks.map((t) => t.id),
          playlists: customPlaylists.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            trackIds: [...p.trackIds],
          })),
        };
        window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(slim));
      } catch {
        // Ignore storage failures
      }
    }
  }

  private buildNativeLibrarySnapshot(): NativeLibrarySnapshot {
    const customPlaylists = this.state.playlists.filter((p) => !p.isSystem);
    const now = Date.now();
    const localTracks: NativeTrackRecord[] = this.state.tracks
      .filter((t) => !t.isDemo && Boolean(t.filePath))
      .map((t, idx) => ({
        id: t.id,
        filePath: t.filePath ?? '',
        fingerprint:
          t.fingerprint ?? `${(t.originalFilename ?? t.title).toLowerCase()}::${t.fileSize ?? 0}`,
        originalFilename: t.originalFilename ?? `${t.title}.${t.format.toLowerCase()}`,
        title: t.title,
        artist: t.artist,
        album: t.album,
        duration: t.duration,
        format: t.format,
        specLabel: t.specLabel,
        coverFilename: t.coverFilename ?? null,
        coverDataUrl:
          !t.coverFilename && t.hasEmbeddedCover && t.coverUrl.startsWith('data:')
            ? t.coverUrl
            : null,
        hasEmbeddedCover: Boolean(t.hasEmbeddedCover),
        trackNumber: t.trackNumber ?? null,
        fileSize: t.fileSize ?? 0,
        waveformPeaks: [...t.waveformPeaks],
        importedAt: Math.max(1, now - idx),
      }));

    return {
      tracks: localTracks,
      playlists: customPlaylists.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        trackIds: [...p.trackIds],
        customCoverUrl: p.customCover ? p.coverUrl : null,
      })),
      favoriteIds: [...this.state.favoriteIds],
      updatedAt: Date.now(),
    };
  }

  private persistLibrary(): void {
    if (!this.isHydrated) {
      this.pendingPersistAfterHydrate = true;
      this.userMutatedLibraryBeforeHydrate = true;
      return;
    }
    const { snapshot, customPlaylists } = this.buildLibrarySnapshot();
    this.writeLibraryLocalStorageMirror(customPlaylists);
    if (isTauriRuntime()) {
      const nativeSnapshot = this.buildNativeLibrarySnapshot();
      void saveNativeLibrary(nativeSnapshot).then((ok) => {
        if (ok) {
          this.updateState({
            offlineSavedPlaylistCount: customPlaylists.length,
            offlineSavedLocalCount: nativeSnapshot.tracks.length,
          });
        }
      });
      return;
    }
    // Primary high-capacity local persistence (IndexedDB — stores ALL local track IDs & custom covers)
    void offlineCacheDb.putLibrarySnapshot(snapshot).then((ok) => {
      if (ok) {
        this.updateState({ offlineSavedPlaylistCount: customPlaylists.length });
      }
    });
  }

  private async persistLibraryAsync(): Promise<boolean> {
    const { snapshot, customPlaylists } = this.buildLibrarySnapshot();
    this.writeLibraryLocalStorageMirror(customPlaylists);
    if (isTauriRuntime()) {
      const nativeSnapshot = this.buildNativeLibrarySnapshot();
      const ok = await saveNativeLibrary(nativeSnapshot);
      if (ok) {
        this.updateState({
          offlineSavedPlaylistCount: customPlaylists.length,
          offlineSavedLocalCount: nativeSnapshot.tracks.length,
        });
      }
      return ok;
    }
    const ok = await offlineCacheDb.putLibrarySnapshot(snapshot);
    if (ok) {
      this.updateState({ offlineSavedPlaylistCount: customPlaylists.length });
    }
    return ok;
  }

  private persistLocalTrackRecord(
    track: Track,
    audioBlob: Blob,
    fallbackCoverDataUrl: string | null = null,
    importedAt = Date.now()
  ): Promise<boolean> {
    const job = (async (): Promise<boolean> => {
      if (this.deletedTrackIds.has(track.id)) return false;

      let coverDataUrl: string | null = fallbackCoverDataUrl;
      if (track.hasEmbeddedCover) {
        const converted = await urlToCompactCoverDataUrl(track.coverUrl, 480);
        coverDataUrl = converted ?? fallbackCoverDataUrl;
      }

      if (this.deletedTrackIds.has(track.id)) return false;

      const record: StoredLocalTrackRecord = {
        id: track.id,
        fingerprint: track.fingerprint ?? `${track.originalFilename ?? track.title}::${track.fileSize ?? audioBlob.size}`,
        originalFilename: track.originalFilename ?? `${track.title}.${track.format.toLowerCase()}`,
        fileSize: track.fileSize ?? audioBlob.size,
        fileType: audioBlob.type || 'audio/mpeg',
        audioBlob,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration,
        format: track.format,
        specLabel: track.specLabel,
        coverDataUrl,
        hasEmbeddedCover: Boolean(track.hasEmbeddedCover),
        trackNumber: track.trackNumber,
        waveformPeaks: track.waveformPeaks,
        importedAt,
      };

      const ok = await offlineCacheDb.putLocalTrack(record);
      return ok;
    })();

    this.pendingLocalSaves.set(track.id, job);
    void job.finally(() => {
      if (this.pendingLocalSaves.get(track.id) === job) {
        this.pendingLocalSaves.delete(track.id);
      }
    });
    return job;
  }

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): PlaylistStoreState => {
    return this.state;
  };

  private updateState(patch: Partial<PlaylistStoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  public getVisibleTracks(): readonly Track[] {
    const query = this.state.searchQuery.trim().toLowerCase();
    return this.state.tracks.filter((track) => {
      if (this.state.activeFilter === 'local' && track.isDemo) {
        return false;
      }
      if (this.state.activeFilter === 'demo' && !track.isDemo) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        track.title.toLowerCase().includes(query) ||
        track.artist.toLowerCase().includes(query) ||
        track.album.toLowerCase().includes(query)
      );
    });
  }

  public getTracksForPlaylist(playlistId: string): readonly Track[] {
    if (playlistId === 'all') {
      return this.state.tracks;
    }
    if (playlistId === 'liked') {
      const trackMap = new Map(this.state.tracks.map((t) => [t.id, t]));
      return this.state.favoriteIds
        .map((id) => trackMap.get(id))
        .filter((t): t is Track => Boolean(t));
    }
    if (playlistId === 'local-vault') {
      return this.state.tracks.filter((t) => !t.isDemo);
    }
    const playlist = this.state.playlists.find((p) => p.id === playlistId);
    if (!playlist) {
      return this.state.tracks;
    }
    const trackMap = new Map(this.state.tracks.map((t) => [t.id, t]));
    return playlist.trackIds
      .map((id) => trackMap.get(id))
      .filter((t): t is Track => Boolean(t));
  }

  public getQueuedTracks(): readonly Track[] {
    const trackMap = new Map(this.state.tracks.map((t) => [t.id, t]));
    return this.state.queueIds
      .map((id) => trackMap.get(id))
      .filter((t): t is Track => Boolean(t));
  }

  private getPlayableContextTracks(contextId: string): readonly Track[] {
    const contextTracks = this.getTracksForPlaylist(contextId).filter((t) => !t.errorReason);
    if (contextTracks.length > 0) {
      return contextTracks;
    }
    return this.state.tracks.filter((t) => !t.errorReason);
  }

  private buildPlaybackOrder(
    contextId: string,
    pinnedTrackId: string | null,
    options?: { readonly avoidFirstId?: string | null; readonly avoidFirstArtist?: string | null }
  ): { readonly orderIds: string[]; readonly cursor: number } {
    const playable = this.getPlayableContextTracks(contextId);
    if (playable.length === 0) {
      return { orderIds: [], cursor: 0 };
    }
    const shuffle = this.engine.getSnapshot().shuffle;
    const orderIds = shuffle
      ? buildBalancedShuffleOrder(playable, {
          pinnedFirstId: pinnedTrackId,
          avoidFirstId: options?.avoidFirstId,
          avoidFirstArtist: options?.avoidFirstArtist,
        })
      : playable.map((t) => t.id);

    const cursor = pinnedTrackId ? Math.max(0, orderIds.indexOf(pinnedTrackId)) : 0;
    return { orderIds, cursor };
  }

  private pushHistory(trackId: string | null): void {
    if (!trackId) return;
    const last = this.historyIds[this.historyIds.length - 1];
    if (last !== trackId) {
      this.historyIds.push(trackId);
      if (this.historyIds.length > 200) {
        this.historyIds.shift();
      }
    }
  }

  public getPlaybackContextName(): string {
    const ctx = this.state.playbackContextId;
    if (ctx === 'all') return 'library';
    if (ctx === 'liked') return 'Liked';
    if (ctx === 'local-vault') return 'Local Files';
    return this.state.playlists.find((p) => p.id === ctx)?.name ?? 'library';
  }

  public getUpcomingTracks(limit = 14): readonly Track[] {
    const trackMap = new Map(this.state.tracks.map((t) => [t.id, t]));
    const { playbackOrderIds, playbackCursor } = this.state;
    if (playbackOrderIds.length === 0) return [];

    const after = playbackOrderIds.slice(playbackCursor + 1);
    const repeat = this.engine.getSnapshot().repeat;
    const shuffle = this.engine.getSnapshot().shuffle;

    // When linear + repeat all, preview wrapped tracks; when shuffled, only show genuine remaining deck items
    const ids =
      !shuffle && repeat === 'all' && after.length < limit
        ? [...after, ...playbackOrderIds.slice(0, playbackCursor)]
        : after;

    return ids
      .map((id) => trackMap.get(id))
      .filter((t): t is Track => t !== undefined && !t.errorReason)
      .slice(0, limit);
  }

  public toggleShuffle(): void {
    this.engine.toggleShuffle();
    const isNowShuffled = this.engine.getSnapshot().shuffle;
    const currentTrackId = this.engine.getSnapshot().currentTrackId;
    const { orderIds, cursor } = this.buildPlaybackOrder(
      this.state.playbackContextId,
      currentTrackId
    );
    this.updateState({
      playbackOrderIds: orderIds,
      playbackCursor: cursor,
    });
    const ctxName = this.getPlaybackContextName();
    this.postNotice(
      'neutral',
      isNowShuffled
        ? `Shuffle on · ${orderIds.length} tracks balanced (${ctxName})`
        : `Shuffle off · Original ${ctxName} order`,
      2600
    );
  }

  public reshuffleUpcoming(): void {
    if (!this.engine.getSnapshot().shuffle) {
      this.engine.toggleShuffle();
    }
    const currentTrackId = this.engine.getSnapshot().currentTrackId;
    const { orderIds, cursor } = this.buildPlaybackOrder(
      this.state.playbackContextId,
      currentTrackId
    );
    this.updateState({
      playbackOrderIds: orderIds,
      playbackCursor: cursor,
    });
    this.postNotice('neutral', 'Reshuffled upcoming queue', 2200);
  }

  public enqueueNext(trackId: string): void {
    const track = this.getTrackById(trackId);
    if (!track) return;
    this.updateState({ queueIds: [trackId, ...this.state.queueIds] });
    this.postNotice('neutral', `Queued "${track.title}" next`, 2800);
  }

  public removeFromQueue(index: number): void {
    if (index < 0 || index >= this.state.queueIds.length) return;
    const next = this.state.queueIds.filter((_, idx) => idx !== index);
    this.updateState({ queueIds: next });
  }

  public moveQueueItem(fromIndex: number, toIndex: number): void {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.state.queueIds.length ||
      toIndex >= this.state.queueIds.length
    ) {
      return;
    }
    const copy = [...this.state.queueIds];
    const [moved] = copy.splice(fromIndex, 1);
    if (moved !== undefined) {
      copy.splice(toIndex, 0, moved);
      this.updateState({ queueIds: copy });
    }
  }

  public clearQueue(): void {
    if (this.state.queueIds.length === 0) return;
    this.updateState({ queueIds: [] });
    this.postNotice('neutral', 'Cleared Up Next queue', 2400);
  }

  private reconcilePlaybackOrder(): void {
    const playableIds = this.getPlayableContextTracks(this.state.playbackContextId).map((t) => t.id);
    const playableSet = new Set(playableIds);
    const currentId = this.engine.getSnapshot().currentTrackId;

    if (!this.engine.getSnapshot().shuffle) {
      const nextCursor = currentId ? Math.max(0, playableIds.indexOf(currentId)) : 0;
      this.updateState({ playbackOrderIds: playableIds, playbackCursor: nextCursor });
      return;
    }

    // Preserve existing shuffled order for remaining valid tracks & splice newly added tracks into future slots
    const kept = this.state.playbackOrderIds.filter((id) => playableSet.has(id));
    const keptSet = new Set(kept);
    const additions = playableIds.filter((id) => !keptSet.has(id));

    let nextOrder = [...kept];
    const currentIdx = currentId ? nextOrder.indexOf(currentId) : -1;
    const minInsertIdx = currentIdx >= 0 ? currentIdx + 1 : 0;

    for (const addedId of additions) {
      const span = Math.max(1, nextOrder.length - minInsertIdx + 1);
      const insertAt = minInsertIdx + Math.floor(Math.random() * span);
      nextOrder.splice(insertAt, 0, addedId);
    }

    if (nextOrder.length === 0 && playableIds.length > 0) {
      const rebuilt = this.buildPlaybackOrder(this.state.playbackContextId, currentId);
      nextOrder = rebuilt.orderIds;
    }

    const nextCursor = currentId
      ? Math.max(0, nextOrder.indexOf(currentId))
      : Math.min(this.state.playbackCursor, Math.max(0, nextOrder.length - 1));

    this.updateState({ playbackOrderIds: nextOrder, playbackCursor: nextCursor });
  }

  public isFavorite(trackId: string): boolean {
    return this.state.favoriteIds.includes(trackId);
  }

  public toggleFavorite(trackId: string): void {
    const exists = this.state.favoriteIds.includes(trackId);
    const nextFavorites = exists
      ? this.state.favoriteIds.filter((id) => id !== trackId)
      : [trackId, ...this.state.favoriteIds];
    this.updateState({ favoriteIds: nextFavorites });
    if (this.state.playbackContextId === 'liked') {
      this.reconcilePlaybackOrder();
    }
    this.persistLibrary();
  }

  public createPlaylist(
    name?: string,
    options?: {
      readonly description?: string;
      readonly coverUrl?: string | null;
      readonly customCover?: boolean;
    }
  ): Playlist {
    const customCount = this.state.playlists.filter((p) => !p.isSystem).length + 1;
    const finalName = name?.trim() || `Playlist ${customCount}`;
    const finalDescription = options?.description?.trim() || 'Custom playlist';
    const hasCustomCover = Boolean(options?.coverUrl && options?.customCover !== false);
    const created: Playlist = {
      id: `pl-${Date.now()}`,
      name: finalName,
      description: finalDescription,
      coverUrl: hasCustomCover
        ? options!.coverUrl!
        : createMinimalSleeveDataUrl(
            finalName,
            'VOX',
            `Set ${String(customCount).padStart(2, '0')}`,
            customCount % 6
          ),
      customCover: hasCustomCover,
      trackIds: [],
    };
    this.updateState({
      playlists: [created, ...this.state.playlists],
    });
    this.persistLibrary();
    this.postNotice('neutral', `Created "${finalName}"`, 3200);
    return created;
  }

  public renamePlaylist(playlistId: string, nextName: string): void {
    this.updatePlaylistDetails(playlistId, { name: nextName });
  }

  public async updatePlaylistDetails(
    playlistId: string,
    patch: {
      readonly name?: string;
      readonly description?: string;
      readonly coverFile?: File | null;
      readonly coverUrl?: string | null;
      readonly resetCover?: boolean;
    }
  ): Promise<void> {
    const targetIdx = this.state.playlists.findIndex((p) => p.id === playlistId);
    const target = targetIdx >= 0 ? this.state.playlists[targetIdx] : null;
    if (!target || target.isSystem) return;

    const nextName = patch.name !== undefined ? patch.name.trim() || target.name : target.name;
    const nextDescription =
      patch.description !== undefined
        ? patch.description.trim() || 'Custom playlist'
        : target.description;

    let nextCoverUrl = target.coverUrl;
    let nextCustomCover = Boolean(target.customCover);

    if (patch.coverFile) {
      try {
        nextCoverUrl = await fitImageFileToSquareDataUrl(patch.coverFile, 512);
        nextCustomCover = true;
      } catch {
        this.postNotice('amber', 'Could not read selected image file', 3200);
      }
    } else if (patch.resetCover) {
      nextCoverUrl = createMinimalSleeveDataUrl(
        nextName,
        'VOX',
        `Set ${String(targetIdx + 1).padStart(2, '0')}`,
        targetIdx % 6
      );
      nextCustomCover = false;
    } else if (patch.coverUrl) {
      const compact = await urlToCompactCoverDataUrl(patch.coverUrl, 512);
      nextCoverUrl = compact ?? patch.coverUrl;
      nextCustomCover = true;
    } else if (!nextCustomCover && nextName !== target.name) {
      nextCoverUrl = createMinimalSleeveDataUrl(
        nextName,
        'VOX',
        `Set ${String(targetIdx + 1).padStart(2, '0')}`,
        targetIdx % 6
      );
    }

    const nextPlaylists = this.state.playlists.map((p) =>
      p.id === playlistId
        ? {
            ...p,
            name: nextName,
            description: nextDescription,
            coverUrl: nextCoverUrl,
            customCover: nextCustomCover,
          }
        : p
    );

    this.updateState({ playlists: nextPlaylists });
    this.persistLibrary();
    this.postNotice('neutral', `Updated "${nextName}"`, 2600);
  }

  public async setPlaylistCover(playlistId: string, file: File): Promise<void> {
    const target = this.state.playlists.find((p) => p.id === playlistId);
    if (!target || target.isSystem) return;
    try {
      const fittedDataUrl = await fitImageFileToSquareDataUrl(file, 512);
      const nextPlaylists = this.state.playlists.map((p) =>
        p.id === playlistId ? { ...p, coverUrl: fittedDataUrl, customCover: true } : p
      );
      this.updateState({ playlists: nextPlaylists });
      this.persistLibrary();
      this.postNotice('neutral', `Updated cover for "${target.name}"`, 2800);
    } catch {
      this.postNotice('amber', 'Could not read selected image file', 3200);
    }
  }

  public resetPlaylistCover(playlistId: string): void {
    const targetIdx = this.state.playlists.findIndex((p) => p.id === playlistId);
    const target = targetIdx >= 0 ? this.state.playlists[targetIdx] : null;
    if (!target || target.isSystem) return;
    const defaultCover = createMinimalSleeveDataUrl(
      target.name,
      'VOX',
      `Set ${String(targetIdx + 1).padStart(2, '0')}`,
      targetIdx % 6
    );
    const nextPlaylists = this.state.playlists.map((p) =>
      p.id === playlistId ? { ...p, coverUrl: defaultCover, customCover: false } : p
    );
    this.updateState({ playlists: nextPlaylists });
    this.persistLibrary();
    this.postNotice('neutral', `Reset cover for "${target.name}"`, 2400);
  }

  public addTrackToPlaylist(playlistId: string, trackId: string): void {
    const targetPlaylist = this.state.playlists.find((p) => p.id === playlistId);
    const track = this.getTrackById(trackId);
    if (!targetPlaylist || !track || targetPlaylist.isSystem) return;
    if (targetPlaylist.trackIds.includes(trackId)) {
      this.postNotice('neutral', `"${track.title}" is already in ${targetPlaylist.name}`, 2800);
      return;
    }
    const nextPlaylists = this.state.playlists.map((p) =>
      p.id === playlistId ? { ...p, trackIds: [...p.trackIds, trackId] } : p
    );
    this.updateState({ playlists: nextPlaylists });
    if (this.state.playbackContextId === playlistId) {
      this.reconcilePlaybackOrder();
    }
    this.persistLibrary();
    this.postNotice('neutral', `Added "${track.title}" to ${targetPlaylist.name}`, 3200);
  }

  public removeTrackFromPlaylist(playlistId: string, trackId: string): void {
    const targetPlaylist = this.state.playlists.find((p) => p.id === playlistId);
    const track = this.getTrackById(trackId);
    if (!targetPlaylist || targetPlaylist.isSystem) return;
    const nextPlaylists = this.state.playlists.map((p) =>
      p.id === playlistId
        ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) }
        : p
    );
    this.updateState({ playlists: nextPlaylists });
    if (this.state.playbackContextId === playlistId) {
      this.reconcilePlaybackOrder();
    }
    this.persistLibrary();
    if (track) {
      this.postNotice('neutral', `Removed "${track.title}" from ${targetPlaylist.name}`, 2800);
    }
  }

  public reorderTracksInCollection(
    collectionId: string,
    draggedTrackId: string,
    targetTrackId: string,
    insertAfter: boolean
  ): void {
    if (collectionId === 'all' || collectionId === 'local-vault') {
      const currentIds = this.state.tracks.map((t) => t.id);
      const nextIds = moveIdRelative(currentIds, draggedTrackId, targetTrackId, insertAfter);
      if (!nextIds) return;
      const byId = new Map(this.state.tracks.map((t) => [t.id, t]));
      const nextTracks = nextIds
        .map((id) => byId.get(id))
        .filter((t): t is Track => Boolean(t));
      const localIds = nextTracks.filter((t) => !t.isDemo).map((t) => t.id);
      const nextPlaylists = this.state.playlists.map((p) =>
        p.id === 'local-vault' ? { ...p, trackIds: localIds } : p
      );
      this.updateState({ tracks: nextTracks, playlists: nextPlaylists });
      if (
        this.state.playbackContextId === 'all' ||
        this.state.playbackContextId === 'local-vault'
      ) {
        this.reconcilePlaybackOrder();
      }
      this.persistLibrary();
      return;
    }

    if (collectionId === 'liked') {
      const nextFavorites = moveIdRelative(
        this.state.favoriteIds,
        draggedTrackId,
        targetTrackId,
        insertAfter
      );
      if (!nextFavorites) return;
      this.updateState({ favoriteIds: nextFavorites });
      if (this.state.playbackContextId === 'liked') {
        this.reconcilePlaybackOrder();
      }
      this.persistLibrary();
      return;
    }

    const targetPlaylist = this.state.playlists.find(
      (p) => p.id === collectionId && !p.isSystem
    );
    if (!targetPlaylist) return;
    const nextTrackIds = moveIdRelative(
      targetPlaylist.trackIds,
      draggedTrackId,
      targetTrackId,
      insertAfter
    );
    if (!nextTrackIds) return;

    const nextPlaylists = this.state.playlists.map((p) =>
      p.id === collectionId ? { ...p, trackIds: nextTrackIds } : p
    );
    this.updateState({ playlists: nextPlaylists });
    if (this.state.playbackContextId === collectionId) {
      this.reconcilePlaybackOrder();
    }
    this.persistLibrary();
  }

  public deletePlaylist(playlistId: string): void {
    const target = this.state.playlists.find((p) => p.id === playlistId);
    if (!target || target.isSystem) return;
    this.updateState({
      playlists: this.state.playlists.filter((p) => p.id !== playlistId),
    });
    this.persistLibrary();
    this.postNotice('neutral', `Deleted "${target.name}"`, 2800);
  }

  /**
   * Permanently removes a track from VOX (library, favorites, queue, playlists,
   * playback deck) AND deletes its stored audio blob & cached metadata from
   * VOX's local IndexedDB vault/folder.
   */
  public async deleteTrack(trackId: string): Promise<void> {
    const target = this.getTrackById(trackId);
    if (!target) return;

    const playerSnap = this.engine.getSnapshot();
    const wasCurrent = playerSnap.currentTrackId === trackId;
    const wasPlaying = playerSnap.isPlaying;

    // Determine fallback next track BEFORE removing from order
    let replacementTrackId: string | null = null;
    if (wasCurrent) {
      const orderIds = this.state.playbackOrderIds;
      const curIdx = orderIds.indexOf(trackId);
      const after = curIdx >= 0 ? orderIds.slice(curIdx + 1) : [];
      const before = curIdx > 0 ? orderIds.slice(0, curIdx) : [];
      replacementTrackId =
        [...after, ...before].find((id) => id !== trackId && Boolean(this.getTrackById(id))) ??
        this.state.tracks.find((t) => t.id !== trackId && !t.errorReason)?.id ??
        null;
    }

    const nextTracks = this.state.tracks.filter((t) => t.id !== trackId);
    const nextFavorites = this.state.favoriteIds.filter((id) => id !== trackId);
    const nextQueue = this.state.queueIds.filter((id) => id !== trackId);
    const nextPlaylists = this.state.playlists.map((p) => ({
      ...p,
      trackIds: p.trackIds.filter((id) => id !== trackId),
    }));
    this.historyIds = this.historyIds.filter((id) => id !== trackId);

    this.updateState({
      tracks: nextTracks,
      favoriteIds: nextFavorites,
      queueIds: nextQueue,
      playlists: nextPlaylists,
    });
    this.reconcilePlaybackOrder();
    this.persistLibrary();

    // Permanently remove from VOX's native registry or local IndexedDB vault & free blob URL
    if (!target.isDemo) {
      this.deletedTrackIds.add(trackId);
      this.localBlobCache.delete(trackId);
      if (isTauriRuntime()) {
        await removeNativeTrack(trackId);
        if (target.fingerprint) {
          await offlineCacheDb.deleteTrackMeta(target.fingerprint);
        }
        this.updateState({
          offlineSavedLocalCount: this.state.tracks.filter((t) => !t.isDemo).length,
        });
      } else {
        const inflight = this.pendingLocalSaves.get(trackId);
        if (inflight) {
          await inflight;
        }
        if (target.src.startsWith('blob:')) {
          URL.revokeObjectURL(target.src);
        }
        await offlineCacheDb.deleteLocalTrack(trackId);
        if (target.fingerprint) {
          await offlineCacheDb.deleteTrackMeta(target.fingerprint);
        }
        void this.refreshOfflineCounts();
      }
    }

    if (wasCurrent) {
      if (replacementTrackId) {
        await this.selectTrack(replacementTrackId, wasPlaying);
      } else {
        this.engine.clearTrack();
        void this.lyrics.fetchForTrack(null, 0);
        void this.artistInfo.fetchForArtist(null);
      }
    }

    this.postNotice(
      'neutral',
      target.isDemo || isTauriRuntime()
        ? `Removed "${target.title}" from VOX`
        : `Deleted "${target.title}" from VOX & local vault`,
      3200
    );
  }

  public getTrackById(trackId: string | null): Track | null {
    if (!trackId) {
      return null;
    }
    return this.state.tracks.find((t) => t.id === trackId) ?? null;
  }

  public setFilter(filter: CollectionFilter): void {
    this.updateState({ activeFilter: filter });
  }

  public setSearchQuery(query: string): void {
    this.updateState({ searchQuery: query });
  }

  public dismissNotice(): void {
    if (this.noticeTimer !== null) {
      window.clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.updateState({ notice: null });
  }

  public postNotice(tone: IngestNotice['tone'], message: string, autoClearMs = 4500): void {
    if (this.noticeTimer !== null) {
      window.clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    const notice: IngestNotice = {
      id: `notice-${Date.now()}`,
      tone,
      message,
      timestamp: Date.now(),
    };
    this.updateState({ notice });

    if (autoClearMs > 0) {
      this.noticeTimer = window.setTimeout(() => {
        this.noticeTimer = null;
        this.updateState({ notice: null });
      }, autoClearMs);
    }
  }

  public async selectTrack(
    trackId: string,
    autoPlay = true,
    contextId?: string,
    fromQueuePreview = false
  ): Promise<void> {
    const track = this.getTrackById(trackId);
    if (!track) {
      return;
    }

    const prevTrackId = this.engine.getSnapshot().currentTrackId;
    if (prevTrackId && prevTrackId !== trackId) {
      this.pushHistory(prevTrackId);
    }

    this.isPlayingManualQueue = false;
    const nextContextId = contextId ?? this.state.playbackContextId;
    const shuffle = this.engine.getSnapshot().shuffle;
    const existingIdx = this.state.playbackOrderIds.indexOf(trackId);

    if (fromQueuePreview && existingIdx >= 0) {
      // Jumping to an upcoming track inside the Queue preserves the current shuffled deck
      this.updateState({ playbackCursor: existingIdx });
    } else if (
      nextContextId === this.state.playbackContextId &&
      !shuffle &&
      existingIdx >= 0
    ) {
      this.updateState({ playbackCursor: existingIdx });
    } else {
      // Starting playback from Index/Playlist builds a fresh balanced shuffle deck pinned on clicked track
      const { orderIds, cursor } = this.buildPlaybackOrder(nextContextId, trackId);
      this.updateState({
        playbackContextId: nextContextId,
        playbackOrderIds: orderIds,
        playbackCursor: cursor,
      });
    }

    await this.engine.loadTrack(track, autoPlay);
    void this.lyrics.fetchForTrack(track, 0);
    void this.artistInfo.fetchForArtist(track.artist);
  }

  public async playQueuedTrack(index: number): Promise<void> {
    const targetId = this.state.queueIds[index];
    if (!targetId) return;
    const targetTrack = this.getTrackById(targetId);
    if (!targetTrack) return;

    const prevTrackId = this.engine.getSnapshot().currentTrackId;
    if (prevTrackId && prevTrackId !== targetId) {
      this.pushHistory(prevTrackId);
    }

    const remaining = this.state.queueIds.filter((_, idx) => idx !== index);
    this.isPlayingManualQueue = true;
    this.updateState({ queueIds: remaining });
    await this.engine.loadTrack(targetTrack, true);
    void this.lyrics.fetchForTrack(targetTrack, 0);
    void this.artistInfo.fetchForArtist(targetTrack.artist);
  }

  public async nextTrack(fromEnded = false): Promise<void> {
    const player = this.engine.getSnapshot();
    const prevTrackId = player.currentTrackId;

    // Priority 1: Consume user's manual Up Next queue without disturbing the shuffle deck cursor
    while (this.state.queueIds.length > 0) {
      const [nextQueuedId, ...rest] = this.state.queueIds;
      this.updateState({ queueIds: rest });
      if (nextQueuedId) {
        const queuedTrack = this.getTrackById(nextQueuedId);
        if (queuedTrack && !queuedTrack.errorReason) {
          this.pushHistory(prevTrackId);
          this.isPlayingManualQueue = true;
          await this.engine.loadTrack(queuedTrack, true);
          void this.lyrics.fetchForTrack(queuedTrack, 0);
          void this.artistInfo.fetchForArtist(queuedTrack.artist);
          return;
        }
      }
    }

    // Priority 2: Advance deterministically along the active playbackOrderIds deck
    let orderIds = this.state.playbackOrderIds;
    let cursor = this.state.playbackCursor;

    if (orderIds.length === 0) {
      const rebuilt = this.buildPlaybackOrder(this.state.playbackContextId, prevTrackId);
      orderIds = rebuilt.orderIds;
      cursor = rebuilt.cursor;
      if (orderIds.length === 0) return;
    }

    // Find next playable track strictly after cursor in the current cycle
    let nextCursor = cursor + 1;
    while (nextCursor < orderIds.length) {
      const candidate = this.getTrackById(orderIds[nextCursor] ?? null);
      if (candidate && !candidate.errorReason) {
        this.pushHistory(prevTrackId);
        this.isPlayingManualQueue = false;
        this.updateState({ playbackOrderIds: orderIds, playbackCursor: nextCursor });
        await this.engine.loadTrack(candidate, true);
        void this.lyrics.fetchForTrack(candidate, 0);
        void this.artistInfo.fetchForArtist(candidate.artist);
        return;
      }
      nextCursor += 1;
    }

    // Reached end of the entire cycle!
    if (fromEnded && player.repeat === 'off') {
      const firstTrack = this.getTrackById(orderIds[0] ?? null);
      this.isPlayingManualQueue = false;
      this.updateState({ playbackOrderIds: orderIds, playbackCursor: 0 });
      if (firstTrack) {
        await this.engine.loadTrack(firstTrack, false);
        void this.lyrics.fetchForTrack(firstTrack, 0);
        void this.artistInfo.fetchForArtist(firstTrack.artist);
      }
      return;
    }

    // Wrap into a brand-new balanced shuffle cycle (if Shuffle ON) or wrap to index 0 (if OFF)
    const lastTrack = this.getTrackById(prevTrackId);
    const wrapped = player.shuffle
      ? this.buildPlaybackOrder(this.state.playbackContextId, null, {
          avoidFirstId: prevTrackId,
          avoidFirstArtist: lastTrack?.artist ?? null,
        })
      : { orderIds, cursor: 0 };

    const nextFirst = this.getTrackById(wrapped.orderIds[0] ?? null);
    if (!nextFirst) return;

    this.pushHistory(prevTrackId);
    this.isPlayingManualQueue = false;
    this.updateState({
      playbackOrderIds: wrapped.orderIds,
      playbackCursor: 0,
    });
    await this.engine.loadTrack(nextFirst, true);
    void this.lyrics.fetchForTrack(nextFirst, 0);
    void this.artistInfo.fetchForArtist(nextFirst.artist);
  }

  public async prevTrack(): Promise<void> {
    const player = this.engine.getSnapshot();
    if (player.currentTime > 3.2) {
      this.engine.seek(0);
      return;
    }

    // If returning from a manually queued track, step back to the deck track at playbackCursor
    if (this.isPlayingManualQueue) {
      const deckTrack = this.getTrackById(
        this.state.playbackOrderIds[this.state.playbackCursor] ?? null
      );
      if (deckTrack && !deckTrack.errorReason) {
        this.isPlayingManualQueue = false;
        await this.engine.loadTrack(deckTrack, player.isPlaying);
        void this.lyrics.fetchForTrack(deckTrack, 0);
        void this.artistInfo.fetchForArtist(deckTrack.artist);
        return;
      }
    }

    // Step backward cleanly through the actual deck order (works identically in Shuffle ON & OFF!)
    const orderIds = this.state.playbackOrderIds;
    let prevCursor = this.state.playbackCursor - 1;
    while (prevCursor >= 0) {
      const candidate = this.getTrackById(orderIds[prevCursor] ?? null);
      if (candidate && !candidate.errorReason) {
        this.isPlayingManualQueue = false;
        this.updateState({ playbackCursor: prevCursor });
        await this.engine.loadTrack(candidate, player.isPlaying);
        void this.lyrics.fetchForTrack(candidate, 0);
        void this.artistInfo.fetchForArtist(candidate.artist);
        return;
      }
      prevCursor -= 1;
    }

    // Fallback to cross-cycle history stack if at index 0
    while (this.historyIds.length > 0) {
      const histId = this.historyIds.pop() ?? null;
      const histTrack = this.getTrackById(histId);
      if (histTrack && !histTrack.errorReason && histTrack.id !== player.currentTrackId) {
        const idxInOrder = orderIds.indexOf(histTrack.id);
        if (idxInOrder >= 0) {
          this.updateState({ playbackCursor: idxInOrder });
        }
        this.isPlayingManualQueue = false;
        await this.engine.loadTrack(histTrack, player.isPlaying);
        void this.lyrics.fetchForTrack(histTrack, 0);
        void this.artistInfo.fetchForArtist(histTrack.artist);
        return;
      }
    }

    // Otherwise wrap to the last playable track in the deck
    for (let i = orderIds.length - 1; i >= 0; i -= 1) {
      const candidate = this.getTrackById(orderIds[i] ?? null);
      if (candidate && !candidate.errorReason) {
        this.isPlayingManualQueue = false;
        this.updateState({ playbackCursor: i });
        await this.engine.loadTrack(candidate, player.isPlaying);
        void this.lyrics.fetchForTrack(candidate, 0);
        void this.artistInfo.fetchForArtist(candidate.artist);
        return;
      }
    }
  }

  public prepareImportedPlaylist(options: {
    readonly name: string;
    readonly description: string;
    readonly coverUrl?: string | null;
    readonly targetPlaylistId?: string | null;
  }): Playlist {
    if (options.targetPlaylistId) {
      const existing = this.state.playlists.find(
        (p) => p.id === options.targetPlaylistId && !p.isSystem
      );
      if (existing) {
        return existing;
      }
    }
    return this.createPlaylist(options.name, {
      description: options.description,
      coverUrl: options.coverUrl ?? null,
      customCover: Boolean(options.coverUrl),
    });
  }

  public ingestSingleNativeScannedTrack(
    item: NativeScannedTrack,
    targetPlaylistId?: string | null
  ): Track {
    const existing = this.state.tracks.find(
      (t) =>
        !t.isDemo &&
        ((t.filePath && t.filePath.toLowerCase() === item.filePath.toLowerCase()) ||
          (t.fingerprint && t.fingerprint === item.fingerprint))
    );

    let resolvedTrack: Track;
    let isNewTrack = false;

    if (existing) {
      resolvedTrack = existing;
    } else {
      const cleaned = cleanTrackMetadata({
        rawTitle: item.title,
        rawArtist: item.artist,
        rawAlbum: item.album,
        filename: item.originalFilename,
        folderHint: item.folderHint,
        trackNumber: item.trackNumber ?? undefined,
      });

      const coverUrl = item.coverFilename
        ? buildVoxMediaCoverUrl(item.coverFilename)
        : createMinimalSleeveDataUrl(cleaned.title, cleaned.artist, cleaned.album);

      resolvedTrack = {
        id: item.id,
        filePath: item.filePath,
        coverFilename: item.coverFilename ?? undefined,
        fingerprint: item.fingerprint,
        originalFilename: item.originalFilename,
        title: cleaned.title,
        artist: cleaned.artist,
        album: cleaned.album,
        duration: item.duration,
        src: buildVoxMediaAudioUrl(item.id),
        format: item.format,
        specLabel: item.specLabel,
        coverUrl,
        hasEmbeddedCover: item.hasEmbeddedCover,
        trackNumber: cleaned.trackNumber,
        fileSize: item.fileSize,
        isDemo: false,
        waveformPeaks: item.waveformPeaks,
      };
      isNewTrack = true;
    }

    const nextTracks = isNewTrack ? [resolvedTrack, ...this.state.tracks] : this.state.tracks;
    const nextPlaylists = this.state.playlists.map((p) => {
      if (p.id === 'local-vault' && isNewTrack) {
        return { ...p, trackIds: [resolvedTrack.id, ...p.trackIds] };
      }
      if (targetPlaylistId && !p.isSystem && p.id === targetPlaylistId) {
        if (p.trackIds.includes(resolvedTrack.id)) {
          return p;
        }
        return { ...p, trackIds: [...p.trackIds, resolvedTrack.id] };
      }
      return p;
    });

    const nextFilter: CollectionFilter =
      this.state.activeFilter === 'demo' ? 'all' : this.state.activeFilter;

    this.updateState({
      tracks: nextTracks,
      playlists: nextPlaylists,
      activeFilter: nextFilter,
    });

    if (
      this.state.playbackContextId === 'all' ||
      this.state.playbackContextId === 'local-vault' ||
      (targetPlaylistId && this.state.playbackContextId === targetPlaylistId)
    ) {
      this.reconcilePlaybackOrder();
    }

    this.persistLibrary();

    if (isNewTrack && (typeof navigator === 'undefined' || navigator.onLine)) {
      void this.enrichTracksInBackground([resolvedTrack]);
    }

    return resolvedTrack;
  }

  public async ingestNativePaths(
    paths: readonly string[],
    targetCollectionId?: string
  ): Promise<void> {
    if (paths.length === 0) return;

    this.updateState({ isIngesting: true });

    let scanResult: NativeScanResult;
    try {
      scanResult = await scanNativeAudioPaths(paths);
    } catch (err) {
      this.updateState({ isIngesting: false });
      const msg = err instanceof Error ? err.message : 'Failed to scan selected audio paths';
      this.postNotice('error', msg);
      return;
    }

    await this.applyNativeScanResult(scanResult, targetCollectionId);
  }

  public async scanDeviceMusic(targetCollectionId = 'all'): Promise<void> {
    if (!isTauriRuntime()) {
      this.postNotice(
        'neutral',
        'Device music auto-scan requires the native mobile/desktop app — use Files or Folder in browser preview',
        3600
      );
      return;
    }

    this.updateState({ isIngesting: true });

    let scanResult: NativeScanResult;
    try {
      scanResult = await scanDeviceMusicLibrary();
    } catch (err) {
      this.updateState({ isIngesting: false });
      const msg = err instanceof Error ? err.message : 'Failed to scan device music folders';
      this.postNotice('error', msg);
      return;
    }

    await this.applyNativeScanResult(
      scanResult,
      targetCollectionId,
      'No supported audio files found in device music folders (use Files to pick manually)'
    );
  }

  private async applyNativeScanResult(
    scanResult: NativeScanResult,
    targetCollectionId?: string,
    emptyNotice?: string
  ): Promise<void> {
    const scannedTracks = scanResult.tracks;
    const skippedCount = scanResult.skippedCount;

    if (scannedTracks.length === 0) {
      this.updateState({ isIngesting: false });
      if (skippedCount > 0) {
        this.postNotice(
          'amber',
          `Skipped ${skippedCount} unsupported ${skippedCount === 1 ? 'file' : 'files'} (FLAC, WAV, MP3, M4A, OGG)`
        );
      } else if (emptyNotice) {
        this.postNotice('neutral', emptyNotice, 3800);
      }
      return;
    }

    const existingByKey = new Map<string, Track>();
    for (const t of this.state.tracks) {
      if (t.isDemo) continue;
      if (t.filePath) existingByKey.set(t.filePath.toLowerCase(), t);
      if (t.fingerprint) existingByKey.set(t.fingerprint, t);
    }

    const trulyNew: Track[] = [];
    const resolvedIds: string[] = [];

    for (const item of scannedTracks) {
      const dup =
        existingByKey.get(item.filePath.toLowerCase()) ??
        existingByKey.get(item.fingerprint) ??
        null;
      if (dup) {
        resolvedIds.push(dup.id);
        continue;
      }

      const cleaned = cleanTrackMetadata({
        rawTitle: item.title,
        rawArtist: item.artist,
        rawAlbum: item.album,
        filename: item.originalFilename,
        folderHint: item.folderHint,
        trackNumber: item.trackNumber ?? undefined,
      });

      const coverUrl = item.coverFilename
        ? buildVoxMediaCoverUrl(item.coverFilename)
        : createMinimalSleeveDataUrl(cleaned.title, cleaned.artist, cleaned.album);

      const track: Track = {
        id: item.id,
        filePath: item.filePath,
        coverFilename: item.coverFilename ?? undefined,
        fingerprint: item.fingerprint,
        originalFilename: item.originalFilename,
        title: cleaned.title,
        artist: cleaned.artist,
        album: cleaned.album,
        duration: item.duration,
        src: buildVoxMediaAudioUrl(item.id),
        format: item.format,
        specLabel: item.specLabel,
        coverUrl,
        hasEmbeddedCover: item.hasEmbeddedCover,
        trackNumber: cleaned.trackNumber,
        fileSize: item.fileSize,
        isDemo: false,
        waveformPeaks: item.waveformPeaks,
      };

      trulyNew.push(track);
      resolvedIds.push(track.id);
      existingByKey.set(track.filePath!.toLowerCase(), track);
      existingByKey.set(track.fingerprint!, track);
    }

    const nextTracks = [...trulyNew, ...this.state.tracks];
    const newIds = trulyNew.map((t) => t.id);

    const targetCustomPlaylist =
      targetCollectionId &&
      targetCollectionId !== 'all' &&
      targetCollectionId !== 'liked' &&
      targetCollectionId !== 'local-vault'
        ? this.state.playlists.find((p) => p.id === targetCollectionId && !p.isSystem) ?? null
        : null;

    const nextPlaylists = this.state.playlists.map((p) => {
      if (p.id === 'local-vault') {
        return { ...p, trackIds: [...newIds, ...p.trackIds] };
      }
      if (targetCustomPlaylist && p.id === targetCustomPlaylist.id) {
        const existing = new Set(p.trackIds);
        const uniqueNew = resolvedIds.filter((id) => !existing.has(id));
        return { ...p, trackIds: [...p.trackIds, ...uniqueNew] };
      }
      return p;
    });

    const nextFavorites =
      targetCollectionId === 'liked'
        ? Array.from(new Set([...resolvedIds, ...this.state.favoriteIds]))
        : this.state.favoriteIds;

    const nextFilter: CollectionFilter =
      this.state.activeFilter === 'demo' ? 'all' : this.state.activeFilter;

    this.updateState({
      tracks: nextTracks,
      playlists: nextPlaylists,
      favoriteIds: nextFavorites,
      activeFilter: nextFilter,
      isIngesting: false,
    });
    this.persistLibrary();

    const countLabel = `${scannedTracks.length} ${scannedTracks.length === 1 ? 'track' : 'tracks'}`;
    const destinationLabel = targetCustomPlaylist
      ? ` into "${targetCustomPlaylist.name}"`
      : targetCollectionId === 'liked'
        ? ' into Liked'
        : '';
    const summaryParts = [`Imported ${countLabel}${destinationLabel}`];
    if (skippedCount > 0) {
      summaryParts.push(`skipped ${skippedCount}`);
    }

    this.postNotice(skippedCount > 0 ? 'amber' : 'neutral', summaryParts.join(' · '));

    const firstId = resolvedIds[0];
    if (firstId) {
      const playCtx = targetCollectionId ?? 'all';
      await this.selectTrack(firstId, true, playCtx, false);
    }

    if (trulyNew.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
      void this.enrichTracksInBackground(trulyNew);
    }
  }

  public async ingestEntries(
    entries: readonly IngestedFileEntry[],
    skippedCount: number,
    targetCollectionId?: string
  ): Promise<void> {
    if (entries.length === 0) {
      if (skippedCount > 0) {
        this.postNotice(
          'amber',
          `Skipped ${skippedCount} unsupported ${skippedCount === 1 ? 'file' : 'files'} (FLAC, WAV, MP3)`
        );
      }
      return;
    }

    this.updateState({ isIngesting: true });

    const imported: Track[] = [];
    const importedFilePairs: Array<{ track: Track; file: File }> = [];
    let failedParseCount = 0;

    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      if (!item) continue;
      try {
        const track = await parseLocalAudioFile(item, i);
        imported.push(track);
        importedFilePairs.push({ track, file: item.file });
      } catch {
        failedParseCount += 1;
      }
    }

    // Deduplicate against already persisted local tracks by fingerprint
    const existingByFingerprint = new Map(
      this.state.tracks
        .filter((t) => !t.isDemo && t.fingerprint)
        .map((t) => [t.fingerprint!, t])
    );

    const trulyNew: Track[] = [];
    const resolvedIds: string[] = [];

    for (const pair of importedFilePairs) {
      const dup = pair.track.fingerprint ? existingByFingerprint.get(pair.track.fingerprint) : null;
      if (dup) {
        URL.revokeObjectURL(pair.track.src);
        resolvedIds.push(dup.id);
      } else {
        trulyNew.push(pair.track);
        resolvedIds.push(pair.track.id);
        this.localBlobCache.set(pair.track.id, pair.file);
        // Save local audio blob + compact cover to IndexedDB for offline persistence across restarts
        void this.persistLocalTrackRecord(pair.track, pair.file).then((ok) => {
          if (ok) {
            void this.refreshOfflineCounts();
          }
        });
      }
    }

    const nextTracks = [...trulyNew, ...this.state.tracks];
    const newIds = trulyNew.map((t) => t.id);

    const targetCustomPlaylist =
      targetCollectionId &&
      targetCollectionId !== 'all' &&
      targetCollectionId !== 'liked' &&
      targetCollectionId !== 'local-vault'
        ? this.state.playlists.find((p) => p.id === targetCollectionId && !p.isSystem) ?? null
        : null;

    const nextPlaylists = this.state.playlists.map((p) => {
      if (p.id === 'local-vault') {
        return { ...p, trackIds: [...newIds, ...p.trackIds] };
      }
      if (targetCustomPlaylist && p.id === targetCustomPlaylist.id) {
        const existing = new Set(p.trackIds);
        const uniqueNew = resolvedIds.filter((id) => !existing.has(id));
        return { ...p, trackIds: [...p.trackIds, ...uniqueNew] };
      }
      return p;
    });

    const nextFavorites =
      targetCollectionId === 'liked'
        ? Array.from(new Set([...resolvedIds, ...this.state.favoriteIds]))
        : this.state.favoriteIds;

    const nextFilter: CollectionFilter =
      this.state.activeFilter === 'demo' ? 'all' : this.state.activeFilter;

    this.updateState({
      tracks: nextTracks,
      playlists: nextPlaylists,
      favoriteIds: nextFavorites,
      activeFilter: nextFilter,
      isIngesting: false,
    });
    this.persistLibrary();

    const totalSkipped = skippedCount + failedParseCount;
    const countLabel = `${imported.length} ${imported.length === 1 ? 'track' : 'tracks'}`;
    const destinationLabel = targetCustomPlaylist
      ? ` into "${targetCustomPlaylist.name}"`
      : targetCollectionId === 'liked'
        ? ' into Liked'
        : '';
    const summaryParts = [`Imported ${countLabel}${destinationLabel}`];
    if (totalSkipped > 0) {
      summaryParts.push(`skipped ${totalSkipped}`);
    }

    this.postNotice(totalSkipped > 0 ? 'amber' : 'neutral', summaryParts.join(' · '));

    const firstId = resolvedIds[0];
    if (firstId) {
      const playCtx = targetCollectionId ?? 'all';
      await this.selectTrack(firstId, true, playCtx, false);
    }

    // Automatically enrich metadata, download lyrics, and cache artist info offline while online
    if (trulyNew.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
      void this.enrichTracksInBackground(trulyNew);
    }
  }

  private async enrichTracksInBackground(tracksToEnrich: readonly Track[]): Promise<void> {
    for (const track of tracksToEnrich) {
      if (track.isDemo) continue;
      let latest = this.getTrackById(track.id) ?? track;

      const patch = await enrichTrackMetadata(latest);
      if (patch) {
        const nextCover =
          !latest.hasEmbeddedCover && patch.coverDataUrl ? patch.coverDataUrl : latest.coverUrl;
        const updatedTracks = this.state.tracks.map((t) =>
          t.id === latest.id
            ? {
                ...t,
                title: patch.title,
                artist: patch.artist,
                album: patch.album,
                coverUrl: nextCover,
                hasEmbeddedCover: latest.hasEmbeddedCover || Boolean(patch.coverDataUrl),
              }
            : t
        );
        this.updateState({ tracks: updatedTracks });
        latest = this.getTrackById(latest.id) ?? latest;

        if (isTauriRuntime()) {
          this.persistLibrary();
        } else {
          const inflight = this.pendingLocalSaves.get(latest.id);
          if (inflight) {
            await inflight;
          }
          await offlineCacheDb.updateLocalTrackMeta(latest.id, {
            title: patch.title,
            artist: patch.artist,
            album: patch.album,
            coverDataUrl:
              !track.hasEmbeddedCover && patch.coverDataUrl ? patch.coverDataUrl : undefined,
            hasEmbeddedCover:
              !track.hasEmbeddedCover && patch.coverDataUrl ? true : undefined,
          });
        }

        // If this track is currently active, refresh lyrics & artist bio with the newly cleaned metadata!
        if (this.engine.getSnapshot().currentTrackId === latest.id) {
          void this.lyrics.fetchForTrack(latest, this.engine.getSnapshot().currentTime);
          void this.artistInfo.fetchForArtist(latest.artist);
        }
      }

      // Silently cache lyrics & artist bio for offline playback
      await Promise.all([
        this.lyrics.prefetchForTrackOffline(latest),
        this.artistInfo.prefetchOffline(latest.artist),
      ]);
    }
  }

  private async resolveAudioBlobForTrack(
    track: Track,
    existingRecord?: StoredLocalTrackRecord
  ): Promise<Blob | null> {
    const cached = this.localBlobCache.get(track.id);
    if (cached) return cached;
    if (existingRecord?.audioBlob) return existingRecord.audioBlob;
    if (track.src.startsWith('blob:')) {
      try {
        const resp = await fetch(track.src);
        if (resp.ok) {
          const blob = await resp.blob();
          this.localBlobCache.set(track.id, blob);
          return blob;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Flushes current library state to local persistence immediately (used on window close/unload).
   */
  public flushPersistence(): void {
    if (!this.isHydrated) return;
    this.persistLibrary();
  }

  /**
   * Silently saves playlists, local track metadata, artist bios, and synced lyrics
   * locally in the background whenever the app is hydrated or reconnects online.
   */
  public async autoSyncOfflineMetadata(): Promise<void> {
    if (this.isAutoSyncing) return;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    if (!isOnline) return;

    this.isAutoSyncing = true;
    try {
      if (isTauriRuntime()) {
        const tracksCopy = [...this.state.tracks];
        await this.enrichTracksInBackground(tracksCopy);
        for (const demo of tracksCopy.filter((t) => t.isDemo)) {
          await Promise.all([
            this.lyrics.prefetchForTrackOffline(demo),
            this.artistInfo.prefetchOffline(demo.artist),
          ]);
        }
        await this.persistLibraryAsync();
        return;
      }

      if (this.pendingLocalSaves.size > 0) {
        await Promise.allSettled([...this.pendingLocalSaves.values()]);
      }

      const existingRecords = await offlineCacheDb.getAllLocalTracks();
      const existingById = new Map(existingRecords.map((rec) => [rec.id, rec]));
      const localTracks = this.state.tracks.filter((t) => !t.isDemo);

      for (const track of localTracks) {
        const existing = existingById.get(track.id);
        const needsCover = Boolean(track.hasEmbeddedCover && !existing?.coverDataUrl);
        const metaChanged =
          !existing ||
          existing.title !== track.title ||
          existing.artist !== track.artist ||
          existing.album !== track.album ||
          existing.duration !== track.duration ||
          existing.hasEmbeddedCover !== Boolean(track.hasEmbeddedCover) ||
          needsCover;

        if (!existing) {
          const blob = await this.resolveAudioBlobForTrack(track);
          if (blob) {
            await this.persistLocalTrackRecord(track, blob);
          }
        } else if (metaChanged) {
          const coverDataUrl = track.hasEmbeddedCover
            ? (await urlToCompactCoverDataUrl(track.coverUrl, 480)) ?? existing.coverDataUrl
            : existing.coverDataUrl;
          await offlineCacheDb.updateLocalTrackMeta(track.id, {
            title: track.title,
            artist: track.artist,
            album: track.album,
            coverDataUrl,
            hasEmbeddedCover: Boolean(track.hasEmbeddedCover),
          });
        }
      }

      const tracksCopy = [...this.state.tracks];
      await this.enrichTracksInBackground(tracksCopy);
      for (const demo of tracksCopy.filter((t) => t.isDemo)) {
        await Promise.all([
          this.lyrics.prefetchForTrackOffline(demo),
          this.artistInfo.prefetchOffline(demo.artist),
        ]);
      }

      await this.persistLibraryAsync();
      await this.refreshOfflineCounts();
    } catch {
      // Auto-sync runs silently in the background
    } finally {
      this.isAutoSyncing = false;
    }
  }

  private markTrackError(trackId: string, reason: string): void {
    const target = this.getTrackById(trackId);
    const updated = this.state.tracks.map((t) =>
      t.id === trackId ? { ...t, errorReason: reason } : t
    );
    this.updateState({ tracks: updated });
    this.reconcilePlaybackOrder();

    const label = target ? `"${target.title}"` : 'Track';
    this.postNotice('error', `${label}: ${reason}`);

    const playableRemaining = updated.some((t) => !t.errorReason && t.id !== trackId);
    if (playableRemaining) {
      window.setTimeout(() => {
        void this.nextTrack(false);
      }, 450);
    }
  }
}
