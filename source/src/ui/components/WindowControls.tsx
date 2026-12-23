import React from 'react';
import { Minus, Square, X } from 'lucide-react';
import {
  closeAppWindow,
  minimizeAppWindow,
  toggleMaximizeAppWindow,
} from '../../platform/tauriBridge';
import { isDarkTheme } from '../../styles/themes';
import type { ThemeMode } from '../../types/player';
import styles from './WindowControls.module.css';

interface WindowControlsProps {
  readonly onPreviewNotice: (message: string) => void;
  readonly tone?: ThemeMode;
}

export const WindowControls: React.FC<WindowControlsProps> = ({
  onPreviewNotice,
  tone = 'dark',
}) => {
  const handleMinimize = async (): Promise<void> => {
    const handled = await minimizeAppWindow();
    if (!handled) {
      onPreviewNotice('Minimize requires the desktop Tauri window');
    }
  };

  const handleMaximize = async (): Promise<void> => {
    await toggleMaximizeAppWindow();
  };

  const handleClose = async (): Promise<void> => {
    const handled = await closeAppWindow();
    if (!handled) {
      onPreviewNotice('Close requires the desktop Tauri window');
    }
  };

  return (
    <div
      className={`${styles.controls} ${
        isDarkTheme(tone) ? styles.dark : styles.light
      }`}
      aria-label="Window controls"
    >
      <button
        type="button"
        className={styles.btn}
        onClick={() => void handleMinimize()}
        aria-label="Minimize window"
      >
        <Minus size={14} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        className={styles.btn}
        onClick={() => void handleMaximize()}
        aria-label="Toggle fullscreen window"
      >
        <Square size={12} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        className={`${styles.btn} ${styles.closeBtn}`}
        onClick={() => void handleClose()}
        aria-label="Close window"
      >
        <X size={14} strokeWidth={1.5} />
      </button>
    </div>
  );
};
