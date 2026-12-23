import React, { useEffect, useRef } from 'react';
import { THEME_META_MAP } from '../../styles/themes';
import type { ThemeMode } from '../../types/player';

export interface InkSpillTrigger {
  readonly id: number;
  readonly theme: ThemeMode;
  readonly x: number;
  readonly y: number;
}

interface InkSpillOverlayProps {
  readonly spill: InkSpillTrigger | null;
  readonly onDone: (id: number) => void;
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 4);
}

/**
 * Renders an organic liquid ink-spill wavefront (wavy multi-harmonic perimeter +
 * trailing ink droplets) synchronized with the circular View Transition reveal.
 */
export const InkSpillOverlay: React.FC<InkSpillOverlayProps> = ({ spill, onDone }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!spill) return;
    const spillId = spill.id;
    let finished = false;
    const finishOnce = (): void => {
      if (finished) return;
      finished = true;
      onDoneRef.current(spillId);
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

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const originX = spill.x;
    const originY = spill.y;
    const maxR = Math.hypot(Math.max(originX, w - originX), Math.max(originY, h - originY)) * 1.12;
    const colors = THEME_META_MAP[spill.theme].inkColors;

    // Organic ink-lobe harmonics and satellite droplets
    const lobes = [
      { freq: 5, phase: Math.random() * Math.PI * 2, amp: 0.055 },
      { freq: 9, phase: Math.random() * Math.PI * 2, amp: 0.032 },
      { freq: 14, phase: Math.random() * Math.PI * 2, amp: 0.018 },
    ];

    const droplets = Array.from({ length: 18 }, (_, i) => ({
      angle: (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.28,
      lead: 1.03 + Math.random() * 0.14,
      size: 2.5 + Math.random() * 6.5,
      accent: i % 3 === 0,
    }));

    const durationMs = 700;
    const t0 = performance.now();
    let rafId = 0;
    let cancelled = false;
    // Safety fallback so overlay can never get stuck if rAF is throttled in a background tab
    const safetyTimer = window.setTimeout(() => {
      if (cancelled) return;
      ctx.clearRect(0, 0, w, h);
      finishOnce();
    }, durationMs + 250);

    const frame = (now: number): void => {
      if (cancelled) return;
      const t = Math.min(1, (now - t0) / durationMs);
      const progress = easeOutQuart(t);
      const baseR = progress * maxR;
      const fadeOut = t > 0.58 ? Math.max(0, 1 - (t - 0.58) / 0.42) : 1;

      ctx.clearRect(0, 0, w, h);

      if (baseR > 2 && fadeOut > 0.01) {
        const points = 96;
        const traceOrganicRing = (radius: number, wobbleScale: number): void => {
          ctx.beginPath();
          for (let i = 0; i <= points; i += 1) {
            const ang = (i / points) * Math.PI * 2;
            let wobble = 0;
            for (const l of lobes) {
              wobble += Math.sin(ang * l.freq + l.phase + t * 2.2) * l.amp;
            }
            const r = Math.max(0, radius * (1 + wobble * wobbleScale * (1 - t * 0.45)));
            const px = originX + Math.cos(ang) * r;
            const py = originY + Math.sin(ang) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        };

        // Soft ink-band riding the wavefront (hollow ring using evenodd fill so new UI shines inside!)
        const outerR = baseR + 28 * (1 - t * 0.5);
        const innerR = Math.max(0, baseR - 22 * (1 - t * 0.35));

        ctx.save();
        ctx.globalAlpha = 0.85 * fadeOut;
        ctx.fillStyle = colors.primary;
        ctx.beginPath();
        for (let i = 0; i <= points; i += 1) {
          const ang = (i / points) * Math.PI * 2;
          let wobble = 0;
          for (const l of lobes) {
            wobble += Math.sin(ang * l.freq + l.phase + t * 2.2) * l.amp;
          }
          const r = outerR * (1 + wobble * 1.15 * (1 - t * 0.4));
          const px = originX + Math.cos(ang) * r;
          const py = originY + Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (innerR > 4) {
          for (let i = points; i >= 0; i -= 1) {
            const ang = (i / points) * Math.PI * 2;
            let wobble = 0;
            for (const l of lobes) {
              wobble += Math.sin(ang * l.freq + l.phase + t * 1.8) * l.amp;
            }
            const r = innerR * (1 + wobble * 0.7 * (1 - t * 0.4));
            const px = originX + Math.cos(ang) * r;
            const py = originY + Math.sin(ang) * r;
            if (i === points) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
        ctx.fill('evenodd');

        // Crisp colored ink crest stroke
        ctx.globalAlpha = 0.9 * fadeOut;
        ctx.strokeStyle = colors.edge;
        ctx.lineWidth = Math.max(2, 6 * (1 - t * 0.65));
        traceOrganicRing(baseR + 6, 1.0);
        ctx.stroke();

        // Splash droplets leading the wavefront
        for (const d of droplets) {
          const dr = baseR * d.lead + 12;
          const dx = originX + Math.cos(d.angle) * dr;
          const dy = originY + Math.sin(d.angle) * dr;
          ctx.fillStyle = d.accent ? colors.droplet : colors.edge;
          ctx.globalAlpha = 0.78 * fadeOut * Math.min(1, t * 4);
          ctx.beginPath();
          ctx.arc(dx, dy, d.size * (1 - t * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (t < 1) {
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
  }, [spill]);

  if (!spill) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 420,
      }}
    />
  );
};
