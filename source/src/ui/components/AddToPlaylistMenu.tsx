import React, { useEffect, useRef, useState } from 'react';
import { Check, ListPlus, Plus } from 'lucide-react';
import type { Playlist, ThemeMode } from '../../types/player';
import styles from './AddToPlaylistMenu.module.css';

interface AddToPlaylistMenuProps {
  readonly trackId: string;
  readonly trackTitle: string;
  readonly playlists: readonly Playlist[];
  readonly onAddTrack: (playlistId: string, trackId: string) => void;
  readonly onCreatePlaylist: (name?: string) => Playlist;
  readonly tone?: ThemeMode;
  readonly align?: 'right' | 'left';
}

export const AddToPlaylistMenu: React.FC<AddToPlaylistMenuProps> = ({
  trackId,
  trackTitle,
  playlists,
  onAddTrack,
  onCreatePlaylist,
  tone = 'dark',
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const editablePlaylists = playlists.filter((p) => !p.isSystem);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={styles.wrap}>
      <button
        type="button"
        className={`${styles.trigger} ${open ? styles.triggerOpen : ''}`}
        aria-label={`Add ${trackTitle} to playlist`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title="Add to playlist"
      >
        <ListPlus size={15} strokeWidth={1.5} />
      </button>

      {open && (
        <div
          role="menu"
          className={`${styles.menu} ${
            tone === 'light'
              ? styles.light
              : tone === 'dark'
                ? styles.dark
                : tone === 'cobalt'
                  ? styles.cobalt
                  : tone === 'brutalist'
                    ? styles.brutalist
                    : styles.themed
          } ${align === 'left' ? styles.alignLeft : styles.alignRight}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className={styles.menuHeading}>Add to playlist</div>
          <div className={styles.menuItems}>
            {editablePlaylists.map((pl) => {
              const hasTrack = pl.trackIds.includes(trackId);
              return (
                <button
                  key={pl.id}
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={() => {
                    onAddTrack(pl.id, trackId);
                    setOpen(false);
                  }}
                >
                  <span className={styles.itemName}>{pl.name}</span>
                  {hasTrack && <Check size={14} strokeWidth={1.75} className={styles.checkIcon} />}
                </button>
              );
            })}
          </div>
          <div className={styles.menuDivider} />
          <button
            type="button"
            role="menuitem"
            className={`${styles.menuItem} ${styles.createItem}`}
            onClick={() => {
              const created = onCreatePlaylist();
              onAddTrack(created.id, trackId);
              setOpen(false);
            }}
          >
            <Plus size={14} strokeWidth={1.5} />
            <span>New playlist</span>
          </button>
        </div>
      )}
    </div>
  );
};
