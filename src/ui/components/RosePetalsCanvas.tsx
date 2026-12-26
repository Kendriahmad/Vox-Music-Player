import React, { useEffect, useRef } from 'react';

interface RosePetalsCanvasProps {
  readonly isPlaying: boolean;
}

interface PetalParticle {
  x: number;
  y: number;
  size: number;
  vy: number;
  vx: number;
  rot: number;
  vrot: number;
  flip: number;
  vflip: number;
  swayPhase: number;
  readonly variant: 0 | 1 | 2;
}

function buildPetalSprites(dpr: number): readonly HTMLCanvasElement[] {
  const variants: readonly {
    readonly alpha: number;
    readonly c0: string;
    readonly c1: string;
  }[] = [
    { alpha: 0.62, c0: '#e61c26', c1: '#580408' },
    { alpha: 0.46, c0: '#ff4d57', c1: '#9c0a12' },
    { alpha: 0.3, c0: '#f5efe8', c1: '#9c8f88' },
  ];

  const baseRadius = 16;
  const dim = Math.ceil((baseRadius * 2 + 4) * dpr);
  const cx = dim * 0.5;
  const cy = dim * 0.5;

  return variants.map((v) => {
    const off = document.createElement('canvas');
    off.width = dim;
    off.height = dim;
    const oCtx = off.getContext('2d');
    if (!oCtx) return off;

    oCtx.translate(cx, cy);
    oCtx.scale(dpr, dpr);
    oCtx.globalAlpha = v.alpha;

    const s = baseRadius;
    const grad = oCtx.createRadialGradient(-s * 0.2, -s * 0.2, s * 0.1, 0, 0, s * 1.1);
    grad.addColorStop(0, v.c0);
    grad.addColorStop(1, v.c1);
    oCtx.fillStyle = grad;
    oCtx.beginPath();
    oCtx.moveTo(0, s * 0.95);
    oCtx.bezierCurveTo(s * 0.95, s * 0.45, s * 1.05, -s * 0.55, s * 0.32, -s * 0.95);
    oCtx.quadraticCurveTo(0, -s * 0.72, -s * 0.32, -s * 0.95);
    oCtx.bezierCurveTo(-s * 1.05, -s * 0.55, -s * 0.95, s * 0.45, 0, s * 0.95);
    oCtx.closePath();
    oCtx.fill();
    return off;
  });
}

/**
 * Drifting organic heart-notched rose petals for Crimson Bloom theme.
 * Pre-renders petal sprites once for zero per-frame gradient/path allocations,
 * pauses when tab is hidden or during the axe cleave transition, and stops
 * completely when prefers-reduced-motion is enabled.
 */
export const RosePetalsCanvas: React.FC<RosePetalsCanvasProps> = ({ isPlaying }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const sprites = buildPetalSprites(dpr);
    let w = window.innerWidth;
    let h = window.innerHeight;

    const resize = (): void => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const petals: PetalParticle[] = Array.from({ length: 18 }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      size: 6.5 + Math.random() * 8.5,
      vy: 0.28 + Math.random() * 0.44,
      vx: -0.22 + Math.random() * 0.44,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.015,
      flip: Math.random() * Math.PI * 2,
      vflip: 0.012 + Math.random() * 0.02,
      swayPhase: Math.random() * Math.PI * 2,
      variant: (i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0) as 0 | 1 | 2,
    }));

    let rafId = 0;
    let prevNow = 0;

    const tick = (now: number): void => {
      if (document.hidden) {
        prevNow = 0;
        rafId = 0;
        return;
      }

      // Yield full GPU/main-thread headroom during full-screen theme transitions
      if (
        document.documentElement.dataset.axeCleave === 'true' ||
        document.documentElement.dataset.waveSurge === 'true'
      ) {
        prevNow = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const dtScale = prevNow > 0 ? Math.min(2.5, (now - prevNow) / 16.667) : 1;
      prevNow = now;

      ctx.clearRect(0, 0, w, h);

      const speedMul = (playingRef.current ? 1 : 0.14) * dtScale;
      const swayTime = now * 0.0008;

      for (const p of petals) {
        p.y += p.vy * speedMul;
        p.x += (p.vx + Math.sin(swayTime + p.swayPhase) * 0.34) * speedMul;
        p.rot += p.vrot * speedMul;
        p.flip += p.vflip * speedMul;

        if (p.y > h + 26) {
          p.y = -24;
          p.x = Math.random() * w;
        }
        if (p.x < -30) p.x = w + 24;
        if (p.x > w + 30) p.x = -24;

        const sprite = sprites[p.variant];
        if (!sprite) continue;
        const drawSize = p.size * 2.15;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, 0.42 + Math.abs(Math.cos(p.flip)) * 0.58);
        ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibility = (): void => {
      if (!document.hidden && rafId === 0) {
        prevNow = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      ctx.clearRect(0, 0, w, h);
    };
  }, []);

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
        zIndex: 3,
      }}
    />
  );
};
