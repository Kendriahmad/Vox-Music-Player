export interface IngestedFileEntry {
  readonly file: File;
  readonly folderHint: string | null;
}

export interface DropExtractionResult {
  readonly entries: readonly IngestedFileEntry[];
  readonly skippedCount: number;
}

const SUPPORTED_EXTENSIONS = new Set(['.mp3', '.wav', '.flac']);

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

export function convertLocalPathIfTauri(pathOrUrl: string): string {
  const internals = getTauriInternals();
  if (internals?.convertFileSrc) {
    return internals.convertFileSrc(pathOrUrl);
  }
  return pathOrUrl;
}

export async function minimizeAppWindow(): Promise<boolean> {
  const internals = getTauriInternals();
  if (internals?.invoke) {
    await internals.invoke('plugin:window|minimize', { label: 'main' });
    return true;
  }
  return false;
}

export async function toggleMaximizeAppWindow(): Promise<boolean> {
  const internals = getTauriInternals();
  if (internals?.invoke) {
    await internals.invoke('plugin:window|toggle_maximize', { label: 'main' });
    return true;
  }
  if (typeof document !== 'undefined') {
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
  const internals = getTauriInternals();
  if (internals?.invoke) {
    await internals.invoke('plugin:window|close', { label: 'main' });
    return true;
  }
  return false;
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
 * Extracts .mp3, .wav, and .flac files recursively from a DataTransfer drop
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
