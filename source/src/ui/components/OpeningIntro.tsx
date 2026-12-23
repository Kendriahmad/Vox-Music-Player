import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OPENING_SFX_CUES, sharedIntroAudioEngine } from '../../audio/IntroAudioEngine';
import { THEME_META_MAP } from '../../styles/themes';
import type { ThemeMode } from '../../types/player';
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
const NEEDLE_DROP_MS = 1480;
const ARM_LIFT_MS = 3060;
const HANDOFF_MS = 3210;
const REDUCED_HANDOFF_MS = 340;
const REDUCED_TOTAL_MS = 760;

function easeOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}

function easeOutExpo(x: number): number {
  if (x >= 1) return 1;
  return 1 - Math.pow(2, -10 * Math.max(0, x));
}

export const OpeningIntro: React.FC<OpeningIntroProps> = ({
  theme,
  soundEnabled,
  onHandoffStart,
  onComplete,
}) => {
  const [assembled, setAssembled] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [armReady, setArmReady] = useState(false);
  const [needleDrop, setNeedleDrop] = useState(false);
  const [brandIn, setBrandIn] = useState(false);
  const [armLift, setArmLift] = useState(false);
  const [handoff, setHandoff] = useState(false);
  const [skipVisible, setSkipVisible] = useState(false);

  const cameraRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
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
    setArmLift(true);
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

  // Main choreography, audio cues, and concentric canvas renderer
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

    // Visual phase choreography
    const startRaf = window.requestAnimationFrame(() => {
      if (!cancelled) setAssembled(true);
    });
    schedule(() => setSkipVisible(true), 460);
    schedule(() => {
      setSpinning(true);
      setArmReady(true);
    }, 520);
    schedule(() => setNeedleDrop(true), 820);
    schedule(() => setBrandIn(true), 1620);
    schedule(() => setArmLift(true), ARM_LIFT_MS);
    schedule(() => triggerHandoff(false), HANDOFF_MS);

    // Sub-pixel concentric canvas engine
    const canvas = canvasRef.current;
    const cameraEl = cameraRef.current;
    const anchorEl = anchorRef.current;
    const ctx = canvas?.getContext('2d') ?? null;

    if (canvas && cameraEl && anchorEl && ctx) {
      const meta = THEME_META_MAP[theme];
      const accent = meta.accent;
      const warm = meta.warm;
      const inkRGB = meta.inkRgb;
      const accentRGB = meta.accentRgb;

      let width = 800;
      let height = 500;
      let cx = 400;
      let cy = 192;
      let rigR = 100;

      const measure = (): void => {
        // Only update metrics while camera scale is 1 (pre-handoff)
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

      const sparks: readonly RibbonSpark[] = Array.from({ length: 44 }, (_, i) => ({
        xNorm: i / 44,
        amp: 11 + Math.random() * 40,
        freq: 0.0022 + Math.random() * 0.0038,
        phase: Math.random() * Math.PI * 2,
        radius: Math.random() * 1.9 + 0.75,
        hot: i % 3 === 0,
      }));

      const layers: readonly RibbonLayer[] = [
        { color: `rgba(${accentRGB}, 0.84)`, width: 2.2, freq: 0.016, speed: 0.0074, amp: 1.0, phase: 0 },
        { color: 'rgba(242, 159, 88, 0.56)', width: 1.6, freq: 0.022, speed: -0.0054, amp: 0.72, phase: 1.4 },
        { color: `rgba(${inkRGB}, 0.34)`, width: 1.3, freq: 0.012, speed: 0.0042, amp: 0.84, phase: 2.8 },
        { color: `rgba(${accentRGB}, 0.28)`, width: 1.0, freq: 0.03, speed: 0.009, amp: 0.45, phase: 4.1 },
        { color: `rgba(${inkRGB}, 0.18)`, width: 0.9, freq: 0.009, speed: -0.003, amp: 0.6, phase: 0.8 },
      ];

      const dropT = NEEDLE_DROP_MS / TOTAL_DURATION_MS;
      const liftT = ARM_LIFT_MS / TOTAL_DURATION_MS;
      const startTime = performance.now();

      const drawFrame = (now: number): void => {
        if (cancelled) return;
        const elapsed = now - startTime;
        const t = Math.min(elapsed / TOTAL_DURATION_MS, 1);

        ctx.clearRect(0, 0, width, height);

        const settleFactor = t > liftT ? Math.max(0, 1 - (t - liftT) / 0.14) : 1;

        // 1. Warm Radial Studio Aura dead-center on (cx, cy)
        const spotA = easeOutCubic(t / 0.25);
        const spot = ctx.createRadialGradient(cx, cy, rigR * 0.2, cx, cy, rigR * 2.55);
        spot.addColorStop(0, `rgba(${accentRGB}, ${0.18 * spotA})`);
        spot.addColorStop(0.5, `rgba(242, 159, 88, ${0.065 * spotA})`);
        spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = spot;
        ctx.fillRect(0, 0, width, height);

        // 2. Perimeter Stroboscope Dots
        const strobeDots = 60;
        const litCount = Math.floor(easeOutCubic(t / 0.27) * strobeDots);
        const strobeRot = t > 0.14 ? elapsed * 0.00078 : 0;
        const strobeR = rigR + Math.max(10, rigR * 0.125);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(strobeRot);
        for (let i = 0; i < strobeDots; i += 1) {
          const ang = (i / strobeDots) * Math.PI * 2;
          const isLit = i <= litCount;
          const major = i % 5 === 0;
          ctx.fillStyle = major
            ? `rgba(${accentRGB}, ${isLit ? 0.82 : 0.12})`
            : `rgba(${inkRGB}, ${isLit ? 0.34 : 0.07})`;
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * strobeR, Math.sin(ang) * strobeR, major ? 1.85 : 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // 3. Stylus Touchdown Shockwaves + Dual-Arc VU Meter + 5-Layer Silk Ribbons
        if (t >= dropT) {
          const dt = (t - dropT) / (1 - dropT);
          const burst = Math.exp(-dt * 3.6);

          if (dt < 0.44) {
            const p = dt / 0.44;
            const ep = easeOutExpo(p);
            ctx.save();
            ctx.translate(cx, cy);
            ctx.strokeStyle = `rgba(${accentRGB}, ${(1 - p) * 0.78})`;
            ctx.lineWidth = 2.2 * (1 - p * 0.6);
            ctx.beginPath();
            ctx.arc(0, 0, rigR * (1.02 + ep * 0.88), 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = `rgba(242, 159, 88, ${(1 - p) * 0.42})`;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(0, 0, rigR * (1.02 + easeOutCubic(p) * 1.22), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Analog Dual-Arc VU Meter
          const vuR = rigR + Math.max(21, rigR * 0.245);
          const vuLevel =
            Math.min(1, 0.36 + 0.58 * burst + 0.14 * Math.sin(elapsed * 0.011)) *
            (0.2 + 0.8 * settleFactor);
          const vuSpan = 0.64 * vuLevel;

          ctx.save();
          ctx.translate(cx, cy);
          ctx.lineCap = 'round';

          ctx.strokeStyle = `rgba(${inkRGB}, 0.14)`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, vuR, Math.PI - 0.64, Math.PI + 0.64);
          ctx.stroke();

          ctx.strokeStyle = accent;
          ctx.globalAlpha = 0.86;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, vuR, Math.PI - vuSpan, Math.PI + vuSpan);
          ctx.stroke();

          ctx.globalAlpha = 1;
          ctx.strokeStyle = `rgba(${inkRGB}, 0.14)`;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, vuR, -0.64, 0.64);
          ctx.stroke();

          ctx.strokeStyle = warm;
          ctx.globalAlpha = 0.84;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, vuR, -vuSpan, vuSpan);
          ctx.stroke();
          ctx.restore();

          // 5-Layer Silk Acoustic Ribbons on Vinyl Equator (cy)
          const ribbonGrow = easeOutExpo(Math.min(1, dt / 0.22));
          const ribbonAmp = height * 0.175 * (0.3 + 0.7 * burst) * easeOutCubic(settleFactor);
          const halfSpan = width * 0.52 * ribbonGrow;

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
              const wingMask = Math.min(1, Math.max(0, (dx - rigR * 0.75) / (rigR * 0.65)));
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
              (s.hot ? 0.78 : 0.38) * (1 - distNorm * 0.58) * (0.25 + 0.75 * settleFactor);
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
        window.cancelAnimationFrame(startRaf);
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
        resizeObserver.disconnect();
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];
        sharedIntroAudioEngine.stopAll();
      };
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(startRaf);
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
    assembled ? styles.assembled : '',
    spinning ? styles.spinning : '',
    armReady ? styles.armReady : '',
    needleDrop ? styles.needleDrop : '',
    brandIn ? styles.brandIn : '',
    armLift ? styles.armLift : '',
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

        {/* Concentric Vinyl Anchor */}
        <div ref={anchorRef} className={styles.vinylAnchor}>
          <div className={styles.vinylRig}>
            <div className={styles.platterHousing}>
              <div className={styles.vinylDisc}>
                <div className={styles.vinylSheen} />
                <div className={styles.vinylGrooves} />
                <div className={styles.vinylLabel}>
                  <div className={styles.vinylSpindle} />
                </div>
              </div>
            </div>

            {/* Precision Articulated S-Tonearm */}
            <svg className={styles.vinylTonearm} viewBox="0 0 96 196" fill="none" aria-hidden="true">
              <circle
                cx="66"
                cy="26"
                r="16"
                stroke="var(--intro-hairline-strong)"
                strokeWidth="1.5"
                fill="var(--intro-bg-card)"
              />
              <circle
                cx="66"
                cy="26"
                r="9.5"
                stroke="var(--intro-ink-muted)"
                strokeWidth="1.2"
                fill="var(--intro-bg-subtle)"
              />
              <rect x="59" y="2" width="14" height="11" rx="3" fill="var(--intro-ink-secondary)" />
              <circle cx="66" cy="26" r="3.4" fill="var(--intro-accent)" />
              <path
                d="M66 26 C66 64, 72 88, 55 117 C45 134, 33 149, 21 163"
                stroke="var(--intro-arm-stroke)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <path
                d="M66 26 C66 64, 72 88, 55 117 C45 134, 33 149, 21 163"
                stroke="var(--intro-arm-hi)"
                strokeWidth="1"
                strokeLinecap="round"
              />
              <g transform="translate(21 163) rotate(36)">
                <rect x="-6.5" y="-7.5" width="13" height="23" rx="2.5" fill="var(--intro-arm-stroke)" />
                <rect x="-3.5" y="-4.5" width="7" height="3.8" rx="1" fill="var(--intro-arm-hi)" />
                <circle cx="0" cy="13.5" r="3.2" fill="var(--intro-accent)" />
              </g>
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
            <span className={styles.brandCredit}>Created by Corvus Club · Beta</span>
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
