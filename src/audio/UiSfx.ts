import { THEME_META_MAP } from '../styles/themes';
import type { ThemeMode } from '../types/player';

type AudioContextCtor = typeof AudioContext;

let sharedUiCtx: AudioContext | null = null;

function getUiAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedUiCtx) {
    if (sharedUiCtx.state === 'suspended') {
      void sharedUiCtx.resume();
    }
    return sharedUiCtx;
  }
  const win = window as Window & { webkitAudioContext?: AudioContextCtor };
  const Ctor = window.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) return null;
  sharedUiCtx = new Ctor();
  return sharedUiCtx;
}

/**
 * Plays a delicate, organic "liquid ink drop + soft brush sweep" sound effect
 * synthesized cleanly with Web Audio API (zero external latency, soft gain).
 */
export function playInkSpillSfx(theme: ThemeMode): void {
  try {
    const ctx = getUiAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const tone = THEME_META_MAP[theme].sfx;

    // 1. Liquid ink-drop resonant pitch-up blip
    const dropOsc = ctx.createOscillator();
    const dropGain = ctx.createGain();
    dropOsc.type = 'sine';
    dropOsc.frequency.setValueAtTime(tone.f0, now);
    dropOsc.frequency.exponentialRampToValueAtTime(tone.f1, now + 0.095);
    dropOsc.frequency.exponentialRampToValueAtTime(tone.f0 * 0.85, now + 0.16);

    dropGain.gain.setValueAtTime(0.0001, now);
    dropGain.gain.linearRampToValueAtTime(0.085, now + 0.014);
    dropGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

    dropOsc.connect(dropGain);
    dropGain.connect(ctx.destination);
    dropOsc.start(now);
    dropOsc.stop(now + 0.21);

    // 2. Soft filtered ink-wash spread (bandpass noise sweep)
    const bufferLen = Math.floor(ctx.sampleRate * 0.36);
    const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufferLen; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferLen * 0.45));
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1750, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.34);

    const washGain = ctx.createGain();
    washGain.gain.setValueAtTime(0.0001, now);
    washGain.gain.linearRampToValueAtTime(0.045, now + 0.04);
    washGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    noiseSrc.connect(filter);
    filter.connect(washGain);
    washGain.connect(ctx.destination);
    noiseSrc.start(now);
    noiseSrc.stop(now + 0.36);

    // 3. Subtle harmonic settle shimmer
    const chimeOsc = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chimeOsc.type = 'triangle';
    chimeOsc.frequency.setValueAtTime(tone.chime, now + 0.05);
    chimeGain.gain.setValueAtTime(0.0001, now + 0.05);
    chimeGain.gain.linearRampToValueAtTime(0.028, now + 0.085);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

    chimeOsc.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chimeOsc.start(now + 0.05);
    chimeOsc.stop(now + 0.34);
  } catch {
    // Ignore if audio context is blocked
  }
}

/**
 * Plays a very subtle tactile tick when switching workspace tabs.
 */
export function playTabSwitchSfx(): void {
  try {
    const ctx = getUiAudioCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.024, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  } catch {
    // Ignore audio errors
  }
}
