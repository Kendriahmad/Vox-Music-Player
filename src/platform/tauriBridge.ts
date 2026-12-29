import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { AudioFormat } from '../types/player';

export interface IngestedFileEntry {
  readonly file: File;
  readonly folderHint: string | null;
}

export interface DropExtractionResult {
  readonly entries: readonly IngestedFileEntry[];
  readonly skippedCount: number;
}

export interface NativeScannedTrack {
  readonly id: string;
  readonly filePath: string;
  readonly fingerprint: string;
  readonly originalFilename: string;
  readonly folderHint: string | null;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly duration: number;
  readonly format: AudioFormat;
  readonly specLabel: string;
  readonly coverFilename: string | null;
  readonly hasEmbeddedCover: boolean;
  readonly trackNumber: number | null;
  readonly fileSize: number;
  readonly waveformPeaks: readonly number[];
  readonly importedAt: number;
}

export interface NativeScanResult {
  readonly tracks: readonly NativeScannedTrack[];
  readonly skippedCount: number;
}

export interface NativeTrackRecord {
  readonly id: string;
  readonly filePath: string;
  readonly fingerprint: string;
  readonly originalFilename: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly duration: number;
  readonly format: AudioFormat;
  readonly specLabel: string;
  readonly coverFilename: string | null;
  readonly coverDataUrl: string | null;
  readonly hasEmbeddedCover: boolean;
  readonly trackNumber: number | null;
  readonly fileSize: number;
  readonly waveformPeaks: readonly number[];
  readonly importedAt: number;
}

export interface NativePlaylistRecord {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly trackIds: readonly string[];
  readonly customCoverUrl: string | null;
}

export interface NativeLibrarySnapshot {
  readonly tracks: readonly NativeTrackRecord[];
  readonly playlists: readonly NativePlaylistRecord[];
  readonly favoriteIds: readonly string[];
  readonly updatedAt: number;
}

export interface AppDiagnostics {
  readonly version: string;
  readonly dataDir: string;
  readonly registeredAudioCount: number;
  readonly platform: string;
}

export type TrayAction = 'toggle-play' | 'next' | 'prev';
export type PlatformKind = 'desktop' | 'android' | 'ios' | 'web';

export type DownloadSourceKind = 'you-tube-music' | 'you-tube' | 'spotify' | 'exportify-csv';
export type DownloadAudioFormat = 'mp3' | 'm4a' | 'flac';

export interface ToolBinaryInfo {
  readonly available: boolean;
  readonly path: string | null;
  readonly version: string | null;
  readonly source: 'managed' | 'system' | 'missing' | string;
}

export interface DownloaderToolsStatus {
  readonly ytdlp: ToolBinaryInfo;
  readonly ffmpeg: ToolBinaryInfo;
  readonly jsRuntime: ToolBinaryInfo;
  readonly jsRuntimeKind: string | null;
  readonly ready: boolean;
  readonly binDir: string;
  readonly defaultOutputDir: string;
}

export interface ResolvedTrack {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationSec: number;
  readonly coverUrl: string | null;
  readonly sourceUrl: string | null;
  readonly trackNumber: number | null;
}

export interface ResolvedPlaylist {
  readonly sourceKind: DownloadSourceKind;
  readonly sourceUrl: string;
  readonly title: string;
  readonly description: string;
  readonly coverUrl: string | null;
  readonly truncatedNote: string | null;
  readonly tracks: readonly ResolvedTrack[];
}

export interface DownloadJobRequest {
  readonly jobId: string;
  readonly playlistName: string;
  readonly sourceKind: DownloadSourceKind;
  readonly format: DownloadAudioFormat;
  readonly outputDir: string | null;
  readonly concurrency: number;
  readonly tracks: readonly ResolvedTrack[];
}

export type DownloadTrackPhase =
  | 'queued'
  | 'matching'
  | 'downloading'
  | 'tagging'
  | 'importing'
  | 'done'
  | 'skipped'
  | 'failed'
  | 'cancelled';

export type DownloadEvent =
  | {
      readonly kind: 'toolInstallProgress';
      readonly tool: string;
      readonly stage: string;
      readonly percent: number;
      readonly message: string;
    }
  | {
      readonly kind: 'jobStarted';
      readonly jobId: string;
      readonly total: number;
      readonly outputDir: string;
    }
  | {
      readonly kind: 'trackStatus';
      readonly jobId: string;
      readonly trackId: string;
      readonly phase: DownloadTrackPhase;
      readonly percent: number;
      readonly message: string | null;
    }
  | {
      readonly kind: 'trackImported';
      readonly jobId: string;
      readonly trackId: string;
      readonly skippedExisting: boolean;
      readonly scannedTrack: NativeScannedTrack;
    }
  | {
      readonly kind: 'jobFinished';
      readonly jobId: string;
      readonly completed: number;
      readonly skipped: number;
      readonly failed: number;
      readonly cancelled: boolean;
      readonly outputDir: string;
    };

const SUPPORTED_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.m4a', '.ogg']);
const SUPPORTED_DIALOG_EXTS = ['mp3', 'flac', 'wav', 'm4a', 'ogg'];

export function isSupportedAudioFilename(filename: string): boolean {
  const dotIdx = filename.lastIndexOf('.');
  if (dotIdx < 0) {
    return false;
  }
  const ext = filename.slice(dotIdx).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

interface TauriInternalsShape {
  readonly invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  readonly convertFileSrc?: (filePath: string, protocol?: string) => string;
}

function getTauriInternals(): TauriInternalsShape | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const winRecord = window as unknown as Record<string, unknown>;
  const internals = winRecord.__TAURI_INTERNALS__;
  if (typeof internals === 'object' && internals !== null) {
    return internals as TauriInternalsShape;
  }
  return null;
}

export function isTauriRuntime(): boolean {
  return getTauriInternals() !== null;
}

export function getPlatformKind(): PlatformKind {
  if (!isTauriRuntime()) return 'web';
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (
    ua.includes('iphone') ||
    ua.includes('ipad') ||
    ua.includes('ipod') ||
    (ua.includes('macintosh') && navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  return 'desktop';
}

export function isMobileRuntime(): boolean {
  const kind = getPlatformKind();
  return kind === 'android' || kind === 'ios';
}

export function isAndroidRuntime(): boolean {
  return getPlatformKind() === 'android';
}

export function isIosRuntime(): boolean {
  return getPlatformKind() === 'ios';
}

export function isDesktopTauriRuntime(): boolean {
  return isTauriRuntime() && !isMobileRuntime();
}

function usesHttpCustomScheme(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = navigator.userAgent.toLowerCase();
  // Tauri v2 maps custom URI schemes to http://<scheme>.localhost on BOTH Windows and Android
  return ua.includes('windows') || ua.includes('android');
}

function voxMediaOrigin(): string {
  return usesHttpCustomScheme() ? 'http://voxmedia.localhost' : 'voxmedia://localhost';
}

export function buildVoxMediaAudioUrl(trackId: string): string {
  return `${voxMediaOrigin()}/audio/${encodeURIComponent(trackId)}`;
}

export function buildVoxMediaCoverUrl(coverFilename: string): string {
  return `${voxMediaOrigin()}/cover/${encodeURIComponent(coverFilename)}`;
}

export function convertLocalPathIfTauri(pathOrUrl: string): string {
  const internals = getTauriInternals();
  if (internals?.convertFileSrc) {
    return internals.convertFileSrc(pathOrUrl);
  }
  return pathOrUrl;
}

export async function openNativeAudioFileDialog(): Promise<readonly string[] | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openDialog({
    multiple: true,
    directory: false,
    filters: [
      {
        name: 'Audio files',
        extensions: SUPPORTED_DIALOG_EXTS,
      },
    ],
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected : [selected];
}

export async function openNativeAudioFolderDialog(): Promise<readonly string[] | null> {
  if (!isTauriRuntime()) return null;
  const selected = await openDialog({
    multiple: true,
    directory: true,
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected : [selected];
}

export async function checkDownloaderTools(): Promise<DownloaderToolsStatus | null> {
  if (!isDesktopTauriRuntime()) return null;
  return invoke<DownloaderToolsStatus>('check_downloader_tools');
}

export async function installDownloaderTools(
  forceUpdateYtdlp = false
): Promise<DownloaderToolsStatus> {
  return invoke<DownloaderToolsStatus>('install_downloader_tools', {
    forceUpdateYtdlp,
  });
}

export async function resolvePlaylistUrl(url: string): Promise<ResolvedPlaylist> {
  return invoke<ResolvedPlaylist>('resolve_playlist_url', { url });
}

export async function parseExportifyCsvText(
  csvText: string,
  playlistName: string
): Promise<ResolvedPlaylist> {
  return invoke<ResolvedPlaylist>('parse_exportify_csv_text', {
    csvText,
    playlistName,
  });
}

export async function startPlaylistDownload(request: DownloadJobRequest): Promise<string> {
  return invoke<string>('start_playlist_download', { request });
}

export async function cancelDownloadJob(jobId: string): Promise<boolean> {
  if (!isDesktopTauriRuntime()) return false;
  return invoke<boolean>('cancel_download_job', { jobId });
}

export async function subscribeDownloadEvents(
  onEvent: (event: DownloadEvent) => void
): Promise<UnlistenFn | null> {
  if (!isDesktopTauriRuntime()) return null;
  return listen<DownloadEvent>('vox://download-event', (event) => {
    if (event.payload && typeof event.payload === 'object') {
      onEvent(event.payload);
    }
  });
}

export async function scanNativeAudioPaths(paths: readonly string[]): Promise<NativeScanResult> {
  return invoke<NativeScanResult>('scan_audio_paths', { paths: [...paths] });
}

export async function scanDeviceMusicLibrary(): Promise<NativeScanResult> {
  return invoke<NativeScanResult>('scan_device_music');
}

export async function loadNativeLibrary(): Promise<NativeLibrarySnapshot | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NativeLibrarySnapshot>('load_native_library');
}

export async function saveNativeLibrary(snapshot: NativeLibrarySnapshot): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invoke<void>('save_native_library', { snapshot });
    return true;
  } catch {
    return false;
  }
}

export async function removeNativeTrack(trackId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>('remove_native_track', { trackId });
  } catch {
    // Non-fatal unregister failure
  }
}

export async function takeStartupPaths(): Promise<readonly string[]> {
  if (!isTauriRuntime() || isMobileRuntime()) return [];
  try {
    return await invoke<string[]>('take_startup_paths');
  } catch {
    return [];
  }
}

export async function getAppDiagnostics(): Promise<AppDiagnostics | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<AppDiagnostics>('get_app_diagnostics');
  } catch {
    return null;
  }
}

export async function minimizeAppWindow(): Promise<boolean> {
  if (isTauriRuntime() && !isMobileRuntime()) {
    await getCurrentWindow().minimize();
    return true;
  }
  return false;
}

export async function toggleMaximizeAppWindow(): Promise<boolean> {
  if (isTauriRuntime() && !isMobileRuntime()) {
    await getCurrentWindow().toggleMaximize();
    return true;
  }
  if (typeof document !== 'undefined' && !isMobileRuntime()) {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => undefined);
    } else {
      await document.exitFullscreen().catch(() => undefined);
    }
    return true;
  }
  return false;
}

export async function closeAppWindow(): Promise<boolean> {
  if (isTauriRuntime() && !isMobileRuntime()) {
    await getCurrentWindow().close();
    return true;
  }
  return false;
}

export async function isAppWindowMaximized(): Promise<boolean> {
  if (!isTauriRuntime() || isMobileRuntime()) return false;
  try {
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function subscribeWindowMaximized(
  onChange: (isMaximized: boolean) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime() || isMobileRuntime()) return null;
  const win = getCurrentWindow();
  return win.onResized(() => {
    void win
      .isMaximized()
      .then((max) => onChange(max))
      .catch(() => undefined);
  });
}

export async function setAppWindowTitle(title: string): Promise<void> {
  if (typeof document !== 'undefined') {
    document.title = title;
  }
  if (!isTauriRuntime() || isMobileRuntime()) return;
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    // Ignore title sync failure
  }
}

export interface NativeDragDropCallbacks {
  readonly onEnter: () => void;
  readonly onLeave: () => void;
  readonly onDrop: (paths: readonly string[]) => void;
}

export async function subscribeNativeDragDrop(
  callbacks: NativeDragDropCallbacks
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime() || isMobileRuntime()) return null;
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === 'enter' || payload.type === 'over') {
      callbacks.onEnter();
    } else if (payload.type === 'leave') {
      callbacks.onLeave();
    } else if (payload.type === 'drop') {
      callbacks.onLeave();
      if (payload.paths.length > 0) {
        callbacks.onDrop(payload.paths);
      }
    }
  });
}

export async function subscribeTrayAction(
  onAction: (action: TrayAction) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime() || isMobileRuntime()) return null;
  return listen<string>('vox://tray-action', (event) => {
    const val = event.payload;
    if (val === 'toggle-play' || val === 'next' || val === 'prev') {
      onAction(val);
    }
  });
}

export async function subscribeSingleInstancePaths(
  onPaths: (paths: readonly string[]) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime() || isMobileRuntime()) return null;
  return listen<string[]>('vox://open-paths', (event) => {
    if (Array.isArray(event.payload) && event.payload.length > 0) {
      onPaths(event.payload);
    }
  });
}

function readFileFromFileEntry(entry: FileSystemFileEntry): Promise<File | null> {
  return new Promise((resolve) => {
    entry.file(
      (file) => resolve(file),
      () => resolve(null)
    );
  });
}

async function readAllDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const all: FileSystemEntry[] = [];
  // Chromium returns at most 100 entries per readEntries() call; loop until empty
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) => {
      reader.readEntries(
        (entries) => resolve(entries),
        () => resolve([])
      );
    });
    if (batch.length === 0) {
      break;
    }
    all.push(...batch);
  }
  return all;
}

async function traverseEntry(
  entry: FileSystemEntry,
  parentFolder: string | null,
  accepted: IngestedFileEntry[],
  counters: { skipped: number }
): Promise<void> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    if (entry.name.startsWith('.')) {
      return;
    }
    if (!isSupportedAudioFilename(entry.name)) {
      counters.skipped += 1;
      return;
    }
    const file = await readFileFromFileEntry(fileEntry);
    if (file) {
      accepted.push({ file, folderHint: parentFolder });
    } else {
      counters.skipped += 1;
    }
    return;
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const children = await readAllDirectoryEntries(reader);
    children.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const child of children) {
      await traverseEntry(child, dirEntry.name, accepted, counters);
    }
  }
}

/**
 * Extracts supported audio files recursively from a DataTransfer drop
 * (supporting both multi-file drops and nested folder hierarchies).
 */
export async function extractAudioFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<DropExtractionResult> {
  const accepted: IngestedFileEntry[] = [];
  const counters = { skipped: 0 };

  const rawEntries: FileSystemEntry[] = [];
  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item && item.kind === 'file') {
        const entry = item.webkitGetAsEntry?.() ?? null;
        if (entry) {
          rawEntries.push(entry);
        }
      }
    }
  }

  if (rawEntries.length > 0) {
    for (const entry of rawEntries) {
      await traverseEntry(entry, null, accepted, counters);
    }
    return { entries: accepted, skippedCount: counters.skipped };
  }

  // Fallback to flat FileList
  for (let i = 0; i < dataTransfer.files.length; i++) {
    const file = dataTransfer.files[i];
    if (!file || file.name.startsWith('.')) {
      continue;
    }
    if (isSupportedAudioFilename(file.name)) {
      accepted.push({ file, folderHint: null });
    } else {
      counters.skipped += 1;
    }
  }

  return { entries: accepted, skippedCount: counters.skipped };
}

export function extractAudioFilesFromFileList(fileList: FileList): DropExtractionResult {
  const accepted: IngestedFileEntry[] = [];
  let skippedCount = 0;

  const files: File[] = [];
  for (let i = 0; i < fileList.length; i++) {
    const f = fileList[i];
    if (f) {
      files.push(f);
    }
  }

  files.sort((a, b) => {
    const pathA = a.webkitRelativePath || a.name;
    const pathB = b.webkitRelativePath || b.name;
    return pathA.localeCompare(pathB, undefined, { numeric: true });
  });

  for (const file of files) {
    if (file.name.startsWith('.')) {
      continue;
    }
    if (!isSupportedAudioFilename(file.name)) {
      skippedCount += 1;
      continue;
    }
    let folderHint: string | null = null;
    if (file.webkitRelativePath) {
      const segments = file.webkitRelativePath.split('/').filter(Boolean);
      if (segments.length >= 2) {
        folderHint = segments[segments.length - 2] ?? null;
      }
    }
    accepted.push({ file, folderHint });
  }

  return { entries: accepted, skippedCount };
}
