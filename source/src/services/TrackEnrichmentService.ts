import type { Track } from '../types/player';
import { offlineCacheDb } from './OfflineCacheDb';

export interface CleanedMetadata {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly trackNumber?: number;
}

export interface EnrichedTrackPatch {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly coverDataUrl?: string;
}

const DOWNLOADER_DOMAINS_RE =
  /\s*[\(\[\{][^)\]\}]{0,60}(?:y2dpl|y2mate|y2meta|ytmp3|yt1s|mp3juices?|savefrom|ssyoutube|snaptube|tubidy|spotifydown|spotidown|cobalt\.tools|flac24|mp3paw|pagalworld|djpunjab|soundcloud|downloader|free\s*download|\.(?:com|net|org|cc|io|to|me|xyz|info|biz|co))[^)\]\}]*[\)\]\}]/gi;

const BARE_DOMAIN_RE =
  /\s*(?:[-–—|·]\s*)?(?:www\.)?[a-z0-9-]+\.(?:com|net|org|cc|io|to|me|xyz)\b/gi;

const QUALITY_AND_VIDEO_PARENS_RE =
  /\s*[\(\[\{][^)\]\}]*(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer|hd|mv)|lyric\s*video|lyrics?|visualizer|audio\s*only|music\s*video|full\s*(?:song|audio|album)|(?:\d{2,3}\s*k(?:bps)?)|mp3[_\s-]?\d+k?|flac|hq|hd|4k|1080p|720p|bass\s*boosted|auto-generated|topic)[^)\]\}]*[\)\]\}]/gi;

const TRAILING_VIDEO_SUFFIX_RE =
  /\s*(?:[-–—|//]+)\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyric\s*video|lyrics?|visualizer|audio|hd|hq|4k|mv|\d{2,3}\s*kbps)\s*$/gi;

const JUNK_ARTIST_RE =
  /^(?:unknown(?:\s+artist)?|release\s*-\s*topic|release|various(?:\s+artists?)?|topic|youtube|audio|music|lyrics?|local\s+files?|none|n\/a)$/i;

const JUNK_ALBUM_RE =
  /^(?:unknown(?:\s+album)?|local\s+files?|youtube|music|downloads?|audio|none|n\/a)$/i;

export function buildTrackFingerprint(filename: string, fileSize: number): string {
  return `${filename.trim().toLowerCase()}::${fileSize}`;
}

export function cleanArtistName(rawArtist: string): string {
  let artist = rawArtist
    .replace(DOWNLOADER_DOMAINS_RE, '')
    .replace(BARE_DOMAIN_RE, '')
    .replace(/_/g, ' ')
    .trim();

  if (!/^release\s*-\s*topic$/i.test(artist)) {
    artist = artist.replace(/\s*[-–—]\s*topic$/i, '').trim();
  }
  artist = artist
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return artist;
}

export function cleanSongTitle(rawTitle: string): string {
  let title = rawTitle
    .replace(/\.(?:mp3|flac|wav|m4a|ogg|opus)$/i, '')
    .replace(/_/g, ' ')
    .trim();

  let prev = '';
  while (title !== prev) {
    prev = title;
    title = title
      .replace(DOWNLOADER_DOMAINS_RE, '')
      .replace(QUALITY_AND_VIDEO_PARENS_RE, '')
      .replace(BARE_DOMAIN_RE, '')
      .replace(TRAILING_VIDEO_SUFFIX_RE, '')
      .replace(/\s*[\(\[\{]\s*[\)\]\}]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // Strip trailing stray separators left after stripping suffixes
  title = title.replace(/^[-–—|·\s]+|[-–—|·\s]+$/g, '').trim();
  return title || rawTitle.trim();
}

export function cleanAlbumName(rawAlbum: string): string {
  let album = rawAlbum
    .replace(DOWNLOADER_DOMAINS_RE, '')
    .replace(BARE_DOMAIN_RE, '')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  album = album.replace(/^[-–—|·\s]+|[-–—|·\s]+$/g, '').trim();
  return album;
}

/**
 * Cleans both embedded tags and raw filenames so messy YouTube/downloader strings
 * like "01 - Arctic Monkeys - Notion (y2dpl.com) [Official Audio].mp3" become clean
 * display metadata immediately upon import (even offline).
 */
export function cleanTrackMetadata(input: {
  readonly rawTitle?: string;
  readonly rawArtist?: string;
  readonly rawAlbum?: string;
  readonly filename: string;
  readonly folderHint: string | null;
  readonly trackNumber?: number;
}): CleanedMetadata {
  const baseFilename = cleanSongTitle(input.filename);
  let workingName = baseFilename;
  let trackNumber = input.trackNumber;

  const leadingTrackMatch = /^(\d{1,3})\s*[-._)\s]+\s*(.+)$/.exec(workingName);
  if (leadingTrackMatch) {
    const num = Number.parseInt(leadingTrackMatch[1] ?? '', 10);
    if (Number.isFinite(num) && trackNumber === undefined) {
      trackNumber = num;
    }
    workingName = (leadingTrackMatch[2] ?? workingName).trim();
  }

  let filenameArtist = '';
  let filenameTitle = workingName;
  const dashSplit = workingName.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const candArtist = cleanArtistName(dashSplit[0] ?? '');
    const candTitle = cleanSongTitle(dashSplit.slice(1).join(' - '));
    if (candArtist && candTitle && !JUNK_ARTIST_RE.test(candArtist)) {
      filenameArtist = candArtist;
      filenameTitle = candTitle;
    }
  }

  let title = input.rawTitle ? cleanSongTitle(input.rawTitle) : filenameTitle;
  let artist = input.rawArtist ? cleanArtistName(input.rawArtist) : filenameArtist;
  let album = input.rawAlbum ? cleanAlbumName(input.rawAlbum) : '';

  // If tag stuffed "Artist - Title" into title while artist is junk/missing
  if ((!artist || JUNK_ARTIST_RE.test(artist)) && title.includes(' - ')) {
    const parts = title.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      const a = cleanArtistName(parts[0] ?? '');
      const t = cleanSongTitle(parts.slice(1).join(' - '));
      if (a && t && !JUNK_ARTIST_RE.test(a)) {
        artist = a;
        title = t;
      }
    }
  }

  // Strip redundant "Artist - " prefix if tag title duplicated the artist name
  if (artist && !JUNK_ARTIST_RE.test(artist)) {
    const prefixRe = new RegExp(`^${artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—:]\\s*`, 'i');
    const stripped = title.replace(prefixRe, '').trim();
    if (stripped.length >= 2) {
      title = stripped;
    }
  }

  if (!artist || JUNK_ARTIST_RE.test(artist)) {
    artist = filenameArtist || 'Unknown Artist';
  }

  if (!album || JUNK_ALBUM_RE.test(album)) {
    const folderClean = input.folderHint ? cleanAlbumName(input.folderHint) : '';
    album = folderClean && !JUNK_ALBUM_RE.test(folderClean) ? folderClean : 'Single';
  }

  return {
    title: title || workingName || input.filename,
    artist,
    album,
    trackNumber,
  };
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

function overlapScore(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = new Set(tokenize(b));
  if (ta.length === 0 || tb.size === 0) return 0;
  let hits = 0;
  for (const token of ta) {
    if (tb.has(token)) hits += 1;
  }
  return hits / Math.max(ta.length, tb.size);
}

interface ItunesSongResult {
  readonly trackName?: string;
  readonly artistName?: string;
  readonly collectionName?: string;
  readonly artworkUrl100?: string;
  readonly trackTimeMillis?: number;
}

async function fetchImageAsDataUrl(url: string): Promise<string | undefined> {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return undefined;
    const blob = await resp.blob();
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

/**
 * Resolves canonical Title, Artist, Album (and missing Cover Art) from local IndexedDB
 * cache first, falling back to free iTunes Search API when online, then saving locally
 * so future offline launches have full clean metadata.
 */
export async function enrichTrackMetadata(track: Track): Promise<EnrichedTrackPatch | null> {
  if (track.isDemo) return null;

  const fingerprint = track.fingerprint ?? buildTrackFingerprint(track.title, track.fileSize ?? 0);

  // 1. Offline-first IndexedDB lookup
  const cached = await offlineCacheDb.getTrackMeta(fingerprint);
  if (cached) {
    return {
      title: cached.title,
      artist: cached.artist,
      album: cached.album,
      coverDataUrl: cached.coverDataUrl,
    };
  }

  // 2. Skip network if offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null;
  }

  const hasRealArtist = !JUNK_ARTIST_RE.test(track.artist);
  const query = hasRealArtist ? `${track.artist} ${track.title}` : track.title;
  if (!query.trim()) return null;

  try {
    const params = new URLSearchParams({
      term: query,
      media: 'music',
      entity: 'song',
      limit: '6',
    });
    const resp = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
    if (!resp.ok) return null;

    const json = (await resp.json()) as { results?: ItunesSongResult[] };
    const results = Array.isArray(json.results) ? json.results : [];
    if (results.length === 0) return null;

    let best: { item: ItunesSongResult; score: number } | null = null;
    for (const item of results) {
      if (!item.trackName || !item.artistName) continue;
      const titleSim = overlapScore(track.title, item.trackName);
      const artistSim = hasRealArtist ? overlapScore(track.artist, item.artistName) : 0.45;
      let durBonus = 0;
      if (track.duration > 0 && typeof item.trackTimeMillis === 'number') {
        const diff = Math.abs(item.trackTimeMillis / 1000 - track.duration);
        if (diff <= 4) durBonus = 0.25;
        else if (diff <= 12) durBonus = 0.14;
        else if (diff > 45) durBonus = -0.25;
      }

      const score = titleSim * 0.58 + artistSim * 0.34 + durBonus;
      if (!best || score > best.score) {
        best = { item, score };
      }
    }

    if (!best || best.score < 0.56) {
      return null;
    }

    const matched = best.item;
    const nextTitle = cleanSongTitle(matched.trackName ?? track.title);
    const nextArtist = cleanArtistName(matched.artistName ?? track.artist);
    const nextAlbum = cleanAlbumName(matched.collectionName ?? track.album) || track.album;

    let coverDataUrl: string | undefined;
    if (!track.hasEmbeddedCover && matched.artworkUrl100) {
      const hiResUrl = matched.artworkUrl100.replace(/100x100bb/i, '500x500bb');
      coverDataUrl = await fetchImageAsDataUrl(hiResUrl);
    }

    await offlineCacheDb.putTrackMeta({
      key: fingerprint,
      title: nextTitle,
      artist: nextArtist,
      album: nextAlbum,
      coverDataUrl,
      updatedAt: Date.now(),
    });

    return {
      title: nextTitle,
      artist: nextArtist,
      album: nextAlbum,
      coverDataUrl,
    };
  } catch {
    return null;
  }
}
