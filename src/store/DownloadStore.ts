import {
  cancelDownloadJob,
  checkDownloaderTools,
  installDownloaderTools,
  isDesktopTauriRuntime,
  parseExportifyCsvText,
  resolvePlaylistUrl,
  startPlaylistDownload,
  subscribeDownloadEvents,
  type DownloadAudioFormat,
  type DownloadEvent,
  type DownloadSourceKind,
  type DownloadTrackPhase,
  type DownloaderToolsStatus,
  type ResolvedPlaylist,
  type ResolvedTrack,
} from '../platform/tauriBridge';
import type { PlaylistStore } from './PlaylistStore';

export interface DownloaderPreferences {
  readonly format: DownloadAudioFormat;
  readonly concurrency: number;
}

export interface ToolInstallProgressState {
  readonly tool: string;
  readonly stage: string;
  readonly percent: number;
  readonly message: string;
}

export interface DownloadJobTrackItem {
  readonly track: ResolvedTrack;
  readonly phase: DownloadTrackPhase;
  readonly percent: number;
  readonly message: string | null;
  readonly importedTrackId: string | null;
}

export interface DownloadJobState {
  readonly jobId: string;
  readonly playlistId: string | null;
  readonly playlistName: string;
  readonly sourceKind: DownloadSourceKind;
  readonly format: DownloadAudioFormat;
  readonly outputDir: string;
  readonly items: readonly DownloadJobTrackItem[];
  readonly total: number;
  readonly completed: number;
  readonly skipped: number;
  readonly failed: number;
  readonly running: boolean;
  readonly cancelled: boolean;
}

export interface DownloadStoreState {
  readonly isSupported: boolean;
  readonly preferences: DownloaderPreferences;
  readonly toolsStatus: DownloaderToolsStatus | null;
  readonly isCheckingTools: boolean;
  readonly isInstallingTools: boolean;
  readonly toolProgress: ToolInstallProgressState | null;
  readonly toolError: string | null;
  readonly isResolving: boolean;
  readonly resolveError: string | null;
  readonly resolved: ResolvedPlaylist | null;
  readonly selectedTrackIds: readonly string[];
  readonly activeJob: DownloadJobState | null;
}

type Listener = () => void;

const PREFS_STORAGE_KEY = 'vox.downloader.v1';
const VALID_FORMATS: readonly DownloadAudioFormat[] = ['mp3', 'm4a', 'flac'];

function loadPreferences(): DownloaderPreferences {
  const fallback: DownloaderPreferences = {
    format: 'mp3',
    concurrency: 2,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DownloaderPreferences>;
    const fmt = VALID_FORMATS.includes(parsed.format as DownloadAudioFormat)
      ? (parsed.format as DownloadAudioFormat)
      : fallback.format;
    const conc =
      typeof parsed.concurrency === 'number' && Number.isFinite(parsed.concurrency)
        ? Math.max(1, Math.min(4, Math.round(parsed.concurrency)))
        : fallback.concurrency;
    return { format: fmt, concurrency: conc };
  } catch {
    return fallback;
  }
}

function savePreferences(prefs: DownloaderPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write error
  }
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim().length > 0) return err;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

export class DownloadStore {
  private readonly playlistStore: PlaylistStore;
  private readonly listeners = new Set<Listener>();
  private unlisten: (() => void) | null = null;
  private initialized = false;
  private state: DownloadStoreState;

  constructor(playlistStore: PlaylistStore) {
    this.playlistStore = playlistStore;
    this.state = {
      isSupported: isDesktopTauriRuntime(),
      preferences: loadPreferences(),
      toolsStatus: null,
      isCheckingTools: false,
      isInstallingTools: false,
      toolProgress: null,
      toolError: null,
      isResolving: false,
      resolveError: null,
      resolved: null,
      selectedTrackIds: [],
      activeJob: null,
    };
  }

  public readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public readonly getSnapshot = (): DownloadStoreState => this.state;

  private updateState(patch: Partial<DownloadStoreState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  public async init(): Promise<void> {
    if (this.initialized || !isDesktopTauriRuntime()) return;
    this.initialized = true;
    const unlistenFn = await subscribeDownloadEvents((event) => this.handleEvent(event));
    this.unlisten = unlistenFn;
    void this.refreshTools();
  }

  public dispose(): void {
    this.unlisten?.();
    this.unlisten = null;
    this.initialized = false;
  }

  public updatePreferences(patch: Partial<DownloaderPreferences>): void {
    const next: DownloaderPreferences = {
      ...this.state.preferences,
      ...patch,
      concurrency: Math.max(
        1,
        Math.min(4, Math.round(patch.concurrency ?? this.state.preferences.concurrency))
      ),
    };
    savePreferences(next);
    this.updateState({ preferences: next });
  }

  public async refreshTools(): Promise<DownloaderToolsStatus | null> {
    if (!isDesktopTauriRuntime()) return null;
    this.updateState({ isCheckingTools: true, toolError: null });
    try {
      const status = await checkDownloaderTools();
      this.updateState({ toolsStatus: status, isCheckingTools: false });
      return status;
    } catch (err) {
      this.updateState({
        isCheckingTools: false,
        toolError: extractErrorMessage(err, 'Failed checking downloader tools'),
      });
      return null;
    }
  }

  public async installOrUpdateTools(forceUpdateYtdlp = false): Promise<boolean> {
    if (!isDesktopTauriRuntime() || this.state.isInstallingTools) return false;
    this.updateState({
      isInstallingTools: true,
      toolError: null,
      toolProgress: {
        tool: 'engine',
        stage: 'preparing',
        percent: 0,
        message: forceUpdateYtdlp ? 'Updating yt-dlp…' : 'Preparing download engine…',
      },
    });
    try {
      const status = await installDownloaderTools(forceUpdateYtdlp);
      this.updateState({
        toolsStatus: status,
        isInstallingTools: false,
        toolProgress: null,
      });
      this.playlistStore.postNotice(
        'neutral',
        forceUpdateYtdlp ? 'Updated yt-dlp engine' : 'Download engine ready',
        3000
      );
      return true;
    } catch (err) {
      this.updateState({
        isInstallingTools: false,
        toolProgress: null,
        toolError: extractErrorMessage(err, 'Engine installation failed'),
      });
      return false;
    }
  }

  public async resolveUrl(rawUrl: string): Promise<ResolvedPlaylist | null> {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      this.updateState({ resolveError: 'Paste a Spotify or YouTube Music URL first.' });
      return null;
    }
    if (!isDesktopTauriRuntime()) {
      this.updateState({
        resolveError: 'Playlist downloading requires the VOX desktop application.',
      });
      return null;
    }

    this.updateState({
      isResolving: true,
      resolveError: null,
      resolved: null,
      selectedTrackIds: [],
    });

    try {
      const resolved = await resolvePlaylistUrl(trimmed);
      this.updateState({
        isResolving: false,
        resolved,
        selectedTrackIds: resolved.tracks.map((t) => t.id),
      });
      return resolved;
    } catch (err) {
      this.updateState({
        isResolving: false,
        resolveError: extractErrorMessage(err, 'Could not read playlist metadata from that URL.'),
      });
      return null;
    }
  }

  public async resolveCsvFile(file: File): Promise<ResolvedPlaylist | null> {
    if (!isDesktopTauriRuntime()) {
      this.updateState({
        resolveError: 'Playlist downloading requires the VOX desktop application.',
      });
      return null;
    }
    this.updateState({
      isResolving: true,
      resolveError: null,
      resolved: null,
      selectedTrackIds: [],
    });

    try {
      const text = await file.text();
      const resolved = await parseExportifyCsvText(text, file.name);
      this.updateState({
        isResolving: false,
        resolved,
        selectedTrackIds: resolved.tracks.map((t) => t.id),
      });
      return resolved;
    } catch (err) {
      this.updateState({
        isResolving: false,
        resolveError: extractErrorMessage(err, 'Could not parse Exportify CSV file.'),
      });
      return null;
    }
  }

  public toggleTrackSelection(trackId: string): void {
    const current = this.state.selectedTrackIds;
    const exists = current.includes(trackId);
    const next = exists ? current.filter((id) => id !== trackId) : [...current, trackId];
    this.updateState({ selectedTrackIds: next });
  }

  public setAllTracksSelected(selected: boolean): void {
    const resolved = this.state.resolved;
    if (!resolved) return;
    this.updateState({
      selectedTrackIds: selected ? resolved.tracks.map((t) => t.id) : [],
    });
  }

  public clearResolved(): void {
    this.updateState({
      resolved: null,
      resolveError: null,
      selectedTrackIds: [],
    });
  }

  public async startDownload(options: {
    readonly playlistName: string;
    readonly targetPlaylistId: string | null;
    readonly createPlaylist: boolean;
    readonly format: DownloadAudioFormat;
  }): Promise<boolean> {
    const resolved = this.state.resolved;
    if (!resolved) return false;

    const selectedSet = new Set(this.state.selectedTrackIds);
    const chosenTracks = resolved.tracks.filter((t) => selectedSet.has(t.id));
    if (chosenTracks.length === 0) {
      this.updateState({ resolveError: 'Select at least one track to download.' });
      return false;
    }

    const finalPlaylistName = options.playlistName.trim() || resolved.title || 'Downloaded Playlist';
    let destinationPlaylistId: string | null = null;

    if (options.createPlaylist) {
      const pl = this.playlistStore.prepareImportedPlaylist({
        name: finalPlaylistName,
        description: resolved.description,
        coverUrl: resolved.coverUrl,
        targetPlaylistId: options.targetPlaylistId,
      });
      destinationPlaylistId = pl.id;
    } else if (options.targetPlaylistId) {
      destinationPlaylistId = options.targetPlaylistId;
    }

    const jobId = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const initialItems: DownloadJobTrackItem[] = chosenTracks.map((track) => ({
      track,
      phase: 'queued',
      percent: 0,
      message: null,
      importedTrackId: null,
    }));

    const fallbackBase = this.state.toolsStatus?.defaultOutputDir ?? '';

    this.updateState({
      resolveError: null,
      activeJob: {
        jobId,
        playlistId: destinationPlaylistId,
        playlistName: finalPlaylistName,
        sourceKind: resolved.sourceKind,
        format: options.format,
        outputDir: fallbackBase,
        items: initialItems,
        total: initialItems.length,
        completed: 0,
        skipped: 0,
        failed: 0,
        running: true,
        cancelled: false,
      },
    });

    try {
      const actualOutputDir = await startPlaylistDownload({
        jobId,
        playlistName: finalPlaylistName,
        sourceKind: resolved.sourceKind,
        format: options.format,
        outputDir: null,
        concurrency: this.state.preferences.concurrency,
        tracks: chosenTracks,
      });
      if (this.state.activeJob?.jobId === jobId) {
        this.updateState({
          activeJob: {
            ...this.state.activeJob,
            outputDir: actualOutputDir,
          },
        });
      }
      return true;
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed starting download job');
      this.updateState({
        resolveError: msg,
        activeJob: null,
      });
      return false;
    }
  }

  public async retryFailed(): Promise<boolean> {
    const job = this.state.activeJob;
    if (!job || job.running) return false;

    const failedTracks = job.items
      .filter((item) => item.phase === 'failed' || item.phase === 'cancelled')
      .map((item) => item.track);

    if (failedTracks.length === 0) return false;

    const retryJobId = `dl-retry-${Date.now()}`;
    const failedIds = new Set(failedTracks.map((t) => t.id));
    const nextItems = job.items.map((item) =>
      failedIds.has(item.track.id)
        ? { ...item, phase: 'queued' as const, percent: 0, message: null }
        : item
    );

    this.updateState({
      activeJob: {
        ...job,
        jobId: retryJobId,
        items: nextItems,
        failed: 0,
        running: true,
        cancelled: false,
      },
    });

    try {
      await startPlaylistDownload({
        jobId: retryJobId,
        playlistName: job.playlistName,
        sourceKind: job.sourceKind,
        format: job.format,
        outputDir: null,
        concurrency: this.state.preferences.concurrency,
        tracks: failedTracks,
      });
      return true;
    } catch (err) {
      this.updateState({
        resolveError: extractErrorMessage(err, 'Retry failed to start'),
        activeJob: { ...job, running: false },
      });
      return false;
    }
  }

  public async cancelActiveJob(): Promise<void> {
    const job = this.state.activeJob;
    if (!job || !job.running) return;
    await cancelDownloadJob(job.jobId);
  }

  public clearFinishedJob(): void {
    if (this.state.activeJob && !this.state.activeJob.running) {
      this.updateState({ activeJob: null });
    }
  }

  private handleEvent(event: DownloadEvent): void {
    if (event.kind === 'toolInstallProgress') {
      this.updateState({
        toolProgress: {
          tool: event.tool,
          stage: event.stage,
          percent: event.percent,
          message: event.message,
        },
      });
      return;
    }

    const job = this.state.activeJob;
    if (!job || job.jobId !== event.jobId) {
      return;
    }

    if (event.kind === 'jobStarted') {
      this.updateState({
        activeJob: {
          ...job,
          outputDir: event.outputDir,
          running: true,
        },
      });
      return;
    }

    if (event.kind === 'trackStatus') {
      const nextItems = job.items.map((item) =>
        item.track.id === event.trackId
          ? {
              ...item,
              phase: event.phase,
              percent: event.percent,
              message: event.message,
            }
          : item
      );
      const completed = nextItems.filter((i) => i.phase === 'done').length;
      const skipped = nextItems.filter((i) => i.phase === 'skipped').length;
      const failed = nextItems.filter((i) => i.phase === 'failed').length;
      this.updateState({
        activeJob: {
          ...job,
          items: nextItems,
          completed,
          skipped,
          failed,
        },
      });
      return;
    }

    if (event.kind === 'trackImported') {
      const imported = this.playlistStore.ingestSingleNativeScannedTrack(
        event.scannedTrack,
        job.playlistId
      );
      const nextItems = job.items.map((item) =>
        item.track.id === event.trackId
          ? { ...item, importedTrackId: imported.id }
          : item
      );
      this.updateState({
        activeJob: {
          ...job,
          items: nextItems,
        },
      });
      return;
    }

    if (event.kind === 'jobFinished') {
      const completed = job.items.filter((i) => i.phase === 'done').length;
      const skipped = job.items.filter((i) => i.phase === 'skipped').length;
      const failed = job.items.filter((i) => i.phase === 'failed').length;
      const importedTotal = completed + skipped;

      this.updateState({
        activeJob: {
          ...job,
          completed,
          skipped,
          failed,
          running: false,
          cancelled: event.cancelled,
          outputDir: event.outputDir,
        },
      });

      const parts: string[] = [];
      if (importedTotal > 0) {
        parts.push(
          `Imported ${importedTotal} ${importedTotal === 1 ? 'track' : 'tracks'} into "${job.playlistName}"`
        );
      }
      if (failed > 0) {
        parts.push(`${failed} failed`);
      }
      if (event.cancelled) {
        parts.push('cancelled');
      }
      if (parts.length > 0) {
        this.playlistStore.postNotice(
          failed > 0 || event.cancelled ? 'amber' : 'neutral',
          parts.join(' · '),
          4600
        );
      }
    }
  }
}
