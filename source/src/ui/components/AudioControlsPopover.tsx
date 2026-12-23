import React, { useEffect, useState } from 'react';
import { Clock, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { EQ_PRESETS } from '../../audio/AudioEngine';
import type { EqBandId, EqPresetId, EqSettings, ThemeMode } from '../../types/player';
import { RangeSlider } from './RangeSlider';
import styles from './AudioControlsPopover.module.css';

interface AudioControlsPopoverProps {
  readonly eq: EqSettings;
  readonly playbackRate: number;
  readonly sleepTimerEndsAt: number | null;
  readonly theme: ThemeMode;
  readonly onSetEqBand: (band: EqBandId, db: number) => void;
  readonly onApplyEqPreset: (preset: Exclude<EqPresetId, 'custom'>) => void;
  readonly onSetPlaybackRate: (rate: number) => void;
  readonly onSetSleepTimer: (minutes: number | null) => void;
  readonly onClose: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;
const TIMER_OPTIONS: readonly { label: string; minutes: number | null }[] = [
  { label: 'Off', minutes: null },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '60m', minutes: 60 },
];

function formatDb(val: number): string {
  if (val > 0) return `+${val.toFixed(1)}`;
  return val.toFixed(1);
}

export const AudioControlsPopover: React.FC<AudioControlsPopoverProps> = ({
  eq,
  playbackRate,
  sleepTimerEndsAt,
  theme,
  onSetEqBand,
  onApplyEqPreset,
  onSetPlaybackRate,
  onSetSleepTimer,
  onClose,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (sleepTimerEndsAt === null) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt]);

  const remainingMin =
    sleepTimerEndsAt !== null ? Math.max(0, Math.ceil((sleepTimerEndsAt - nowMs) / 60_000)) : null;

  const presetKeys = Object.keys(EQ_PRESETS) as Array<Exclude<EqPresetId, 'custom'>>;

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

  return (
    <div
      className={`${styles.panel} ${themeClass}`}
      role="region"
      aria-label="Equalizer and audio controls"
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <SlidersHorizontal size={14} strokeWidth={1.5} />
          <span className={styles.title}>Equalizer &amp; playback</span>
        </div>
        <div className={styles.headerRight}>
          <button
            type="button"
            className={styles.resetBtn}
            onClick={() => {
              onApplyEqPreset('flat');
              onSetPlaybackRate(1);
              onSetSleepTimer(null);
            }}
            title="Reset all audio controls"
          >
            <RotateCcw size={12} strokeWidth={1.5} />
            <span>Reset</span>
          </button>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close audio controls"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Presets */}
      <div className={styles.section}>
        <div className={styles.presetRow}>
          {presetKeys.map((key) => {
            const preset = EQ_PRESETS[key];
            const isSelected = eq.preset === key;
            return (
              <button
                key={key}
                type="button"
                className={`${styles.pillBtn} ${isSelected ? styles.pillBtnActive : ''}`}
                onClick={() => onApplyEqPreset(key)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5-Band Hardware Equalizer Sliders */}
      <div className={styles.bandsGroup}>
        {(
          [
            { key: 'subBass', label: 'Sub-Bass', freq: '60 Hz', value: eq.subBass },
            { key: 'bass', label: 'Bass', freq: '230 Hz', value: eq.bass },
            { key: 'mid', label: 'Mid', freq: '910 Hz', value: eq.mid },
            { key: 'presence', label: 'High-Mid', freq: '3.6 kHz', value: eq.presence },
            { key: 'treble', label: 'Treble', freq: '14 kHz', value: eq.treble },
          ] as const
        ).map((band) => (
          <div key={band.key} className={styles.bandRow}>
            <div className={styles.bandMeta}>
              <span className={styles.bandName}>{band.label}</span>
              <span className={`${styles.bandFreq} tabular`}>{band.freq}</span>
            </div>
            <div className={styles.bandSlider}>
              <RangeSlider
                ariaLabel={`${band.label} equalizer band`}
                ariaValueText={`${formatDb(band.value)} dB`}
                min={-12}
                max={12}
                step={0.5}
                value={band.value}
                onChange={(v) => onSetEqBand(band.key, v)}
              />
            </div>
            <span className={`${styles.bandVal} tabular`}>{formatDb(band.value)} dB</span>
          </div>
        ))}
      </div>

      <div className={styles.divider} />

      {/* Speed & Sleep Timer */}
      <div className={styles.bottomControls}>
        <div className={styles.controlBlock}>
          <span className={styles.controlLabel}>Speed</span>
          <div className={styles.segmented}>
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                className={`${styles.segBtn} ${playbackRate === rate ? styles.segBtnActive : ''}`}
                onClick={() => onSetPlaybackRate(rate)}
              >
                <span className="tabular">{rate}×</span>
              </button>
            ))}
          </div>
        </div>

        <div className={styles.controlBlock}>
          <div className={styles.timerLabelRow}>
            <span className={styles.controlLabel}>
              <Clock size={12} strokeWidth={1.5} />
              <span>Sleep timer</span>
            </span>
            {remainingMin !== null && (
              <span className={`${styles.timerActiveText} tabular`}>{remainingMin}m left</span>
            )}
          </div>
          <div className={styles.segmented}>
            {TIMER_OPTIONS.map((opt) => {
              const active =
                (opt.minutes === null && sleepTimerEndsAt === null) ||
                (opt.minutes !== null &&
                  remainingMin !== null &&
                  Math.abs(remainingMin - opt.minutes) <= 1);
              return (
                <button
                  key={opt.label}
                  type="button"
                  className={`${styles.segBtn} ${active ? styles.segBtnActive : ''}`}
                  onClick={() => onSetSleepTimer(opt.minutes)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
