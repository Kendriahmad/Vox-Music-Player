import type {
  LyricLine,
  LyricsSearchCandidate,
  LyricsState,
  LyricsStatus,
  Track,
} from '../types/player';
import { offlineCacheDb } from './OfflineCacheDb';

interface LrcLibRecord {
  readonly id?: number;
  readonly trackName?: string;
  readonly artistName?: string;
  readonly albumName?: string;
  readonly duration?: number;
  readonly instrumental?: boolean;
  readonly plainLyrics?: string | null;
  readonly syncedLyrics?: string | null;
}

interface CachedLyricsEntry {
  readonly status: LyricsStatus;
  readonly lines: readonly LyricLine[];
  readonly plainText: string | null;
  readonly sourceLabel: string;
}

type Listener = () => void;

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META_TAG_RE = /^\[(ar|ti|al|au|by|length|offset|re|ve):.*\]$/i;
const OVERRIDES_STORAGE_KEY = 'vox.lyrics-overrides.v1';

const JUNK_ARTIST_PATTERNS = [
  /^unknown(\s+artist)?$/i,
  /^release\s*-\s*topic$/i,
  /^release$/i,
  /^various\s+artists?$/i,
  /^topic$/i,
  /^youtube$/i,
  /^audio$/i,
  /^music$/i,
  /^lyrics?$/i,
];

const NOISE_PARENS_RE =
  /\s*[\(\[]([^)\]]*(?:lyrics?|official|video|audio|visualizer|mv|hd|hq|4k|explicit|clean|remaster(?:ed)?|sped\s*up|slowed|reverb|bass\s*boosted|full\s*song|with\s+lyrics|feat\.?|ft\.?|prod\.?)[^)\]]*)[\)\]]/gi;

const TRAILING_NOISE_RE =
  /\s*(?:[-–—|//]+)\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video)|lyrics?|lyric\s*video|visualizer|audio|hd|hq|4k)\s*$/gi;

const FEAT_RE = /\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i;

export function sanitizeTrackMetadata(
  rawTitle: string,
  rawArtist: string
): { title: string; artist: string; primaryArtist: string } {
  let title = rawTitle.trim();
  let artist = rawArtist.trim();

  // Remove YouTube auto-generated "- Topic" suffix from real artist names (e.g. "M83 - Topic")
  if (!/^release\s*-\s*topic$/i.test(artist)) {
    artist = artist.replace(/\s*-\s*topic$/i, '').trim();
  }
  artist = artist.replace(/\s*VEVO$/i, '').trim();

  const artistIsJunk = !artist || JUNK_ARTIST_PATTERNS.some((re) => re.test(artist));
  if (artistIsJunk) {
    artist = '';
    // If filename stuffed "Artist - Song" into title, split it cleanly
    const dashParts = title.split(/\s+[-–—]\s+/);
    if (dashParts.length >= 2) {
      const candidateArtist = (dashParts[0] ?? '').trim();
      const candidateTitle = dashParts.slice(1).join(' - ').trim();
      if (
        candidateArtist &&
        candidateTitle &&
        !JUNK_ARTIST_PATTERNS.some((re) => re.test(candidateArtist))
      ) {
        artist = candidateArtist;
        title = candidateTitle;
      }
    }
  }

  // Strip noisy tags from title repeatedly in case multiple tags appear: "505 (Lyrics) [HD]"
  let prev = '';
  while (title !== prev) {
    prev = title;
    title = title.replace(NOISE_PARENS_RE, '').replace(TRAILING_NOISE_RE, '').trim();
  }
  title = title.replace(FEAT_RE, '').replace(/\s{2,}/g, ' ').trim();
  if (!title) {
    title = rawTitle.trim();
  }

  const primaryArtist = artist
    .replace(FEAT_RE, '')
    .split(/\s*(?:,|&|\/|\bx\b)\s*/i)[0]
    ?.trim() ?? artist;

  return { title, artist, primaryArtist };
}

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

function tokenOverlapScore(a: string, b: string): number {
  const ta = normalizeTokens(a);
  const tb = new Set(normalizeTokens(b));
  if (ta.length === 0 || tb.size === 0) return 0;
  let hits = 0;
  for (const token of ta) {
    if (tb.has(token)) hits += 1;
  }
  return hits / Math.max(ta.length, tb.size);
}

export function parseLrcContent(rawLrc: string): LyricLine[] {
  const parsed: { timeSec: number; text: string }[] = [];
  const rows = rawLrc.split(/\r?\n/);

  for (const rawRow of rows) {
    const trimmed = rawRow.trim();
    if (!trimmed || LRC_META_TAG_RE.test(trimmed)) {
      continue;
    }

    const timestamps: number[] = [];
    let lastIndex = 0;
    LRC_TIMESTAMP_RE.lastIndex = 0;
    let match = LRC_TIMESTAMP_RE.exec(trimmed);

    while (match !== null) {
      const minutes = Number.parseInt(match[1] ?? '0', 10);
      const seconds = Number.parseInt(match[2] ?? '0', 10);
      const fracRaw = match[3] ?? '0';
      const fracScale = fracRaw.length === 3 ? 1000 : fracRaw.length === 2 ? 100 : 10;
      const frac = Number.parseInt(fracRaw, 10) / fracScale;

      if (Number.isFinite(minutes) && Number.isFinite(seconds)) {
        timestamps.push(minutes * 60 + seconds + (Number.isFinite(frac) ? frac : 0));
      }
      lastIndex = LRC_TIMESTAMP_RE.lastIndex;
      match = LRC_TIMESTAMP_RE.exec(trimmed);
    }

    if (timestamps.length === 0) {
      continue;
    }

    const lyricText = trimmed.slice(lastIndex).trim();
    if (!lyricText) {
      continue;
    }

    for (const timeSec of timestamps) {
      parsed.push({ timeSec, text: lyricText });
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);

  return parsed.map((entry, index) => ({
    id: `lrc-${index}-${Math.round(entry.timeSec * 100)}`,
    timeSec: entry.timeSec,
    text: entry.text,
  }));
}

export function findActiveLyricIndex(lines: readonly LyricLine[], currentTimeSec: number): number {
  if (lines.length === 0) {
    return -1;
  }
  const adjusted = currentTimeSec + 0.08;
  let low = 0;
  let high = lines.length - 1;
  let best = -1;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const line = lines[mid];
    if (line && line.timeSec <= adjusted) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseLrcLibRecord(raw: unknown): LrcLibRecord | null {
  if (!isRecordObject(raw)) {
    return null;
  }
  return {
    id: typeof raw.id === 'number' ? raw.id : undefined,
    trackName: typeof raw.trackName === 'string' ? raw.trackName : undefined,
    artistName: typeof raw.artistName === 'string' ? raw.artistName : undefined,
    albumName: typeof raw.albumName === 'string' ? raw.albumName : undefined,
    duration: typeof raw.duration === 'number' ? raw.duration : undefined,
    instrumental: typeof raw.instrumental === 'boolean' ? raw.instrumental : undefined,
    plainLyrics: typeof raw.plainLyrics === 'string' ? raw.plainLyrics : null,
    syncedLyrics: typeof raw.syncedLyrics === 'string' ? raw.syncedLyrics : null,
  };
}

function trackOverrideKey(track: Track): string {
  return `${track.artist.toLowerCase().trim()}|${track.title.toLowerCase().trim()}`;
}

function loadOverrides(): Record<string, LyricsSearchCandidate> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LyricsSearchCandidate>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveOverrides(map: Record<string, LyricsSearchCandidate>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Multi-tier online lyrics service:
 * Sanitizes YouTube/local filename noise, cascades across LRCLIB exact/fuzzy/title-only endpoints,
 * falls back to lyrics.ovh for plain lyrics, and supports manual search + saved per-track overrides.
 */
export class LyricsService {
  private readonly cache = new Map<string, CachedLyricsEntry>();
  private readonly overrides: Record<string, LyricsSearchCandidate> = loadOverrides();
  private readonly listeners = new Set<Listener>();
  private abortController: AbortController | null = null;

  private state: LyricsState = {
    trackId: null,
    status: 'idle',
    lines: [],
    plainText: null,
    activeLineIndex: -1,
    sourceLabel: 'LRCLIB',
  };

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): LyricsState => {
    return this.state;
  };

  private updateState(patch: Partial<LyricsState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  public syncPlaybackTime(currentTimeSec: number): void {
    if (this.state.status !== 'synced' || this.state.lines.length === 0) {
      return;
    }
    const nextIdx = findActiveLyricIndex(this.state.lines, currentTimeSec);
    if (nextIdx !== this.state.activeLineIndex) {
      this.updateState({ activeLineIndex: nextIdx });
    }
  }

  public async searchOnline(query: string): Promise<readonly LyricsSearchCandidate[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const resp = await fetch(
      `https://lrclib.net/api/search?${new URLSearchParams({ q: trimmed }).toString()}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      }
    );
    if (!resp.ok) return [];

    const rawList: unknown = await resp.json();
    if (!Array.isArray(rawList)) return [];

    const results: LyricsSearchCandidate[] = [];
    for (const item of rawList) {
      const rec = parseLrcLibRecord(item);
      if (!rec) continue;
      const hasSynced = Boolean(rec.syncedLyrics && rec.syncedLyrics.trim().length > 0);
      const hasPlain = Boolean(rec.plainLyrics && rec.plainLyrics.trim().length > 0);
      if (!hasSynced && !hasPlain && !rec.instrumental) continue;

      results.push({
        id: String(rec.id ?? `${rec.artistName ?? ''}-${rec.trackName ?? ''}-${results.length}`),
        trackName: rec.trackName ?? trimmed,
        artistName: rec.artistName ?? 'Unknown Artist',
        albumName: rec.albumName ?? '',
        duration: typeof rec.duration === 'number' ? rec.duration : 0,
        hasSynced,
        instrumental: Boolean(rec.instrumental),
        syncedLyrics: rec.syncedLyrics ?? null,
        plainLyrics: rec.plainLyrics ?? null,
      });
    }

    results.sort((a, b) => Number(b.hasSynced) - Number(a.hasSynced));
    return results.slice(0, 12);
  }

  public applyManualSelection(
    track: Track,
    candidate: LyricsSearchCandidate,
    currentTimeSec: number
  ): void {
    const entry = this.buildEntryFromRecord({
      trackName: candidate.trackName,
      artistName: candidate.artistName,
      duration: candidate.duration,
      instrumental: candidate.instrumental,
      syncedLyrics: candidate.syncedLyrics,
      plainLyrics: candidate.plainLyrics,
    });

    const key = trackOverrideKey(track);
    this.overrides[key] = candidate;
    saveOverrides(this.overrides);

    const cacheKey = `${key}|${Math.round(track.duration)}`;
    this.cache.set(cacheKey, entry);

    void offlineCacheDb.putLyrics({
      key,
      status: entry.status,
      lines: entry.lines,
      plainText: entry.plainText,
      sourceLabel: entry.sourceLabel,
      updatedAt: Date.now(),
    });

    this.updateState({
      trackId: track.id,
      status: entry.status,
      lines: entry.lines,
      plainText: entry.plainText,
      activeLineIndex:
        entry.status === 'synced' ? findActiveLyricIndex(entry.lines, currentTimeSec) : -1,
      sourceLabel: entry.sourceLabel,
    });
  }

  /**
   * Quietly downloads and stores lyrics in IndexedDB while online so they
   * are immediately available offline without altering current playback UI.
   */
  public async prefetchForTrackOffline(track: Track): Promise<boolean> {
    const key = trackOverrideKey(track);
    if (this.overrides[key]) return true;

    const existing = await offlineCacheDb.getLyrics(key);
    if (existing && (existing.status === 'synced' || existing.status === 'plain' || existing.status === 'instrumental')) {
      return true;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return false;
    }

    try {
      const controller = new AbortController();
      const resolved = await this.resolveOnlineLyrics(track, controller.signal);
      if (
        resolved.status === 'synced' ||
        resolved.status === 'plain' ||
        resolved.status === 'instrumental'
      ) {
        const cacheKey = `${key}|${Math.round(track.duration)}`;
        this.cache.set(cacheKey, resolved);
        await offlineCacheDb.putLyrics({
          key,
          status: resolved.status,
          lines: resolved.lines,
          plainText: resolved.plainText,
          sourceLabel: resolved.sourceLabel,
          updatedAt: Date.now(),
        });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  public async fetchForTrack(track: Track | null, currentTimeSec = 0): Promise<void> {
    this.abortController?.abort();
    this.abortController = null;

    if (!track) {
      this.updateState({
        trackId: null,
        status: 'idle',
        lines: [],
        plainText: null,
        activeLineIndex: -1,
      });
      return;
    }

    const overrideKey = trackOverrideKey(track);
    const savedOverride = this.overrides[overrideKey];
    if (savedOverride) {
      const entry = this.buildEntryFromRecord({
        instrumental: savedOverride.instrumental,
        syncedLyrics: savedOverride.syncedLyrics,
        plainLyrics: savedOverride.plainLyrics,
      });
      this.updateState({
        trackId: track.id,
        status: entry.status,
        lines: entry.lines,
        plainText: entry.plainText,
        activeLineIndex:
          entry.status === 'synced' ? findActiveLyricIndex(entry.lines, currentTimeSec) : -1,
        sourceLabel: entry.sourceLabel,
      });
      return;
    }

    const cacheKey = `${overrideKey}|${Math.round(track.duration)}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      this.updateState({
        trackId: track.id,
        status: cached.status,
        lines: cached.lines,
        plainText: cached.plainText,
        activeLineIndex:
          cached.status === 'synced' ? findActiveLyricIndex(cached.lines, currentTimeSec) : -1,
        sourceLabel: cached.sourceLabel,
      });
      return;
    }

    // Check permanent offline IndexedDB cache BEFORE checking online state!
    const storedOffline = await offlineCacheDb.getLyrics(overrideKey);
    if (
      storedOffline &&
      (storedOffline.status === 'synced' ||
        storedOffline.status === 'plain' ||
        storedOffline.status === 'instrumental')
    ) {
      const offlineLabel =
        typeof navigator !== 'undefined' && !navigator.onLine
          ? `${storedOffline.sourceLabel} · Offline`
          : storedOffline.sourceLabel;
      const entry: CachedLyricsEntry = {
        status: storedOffline.status,
        lines: storedOffline.lines,
        plainText: storedOffline.plainText,
        sourceLabel: offlineLabel,
      };
      this.cache.set(cacheKey, entry);
      this.updateState({
        trackId: track.id,
        status: entry.status,
        lines: entry.lines,
        plainText: entry.plainText,
        activeLineIndex:
          entry.status === 'synced' ? findActiveLyricIndex(entry.lines, currentTimeSec) : -1,
        sourceLabel: entry.sourceLabel,
      });
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.updateState({
        trackId: track.id,
        status: 'offline',
        lines: [],
        plainText: null,
        activeLineIndex: -1,
        sourceLabel: 'Offline',
      });
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;

    this.updateState({
      trackId: track.id,
      status: 'loading',
      lines: [],
      plainText: null,
      activeLineIndex: -1,
      sourceLabel: 'Online lyrics',
    });

    try {
      const resolved = await this.resolveOnlineLyrics(track, controller.signal);
      if (controller.signal.aborted) {
        return;
      }

      if (resolved.status !== 'offline') {
        this.cache.set(cacheKey, resolved);
      }

      if (
        resolved.status === 'synced' ||
        resolved.status === 'plain' ||
        resolved.status === 'instrumental'
      ) {
        void offlineCacheDb.putLyrics({
          key: overrideKey,
          status: resolved.status,
          lines: resolved.lines,
          plainText: resolved.plainText,
          sourceLabel: resolved.sourceLabel,
          updatedAt: Date.now(),
        });
      }

      this.updateState({
        trackId: track.id,
        status: resolved.status,
        lines: resolved.lines,
        plainText: resolved.plainText,
        activeLineIndex:
          resolved.status === 'synced' ? findActiveLyricIndex(resolved.lines, currentTimeSec) : -1,
        sourceLabel: resolved.sourceLabel,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      const isNetworkError =
        (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
      this.updateState({
        trackId: track.id,
        status: isNetworkError ? 'offline' : 'unmatched',
        lines: [],
        plainText: null,
        activeLineIndex: -1,
        sourceLabel: isNetworkError ? 'Offline' : 'LRCLIB',
      });
    }
  }

  private async fetchLrcLibSearch(
    params: URLSearchParams,
    signal: AbortSignal
  ): Promise<LrcLibRecord[]> {
    const resp = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!resp.ok) return [];
    const rawList: unknown = await resp.json();
    if (!Array.isArray(rawList)) return [];

    const out: LrcLibRecord[] = [];
    for (const item of rawList) {
      const parsed = parseLrcLibRecord(item);
      if (parsed && (parsed.syncedLyrics || parsed.plainLyrics || parsed.instrumental)) {
        out.push(parsed);
      }
    }
    return out;
  }

  private pickBestCandidate(
    candidates: readonly LrcLibRecord[],
    cleanTitle: string,
    cleanArtist: string,
    roundedDuration: number
  ): LrcLibRecord | null {
    if (candidates.length === 0) return null;

    const scored = candidates.map((rec) => {
      let score = 0;
      const hasSync = Boolean(rec.syncedLyrics && rec.syncedLyrics.trim().length > 0);
      const hasPlain = Boolean(rec.plainLyrics && rec.plainLyrics.trim().length > 0);

      if (hasSync) score += 45;
      else if (hasPlain) score += 20;

      const titleSim = tokenOverlapScore(cleanTitle, rec.trackName ?? '');
      score += titleSim * 40;

      if (cleanArtist) {
        const artistSim = tokenOverlapScore(cleanArtist, rec.artistName ?? '');
        score += artistSim * 30;
      }

      if (roundedDuration > 0 && typeof rec.duration === 'number') {
        const diff = Math.abs(rec.duration - roundedDuration);
        if (diff <= 3) score += 28;
        else if (diff <= 10) score += 18;
        else if (diff <= 22) score += 8;
        else if (diff > 45) score -= 18;
      }

      return { rec, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.rec ?? null;
  }

  private async queryLyricsOvh(
    artist: string,
    title: string,
    signal: AbortSignal
  ): Promise<string | null> {
    if (!artist || !title) return null;
    try {
      const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
      const resp = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });
      if (!resp.ok) return null;
      const json: unknown = await resp.json();
      if (isRecordObject(json) && typeof json.lyrics === 'string' && json.lyrics.trim().length > 0) {
        return json.lyrics.trim();
      }
      return null;
    } catch {
      return null;
    }
  }

  private async resolveOnlineLyrics(
    track: Track,
    signal: AbortSignal
  ): Promise<CachedLyricsEntry> {
    const { title: cleanTitle, artist: cleanArtist, primaryArtist } = sanitizeTrackMetadata(
      track.title,
      track.artist
    );
    const cleanAlbum = track.album.trim();
    const roundedDuration = Math.round(track.duration);

    // Tier 1: Exact LRCLIB /api/get when we have a real artist + title
    if (cleanTitle && cleanArtist) {
      const getParams = new URLSearchParams({
        track_name: cleanTitle,
        artist_name: cleanArtist,
      });
      if (cleanAlbum && cleanAlbum.toLowerCase() !== 'local files') {
        getParams.set('album_name', cleanAlbum);
      }
      if (roundedDuration > 0) {
        getParams.set('duration', String(roundedDuration));
      }

      const directResp = await fetch(`https://lrclib.net/api/get?${getParams.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      });

      if (directResp.ok) {
        const json: unknown = await directResp.json();
        const record = parseLrcLibRecord(json);
        if (record && (record.syncedLyrics || record.instrumental || record.plainLyrics)) {
          return this.buildEntryFromRecord(record);
        }
      }
    }

    // Tier 2: Fuzzy LRCLIB q="<primaryArtist> <cleanTitle>" (handles apostrophes, remixes, etc.)
    if (cleanTitle && primaryArtist) {
      const fuzzyCandidates = await this.fetchLrcLibSearch(
        new URLSearchParams({ q: `${primaryArtist} ${cleanTitle}` }),
        signal
      );
      const best = this.pickBestCandidate(fuzzyCandidates, cleanTitle, primaryArtist, roundedDuration);
      if (best) {
        return this.buildEntryFromRecord(best);
      }
    }

    // Tier 3: Title-only track_name search (handles "Release - Topic" or missing/wrong artist tags)
    if (cleanTitle) {
      const titleCandidates = await this.fetchLrcLibSearch(
        new URLSearchParams({ track_name: cleanTitle }),
        signal
      );
      const best = this.pickBestCandidate(titleCandidates, cleanTitle, primaryArtist, roundedDuration);
      if (best) {
        return this.buildEntryFromRecord(best);
      }
    }

    // Tier 4: Broad free-text q="<cleanTitle>"
    if (cleanTitle) {
      const broadCandidates = await this.fetchLrcLibSearch(
        new URLSearchParams({ q: cleanTitle }),
        signal
      );
      const best = this.pickBestCandidate(broadCandidates, cleanTitle, primaryArtist, roundedDuration);
      if (best) {
        return this.buildEntryFromRecord(best);
      }
    }

    // Tier 5: Fallback to lyrics.ovh for plain online lyrics
    if (cleanTitle && primaryArtist) {
      const plain = await this.queryLyricsOvh(primaryArtist, cleanTitle, signal);
      if (plain) {
        return {
          status: 'plain',
          lines: [],
          plainText: plain,
          sourceLabel: 'lyrics.ovh · Online text',
        };
      }
    }

    return {
      status: 'unmatched',
      lines: [],
      plainText: null,
      sourceLabel: 'No online match',
    };
  }

  private buildEntryFromRecord(record: LrcLibRecord | null): CachedLyricsEntry {
    if (!record) {
      return {
        status: 'unmatched',
        lines: [],
        plainText: null,
        sourceLabel: 'LRCLIB',
      };
    }

    if (record.instrumental) {
      return {
        status: 'instrumental',
        lines: [],
        plainText: null,
        sourceLabel: 'LRCLIB · Instrumental',
      };
    }

    if (record.syncedLyrics && record.syncedLyrics.trim().length > 0) {
      const lines = parseLrcContent(record.syncedLyrics);
      if (lines.length > 0) {
        return {
          status: 'synced',
          lines,
          plainText: record.plainLyrics ?? null,
          sourceLabel: 'LRCLIB · Time-synced',
        };
      }
    }

    if (record.plainLyrics && record.plainLyrics.trim().length > 0) {
      return {
        status: 'plain',
        lines: [],
        plainText: record.plainLyrics.trim(),
        sourceLabel: 'LRCLIB · Unsynced text',
      };
    }

    return {
      status: 'unmatched',
      lines: [],
      plainText: null,
      sourceLabel: 'LRCLIB',
    };
  }
}
