import oceanWaveSplashUrl from '../assets/sfx/ocean-wave-splash.mp3';
import oceanWaveWashUrl from '../assets/sfx/ocean-wave-wash.mp3';

type AudioContextCtor = typeof AudioContext;

type ReefClipKey = 'waveWash' | 'waveSplash';

const REEF_CLIP_URLS: Readonly<Record<ReefClipKey, string>> = {
  waveWash: oceanWaveWashUrl,
  waveSplash: oceanWaveSplashUrl,
};

let sharedCtx: AudioContext | null = null;
const decodedBuffers: Partial<Record<ReefClipKey, AudioBuffer>> = {};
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
 * Lazily preloads & decodes the free Mixkit ocean wave & sea splash SFX clips
 * into Web Audio AudioBuffers for zero-latency playback when entering Blue Reef.
 */
export function preloadBlueReefSfx(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve();

  const keys: readonly ReefClipKey[] = ['waveWash', 'waveSplash'];
  preloadPromise = Promise.all(
    keys.map(async (key) => {
      try {
        const res = await fetch(REEF_CLIP_URLS[key]);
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

/**
 * Plays a lush, smooth breaking ocean wave wash layered with a crisp sea-foam
 * splash (free Mixkit #1204 Gentle Sea Wave + #1198 Sea Water Splash) strictly
 * when transitioning into the Blue Reef theme.
 */
export function playOceanWaveSfx(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (!preloadPromise) {
      void preloadBlueReefSfx();
    }

    const now = ctx.currentTime;
    const washBuf = decodedBuffers.waveWash;
    const splashBuf = decodedBuffers.waveSplash;

    if (washBuf) {
      const src = ctx.createBufferSource();
      src.buffer = washBuf;
      src.playbackRate.value = 1.08;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.68, now + 0.12);
      gain.gain.setValueAtTime(0.64, now + 0.72);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(now, 0.08, 1.95);
    } else {
      const fallback = new Audio(REEF_CLIP_URLS.waveWash);
      fallback.volume = 0.58;
      void fallback.play().catch(() => {});
      window.setTimeout(() => {
        fallback.pause();
      }, 1750);
    }

    if (splashBuf) {
      const src = ctx.createBufferSource();
      src.buffer = splashBuf;
      src.playbackRate.value = 0.94;

      // Gently warm the splash crest so it blends naturally with the wave wash
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(4200, now + 0.06);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + 0.06);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.08);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + 0.06, 0, 1.1);
    }
  } catch {
    // Ignore if audio context is unavailable
  }
}
