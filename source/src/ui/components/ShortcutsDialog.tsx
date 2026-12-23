import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { ThemeMode } from '../../types/player';
import styles from './ShortcutsDialog.module.css';

interface ShortcutsDialogProps {
  readonly open: boolean;
  readonly theme: ThemeMode;
  readonly onClose: () => void;
}

const SHORTCUT_ITEMS: readonly { keys: readonly string[]; label: string }[] = [
  { keys: ['Space'], label: 'Play or pause' },
  { keys: ['←', '→'], label: 'Seek backward / forward 5s' },
  { keys: ['Shift', '← / →'], label: 'Previous / next track' },
  { keys: ['↑', '↓'], label: 'Volume up / down' },
  { keys: ['M'], label: 'Mute or unmute' },
  { keys: ['F'], label: 'Toggle Focus listening view' },
  { keys: ['E'], label: 'Toggle Tone & EQ panel' },
  { keys: ['L'], label: 'Jump to synchronized lyrics' },
  { keys: [','], label: 'Open visualizer & theme settings' },
  { keys: ['/'], label: 'Focus library search' },
  { keys: ['?'], label: 'Show keyboard shortcuts' },
];

/**
 * Native accessible <dialog> modal following Modern Web Guidance:
 * uses showModal(), native Esc dismissal, <form method="dialog">, and overscroll containment.
 */
export const ShortcutsDialog: React.FC<ShortcutsDialogProps> = ({ open, theme, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.dialog} ${
        theme === 'light'
          ? styles.light
          : theme === 'dark'
            ? styles.dark
            : theme === 'cobalt'
              ? styles.cobalt
              : theme === 'brutalist'
                ? styles.brutalist
                : styles.themed
      }`}
      aria-labelledby="vox-shortcuts-title"
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = '';
        }
        onClose();
      }}
      onClick={(e) => {
        // Light-dismiss when clicking backdrop outside dialog bounds
        const rect = e.currentTarget.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) {
          e.currentTarget.close();
        }
      }}
    >
      <div className={styles.inner}>
        <div className={styles.head}>
          <h1 id="vox-shortcuts-title" className={styles.title}>
            Keyboard shortcuts
          </h1>
          <form method="dialog">
            <button
              type="submit"
              className={styles.closeBtn}
              aria-label="Close keyboard shortcuts"
              autoFocus
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </form>
        </div>

        <ul className={styles.list}>
          {SHORTCUT_ITEMS.map((item) => (
            <li key={item.label} className={styles.row}>
              <span className={styles.label}>{item.label}</span>
              <span className={styles.keys}>
                {item.keys.map((k) => (
                  <kbd key={k} className={styles.keycap}>
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
};
