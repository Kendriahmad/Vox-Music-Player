import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileAudio,
  FileSpreadsheet,
  FolderOpen,
  Globe,
  HardDrive,
  Link2,
  ListMusic,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import {
  isMobileRuntime,
  isTauriRuntime,
  type DownloadAudioFormat,
  type DownloadSourceKind,
} from '../../platform/tauriBridge';
import type { DownloaderPreferences, DownloadStoreState } from '../../store/DownloadStore';
import type { Playlist, ThemeMode } from '../../types/player';
import { formatTime } from '../../utils/formatters';
import styles from './ImportUrlDialog.module.css';

interface ImportUrlDialogProps {
  readonly open: boolean;
  readonly theme: ThemeMode;
  readonly selectedCollection: string;
  readonly downloadState: DownloadStoreState;
  readonly playlists: readonly Playlist[];
  readonly onOpenFiles: (targetCollectionId?: string) => void;
  readonly onOpenFolder: (targetCollectionId?: string) => void;
  readonly onScanDeviceMusic: () => void;
  readonly onUpdateDownloadPrefs: (patch: Partial<DownloaderPreferences>) => void;
  readonly onRefreshTools: () => void;
  readonly onInstallTools: (forceUpdateYtdlp?: boolean) => void;
  readonly onResolveUrl: (url: string) => void;
  readonly onResolveCsvFile: (file: File) => void;
  readonly onToggleTrackSelection: (trackId: string) => void;
  readonly onSetAllTracksSelected: (selected: boolean) => void;
  readonly onClearResolved: () => void;
  readonly onStartDownload: (options: {
    readonly playlistName: string;
    readonly targetPlaylistId: string | null;
    readonly createPlaylist: boolean;
    readonly format: DownloadAudioFormat;
  }) => void;
  readonly onRetryFailed: () => void;
  readonly onCancelJob: () => void;
  readonly onClearFinishedJob: () => void;
  readonly onOpenPlaylist: (playlistId: string) => void;
  readonly onPlayTrack: (trackId: string, playlistId?: string) => void;
  readonly onClose: () => void;
}

type ImportMode = 'local' | 'online';
type OnlineSubTab = 'url' | 'csv';

const SOURCE_LABELS: Record<DownloadSourceKind, string> = {
  'you-tube-music': 'YouTube Music',
  'you-tube': 'YouTube',
  spotify: 'Spotify',
  'exportify-csv': 'Exportify CSV',
};

const FORMAT_OPTIONS: readonly {
  readonly id: DownloadAudioFormat;
  readonly label: string;
  readonly sub: string;
}[] = [
  { id: 'mp3', label: 'MP3', sub: '320k' },
  { id: 'm4a', label: 'M4A', sub: '256k' },
  { id: 'flac', label: 'FLAC', sub: 'Lossless' },
];

const PARALLEL_OPTIONS = [1, 2, 3, 4] as const;

export const ImportUrlDialog: React.FC<ImportUrlDialogProps> = React.memo(
  ({
    open,
    theme,
    selectedCollection,
    downloadState,
    playlists,
    onOpenFiles,
    onOpenFolder,
    onScanDeviceMusic,
    onUpdateDownloadPrefs,
    onRefreshTools,
    onInstallTools,
    onResolveUrl,
    onResolveCsvFile,
    onToggleTrackSelection,
    onSetAllTracksSelected,
    onClearResolved,
    onStartDownload,
    onRetryFailed,
    onCancelJob,
    onClearFinishedJob,
    onOpenPlaylist,
    onPlayTrack,
    onClose,
  }) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const csvInputRef = useRef<HTMLInputElement>(null);
    const titleId = useId();
    const localDestId = useId();
    const urlInputId = useId();
    const playlistNameId = useId();
    const destinationId = useId();
    const formatGroupName = useId();
    const speedGroupName = useId();

    const isMobile = isMobileRuntime();
    const customPlaylists = useMemo(
      () => playlists.filter((p) => !p.isSystem),
      [playlists]
    );

    const [mode, setMode] = useState<ImportMode>(() =>
      downloadState.activeJob ? 'online' : 'local'
    );
    const [onlineTab, setOnlineTab] = useState<OnlineSubTab>('url');
    const [localDestination, setLocalDestination] = useState<string>('all');
    const [urlText, setUrlText] = useState('');
    const [playlistName, setPlaylistName] = useState('');
    const [destination, setDestination] = useState<string>('__new__');

    const format = downloadState.preferences.format;
    const concurrency = downloadState.preferences.concurrency;

    useEffect(() => {
      if (!open) return;
      const isSelectedCustom = customPlaylists.some((p) => p.id === selectedCollection);
      setLocalDestination(isSelectedCustom ? selectedCollection : 'all');
      if (downloadState.activeJob) {
        setMode('online');
      }
    }, [open, selectedCollection, customPlaylists, downloadState.activeJob]);

    useEffect(() => {
      if (downloadState.resolved) {
        setPlaylistName(downloadState.resolved.title);
      }
    }, [downloadState.resolved]);

    useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (open && !dialog.open) {
        dialog.showModal();
        if (
          downloadState.isSupported &&
          !downloadState.toolsStatus &&
          !downloadState.isCheckingTools
        ) {
          onRefreshTools();
        }
      } else if (!open && dialog.open) {
        dialog.close();
      }
    }, [
      open,
      downloadState.isSupported,
      downloadState.toolsStatus,
      downloadState.isCheckingTools,
      onRefreshTools,
    ]);

    // Light-dismiss backdrop fallback when native closedby="any" is unavailable
    useEffect(() => {
      const dialog = dialogRef.current;
      if (!dialog || !open) return;

      let pressedOutside = false;
      const isOutside = (e: PointerEvent): boolean => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      const onPointerDown = (e: PointerEvent): void => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent): void => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      return () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }, [open]);

    const themeClass =
      theme === 'light'
        ? styles.light
        : theme === 'dark'
          ? styles.dark
          : theme === 'cobalt'
            ? styles.cobalt
            : theme === 'brutalist'
              ? styles.brutalist
              : styles.themed;

    const { toolsStatus, resolved, activeJob, selectedTrackIds } = downloadState;
    const selectedSet = useMemo(() => new Set(selectedTrackIds), [selectedTrackIds]);
    const totalDurationSec = useMemo(
      () =>
        resolved
          ? resolved.tracks
              .filter((t) => selectedSet.has(t.id))
              .reduce((acc, t) => acc + t.durationSec, 0)
          : 0,
      [resolved, selectedSet]
    );

    const handleFetchSubmit = (e: React.FormEvent): void => {
      e.preventDefault();
      onResolveUrl(urlText);
    };

    const handleCsvChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = '';
      if (!file) return;
      onResolveCsvFile(file);
    };

    const handleStartDownload = (): void => {
      if (!resolved) return;
      const createPlaylist = destination === '__new__';
      const targetPlaylistId =
        destination === '__new__' || destination === '__library__' ? null : destination;
      onStartDownload({
        playlistName: playlistName.trim() || resolved.title,
        targetPlaylistId,
        createPlaylist,
        format,
      });
    };

    const jobOverallPct = useMemo(() => {
      if (!activeJob || activeJob.total === 0) return 0;
      const sum = activeJob.items.reduce((acc, item) => {
        if (
          item.phase === 'done' ||
          item.phase === 'skipped' ||
          item.phase === 'failed' ||
          item.phase === 'cancelled'
        ) {
          return acc + 100;
        }
        return acc + item.percent;
      }, 0);
      return Math.round(sum / activeJob.total);
    }, [activeJob]);

    const engineReady = Boolean(toolsStatus?.ready);
    const effectiveMode: ImportMode = isMobile ? 'local' : activeJob ? 'online' : mode;

    return (
      <dialog
        ref={dialogRef}
        className={`${styles.dialog} ${themeClass}`}
        aria-labelledby={titleId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onClose={() => {
          if (dialogRef.current) {
            dialogRef.current.returnValue = '';
          }
          onClose();
        }}
      >
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <h1 id={titleId} className={styles.title}>
              <Download size={16} strokeWidth={1.6} />
              <span>Import music</span>
            </h1>
            <p className={styles.subtitle}>
              {isMobile
                ? 'Add audio files from this device'
                : 'Choose local files or download playlists from Spotify & YouTube Music'}
            </p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={() => dialogRef.current?.close()}
            aria-label="Close import dialog"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        <div className={styles.body}>
          {/* Top-level Local vs Online Switch (Desktop only, hidden while job is running) */}
          {!isMobile && !activeJob && (
            <div className={styles.primarySwitch} role="tablist" aria-label="Import method">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveMode === 'local'}
                className={`${styles.primaryTab} ${
                  effectiveMode === 'local' ? styles.primaryTabActive : ''
                }`}
                onClick={() => setMode('local')}
              >
                <span className={styles.primaryTabIcon} aria-hidden="true">
                  <HardDrive size={16} strokeWidth={1.6} />
                </span>
                <span className={styles.primaryTabText}>
                  <span className={styles.primaryTabTitle}>Local</span>
                  <span className={styles.primaryTabDesc}>Files &amp; folders on device</span>
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={effectiveMode === 'online'}
                className={`${styles.primaryTab} ${
                  effectiveMode === 'online' ? styles.primaryTabActive : ''
                }`}
                onClick={() => setMode('online')}
              >
                <span className={styles.primaryTabIcon} aria-hidden="true">
                  <Globe size={16} strokeWidth={1.6} />
                </span>
                <span className={styles.primaryTabText}>
                  <span className={styles.primaryTabTitle}>Online</span>
                  <span className={styles.primaryTabDesc}>Spotify &amp; YouTube Music</span>
                </span>
              </button>
            </div>
          )}

          {/* LOCAL IMPORT PANEL */}
          {effectiveMode === 'local' && (
            <div className={styles.localPanel}>
              <div className={styles.optionGroup}>
                <label htmlFor={localDestId} className={styles.fieldLabel}>
                  Import into VOX
                </label>
                <select
                  id={localDestId}
                  className={styles.selectInput}
                  value={localDestination}
                  onChange={(e) => setLocalDestination(e.currentTarget.value)}
                >
                  <option value="all">Local library (no playlist)</option>
                  {customPlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      Add to playlist: {pl.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.localActionGrid}>
                <button
                  type="button"
                  className={styles.localActionCard}
                  onClick={() => {
                    dialogRef.current?.close();
                    onOpenFiles(localDestination);
                  }}
                >
                  <span className={styles.localActionIcon} aria-hidden="true">
                    <FileAudio size={17} strokeWidth={1.6} />
                  </span>
                  <span className={styles.localActionTitle}>Choose audio files</span>
                  <span className={styles.localActionSub}>
                    Select one or multiple FLAC, WAV, MP3, M4A, or OGG tracks.
                  </span>
                </button>

                {!isMobile ? (
                  <button
                    type="button"
                    className={styles.localActionCard}
                    onClick={() => {
                      dialogRef.current?.close();
                      onOpenFolder(localDestination);
                    }}
                  >
                    <span className={styles.localActionIcon} aria-hidden="true">
                      <FolderOpen size={17} strokeWidth={1.6} />
                    </span>
                    <span className={styles.localActionTitle}>Choose music folder</span>
                    <span className={styles.localActionSub}>
                      Recursively scan an album or music folder from your PC.
                    </span>
                  </button>
                ) : (
                  isTauriRuntime() && (
                    <button
                      type="button"
                      className={styles.localActionCard}
                      onClick={() => {
                        dialogRef.current?.close();
                        onScanDeviceMusic();
                      }}
                    >
                      <span className={styles.localActionIcon} aria-hidden="true">
                        <RefreshCw size={17} strokeWidth={1.6} />
                      </span>
                      <span className={styles.localActionTitle}>Scan device music</span>
                      <span className={styles.localActionSub}>
                        Automatically detect supported audio files stored on your device.
                      </span>
                    </button>
                  )
                )}
              </div>

              {!isMobile && (
                <p className={styles.hintText}>
                  Tip: You can also drag and drop audio files or folders directly onto VOX anytime.
                </p>
              )}
            </div>
          )}

          {/* ONLINE IMPORT PANEL (SPOTIFY / YOUTUBE MUSIC) */}
          {effectiveMode === 'online' && (
            <>
              {!downloadState.isSupported && (
                <div className={styles.warnBanner} role="status">
                  <span>
                    Web preview detected — downloading audio files requires running the VOX Desktop
                    app (Tauri).
                  </span>
                </div>
              )}

              {/* Engine Setup or Compact Ready Bar */}
              {downloadState.isSupported &&
                (!engineReady || downloadState.isInstallingTools || downloadState.toolError ? (
                  <div className={styles.engineCard}>
                    <div className={styles.engineRow}>
                      <div className={styles.engineInfo}>
                        <span className={styles.engineHeading}>
                          {downloadState.isInstallingTools
                            ? 'Setting up download engine…'
                            : engineReady
                              ? 'Updating download engine…'
                              : 'Download engine required (one-time setup)'}
                        </span>
                        <span className={styles.engineMeta}>
                          Installs yt-dlp, ffmpeg &amp; JS runtime into VOX AppData.
                        </span>
                      </div>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => onInstallTools(false)}
                        disabled={downloadState.isInstallingTools || downloadState.isCheckingTools}
                      >
                        {downloadState.isInstallingTools ? (
                          <>
                            <Loader2 size={14} className={styles.spinIcon} />
                            <span>Installing…</span>
                          </>
                        ) : (
                          <>
                            <Download size={14} strokeWidth={1.6} />
                            <span>1-Click Install Engine</span>
                          </>
                        )}
                      </button>
                    </div>

                    {toolsStatus && (
                      <div className={styles.toolPills}>
                        <span
                          className={`${styles.toolPill} ${
                            toolsStatus.ytdlp.available ? styles.toolOk : styles.toolMissing
                          }`}
                        >
                          {toolsStatus.ytdlp.available ? (
                            <Check size={11} />
                          ) : (
                            <AlertCircle size={11} />
                          )}
                          yt-dlp ({toolsStatus.ytdlp.source})
                        </span>
                        <span
                          className={`${styles.toolPill} ${
                            toolsStatus.ffmpeg.available ? styles.toolOk : styles.toolMissing
                          }`}
                        >
                          {toolsStatus.ffmpeg.available ? (
                            <Check size={11} />
                          ) : (
                            <AlertCircle size={11} />
                          )}
                          ffmpeg ({toolsStatus.ffmpeg.source})
                        </span>
                        <span
                          className={`${styles.toolPill} ${
                            toolsStatus.jsRuntime.available ? styles.toolOk : styles.toolMissing
                          }`}
                        >
                          {toolsStatus.jsRuntime.available ? (
                            <Check size={11} />
                          ) : (
                            <AlertCircle size={11} />
                          )}
                          JS: {toolsStatus.jsRuntimeKind ?? 'missing'}
                        </span>
                      </div>
                    )}

                    {downloadState.toolProgress && (
                      <div role="status" aria-live="polite">
                        <div className={styles.engineMeta} style={{ marginBottom: 4 }}>
                          {downloadState.toolProgress.message}
                        </div>
                        <progress
                          className={styles.progressBar}
                          max={100}
                          value={
                            downloadState.toolProgress.percent > 0
                              ? Math.round(downloadState.toolProgress.percent)
                              : undefined
                          }
                          aria-label={downloadState.toolProgress.message}
                        />
                      </div>
                    )}

                    {downloadState.toolError && (
                      <div className={styles.errorBanner} role="alert">
                        <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>{downloadState.toolError}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  !activeJob &&
                  toolsStatus && (
                    <div className={styles.engineReadyBar}>
                      <span className={styles.engineReadyLeft}>
                        <CheckCircle2 size={13} className={styles.toolOk} />
                        <span>
                          Engine ready · yt-dlp · ffmpeg · {toolsStatus.jsRuntimeKind ?? 'js'}
                        </span>
                      </span>
                      <button
                        type="button"
                        className={styles.ghostLinkBtn}
                        onClick={() => onInstallTools(true)}
                      >
                        Update yt-dlp
                      </button>
                    </div>
                  )
                ))}

              {/* Active Download Job View */}
              {activeJob ? (
                <>
                  <div className={styles.jobSummary} role="status" aria-live="polite">
                    <div className={styles.jobTopRow}>
                      <span className={styles.jobTitle}>{activeJob.playlistName}</span>
                      <span className={`${styles.jobStats} tabular`}>
                        {activeJob.completed + activeJob.skipped}/{activeJob.total} imported
                        {activeJob.failed > 0 ? ` · ${activeJob.failed} failed` : ''}
                      </span>
                    </div>
                    <progress
                      className={styles.progressBar}
                      max={100}
                      value={jobOverallPct}
                      aria-label={`Overall playlist download progress ${jobOverallPct}%`}
                    />
                  </div>

                  <div className={styles.trackList}>
                    {activeJob.items.map((item) => {
                      const isDone = item.phase === 'done' || item.phase === 'skipped';
                      const isFailed = item.phase === 'failed';
                      const isActive =
                        item.phase === 'matching' ||
                        item.phase === 'downloading' ||
                        item.phase === 'tagging' ||
                        item.phase === 'importing';

                      const phaseText =
                        item.phase === 'queued'
                          ? 'Queued'
                          : item.phase === 'matching'
                            ? 'Matching'
                            : item.phase === 'downloading'
                              ? `${Math.round(item.percent)}%`
                              : item.phase === 'tagging'
                                ? 'Tagging'
                                : item.phase === 'importing'
                                  ? 'Importing'
                                  : item.phase === 'done'
                                    ? 'Imported'
                                    : item.phase === 'skipped'
                                      ? 'Existing'
                                      : item.phase === 'cancelled'
                                        ? 'Cancelled'
                                        : 'Failed';

                      return (
                        <div key={item.track.id} className={styles.jobTrackRow}>
                          <div className={styles.jobTrackMain}>
                            <div className={styles.trackText}>
                              <span className={styles.trackTitle}>{item.track.title}</span>
                              <span className={styles.trackArtist}>
                                {item.track.artist}
                                {isFailed && item.message ? ` — ${item.message}` : ''}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {item.importedTrackId && (
                                <button
                                  type="button"
                                  className={styles.playImportedBtn}
                                  onClick={() =>
                                    onPlayTrack(
                                      item.importedTrackId!,
                                      activeJob.playlistId ?? undefined
                                    )
                                  }
                                >
                                  <Play size={10} fill="currentColor" />
                                  <span>Play</span>
                                </button>
                              )}
                              <span
                                className={`${styles.phaseBadge} ${
                                  isDone
                                    ? styles.phaseDone
                                    : isFailed
                                      ? styles.phaseFailed
                                      : styles.phaseActive
                                }`}
                              >
                                {isDone && <CheckCircle2 size={11} />}
                                {isActive && <Loader2 size={11} className={styles.spinIcon} />}
                                {isFailed && <AlertCircle size={11} />}
                                <span>{phaseText}</span>
                              </span>
                            </div>
                          </div>
                          {isActive && (
                            <progress
                              className={styles.progressBar}
                              max={100}
                              value={
                                item.phase === 'matching' ? undefined : Math.round(item.percent)
                              }
                              aria-label={`${item.track.title} download progress`}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  {/* Online Source Sub-tabs: URL vs Exportify CSV */}
                  <div className={styles.modeSwitch} role="tablist" aria-label="Online source">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={onlineTab === 'url'}
                      className={`${styles.modeBtn} ${
                        onlineTab === 'url' ? styles.modeBtnActive : ''
                      }`}
                      onClick={() => setOnlineTab('url')}
                    >
                      <Link2 size={14} strokeWidth={1.6} />
                      <span>Spotify / YouTube URL</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={onlineTab === 'csv'}
                      className={`${styles.modeBtn} ${
                        onlineTab === 'csv' ? styles.modeBtnActive : ''
                      }`}
                      onClick={() => setOnlineTab('csv')}
                    >
                      <FileSpreadsheet size={14} strokeWidth={1.6} />
                      <span>Exportify CSV (&gt;100 / Private)</span>
                    </button>
                  </div>

                  {onlineTab === 'url' ? (
                    <form className={styles.urlForm} onSubmit={handleFetchSubmit}>
                      <label htmlFor={urlInputId} className={styles.fieldLabel}>
                        Playlist, album, or track link
                      </label>
                      <div className={styles.urlRow}>
                        <input
                          id={urlInputId}
                          name="playlistUrl"
                          type="url"
                          className={styles.textInput}
                          value={urlText}
                          onChange={(e) => setUrlText(e.currentTarget.value)}
                          placeholder="https://open.spotify.com/playlist/... or music.youtube.com/playlist?list=..."
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          enterKeyHint="go"
                          required
                        />
                        <button
                          type="submit"
                          className={styles.primaryBtn}
                          disabled={downloadState.isResolving || !urlText.trim()}
                        >
                          {downloadState.isResolving ? (
                            <>
                              <Loader2 size={14} className={styles.spinIcon} />
                              <span>Fetching…</span>
                            </>
                          ) : (
                            <span>Fetch</span>
                          )}
                        </button>
                      </div>
                      <p className={styles.hintText}>
                        Supports public Spotify playlists/albums/tracks (zero-config up to 100
                        tracks) and YouTube / YouTube Music URLs.
                      </p>
                    </form>
                  ) : (
                    <div className={styles.csvBox}>
                      <FileSpreadsheet size={24} strokeWidth={1.5} />
                      <p className={styles.hintText} style={{ maxWidth: 420 }}>
                        Export any large (&gt;100 tracks), private Spotify playlist, or Liked Songs
                        using <strong>Exportify</strong> as a <code>.csv</code> file, then load it
                        here.
                      </p>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => csvInputRef.current?.click()}
                        disabled={downloadState.isResolving}
                      >
                        <FileSpreadsheet size={14} strokeWidth={1.6} />
                        <span>
                          {downloadState.isResolving ? 'Parsing CSV…' : 'Choose Exportify .csv'}
                        </span>
                      </button>
                      <input
                        ref={csvInputRef}
                        type="file"
                        accept=".csv,text/csv"
                        className={styles.hiddenInput}
                        onChange={handleCsvChange}
                        tabIndex={-1}
                      />
                    </div>
                  )}

                  {/* Download Format & Parallel Speed Controls (moved here from Settings) */}
                  <div className={styles.optionsGrid}>
                    <fieldset className={styles.formatFieldset}>
                      <legend className={styles.formatLegend}>Audio format</legend>
                      <div className={styles.formatRadios}>
                        {FORMAT_OPTIONS.map((opt) => {
                          const active = format === opt.id;
                          return (
                            <label
                              key={opt.id}
                              className={`${styles.formatOption} ${
                                active ? styles.formatOptionActive : ''
                              }`}
                            >
                              <input
                                type="radio"
                                name={formatGroupName}
                                value={opt.id}
                                checked={active}
                                onChange={() => onUpdateDownloadPrefs({ format: opt.id })}
                                className={styles.hiddenInput}
                              />
                              <span>{opt.label}</span>
                              <span className={styles.formatSub}>{opt.sub}</span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>

                    <fieldset className={styles.formatFieldset}>
                      <legend className={styles.formatLegend}>Parallel downloads</legend>
                      <div className={styles.speedRadios}>
                        {PARALLEL_OPTIONS.map((count) => {
                          const active = concurrency === count;
                          return (
                            <label
                              key={count}
                              className={`${styles.formatOption} ${
                                active ? styles.formatOptionActive : ''
                              }`}
                              title={`Download ${count} ${count === 1 ? 'track' : 'tracks'} simultaneously`}
                            >
                              <input
                                type="radio"
                                name={speedGroupName}
                                value={count}
                                checked={active}
                                onChange={() => onUpdateDownloadPrefs({ concurrency: count })}
                                className={styles.hiddenInput}
                              />
                              <span>{count}×</span>
                              <span className={styles.formatSub}>
                                {count === 1 ? 'Safe' : count === 2 ? 'Auto' : 'Fast'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  </div>

                  {downloadState.resolveError && (
                    <div className={styles.errorBanner} role="alert">
                      <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{downloadState.resolveError}</span>
                    </div>
                  )}

                  {/* Resolved Playlist Preview & Checklist */}
                  {resolved && (
                    <>
                      <div className={styles.previewHeader}>
                        {resolved.coverUrl ? (
                          <img
                            src={resolved.coverUrl}
                            alt=""
                            className={styles.previewCover}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <div className={styles.previewCoverFallback} aria-hidden="true">
                            <ListMusic size={24} strokeWidth={1.5} />
                          </div>
                        )}
                        <div className={styles.previewMeta}>
                          <div className={styles.previewBadgeRow}>
                            <span className={styles.sourceBadge}>
                              {SOURCE_LABELS[resolved.sourceKind]}
                            </span>
                            <span className={`${styles.previewCount} tabular`}>
                              {selectedTrackIds.length} of {resolved.tracks.length} selected
                              {totalDurationSec > 0 ? ` · ${formatTime(totalDurationSec)}` : ''}
                            </span>
                          </div>
                          <label htmlFor={playlistNameId} className={styles.hiddenInput}>
                            Playlist name
                          </label>
                          <input
                            id={playlistNameId}
                            type="text"
                            className={styles.textInput}
                            value={playlistName}
                            onChange={(e) => setPlaylistName(e.currentTarget.value)}
                            placeholder="Playlist name in VOX"
                            maxLength={80}
                          />
                        </div>
                      </div>

                      {resolved.truncatedNote && (
                        <div className={styles.warnBanner}>
                          <span>{resolved.truncatedNote}</span>
                          <button
                            type="button"
                            className={styles.ghostLinkBtn}
                            onClick={() => setOnlineTab('csv')}
                          >
                            Use CSV
                          </button>
                        </div>
                      )}

                      <div className={styles.optionGroup}>
                        <label htmlFor={destinationId} className={styles.fieldLabel}>
                          Import into VOX
                        </label>
                        <select
                          id={destinationId}
                          className={styles.selectInput}
                          value={destination}
                          onChange={(e) => setDestination(e.currentTarget.value)}
                        >
                          <option value="__new__">Create new playlist</option>
                          <option value="__library__">Local library only (no playlist)</option>
                          {customPlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              Add to playlist: {pl.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className={styles.trackListHeader}>
                        <span className={styles.fieldLabel}>Tracks to download</span>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={styles.ghostLinkBtn}
                            onClick={() => onSetAllTracksSelected(true)}
                          >
                            Select all
                          </button>
                          <button
                            type="button"
                            className={styles.ghostLinkBtn}
                            onClick={() => onSetAllTracksSelected(false)}
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      <div className={styles.trackList}>
                        {resolved.tracks.map((track, idx) => {
                          const checked = selectedSet.has(track.id);
                          const checkId = `${titleId}-tr-${idx}`;
                          return (
                            <label key={track.id} htmlFor={checkId} className={styles.trackItem}>
                              <input
                                id={checkId}
                                type="checkbox"
                                className={styles.trackCheckbox}
                                checked={checked}
                                onChange={() => onToggleTrackSelection(track.id)}
                              />
                              <div className={styles.trackText}>
                                <span className={styles.trackTitle}>{track.title}</span>
                                <span className={styles.trackArtist}>
                                  {track.artist}
                                  {track.album && track.album !== resolved.title
                                    ? ` · ${track.album}`
                                    : ''}
                                </span>
                              </div>
                              <span className={`${styles.trackDur} tabular`}>
                                {track.durationSec > 0 ? formatTime(track.durationSec) : '—'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className={styles.footer}>
          {effectiveMode === 'local' ? (
            <div className={styles.footerRight}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => dialogRef.current?.close()}
              >
                <span>Close</span>
              </button>
            </div>
          ) : activeJob ? (
            <>
              {activeJob.running ? (
                <>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={onCancelJob}
                  >
                    <Square size={12} fill="currentColor" />
                    <span>Cancel</span>
                  </button>
                  <div className={styles.footerRight}>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => dialogRef.current?.close()}
                    >
                      <span>Run in background</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      onClearFinishedJob();
                      onClearResolved();
                    }}
                  >
                    <RefreshCw size={13} strokeWidth={1.6} />
                    <span>New import</span>
                  </button>
                  <div className={styles.footerRight}>
                    {activeJob.failed > 0 && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={onRetryFailed}
                      >
                        <RotateCcw size={13} strokeWidth={1.6} />
                        <span>Retry failed ({activeJob.failed})</span>
                      </button>
                    )}
                    {activeJob.playlistId && (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => {
                          const targetId = activeJob.playlistId!;
                          dialogRef.current?.close();
                          onOpenPlaylist(targetId);
                        }}
                      >
                        <ListMusic size={14} strokeWidth={1.6} />
                        <span>Open playlist</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              {resolved && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={onClearResolved}
                >
                  <span>Reset</span>
                </button>
              )}
              <div className={styles.footerRight}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => dialogRef.current?.close()}
                >
                  <span>Close</span>
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={handleStartDownload}
                  disabled={
                    !resolved ||
                    selectedTrackIds.length === 0 ||
                    !downloadState.isSupported ||
                    !engineReady
                  }
                >
                  <Download size={14} strokeWidth={1.6} />
                  <span>
                    Download &amp; Import
                    {selectedTrackIds.length > 0 ? ` (${selectedTrackIds.length})` : ''}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    );
  }
);

ImportUrlDialog.displayName = 'ImportUrlDialog';
