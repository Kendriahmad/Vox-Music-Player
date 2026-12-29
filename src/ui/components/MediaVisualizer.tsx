import React from 'react';
import type { AudioEngine } from '../../audio/AudioEngine';
import { isDarkTheme } from '../../styles/themes';
import type { MediaVisualizerStyle, ThemeMode, Track } from '../../types/player';
import { RadialHaloCanvas } from './AudioVisualizers';
import styles from './MediaVisualizer.module.css';

interface MediaVisualizerProps {
  readonly engine: AudioEngine;
  readonly style: MediaVisualizerStyle;
  readonly track: Track | null;
  readonly isPlaying: boolean;
  readonly progressRatio: number;
  readonly theme: ThemeMode;
  readonly size?: 'deck' | 'focus';
}

/**
 * Four distinct Swiss-minimalist Media Visualizers for the deck & Focus stage:
 * 1. vinyl-sleeve: Square album sleeve + visibly spinning vinyl disc gliding out on play
 * 2. turntable: Full rotating album vinyl platter with pivoting Braun tonearm
 * 3. pulse-halo: Floating cover framed by a 60fps radial frequency halo
 * 4. minimal-frame: Pure architectural sleeve with integrated edge progress hairline
 */
export const MediaVisualizer: React.FC<MediaVisualizerProps> = React.memo(
  ({ engine, style, track, isPlaying, progressRatio, theme, size = 'deck' }) => {
  const isLarge = size === 'focus';
  const isDark = isDarkTheme(theme);

  if (style === 'turntable') {
    return (
      <div className={`${styles.turntableStage} ${isLarge ? styles.stageLarge : ''}`}>
        <div className={styles.platterWell}>
          <div
            className={`${styles.fullRecord} ${isPlaying ? styles.recordSpinning : ''}`}
          >
            <div className={styles.recordSheen} aria-hidden="true" />
            <div className={styles.recordGrooves} aria-hidden="true" />
            <div className={styles.recordArtDisk}>
              {track ? (
                <img
                  key={track.id}
                  src={track.coverUrl}
                  alt={`${track.album} record label`}
                  className={styles.recordArtImg}
                  draggable={false}
                />
              ) : (
                <div className={styles.artEmpty}>VOX</div>
              )}
              <span className={styles.centerPin} aria-hidden="true" />
            </div>
          </div>
        </div>

        {/* Minimalist pivoting Braun tonearm */}
        <div
          className={`${styles.tonearmPivot} ${isPlaying ? styles.tonearmEngaged : ''}`}
          aria-hidden="true"
        >
          <span className={styles.tonearmBase} />
          <span className={styles.tonearmShaft} />
          <span className={styles.tonearmHead} />
        </div>
      </div>
    );
  }

  if (style === 'pulse-halo') {
    return (
      <div className={`${styles.haloStage} ${isLarge ? styles.haloStageLarge : ''}`}>
        <RadialHaloCanvas
          engine={engine}
          baseColor={isDark ? 'rgba(244, 241, 234, 0.24)' : 'rgba(18, 18, 18, 0.18)'}
          accentColor={
            theme === 'crimson-bloom'
              ? '#E01B24'
              : theme === 'blue-reef'
                ? '#42D4FF'
                : isDark
                  ? '#E05336'
                  : '#D94326'
          }
          className={styles.haloCanvas}
        />
        <div className={`${styles.haloArtFrame} ${isPlaying ? styles.haloArtPlaying : ''}`}>
          {track ? (
            <img
              key={track.id}
              src={track.coverUrl}
              alt={`${track.album} cover`}
              className={styles.artImg}
              draggable={false}
            />
          ) : (
            <div className={styles.artEmpty}>VOX</div>
          )}
        </div>
      </div>
    );
  }

  if (style === 'minimal-frame') {
    return (
      <div className={`${styles.minimalStage} ${isLarge ? styles.stageLarge : ''}`}>
        <div className={styles.minimalFrame}>
          {track ? (
            <img
              key={track.id}
              src={track.coverUrl}
              alt={`${track.album} cover`}
              className={styles.artImg}
              draggable={false}
            />
          ) : (
            <div className={styles.artEmpty}>VOX</div>
          )}
          <div className={styles.minimalEdgeTrack} aria-hidden="true">
            <div
              className={styles.minimalEdgeFill}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressRatio))})` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Default: vinyl-sleeve with visibly rotating conic-sheen vinyl platter
  return (
    <div className={`${styles.vinylStage} ${isLarge ? styles.vinylStageLarge : ''}`}>
      <div
        className={`${styles.vinylSlide} ${isPlaying ? styles.vinylSlideOut : ''}`}
        aria-hidden="true"
      >
        <div className={`${styles.vinylPlatter} ${isPlaying ? styles.vinylPlatterSpinning : ''}`}>
          <div className={styles.vinylAnisotropicSheen} />
          <div className={styles.vinylGrooves} />
          <span className={styles.vinylRimDot} />
          <span className={styles.vinylRimDotOpp} />
          <div className={styles.vinylCenterLabel}>
            <span className={styles.vinylSpindle} />
          </div>
        </div>
      </div>

      <div className={`${styles.sleeveFrame} ${isPlaying ? styles.sleeveFramePlaying : ''}`}>
        {track ? (
          <img
            key={track.id}
            src={track.coverUrl}
            alt={`${track.album} cover`}
            className={styles.artImg}
            decoding="async"
            draggable={false}
          />
        ) : (
          <div className={styles.artEmpty}>VOX</div>
        )}
      </div>
    </div>
  );
});
