import React, { useEffect, useRef } from 'react';
import { playBloodDripSfx } from '../../audio/CrimsonSfx';

export interface BloodDripTrigger {
  readonly id: number;
  readonly onMidSwap: () => void;
}

interface BloodDripOverlayProps {
  readonly trigger: BloodDripTrigger | null;
  readonly variant: 'pane' | 'focus';
  readonly onDone: (id: number) => void;
}

interface DripLobe {
  readonly center: number;
  readonly width: number;
  readonly surgeAmp: number;
  readonly bottomPeak: number;
  readonly topPeak: number;
}

interface DripDrop {
  readonly x: number;
  y: number;
  readonly r: number;
  readonly vy: number;
}

/**
 * Full-bleed edge-to-edge viscous crimson blood-drip curtain with precomputed
 * Gaussian lobe tables for locked 60/120fps performance. Mounted ONLY when
 * Crimson Bloom theme is active.
 */
export const BloodDripOverlay: React.FC<BloodDripOverlayProps> = ({
  trigger,
  variant,
  onDone,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!trigger) return;
    const triggerId = trigger.id;
    let swapped = false;
    let finished = false;

    const swapOnce = (): void => {
      if (swapped) return;
      swapped = true;
      trigger.onMidSwap();
    };

    const finishOnce = (): void => {
      if (finished) return;
      finished = true;
      swapOnce();
      onDoneRef.current(triggerId);
    };

    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      finishOnce();
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      finishOnce();
      return;
    }

    playBloodDripSfx();

    const rect =
      variant === 'pane' && canvas.parentElement
        ? canvas.parentElement.getBoundingClientRect()
        : { width: window.innerWidth, height: Math.max(240, window.innerHeight - 48) };

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(280, Math.ceil(rect.width));
    const h = Math.max(220, Math.ceil(rect.height));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const samples = Math.max(64, Math.min(128, Math.floor(w / 10)));
    const rawLobes = Array.from({ length: 14 }, (_, i) => ({
      center: ((i + 0.5) / 14) * w + (Math.random() - 0.5) * (w / 24),
      width: (w / 14) * (0.45 + Math.random() * 0.42),
      surgeAmp: 46 + Math.random() * 94,
    }));

    // Precompute Gaussian lobe offsets once instead of evaluating Math.exp() thousands of times/frame
    const sampleX = new Float32Array(samples + 1);
    const bottomLobeLut = new Float32Array(samples + 1);
    const topLobeLut = new Float32Array(samples + 1);

    for (let i = 0; i <= samples; i += 1) {
      const x = -4 + ((w + 8) * i) / samples;
      sampleX[i] = x;
      let bSum = 0;
      let tSum = 0;
      for (const lb of rawLobes) {
        const d = (x - lb.center) / lb.width;
        if (Math.abs(d) < 1.8) {
          const d2 = d * d;
          bSum += Math.exp(-d2 * 1.4) * lb.surgeAmp;
          tSum += Math.exp(-d2 * 1.35) * lb.surgeAmp * 0.85;
        }
      }
      bottomLobeLut[i] = bSum;
      topLobeLut[i] = tSum;
    }

    const lobes: readonly DripLobe[] = rawLobes.map((lb) => {
      let bPeak = 0;
      let tPeak = 0;
      for (const other of rawLobes) {
        const d = (lb.center - other.center) / other.width;
        if (Math.abs(d) < 1.8) {
          const d2 = d * d;
          bPeak += Math.exp(-d2 * 1.4) * other.surgeAmp;
          tPeak += Math.exp(-d2 * 1.35) * other.surgeAmp * 0.85;
        }
      }
      return { ...lb, bottomPeak: bPeak, topPeak: tPeak };
    });

    const drops: readonly DripDrop[] = Array.from({ length: 14 }, () => ({
      x: Math.random() * w,
      y: -14 - Math.random() * 64,
      r: 2.6 + Math.random() * 4.4,
      vy: h * 0.0046 + Math.random() * h * 0.0042,
    }));

    // Cache vertical gradient once outside the rAF loop
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#2c0205');
    grad.addColorStop(0.32, '#8e0910');
    grad.addColorStop(0.76, '#cc141e');
    grad.addColorStop(1, '#580409');

    const totalMs = 560;
    const swapAt = 0.46;
    let t0: number | null = null;
    let prevNow = 0;
    let rafId = 0;
    let cancelled = false;

    const safetyTimer = window.setTimeout(() => {
      if (cancelled) return;
      ctx.clearRect(0, 0, w, h);
      finishOnce();
    }, totalMs + 280);

    const frame = (now: number): void => {
      if (cancelled) return;
      if (t0 === null) {
        t0 = now;
        prevNow = now;
      }

      const dtScale = Math.min(2.5, Math.max(0.25, (now - prevNow) / 16.667));
      prevNow = now;

      const u = Math.min(1, (now - t0) / totalMs);
      if (!swapped && u >= swapAt) {
        swapOnce();
      }

      ctx.clearRect(0, 0, w, h);

      const baseU = Math.max(0, Math.min(1, u / (swapAt - 0.03)));
      const bottomBase = -16 + (1 - Math.pow(1 - baseU, 2.2)) * (h + 115);
      const bulgeFade = Math.sin(Math.min(1, baseU) * Math.PI);

      const hasDrain = u > swapAt;
      const drainBase = hasDrain ? (u - swapAt) / (1 - swapAt) : 0;
      const topBase = hasDrain ? -12 + Math.pow(drainBase, 1.45) * (h + 120) : -12;
      const hangFade = hasDrain ? Math.sin(Math.min(1, drainBase) * Math.PI) : 0;

      ctx.beginPath();
      for (let i = 0; i <= samples; i += 1) {
        const x = sampleX[i] ?? 0;
        const y = hasDrain ? topBase - (topLobeLut[i] ?? 0) * hangFade : -12;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = samples; i >= 0; i -= 1) {
        const x = sampleX[i] ?? 0;
        const y = bottomBase + (bottomLobeLut[i] ?? 0) * bulgeFade;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 138, 142, 0.28)';
      for (const lb of lobes) {
        const yRef =
          u < swapAt
            ? bottomBase + lb.bottomPeak * bulgeFade - 16
            : topBase - lb.topPeak * hangFade + 20;
        if (yRef > 10 && yRef < h - 10) {
          ctx.beginPath();
          ctx.ellipse(lb.center - 4, yRef, 3.2, 11, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.fillStyle = '#d41620';
      const dropMul = (1 + u * 2.4) * dtScale;
      for (const dr of drops) {
        dr.y += dr.vy * dropMul;
        if (dr.y > 0 && dr.y < h) {
          ctx.beginPath();
          ctx.ellipse(dr.x, dr.y, dr.r * 0.7, dr.r * 1.28, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (u < 1) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        window.clearTimeout(safetyTimer);
        ctx.clearRect(0, 0, w, h);
        finishOnce();
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(safetyTimer);
      ctx.clearRect(0, 0, w, h);
    };
  }, [trigger, variant]);

  if (!trigger) return null;

  const style: React.CSSProperties =
    variant === 'pane'
      ? {
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          zIndex: 80,
        }
      : {
          position: 'fixed',
          top: 48,
          left: 0,
          right: 0,
          bottom: 0,
          width: '100vw',
          height: 'calc(100vh - 48px)',
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          zIndex: 420,
        };

  return <canvas ref={canvasRef} aria-hidden="true" style={style} />;
};
