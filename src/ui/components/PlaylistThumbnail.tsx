import React from 'react';
import { Disc3, FolderOpen, Heart } from 'lucide-react';
import styles from './PlaylistThumbnail.module.css';

export type SystemPlaylistKind = 'all' | 'liked' | 'local';

interface PlaylistThumbnailProps {
  readonly coverUrl?: string;
  readonly customCover?: boolean;
  readonly trackCoverUrls: readonly string[];
  readonly systemKind?: SystemPlaylistKind;
  readonly className?: string;
}

/**
 * Renders a crisp 1:1 thumbnail for any playlist card or dialog preview:
 * - Custom uploaded/picked cover takes priority.
 * - Otherwise builds a 2×2 mosaic (4+ unique covers), 2-panel split (2–3 covers),
 *   single track cover (1 cover), or procedural Swiss sleeve / system emblem fallback.
 */
export const PlaylistThumbnail: React.FC<PlaylistThumbnailProps> = React.memo(
  ({ coverUrl, customCover = false, trackCoverUrls, systemKind, className }) => {
    const uniqueCovers: string[] = [];
    const seen = new Set<string>();
    for (const url of trackCoverUrls) {
      if (!url || seen.has(url)) continue;
      seen.add(url);
      uniqueCovers.push(url);
      if (uniqueCovers.length >= 4) break;
    }

    const renderSystemBadge = (): React.ReactNode => {
      if (!systemKind) return null;
      return (
        <span
          className={`${styles.systemBadge} ${
            systemKind === 'liked' ? styles.systemBadgeLiked : ''
          }`}
          aria-hidden="true"
        >
          {systemKind === 'liked' ? (
            <Heart size={13} strokeWidth={1.8} fill="currentColor" />
          ) : systemKind === 'local' ? (
            <FolderOpen size={13} strokeWidth={1.7} />
          ) : (
            <Disc3 size={13} strokeWidth={1.7} />
          )}
        </span>
      );
    };

    const wrapClass = className ? `${styles.frame} ${className}` : styles.frame;

    if (customCover && coverUrl) {
      return (
        <div className={wrapClass}>
          <img
            src={coverUrl}
            alt=""
            className={styles.singleImg}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
          {renderSystemBadge()}
        </div>
      );
    }

    if (uniqueCovers.length >= 4) {
      return (
        <div className={wrapClass}>
          <div className={styles.mosaicFour}>
            {uniqueCovers.slice(0, 4).map((src, idx) => (
              <img
                key={`${src}-${idx}`}
                src={src}
                alt=""
                className={styles.mosaicImg}
                loading="lazy"
                decoding="async"
                draggable={false}
              />
            ))}
          </div>
          {renderSystemBadge()}
        </div>
      );
    }

    if (uniqueCovers.length >= 2) {
      return (
        <div className={wrapClass}>
          <div className={styles.mosaicTwo}>
            {uniqueCovers.slice(0, 2).map((src, idx) => (
              <img
                key={`${src}-${idx}`}
                src={src}
                alt=""
                className={styles.mosaicImg}
                loading="lazy"
                decoding="async"
                draggable={false}
              />
            ))}
          </div>
          {renderSystemBadge()}
        </div>
      );
    }

    if (uniqueCovers.length === 1) {
      return (
        <div className={wrapClass}>
          <img
            src={uniqueCovers[0]}
            alt=""
            className={styles.singleImg}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
          {renderSystemBadge()}
        </div>
      );
    }

    if (systemKind === 'liked') {
      return (
        <div className={`${wrapClass} ${styles.likedFallback}`}>
          <Heart size={28} strokeWidth={1.5} />
        </div>
      );
    }

    if (coverUrl) {
      return (
        <div className={wrapClass}>
          <img
            src={coverUrl}
            alt=""
            className={styles.singleImg}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
          {renderSystemBadge()}
        </div>
      );
    }

    return (
      <div className={`${wrapClass} ${styles.emptyFallback}`}>
        {systemKind === 'local' ? (
          <FolderOpen size={24} strokeWidth={1.5} />
        ) : (
          <Disc3 size={24} strokeWidth={1.5} />
        )}
      </div>
    );
  }
);
