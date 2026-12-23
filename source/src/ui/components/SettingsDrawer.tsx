import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AudioLines,
  BarChart3,
  Check,
  CloudDownload,
  Disc,
  Disc3,
  Frame,
  Loader2,
  Radio,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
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
  readonly isSyncingOffline: boolean;
  readonly offlineSavedPlaylistCount: number;
  readonly offlineSavedLocalCount: number;
  readonly onChangeTheme: (next: ThemeMode, origin?: ThemeChangeOrigin) => void;
  readonly onChangeAudioVisualizer: (style: AudioVisualizerStyle) => void;
  readonly onChangeMediaVisualizer: (style: MediaVisualizerStyle) => void;
  readonly onChangeIntroPrefs: (patch: Partial<IntroPreferences>) => void;
  readonly onReplayIntro: () => void;
  readonly onSyncOffline: () => void;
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

/**
 * Non-blocking right-anchored Settings drawer so users watch the left deck
 * and Focus stage visualizers update live as they pick styles.
 */
export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  theme,
  visuals,
  introPrefs,
  isSyncingOffline,
  offlineSavedPlaylistCount,
  offlineSavedLocalCount,
  onChangeTheme,
  onChangeAudioVisualizer,
  onChangeMediaVisualizer,
  onChangeIntroPrefs,
  onReplayIntro,
  onSyncOffline,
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
              return (
                <button
                  key={palette.id}
                  type="button"
                  aria-pressed={selected}
                  className={`${styles.themeBtn} ${styles.paletteBtn} ${selected ? styles.themeBtnActive : ''}`}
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

        {/* Local Offline Library & Metadata Sync */}
        <section className={styles.section}>
          <h3 className={styles.sectionHeading}>Offline library &amp; metadata</h3>
          <div className={styles.introStack}>
            <button
              type="button"
              className={styles.replayBtn}
              disabled={isSyncingOffline}
              onClick={onSyncOffline}
            >
              {isSyncingOffline ? (
                <Loader2 size={14} strokeWidth={1.5} className={styles.spinIcon} />
              ) : (
                <CloudDownload size={14} strokeWidth={1.5} />
              )}
              <span>
                {isSyncingOffline ? 'Saving library & lyrics…' : 'Save library, info & lyrics'}
              </span>
            </button>
            <p className={styles.cacheHint}>
              Saves created playlists, custom covers, imported local tracks, artist bios &amp; lyrics locally on this device.
            </p>
            <p className={styles.cacheMeta}>
              Saved locally: {offlineSavedPlaylistCount}{' '}
              {offlineSavedPlaylistCount === 1 ? 'playlist' : 'playlists'} ·{' '}
              {offlineSavedLocalCount}{' '}
              {offlineSavedLocalCount === 1 ? 'local track' : 'local tracks'}
            </p>
          </div>
        </section>

        {/* Beta Status Notice */}
        <section className={styles.section}>
          <div className={styles.betaNote}>
            <span className={styles.betaNoteTag}>Beta · v0.2.0-beta</span>
            <p className={styles.cacheHint}>
              Standalone HTML build — this release is still in beta. Local file persistence, online lyrics/bios, and window controls may vary across browsers.
            </p>
          </div>
        </section>
      </div>
    </aside>,
    document.body
  );
};
