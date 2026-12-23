import React, { useEffect, useRef, useState } from 'react';
import { Disc3, Loader2, Music2, Search, WifiOff, X } from 'lucide-react';
import { sanitizeTrackMetadata } from '../../services/LyricsService';
import type { LyricsSearchCandidate, LyricsState, Track } from '../../types/player';
import { formatTime } from '../../utils/formatters';
import styles from './LyricsStream.module.css';

interface LyricsStreamProps {
  readonly lyrics: LyricsState;
  readonly track: Track | null;
  readonly currentTime: number;
  readonly isPlaying: boolean;
  readonly onSeekToLine: (timeSec: number) => void;
  readonly onSearchLyrics?: (query: string) => Promise<readonly LyricsSearchCandidate[]>;
  readonly onApplyLyricsCandidate?: (candidate: LyricsSearchCandidate) => void;
  readonly mode?: 'compact' | 'standard' | 'editorial';
}

export const LyricsStream: React.FC<LyricsStreamProps> = ({
  lyrics,
  track,
  currentTime,
  isPlaying,
  onSeekToLine,
  onSearchLyrics,
  onApplyLyricsCandidate,
  mode = 'standard',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const userScrollingUntilRef = useRef<number>(0);
  const scrollRafRef = useRef<number>(0);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<readonly LyricsSearchCandidate[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  // Reset search panel when track changes
  useEffect(() => {
    setSearchOpen(false);
    setResults([]);
    setHasSearched(false);
    if (track) {
      const cleaned = sanitizeTrackMetadata(track.title, track.artist);
      setQuery(cleaned.artist ? `${cleaned.artist} ${cleaned.title}` : cleaned.title);
    } else {
      setQuery('');
    }
  }, [track?.id]);

  // Smooth physics-eased RAF scroll centering (pauses automatically while user manually scrolls)
  useEffect(() => {
    if (lyrics.status !== 'synced' || lyrics.activeLineIndex < 0) {
      return;
    }
    if (Date.now() < userScrollingUntilRef.current) {
      return;
    }
    const container = containerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) {
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const startScroll = container.scrollTop;
    const offsetWithinContainer = activeRect.top - containerRect.top;
    const anchorRatio = mode === 'editorial' ? 0.34 : 0.36;
    const targetScroll = Math.max(
      0,
      startScroll + offsetWithinContainer - containerRect.height * anchorRatio + activeRect.height * 0.5
    );

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || Math.abs(targetScroll - startScroll) < 2) {
      container.scrollTop = targetScroll;
      return;
    }

    window.cancelAnimationFrame(scrollRafRef.current);
    const startTime = performance.now();
    const duration = mode === 'editorial' ? 560 : 380;

    const step = (now: number): void => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Quintic ease-out for silky momentum settle
      const eased = 1 - Math.pow(1 - t, 4);
      container.scrollTop = startScroll + (targetScroll - startScroll) * eased;
      if (t < 1) {
        scrollRafRef.current = window.requestAnimationFrame(step);
      }
    };

    scrollRafRef.current = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(scrollRafRef.current);
  }, [lyrics.activeLineIndex, lyrics.status, lyrics.trackId, mode]);

  const handleManualScrollIntent = (): void => {
    window.cancelAnimationFrame(scrollRafRef.current);
    userScrollingUntilRef.current = Date.now() + 4000;
  };

  const handleSearchSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!onSearchLyrics || !query.trim()) return;
    setSearching(true);
    setHasSearched(true);
    try {
      const found = await onSearchLyrics(query.trim());
      setResults(found);
    } finally {
      setSearching(false);
    }
  };

  const openQuickSearch = async (): Promise<void> => {
    setSearchOpen(true);
    if (onSearchLyrics && query.trim() && results.length === 0) {
      setSearching(true);
      setHasSearched(true);
      try {
        const found = await onSearchLyrics(query.trim());
        setResults(found);
      } finally {
        setSearching(false);
      }
    }
  };

  const renderSearchBar = (): React.ReactNode => {
    if (!searchOpen || !onSearchLyrics || !onApplyLyricsCandidate) return null;
    return (
      <div className={styles.searchPanel}>
        <form className={styles.searchForm} onSubmit={(e) => void handleSearchSubmit(e)}>
          <Search size={14} strokeWidth={1.5} className={styles.searchIcon} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder="Search song name or artist online…"
            aria-label="Search online lyrics"
            className={styles.searchInput}
            autoFocus
          />
          <button type="submit" className={styles.searchSubmit} disabled={searching}>
            {searching ? 'Searching…' : 'Find'}
          </button>
          <button
            type="button"
            className={styles.searchClose}
            onClick={() => setSearchOpen(false)}
            aria-label="Close lyrics search"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </form>

        {hasSearched && (
          <div className={styles.searchResults}>
            {searching ? (
              <div className={styles.searchStatus}>Searching online catalog…</div>
            ) : results.length === 0 ? (
              <div className={styles.searchStatus}>
                No matches — try just the song title without artist or parentheses
              </div>
            ) : (
              results.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  className={styles.resultRow}
                  onClick={() => {
                    onApplyLyricsCandidate(cand);
                    setSearchOpen(false);
                  }}
                >
                  <div className={styles.resultMeta}>
                    <span className={styles.resultTitle}>{cand.trackName}</span>
                    <span className={styles.resultArtist}>
                      {cand.artistName}
                      {cand.albumName ? ` · ${cand.albumName}` : ''}
                    </span>
                  </div>
                  <div className={styles.resultBadges}>
                    {cand.hasSynced && <span className={styles.syncedPill}>Synced</span>}
                    {cand.duration > 0 && (
                      <span className={`${styles.resultDur} tabular`}>
                        {formatTime(cand.duration)}
                      </span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  };

  const renderTopMeta = (): React.ReactNode => (
    <div className={styles.metaBar}>
      <span className={styles.sourceMeta}>{lyrics.sourceLabel}</span>
      {onSearchLyrics && track && (
        <button
          type="button"
          className={styles.fixMatchBtn}
          onClick={() => {
            if (searchOpen) setSearchOpen(false);
            else void openQuickSearch();
          }}
        >
          <Search size={12} strokeWidth={1.5} />
          <span>{searchOpen ? 'Hide search' : 'Search lyrics'}</span>
        </button>
      )}
    </div>
  );

  if (lyrics.status === 'loading') {
    return (
      <div className={styles.wrapper}>
        <div className={styles.emptyState}>
          <Loader2 size={16} strokeWidth={1.5} className={styles.spinIcon} />
          <p className={styles.stateTitle}>Searching online lyrics</p>
          <p className={styles.stateCaption}>Matching title, artist, and duration</p>
        </div>
      </div>
    );
  }

  if (lyrics.status === 'offline') {
    return (
      <div className={styles.wrapper}>
        <div className={styles.emptyState}>
          <WifiOff size={16} strokeWidth={1.5} />
          <p className={styles.stateTitle}>Offline</p>
          <p className={styles.stateCaption}>Connect to the internet to fetch online lyrics</p>
        </div>
      </div>
    );
  }

  if (lyrics.status === 'instrumental') {
    return (
      <div className={styles.wrapper}>
        {renderTopMeta()}
        {renderSearchBar()}
        <div className={styles.emptyState}>
          <Disc3 size={16} strokeWidth={1.5} />
          <p className={styles.stateTitle}>Instrumental</p>
          <p className={styles.stateCaption}>No vocal lines registered for this recording</p>
        </div>
      </div>
    );
  }

  if (lyrics.status === 'plain' && lyrics.plainText) {
    return (
      <div className={styles.wrapper}>
        {renderTopMeta()}
        {renderSearchBar()}
        <div
          ref={containerRef}
          className={`${styles.streamContainer} ${styles[mode]}`}
          onWheel={handleManualScrollIntent}
        >
          <div className={styles.plainLyrics}>{lyrics.plainText}</div>
        </div>
      </div>
    );
  }

  if (lyrics.status !== 'synced' || lyrics.lines.length === 0) {
    return (
      <div className={styles.wrapper}>
        {renderSearchBar()}
        <div className={styles.emptyState}>
          <Music2 size={18} strokeWidth={1.5} />
          <p className={styles.stateTitle}>No automatic lyrics match</p>
          <p className={styles.stateCaption}>
            Search online by song name to attach synced lyrics to this track
          </p>
          {onSearchLyrics && track && !searchOpen && (
            <button
              type="button"
              className={styles.emptySearchBtn}
              onClick={() => void openQuickSearch()}
            >
              <Search size={14} strokeWidth={1.5} />
              <span>Search online lyrics</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Compute live progressive sweep percentage (0..100) for the active lyric line
  const activeIdx = lyrics.activeLineIndex;
  let activeSweepPct = 100;
  if (activeIdx >= 0) {
    const activeLine = lyrics.lines[activeIdx];
    const nextLine = lyrics.lines[activeIdx + 1];
    if (activeLine) {
      const span = nextLine ? Math.max(0.8, nextLine.timeSec - activeLine.timeSec) : 4.5;
      const elapsed = Math.max(0, currentTime - activeLine.timeSec);
      activeSweepPct = Math.max(4, Math.min(100, (elapsed / span) * 100));
    }
  }

  return (
    <div className={styles.wrapper}>
      {renderTopMeta()}
      {renderSearchBar()}

      <div
        ref={containerRef}
        className={`${styles.streamContainer} ${styles[mode]}`}
        onWheel={handleManualScrollIntent}
        onTouchStart={handleManualScrollIntent}
      >
        {/* Subtle waiting-for-vocals interlude indicator before the first line */}
        {mode === 'editorial' && activeIdx < 0 && (
          <div
            className={`${styles.interludeDots} ${isPlaying ? styles.interludeActive : ''}`}
            aria-hidden="true"
          >
            <span />
            <span />
            <span />
          </div>
        )}

        <div className={styles.lyricList} role="list">
          {lyrics.lines.map((line, index) => {
            const isActive = index === activeIdx;
            const isPast = activeIdx >= 0 && index < activeIdx;
            const rawDist = activeIdx >= 0 ? Math.abs(index - activeIdx) : Math.min(index, 3);
            const clampedDist = Math.min(3, rawDist);

            return (
              <button
                key={line.id}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                role="listitem"
                data-dist={clampedDist}
                className={`${styles.lyricRow} ${isActive ? styles.lyricActive : ''} ${
                  isPast ? styles.lyricPast : ''
                }`}
                onClick={() => {
                  userScrollingUntilRef.current = 0;
                  onSeekToLine(line.timeSec);
                }}
                title={`Seek to ${formatTime(line.timeSec)}`}
              >
                {mode === 'editorial' && (
                  <span className={styles.activeRail} aria-hidden="true" />
                )}
                {mode !== 'editorial' && (
                  <span className={`${styles.lyricTime} tabular`}>{formatTime(line.timeSec)}</span>
                )}
                <span
                  className={styles.lyricText}
                  style={
                    isActive && mode === 'editorial'
                      ? ({ '--sweep-pct': `${activeSweepPct.toFixed(1)}%` } as React.CSSProperties)
                      : undefined
                  }
                >
                  {line.text}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
