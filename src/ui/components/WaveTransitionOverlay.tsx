import React, { useEffect, useRef } from 'react';

export interface WaveTransitionTrigger {
  readonly id: number;
  readonly snapshotNode: HTMLElement | null;
}

interface WaveTransitionOverlayProps {
  readonly trigger: WaveTransitionTrigger | null;
  readonly onDone: (id: number) => void;
}

interface FoamDroplet {
  readonly spawnAt: number;
  readonly yFrac: number;
  readonly size: number;
  readonly bright: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alive: boolean;
  life: number;
}

export const WAVE_SWEEP_DURATION_MS = 980;

/**
 * Silky quintic-blended ocean wave curve:
 * smooth low-velocity start -> lush fluid glide across viewport -> gentle foam wash-out.
 */
function waveSurgeProgress(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  // Smooth S-curve with zero acceleration jerk at start/end
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) * 0.5;
}

/**
 * Renders a silky-smooth, multi-layered ocean wave reveal exclusively when
 * switching into the Blue Reef theme. The live Blue Reef aquarium is already
 * painted underneath and glides effortlessly into view behind a feathered
 * cerulean-and-seafoam ocean surge with zero abrupt pop-in.
 */
export const WaveTransitionOverlay: React.FC<WaveTransitionOverlayProps> = ({
  trigger,
  onDone,
}) => {
  const snapshotHostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!trigger) return;
    const triggerId = trigger.id;
    const snapshotHost = snapshotHostRef.current;
    let finished = false;

    const cleanupSnapshot = (): void => {
      if (snapshotHost) {
        snapshotHost.innerHTML = '';
        snapshotHost.style.clipPath = '';
        snapshotHost.style.opacity = '';
      }
    };

    const finishOnce = (): void => {
      if (finished) return;
      finished = true;
      delete document.documentElement.dataset.waveSurge;
      cleanupSnapshot();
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

    if (snapshotHost && trigger.snapshotNode) {
      snapshotHost.innerHTML = '';
      snapshotHost.appendChild(trigger.snapshotNode);
      snapshotHost.style.clipPath = 'none';
      snapshotHost.style.opacity = '1';
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Pre-allocated wave profile buffers (zero GC pressure inside rAF)
    const steps = 32;
    const ys = new Float32Array(steps + 1);
    const crestXs = new Float32Array(steps + 1);
    const baseTilt = new Float32Array(steps + 1);
    const harmonicA = new Float32Array(steps + 1);
    const harmonicB = new Float32Array(steps + 1);

    for (let i = 0; i <= steps; i += 1) {
      const frac = i / steps;
      ys[i] = frac * h;
      baseTilt[i] = Math.sin(frac * Math.PI) * 52 + (0.5 - frac) * 38;
      harmonicA[i] = frac * Math.PI * 2.8;
      harmonicB[i] = frac * Math.PI * 5.6;
    }

    const droplets: readonly FoamDroplet[] = Array.from({ length: 38 }, (_, i) => ({
      spawnAt: 0.08 + (i / 38) * 0.64,
      yFrac: 0.06 + Math.random() * 0.88,
      size: 2 + Math.floor(Math.random() * 3) * 1.5,
      bright: i % 3 !== 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      alive: false,
      life: 0,
    }));

    const safetyTimer = window.setTimeout(() => {
      if (cancelled) return;
      ctx.clearRect(0, 0, w, h);
      finishOnce();
    }, WAVE_SWEEP_DURATION_MS + 380);

    let t0: number | null = null;
    let prevNow = 0;
    let rafId = 0;
    let cancelled = false;

    const waveWidth = Math.max(240, Math.min(380, w * 0.3));
    const startX = -waveWidth * 0.45;
    const endX = w + waveWidth * 1.25;

    const frame = (now: number): void => {
      if (cancelled) return;
      if (t0 === null) {
        t0 = now;
        prevNow = now;
      }

      const dtMs = Math.min(33, Math.max(4, now - prevNow));
      const dtScale = dtMs / 16.667;
      prevNow = now;

      const u = Math.min(1, (now - t0) / WAVE_SWEEP_DURATION_MS);
      const prog = waveSurgeProgress(u);
      const frontBaseX = startX + prog * (endX - startX);
      const wavePhase = u * 8.2;

      // Smooth fade-in on entry and feathered ocean-mist dissolve on exit
      const entryFade = Math.min(1, u / 0.1);
      const exitFade = u > 0.66 ? Math.pow(Math.max(0, 1 - (u - 0.66) / 0.34), 1.35) : 1;
      const waveAlpha = entryFade * exitFade;

      for (let i = 0; i <= steps; i += 1) {
        const wobble =
          Math.sin((harmonicA[i] ?? 0) + wavePhase) * 16 +
          Math.cos((harmonicB[i] ?? 0) - wavePhase * 1.25) * 7;
        crestXs[i] = frontBaseX + (baseTilt[i] ?? 0) + wobble;
      }

      // Clip frozen old-theme snapshot strictly inside the dense opaque heart of the wave wall
      // so the live Blue Reef aquarium glides seamlessly out of the trailing ocean mist!
      if (snapshotHost) {
        const clipLead = frontBaseX - 38;
        if (clipLead > w + 96) {
          snapshotHost.style.clipPath = 'polygon(0 0, 0 0, 0 0)';
          snapshotHost.style.opacity = '0';
        } else {
          let poly = `polygon(${(w + 24).toFixed(0)}px 0px, ${(w + 24).toFixed(0)}px ${h.toFixed(0)}px`;
          for (let i = steps; i >= 0; i -= 2) {
            const cx = Math.max(-24, Math.min(w + 24, (crestXs[i] ?? 0) - 34));
            poly += `, ${cx.toFixed(1)}px ${(ys[i] ?? 0).toFixed(1)}px`;
          }
          snapshotHost.style.clipPath = `${poly})`;
        }
      }

      ctx.clearRect(0, 0, w, h);

      if (waveAlpha > 0.008) {
        // 1. Wide feathered trailing aquatic veil (smoothly dissolves over newly revealed aquarium!)
        const veilLeft = frontBaseX - waveWidth * 1.75;
        const veilRight = frontBaseX + 90;
        const veilGrad = ctx.createLinearGradient(veilLeft, 0, veilRight, 0);
        veilGrad.addColorStop(0, 'rgba(5, 22, 48, 0)');
        veilGrad.addColorStop(0.28, `rgba(8, 42, 84, ${0.34 * waveAlpha})`);
        veilGrad.addColorStop(0.56, `rgba(18, 108, 178, ${0.78 * waveAlpha})`);
        veilGrad.addColorStop(0.8, `rgba(56, 196, 246, ${0.92 * waveAlpha})`);
        veilGrad.addColorStop(0.94, `rgba(176, 244, 255, ${0.95 * waveAlpha})`);
        veilGrad.addColorStop(1, `rgba(242, 253, 255, ${0.92 * waveAlpha})`);

        ctx.beginPath();
        for (let i = 0; i <= steps; i += 1) {
          const x = crestXs[i] ?? 0;
          const y = ys[i] ?? 0;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = steps; i >= 0; i -= 1) {
          const trailWobble = Math.sin((harmonicA[i] ?? 0) * 0.7 - wavePhase * 0.85) * 26;
          const x = (crestXs[i] ?? 0) - waveWidth * 1.65 + trailWobble;
          ctx.lineTo(x, ys[i] ?? 0);
        }
        ctx.closePath();
        ctx.fillStyle = veilGrad;
        ctx.fill();

        // 2. Smooth curling turquoise inner foam ribbon
        ctx.beginPath();
        for (let i = 0; i <= steps; i += 1) {
          const x = (crestXs[i] ?? 0) + 4;
          const y = ys[i] ?? 0;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = steps; i >= 0; i -= 1) {
          const foamW = 28 + Math.sin((harmonicB[i] ?? 0) + wavePhase * 1.1) * 9;
          ctx.lineTo((crestXs[i] ?? 0) - foamW, ys[i] ?? 0);
        }
        ctx.closePath();
        ctx.fillStyle = `rgba(148, 238, 255, ${0.68 * waveAlpha})`;
        ctx.fill();

        // 3. Soft frothy white leading crest curve (single smooth filled ribbon, zero strobing)
        ctx.beginPath();
        for (let i = 0; i <= steps; i += 1) {
          const x = (crestXs[i] ?? 0) + 7 + Math.sin((harmonicB[i] ?? 0) + wavePhase * 1.6) * 4;
          const y = ys[i] ?? 0;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = steps; i >= 0; i -= 1) {
          const lipW = 11 + Math.cos((harmonicA[i] ?? 0) - wavePhase * 1.4) * 4;
          ctx.lineTo((crestXs[i] ?? 0) - lipW, ys[i] ?? 0);
        }
        ctx.closePath();
        ctx.fillStyle = `rgba(242, 253, 255, ${0.9 * waveAlpha})`;
        ctx.fill();
      }

      // 4. Sparkling pixel sea-spray droplets & rising bubbles in the wake
      const drag = Math.pow(0.955, dtScale);
      for (const dr of droplets) {
        if (!dr.alive && u >= dr.spawnAt) {
          dr.alive = true;
          const idx = Math.min(steps, Math.round(dr.yFrac * steps));
          dr.x = (crestXs[idx] ?? frontBaseX) - 8 + (Math.random() - 0.5) * 26;
          dr.y = dr.yFrac * h;
          dr.vx = (1.4 + Math.random() * 4.4) * (Math.random() > 0.35 ? 1 : -0.5);
          dr.vy = -1.1 - Math.random() * 2.8;
        }
        if (dr.alive) {
          dr.x += dr.vx * dtScale;
          dr.y += dr.vy * dtScale;
          dr.vx *= drag;
          dr.vy = dr.vy * drag - 0.045 * dtScale;
          dr.life += 0.028 * dtScale;
          const al = Math.max(0, (1 - dr.life) * exitFade);
          if (al > 0.02) {
            ctx.globalAlpha = al;
            ctx.fillStyle = dr.bright ? '#e8fbff' : '#4be0ff';
            const s = Math.max(2, Math.round(dr.size * (0.6 + al * 0.4)));
            ctx.fillRect(Math.round(dr.x), Math.round(dr.y), s, s);
          }
        }
      }
      ctx.globalAlpha = 1;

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
      delete document.documentElement.dataset.waveSurge;
      cleanupSnapshot();
      ctx.clearRect(0, 0, w, h);
    };
  }, [trigger]);

  if (!trigger) return null;

  return (
    <>
      <div
        ref={snapshotHostRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          overflow: 'hidden',
          pointerEvents: 'none',
          contain: 'strict',
          willChange: 'clip-path',
          transform: 'translateZ(0)',
          zIndex: 9990,
        }}
      />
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
          zIndex: 9999,
        }}
      />
    </>
  );
};
