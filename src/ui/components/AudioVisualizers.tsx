import React, { useEffect, useRef } from 'react';
import type { AudioEngine } from '../../audio/AudioEngine';
import type { AudioVisualizerStyle } from '../../types/player';

interface AudioVisualizerProps {
  readonly engine: AudioEngine;
  readonly style: AudioVisualizerStyle;
  readonly peaks: readonly number[];
  readonly progressRatio: number;
  readonly hoverRatio?: number | null;
  readonly playedColor: string;
  readonly previewColor: string;
  readonly unplayedColor: string;
  readonly accentColor: string;
  readonly rosebudHead?: boolean;
  readonly className?: string;
}

/**
 * Unified 60fps minimalist Audio Visualizer canvas supporting 4 distinct styles:
 * - bars: Swiss precision bar waveform split at the playhead
 * - ribbon: Multi-strand harmonic sine ribbon with progress rail
 * - spectrum: Mirrored live FFT frequency spectrum with vermilion peak-hold ticks
 * - oscilloscope: Clean Braun/Tektronix analog time-domain trace
 *
 * Battery & CPU optimized: pauses rAF when hidden, off-screen, or paused & settled,
 * and redraws single frames on seek/hover/resize changes.
 */
export const AudioVisualizer: React.FC<AudioVisualizerProps> = React.memo(
  ({
    engine,
    style,
    peaks,
    progressRatio,
    hoverRatio = null,
    playedColor,
    previewColor,
    unplayedColor,
    accentColor,
    rosebudHead = false,
    className,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const progressRef = useRef(progressRatio);
    const hoverRef = useRef<number | null>(hoverRatio);
    const scheduleDrawRef = useRef<(() => void) | null>(null);
    progressRef.current = progressRatio;
    hoverRef.current = hoverRatio;

    useEffect(() => {
      scheduleDrawRef.current?.();
    }, [progressRatio, hoverRatio]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let rafId = 0;
      let isRunning = false;
      let isVisible = true;
      let settleFrames = 0;
      let phase = 0;
      let smoothEnergy = 0;
      let smoothBass = 0;
      let dpr = Math.min(window.innerWidth <= 768 ? 1.5 : 2, window.devicePixelRatio || 1);

      const specBars = 48;
      const smoothSpec = new Float32Array(specBars);
      const peakHold = new Float32Array(specBars);

      const stopLoop = (): void => {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        isRunning = false;
      };

      const drawProgressRail = (
        w: number,
        h: number,
        scale: number,
        playheadX: number,
        hoverX: number | null
      ): void => {
        const railY = h - 2.5 * scale;
        const railH = 2 * scale;
        ctx.fillStyle = unplayedColor;
        ctx.fillRect(0, railY, w, railH);
        if (hoverX !== null && hoverX > playheadX) {
          ctx.fillStyle = previewColor;
          ctx.fillRect(playheadX, railY, hoverX - playheadX, railH);
        }
        ctx.fillStyle = accentColor;
        ctx.fillRect(0, railY, playheadX, railH);
      };

      const drawFrame = (): boolean => {
        const w = canvas.width;
        const h = canvas.height;
        if (w <= 0 || h <= 0) return false;

        ctx.clearRect(0, 0, w, h);

        const playing = engine.getSnapshot().isPlaying;
        const metrics = engine.readMetrics();
        const targetEnergy = playing ? Math.max(0.06, metrics.rms) : 0.015;
        const targetBass = playing ? Math.max(0.05, metrics.bass) : 0.01;
        smoothEnergy += (targetEnergy - smoothEnergy) * 0.16;
        smoothBass += (targetBass - smoothBass) * 0.14;
        phase += playing ? 1 : 0.15;

        const ratio = Math.max(0, Math.min(1, progressRef.current));
        const playheadX = ratio * w;
        const hRatio = hoverRef.current;
        const hoverX = hRatio !== null ? Math.max(0, Math.min(1, hRatio)) * w : null;

        if (style === 'bars') {
          const count = peaks.length || 64;
          const gap = Math.max(2 * dpr, (w / count) * 0.36);
          const barW = Math.max(1.5 * dpr, (w - gap * (count - 1)) / count);

          for (let i = 0; i < count; i++) {
            const base = peaks[i] ?? 0.3;
            const barCenter = i * (barW + gap) + barW * 0.5;
            const distFromHead = Math.abs(barCenter - playheadX) / Math.max(1, w * 0.14);
            const liveBoost =
              playing && distFromHead < 1
                ? (1 - distFromHead) * (smoothEnergy * 0.38 + smoothBass * 0.24)
                : 0;
            const heightNorm = Math.min(1, Math.max(0.1, base + liveBoost));
            const barH = Math.max(3 * dpr, heightNorm * (h - 6 * dpr));
            const x = i * (barW + gap);
            const y = (h - barH) * 0.5;

            if (barCenter <= playheadX) {
              ctx.fillStyle = playedColor;
            } else if (hoverX !== null && barCenter <= hoverX) {
              ctx.fillStyle = previewColor;
            } else {
              ctx.fillStyle = unplayedColor;
            }
            ctx.fillRect(x, y, barW, barH);
          }

          if (hoverX !== null) {
            ctx.fillStyle = previewColor;
            ctx.fillRect(
              Math.max(0, Math.min(w - 1 * dpr, hoverX)),
              2 * dpr,
              1 * dpr,
              h - 4 * dpr
            );
          }
          const headX = Math.max(4 * dpr, Math.min(w - 4 * dpr, playheadX));
          ctx.fillStyle = accentColor;
          ctx.fillRect(
            headX - 0.75 * dpr,
            rosebudHead ? 5 * dpr : 0,
            1.5 * dpr,
            rosebudHead ? h - 5 * dpr : h
          );
          if (rosebudHead) {
            ctx.save();
            ctx.translate(headX, 4.5 * dpr);
            ctx.fillStyle = accentColor;
            ctx.strokeStyle = playedColor;
            ctx.lineWidth = 0.9 * dpr;
            ctx.beginPath();
            ctx.arc(0, 0, 3.6 * dpr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        } else if (style === 'ribbon') {
          const timeData = engine.readTimeDomainData();
          const midY = (h - 6 * dpr) * 0.5;

          ctx.beginPath();
          ctx.strokeStyle = unplayedColor;
          ctx.lineWidth = 1 * dpr;
          ctx.moveTo(0, midY);
          ctx.lineTo(w, midY);
          ctx.stroke();

          const strands = [
            { color: unplayedColor, width: 1.2, freq: 2.0, speed: -0.025, amp: 0.72 },
            { color: playedColor, width: 1.4, freq: 2.6, speed: 0.036, amp: 0.92 },
            { color: accentColor, width: 1.5, freq: 1.7, speed: 0.024, amp: 0.65 },
          ] as const;

          const points = 84;
          for (let s = 0; s < strands.length; s++) {
            const strand = strands[s]!;
            ctx.beginPath();
            ctx.strokeStyle = strand.color;
            ctx.lineWidth = strand.width * dpr;

            for (let i = 0; i <= points; i++) {
              const u = i / points;
              const x = u * w;
              const env = Math.pow(Math.sin(u * Math.PI), 1.4);
              const idx = Math.min(timeData.length - 1, Math.floor(u * (timeData.length - 1)));
              const raw = ((timeData[idx] ?? 128) - 128) / 128;
              const carrier = Math.sin(
                u * Math.PI * 2 * strand.freq + phase * strand.speed + s * 1.3
              );
              const maxAmp = (h - 10 * dpr) * 0.44 * strand.amp;
              const y = midY + env * maxAmp * (carrier * (0.18 + smoothBass * 0.8) + raw * 0.52);
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          drawProgressRail(w, h, dpr, playheadX, hoverX);
        } else if (style === 'spectrum') {
          const freq = engine.readFrequencyData();
          const plotH = h - 7 * dpr;
          const gap = Math.max(2 * dpr, (w / specBars) * 0.34);
          const barW = Math.max(2 * dpr, (w - gap * (specBars - 1)) / specBars);
          const half = Math.floor(specBars / 2);

          for (let i = 0; i < specBars; i++) {
            const dist = Math.abs(i - half) / Math.max(1, half);
            const bin = Math.min(freq.length - 1, Math.floor(2 + Math.pow(dist, 1.35) * 165));
            const raw = playing ? (freq[bin] ?? 0) / 255 : 0.04;
            const target = Math.max(0.05, raw * (1 - dist * 0.2));
            const prev = smoothSpec[i] ?? 0.05;
            const val = prev + (target - prev) * 0.24;
            smoothSpec[i] = val;

            const curPeak = peakHold[i] ?? 0.05;
            const nextPeak = val >= curPeak ? val : Math.max(val, curPeak - 0.012);
            peakHold[i] = nextPeak;

            const barH = Math.max(2 * dpr, val * (plotH - 4 * dpr));
            const x = i * (barW + gap);
            const y = plotH - barH;
            const center = x + barW * 0.5;

            ctx.fillStyle = center <= playheadX ? playedColor : unplayedColor;
            ctx.fillRect(x, y, barW, barH);

            const peakY = Math.max(0, plotH - nextPeak * (plotH - 4 * dpr) - 2 * dpr);
            ctx.fillStyle = val > 0.38 || center <= playheadX ? accentColor : previewColor;
            ctx.fillRect(x, peakY, barW, 1.5 * dpr);
          }

          drawProgressRail(w, h, dpr, playheadX, hoverX);
        } else {
          const timeData = engine.readTimeDomainData();
          const plotH = h - 6 * dpr;
          const midY = plotH * 0.5;

          ctx.fillStyle = unplayedColor;
          const tickCount = 16;
          for (let t = 0; t <= tickCount; t++) {
            const tx = (t / tickCount) * w;
            const tickH = t % 4 === 0 ? 6 * dpr : 3 * dpr;
            ctx.fillRect(tx, midY - tickH * 0.5, 1 * dpr, tickH);
          }

          const samples = 112;
          ctx.beginPath();
          ctx.strokeStyle = playedColor;
          ctx.lineWidth = 1.6 * dpr;
          for (let i = 0; i <= samples; i++) {
            const u = i / samples;
            const x = u * w;
            const env = Math.pow(Math.sin(u * Math.PI), 0.65);
            const idx = Math.min(timeData.length - 1, Math.floor(u * (timeData.length - 1)));
            const raw = ((timeData[idx] ?? 128) - 128) / 128;
            const y = midY + raw * env * (plotH * 0.48) * (playing ? 1.25 : 0.35);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          const headIdx = Math.min(timeData.length - 1, Math.floor(ratio * (timeData.length - 1)));
          const headRaw = ((timeData[headIdx] ?? 128) - 128) / 128;
          const headY =
            midY + headRaw * Math.pow(Math.sin(ratio * Math.PI), 0.65) * (plotH * 0.48);
          ctx.fillStyle = accentColor;
          ctx.beginPath();
          ctx.arc(playheadX, headY, 3 * dpr, 0, Math.PI * 2);
          ctx.fill();

          drawProgressRail(w, h, dpr, playheadX, hoverX);
        }

        if (playing) {
          settleFrames = 18;
          return true;
        }
        if (settleFrames > 0) {
          settleFrames -= 1;
          return true;
        }
        return false;
      };

      const render = (): void => {
        rafId = 0;
        if (document.hidden || !isVisible) {
          isRunning = false;
          return;
        }
        if (
          document.documentElement.dataset.axeCleave === 'true' ||
          document.documentElement.dataset.waveSurge === 'true'
        ) {
          rafId = window.requestAnimationFrame(render);
          return;
        }
        const shouldContinue = drawFrame();
        if (shouldContinue) {
          rafId = window.requestAnimationFrame(render);
        } else {
          isRunning = false;
        }
      };

      const startOrPaint = (): void => {
        if (document.hidden || !isVisible) return;
        if (!isRunning) {
          isRunning = true;
          rafId = window.requestAnimationFrame(render);
        }
      };

      scheduleDrawRef.current = startOrPaint;

      const resize = (): void => {
        dpr = Math.min(window.innerWidth <= 768 ? 1.5 : 2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(0, Math.floor(rect.width * dpr));
        const targetH = Math.max(0, Math.floor(rect.height * dpr));
        if (targetW === 0 || targetH === 0) {
          stopLoop();
          return;
        }
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        startOrPaint();
      };

      resize();
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);

      let intersectionObserver: IntersectionObserver | null = null;
      if (typeof IntersectionObserver !== 'undefined') {
        intersectionObserver = new IntersectionObserver(
          (entries) => {
            const visibleNow = entries.some((entry) => entry.isIntersecting);
            isVisible = visibleNow;
            if (visibleNow) startOrPaint();
            else stopLoop();
          },
          { rootMargin: '120px' }
        );
        intersectionObserver.observe(canvas);
      }

      const onVisibilityChange = (): void => {
        if (document.hidden) stopLoop();
        else startOrPaint();
      };
      document.addEventListener('visibilitychange', onVisibilityChange);

      let lastPlaying = engine.getSnapshot().isPlaying;
      const unsubscribeEngine = engine.subscribe(() => {
        const nowPlaying = engine.getSnapshot().isPlaying;
        if (nowPlaying !== lastPlaying) {
          lastPlaying = nowPlaying;
          if (!nowPlaying) settleFrames = 18;
          startOrPaint();
        }
      });

      startOrPaint();

      return () => {
        scheduleDrawRef.current = null;
        stopLoop();
        resizeObserver.disconnect();
        intersectionObserver?.disconnect();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        unsubscribeEngine();
      };
    }, [engine, style, peaks, playedColor, previewColor, unplayedColor, accentColor, rosebudHead]);

    return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
  }
);

interface RadialHaloCanvasProps {
  readonly engine: AudioEngine;
  readonly baseColor: string;
  readonly accentColor: string;
  readonly className?: string;
}

/**
 * 60fps circular radial audio ring for the "Pulse Halo" Media Visualizer.
 * Pauses animation loop when hidden, off-screen, or paused & decayed.
 */
export const RadialHaloCanvas: React.FC<RadialHaloCanvasProps> = React.memo(
  ({ engine, baseColor, accentColor, className }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let rafId = 0;
      let isRunning = false;
      let isVisible = true;
      let settleFrames = 0;
      let dpr = Math.min(window.innerWidth <= 768 ? 1.5 : 2, window.devicePixelRatio || 1);
      const spokeCount = 64;
      const smoothed = new Float32Array(spokeCount);

      const stopLoop = (): void => {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        isRunning = false;
      };

      const drawFrame = (): boolean => {
        const w = canvas.width;
        const h = canvas.height;
        if (w <= 0 || h <= 0) return false;
        const cx = w * 0.5;
        const cy = h * 0.5;
        const innerR = Math.min(w, h) * 0.36;
        const maxBar = Math.min(w, h) * 0.12;

        ctx.clearRect(0, 0, w, h);

        const freq = engine.readFrequencyData();
        const playing = engine.getSnapshot().isPlaying;

        ctx.beginPath();
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 1 * dpr;
        ctx.arc(cx, cy, innerR - 2 * dpr, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < spokeCount; i++) {
          const angle = (i / spokeCount) * Math.PI * 2 - Math.PI * 0.5;
          const mirrored = i < spokeCount / 2 ? i : spokeCount - i;
          const bin = Math.min(
            freq.length - 1,
            Math.floor(2 + (mirrored / (spokeCount / 2)) * 120)
          );
          const raw = playing ? (freq[bin] ?? 0) / 255 : 0.04;
          const prev = smoothed[i] ?? 0.04;
          const val = prev + (Math.max(0.05, raw) - prev) * 0.22;
          smoothed[i] = val;

          const len = Math.max(2.5 * dpr, val * maxBar);
          const x1 = cx + Math.cos(angle) * innerR;
          const y1 = cy + Math.sin(angle) * innerR;
          const x2 = cx + Math.cos(angle) * (innerR + len);
          const y2 = cy + Math.sin(angle) * (innerR + len);

          ctx.beginPath();
          ctx.strokeStyle = val > 0.45 ? accentColor : baseColor;
          ctx.lineWidth = 2 * dpr;
          ctx.lineCap = 'round';
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        if (playing) {
          settleFrames = 20;
          return true;
        }
        if (settleFrames > 0) {
          settleFrames -= 1;
          return true;
        }
        return false;
      };

      const render = (): void => {
        rafId = 0;
        if (document.hidden || !isVisible) {
          isRunning = false;
          return;
        }
        if (
          document.documentElement.dataset.axeCleave === 'true' ||
          document.documentElement.dataset.waveSurge === 'true'
        ) {
          rafId = window.requestAnimationFrame(render);
          return;
        }
        if (drawFrame()) {
          rafId = window.requestAnimationFrame(render);
        } else {
          isRunning = false;
        }
      };

      const startOrPaint = (): void => {
        if (document.hidden || !isVisible) return;
        if (!isRunning) {
          isRunning = true;
          rafId = window.requestAnimationFrame(render);
        }
      };

      const resize = (): void => {
        dpr = Math.min(window.innerWidth <= 768 ? 1.5 : 2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(0, Math.floor(rect.width * dpr));
        const targetH = Math.max(0, Math.floor(rect.height * dpr));
        if (targetW === 0 || targetH === 0) {
          stopLoop();
          return;
        }
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        startOrPaint();
      };

      resize();
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);

      let intersectionObserver: IntersectionObserver | null = null;
      if (typeof IntersectionObserver !== 'undefined') {
        intersectionObserver = new IntersectionObserver(
          (entries) => {
            const visibleNow = entries.some((entry) => entry.isIntersecting);
            isVisible = visibleNow;
            if (visibleNow) startOrPaint();
            else stopLoop();
          },
          { rootMargin: '120px' }
        );
        intersectionObserver.observe(canvas);
      }

      const onVisibilityChange = (): void => {
        if (document.hidden) stopLoop();
        else startOrPaint();
      };
      document.addEventListener('visibilitychange', onVisibilityChange);

      let lastPlaying = engine.getSnapshot().isPlaying;
      const unsubscribeEngine = engine.subscribe(() => {
        const nowPlaying = engine.getSnapshot().isPlaying;
        if (nowPlaying !== lastPlaying) {
          lastPlaying = nowPlaying;
          if (!nowPlaying) settleFrames = 20;
          startOrPaint();
        }
      });

      startOrPaint();

      return () => {
        stopLoop();
        resizeObserver.disconnect();
        intersectionObserver?.disconnect();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        unsubscribeEngine();
      };
    }, [engine, baseColor, accentColor]);

    return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
  }
);
