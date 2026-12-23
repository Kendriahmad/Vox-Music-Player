import analogSwellUrl from '../assets/sfx/analog-swell.mp3';
import mechTorqueUrl from '../assets/sfx/mech-torque.mp3';
import opticalHandoffUrl from '../assets/sfx/optical-handoff.mp3';
import vinylNeedleDropUrl from '../assets/sfx/vinyl-needle-drop.mp3';
import warmShimmerUrl from '../assets/sfx/warm-shimmer.mp3';

export type IntroSfxId =
  | 'mechMove'
  | 'needleDrop'
  | 'introTrans'
  | 'sparkleIntro'
  | 'techSlide';

export interface IntroSfxCue {
  readonly id: IntroSfxId;
  readonly atMs: number;
  readonly offsetSec: number;
  readonly durationSec: number;
  readonly gain: number;
  readonly fadeInSec?: number;
  readonly fadeOutSec?: number;
}

export const OPENING_SFX_CUES: readonly IntroSfxCue[] = [
  {
    id: 'mechMove',
    atMs: 70,
    offsetSec: 0.15,
    durationSec: 1.35,
    gain: 0.36,
    fadeInSec: 0.1,
    fadeOutSec: 0.35,
  },
  {
    id: 'needleDrop',
    atMs: 1440,
    offsetSec: 0.0,
    durationSec: 0.55,
    gain: 0.86,
    fadeOutSec: 0.1,
  },
  {
    id: 'introTrans',
    atMs: 1540,
    offsetSec: 0.1,
    durationSec: 2.15,
    gain: 0.45,
    fadeInSec: 0.12,
    fadeOutSec: 0.78,
  },
  {
    id: 'sparkleIntro',
    atMs: 1840,
    offsetSec: 0.1,
    durationSec: 1.85,
    gain: 0.28,
    fadeInSec: 0.18,
    fadeOutSec: 0.68,
  },
  {
    id: 'techSlide',
    atMs: 3180,
    offsetSec: 0.0,
    durationSec: 1.25,
    gain: 0.32,
    fadeInSec: 0.08,
    fadeOutSec: 0.45,
  },
];

const SFX_URLS: Readonly<Record<IntroSfxId, string>> = {
  mechMove: mechTorqueUrl,
  needleDrop: vinylNeedleDropUrl,
  introTrans: analogSwellUrl,
  sparkleIntro: warmShimmerUrl,
  techSlide: opticalHandoffUrl,
};

interface ActiveVoice {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
}

type AudioContextConstructor = typeof AudioContext;

function getAudioContextCtor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: AudioContextConstructor };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const meta = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (!meta.includes(';base64')) return null;
  const binary = atob(body);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Lightweight Web Audio mastering engine dedicated to VOX's opening animation.
 * Loads Vite-bundled royalty-free Mixkit MP3 clips with a soft DynamicsCompressor
 * and graceful autoplay handling. Supports both HTTP URLs and inlined data URIs.
 */
export class IntroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<IntroSfxId, AudioBuffer>();
  private activeVoices: ActiveVoice[] = [];
  private preloadPromise: Promise<void> | null = null;

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;

    const ctx = new Ctor();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.85;

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = masterGain;
    return ctx;
  }

  public preload(): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise;
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve();

    const entries = Object.entries(SFX_URLS) as [IntroSfxId, string][];
    this.preloadPromise = Promise.all(
      entries.map(async ([id, url]) => {
        try {
          let arrayBuffer: ArrayBuffer | null = null;
          if (url.startsWith('data:')) {
            arrayBuffer = dataUrlToArrayBuffer(url);
          } else {
            const response = await fetch(url);
            if (!response.ok) return;
            arrayBuffer = await response.arrayBuffer();
          }
          if (!arrayBuffer) return;
          const decoded = await ctx.decodeAudioData(arrayBuffer);
          this.buffers.set(id, decoded);
        } catch {
          // Silently skip individual SFX if decode fails
        }
      })
    ).then(() => undefined);

    return this.preloadPromise;
  }

  private isRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  public async tryUnlock(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (this.isRunning()) return true;

    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 65);
        }),
      ]);
    } catch {
      return false;
    }
    return this.isRunning();
  }

  public playCue(cue: IntroSfxCue): void {
    const ctx = this.ctx;
    const masterGain = this.masterGain;
    if (!ctx || !masterGain || ctx.state !== 'running') return;

    const buffer = this.buffers.get(cue.id);
    if (!buffer) return;

    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    const offset = Math.min(cue.offsetSec, Math.max(0, buffer.duration - 0.1));
    const maxAvailable = Math.max(0.05, buffer.duration - offset);
    const duration = Math.min(cue.durationSec, maxAvailable);
    const fadeIn = Math.min(cue.fadeInSec ?? 0.015, duration * 0.4);
    const fadeOut = Math.min(cue.fadeOutSec ?? 0.2, duration * 0.55);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(cue.gain, now + fadeIn);
    if (duration > fadeIn + fadeOut) {
      gain.gain.setValueAtTime(cue.gain, now + duration - fadeOut);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(gain);
    gain.connect(masterGain);
    source.start(now, offset, duration + 0.04);

    const voice: ActiveVoice = { source, gain };
    this.activeVoices.push(voice);
    source.onended = () => {
      this.activeVoices = this.activeVoices.filter((v) => v !== voice);
    };
  }

  public stopAll(): void {
    const ctx = this.ctx;
    for (const { source, gain } of this.activeVoices) {
      try {
        if (ctx && ctx.state === 'running') {
          const now = ctx.currentTime;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setTargetAtTime(0.0001, now, 0.035);
          source.stop(now + 0.14);
        } else {
          source.stop();
        }
      } catch {
        // Ignore already stopped sources
      }
    }
    this.activeVoices = [];
  }
}

export const sharedIntroAudioEngine = new IntroAudioEngine();
