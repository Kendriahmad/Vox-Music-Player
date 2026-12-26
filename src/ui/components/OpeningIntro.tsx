import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OPENING_SFX_CUES, sharedIntroAudioEngine } from '../../audio/IntroAudioEngine';
import { THEME_META_MAP } from '../../styles/themes';
import type { ThemeMode } from '../../types/player';
import { EXACT_SILENT_V_PATH } from './VoxLogoMark';
import styles from './OpeningIntro.module.css';

interface OpeningIntroProps {
  readonly theme: ThemeMode;
  readonly soundEnabled: boolean;
  readonly onHandoffStart: () => void;
  readonly onComplete: () => void;
}

interface RibbonSpark {
  readonly xNorm: number;
  readonly amp: number;
  readonly freq: number;
  readonly phase: number;
  readonly radius: number;
  readonly hot: boolean;
}

interface RibbonLayer {
  readonly color: string;
  readonly width: number;
  readonly freq: number;
  readonly speed: number;
  readonly amp: number;
  readonly phase: number;
}

const TOTAL_DURATION_MS = 4480;
const CARVE_DROP_MS = 1440;
const BRAND_IN_MS = 1620;
const SETTLE_START_MS = 3060;
const HANDOFF_MS = 3210;
const REDUCED_HANDOFF_MS = 340;
const REDUCED_TOTAL_MS = 760;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function easeOutCubic(x: number): number {
  const c = clamp01(x);
  return 1 - Math.pow(1 - c, 3);
}

function easeOutExpo(x: number): number {
  const c = clamp01(x);
  return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

function easeInOutCubic(x: number): number {
  const c = clamp01(x);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutBack(x: number): number {
  const c = clamp01(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function hexToRgbTriplet(hex: string, fallback: string): string {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length !== 6) return fallback;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return fallback;
  return `${r}, ${g}, ${b}`;
}

/**
 * Parametric R3-01 "The Silent V" path generator.
 * Interpolates smoothly from an unbroken Monolith disc (p = 0)
 * to the exact R3-01 Silent V silhouette (p = 1).
 */
function buildSilentVPath(progress: number): string {
  if (progress <= 0.003) {
    return 'M 60 17 A 45 45 0 1 1 59.98 17 Z';
  }
  if (progress >= 0.999) {
    return EXACT_SILENT_V_PATH;
  }
  const c = clamp01(progress);
  const alpha = c * 0.7445;
  const xL = 60 - 45 * Math.sin(alpha);
  const xR = 60 + 45 * Math.sin(alpha);
  const yRim = 62 - 45 * Math.cos(alpha);

  const ctrlAlpha = alpha * 0.855;
  const xCtrlL = 60 - 46.2 * Math.sin(ctrlAlpha);
  const yCtrl = 62 - 46.2 * Math.cos(ctrlAlpha);

  const xInL = 60 - 22 * c;
  const yIn = 17 + 13.5 * c;

  const vertexY = 17 + Math.pow(c, 0.82) * 53.5;
  const vf = 3.5 * c;

  return [
    `M ${xL.toFixed(2)} ${yRim.toFixed(2)}`,
    `Q ${xCtrlL.toFixed(2)} ${yCtrl.toFixed(2)} ${xInL.toFixed(2)} ${yIn.toFixed(2)}`,
    `L ${(60 - vf).toFixed(2)} ${(vertexY - 3 * c).toFixed(2)}`,
    `Q 60 ${(vertexY + 3 * c).toFixed(2)} ${(60 + vf).toFixed(2)} ${(vertexY - 3 * c).toFixed(2)}`,
    `L ${(120 - xInL).toFixed(2)} ${yIn.toFixed(2)}`,
    `Q ${(120 - xCtrlL).toFixed(2)} ${yCtrl.toFixed(2)} ${xR.toFixed(2)} ${yRim.toFixed(2)}`,
    `A 45 45 0 1 1 ${xL.toFixed(2)} ${yRim.toFixed(2)} Z`,
  ].join(' ');
}

export const OpeningIntro: React.FC<OpeningIntroProps> = ({
  theme,
  soundEnabled,
  onHandoffStart,
  onComplete,
}) => {
  const [brandIn, setBrandIn] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const [skipVisible, setSkipVisible] = useState(false);

  const cameraRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const bodyPathRef = useRef<SVGPathElement>(null);
  const pearlRef = useRef<SVGCircleElement>(null);
  const guideLineRef = useRef<SVGLineElement>(null);

  const handoffStartedRef = useRef(false);
  const completedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);

  const onHandoffStartRef = useRef(onHandoffStart);
  const onCompleteRef = useRef(onComplete);
  onHandoffStartRef.current = onHandoffStart;
  onCompleteRef.current = onComplete;

  const triggerHandoff = useCallback((fast = false) => {
    if (handoffStartedRef.current) return;
    handoffStartedRef.current = true;
    setHandoff(true);
    onHandoffStartRef.current();

    if (fast) {
      sharedIntroAudioEngine.stopAll();
    }

    const finishDelay = fast ? 520 : TOTAL_DURATION_MS - HANDOFF_MS + 140;
    const finishId = window.setTimeout(() => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    }, finishDelay);
    timersRef.current.push(finishId);
  }, []);

  // Keyboard skip (Escape) + opportunistic audio unlock on pointer/key gesture
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        triggerHandoff(true);
      } else if (soundEnabled) {
        void sharedIntroAudioEngine.tryUnlock();
      }
    };
    const onPointerDown = (): void => {
      if (soundEnabled) {
        void sharedIntroAudioEngine.tryUnlock();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, { once: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [soundEnabled, triggerHandoff]);

  // Main "Acoustic Carve (Ma)" choreography, audio cues, and concentric canvas renderer
  useEffect(() => {
    let cancelled = false;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const schedule = (fn: () => void, ms: number): void => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timersRef.current.push(id);
    };

    if (reduced) {
      setBrandIn(true);
      if (bodyPathRef.current) {
        bodyPathRef.current.setAttribute('d', EXACT_SILENT_V_PATH);
      }
      if (pearlRef.current) {
        pearlRef.current.setAttribute('cx', '60');
        pearlRef.current.setAttribute('cy', '38');
        pearlRef.current.setAttribute('r', '7.5');
        pearlRef.current.style.opacity = '1';
      }
      if (guideLineRef.current) {
        guideLineRef.current.setAttribute('opacity', '0');
      }
      schedule(() => triggerHandoff(false), REDUCED_HANDOFF_MS);
      schedule(() => {
        if (!completedRef.current) {
          completedRef.current = true;
          onCompleteRef.current();
        }
      }, REDUCED_TOTAL_MS);
      return () => {
        cancelled = true;
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];
      };
    }

    // Schedule Mixkit free SFX cues cleanly
    if (soundEnabled) {
      void sharedIntroAudioEngine.preload().then(async () => {
        if (cancelled) return;
        await sharedIntroAudioEngine.tryUnlock();
      });

      for (const cue of OPENING_SFX_CUES) {
        schedule(() => {
          if (!handoffStartedRef.current || cue.id === 'techSlide') {
            sharedIntroAudioEngine.playCue(cue);
          }
        }, cue.atMs);
      }
    }

    schedule(() => setSkipVisible(true), 460);
    schedule(() => setBrandIn(true), BRAND_IN_MS);
    schedule(() => triggerHandoff(false), HANDOFF_MS);

    const canvas = canvasRef.current;
    const cameraEl = cameraRef.current;
    const anchorEl = anchorRef.current;
    const ctx = canvas?.getContext('2d') ?? null;

    if (canvas && cameraEl && anchorEl && ctx) {
      const meta = THEME_META_MAP[theme];
      const accent = meta.accent;
      const inkRGB = meta.inkRgb;
      const accentRGB = meta.accentRgb;
      const warmRGB = hexToRgbTriplet(meta.warm, '242, 159, 88');

      let width = 800;
      let height = 500;
      let cx = 400;
      let cy = 192;
      let rigR = 100;

      const measure = (): void => {
        if (handoffStartedRef.current) return;
        const camRect = cameraEl.getBoundingClientRect();
        const aRect = anchorEl.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = camRect.width || canvas.clientWidth || 800;
        height = camRect.height || canvas.clientHeight || 500;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        cx = aRect.left - camRect.left + aRect.width / 2;
        cy = aRect.top - camRect.top + aRect.height / 2;
        rigR = aRect.width / 2;
      };

      measure();
      const resizeObserver = new ResizeObserver(measure);
      resizeObserver.observe(cameraEl);

      const sparks: readonly RibbonSpark[] = Array.from({ length: 40 }, (_, i) => ({
        xNorm: i / 40,
        amp: 12 + ((i * 19) % 36),
        freq: 0.0024 + (i % 7) * 0.00055,
        phase: i * 0.72,
        radius: 0.85 + (i % 4) * 0.45,
        hot: i % 3 === 0,
      }));

      const layers: readonly RibbonLayer[] = [
        { color: `rgba(${accentRGB}, 0.82)`, width: 2.1, freq: 0.016, speed: 0.0074, amp: 1.0, phase: 0 },
        { color: `rgba(${warmRGB}, 0.56)`, width: 1.6, freq: 0.022, speed: -0.0054, amp: 0.72, phase: 1.4 },
        { color: `rgba(${inkRGB}, 0.32)`, width: 1.3, freq: 0.012, speed: 0.0042, amp: 0.84, phase: 2.8 },
      ];

      const startTime = performance.now();

      const drawFrame = (now: number): void => {
        if (cancelled) return;
        const elapsed = now - startTime;
        const t = Math.min(elapsed / TOTAL_DURATION_MS, 1);
        const settleFactor =
          elapsed > SETTLE_START_MS ? Math.max(0, 1 - (elapsed - SETTLE_START_MS) / 620) : 1;

        // 1. Update R3-01 Silent V SVG Rig & Carve State
        const enterP = easeOutCubic(elapsed / 980);
        const rigScale = 0.84 + 0.16 * enterP;
        if (rigRef.current) {
          rigRef.current.style.opacity = String(clamp01(elapsed / 520));
          rigRef.current.style.transform = `translate3d(0, ${((1 - enterP) * 18).toFixed(2)}px, 0) scale(${rigScale.toFixed(4)})`;
        }

        if (elapsed < CARVE_DROP_MS) {
          const preP = clamp01(elapsed / CARVE_DROP_MS);
          if (bodyPathRef.current) {
            bodyPathRef.current.setAttribute('d', buildSilentVPath(0));
          }
          if (guideLineRef.current) {
            guideLineRef.current.setAttribute(
              'opacity',
              (Math.sin(preP * Math.PI) * 0.55).toFixed(3)
            );
          }
          if (pearlRef.current) {
            const pearlY = -6 + easeInOutCubic(preP) * 23;
            pearlRef.current.setAttribute('cx', '60');
            pearlRef.current.setAttribute('cy', pearlY.toFixed(2));
            pearlRef.current.setAttribute('r', (4.8 + 2.2 * preP).toFixed(2));
            pearlRef.current.style.opacity = String(clamp01(elapsed / 420));
          }
        } else {
          if (guideLineRef.current) {
            guideLineRef.current.setAttribute('opacity', '0');
          }
          const carveP = easeOutExpo((elapsed - CARVE_DROP_MS) / 460);
          if (bodyPathRef.current) {
            bodyPathRef.current.setAttribute('d', buildSilentVPath(carveP));
          }
          if (pearlRef.current) {
            const dropSnap = easeOutBack(clamp01((elapsed - CARVE_DROP_MS) / 300));
            const pearlY = 17 + dropSnap * 21;
            const breath = 1 + 0.075 * Math.sin((elapsed - CARVE_DROP_MS) * 0.0055) * settleFactor;
            pearlRef.current.setAttribute('cx', '60');
            pearlRef.current.setAttribute('cy', pearlY.toFixed(2));
            pearlRef.current.setAttribute('r', (7.5 * breath).toFixed(2));
            pearlRef.current.style.opacity = '1';
          }
        }

        // 2. Canvas Clear + Warm Studio Radial Aura
        ctx.clearRect(0, 0, width, height);

        const spotA = easeOutCubic(elapsed / 1100);
        const spot = ctx.createRadialGradient(cx, cy, rigR * 0.15, cx, cy, rigR * 2.55);
        spot.addColorStop(0, `rgba(${accentRGB}, ${0.17 * spotA})`);
        spot.addColorStop(0.52, `rgba(${warmRGB}, ${0.06 * spotA})`);
        spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = spot;
        ctx.fillRect(0, 0, width, height);

        // 3. Perimeter Stroboscope Dots (clears top V corridor once carved!)
        const strobeDots = 60;
        const litCount = Math.floor(easeOutCubic(elapsed / 1150) * strobeDots);
        const strobeRot = elapsed * 0.00055;
        const strobeR = rigR * rigScale + Math.max(11, rigR * 0.13);
        const carvedOpen = elapsed >= CARVE_DROP_MS ? easeOutCubic((elapsed - CARVE_DROP_MS) / 380) : 0;

        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < strobeDots; i += 1) {
          const worldAng = (i / strobeDots) * Math.PI * 2 + strobeRot - Math.PI / 2;
          const normAng = Math.atan2(
            Math.sin(worldAng + Math.PI / 2),
            Math.cos(worldAng + Math.PI / 2)
          );
          if (Math.abs(normAng) < 0.62 * carvedOpen) continue;

          const isLit = i <= litCount;
          const major = i % 5 === 0;
          ctx.fillStyle = major
            ? `rgba(${accentRGB}, ${isLit ? 0.78 : 0.12})`
            : `rgba(${inkRGB}, ${isLit ? 0.3 : 0.07})`;
          ctx.beginPath();
          ctx.arc(
            Math.cos(worldAng) * strobeR,
            Math.sin(worldAng) * strobeR,
            major ? 1.8 : 1.1,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.restore();

        // 4. Post-Carve Cleave Shockwave + Upward V-Beam Harmonic Arcs + Silk Ribbons
        if (elapsed >= CARVE_DROP_MS) {
          const dt = (elapsed - CARVE_DROP_MS) / (TOTAL_DURATION_MS - CARVE_DROP_MS);
          const burst = Math.exp(-dt * 3.4);

          if (dt < 0.45) {
            const p = dt / 0.45;
            const ep = easeOutExpo(p);
            ctx.save();
            ctx.translate(cx, cy);
            ctx.strokeStyle = `rgba(${accentRGB}, ${(1 - p) * 0.75})`;
            ctx.lineWidth = 2.2 * (1 - p * 0.5);
            ctx.beginPath();
            ctx.arc(0, 0, rigR * (0.98 + ep * 0.85), -Math.PI / 2 + 0.68, Math.PI * 1.5 - 0.68);
            ctx.stroke();
            ctx.restore();
          }

          // Upward Singing V-Aperture Harmonic Arcs emerging from the Silent V void
          ctx.save();
          ctx.translate(cx, cy - rigR * 0.32);
          ctx.lineCap = 'round';
          for (let w = 0; w < 4; w += 1) {
            const cycle = ((elapsed - CARVE_DROP_MS) * 0.0011 + w * 0.25) % 1;
            const rWave = rigR * (0.28 + cycle * 1.18);
            const alpha = Math.sin(cycle * Math.PI) * 0.56 * settleFactor;
            ctx.strokeStyle =
              w % 2 === 0
                ? `rgba(${accentRGB}, ${alpha})`
                : `rgba(${warmRGB}, ${alpha * 0.85})`;
            ctx.lineWidth = 2.2 - cycle * 1.1;
            ctx.beginPath();
            ctx.arc(0, 0, rWave, -Math.PI / 2 - 0.46, -Math.PI / 2 + 0.46);
            ctx.stroke();
          }
          ctx.restore();

          // 3-Layer Silk Acoustic Ribbons along Equator
          const ribbonGrow = easeOutExpo(Math.min(1, dt / 0.22));
          const ribbonAmp = height * 0.165 * (0.3 + 0.7 * burst) * easeOutCubic(settleFactor);
          const halfSpan = width * 0.5 * ribbonGrow;

          for (const layer of layers) {
            ctx.save();
            ctx.strokeStyle = layer.color;
            ctx.lineWidth = layer.width;
            ctx.beginPath();
            const xStart = Math.max(0, cx - halfSpan);
            const xEnd = Math.min(width, cx + halfSpan);
            for (let x = xStart; x <= xEnd; x += 4) {
              const dx = Math.abs(x - cx);
              const nx = dx / Math.max(1, halfSpan);
              const wingMask = Math.min(1, Math.max(0, (dx - rigR * 0.78) / (rigR * 0.62)));
              const edgeTaper = Math.max(0, 1 - nx);
              const wave =
                Math.sin(x * layer.freq + elapsed * layer.speed + layer.phase) * 0.65 +
                Math.cos(x * layer.freq * 1.9 - elapsed * layer.speed * 0.8) * 0.35;
              const y =
                cy + wave * ribbonAmp * layer.amp * wingMask * Math.pow(edgeTaper, 0.32);
              if (x === xStart) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
            ctx.restore();
          }

          // Floating Harmonic Dust Sparks
          for (const s of sparks) {
            const sx = s.xNorm * width;
            const dx = Math.abs(sx - cx);
            if (dx < rigR * 1.15 || dx > halfSpan) continue;
            const distNorm = dx / (width * 0.5);
            const yOff =
              Math.sin(elapsed * s.freq + s.phase) * s.amp * (0.35 + 0.65 * burst) * settleFactor;
            ctx.fillStyle = s.hot ? accent : `rgba(${inkRGB}, 0.65)`;
            ctx.globalAlpha =
              (s.hot ? 0.76 : 0.36) * (1 - distNorm * 0.58) * (0.25 + 0.75 * settleFactor);
            ctx.beginPath();
            ctx.arc(sx, cy + yOff, s.radius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }

        if (t < 1) {
          rafRef.current = window.requestAnimationFrame(drawFrame);
        }
      };

      rafRef.current = window.requestAnimationFrame(drawFrame);

      return () => {
        cancelled = true;
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
        resizeObserver.disconnect();
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];
        sharedIntroAudioEngine.stopAll();
      };
    }

    return () => {
      cancelled = true;
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
      sharedIntroAudioEngine.stopAll();
    };
  }, [soundEnabled, theme, triggerHandoff]);

  const overlayClassName = [
    styles.overlay,
    theme === 'light'
      ? styles.light
      : theme === 'dark'
        ? styles.dark
        : theme === 'cobalt'
          ? styles.cobalt
          : theme === 'brutalist'
            ? styles.brutalist
            : styles.themed,
    brandIn ? styles.brandIn : '',
    handoff ? styles.handoff : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={overlayClassName}
      role="presentation"
      aria-label="VOX opening sequence"
      onDoubleClick={() => triggerHandoff(true)}
    >
      <div ref={cameraRef} className={styles.camera}>
        <canvas ref={canvasRef} className={styles.canvas} />

        {/* Concentric R3-01 "The Silent V" Anchor */}
        <div ref={anchorRef} className={styles.logoAnchor}>
          <div ref={rigRef} className={styles.silentVRig}>
            <svg
              className={styles.silentVSvg}
              viewBox="0 0 120 120"
              fill="none"
              aria-hidden="true"
            >
              <path
                ref={bodyPathRef}
                d={EXACT_SILENT_V_PATH}
                fill="var(--intro-ink)"
              />
              <line
                ref={guideLineRef}
                x1="60"
                y1="10"
                x2="60"
                y2="66"
                stroke="var(--intro-accent)"
                strokeWidth="1"
                strokeDasharray="2 3"
                opacity="0"
              />
              <circle
                ref={pearlRef}
                cx="60"
                cy="38"
                r="7.5"
                fill="var(--intro-accent)"
              />
            </svg>
          </div>
        </div>

        {/* Enlarged VOX Wordmark + Created by Corvus Club */}
        <div className={styles.brandLock}>
          <div className={styles.brandTitleWrap}>
            <span className={styles.brandWordmark}>VOX</span>
            <div className={styles.brandSheen} />
          </div>
          <div className={styles.brandCreditRow}>
            <span className={styles.brandRule} />
            <span className={styles.brandCredit}>Created by Corvus Club</span>
            <span className={styles.brandRule} />
          </div>
        </div>
      </div>

      <button
        type="button"
        className={`${styles.skipBtn} ${skipVisible ? styles.skipVisible : ''}`}
        onClick={() => triggerHandoff(true)}
        aria-label="Skip opening animation"
      >
        SKIP · ESC
      </button>
    </div>
  );
};
