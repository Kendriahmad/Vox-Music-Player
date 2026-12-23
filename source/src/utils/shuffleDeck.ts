import type { Track } from '../types/player';

export interface BalancedShuffleOptions {
  readonly pinnedFirstId?: string | null;
  readonly avoidFirstId?: string | null;
  readonly avoidFirstArtist?: string | null;
}

const GENERIC_ARTISTS = new Set(['', 'unknown', 'unknown artist', 'various artists', 'various']);

export function normalizeArtistKey(track: Track): string {
  const raw = track.artist.trim().toLowerCase();
  if (GENERIC_ARTISTS.has(raw)) {
    return `track:${track.id}`;
  }
  return raw;
}

/**
 * Unbiased Fisher-Yates shuffle returning a new array.
 */
export function fisherYatesShuffle<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Spotify / YouTube Music style Artist-Spread Balanced Shuffle:
 * - Every playable track appears exactly once per cycle (zero early repeats).
 * - Tracks by the same artist are distributed evenly across [0, 1) with random
 *   phase offset & jitter so the same artist never clumps back-to-back.
 * - Optionally pins the currently playing track at index 0 so toggling Shuffle
 *   never interrupts playback, and avoids repeating the previous cycle's final
 *   track/artist when wrapping into a new Repeat-All cycle.
 */
export function buildBalancedShuffleOrder(
  tracks: readonly Track[],
  options: BalancedShuffleOptions = {}
): string[] {
  const seen = new Set<string>();
  const playable: Track[] = [];
  for (const track of tracks) {
    if (!track.errorReason && !seen.has(track.id)) {
      seen.add(track.id);
      playable.push(track);
    }
  }

  if (playable.length <= 1) {
    return playable.map((t) => t.id);
  }

  const pinnedTrack = options.pinnedFirstId
    ? playable.find((t) => t.id === options.pinnedFirstId) ?? null
    : null;

  const pool = pinnedTrack
    ? playable.filter((t) => t.id !== pinnedTrack.id)
    : playable;

  // Group remaining tracks by normalized artist
  const byArtist = new Map<string, Track[]>();
  for (const track of pool) {
    const key = normalizeArtistKey(track);
    const list = byArtist.get(key);
    if (list) {
      list.push(track);
    } else {
      byArtist.set(key, [track]);
    }
  }

  // Spread each artist's shuffled tracks across [0, 1) with random group offset & jitter
  const weighted: Array<{ readonly track: Track; readonly artistKey: string; readonly pos: number }> =
    [];

  for (const [artistKey, group] of byArtist.entries()) {
    const shuffledGroup = fisherYatesShuffle(group);
    const count = shuffledGroup.length;
    const groupPhase = Math.random(); // Random start offset within the first interval

    for (let i = 0; i < count; i += 1) {
      const track = shuffledGroup[i]!;
      const jitter = (Math.random() - 0.5) * 0.34;
      const rawPos = (i + groupPhase + jitter) / count;
      const pos = ((rawPos % 1) + 1) % 1;
      weighted.push({ track, artistKey, pos });
    }
  }

  weighted.sort((a, b) => a.pos - b.pos);
  const ordered = weighted.map((entry) => entry.track);

  // Boundary guard: keep first item distinct from pinned track's artist OR previous cycle's last track/artist
  const leadingArtist = pinnedTrack
    ? normalizeArtistKey(pinnedTrack)
    : options.avoidFirstArtist
      ? options.avoidFirstArtist.trim().toLowerCase()
      : null;

  if (ordered.length > 1) {
    const first = ordered[0]!;
    const collidesId = Boolean(options.avoidFirstId && first.id === options.avoidFirstId);
    const collidesArtist = Boolean(
      leadingArtist &&
        !GENERIC_ARTISTS.has(leadingArtist) &&
        normalizeArtistKey(first) === leadingArtist
    );

    if (collidesId || collidesArtist) {
      const swapIdx = ordered.findIndex(
        (candidate, idx) =>
          idx > 0 &&
          candidate.id !== options.avoidFirstId &&
          (!leadingArtist || normalizeArtistKey(candidate) !== leadingArtist)
      );
      if (swapIdx > 0) {
        const tmp = ordered[0]!;
        ordered[0] = ordered[swapIdx]!;
        ordered[swapIdx] = tmp;
      }
    }
  }

  // Gentle adjacent-artist separation pass
  for (let i = 1; i < ordered.length; i += 1) {
    const prevKey = normalizeArtistKey(ordered[i - 1]!);
    const currKey = normalizeArtistKey(ordered[i]!);
    if (prevKey !== currKey) continue;

    for (let j = i + 1; j < ordered.length; j += 1) {
      const candKey = normalizeArtistKey(ordered[j]!);
      if (candKey !== prevKey) {
        const nextOfJ = ordered[j + 1] ? normalizeArtistKey(ordered[j + 1]!) : null;
        if (nextOfJ !== currKey) {
          const tmp = ordered[i]!;
          ordered[i] = ordered[j]!;
          ordered[j] = tmp;
          break;
        }
      }
    }
  }

  const resultIds = ordered.map((t) => t.id);
  return pinnedTrack ? [pinnedTrack.id, ...resultIds] : resultIds;
}
