import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileAudio,
  FolderOpen,
  GripVertical,
  Heart,
  ImagePlus,
  Keyboard,
  ListEnd,
  ListMusic,
  Maximize2,
  Mic2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Disc3,
} from 'lucide-react';
import branchHorizUrl from '../assets/crimson-bloom/branch_horiz.png';
import deckRedouteUrl from '../assets/crimson-bloom/deck_redoute.png';
import gardenCrimsonUrl from '../assets/crimson-bloom/garden_crimson.jpg';
import gardenXeroxUrl from '../assets/crimson-bloom/garden_xerox.jpg';
import roseCutoutChalkUrl from '../assets/crimson-bloom/rose_cutout_chalk.png';
import type { AudioEngine } from '../audio/AudioEngine';
import { playTabSwitchSfx } from '../audio/UiSfx';
import { isMobileRuntime, type DownloadAudioFormat } from '../platform/tauriBridge';
import type { DownloaderPreferences, DownloadStoreState } from '../store/DownloadStore';
import type { CollectionFilter } from '../store/PlaylistStore';
import { isDarkTheme, THEME_META_MAP } from '../styles/themes';
import type {
  ArtistInfoState,
  AudioVisualizerStyle,
  EqBandId,
  EqPresetId,
  IngestNotice,
  IntroPreferences,
  LyricsSearchCandidate,
  LyricsState,
  MediaVisualizerStyle,
  PlayerState,
  Playlist,
  ThemeChangeOrigin,
  ThemeMode,
  Track,
  TrackSortKey,
  VisualPreferences,
} from '../types/player';
import { formatTime, formatTrackIndex } from '../utils/formatters';
import { AddToPlaylistMenu } from './components/AddToPlaylistMenu';
import { AudioVisualizer } from './components/AudioVisualizers';
import type { BloodDripTrigger } from './components/BloodDripOverlay';
import { LyricsStream } from './components/LyricsStream';
import { MarqueeTitle } from './components/MarqueeTitle';
import { MediaVisualizer } from './components/MediaVisualizer';
import type { PlaylistSavePayload } from './components/PlaylistEditDialog';
import { PlaylistThumbnail } from './components/PlaylistThumbnail';
import { RangeSlider } from './components/RangeSlider';
import { VoxLogoMark } from './components/VoxLogoMark';
import { WindowControls } from './components/WindowControls';
import { useVerticalDragReorder } from './hooks/useVerticalDragReorder';
import styles from './MonolithPlayer.module.css';

const AudioControlsPopover = lazy(() =>
  import('./components/AudioControlsPopover').then((m) => ({
    default: m.AudioControlsPopover,
  }))
);
const BloodDripOverlay = lazy(() =>
  import('./components/BloodDripOverlay').then((m) => ({ default: m.BloodDripOverlay }))
);
const ConfirmPlaylistDeleteDialog = lazy(() =>
  import('./components/ConfirmPlaylistDeleteDialog').then((m) => ({
    default: m.ConfirmPlaylistDeleteDialog,
  }))
);
const ImportUrlDialog = lazy(() =>
  import('./components/ImportUrlDialog').then((m) => ({ default: m.ImportUrlDialog }))
);
const PixelAquariumCanvas = lazy(() =>
  import('./components/PixelAquariumCanvas').then((m) => ({
    default: m.PixelAquariumCanvas,
  }))
);
const PlaylistEditDialog = lazy(() =>
  import('./components/PlaylistEditDialog').then((m) => ({
    default: m.PlaylistEditDialog,
  }))
);
const RosePetalsCanvas = lazy(() =>
  import('./components/RosePetalsCanvas').then((m) => ({ default: m.RosePetalsCanvas }))
);
const SettingsDrawer = lazy(() =>
  import('./components/SettingsDrawer').then((m) => ({ default: m.SettingsDrawer }))
);
const ShortcutsDialog = lazy(() =>
  import('./components/ShortcutsDialog').then((m) => ({ default: m.ShortcutsDialog }))
);

type WorkspaceTab = 'tracks' | 'playlists' | 'queue' | 'lyrics';

export interface MonolithPlayerProps {
  readonly engine: AudioEngine;
  readonly player: PlayerState;
  readonly tracks: readonly Track[];
  readonly visibleTracks: readonly Track[];
  readonly playlists: readonly Playlist[];
  readonly favoriteIds: readonly string[];
  readonly queuedTracks: readonly Track[];
  readonly upcomingTracks: readonly Track[];
  readonly playbackContextName: string;
  readonly currentTrack: Track | null;
  readonly lyrics: LyricsState;
  readonly artistInfo: ArtistInfoState;
  readonly activeFilter: CollectionFilter;
  readonly searchQuery: string;
  readonly selectedCollection: string;
  readonly onSelectCollection: (collectionId: string) => void;
  readonly isIngesting: boolean;
  readonly offlineSavedPlaylistCount: number;
  readonly offlineSavedLocalCount: number;
  readonly notice: IngestNotice | null;
  readonly theme: ThemeMode;
  readonly visuals: VisualPreferences;
  readonly introPrefs: IntroPreferences;
  readonly introActive: boolean;
  readonly onChangeTheme: (next: ThemeMode, origin?: ThemeChangeOrigin) => void;
  readonly onChangeAudioVisualizer: (style: AudioVisualizerStyle) => void;
  readonly onChangeMediaVisualizer: (style: MediaVisualizerStyle) => void;
  readonly onChangeIntroPrefs: (patch: Partial<IntroPreferences>) => void;
  readonly onReplayIntro: () => void;
  readonly onDismissNotice: () => void;
  readonly onPreviewNotice: (message: string) => void;
  readonly onSelectTrack: (trackId: string, contextId?: string) => void;
  readonly onSelectUpcomingTrack: (trackId: string) => void;
  readonly onTogglePlay: () => void;
  readonly onNext: () => void;
  readonly onPrev: () => void;
  readonly onSeek: (timeSec: number) => void;
  readonly onSeekBy: (deltaSec: number) => void;
  readonly onSearchLyrics: (query: string) => Promise<readonly LyricsSearchCandidate[]>;
  readonly onApplyLyricsCandidate: (candidate: LyricsSearchCandidate) => void;
  readonly onVolumeChange: (vol: number) => void;
  readonly onToggleMute: () => void;
  readonly onToggleShuffle: () => void;
  readonly onReshuffleUpcoming: () => void;
  readonly onCycleRepeat: () => void;
  readonly onSetEqBand: (band: EqBandId, db: number) => void;
  readonly onApplyEqPreset: (preset: Exclude<EqPresetId, 'custom'>) => void;
  readonly onSetPlaybackRate: (rate: number) => void;
  readonly onSetSleepTimer: (minutes: number | null) => void;
  readonly onToggleFavorite: (trackId: string) => void;
  readonly onDeleteTrack: (trackId: string) => void;
  readonly onCreatePlaylist: (
    name?: string,
    options?: {
      readonly description?: string;
      readonly coverUrl?: string | null;
      readonly customCover?: boolean;
    }
  ) => Playlist;
  readonly onRenamePlaylist: (playlistId: string, nextName: string) => void;
  readonly onUpdatePlaylist: (
    playlistId: string,
    patch: {
      readonly name?: string;
      readonly description?: string;
      readonly coverUrl?: string | null;
      readonly resetCover?: boolean;
    }
  ) => void;
  readonly onChangePlaylistCover: (playlistId: string, file: File) => void;
  readonly onResetPlaylistCover: (playlistId: string) => void;
  readonly onAddTrackToPlaylist: (playlistId: string, trackId: string) => void;
  readonly onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  readonly onReorderCollectionTracks: (
    collectionId: string,
    draggedTrackId: string,
    targetTrackId: string,
    insertAfter: boolean
  ) => void;
  readonly onDeletePlaylist: (playlistId: string) => void;
  readonly onGetPlaylistTracks: (playlistId: string) => readonly Track[];
  readonly onEnqueueNext: (trackId: string) => void;
  readonly onPlayQueuedTrack: (index: number) => void;
  readonly onRemoveFromQueue: (index: number) => void;
  readonly onMoveQueueItem: (fromIndex: number, toIndex: number) => void;
  readonly onClearQueue: () => void;
  readonly onFilterChange: (filter: CollectionFilter) => void;
  readonly onSearchChange: (query: string) => void;
  readonly onOpenFiles: (targetCollectionId?: string) => void;
  readonly onOpenFolder: (targetCollectionId?: string) => void;
  readonly onScanDeviceMusic: () => void;
  readonly downloadState: DownloadStoreState;
  readonly onRefreshDownloadTools: () => void;
  readonly onInstallDownloadTools: (forceUpdateYtdlp?: boolean) => void;
  readonly onResolveDownloadUrl: (url: string) => void;
  readonly onResolveExportifyCsv: (file: File) => void;
  readonly onToggleDownloadTrackSelection: (trackId: string) => void;
  readonly onSetAllDownloadTracksSelected: (selected: boolean) => void;
  readonly onClearResolvedDownload: () => void;
  readonly onStartPlaylistDownload: (options: {
    readonly playlistName: string;
    readonly targetPlaylistId: string | null;
    readonly createPlaylist: boolean;
    readonly format: DownloadAudioFormat;
  }) => void;
  readonly onRetryFailedDownloads: () => void;
  readonly onCancelDownloadJob: () => void;
  readonly onClearFinishedDownloadJob: () => void;
  readonly onUpdateDownloadPrefs: (patch: Partial<DownloaderPreferences>) => void;
}

const SORT_LABELS: Record<TrackSortKey, string> = {
  default: 'Order',
  title: 'Title',
  artist: 'Artist',
  duration: 'Time',
};

const SORT_ORDER: readonly TrackSortKey[] = ['default', 'title', 'artist', 'duration'];

export const MonolithPlayer: React.FC<MonolithPlayerProps> = ({
  engine,
  player,
  tracks,
  visibleTracks,
  playlists,
  favoriteIds,
  queuedTracks,
  upcomingTracks,
  playbackContextName,
  currentTrack,
  lyrics,
  artistInfo,
  activeFilter,
  searchQuery,
  selectedCollection,
  onSelectCollection,
  isIngesting,
  offlineSavedPlaylistCount,
  offlineSavedLocalCount,
  notice,
  theme,
  visuals,
  introPrefs,
  introActive,
  onChangeTheme,
  onChangeAudioVisualizer,
  onChangeMediaVisualizer,
  onChangeIntroPrefs,
  onReplayIntro,
  onDismissNotice,
  onPreviewNotice,
  onSelectTrack,
  onSelectUpcomingTrack,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onSeekBy,
  onSearchLyrics,
  onApplyLyricsCandidate,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onReshuffleUpcoming,
  onCycleRepeat,
  onSetEqBand,
  onApplyEqPreset,
  onSetPlaybackRate,
  onSetSleepTimer,
  onToggleFavorite,
  onDeleteTrack,
  onCreatePlaylist,
  onRenamePlaylist,
  onUpdatePlaylist,
  onChangePlaylistCover,
  onResetPlaylistCover,
  onAddTrackToPlaylist,
  onRemoveTrackFromPlaylist,
  onReorderCollectionTracks,
  onDeletePlaylist,
  onGetPlaylistTracks,
  onEnqueueNext,
  onPlayQueuedTrack,
  onRemoveFromQueue,
  onMoveQueueItem,
  onClearQueue,
  onFilterChange,
  onSearchChange,
  onOpenFiles,
  onOpenFolder,
  onScanDeviceMusic,
  downloadState,
  onRefreshDownloadTools,
  onInstallDownloadTools,
  onResolveDownloadUrl,
  onResolveExportifyCsv,
  onToggleDownloadTrackSelection,
  onSetAllDownloadTracksSelected,
  onClearResolvedDownload,
  onStartPlaylistDownload,
  onRetryFailedDownloads,
  onCancelDownloadJob,
  onClearFinishedDownloadJob,
  onUpdateDownloadPrefs,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('tracks');
  const [tabDirection, setTabDirection] = useState<'forward' | 'backward'>('forward');
  const [sortBy, setSortBy] = useState<TrackSortKey>('default');
  const [paneDrip, setPaneDrip] = useState<BloodDripTrigger | null>(null);
  const [focusDrip, setFocusDrip] = useState<BloodDripTrigger | null>(null);
  const dripSeqRef = useRef(0);

  const isCrimsonBloom = theme === 'crimson-bloom';
  const isBlueReef = theme === 'blue-reef';

  // Ensure zero blood-drip leakage when switching away from Crimson Bloom
  useEffect(() => {
    if (!isCrimsonBloom) {
      setPaneDrip(null);
      setFocusDrip(null);
    }
  }, [isCrimsonBloom]);

  const handlePaneDripDone = useCallback((doneId: number): void => {
    setPaneDrip((cur) => (cur && cur.id === doneId ? null : cur));
  }, []);

  const handleFocusDripDone = useCallback((doneId: number): void => {
    setFocusDrip((cur) => (cur && cur.id === doneId ? null : cur));
  }, []);

  const switchTab = (next: WorkspaceTab): void => {
    if (next === activeTab) return;
    const order: readonly WorkspaceTab[] = ['tracks', 'playlists', 'queue', 'lyrics'];
    const dir = order.indexOf(next) >= order.indexOf(activeTab) ? 'forward' : 'backward';

    if (isCrimsonBloom) {
      const id = ++dripSeqRef.current;
      setPaneDrip({
        id,
        onMidSwap: () => {
          setTabDirection(dir);
          setActiveTab(next);
        },
      });
      return;
    }

    setTabDirection(dir);
    playTabSwitchSfx();
    setActiveTab(next);
  };
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isRenamingPlaylist, setIsRenamingPlaylist] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [playlistEditor, setPlaylistEditor] = useState<{
    readonly mode: 'create' | 'edit';
    readonly playlistId: string | null;
  } | null>(null);
  const [eqOpen, setEqOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [artistExpanded, setArtistExpanded] = useState(false);
  const [confirmDeleteTrackId, setConfirmDeleteTrackId] = useState<string | null>(null);
  const [pendingDeletePlaylistId, setPendingDeletePlaylistId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [importUrlOpen, setImportUrlOpen] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const isMobileApp = isMobileRuntime();
  const [isCompactMobile, setIsCompactMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return isMobileApp;
    return isMobileApp || window.matchMedia('(max-width: 768px)').matches;
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const eqAnchorRef = useRef<HTMLDivElement>(null);
  const playlistCoverInputRef = useRef<HTMLInputElement>(null);
  const pendingCoverPlaylistIdRef = useRef<string | null>(null);
  const isWaveformDraggingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const sync = (): void => {
      setIsCompactMobile(isMobileApp || mq.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [isMobileApp]);

  // Handle Android / mobile back button cleanly for overlays & sheets
  useEffect(() => {
    if (!isCompactMobile || typeof window === 'undefined') return;
    if (!focusMode && !settingsOpen && !eqOpen && !playlistEditor && !pendingDeletePlaylistId) return;

    const stateTag = pendingDeletePlaylistId
      ? 'vox-playlist-delete'
      : playlistEditor
        ? 'vox-playlist-edit'
        : eqOpen
          ? 'vox-eq'
          : settingsOpen
            ? 'vox-settings'
            : 'vox-focus';
    window.history.pushState({ voxOverlay: stateTag }, '');

    const onPopState = (): void => {
      if (pendingDeletePlaylistId) {
        setPendingDeletePlaylistId(null);
      } else if (playlistEditor) {
        setPlaylistEditor(null);
      } else if (eqOpen) {
        setEqOpen(false);
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (focusMode) {
        setFocusMode(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isCompactMobile, focusMode, settingsOpen, eqOpen, playlistEditor, pendingDeletePlaylistId]);

  useEffect(() => {
    setArtistExpanded(false);
  }, [currentTrack?.artist]);

  useEffect(() => {
    if (!confirmDeleteTrackId) return;
    const timer = window.setTimeout(() => setConfirmDeleteTrackId(null), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteTrackId]);

  const openPlaylistCoverPicker = (playlistId: string): void => {
    pendingCoverPlaylistIdRef.current = playlistId;
    playlistCoverInputRef.current?.click();
  };

  const handlePlaylistCoverFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.currentTarget.files?.[0];
    const targetId = pendingCoverPlaylistIdRef.current;
    e.currentTarget.value = '';
    if (file && targetId) {
      onChangePlaylistCover(targetId, file);
    }
  };

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const isCurrentLiked = currentTrack ? favoriteSet.has(currentTrack.id) : false;

  const progressRatio =
    player.duration > 0 ? Math.max(0, Math.min(1, player.currentTime / player.duration)) : 0;

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedCollection) ?? null,
    [playlists, selectedCollection]
  );

  const editingPlaylist = useMemo(
    () =>
      playlistEditor?.mode === 'edit' && playlistEditor.playlistId
        ? playlists.find((p) => p.id === playlistEditor.playlistId) ?? null
        : null,
    [playlistEditor, playlists]
  );

  const editingPlaylistTracks = useMemo(
    () => (editingPlaylist ? onGetPlaylistTracks(editingPlaylist.id) : []),
    [editingPlaylist, onGetPlaylistTracks]
  );

  const pendingDeletePlaylist = useMemo(
    () =>
      pendingDeletePlaylistId
        ? playlists.find((p) => p.id === pendingDeletePlaylistId && !p.isSystem) ?? null
        : null,
    [pendingDeletePlaylistId, playlists]
  );

  const pendingDeleteTrackCount = useMemo(
    () => (pendingDeletePlaylist ? onGetPlaylistTracks(pendingDeletePlaylist.id).length : 0),
    [pendingDeletePlaylist, onGetPlaylistTracks]
  );

  const handleSavePlaylistEditor = useCallback(
    (payload: PlaylistSavePayload): void => {
      if (!playlistEditor) return;
      if (playlistEditor.mode === 'create') {
        const created = onCreatePlaylist(payload.name || undefined, {
          description: payload.description || undefined,
          coverUrl: payload.coverUrl ?? null,
          customCover: Boolean(payload.coverUrl),
        });
        onSelectCollection(created.id);
        switchTab('tracks');
        return;
      }
      if (playlistEditor.playlistId) {
        onUpdatePlaylist(playlistEditor.playlistId, {
          name: payload.name,
          description: payload.description,
          coverUrl: payload.coverUrl,
          resetCover: payload.resetCover,
        });
      }
    },
    [playlistEditor, onCreatePlaylist, onSelectCollection, onUpdatePlaylist]
  );

  const handleDeleteFromEditor = useCallback(
    (playlistId: string): void => {
      onDeletePlaylist(playlistId);
      if (selectedCollection === playlistId) {
        onSelectCollection('all');
      }
    },
    [onDeletePlaylist, selectedCollection, onSelectCollection]
  );

  const allTrackCovers = useMemo(() => tracks.slice(0, 8).map((t) => t.coverUrl), [tracks]);
  const likedTracks = useMemo(() => onGetPlaylistTracks('liked'), [onGetPlaylistTracks, favoriteIds, tracks]);
  const likedTrackCovers = useMemo(
    () => likedTracks.slice(0, 8).map((t) => t.coverUrl),
    [likedTracks]
  );

  // Close EQ popover on click outside (desktop only; mobile uses sheet backdrop)
  useEffect(() => {
    if (!eqOpen || isCompactMobile) return;
    const onPointerDown = (e: MouseEvent): void => {
      if (eqAnchorRef.current && !eqAnchorRef.current.contains(e.target as Node)) {
        setEqOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [eqOpen, isCompactMobile]);

  // Keyboard shortcuts
  useEffect(() => {
    if (introActive) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (eqOpen) {
          setEqOpen(false);
          return;
        }
        if (focusMode) {
          toggleFocusMode(false);
          return;
        }
        if (isRenamingPlaylist) {
          setIsRenamingPlaylist(false);
          return;
        }
        if (isCreatingPlaylist) {
          setIsCreatingPlaylist(false);
          return;
        }
        return;
      }

      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.code === 'Space' && target?.tagName !== 'BUTTON') {
        e.preventDefault();
        onTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) onPrev();
        else onSeekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) onNext();
        else onSeekBy(5);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onVolumeChange(Math.min(1, Number((player.volume + 0.05).toFixed(2))));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onVolumeChange(Math.max(0, Number((player.volume - 0.05).toFixed(2))));
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        onToggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFocusMode(!focusMode);
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        setEqOpen((o) => !o);
      } else if (e.key === ',') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        setFocusMode(false);
        switchTab('lyrics');
      } else if (e.key === '/') {
        e.preventDefault();
        setFocusMode(false);
        switchTab('tracks');
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const toggleFocusMode = (next: boolean): void => {
    if (next === focusMode) return;
    const apply = (): void => {
      setFocusMode(next);
      if (next) setEqOpen(false);
    };

    if (isCrimsonBloom) {
      const id = ++dripSeqRef.current;
      setFocusDrip({ id, onMidSwap: apply });
      return;
    }

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void;
    };
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(apply);
    } else {
      apply();
    }
  };

  const displayedTracks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const base =
      selectedCollection === 'all'
        ? visibleTracks
        : onGetPlaylistTracks(selectedCollection);

    const filtered = !query
      ? [...base]
      : base.filter(
          (t) =>
            t.title.toLowerCase().includes(query) ||
            t.artist.toLowerCase().includes(query) ||
            t.album.toLowerCase().includes(query)
        );

    if (sortBy === 'title') {
      filtered.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === 'artist') {
      filtered.sort((a, b) => a.artist.localeCompare(b.artist));
    } else if (sortBy === 'duration') {
      filtered.sort((a, b) => a.duration - b.duration);
    }
    return filtered;
  }, [selectedCollection, visibleTracks, onGetPlaylistTracks, searchQuery, sortBy]);

  const totalDisplayedMin = useMemo(
    () => Math.round(displayedTracks.reduce((sum, t) => sum + t.duration, 0) / 60),
    [displayedTracks]
  );

  const canReorderTracks =
    sortBy === 'default' && searchQuery.trim() === '' && displayedTracks.length > 1;

  const displayedTrackKeys = useMemo(
    () => displayedTracks.map((t) => t.id),
    [displayedTracks]
  );
  const displayedTrackLabels = useMemo(
    () => displayedTracks.map((t) => t.title),
    [displayedTracks]
  );

  const handleReorderTracks = useCallback(
    (fromIndex: number, toIndex: number): void => {
      const dragged = displayedTracks[fromIndex];
      const target = displayedTracks[toIndex];
      if (!dragged || !target || fromIndex === toIndex) return;
      onReorderCollectionTracks(
        selectedCollection,
        dragged.id,
        target.id,
        toIndex > fromIndex
      );
    },
    [displayedTracks, onReorderCollectionTracks, selectedCollection]
  );

  const trackReorder = useVerticalDragReorder({
    itemKeys: displayedTrackKeys,
    itemLabels: displayedTrackLabels,
    enabled: canReorderTracks,
    onReorder: handleReorderTracks,
  });

  const canReorderQueue = queuedTracks.length > 1;
  const queuedTrackKeys = useMemo(() => {
    const counts = new Map<string, number>();
    return queuedTracks.map((t) => {
      const seen = counts.get(t.id) ?? 0;
      counts.set(t.id, seen + 1);
      return `${t.id}::${seen}`;
    });
  }, [queuedTracks]);
  const queuedTrackLabels = useMemo(
    () => queuedTracks.map((t) => t.title),
    [queuedTracks]
  );

  const queueReorder = useVerticalDragReorder({
    itemKeys: queuedTrackKeys,
    itemLabels: queuedTrackLabels,
    enabled: canReorderQueue,
    onReorder: onMoveQueueItem,
  });

  const handleWaveformPointer = (e: React.PointerEvent<HTMLDivElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
  };

  const handleWaveformPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (player.duration <= 0) return;
    isWaveformDraggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on synthetic events
    }
    const ratio = handleWaveformPointer(e);
    setHoverRatio(ratio);
    onSeek(ratio * player.duration);
  };

  const handleWaveformPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const ratio = handleWaveformPointer(e);
    setHoverRatio(ratio);
    if (isWaveformDraggingRef.current && player.duration > 0) {
      onSeek(ratio * player.duration);
    }
  };

  const handleWaveformPointerEnd = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (isWaveformDraggingRef.current) {
      isWaveformDraggingRef.current = false;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }
    if (e.pointerType === 'touch') {
      setHoverRatio(null);
    }
  };

  const handleCreatePlaylistSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    const created = onCreatePlaylist(newPlaylistName);
    setNewPlaylistName('');
    setIsCreatingPlaylist(false);
    onSelectCollection(created.id);
    switchTab('tracks');
  };

  const handleRenameSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (activePlaylist && renameDraft.trim()) {
      onRenamePlaylist(activePlaylist.id, renameDraft);
    }
    setIsRenamingPlaylist(false);
  };

  const cycleSort = (): void => {
    const idx = SORT_ORDER.indexOf(sortBy);
    setSortBy(SORT_ORDER[(idx + 1) % SORT_ORDER.length] ?? 'default');
  };

  const isAudioCustomized =
    player.eq.subBass !== 0 ||
    player.eq.bass !== 0 ||
    player.eq.mid !== 0 ||
    player.eq.presence !== 0 ||
    player.eq.treble !== 0 ||
    player.playbackRate !== 1 ||
    player.sleepTimerEndsAt !== null;

  const filterChips: readonly { id: CollectionFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'local', label: 'Local' },
    { id: 'demo', label: 'Demo' },
  ];

  const khz = Number((player.sampleRateHz / 1000).toFixed(1));
  const isDark = isDarkTheme(theme);
  const themeMeta = THEME_META_MAP[theme];
  const themeClass =
    theme === 'light'
      ? styles.light
      : theme === 'dark'
        ? styles.dark
        : theme === 'cobalt'
          ? styles.cobalt
          : theme === 'brutalist'
            ? styles.brutalist
            : theme === 'crimson-bloom'
              ? styles.crimsonBloom
              : theme === 'blue-reef'
                ? styles.blueReef
                : '';

  const waveformColors = {
    played: themeMeta.ink,
    preview: `rgba(${themeMeta.accentRgb}, 0.52)`,
    unplayed: `rgba(${themeMeta.inkRgb}, ${isDark ? 0.18 : 0.16})`,
    accent: themeMeta.accent,
  };

  const renderAudioScrubber = (): React.ReactNode => {
    const hoverTimeSec =
      hoverRatio !== null && player.duration > 0 ? hoverRatio * player.duration : null;

    return (
      <div className={styles.waveformSection}>
        <div
          className={styles.waveformWrap}
          onPointerDown={handleWaveformPointerDown}
          onPointerMove={handleWaveformPointerMove}
          onPointerUp={handleWaveformPointerEnd}
          onPointerCancel={handleWaveformPointerEnd}
          onPointerLeave={() => {
            if (!isWaveformDraggingRef.current) setHoverRatio(null);
          }}
          title="Tap or drag anywhere along the visualizer to seek"
        >
          {hoverTimeSec !== null && hoverRatio !== null && (
            <span
              className={`${styles.hoverTimePill} tabular`}
              style={{ left: `${Math.max(8, Math.min(92, hoverRatio * 100))}%` }}
              aria-hidden="true"
            >
              {formatTime(hoverTimeSec)}
            </span>
          )}
          <AudioVisualizer
            engine={engine}
            style={visuals.audioVisualizer}
            peaks={currentTrack?.waveformPeaks ?? []}
            progressRatio={progressRatio}
            hoverRatio={hoverRatio}
            playedColor={waveformColors.played}
            previewColor={waveformColors.preview}
            unplayedColor={waveformColors.unplayed}
            accentColor={waveformColors.accent}
            rosebudHead={isCrimsonBloom}
            className={styles.waveformCanvas}
          />
          <input
            type="range"
            className={styles.waveformRangeOverlay}
            aria-label="Seek track position"
            aria-valuetext={`${formatTime(player.currentTime)} of ${formatTime(player.duration)}`}
            min={0}
            max={player.duration || 1}
            step={0.25}
            value={Math.min(player.duration || 1, player.currentTime)}
            onChange={(e) => {
              const next = Number.parseFloat(e.currentTarget.value);
              if (Number.isFinite(next)) onSeek(next);
            }}
          />
        </div>

        <div className={`${styles.timeRow} tabular`}>
          <span>{formatTime(player.currentTime)}</span>
          {player.playbackRate !== 1 && (
            <span className={styles.rateBadge}>{player.playbackRate}×</span>
          )}
          <span>{formatTime(player.duration)}</span>
        </div>
      </div>
    );
  };

  const isCustomPlaylistView = Boolean(activePlaylist && !activePlaylist.isSystem);

  return (
    <div
      className={`${styles.shell} ${themeClass} ${
        isCrimsonBloom && player.isPlaying ? styles.cbPlaying : ''
      }`}
    >
      {/* Crimson Bloom Exclusive Atmospheric Layers (ZERO presence on other themes) */}
      {isCrimsonBloom && (
        <>
          <div className={styles.cbLeftSpine} aria-hidden="true" />
          <div className={styles.cbCrimsonBloomPulse} aria-hidden="true" />
          <div className={styles.cbMicroDotNoise} aria-hidden="true" />
          <Suspense fallback={null}>
            <RosePetalsCanvas isPlaying={player.isPlaying} />
          </Suspense>
        </>
      )}

      {/* Blue Reef Exclusive Thin Matte-Black Aquarium Frame Bars (ZERO presence on other themes) */}
      {isBlueReef && (
        <>
          <div className={styles.brTankBezelLeft} aria-hidden="true" />
          <div className={styles.brTankBezelRight} aria-hidden="true" />
          <div className={styles.brTankBezelBottom} aria-hidden="true" />
        </>
      )}

      {/* Single Integrated Frameless Top Bar */}
      <header
        className={styles.topBar}
        data-tauri-drag-region={isMobileApp ? undefined : 'true'}
      >
        <div
          className={styles.brandCluster}
          data-tauri-drag-region={isMobileApp ? undefined : 'true'}
        >
          {isCrimsonBloom && (
            <span className={`${styles.cbTopIndex} tabular`} aria-hidden="true">
              //01
            </span>
          )}
          <VoxLogoMark size={18} className={styles.brandLogo} />
          <span className={styles.wordmark}>VOX</span>
          <span
            className={`${styles.liveDot} ${player.isPlaying ? styles.liveDotOn : ''}`}
            aria-hidden="true"
          />
          <span className={styles.topDivider} aria-hidden="true" />
          <span className={`${styles.sysSpec} tabular`}>
            {khz} kHz · {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
          </span>
        </div>

        <div
          className={styles.noticeCluster}
          data-tauri-drag-region={isMobileApp ? undefined : 'true'}
        >
          {downloadState.activeJob?.running && !importUrlOpen && (
            <button
              type="button"
              className={styles.noticePill}
              onClick={() => setImportUrlOpen(true)}
              title="Open active playlist download progress"
            >
              <span>
                Downloading {downloadState.activeJob.completed + downloadState.activeJob.skipped}/
                {downloadState.activeJob.total}…
              </span>
            </button>
          )}
          {isIngesting && <span className={styles.noticePill}>Reading audio files…</span>}
          {!isIngesting && !downloadState.activeJob?.running && notice && (
            <div key={notice.id} className={styles.noticePill} role="status">
              <span>{notice.message}</span>
              <button
                type="button"
                className={styles.noticeClose}
                onClick={onDismissNotice}
                aria-label="Dismiss notice"
              >
                <X size={12} strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        <div className={styles.headerActions}>
          {isCompactMobile && (
            <button
              type="button"
              className={styles.headerIconBtn}
              onClick={onScanDeviceMusic}
              aria-label="Scan device music"
              title="Scan device music folders"
            >
              <RefreshCw size={15} strokeWidth={1.5} />
            </button>
          )}
          <button
            type="button"
            className={styles.importBtn}
            onClick={() => setImportUrlOpen(true)}
            title={
              isMobileApp
                ? 'Import audio files from this device'
                : 'Import local music or download playlists from Spotify & YouTube Music'
            }
          >
            <Download size={15} strokeWidth={1.5} />
            <span>Import</span>
          </button>
          {!isCompactMobile && <span className={styles.topDivider} aria-hidden="true" />}
          <button
            type="button"
            data-settings-trigger="true"
            className={`${styles.headerIconBtn} ${settingsOpen ? styles.headerIconActive : ''}`}
            onClick={() => setSettingsOpen((o) => !o)}
            aria-expanded={settingsOpen}
            aria-label="Settings"
            title="Visualizers & appearance settings (,)"
          >
            <Settings size={15} strokeWidth={1.5} />
          </button>
          {!isCompactMobile && (
            <>
              <button
                type="button"
                className={styles.headerIconBtn}
                onClick={() => setShortcutsOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
              >
                <Keyboard size={15} strokeWidth={1.5} />
              </button>
              <span className={styles.topDivider} aria-hidden="true" />
              <WindowControls onPreviewNotice={onPreviewNotice} tone={theme} />
            </>
          )}
        </div>
        {isBlueReef && <div className={styles.brTopLedStrip} aria-hidden="true" />}
      </header>

      {/* Main Content: Focus Listening Mode OR Standard Asymmetric Monolith Split */}
      {focusMode ? (
        <div className={styles.focusWorkspace}>
          {/* Crimson Bloom Exclusive Focus Backdrop */}
          {isCrimsonBloom && (
            <>
              <div
                className={styles.cbFocusGardenXerox}
                style={{ backgroundImage: `url(${gardenXeroxUrl})` }}
                aria-hidden="true"
              />
              <div className={styles.cbFocusCrimsonVeil} aria-hidden="true" />
              <div className={styles.cbFocusDarkReadScrim} aria-hidden="true" />
              <img
                src={roseCutoutChalkUrl}
                alt=""
                className={styles.cbFocusCornerRose}
                aria-hidden="true"
                draggable={false}
              />
            </>
          )}

          {/* Blue Reef Exclusive Full-Window Focus Pixel Aquarium (includes 40s Shark) */}
          {isBlueReef && (
            <div className={styles.brFocusTankWrap}>
              <Suspense fallback={null}>
                <PixelAquariumCanvas mode="focus" isPlaying={player.isPlaying} />
              </Suspense>
              <div className={styles.brTankGlassGlare} aria-hidden="true" />
            </div>
          )}

          <div className={styles.focusTopActions}>
            <button
              type="button"
              className={styles.focusExitBtn}
              onClick={() => toggleFocusMode(false)}
              aria-label="Exit Focus listening view"
              title="Exit Focus view (Esc or F)"
            >
              <Minimize2 size={14} strokeWidth={1.5} />
              <span>Back to index</span>
            </button>

            <button
              type="button"
              className={`${styles.focusEqBtn} ${eqOpen ? styles.focusEqBtnActive : ''}`}
              onClick={() => setEqOpen((o) => !o)}
              aria-expanded={eqOpen}
              aria-label="Tone, equalizer, speed and sleep timer"
              title="Tone, EQ, speed & sleep timer (E)"
            >
              <SlidersHorizontal size={14} strokeWidth={1.5} />
              <span>Tone &amp; EQ</span>
              {isAudioCustomized && <span className={styles.utilDot} aria-hidden="true" />}
            </button>
          </div>

          <div className={styles.focusGrid}>
            <div className={styles.focusLeft}>
              <MediaVisualizer
                engine={engine}
                style={visuals.mediaVisualizer}
                track={currentTrack}
                isPlaying={player.isPlaying}
                progressRatio={progressRatio}
                theme={theme}
                size="focus"
              />

              <div className={styles.focusControlsCard}>
                {renderAudioScrubber()}

                <div className={styles.transportRow}>
                  <button
                    type="button"
                    className={`${styles.iconBtn} ${player.shuffle ? styles.accentActive : ''}`}
                    onClick={onToggleShuffle}
                    aria-label="Toggle shuffle"
                    aria-pressed={player.shuffle}
                  >
                    <Shuffle size={15} strokeWidth={1.5} />
                  </button>

                  <div className={styles.mainTransport}>
                    <button
                      type="button"
                      className={styles.stepBtn}
                      onClick={onPrev}
                      aria-label="Previous track"
                    >
                      <SkipBack size={18} strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      className={styles.playBtn}
                      onClick={onTogglePlay}
                      aria-label={player.isPlaying ? 'Pause' : 'Play'}
                    >
                      {player.isPlaying ? (
                        <Pause size={18} strokeWidth={1.5} />
                      ) : (
                        <Play size={18} strokeWidth={1.5} />
                      )}
                    </button>
                    <button
                      type="button"
                      className={styles.stepBtn}
                      onClick={onNext}
                      aria-label="Next track"
                    >
                      <SkipForward size={18} strokeWidth={1.5} />
                    </button>
                  </div>

                  <button
                    type="button"
                    className={`${styles.iconBtn} ${
                      player.repeat !== 'off' ? styles.accentActive : ''
                    }`}
                    onClick={onCycleRepeat}
                    aria-label={`Repeat mode: ${player.repeat}`}
                  >
                    {player.repeat === 'one' ? (
                      <Repeat1 size={15} strokeWidth={1.5} />
                    ) : (
                      <Repeat size={15} strokeWidth={1.5} />
                    )}
                  </button>
                </div>

                <div className={styles.volumeRow}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={onToggleMute}
                    aria-label={player.isMuted ? 'Unmute' : 'Mute'}
                  >
                    {player.isMuted || player.volume === 0 ? (
                      <VolumeX size={15} strokeWidth={1.5} />
                    ) : (
                      <Volume2 size={15} strokeWidth={1.5} />
                    )}
                  </button>
                  <div className={styles.volumeSliderWrap}>
                    <RangeSlider
                      ariaLabel="Volume"
                      ariaValueText={`${Math.round((player.isMuted ? 0 : player.volume) * 100)}%`}
                      min={0}
                      max={1}
                      step={0.01}
                      value={player.isMuted ? 0 : player.volume}
                      onChange={onVolumeChange}
                    />
                  </div>
                  <span className={`${styles.volumePct} tabular`}>
                    {Math.round((player.isMuted ? 0 : player.volume) * 100)}%
                  </span>
                </div>
              </div>

              {/* Artist Bio Card under Focus Media Player */}
              {currentTrack && (
                <section className={styles.focusArtistCard} aria-label="About the artist">
                  <div className={styles.focusArtistHead}>
                    {artistInfo.info?.thumbnailUrl && (
                      <img
                        src={artistInfo.info.thumbnailUrl}
                        alt={artistInfo.info.name}
                        className={styles.focusArtistAvatar}
                        draggable={false}
                      />
                    )}
                    <div className={styles.focusArtistHeading}>
                      <span className={styles.focusArtistKicker}>
                        {artistInfo.info?.subtitle || 'About the artist'}
                      </span>
                      <h2 className={styles.focusArtistName}>
                        {artistInfo.info?.name || currentTrack.artist}
                      </h2>
                    </div>
                    {artistInfo.info?.cachedOffline && (
                      <span className={`${styles.focusArtistBadge} tabular`}>Offline</span>
                    )}
                  </div>

                  {artistInfo.status === 'loading' ? (
                    <div className={styles.focusArtistSkeleton} aria-hidden="true">
                      <span />
                      <span />
                    </div>
                  ) : artistInfo.info?.summary ? (
                    <div className={styles.focusArtistBody}>
                      <p
                        className={`${styles.focusArtistSummary} ${
                          artistExpanded ? styles.focusArtistSummaryExpanded : ''
                        }`}
                      >
                        {artistInfo.info.summary}
                      </p>
                      {artistInfo.info.summary.length > 135 && (
                        <button
                          type="button"
                          className={styles.focusArtistToggle}
                          onClick={() => setArtistExpanded((v) => !v)}
                        >
                          {artistExpanded ? 'Show less' : 'Read more'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className={styles.focusArtistEmpty}>
                      {artistInfo.status === 'offline'
                        ? 'Connect online once to cache artist info for offline viewing.'
                        : `${currentTrack.artist} · ${currentTrack.album}`}
                    </p>
                  )}
                </section>
              )}
            </div>

            <div className={styles.focusRight}>
              <div className={styles.focusHead}>
                <div className={styles.focusHeadTitles}>
                  <MarqueeTitle
                    text={currentTrack?.title ?? 'No track loaded'}
                    className={styles.focusTitle}
                  />
                  <p className={styles.focusSub}>
                    {currentTrack
                      ? `${currentTrack.artist} — ${currentTrack.album}`
                      : 'Drop audio files to begin'}
                  </p>
                </div>

                {currentTrack && (
                  <div className={styles.metaActions}>
                    <button
                      type="button"
                      className={`${styles.iconBtn} ${isCurrentLiked ? styles.likedBtn : ''}`}
                      onClick={() => onToggleFavorite(currentTrack.id)}
                      aria-label={isCurrentLiked ? 'Remove from favorites' : 'Save to favorites'}
                    >
                      <Heart
                        size={17}
                        strokeWidth={1.5}
                        fill={isCurrentLiked ? 'currentColor' : 'none'}
                      />
                    </button>
                    <AddToPlaylistMenu
                      trackId={currentTrack.id}
                      trackTitle={currentTrack.title}
                      playlists={playlists}
                      onAddTrack={onAddTrackToPlaylist}
                      onCreatePlaylist={onCreatePlaylist}
                      tone={theme}
                    />
                  </div>
                )}
              </div>

              <div className={styles.focusLyricsArea}>
                <LyricsStream
                  lyrics={lyrics}
                  track={currentTrack}
                  currentTime={player.currentTime}
                  isPlaying={player.isPlaying}
                  onSeekToLine={onSeek}
                  onSearchLyrics={onSearchLyrics}
                  onApplyLyricsCandidate={onApplyLyricsCandidate}
                  mode="editorial"
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.workspace}>
          {/* Left Physical Playback Deck (unmounted on compact mobile to avoid invisible canvas/DOM overhead) */}
          {!isCompactMobile && (
          <aside className={styles.deckColumn} aria-label="Now playing deck">
            <div className={styles.deckCard}>
              {isBlueReef && (
                <>
                  <span className={`${styles.brCorner} ${styles.brCornerTL}`} aria-hidden="true" />
                  <span className={`${styles.brCorner} ${styles.brCornerTR}`} aria-hidden="true" />
                  <span className={`${styles.brCorner} ${styles.brCornerBL}`} aria-hidden="true" />
                  <span className={`${styles.brCorner} ${styles.brCornerBR}`} aria-hidden="true" />
                </>
              )}
              {isCrimsonBloom ? (
                <div className={styles.cbDeckVisualStage}>
                  <svg
                    className={styles.cbHudReticle}
                    viewBox="0 0 320 320"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle cx="160" cy="160" r="144" stroke="rgba(243,240,234,0.14)" strokeWidth="0.9" />
                    <circle
                      cx="160"
                      cy="160"
                      r="116"
                      stroke="rgba(224,27,36,0.28)"
                      strokeWidth="0.85"
                      strokeDasharray="3 5"
                    />
                    <line
                      x1="12"
                      y1="160"
                      x2="308"
                      y2="160"
                      stroke="rgba(243,240,234,0.08)"
                      strokeWidth="0.8"
                      strokeDasharray="2 4"
                    />
                    <circle cx="160" cy="16" r="2.8" fill="#f3f0ea" />
                    <circle cx="304" cy="160" r="2.2" fill="#f3f0ea" />
                    <circle cx="304" cy="171" r="2.2" fill="#e01b24" />
                  </svg>
                  <span className={styles.cbHudCoordTL} aria-hidden="true">
                    crimson.bloom
                  </span>
                  <span className={styles.cbHudCoordTR} aria-hidden="true">
                    //33.3 rpm
                  </span>
                  <span className={styles.cbHudCoordBR} aria-hidden="true">
                    24-bit
                  </span>
                  <img
                    src={deckRedouteUrl}
                    alt=""
                    className={styles.cbDeckRedoute}
                    aria-hidden="true"
                    draggable={false}
                  />
                  <div className={styles.cbDeckMediaFore}>
                    <MediaVisualizer
                      engine={engine}
                      style={visuals.mediaVisualizer}
                      track={currentTrack}
                      isPlaying={player.isPlaying}
                      progressRatio={progressRatio}
                      theme={theme}
                      size="deck"
                    />
                  </div>
                </div>
              ) : (
                <MediaVisualizer
                  engine={engine}
                  style={visuals.mediaVisualizer}
                  track={currentTrack}
                  isPlaying={player.isPlaying}
                  progressRatio={progressRatio}
                  theme={theme}
                  size="deck"
                />
              )}

              <div className={styles.trackMetaBlock}>
                <div className={styles.trackTitleRow}>
                  <div className={styles.trackHeading}>
                    <h1 className={styles.trackTitle}>
                      {currentTrack?.title ?? 'No track loaded'}
                    </h1>
                    <p className={styles.trackSub}>
                      {currentTrack
                        ? `${currentTrack.artist} — ${currentTrack.album}`
                        : 'Drop FLAC, WAV, or MP3 files anywhere'}
                    </p>
                  </div>

                  {currentTrack && (
                    <div className={styles.metaActions}>
                      <button
                        type="button"
                        className={`${styles.iconBtn} ${isCurrentLiked ? styles.likedBtn : ''}`}
                        onClick={() => onToggleFavorite(currentTrack.id)}
                        aria-label={isCurrentLiked ? 'Remove from favorites' : 'Save to favorites'}
                        aria-pressed={isCurrentLiked}
                      >
                        <Heart
                          size={16}
                          strokeWidth={1.5}
                          fill={isCurrentLiked ? 'currentColor' : 'none'}
                        />
                      </button>
                      <AddToPlaylistMenu
                        trackId={currentTrack.id}
                        trackTitle={currentTrack.title}
                        playlists={playlists}
                        onAddTrack={onAddTrackToPlaylist}
                        onCreatePlaylist={onCreatePlaylist}
                        tone={theme}
                      />
                    </div>
                  )}
                </div>

                {currentTrack && (
                  <span className={`${styles.specTag} tabular`}>{currentTrack.specLabel}</span>
                )}
              </div>

              {renderAudioScrubber()}

              {/* Tactile Transport Controls */}
              <div className={styles.transportRow}>
                <button
                  type="button"
                  className={`${styles.iconBtn} ${player.shuffle ? styles.accentActive : ''}`}
                  onClick={onToggleShuffle}
                  aria-label="Toggle shuffle"
                  aria-pressed={player.shuffle}
                >
                  <Shuffle size={15} strokeWidth={1.5} />
                </button>

                <div className={styles.mainTransport}>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={onPrev}
                    aria-label="Previous track"
                  >
                    <SkipBack size={18} strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    className={styles.playBtn}
                    onClick={onTogglePlay}
                    aria-label={player.isPlaying ? 'Pause' : 'Play'}
                  >
                    {player.isPlaying ? (
                      <Pause size={18} strokeWidth={1.5} />
                    ) : (
                      <Play size={18} strokeWidth={1.5} />
                    )}
                  </button>
                  <button
                    type="button"
                    className={styles.stepBtn}
                    onClick={onNext}
                    aria-label="Next track"
                  >
                    <SkipForward size={18} strokeWidth={1.5} />
                  </button>
                </div>

                <button
                  type="button"
                  className={`${styles.iconBtn} ${
                    player.repeat !== 'off' ? styles.accentActive : ''
                  }`}
                  onClick={onCycleRepeat}
                  aria-label={`Repeat mode: ${player.repeat}`}
                >
                  {player.repeat === 'one' ? (
                    <Repeat1 size={15} strokeWidth={1.5} />
                  ) : (
                    <Repeat size={15} strokeWidth={1.5} />
                  )}
                </button>
              </div>

              {/* Volume Strip */}
              <div className={styles.volumeRow}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={onToggleMute}
                  aria-label={player.isMuted ? 'Unmute' : 'Mute'}
                >
                  {player.isMuted || player.volume === 0 ? (
                    <VolumeX size={15} strokeWidth={1.5} />
                  ) : (
                    <Volume2 size={15} strokeWidth={1.5} />
                  )}
                </button>
                <div className={styles.volumeSliderWrap}>
                  <RangeSlider
                    ariaLabel="Volume"
                    ariaValueText={`${Math.round((player.isMuted ? 0 : player.volume) * 100)}%`}
                    min={0}
                    max={1}
                    step={0.01}
                    value={player.isMuted ? 0 : player.volume}
                    onChange={onVolumeChange}
                  />
                </div>
                <span className={`${styles.volumePct} tabular`}>
                  {Math.round((player.isMuted ? 0 : player.volume) * 100)}%
                </span>
              </div>

              {/* Deck Utility Row: Tone/EQ Popover + Focus Listening Mode */}
              <div ref={eqAnchorRef} className={styles.deckUtilityRow}>
                <button
                  type="button"
                  className={`${styles.utilBtn} ${eqOpen ? styles.utilBtnOpen : ''}`}
                  onClick={() => setEqOpen((o) => !o)}
                  aria-expanded={eqOpen}
                  title="Tone, EQ, speed & sleep timer (E)"
                >
                  <SlidersHorizontal size={14} strokeWidth={1.5} />
                  <span>Tone & EQ</span>
                  {isAudioCustomized && <span className={styles.utilDot} aria-hidden="true" />}
                </button>

                <button
                  type="button"
                  className={styles.utilBtn}
                  onClick={() => toggleFocusMode(true)}
                  title="Open full Focus listening room (F)"
                >
                  <Maximize2 size={14} strokeWidth={1.5} />
                  <span>Focus view</span>
                </button>

                {eqOpen && (
                  <div className={styles.eqPopoverSlot}>
                    <Suspense fallback={null}>
                      <AudioControlsPopover
                        eq={player.eq}
                        playbackRate={player.playbackRate}
                        sleepTimerEndsAt={player.sleepTimerEndsAt}
                        theme={theme}
                        onSetEqBand={onSetEqBand}
                        onApplyEqPreset={onApplyEqPreset}
                        onSetPlaybackRate={onSetPlaybackRate}
                        onSetSleepTimer={onSetSleepTimer}
                        onClose={() => setEqOpen(false)}
                      />
                    </Suspense>
                  </div>
                )}
              </div>
            </div>
          </aside>
          )}

          {/* Right Index / Playlists / Queue / Lyrics Column */}
          <section className={styles.indexColumn} aria-label="Library and lyrics">
            {isCrimsonBloom && (
              <>
                <div className={styles.cbBackdropNumeral} aria-hidden="true">
                  01
                </div>
                <div
                  className={styles.cbAmbientGardenRight}
                  style={{ backgroundImage: `url(${gardenCrimsonUrl})` }}
                  aria-hidden="true"
                />
              </>
            )}

            {/* Blue Reef Variant B: Unobstructed Illuminated Pixel Aquarium Window + Ambient Index Glow */}
            {isBlueReef && (
              <>
                <div className={styles.brIndexAmbientGlow} aria-hidden="true" />
                <div className={styles.brObservatoryWrap}>
                  <div className={styles.brObservatoryFrame}>
                    <div className={styles.brPendantLights} aria-hidden="true">
                      <span className={styles.brPendantBulb} />
                      <span className={styles.brPendantBulb} />
                      <span className={styles.brPendantBulb} />
                    </div>
                    <Suspense fallback={null}>
                      <PixelAquariumCanvas mode="observatory" isPlaying={player.isPlaying} />
                    </Suspense>
                    <div className={styles.brTankGlassGlare} aria-hidden="true" />
                  </div>
                  <div className={styles.brCounterGlow} aria-hidden="true" />
                </div>
              </>
            )}

            {(!isCompactMobile || activeTab === 'tracks') && (
            <div className={styles.indexHeader}>
              <nav className={styles.modeTabs} aria-label="Views">
                {(
                  [
                    { id: 'tracks', label: 'Index' },
                    { id: 'playlists', label: 'Playlists' },
                    {
                      id: 'queue',
                      label:
                        queuedTracks.length > 0 ? `Queue · ${queuedTracks.length}` : 'Queue',
                    },
                    { id: 'lyrics', label: 'Lyrics' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`${styles.modeTab} ${
                      activeTab === tab.id ? styles.modeTabActive : ''
                    }`}
                    onClick={() => switchTab(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>

              {activeTab === 'tracks' && (
                <div className={styles.indexTools}>
                  <button
                    type="button"
                    className={styles.sortBtn}
                    onClick={cycleSort}
                    title="Cycle track sort order"
                  >
                    <ArrowUpDown size={13} strokeWidth={1.5} />
                    <span>{SORT_LABELS[sortBy]}</span>
                  </button>

                  <div className={styles.searchWrap}>
                    <Search size={14} strokeWidth={1.5} className={styles.searchIcon} />
                    <input
                      ref={searchInputRef}
                      type="search"
                      placeholder="Search (/)"
                      aria-label="Search tracks"
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.currentTarget.value)}
                      className={styles.searchInput}
                    />
                  </div>
                </div>
              )}
            </div>
            )}

            <div className={styles.paneStageWrap}>
              <div
                key={activeTab}
                className={`${styles.paneStage} ${
                  !isCrimsonBloom
                    ? tabDirection === 'forward'
                      ? styles.paneEnterForward
                      : styles.paneEnterBackward
                    : ''
                }`}
              >
            {activeTab === 'tracks' && (
              <div className={styles.tracksPane}>
                {/* Crimson Bloom Editorial VOX Masthead + Botanical Thorny Branch */}
                {isCrimsonBloom && (
                  <div className={styles.cbEditorialMasthead}>
                    <div className={styles.cbVoxLockup}>
                      <span className={styles.cbVoxBig}>VOX</span>
                      <span className={styles.cbVoxScript}>Crimson Bloom</span>
                    </div>
                    <img
                      src={branchHorizUrl}
                      alt=""
                      className={styles.cbMastheadBranch}
                      aria-hidden="true"
                      draggable={false}
                    />
                    <div className={`${styles.cbMastheadMeta} tabular`}>
                      <span className={styles.cbMastheadAccent}>//01</span> · SOUND ARCHIVE
                      <br />
                      THORN &amp; SILENCE EDITION
                    </div>
                  </div>
                )}

                {/* Collection Pills */}
                <div className={styles.collectionBar}>
                  <div className={styles.collectionStrip}>
                    <button
                      type="button"
                      className={`${styles.collectionChip} ${
                        selectedCollection === 'all' ? styles.collectionChipActive : ''
                      }`}
                      onClick={() => {
                        onSelectCollection('all');
                        setIsRenamingPlaylist(false);
                      }}
                    >
                      All tracks
                    </button>
                    <button
                      type="button"
                      className={`${styles.collectionChip} ${
                        selectedCollection === 'liked' ? styles.collectionChipActive : ''
                      }`}
                      onClick={() => {
                        onSelectCollection('liked');
                        setIsRenamingPlaylist(false);
                      }}
                    >
                      Liked · {favoriteIds.length}
                    </button>
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        className={`${styles.collectionChip} ${
                          selectedCollection === pl.id ? styles.collectionChipActive : ''
                        }`}
                        onClick={() => {
                          onSelectCollection(pl.id);
                          setIsRenamingPlaylist(false);
                        }}
                      >
                        {pl.name}
                      </button>
                    ))}

                    {isCreatingPlaylist ? (
                      <form
                        className={styles.inlineCreateForm}
                        onSubmit={handleCreatePlaylistSubmit}
                      >
                        <input
                          type="text"
                          value={newPlaylistName}
                          onChange={(e) => setNewPlaylistName(e.currentTarget.value)}
                          placeholder="Playlist name"
                          aria-label="New playlist name"
                          className={styles.inlineCreateInput}
                          autoFocus
                        />
                        <button type="submit" className={styles.inlineCreateSubmit}>
                          Add
                        </button>
                        <button
                          type="button"
                          className={styles.inlineCreateCancel}
                          onClick={() => {
                            setIsCreatingPlaylist(false);
                            setNewPlaylistName('');
                          }}
                          aria-label="Cancel"
                        >
                          <X size={13} strokeWidth={1.5} />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className={styles.newChipBtn}
                        onClick={() => setIsCreatingPlaylist(true)}
                      >
                        <Plus size={13} strokeWidth={1.5} />
                        <span>New</span>
                      </button>
                    )}
                  </div>

                  {selectedCollection === 'all' ? (
                    <div className={styles.sourceFilter}>
                      {filterChips.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          className={`${styles.sourceBtn} ${
                            activeFilter === chip.id ? styles.sourceBtnActive : ''
                          }`}
                          onClick={() => onFilterChange(chip.id)}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={`${styles.summaryMeta} tabular`}>
                      {displayedTracks.length}{' '}
                      {displayedTracks.length === 1 ? 'track' : 'tracks'} · {totalDisplayedMin}m
                    </span>
                  )}
                </div>

                {/* Active Custom Playlist Context Banner (Cover, Play, Edit, Import Files, Delete) */}
                {isCustomPlaylistView && activePlaylist && (
                  <div className={styles.playlistBanner}>
                    <div className={styles.playlistBannerLead}>
                      <button
                        type="button"
                        className={styles.playlistBannerCoverBtn}
                        onClick={() => openPlaylistCoverPicker(activePlaylist.id)}
                        title="Change playlist thumbnail"
                        aria-label={`Change thumbnail for ${activePlaylist.name}`}
                      >
                        <PlaylistThumbnail
                          coverUrl={activePlaylist.coverUrl}
                          customCover={activePlaylist.customCover}
                          trackCoverUrls={displayedTracks.slice(0, 8).map((t) => t.coverUrl)}
                          className={styles.playlistBannerThumb}
                        />
                        <span className={styles.playlistBannerCoverOverlay} aria-hidden="true">
                          <Camera size={14} strokeWidth={1.75} />
                        </span>
                      </button>

                      {isRenamingPlaylist ? (
                        <form className={styles.renameForm} onSubmit={handleRenameSubmit}>
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.currentTarget.value)}
                            aria-label="Rename playlist"
                            className={styles.renameInput}
                            autoFocus
                          />
                          <button type="submit" className={styles.smallActionBtn} aria-label="Apply rename">
                            <Check size={13} strokeWidth={1.5} />
                            <span>Apply</span>
                          </button>
                          <button
                            type="button"
                            className={styles.smallGhostBtn}
                            onClick={() => setIsRenamingPlaylist(false)}
                            aria-label="Cancel rename"
                          >
                            <X size={13} strokeWidth={1.5} />
                          </button>
                        </form>
                      ) : (
                        <div className={styles.playlistBannerText}>
                          <span className={styles.playlistBannerTitle}>{activePlaylist.name}</span>
                          <span className={styles.playlistBannerDesc}>
                            {activePlaylist.description} · {displayedTracks.length}{' '}
                            {displayedTracks.length === 1 ? 'track' : 'tracks'}
                          </span>
                        </div>
                      )}
                    </div>

                    {!isRenamingPlaylist && (
                      <div className={styles.playlistBannerActions}>
                        <button
                          type="button"
                          className={styles.smallActionBtn}
                          disabled={displayedTracks.length === 0}
                          onClick={() => {
                            const first = displayedTracks[0];
                            if (first) onSelectTrack(first.id, activePlaylist.id);
                          }}
                        >
                          <Play size={13} strokeWidth={1.5} />
                          <span>Play</span>
                        </button>
                        <button
                          type="button"
                          className={styles.smallTextBtn}
                          onClick={() =>
                            setPlaylistEditor({ mode: 'edit', playlistId: activePlaylist.id })
                          }
                          title="Edit playlist name, description, and thumbnail"
                        >
                          <Pencil size={13} strokeWidth={1.5} />
                          <span>Edit</span>
                        </button>
                        {!isCompactMobile && (
                          <button
                            type="button"
                            className={styles.smallTextBtn}
                            onClick={() => openPlaylistCoverPicker(activePlaylist.id)}
                            title="Import custom playlist profile image"
                          >
                            <ImagePlus size={13} strokeWidth={1.5} />
                            <span>Cover</span>
                          </button>
                        )}
                        {activePlaylist.customCover && !isCompactMobile && (
                          <button
                            type="button"
                            className={styles.smallTextBtn}
                            onClick={() => onResetPlaylistCover(activePlaylist.id)}
                            title="Reset playlist cover to default"
                          >
                            <span>Reset</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.smallTextBtn}
                          onClick={() => onOpenFiles(activePlaylist.id)}
                          title={`Import audio files into "${activePlaylist.name}"`}
                        >
                          <FileAudio size={13} strokeWidth={1.5} />
                          <span>Add files</span>
                        </button>
                        {!isCompactMobile && (
                          <button
                            type="button"
                            className={styles.smallDangerBtn}
                            onClick={() => setPendingDeletePlaylistId(activePlaylist.id)}
                            aria-label={`Delete ${activePlaylist.name}`}
                            title="Delete playlist"
                          >
                            <Trash2 size={13} strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Numbered Swiss Track Table */}
                <div className={styles.tableWrap}>
                  <div
                    className={`${styles.tableHead} ${
                      canReorderTracks ? styles.tableHeadReorderable : ''
                    }`}
                  >
                    {canReorderTracks && <span aria-hidden="true" />}
                    <span className="tabular">#</span>
                    <span>Track</span>
                    <span className={styles.colAlbum}>Album</span>
                    <span className={styles.colRight}>Time</span>
                    <span aria-hidden="true" />
                  </div>

                  <div role="status" aria-live="polite" className="visually-hidden">
                    {trackReorder.announcement}
                  </div>

                  <div
                    ref={trackReorder.containerRef}
                    key={`${selectedCollection}-${sortBy}`}
                    className={styles.trackList}
                    data-reordering={trackReorder.isReordering ? 'true' : undefined}
                    role="list"
                  >
                    {displayedTracks.length === 0 ? (
                      <div className={styles.emptyState}>
                        <p>
                          {isCustomPlaylistView && activePlaylist
                            ? `No tracks in "${activePlaylist.name}" yet`
                            : 'No tracks in this view'}
                        </p>
                        <div className={styles.emptyActions}>
                          <button
                            type="button"
                            className={styles.emptyBtn}
                            onClick={() => onOpenFiles(selectedCollection)}
                          >
                            <FileAudio size={15} strokeWidth={1.5} />
                            <span>
                              {isCustomPlaylistView && activePlaylist
                                ? `Import files to ${activePlaylist.name}`
                                : 'Import audio files'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className={styles.emptySecondaryBtn}
                            onClick={() => onOpenFolder(selectedCollection)}
                          >
                            <FolderOpen size={15} strokeWidth={1.5} />
                            <span>Import folder</span>
                          </button>
                          <button
                            type="button"
                            className={styles.emptySecondaryBtn}
                            onClick={onScanDeviceMusic}
                          >
                            <RefreshCw size={15} strokeWidth={1.5} />
                            <span>Scan device</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      displayedTracks.map((track, idx) => {
                        const isActive = track.id === player.currentTrackId;
                        const isLiked = favoriteSet.has(track.id);
                        const isDragging = trackReorder.draggingKey === track.id;
                        const isKbGrabbed = trackReorder.keyboardGrabbedKey === track.id;
                        return (
                          <div
                            key={track.id}
                            ref={(el) => trackReorder.registerItem(track.id, el)}
                            role="listitem"
                            style={{ '--row-i': Math.min(idx, 7) } as React.CSSProperties}
                            data-dragging={isDragging ? 'true' : undefined}
                            data-kb-grabbed={isKbGrabbed ? 'true' : undefined}
                            className={`${styles.trackRow} ${
                              isActive ? styles.trackRowActive : ''
                            } ${canReorderTracks ? styles.trackRowReorderable : ''}`}
                          >
                            {canReorderTracks && (
                              <button
                                ref={(el) => trackReorder.registerHandle(track.id, el)}
                                type="button"
                                className={styles.dragHandle}
                                title="Drag to reorder (or Space + arrow keys)"
                                {...trackReorder.getHandleProps(idx, track.id, track.title)}
                              >
                                <GripVertical size={14} strokeWidth={1.5} />
                              </button>
                            )}
                            <button
                              type="button"
                              className={styles.rowMainBtn}
                              onClick={() => {
                                if (isActive) onTogglePlay();
                                else onSelectTrack(track.id, selectedCollection);
                              }}
                            >
                              <span className={`${styles.rowIndex} tabular`}>
                                {isActive ? (
                                  player.isPlaying ? (
                                    <span className={styles.eqBars} aria-label="Playing">
                                      <span />
                                      <span />
                                      <span />
                                    </span>
                                  ) : (
                                    <span className={styles.activeDot} aria-label="Paused track" />
                                  )
                                ) : (
                                  formatTrackIndex(idx)
                                )}
                              </span>
                              <div className={styles.rowTrackCell}>
                                <img
                                  src={track.coverUrl}
                                  alt=""
                                  className={styles.rowThumb}
                                  loading="lazy"
                                  decoding="async"
                                  draggable={false}
                                />
                                <div className={styles.rowText}>
                                  <span className={styles.rowTitle}>{track.title}</span>
                                  <span className={styles.rowArtist}>{track.artist}</span>
                                </div>
                              </div>
                              <span className={styles.rowAlbum}>{track.album}</span>
                            </button>

                            <span className={`${styles.rowTime} tabular`}>
                              {formatTime(track.duration)}
                            </span>

                            <div className={styles.rowActions}>
                              <button
                                type="button"
                                className={styles.rowIconBtn}
                                onClick={() => onEnqueueNext(track.id)}
                                aria-label={`Queue ${track.title} next`}
                                title="Play next"
                              >
                                <ListEnd size={14} strokeWidth={1.5} />
                              </button>

                              <button
                                type="button"
                                className={`${styles.rowIconBtn} ${
                                  isLiked ? styles.likedBtn : ''
                                }`}
                                onClick={() => onToggleFavorite(track.id)}
                                aria-label={
                                  isLiked
                                    ? `Remove ${track.title} from favorites`
                                    : `Save ${track.title} to favorites`
                                }
                              >
                                <Heart
                                  size={14}
                                  strokeWidth={1.5}
                                  fill={isLiked ? 'currentColor' : 'none'}
                                />
                              </button>

                              <AddToPlaylistMenu
                                trackId={track.id}
                                trackTitle={track.title}
                                playlists={playlists}
                                onAddTrack={onAddTrackToPlaylist}
                                onCreatePlaylist={onCreatePlaylist}
                                tone={theme}
                              />

                              {isCustomPlaylistView && activePlaylist ? (
                                <button
                                  type="button"
                                  className={styles.rowIconBtn}
                                  onClick={() =>
                                    onRemoveTrackFromPlaylist(activePlaylist.id, track.id)
                                  }
                                  aria-label={`Remove ${track.title} from ${activePlaylist.name}`}
                                  title="Remove from playlist"
                                >
                                  <X size={14} strokeWidth={1.5} />
                                </button>
                              ) : confirmDeleteTrackId === track.id ? (
                                <button
                                  type="button"
                                  className={styles.rowDeleteConfirmBtn}
                                  onClick={() => {
                                    setConfirmDeleteTrackId(null);
                                    onDeleteTrack(track.id);
                                  }}
                                  aria-label={`Confirm delete ${track.title} from VOX`}
                                >
                                  Delete?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={styles.rowDeleteBtn}
                                  onClick={() => setConfirmDeleteTrackId(track.id)}
                                  aria-label={`Delete ${track.title} from VOX`}
                                  title="Delete song from VOX & local vault"
                                >
                                  <Trash2 size={13} strokeWidth={1.5} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'playlists' && (
              <div className={styles.playlistsPane}>
                <div className={styles.playlistsHeader}>
                  <span className={`${styles.playlistsHeading} tabular`}>
                    PLAYLISTS ({playlists.length + 2})
                  </span>
                  <button
                    type="button"
                    className={styles.newPlaylistBtn}
                    onClick={() => setPlaylistEditor({ mode: 'create', playlistId: null })}
                  >
                    <Plus size={14} strokeWidth={2} />
                    <span>New</span>
                  </button>
                </div>

                <div className={styles.playlistGrid}>
                  <article className={styles.playlistCard}>
                    <PlaylistThumbnail
                      trackCoverUrls={allTrackCovers}
                      systemKind="all"
                      className={styles.playlistCardThumb}
                    />
                    <div className={styles.playlistCardInfo}>
                      <button
                        type="button"
                        className={styles.playlistCardOpen}
                        onClick={() => {
                          onSelectCollection('all');
                          switchTab('tracks');
                        }}
                      >
                        <span className={styles.playlistCardName}>All tracks</span>
                      </button>
                      <span className={`${styles.playlistCardCount} tabular`}>
                        {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
                      </span>
                    </div>
                    {tracks.length > 0 && (
                      <button
                        type="button"
                        className={styles.cardQuickPlay}
                        onClick={() => {
                          const first = tracks[0];
                          if (first) onSelectTrack(first.id, 'all');
                        }}
                        aria-label="Play all tracks"
                        title="Play all tracks"
                      >
                        <Play size={14} strokeWidth={1.7} />
                      </button>
                    )}
                  </article>

                  <article className={styles.playlistCard}>
                    <PlaylistThumbnail
                      trackCoverUrls={likedTrackCovers}
                      systemKind="liked"
                      className={styles.playlistCardThumb}
                    />
                    <div className={styles.playlistCardInfo}>
                      <button
                        type="button"
                        className={styles.playlistCardOpen}
                        onClick={() => {
                          onSelectCollection('liked');
                          switchTab('tracks');
                        }}
                      >
                        <span className={styles.playlistCardName}>Liked</span>
                      </button>
                      <span className={`${styles.playlistCardCount} tabular`}>
                        {favoriteIds.length} {favoriteIds.length === 1 ? 'track' : 'tracks'}
                      </span>
                    </div>
                    {likedTracks.length > 0 && (
                      <button
                        type="button"
                        className={styles.cardQuickPlay}
                        onClick={() => {
                          const first = likedTracks[0];
                          if (first) onSelectTrack(first.id, 'liked');
                        }}
                        aria-label="Play Liked songs"
                        title="Play Liked songs"
                      >
                        <Play size={14} strokeWidth={1.7} />
                      </button>
                    )}
                  </article>

                  {playlists.map((pl) => {
                    const plTracks = onGetPlaylistTracks(pl.id);
                    const plTrackCovers = plTracks.slice(0, 8).map((t) => t.coverUrl);
                    return (
                      <article key={pl.id} className={styles.playlistCard}>
                        <PlaylistThumbnail
                          coverUrl={pl.coverUrl}
                          customCover={pl.customCover}
                          trackCoverUrls={plTrackCovers}
                          systemKind={pl.id === 'local-vault' ? 'local' : undefined}
                          className={styles.playlistCardThumb}
                        />

                        <div className={styles.playlistCardInfo}>
                          <button
                            type="button"
                            className={styles.playlistCardOpen}
                            onClick={() => {
                              onSelectCollection(pl.id);
                              switchTab('tracks');
                            }}
                          >
                            <span className={styles.playlistCardName}>{pl.name}</span>
                          </button>
                          <span className={`${styles.playlistCardCount} tabular`}>
                            {plTracks.length} {plTracks.length === 1 ? 'track' : 'tracks'}
                          </span>
                        </div>

                        {!pl.isSystem && (
                          <button
                            type="button"
                            className={styles.cardCoverEditBtn}
                            onClick={() =>
                              setPlaylistEditor({ mode: 'edit', playlistId: pl.id })
                            }
                            aria-label={`Edit ${pl.name}`}
                            title={`Edit ${pl.name} (thumbnail, name, description)`}
                          >
                            <Pencil size={13} strokeWidth={1.7} />
                          </button>
                        )}

                        {plTracks.length > 0 && (
                          <button
                            type="button"
                            className={styles.cardQuickPlay}
                            onClick={() => {
                              const first = plTracks[0];
                              if (first) onSelectTrack(first.id, pl.id);
                            }}
                            aria-label={`Play ${pl.name}`}
                            title={`Play ${pl.name}`}
                          >
                            <Play size={14} strokeWidth={1.7} />
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'queue' && (
              <div className={styles.queuePane}>
                {currentTrack && (
                  <div className={styles.queueSection}>
                    <span className={styles.queueSectionTitle}>Now playing</span>
                    <div className={styles.queueNowRow}>
                      <img
                        src={currentTrack.coverUrl}
                        alt=""
                        className={styles.rowThumb}
                        draggable={false}
                      />
                      <div className={styles.rowText}>
                        <span className={styles.queueNowTitle}>{currentTrack.title}</span>
                        <span className={styles.rowArtist}>
                          {currentTrack.artist} · {currentTrack.album}
                        </span>
                      </div>
                      <span className={`${styles.rowTime} tabular`}>
                        {formatTime(currentTrack.duration)}
                      </span>
                    </div>
                  </div>
                )}

                <div className={styles.queueSection}>
                  <div className={styles.queueSectionHead}>
                    <span className={styles.queueSectionTitle}>
                      Up next ({queuedTracks.length})
                    </span>
                    {queuedTracks.length > 0 && (
                      <button
                        type="button"
                        className={styles.clearQueueBtn}
                        onClick={onClearQueue}
                      >
                        Clear queue
                      </button>
                    )}
                  </div>

                  {queuedTracks.length === 0 ? (
                    <div className={styles.queueEmpty}>
                      Click the play-next icon on any track in Index to line it up here
                    </div>
                  ) : (
                    <>
                      <div role="status" aria-live="polite" className="visually-hidden">
                        {queueReorder.announcement}
                      </div>
                      <div
                        ref={queueReorder.containerRef}
                        className={styles.queueList}
                        data-reordering={queueReorder.isReordering ? 'true' : undefined}
                        role="list"
                      >
                        {queuedTracks.map((track, idx) => {
                          const rowKey = queuedTrackKeys[idx] ?? `${track.id}::${idx}`;
                          const isDragging = queueReorder.draggingKey === rowKey;
                          const isKbGrabbed = queueReorder.keyboardGrabbedKey === rowKey;
                          return (
                            <div
                              key={rowKey}
                              ref={(el) => queueReorder.registerItem(rowKey, el)}
                              role="listitem"
                              data-dragging={isDragging ? 'true' : undefined}
                              data-kb-grabbed={isKbGrabbed ? 'true' : undefined}
                              className={styles.queueRow}
                            >
                              {canReorderQueue && (
                                <button
                                  ref={(el) => queueReorder.registerHandle(rowKey, el)}
                                  type="button"
                                  className={styles.dragHandle}
                                  title="Drag to reorder (or Space + arrow keys)"
                                  {...queueReorder.getHandleProps(idx, rowKey, track.title)}
                                >
                                  <GripVertical size={14} strokeWidth={1.5} />
                                </button>
                              )}
                              <button
                                type="button"
                                className={styles.queueRowMain}
                                onClick={() => onPlayQueuedTrack(idx)}
                              >
                                <span className={`${styles.rowIndex} tabular`}>
                                  {formatTrackIndex(idx)}
                                </span>
                                <img
                                  src={track.coverUrl}
                                  alt=""
                                  className={styles.rowThumb}
                                  draggable={false}
                                />
                                <div className={styles.rowText}>
                                  <span className={styles.rowTitle}>{track.title}</span>
                                  <span className={styles.rowArtist}>{track.artist}</span>
                                </div>
                              </button>

                              <div className={styles.queueRowControls}>
                                <button
                                  type="button"
                                  className={styles.rowIconBtn}
                                  disabled={idx === 0}
                                  onClick={() => onMoveQueueItem(idx, idx - 1)}
                                  aria-label={`Move ${track.title} up`}
                                >
                                  <ChevronUp size={14} strokeWidth={1.5} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.rowIconBtn}
                                  disabled={idx === queuedTracks.length - 1}
                                  onClick={() => onMoveQueueItem(idx, idx + 1)}
                                  aria-label={`Move ${track.title} down`}
                                >
                                  <ChevronDown size={14} strokeWidth={1.5} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.rowIconBtn}
                                  onClick={() => onRemoveFromQueue(idx)}
                                  aria-label={`Remove ${track.title} from queue`}
                                >
                                  <X size={14} strokeWidth={1.5} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <div className={styles.queueSection}>
                  <div className={styles.queueSectionHead}>
                    <span className={styles.queueSectionTitle}>
                      {player.shuffle
                        ? `Next in shuffle · ${playbackContextName}`
                        : `Next in ${playbackContextName}`}
                    </span>
                    {player.shuffle && upcomingTracks.length > 1 && (
                      <button
                        type="button"
                        className={styles.reshuffleBtn}
                        onClick={onReshuffleUpcoming}
                        title="Generate a fresh balanced shuffle order"
                      >
                        <Shuffle size={12} strokeWidth={1.6} />
                        <span>Reshuffle</span>
                      </button>
                    )}
                  </div>
                  <div className={styles.queueList}>
                    {upcomingTracks.length === 0 ? (
                      <div className={styles.queueEmpty}>
                        End of {player.shuffle ? 'shuffle cycle' : playbackContextName}
                      </div>
                    ) : (
                      upcomingTracks.map((track) => (
                        <button
                          key={`lib-${track.id}`}
                          type="button"
                          className={styles.queueLibRow}
                          onClick={() => onSelectUpcomingTrack(track.id)}
                        >
                          <img
                            src={track.coverUrl}
                            alt=""
                            className={styles.rowThumb}
                            draggable={false}
                          />
                          <div className={styles.rowText}>
                            <span className={styles.rowTitle}>{track.title}</span>
                            <span className={styles.rowArtist}>{track.artist}</span>
                          </div>
                          <span className={`${styles.rowTime} tabular`}>
                            {formatTime(track.duration)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'lyrics' && (
              <div className={styles.lyricsPane}>
                <LyricsStream
                  lyrics={lyrics}
                  track={currentTrack}
                  currentTime={player.currentTime}
                  isPlaying={player.isPlaying}
                  onSeekToLine={onSeek}
                  onSearchLyrics={onSearchLyrics}
                  onApplyLyricsCandidate={onApplyLyricsCandidate}
                  mode="standard"
                />
              </div>
            )}
              </div>
              {isCrimsonBloom && paneDrip && (
                <Suspense fallback={null}>
                  <BloodDripOverlay
                    trigger={paneDrip}
                    variant="pane"
                    onDone={handlePaneDripDone}
                  />
                </Suspense>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Mobile Persistent Mini-Player Dock & Bottom Navigation */}
      {isCompactMobile && !focusMode && (
        <div className={styles.mobileChrome}>
          {currentTrack && (
            <div className={styles.miniPlayer}>
              <div
                className={styles.miniProgressTrack}
                aria-hidden="true"
              >
                <div
                  className={styles.miniProgressFill}
                  style={{ width: `${Math.max(0, Math.min(100, progressRatio * 100))}%` }}
                />
              </div>
              <button
                type="button"
                className={styles.miniOpenBtn}
                onClick={() => toggleFocusMode(true)}
                aria-label={`Open full player for ${currentTrack.title}`}
              >
                <img
                  src={currentTrack.coverUrl}
                  alt=""
                  className={styles.miniCover}
                  draggable={false}
                />
                <div className={styles.miniMeta}>
                  <span className={styles.miniTitle}>{currentTrack.title}</span>
                  <span className={styles.miniArtist}>{currentTrack.artist}</span>
                </div>
              </button>
              <div className={styles.miniActions}>
                <button
                  type="button"
                  className={styles.miniPlayBtn}
                  onClick={onTogglePlay}
                  aria-label={player.isPlaying ? 'Pause' : 'Play'}
                >
                  {player.isPlaying ? (
                    <Pause size={17} strokeWidth={1.7} />
                  ) : (
                    <Play size={17} strokeWidth={1.7} />
                  )}
                </button>
                <button
                  type="button"
                  className={styles.miniNextBtn}
                  onClick={onNext}
                  aria-label="Next track"
                >
                  <SkipForward size={17} strokeWidth={1.6} />
                </button>
              </div>
            </div>
          )}

          <nav className={styles.mobileBottomNav} aria-label="Mobile navigation">
            {(
              [
                { id: 'tracks', label: 'Index', icon: <Disc3 size={18} strokeWidth={1.5} /> },
                { id: 'playlists', label: 'Playlists', icon: <ListMusic size={18} strokeWidth={1.5} /> },
                {
                  id: 'queue',
                  label: queuedTracks.length > 0 ? `Queue (${queuedTracks.length})` : 'Queue',
                  icon: <ListEnd size={18} strokeWidth={1.5} />,
                },
                { id: 'lyrics', label: 'Lyrics', icon: <Mic2 size={18} strokeWidth={1.5} /> },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`${styles.mobileNavBtn} ${
                  activeTab === tab.id ? styles.mobileNavBtnActive : ''
                }`}
                onClick={() => switchTab(tab.id)}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>
        </div>
      )}

      {/* Full-Workspace Blood Drip Transition for Focus Mode (Crimson Bloom ONLY) */}
      {isCrimsonBloom && focusDrip && (
        <Suspense fallback={null}>
          <BloodDripOverlay
            trigger={focusDrip}
            variant="focus"
            onDone={handleFocusDripDone}
          />
        </Suspense>
      )}

      {/* Mobile & Focus Mode Equalizer Overlay Sheet */}
      {eqOpen && (isCompactMobile || focusMode) && (
        <div
          className={styles.eqModalBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEqOpen(false);
          }}
        >
          <div className={styles.eqModalCard}>
            <Suspense fallback={null}>
              <AudioControlsPopover
                eq={player.eq}
                playbackRate={player.playbackRate}
                sleepTimerEndsAt={player.sleepTimerEndsAt}
                theme={theme}
                onSetEqBand={onSetEqBand}
                onApplyEqPreset={onApplyEqPreset}
                onSetPlaybackRate={onSetPlaybackRate}
                onSetSleepTimer={onSetSleepTimer}
                onClose={() => setEqOpen(false)}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Native Accessible Playlist Delete Confirmation Modal */}
      {pendingDeletePlaylist && (
        <Suspense fallback={null}>
          <ConfirmPlaylistDeleteDialog
            playlist={pendingDeletePlaylist}
            trackCount={pendingDeleteTrackCount}
            theme={theme}
            onConfirm={handleDeleteFromEditor}
            onClose={() => setPendingDeletePlaylistId(null)}
          />
        </Suspense>
      )}

      {/* Native Accessible Playlist Create / Edit Dialog (Thumbnail, Name, Description, Delete) */}
      {playlistEditor && (
        <Suspense fallback={null}>
          <PlaylistEditDialog
            open={true}
            mode={playlistEditor.mode}
            playlist={editingPlaylist}
            playlistTracks={editingPlaylistTracks}
            libraryTracks={tracks}
            theme={theme}
            onSave={handleSavePlaylistEditor}
            onDelete={handleDeleteFromEditor}
            onClose={() => setPlaylistEditor(null)}
          />
        </Suspense>
      )}

      {/* Hidden image picker for custom playlist profile covers */}
      <input
        ref={playlistCoverInputRef}
        type="file"
        accept="image/*"
        className={styles.hiddenFileInput}
        onChange={handlePlaylistCoverFileChange}
        tabIndex={-1}
      />

      {/* Non-blocking Live-Preview Settings Drawer */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDrawer
            open={settingsOpen}
            theme={theme}
            visuals={visuals}
            introPrefs={introPrefs}
            offlineSavedPlaylistCount={offlineSavedPlaylistCount}
            offlineSavedLocalCount={offlineSavedLocalCount}
            onChangeTheme={onChangeTheme}
            onChangeAudioVisualizer={onChangeAudioVisualizer}
            onChangeMediaVisualizer={onChangeMediaVisualizer}
            onChangeIntroPrefs={onChangeIntroPrefs}
            onReplayIntro={onReplayIntro}
            onScanDeviceMusic={onScanDeviceMusic}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}

      {/* Unified Native Accessible Import Dialog (Local Files/Folders + Online Spotify/YT Music) */}
      {importUrlOpen && (
        <Suspense fallback={null}>
          <ImportUrlDialog
            open={importUrlOpen}
            theme={theme}
            selectedCollection={selectedCollection}
            downloadState={downloadState}
            playlists={playlists}
            onOpenFiles={onOpenFiles}
            onOpenFolder={onOpenFolder}
            onScanDeviceMusic={onScanDeviceMusic}
            onUpdateDownloadPrefs={onUpdateDownloadPrefs}
            onRefreshTools={onRefreshDownloadTools}
            onInstallTools={onInstallDownloadTools}
            onResolveUrl={onResolveDownloadUrl}
            onResolveCsvFile={onResolveExportifyCsv}
            onToggleTrackSelection={onToggleDownloadTrackSelection}
            onSetAllTracksSelected={onSetAllDownloadTracksSelected}
            onClearResolved={onClearResolvedDownload}
            onStartDownload={onStartPlaylistDownload}
            onRetryFailed={onRetryFailedDownloads}
            onCancelJob={onCancelDownloadJob}
            onClearFinishedJob={onClearFinishedDownloadJob}
            onOpenPlaylist={(playlistId) => {
              onSelectCollection(playlistId);
              switchTab('tracks');
            }}
            onPlayTrack={(trackId, playlistId) => onSelectTrack(trackId, playlistId)}
            onClose={() => setImportUrlOpen(false)}
          />
        </Suspense>
      )}

      {/* Native Accessible Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsDialog
            open={shortcutsOpen}
            theme={theme}
            onClose={() => setShortcutsOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};
