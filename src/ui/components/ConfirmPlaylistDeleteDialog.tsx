import React, { useEffect, useId, useRef } from 'react';
import { Trash2 } from 'lucide-react';
import type { Playlist, ThemeMode } from '../../types/player';
import styles from './ConfirmPlaylistDeleteDialog.module.css';

interface ConfirmPlaylistDeleteDialogProps {
  readonly playlist: Playlist | null;
  readonly trackCount: number;
  readonly theme: ThemeMode;
  readonly onConfirm: (playlistId: string) => void;
  readonly onClose: () => void;
}

/**
 * Native accessible <dialog> confirmation modal preventing accidental playlist removal.
 * Focuses the safe Cancel action by default and uses <form method="dialog"> returnValue.
 */
export const ConfirmPlaylistDeleteDialog: React.FC<ConfirmPlaylistDeleteDialogProps> = ({
  playlist,
  trackCount,
  theme,
  onConfirm,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const open = playlist !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light-dismiss backdrop fallback when native closedby="any" is unavailable
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent): boolean => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    const onPointerDown = (e: PointerEvent): void => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [open]);

  const themeClass =
    theme === 'light'
      ? styles.light
      : theme === 'dark'
        ? styles.dark
        : theme === 'cobalt'
          ? styles.cobalt
          : theme === 'brutalist'
            ? styles.brutalist
            : styles.themed;

  const trackLabel = `${trackCount} ${trackCount === 1 ? 'track' : 'tracks'}`;

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.dialog} ${themeClass}`}
      aria-labelledby={titleId}
      aria-describedby={descId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={() => {
        const dialog = dialogRef.current;
        const result = dialog?.returnValue ?? '';
        if (dialog) {
          dialog.returnValue = '';
        }
        if (result === 'delete' && playlist) {
          onConfirm(playlist.id);
        }
        onClose();
      }}
    >
      <div className={styles.body}>
        <div className={styles.iconWrap} aria-hidden="true">
          <Trash2 size={18} strokeWidth={1.6} />
        </div>
        <div className={styles.copy}>
          <h1 id={titleId} className={styles.title}>
            Delete &ldquo;{playlist?.name ?? 'playlist'}&rdquo;?
          </h1>
          <p id={descId} className={styles.description}>
            This removes the playlist ({trackLabel}). Your audio files stay safe in All tracks.
          </p>
        </div>
      </div>

      <form method="dialog" className={styles.actions}>
        <button type="submit" value="cancel" className={styles.cancelBtn} autoFocus>
          Cancel
        </button>
        <button type="submit" value="delete" className={styles.deleteBtn}>
          Delete playlist
        </button>
      </form>
    </dialog>
  );
};
