import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AudioLines,
  BarChart3,
  Check,
  CheckCircle2,
  Disc,
  Disc3,
  Frame,
  Radio,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import { isTauriRuntime } from '../../platform/tauriBridge';
import { THEME_LIST } from '../../styles/themes';
import type {
  AudioVisualizerStyle,
  IntroPreferences,
  MediaVisualizerStyle,
  ThemeChangeOrigin,
  ThemeMode,
  VisualPreferences,
} from '../../types/player';
import styles from './SettingsDrawer.module.css';

interface SettingsDrawerProps {
  readonly open: boolean;
  readonly theme: ThemeMode;
  readonly visuals: VisualPreferences;
  readonly introPrefs: IntroPreferences;
  readonly offlineSavedPlaylistCount: number;
  readonly offlineSavedLocalCount: number;
  readonly onChangeTheme: (next: ThemeMode, origin?: ThemeChangeOrigin) => void;
  readonly onChangeAudioVisualizer: (style: AudioVisualizerStyle) => void;
  readonly onChangeMediaVisualizer: (style: MediaVisualizerStyle) => void;
  readonly onChangeIntroPrefs: (patch: Partial<IntroPreferences>) => void;
  readonly onReplayIntro: () => void;
  readonly onScanDeviceMusic?: () => void;
  readonly onClose: () => void;
}

const MEDIA_OPTIONS: readonly {
  readonly id: MediaVisualizerStyle;
  readonly label: string;
  readonly desc: string;
  readonly icon: React.ReactNode;
}[] = [
  {
    id: 'vinyl-sleeve',
    label: 'Vinyl sleeve',
    desc: 'Sleeve with spinning peeking disc',
    icon: <Disc3 size={16} strokeWidth={1.5} />,
  },
  {
    id: 'turntable',
    label: 'Turntable disc',
    desc: 'Full rotating record with tonearm',
    icon: <Disc size={16} strokeWidth={1.5} />,
  },
  {
    id: 'pulse-halo',
    label: 'Pulse halo',
    desc: '60fps radial frequency ring',
    icon: <Radio size={16} strokeWidth={1.5} />,
  },
  {
    id: 'minimal-frame',
    label: 'Minimal frame',
    desc: 'Pure sleeve with edge progress bar',
    icon: <Frame size={16} strokeWidth={1.5} />,
  },
];

const AUDIO_OPTIONS: readonly {
  readonly id: AudioVisualizerStyle;
  readonly label: string;
  readonly desc: string;
  readonly icon: React.ReactNode;
}[] = [
  {
    id: 'bars',
    label: 'Precision bars',
    desc: 'Architectural peak waveform',
    icon: <AudioLines size={16} strokeWidth={1.5} />,
  },
  {
    id: 'ribbon',
    label: 'Sine ribbon',
    desc: 'Multi-strand harmonic wave',
    icon: <Waves size={16} strokeWidth={1.5} />,
  },
  {
    id: 'spectrum',
    label: 'Spectrum',
    desc: 'Live FFT bars with peak hold',
    icon: <BarChart3 size={16} strokeWidth={1.5} />,
  },
  {
    id: 'oscilloscope',
    label: 'Oscilloscope',
    desc: 'Analog time-domain beam',
    icon: <Activity size={16} strokeWidth={1.5} />,
  },
];

const SpecialThemeEmblem: React.FC<{ readonly kind: 'rose' | 'fish' }> = ({ kind }) => {
  if (kind === 'rose') {
    return (
      <svg
        width="13"
        height="13"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        className={styles.specialBadgeIcon}
      >
        {/* Small leaves */}
        <path d="M9.6 14.4C7 14.5 5 15.8 4.4 17.4C6.5 17.5 8.5 16.5 9.6 14.4Z" fill="#3fa368" />
        <path d="M10.4 14.4C13 14.5 15 15.8 15.6 17.4C13.5 17.5 11.5 16.5 10.4 14.4Z" fill="#2e7d4f" />
        <path d="M10 13.6V17.8" stroke="#3fa368" strokeWidth="1.4" strokeLinecap="round" />
        {/* Outer rose petals */}
        <circle cx="10" cy="8.6" r="5.6" fill="#c8141e" />
        <path
          d="M6.2 6.8C7.1 4.6 9.6 3.7 11.8 4.3C14 4.9 15.4 7.1 14.8 9.5C14.2 12.1 11.7 13.8 9.1 13.4C6.4 13 4.8 10.6 5.4 8.1"
          fill="#e01b24"
        />
        {/* Inner spiral */}
        <path
          d="M10.1 8.6C10.9 8.6 11.5 9.2 11.4 10C11.3 11 10.2 11.6 9.1 11.3C7.7 10.9 7 9.4 7.5 8C8.1 6.3 10.1 5.6 11.8 6.3C13.2 6.9 13.9 8.4 13.5 9.9"
          stroke="#ff8a90"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
        <circle cx="10" cy="8.7" r="1.25" fill="#7a070d" />
      </svg>
    );
  }

  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={styles.specialBadgeIcon}
    >
      {/* Tail fin */}
      <path d="M13.6 10L18.2 6.6V13.4L13.6 10Z" fill="#ffb84d" />
      {/* Top dorsal fin */}
      <path d="M7.6 6.2C9.2 4.3 11.8 4.3 13 6.3L7.6 6.2Z" fill="#ffb84d" />
      {/* Fish body */}
      <path
        d="M2.2 10C3.8 6.6 7.5 5.4 11.2 6.6C13.2 7.2 14.4 8.5 15 10C14.4 11.5 13.2 12.8 11.2 13.4C7.5 14.6 3.8 13.4 2.2 10Z"
        fill="#42d4ff"
      />
      {/* Belly highlight */}
      <path
        d="M4.8 11.3C6.8 12.3 9.4 12.3 11.4 11.4"
        stroke="#b8f1ff"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
      {/* Eye */}
      <circle cx="6.2" cy="9.2" r="1.3" fill="#071426" />
      <circle cx="5.8" cy="8.8" r="0.45" fill="#ffffff" />
    </svg>
  );
};

/**
 * Non-blocking right-anchored Settings drawer so users watch the left deck
 * and Focus stage visualizers update live as they pick styles.
 */
export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  theme,
  visuals,
  introPrefs,
  offlineSavedPlaylistCount,
  offlineSavedLocalCount,
  onChangeTheme,
  onChangeAudioVisualizer,
  onChangeMediaVisualizer,
  onChangeIntroPrefs,
  onReplayIntro,
  onScanDeviceMusic,
  onClose,
}) => {
  const drawerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-settings-trigger="true"]')) {
        return;
      }
      if (drawerRef.current && !drawerRef.current.contains(target)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleThemePick = (next: ThemeMode, e: React.MouseEvent<HTMLButtonElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX > 0 ? e.clientX : rect.left + rect.width / 2;
    const y = e.clientY > 0 ? e.clientY : rect.top + rect.height / 2;
    onChangeTheme(next, { x, y });
  };

  return createPortal(
    <aside
      ref={drawerRef}
      className={`${styles.drawer} ${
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
      aria-label="Appearance and visualizer settings"
    >
      <div className={styles.header}>
        <div>
          <h2 className={styles.title}>Settings</h2>
          <p className={styles.subtitle}>Applies to deck and Focus view</p>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close settings"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>

      <div className={styles.body}>
        {/* Media Visualizer Section */}
        <section className={styles.section}>
          <h3 className={styles.sectionHeading}>Media visualizer</h3>
          <div className={styles.optionGrid}>
            {MEDIA_OPTIONS.map((opt) => {
              const selected = visuals.mediaVisualizer === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  className={`${styles.optionCard} ${selected ? styles.optionCardActive : ''}`}
                  onClick={() => onChangeMediaVisualizer(opt.id)}
                >
                  <div className={styles.optionTop}>
                    <span className={styles.optionIcon}>{opt.icon}</span>
                    {selected && <Check size={14} strokeWidth={1.75} className={styles.checkIcon} />}
                  </div>
                  <span className={styles.optionLabel}>{opt.label}</span>
                  <span className={styles.optionDesc}>{opt.desc}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Audio Visualizer Section */}
        <section className={styles.section}>
          <h3 className={styles.sectionHeading}>Audio visualizer</h3>
          <div className={styles.optionGrid}>
            {AUDIO_OPTIONS.map((opt) => {
              const selected = visuals.audioVisualizer === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  className={`${styles.optionCard} ${selected ? styles.optionCardActive : ''}`}
                  onClick={() => onChangeAudioVisualizer(opt.id)}
                >
                  <div className={styles.optionTop}>
                    <span className={styles.optionIcon}>{opt.icon}</span>
                    {selected && <Check size={14} strokeWidth={1.75} className={styles.checkIcon} />}
                  </div>
                  <span className={styles.optionLabel}>{opt.label}</span>
                  <span className={styles.optionDesc}>{opt.desc}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Surface Theme / Color Palette Section */}
        <section className={styles.section}>
          <h3 className={styles.sectionHeading}>Color palette</h3>
          <div className={styles.themeRow}>
            {THEME_LIST.map((palette) => {
              const selected = theme === palette.id;
              const isSpecial = palette.specialBadge !== undefined;
              const specialStyle = isSpecial
                ? ({
                    '--special-accent': palette.accent,
                    '--special-accent-rgb': palette.accentRgb,
                    '--special-badge-bg': palette.bgCard,
                  } as React.CSSProperties)
                : undefined;
              return (
                <button
                  key={palette.id}
                  type="button"
                  aria-pressed={selected}
                  style={specialStyle}
                  className={`${styles.themeBtn} ${styles.paletteBtn} ${
                    isSpecial ? styles.specialPaletteBtn : ''
                  } ${palette.id === 'blue-reef' ? styles.blueReefPaletteBtn : ''} ${
                    selected ? styles.themeBtnActive : ''
                  }`}
                  onClick={(e) => handleThemePick(palette.id, e)}
                >
                  <span className={styles.swatchGroup} aria-hidden="true">
                    <span
                      className={styles.swatchDot}
                      style={{ backgroundColor: palette.bgPage }}
                    />
                    <span
                      className={styles.swatchDot}
                      style={{ backgroundColor: palette.accent }}
                    />
                  </span>
                  <span className={styles.paletteLabel}>{palette.label}</span>
                  {palette.specialBadge && (
                    <span
                      className={`${styles.specialBadge} ${
                        palette.specialBadge === 'rose'
                          ? styles.specialBadgeRose
                          : styles.specialBadgeFish
                      }`}
                      aria-hidden="true"
                      title="Special theme"
                    >
                      <SpecialThemeEmblem kind={palette.specialBadge} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Opening Intro Section */}
        <section className={styles.section}>
          <h3 className={styles.sectionHeading}>Opening intro</h3>
          <div className={styles.introStack}>
            <div className={styles.themeRow}>
              <button
                type="button"
                aria-pressed={introPrefs.playOnLaunch}
                className={`${styles.themeBtn} ${introPrefs.playOnLaunch ? styles.themeBtnActive : ''}`}
                onClick={() => onChangeIntroPrefs({ playOnLaunch: !introPrefs.playOnLaunch })}
              >
                <Sparkles size={15} strokeWidth={1.5} />
                <span>On launch</span>
              </button>
              <button
                type="button"
                aria-pressed={introPrefs.soundEnabled}
                className={`${styles.themeBtn} ${introPrefs.soundEnabled ? styles.themeBtnActive : ''}`}
                onClick={() => onChangeIntroPrefs({ soundEnabled: !introPrefs.soundEnabled })}
              >
                {introPrefs.soundEnabled ? (
                  <Volume2 size={15} strokeWidth={1.5} />
                ) : (
                  <VolumeX size={15} strokeWidth={1.5} />
                )}
                <span>Intro SFX</span>
              </button>
            </div>
            <button
              type="button"
              className={styles.replayBtn}
              onClick={() => {
                onClose();
                onReplayIntro();
              }}
            >
              <RotateCcw size={14} strokeWidth={1.5} />
              <span>Replay opening</span>
            </button>
          </div>
        </section>

        {/* Local Auto-Save Status */}
        <section className={styles.section}>
          <h3 className={styles.sectionHeading}>Local auto-save</h3>
          <div className={styles.introStack}>
            <div className={styles.autoSaveStatus}>
              <CheckCircle2 size={14} strokeWidth={1.5} className={styles.autoSaveIcon} />
              <span>Auto-saved locally on this device</span>
            </div>
            <p className={styles.cacheHint}>
              Playlists, custom covers, imported tracks, artist info &amp; synced lyrics save automatically on your device.
            </p>
            <p className={styles.cacheMeta}>
              Saved locally: {offlineSavedPlaylistCount}{' '}
              {offlineSavedPlaylistCount === 1 ? 'playlist' : 'playlists'} ·{' '}
              {offlineSavedLocalCount}{' '}
              {offlineSavedLocalCount === 1 ? 'local track' : 'local tracks'}
            </p>
            {onScanDeviceMusic && isTauriRuntime() && (
              <button
                type="button"
                className={styles.replayBtn}
                onClick={() => {
                  onClose();
                  onScanDeviceMusic();
                }}
              >
                <RefreshCw size={14} strokeWidth={1.5} />
                <span>Scan device music</span>
              </button>
            )}
          </div>
        </section>
      </div>
    </aside>,
    document.body
  );
};
