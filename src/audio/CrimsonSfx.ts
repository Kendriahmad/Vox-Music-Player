import axeMetalHitUrl from '../assets/sfx/axe-metal-hit.mp3';
import axeSlashSwooshUrl from '../assets/sfx/axe-slash-swoosh.mp3';

type AudioContextCtor = typeof AudioContext;

type AxeClipKey = 'slashSwoosh' | 'metalHit';

const AXE_CLIP_URLS: Readonly<Record<AxeClipKey, string>> = {
  slashSwoosh: axeSlashSwooshUrl,
  metalHit: axeMetalHitUrl,
};

let sharedCtx: AudioContext | null = null;
const decodedBuffers: Partial<Record<AxeClipKey, AudioBuffer>> = {};
let preloadPromise: Promise<void> | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedCtx) {
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume();
    }
    return sharedCtx;
  }
  const win = window as Window & { webkitAudioContext?: AudioContextCtor };
  const Ctor = window.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  sharedCtx = new Ctor();
  return sharedCtx;
}

/**
 * Lazily preloads & decodes the free Mixkit battle-axe SFX clips into Web Audio
 * AudioBuffers for zero-latency layered playback when switching to Crimson Bloom.
 */
export function preloadCrimsonAxeSfx(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve();

  const keys: readonly AxeClipKey[] = ['slashSwoosh', 'metalHit'];
  preloadPromise = Promise.all(
    keys.map(async (key) => {
      try {
        const res = await fetch(AXE_CLIP_URLS[key]);
        if (!res.ok) return;
        const ab = await res.arrayBuffer();
        decodedBuffers[key] = await ctx.decodeAudioData(ab.slice(0));
      } catch {
        // Fallback to HTMLAudio if decodeAudioData fails
      }
    })
  ).then(() => undefined);

  return preloadPromise;
}

function fireClip(
  ctx: AudioContext,
  key: AxeClipKey,
  options: { readonly delay: number; readonly rate: number; readonly gain: number }
): void {
  const buf = decodedBuffers[key];
  if (buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = options.rate;
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(options.gain, ctx.currentTime + options.delay);
    src.connect(gainNode);
    gainNode.connect(ctx.destination);
    src.start(ctx.currentTime + options.delay);
    return;
  }

  // Instant HTMLAudio fallback on first click while buffers finish decoding
  const triggerAudio = (): void => {
    try {
      const audio = new Audio(AXE_CLIP_URLS[key]);
      audio.volume = Math.max(0, Math.min(1, options.gain));
      audio.playbackRate = options.rate;
      void audio.play().catch(() => {});
    } catch {
      // Ignore audio playback errors
    }
  };
  if (options.delay > 0) {
    window.setTimeout(triggerAudio, Math.round(options.delay * 1000));
  } else {
    triggerAudio();
  }
}

/**
 * Plays the layered Mixkit Heavy Cleave battle-axe SFX (Sword Slash Swoosh #1476
 * pitched down for weighty blade mass + Metal Hit Woosh #1485 at center cleave +
 * subtle tactile low-end thump). Only invoked when transitioning into Crimson Bloom.
 */
export function playAxeCleaveSfx(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (!preloadPromise) {
      void preloadCrimsonAxeSfx();
    }

    fireClip(ctx, 'slashSwoosh', { delay: 0.04, rate: 0.84, gain: 0.82 });
    fireClip(ctx, 'metalHit', { delay: 0.2, rate: 0.78, gain: 0.62 });

    const now = ctx.currentTime;
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now + 0.24);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.54);
    subGain.gain.setValueAtTime(0.0001, now + 0.24);
    subGain.gain.linearRampToValueAtTime(0.11, now + 0.26);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now + 0.24);
    sub.stop(now + 0.58);
  } catch {
    // Ignore if audio context is unavailable
  }
}

/**
 * Plays a delicate liquid crimson drip cue when switching tabs or Focus Mode
 * exclusively while Crimson Bloom theme is active.
 */
export function playBloodDripSfx(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const offsets: readonly number[] = [0.02, 0.14, 0.24];
    offsets.forEach((off, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220 + i * 50, now + off);
      osc.frequency.exponentialRampToValueAtTime(410 + i * 80, now + off + 0.06);
      gain.gain.setValueAtTime(0.0001, now + off);
      gain.gain.linearRampToValueAtTime(0.036, now + off + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + off);
      osc.stop(now + off + 0.09);
    });
  } catch {
    // Ignore audio errors
  }
}
