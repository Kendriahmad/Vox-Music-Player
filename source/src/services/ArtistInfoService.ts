import type { ArtistInfo, ArtistInfoState } from '../types/player';
import { offlineCacheDb } from './OfflineCacheDb';
import { cleanArtistName } from './TrackEnrichmentService';

type Listener = () => void;

const MUSIC_HINT_RE =
  /\b(band|singer|musician|rapper|songwriter|composer|producer|dj|rock|pop|indie|jazz|hip[\s-]?hop|electronic|metal|folk|punk|duo|trio|group|vocalist|record|album|artist|orchestra|pianist|guitarist)\b/i;

function extractPrimaryArtist(rawArtist: string): string {
  const cleaned = cleanArtistName(rawArtist);
  const primary = cleaned
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    .split(/\s*(?:,|&|\/|\bx\b)\s*/i)[0]
    ?.trim();
  return primary || cleaned;
}

function normalizeArtistKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function trimToSentences(text: string, maxChars = 250): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, maxChars);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastPeriod >= 95) {
    return slice.slice(0, lastPeriod + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 80 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

interface WikiSummaryPayload {
  readonly title?: string;
  readonly description?: string;
  readonly extract?: string;
  readonly type?: string;
  readonly thumbnail?: { readonly source?: string };
}

async function fetchImageAsDataUrl(url: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const resp = await fetch(url, { signal });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function fetchWikiSummary(
  pageTitle: string,
  signal?: AbortSignal
): Promise<WikiSummaryPayload | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle.replace(/\s+/g, '_'))}`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as WikiSummaryPayload;
    if (!data.extract || data.type === 'disambiguation') return null;
    return data;
  } catch {
    return null;
  }
}

async function searchWikiMusicPage(
  artistName: string,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const params = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: `"${artistName}" (band OR singer OR musician OR rapper OR music)`,
      srlimit: '4',
      format: 'json',
      origin: '*',
    });
    const resp = await fetch(`https://en.wikipedia.org/w/api.php?${params.toString()}`, { signal });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      query?: { search?: Array<{ title?: string; snippet?: string }> };
    };
    const hits = json.query?.search ?? [];
    for (const hit of hits) {
      if (!hit.title) continue;
      if (MUSIC_HINT_RE.test(hit.title) || MUSIC_HINT_RE.test(hit.snippet ?? '')) {
        return hit.title;
      }
    }
    return hits[0]?.title ?? null;
  } catch {
    return null;
  }
}

async function queryOnlineArtistInfo(
  artistName: string,
  signal?: AbortSignal
): Promise<ArtistInfo | null> {
  // 1. Try direct Wikipedia summary first
  let summary = await fetchWikiSummary(artistName, signal);
  const directLooksMusical =
    summary !== null &&
    (MUSIC_HINT_RE.test(summary.description ?? '') || MUSIC_HINT_RE.test(summary.extract ?? ''));

  // 2. If ambiguous or non-musical page (e.g. "Queen" -> monarch instead of band), search specifically for musical entity
  if (!directLooksMusical) {
    const musicPageTitle = await searchWikiMusicPage(artistName, signal);
    if (musicPageTitle) {
      const musicSummary = await fetchWikiSummary(musicPageTitle, signal);
      if (
        musicSummary &&
        (MUSIC_HINT_RE.test(musicSummary.description ?? '') ||
          MUSIC_HINT_RE.test(musicSummary.extract ?? ''))
      ) {
        summary = musicSummary;
      }
    }
  }

  if (!summary || !summary.extract) {
    return null;
  }

  const thumbUrl = summary.thumbnail?.source
    ? await fetchImageAsDataUrl(summary.thumbnail.source, signal)
    : null;

  return {
    name: artistName,
    subtitle: summary.description ? summary.description.trim() : 'Artist',
    summary: trimToSentences(summary.extract, 260),
    thumbnailUrl: thumbUrl,
    source: 'Wikipedia',
    cachedOffline: false,
  };
}

/**
 * Offline-first Artist Bio service:
 * Checks memory -> IndexedDB -> Wikipedia REST API (when online) and saves
 * results (including portrait thumbnail Data URL) locally for offline listening.
 */
export class ArtistInfoService {
  private readonly memoryCache = new Map<string, ArtistInfo>();
  private readonly listeners = new Set<Listener>();
  private abortController: AbortController | null = null;

  private state: ArtistInfoState = {
    artistKey: '',
    status: 'idle',
    info: null,
  };

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): ArtistInfoState => this.state;

  private updateState(patch: Partial<ArtistInfoState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  public async prefetchOffline(rawArtist: string): Promise<void> {
    const primary = extractPrimaryArtist(rawArtist);
    const key = normalizeArtistKey(primary);
    if (!key || key === 'unknown artist' || key === 'unknown') return;
    if (this.memoryCache.has(key)) return;

    const stored = await offlineCacheDb.getArtist(key);
    if (stored) {
      this.memoryCache.set(key, {
        name: stored.name,
        subtitle: stored.subtitle,
        summary: stored.summary,
        thumbnailUrl: stored.thumbnailUrl,
        source: stored.source,
        cachedOffline: true,
      });
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const info = await queryOnlineArtistInfo(primary);
    if (!info) return;

    const offlineInfo: ArtistInfo = { ...info, cachedOffline: true };
    this.memoryCache.set(key, offlineInfo);
    await offlineCacheDb.putArtist({
      key,
      ...offlineInfo,
      updatedAt: Date.now(),
    });
  }

  public async fetchForArtist(rawArtist: string | null): Promise<void> {
    this.abortController?.abort();
    this.abortController = null;

    if (!rawArtist) {
      this.updateState({ artistKey: '', status: 'idle', info: null });
      return;
    }

    const primary = extractPrimaryArtist(rawArtist);
    const key = normalizeArtistKey(primary);
    if (!key || key === 'unknown artist' || key === 'unknown') {
      this.updateState({ artistKey: '', status: 'unavailable', info: null });
      return;
    }

    if (this.state.artistKey === key && this.state.status === 'ready' && this.state.info) {
      return;
    }

    // 1. Instant memory hit
    const mem = this.memoryCache.get(key);
    if (mem) {
      this.updateState({ artistKey: key, status: 'ready', info: mem });
      return;
    }

    // 2. Instant offline IndexedDB hit
    const stored = await offlineCacheDb.getArtist(key);
    if (stored) {
      const info: ArtistInfo = {
        name: stored.name,
        subtitle: stored.subtitle,
        summary: stored.summary,
        thumbnailUrl: stored.thumbnailUrl,
        source: stored.source,
        cachedOffline: true,
      };
      this.memoryCache.set(key, info);
      this.updateState({ artistKey: key, status: 'ready', info });
      return;
    }

    // 3. Offline & uncached
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.updateState({ artistKey: key, status: 'offline', info: null });
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;
    this.updateState({ artistKey: key, status: 'loading', info: null });

    try {
      const info = await queryOnlineArtistInfo(primary, controller.signal);
      if (controller.signal.aborted) return;

      if (!info) {
        this.updateState({ artistKey: key, status: 'unavailable', info: null });
        return;
      }

      const persisted: ArtistInfo = { ...info, cachedOffline: true };
      this.memoryCache.set(key, persisted);
      await offlineCacheDb.putArtist({
        key,
        ...persisted,
        updatedAt: Date.now(),
      });

      if (!controller.signal.aborted) {
        this.updateState({ artistKey: key, status: 'ready', info: persisted });
      }
    } catch {
      if (controller.signal.aborted) return;
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      this.updateState({
        artistKey: key,
        status: offline ? 'offline' : 'unavailable',
        info: null,
      });
    }
  }
}
