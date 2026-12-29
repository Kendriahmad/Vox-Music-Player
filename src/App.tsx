import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import { FolderDown } from 'lucide-react';
import { AudioEngine } from './audio/AudioEngine';
import { playOceanWaveSfx, preloadBlueReefSfx } from './audio/BlueReefSfx';
import { playAxeCleaveSfx, preloadCrimsonAxeSfx } from './audio/CrimsonSfx';
import { sharedIntroAudioEngine } from './audio/IntroAudioEngine';
import { playInkSpillSfx } from './audio/UiSfx';
import {
  extractAudioFilesFromDataTransfer,
  extractAudioFilesFromFileList,
  isMobileRuntime,
  isTauriRuntime,
  openNativeAudioFileDialog,
  openNativeAudioFolderDialog,
  setAppWindowTitle,
  subscribeNativeDragDrop,
  subscribeSingleInstancePaths,
  subscribeTrayAction,
  takeStartupPaths,
} from './platform/tauriBridge';
import { ArtistInfoService } from './services/ArtistInfoService';
import { LyricsService } from './services/LyricsService';
import { DownloadStore } from './store/DownloadStore';
import { PlaylistStore } from './store/PlaylistStore';
import { isValidThemeMode } from './styles/themes';
import type {
  AudioVisualizerStyle,
  EqBandId,
  EqPresetId,
  IntroPreferences,
  LyricsSearchCandidate,
  MediaVisualizerStyle,
  ThemeChangeOrigin,
  ThemeMode,
  VisualPreferences,
} from './types/player';
import type { AxeTransitionTrigger } from './ui/components/AxeTransitionOverlay';
import type { InkSpillTrigger } from './ui/components/InkSpillOverlay';
import type { WaveTransitionTrigger } from './ui/components/WaveTransitionOverlay';
import { MonolithPlayer } from './ui/MonolithPlayer';
import { captureViewportSnapshot } from './utils/viewportSnapshot';
import styles from './App.module.css';

const OpeningIntro = lazy(() =>
  import('./ui/components/OpeningIntro').then((m) => ({ default: m.OpeningIntro }))
);
const InkSpillOverlay = lazy(() =>
  import('./ui/components/InkSpillOverlay').then((m) => ({ default: m.InkSpillOverlay }))
);
const AxeTransitionOverlay = lazy(() =>
  import('./ui/components/AxeTransitionOverlay').then((m) => ({
    default: m.AxeTransitionOverlay,
  }))
);
const WaveTransitionOverlay = lazy(() =>
  import('./ui/components/WaveTransitionOverlay').then((m) => ({
    default: m.WaveTransitionOverlay,
  }))
);

const sharedAudioEngine = new AudioEngine();
const sharedLyricsService = new LyricsService();
const sharedArtistInfoService = new ArtistInfoService();
const sharedPlaylistStore = new PlaylistStore(
  sharedAudioEngine,
  sharedLyricsService,
  sharedArtistInfoService
);
const sharedDownloadStore = new DownloadStore(sharedPlaylistStore);

const THEME_STORAGE_KEY = 'vox.theme.v1';
const VISUALS_STORAGE_KEY = 'vox.visuals.v1';
const INTRO_STORAGE_KEY = 'vox.intro.v1';

type IntroPhase = 'playing' | 'handoff' | 'done';

const VALID_AUDIO_STYLES: readonly AudioVisualizerStyle[] = [
  'bars',
  'ribbon',
  'spectrum',
  'oscilloscope',
];
const VALID_MEDIA_STYLES: readonly MediaVisualizerStyle[] = [
  'vinyl-sleeve',
  'turntable',
  'pulse-halo',
  'minimal-frame',
];

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'retro') return 'cobalt';
    if (isValidThemeMode(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage read error
  }
  return 'light';
}

function readInitialVisuals(): VisualPreferences {
  const fallback: VisualPreferences = {
    audioVisualizer: 'bars',
    mediaVisualizer: 'vinyl-sleeve',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(VISUALS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VisualPreferences>;
    return {
      audioVisualizer: VALID_AUDIO_STYLES.includes(parsed.audioVisualizer as AudioVisualizerStyle)
        ? (parsed.audioVisualizer as AudioVisualizerStyle)
        : fallback.audioVisualizer,
      mediaVisualizer: VALID_MEDIA_STYLES.includes(parsed.mediaVisualizer as MediaVisualizerStyle)
        ? (parsed.mediaVisualizer as MediaVisualizerStyle)
        : fallback.mediaVisualizer,
    };
  } catch {
    return fallback;
  }
}

function readInitialIntroPrefs(): IntroPreferences {
  const fallback: IntroPreferences = {
    playOnLaunch: true,
    soundEnabled: true,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(INTRO_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<IntroPreferences>;
    return {
      playOnLaunch:
        typeof parsed.playOnLaunch === 'boolean' ? parsed.playOnLaunch : fallback.playOnLaunch,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : fallback.soundEnabled,
    };
  } catch {
    return fallback;
  }
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [visuals, setVisuals] = useState<VisualPreferences>(readInitialVisuals);
  const [introPrefs, setIntroPrefs] = useState<IntroPreferences>(readInitialIntroPrefs);
  const [introPhase, setIntroPhase] = useState<IntroPhase>(() =>
    readInitialIntroPrefs().playOnLaunch ? 'playing' : 'done'
  );
  const [introRunKey, setIntroRunKey] = useState(0);
  const [inkSpill, setInkSpill] = useState<InkSpillTrigger | null>(null);
  const [axeTrigger, setAxeTrigger] = useState<AxeTransitionTrigger | null>(null);
  const [waveTrigger, setWaveTrigger] = useState<WaveTransitionTrigger | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<string>('all');
  const [isDragOver, setIsDragOver] = useState(false);

  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const pendingImportTargetRef = useRef<string>('all');
  const selectedCollectionRef = useRef<string>('all');
  const spillSeqRef = useRef(0);
  const activeThemeTransitionRef = useRef<{
    readonly id: number;
    readonly skipTransition?: () => void;
  } | null>(null);

  const player = useSyncExternalStore(
    sharedAudioEngine.subscribe,
    sharedAudioEngine.getSnapshot
  );
  const storeState = useSyncExternalStore(
    sharedPlaylistStore.subscribe,
    sharedPlaylistStore.getSnapshot
  );
  const lyrics = useSyncExternalStore(
    sharedLyricsService.subscribe,
    sharedLyricsService.getSnapshot
  );
  const artistInfo = useSyncExternalStore(
    sharedArtistInfoService.subscribe,
    sharedArtistInfoService.getSnapshot
  );
  const downloadState = useSyncExternalStore(
    sharedDownloadStore.subscribe,
    sharedDownloadStore.getSnapshot
  );

  // Subscribe to desktop playlist downloader events
  useEffect(() => {
    void sharedDownloadStore.init();
    return () => {
      sharedDownloadStore.dispose();
    };
  }, []);

  // Keep root data-theme synchronized for global palette tokens
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    selectedCollectionRef.current = selectedCollection;
  }, [selectedCollection]);

  // Wire native Tauri desktop integrations: OS drag-and-drop, tray controls, single-instance paths
  useEffect(() => {
    if (!isTauriRuntime() || isMobileRuntime()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    const register = async (): Promise<void> => {
      const [unDrop, unTray, unPaths, startup] = await Promise.all([
        subscribeNativeDragDrop({
          onEnter: () => setIsDragOver(true),
          onLeave: () => setIsDragOver(false),
          onDrop: (paths) => {
            void sharedPlaylistStore.ingestNativePaths(paths, selectedCollectionRef.current);
          },
        }),
        subscribeTrayAction((action) => {
          if (action === 'toggle-play') void sharedAudioEngine.togglePlay();
          else if (action === 'next') void sharedPlaylistStore.nextTrack(false);
          else if (action === 'prev') void sharedPlaylistStore.prevTrack();
        }),
        subscribeSingleInstancePaths((paths) => {
          void sharedPlaylistStore.ingestNativePaths(paths, selectedCollectionRef.current);
        }),
        takeStartupPaths(),
      ]);

      if (!active) {
        unDrop?.();
        unTray?.();
        unPaths?.();
        return;
      }

      if (unDrop) unlisteners.push(unDrop);
      if (unTray) unlisteners.push(unTray);
      if (unPaths) unlisteners.push(unPaths);

      if (startup.length > 0) {
        void sharedPlaylistStore.ingestNativePaths(startup, selectedCollectionRef.current);
      }
    };

    void register();
    return () => {
      active = false;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  // Lazily warm special theme SFX ONLY when that special theme is actually active
  useEffect(() => {
    if (theme === 'crimson-bloom') {
      void preloadCrimsonAxeSfx();
    } else if (theme === 'blue-reef') {
      void preloadBlueReefSfx();
    }
  }, [theme]);

  // Set webkitdirectory attribute cleanly on folder input ref without `any`
  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, []);

  // Automatically fetch uncached artist bio & lyrics when device reconnects online
  useEffect(() => {
    const onOnline = (): void => {
      const curId = sharedAudioEngine.getSnapshot().currentTrackId;
      const track = sharedPlaylistStore.getTrackById(curId);
      if (track) {
        void sharedLyricsService.fetchForTrack(track, sharedAudioEngine.getSnapshot().currentTime);
        void sharedArtistInfoService.fetchForArtist(track.artist);
      }
      void sharedPlaylistStore.autoSyncOfflineMetadata();
    };
    const onFlush = (): void => {
      sharedPlaylistStore.flushPersistence();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
    };
  }, []);

  const applyTheme = (next: ThemeMode, origin?: ThemeChangeOrigin): void => {
    if (next === theme) return;

    const isEnteringCrimsonBloom = next === 'crimson-bloom';
    const isEnteringBlueReef = next === 'blue-reef';

    if (isEnteringCrimsonBloom) {
      playAxeCleaveSfx();
    } else if (isEnteringBlueReef) {
      playOceanWaveSfx();
    } else {
      playInkSpillSfx(next);
    }

    const apply = (): void => {
      document.documentElement.dataset.theme = next;
      setTheme(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage write error
      }
    };

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof document === 'undefined') {
      apply();
      return;
    }

    const transitionId = ++spillSeqRef.current;

    const prevTransition = activeThemeTransitionRef.current;
    if (prevTransition) {
      prevTransition.skipTransition?.();
    }

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => {
        readonly ready: Promise<void>;
        readonly finished: Promise<void>;
        readonly skipTransition?: () => void;
      };
    };

    if (isEnteringCrimsonBloom) {
      // Swinging Axe Cleave transition — strictly ONLY when entering Crimson Bloom!
      setInkSpill(null);
      setWaveTrigger(null);
      delete document.documentElement.dataset.inkSpill;
      delete document.documentElement.dataset.waveSurge;
      activeThemeTransitionRef.current = null;

      const snapshotNode = captureViewportSnapshot();
      document.documentElement.dataset.axeCleave = 'true';
      flushSync(apply);
      setAxeTrigger({ id: transitionId, snapshotNode });
      return;
    }

    if (isEnteringBlueReef) {
      // Ocean Wave Surge transition — strictly ONLY when entering Blue Reef!
      setInkSpill(null);
      setAxeTrigger(null);
      delete document.documentElement.dataset.inkSpill;
      delete document.documentElement.dataset.axeCleave;
      delete document.documentElement.dataset.axeRecoil;
      activeThemeTransitionRef.current = null;

      const snapshotNode = captureViewportSnapshot();
      document.documentElement.dataset.waveSurge = 'true';
      flushSync(apply);
      setWaveTrigger({ id: transitionId, snapshotNode });
      return;
    }

    // Standard organic Ink-Spill transition for all other themes
    setAxeTrigger(null);
    setWaveTrigger(null);
    delete document.documentElement.dataset.axeCleave;
    delete document.documentElement.dataset.waveSurge;

    const x = origin?.x ?? window.innerWidth - 120;
    const y = origin?.y ?? 28;
    const maxR =
      Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) *
      1.06;

    setInkSpill({ id: transitionId, theme: next, x, y });

    if (typeof doc.startViewTransition === 'function') {
      document.documentElement.dataset.inkSpill = 'true';
      const transition = doc.startViewTransition(() => {
        flushSync(apply);
      });
      activeThemeTransitionRef.current = {
        id: transitionId,
        skipTransition:
          typeof transition.skipTransition === 'function'
            ? () => transition.skipTransition?.()
            : undefined,
      };
      void transition.ready
        .then(() => {
          if (activeThemeTransitionRef.current?.id !== transitionId) return;
          document.documentElement.animate(
            {
              clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxR}px at ${x}px ${y}px)`],
            },
            {
              duration: 680,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {
          // Ignore animation rejection if interrupted by another click
        });
      void transition.finished.finally(() => {
        if (activeThemeTransitionRef.current?.id === transitionId) {
          activeThemeTransitionRef.current = null;
          delete document.documentElement.dataset.inkSpill;
        }
      });
    } else {
      activeThemeTransitionRef.current = null;
      delete document.documentElement.dataset.inkSpill;
      apply();
    }
  };

  const handleInkSpillDone = useCallback((doneId: number): void => {
    setInkSpill((cur) => (cur && cur.id === doneId ? null : cur));
  }, []);

  const handleAxeDone = useCallback((doneId: number): void => {
    setAxeTrigger((cur) => (cur && cur.id === doneId ? null : cur));
  }, []);

  const handleWaveDone = useCallback((doneId: number): void => {
    setWaveTrigger((cur) => (cur && cur.id === doneId ? null : cur));
  }, []);

  const updateVisuals = (patch: Partial<VisualPreferences>): void => {
    setVisuals((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(VISUALS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write error
      }
      return next;
    });
  };

  const updateIntroPrefs = (patch: Partial<IntroPreferences>): void => {
    setIntroPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(INTRO_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write error
      }
      return next;
    });
  };

  const replayOpeningIntro = (): void => {
    if (introPrefs.soundEnabled) {
      void sharedIntroAudioEngine.preload();
      void sharedIntroAudioEngine.tryUnlock();
    }
    setIntroRunKey((prev) => prev + 1);
    setIntroPhase('playing');
  };

  const openFilesForCollection = (targetId?: string): void => {
    const dest = targetId ?? selectedCollection;
    pendingImportTargetRef.current = dest;
    if (isTauriRuntime()) {
      void openNativeAudioFileDialog().then((paths) => {
        if (paths && paths.length > 0) {
          void sharedPlaylistStore.ingestNativePaths(paths, dest);
        }
      });
      return;
    }
    fileInputRef.current?.click();
  };

  const openFolderForCollection = (targetId?: string): void => {
    const dest = targetId ?? selectedCollection;
    pendingImportTargetRef.current = dest;
    if (isTauriRuntime()) {
      void openNativeAudioFolderDialog().then((paths) => {
        if (paths && paths.length > 0) {
          void sharedPlaylistStore.ingestNativePaths(paths, dest);
        }
      });
      return;
    }
    folderInputRef.current?.click();
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>): void => {
    if (isTauriRuntime()) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragOver(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
    if (isTauriRuntime()) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>): void => {
    if (isTauriRuntime()) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>): Promise<void> => {
    if (isTauriRuntime()) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    const { entries, skippedCount } = await extractAudioFilesFromDataTransfer(e.dataTransfer);
    await sharedPlaylistStore.ingestEntries(entries, skippedCount, selectedCollection);
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const files = e.currentTarget.files;
    if (!files || files.length === 0) return;
    const { entries, skippedCount } = extractAudioFilesFromFileList(files);
    e.currentTarget.value = '';
    await sharedPlaylistStore.ingestEntries(entries, skippedCount, pendingImportTargetRef.current);
  };

  const visibleTracks = sharedPlaylistStore.getVisibleTracks();
  const currentTrack = sharedPlaylistStore.getTrackById(player.currentTrackId);
  const queuedTracks = sharedPlaylistStore.getQueuedTracks();
  const upcomingTracks = sharedPlaylistStore.getUpcomingTracks(14);
  const playbackContextName = sharedPlaylistStore.getPlaybackContextName();

  // Sync OS window title & Windows System Media Transport Controls (SMTC)
  useEffect(() => {
    const title = currentTrack
      ? `VOX — ${currentTrack.title} · ${currentTrack.artist}`
      : 'VOX';
    void setAppWindowTitle(player.isPlaying ? title : 'VOX');

    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.playbackState = player.isPlaying ? 'playing' : 'paused';
    if (currentTrack && typeof MediaMetadata !== 'undefined') {
      const artwork: MediaImage[] = currentTrack.coverUrl
        ? [{ src: currentTrack.coverUrl, sizes: '512x512' }]
        : [];
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork,
      });
    } else {
      ms.metadata = null;
    }
  }, [currentTrack, player.isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const bind = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ): void => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported action handlers
      }
    };
    bind('play', () => void sharedAudioEngine.play());
    bind('pause', () => sharedAudioEngine.pause());
    bind('previoustrack', () => void sharedPlaylistStore.prevTrack());
    bind('nexttrack', () => void sharedPlaylistStore.nextTrack(false));
    bind('seekbackward', (details) =>
      sharedAudioEngine.seekBy(-(details.seekOffset ?? 10))
    );
    bind('seekforward', (details) =>
      sharedAudioEngine.seekBy(details.seekOffset ?? 10)
    );
    bind('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        sharedAudioEngine.seek(details.seekTime);
      }
    });
    return () => {
      bind('play', null);
      bind('pause', null);
      bind('previoustrack', null);
      bind('nexttrack', null);
      bind('seekbackward', null);
      bind('seekforward', null);
      bind('seekto', null);
    };
  }, []);

  const activeDropPlaylist =
    selectedCollection !== 'all' &&
    selectedCollection !== 'liked' &&
    selectedCollection !== 'local-vault'
      ? storeState.playlists.find((p) => p.id === selectedCollection && !p.isSystem) ?? null
      : null;

  return (
    <div
      className={styles.appShell}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
    >
      {/* Hidden native File & Recursive Folder inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".mp3,.wav,.flac,.m4a,.ogg,audio/mpeg,audio/wav,audio/flac,audio/mp4,audio/ogg"
        multiple
        className={styles.hiddenInput}
        onChange={(e) => void handleFileInputChange(e)}
        tabIndex={-1}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className={styles.hiddenInput}
        onChange={(e) => void handleFileInputChange(e)}
        tabIndex={-1}
      />

      <main
        className={[
          styles.mainViewport,
          introPhase === 'playing' ? styles.mainViewportIntroHolding : '',
          introPhase === 'handoff' ? styles.mainViewportWarming : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label="VOX Music Player"
        aria-hidden={introPhase === 'playing'}
      >
        <MonolithPlayer
          engine={sharedAudioEngine}
          player={player}
          tracks={storeState.tracks}
          visibleTracks={visibleTracks}
          playlists={storeState.playlists}
          favoriteIds={storeState.favoriteIds}
          queuedTracks={queuedTracks}
          upcomingTracks={upcomingTracks}
          playbackContextName={playbackContextName}
          currentTrack={currentTrack}
          lyrics={lyrics}
          artistInfo={artistInfo}
          activeFilter={storeState.activeFilter}
          searchQuery={storeState.searchQuery}
          selectedCollection={selectedCollection}
          onSelectCollection={setSelectedCollection}
          isIngesting={storeState.isIngesting}
          offlineSavedPlaylistCount={storeState.offlineSavedPlaylistCount}
          offlineSavedLocalCount={storeState.offlineSavedLocalCount}
          notice={storeState.notice}
          theme={theme}
          visuals={visuals}
          introPrefs={introPrefs}
          introActive={introPhase === 'playing'}
          onChangeTheme={applyTheme}
          onChangeAudioVisualizer={(style) => updateVisuals({ audioVisualizer: style })}
          onChangeMediaVisualizer={(style) => updateVisuals({ mediaVisualizer: style })}
          onChangeIntroPrefs={updateIntroPrefs}
          onReplayIntro={replayOpeningIntro}
          onDismissNotice={() => sharedPlaylistStore.dismissNotice()}
          onPreviewNotice={(msg) => sharedPlaylistStore.postNotice('neutral', msg, 3200)}
          onSelectTrack={(trackId, contextId) =>
            void sharedPlaylistStore.selectTrack(trackId, true, contextId, false)
          }
          onSelectUpcomingTrack={(trackId) =>
            void sharedPlaylistStore.selectTrack(trackId, true, undefined, true)
          }
          onTogglePlay={() => void sharedAudioEngine.togglePlay()}
          onNext={() => void sharedPlaylistStore.nextTrack(false)}
          onPrev={() => void sharedPlaylistStore.prevTrack()}
          onSeek={(timeSec) => sharedAudioEngine.seek(timeSec)}
          onSeekBy={(deltaSec) => sharedAudioEngine.seekBy(deltaSec)}
          onSearchLyrics={(query) => sharedLyricsService.searchOnline(query)}
          onApplyLyricsCandidate={(candidate: LyricsSearchCandidate) => {
            if (currentTrack) {
              sharedLyricsService.applyManualSelection(
                currentTrack,
                candidate,
                player.currentTime
              );
              sharedPlaylistStore.postNotice(
                'neutral',
                `Saved lyrics "${candidate.trackName}" for this track`,
                3200
              );
            }
          }}
          onVolumeChange={(vol) => sharedAudioEngine.setVolume(vol)}
          onToggleMute={() => sharedAudioEngine.toggleMute()}
          onToggleShuffle={() => sharedPlaylistStore.toggleShuffle()}
          onReshuffleUpcoming={() => sharedPlaylistStore.reshuffleUpcoming()}
          onCycleRepeat={() => sharedAudioEngine.cycleRepeat()}
          onSetEqBand={(band: EqBandId, db: number) => sharedAudioEngine.setEqBand(band, db)}
          onApplyEqPreset={(preset: Exclude<EqPresetId, 'custom'>) =>
            sharedAudioEngine.applyEqPreset(preset)
          }
          onSetPlaybackRate={(rate) => sharedAudioEngine.setPlaybackRate(rate)}
          onSetSleepTimer={(minutes) => {
            sharedAudioEngine.setSleepTimer(minutes);
            sharedPlaylistStore.postNotice(
              'neutral',
              minutes ? `Sleep timer set for ${minutes} min` : 'Sleep timer off',
              2600
            );
          }}
          onToggleFavorite={(trackId) => sharedPlaylistStore.toggleFavorite(trackId)}
          onDeleteTrack={(trackId) => void sharedPlaylistStore.deleteTrack(trackId)}
          onCreatePlaylist={(name, options) => sharedPlaylistStore.createPlaylist(name, options)}
          onRenamePlaylist={(id, nextName) => sharedPlaylistStore.renamePlaylist(id, nextName)}
          onUpdatePlaylist={(id, patch) => void sharedPlaylistStore.updatePlaylistDetails(id, patch)}
          onChangePlaylistCover={(id, file) => void sharedPlaylistStore.setPlaylistCover(id, file)}
          onResetPlaylistCover={(id) => sharedPlaylistStore.resetPlaylistCover(id)}
          onAddTrackToPlaylist={(playlistId, trackId) =>
            sharedPlaylistStore.addTrackToPlaylist(playlistId, trackId)
          }
          onRemoveTrackFromPlaylist={(playlistId, trackId) =>
            sharedPlaylistStore.removeTrackFromPlaylist(playlistId, trackId)
          }
          onReorderCollectionTracks={(collectionId, draggedTrackId, targetTrackId, insertAfter) =>
            sharedPlaylistStore.reorderTracksInCollection(
              collectionId,
              draggedTrackId,
              targetTrackId,
              insertAfter
            )
          }
          onDeletePlaylist={(playlistId) => sharedPlaylistStore.deletePlaylist(playlistId)}
          onGetPlaylistTracks={(playlistId) =>
            sharedPlaylistStore.getTracksForPlaylist(playlistId)
          }
          onEnqueueNext={(trackId) => sharedPlaylistStore.enqueueNext(trackId)}
          onPlayQueuedTrack={(index) => void sharedPlaylistStore.playQueuedTrack(index)}
          onRemoveFromQueue={(index) => sharedPlaylistStore.removeFromQueue(index)}
          onMoveQueueItem={(from, to) => sharedPlaylistStore.moveQueueItem(from, to)}
          onClearQueue={() => sharedPlaylistStore.clearQueue()}
          onFilterChange={(filter) => sharedPlaylistStore.setFilter(filter)}
          onSearchChange={(q) => sharedPlaylistStore.setSearchQuery(q)}
          onOpenFiles={openFilesForCollection}
          onOpenFolder={openFolderForCollection}
          onScanDeviceMusic={() => void sharedPlaylistStore.scanDeviceMusic(selectedCollection)}
          downloadState={downloadState}
          onRefreshDownloadTools={() => void sharedDownloadStore.refreshTools()}
          onInstallDownloadTools={(force) =>
            void sharedDownloadStore.installOrUpdateTools(force)
          }
          onResolveDownloadUrl={(url) => void sharedDownloadStore.resolveUrl(url)}
          onResolveExportifyCsv={(file) => void sharedDownloadStore.resolveCsvFile(file)}
          onToggleDownloadTrackSelection={(id) =>
            sharedDownloadStore.toggleTrackSelection(id)
          }
          onSetAllDownloadTracksSelected={(selected) =>
            sharedDownloadStore.setAllTracksSelected(selected)
          }
          onClearResolvedDownload={() => sharedDownloadStore.clearResolved()}
          onStartPlaylistDownload={(opts) => void sharedDownloadStore.startDownload(opts)}
          onRetryFailedDownloads={() => void sharedDownloadStore.retryFailed()}
          onCancelDownloadJob={() => void sharedDownloadStore.cancelActiveJob()}
          onClearFinishedDownloadJob={() => sharedDownloadStore.clearFinishedJob()}
          onUpdateDownloadPrefs={(patch) => sharedDownloadStore.updatePreferences(patch)}
        />
      </main>

      {/* Opening Analog Chronograph Intro (lazy-loaded) */}
      {introPhase !== 'done' && (
        <Suspense fallback={null}>
          <OpeningIntro
            key={introRunKey}
            theme={theme}
            soundEnabled={introPrefs.soundEnabled}
            onHandoffStart={() => setIntroPhase('handoff')}
            onComplete={() => setIntroPhase('done')}
          />
        </Suspense>
      )}

      {/* Special Theme Transition Overlays (lazy-loaded on demand) */}
      {inkSpill && (
        <Suspense fallback={null}>
          <InkSpillOverlay spill={inkSpill} onDone={handleInkSpillDone} />
        </Suspense>
      )}
      {axeTrigger && (
        <Suspense fallback={null}>
          <AxeTransitionOverlay trigger={axeTrigger} onDone={handleAxeDone} />
        </Suspense>
      )}
      {waveTrigger && (
        <Suspense fallback={null}>
          <WaveTransitionOverlay trigger={waveTrigger} onDone={handleWaveDone} />
        </Suspense>
      )}

      {/* Full-Window Drag-and-Drop Overlay */}
      <div
        className={`${styles.dropVeil} ${isDragOver ? styles.dropVeilVisible : ''}`}
        aria-hidden={!isDragOver}
      >
        <div className={styles.dropFrame}>
          <FolderDown size={22} strokeWidth={1.5} />
          <p className={styles.dropTitle}>
            {activeDropPlaylist
              ? `Drop audio into "${activeDropPlaylist.name}"`
              : 'Drop audio files or folders'}
          </p>
          <p className={styles.dropCaption}>FLAC, WAV, MP3, M4A, and OGG supported</p>
        </div>
      </div>
    </div>
  );
};
