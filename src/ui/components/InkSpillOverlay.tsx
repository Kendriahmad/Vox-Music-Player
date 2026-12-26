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

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const originX = spill.x;
    const originY = spill.y;
    const maxR = Math.hypot(Math.max(originX, w - originX), Math.max(originY, h - originY)) * 1.12;
    const colors = THEME_META_MAP[spill.theme].inkColors;

    const lobes = [
      { freq: 5, phase: Math.random() * Math.PI * 2, amp: 0.055 },
      { freq: 9, phase: Math.random() * Math.PI * 2, amp: 0.032 },
      { freq: 14, phase: Math.random() * Math.PI * 2, amp: 0.018 },
    ] as const;

    const points = 64;
    const angTable = new Float32Array(points + 1);
    const cosTable = new Float32Array(points + 1);
    const sinTable = new Float32Array(points + 1);
    for (let i = 0; i <= points; i += 1) {
      const ang = (i / points) * Math.PI * 2;
      angTable[i] = ang;
      cosTable[i] = Math.cos(ang);
      sinTable[i] = Math.sin(ang);
    }

    const droplets = Array.from({ length: 16 }, (_, i) => {
      const angle = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      return {
        cos: Math.cos(angle),
        sin: Math.sin(angle),
        lead: 1.03 + Math.random() * 0.14,
        size: 2.5 + Math.random() * 6.5,
        accent: i % 3 === 0,
      };
    });

    const durationMs = 680;
    let t0: number | null = null;
    let rafId = 0;
    let cancelled = false;

    const safetyTimer = window.setTimeout(() => {
      if (cancelled) return;
      ctx.clearRect(0, 0, w, h);
      finishOnce();
    }, durationMs + 280);

    const wobbleBuf = new Float32Array(points + 1);

    const frame = (now: number): void => {
      if (cancelled) return;
      if (t0 === null) {
        t0 = now;
      }
      const t = Math.min(1, (now - t0) / durationMs);
      const progress = easeOutQuart(t);
      const baseR = progress * maxR;
      const fadeOut = t > 0.58 ? Math.max(0, 1 - (t - 0.58) / 0.42) : 1;

      ctx.clearRect(0, 0, w, h);

      if (baseR > 2 && fadeOut > 0.01) {
        const phaseShift = t * 2.2;
        for (let i = 0; i <= points; i += 1) {
          const ang = angTable[i] ?? 0;
          wobbleBuf[i] =
            Math.sin(ang * lobes[0].freq + lobes[0].phase + phaseShift) * lobes[0].amp +
            Math.sin(ang * lobes[1].freq + lobes[1].phase + phaseShift) * lobes[1].amp +
            Math.sin(ang * lobes[2].freq + lobes[2].phase + phaseShift) * lobes[2].amp;
        }

        const outerR = baseR + 28 * (1 - t * 0.5);
        const innerR = Math.max(0, baseR - 22 * (1 - t * 0.35));
        const dampOuter = 1.15 * (1 - t * 0.4);
        const dampInner = 0.7 * (1 - t * 0.4);
        const dampCrest = 1 - t * 0.45;

        ctx.save();
        ctx.globalAlpha = 0.85 * fadeOut;
        ctx.fillStyle = colors.primary;
        ctx.beginPath();
        for (let i = 0; i <= points; i += 1) {
          const r = outerR * (1 + (wobbleBuf[i] ?? 0) * dampOuter);
          const px = originX + (cosTable[i] ?? 0) * r;
          const py = originY + (sinTable[i] ?? 0) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        if (innerR > 4) {
          for (let i = points; i >= 0; i -= 1) {
            const r = innerR * (1 + (wobbleBuf[i] ?? 0) * dampInner);
            const px = originX + (cosTable[i] ?? 0) * r;
            const py = originY + (sinTable[i] ?? 0) * r;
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
        ctx.beginPath();
        const crestR = baseR + 6;
        for (let i = 0; i <= points; i += 1) {
          const r = Math.max(0, crestR * (1 + (wobbleBuf[i] ?? 0) * dampCrest));
          const px = originX + (cosTable[i] ?? 0) * r;
          const py = originY + (sinTable[i] ?? 0) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();

        // Splash droplets leading the wavefront
        const dropAlpha = 0.78 * fadeOut * Math.min(1, t * 4);
        const sizeScale = 1 - t * 0.45;
        ctx.globalAlpha = dropAlpha;
        for (const d of droplets) {
          const dr = baseR * d.lead + 12;
          const dx = originX + d.cos * dr;
          const dy = originY + d.sin * dr;
          ctx.fillStyle = d.accent ? colors.droplet : colors.edge;
          ctx.beginPath();
          ctx.arc(dx, dy, d.size * sizeScale, 0, Math.PI * 2);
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
        transform: 'translateZ(0)',
        zIndex: 420,
      }}
    />
  );
};
