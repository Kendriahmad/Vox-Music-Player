import type {
  AudioMetrics,
  EqBandId,
  EqPresetId,
  EqSettings,
  PlayerState,
  RepeatMode,
  Track,
} from '../types/player';
import { ensureDemoTrackAudioUrl } from './DemoSynthGenerator';

type Listener = () => void;

export interface AudioEngineCallbacks {
  readonly onTrackEnded: () => void;
  readonly onTrackError: (trackId: string, reason: string) => void;
  readonly onSleepTimerElapsed?: () => void;
}

export interface EqPresetDefinition {
  readonly subBass: number;
  readonly bass: number;
  readonly mid: number;
  readonly presence: number;
  readonly treble: number;
  readonly label: string;
}

export const EQ_PRESETS: Record<Exclude<EqPresetId, 'custom'>, EqPresetDefinition> = {
  flat: { subBass: 0, bass: 0, mid: 0, presence: 0, treble: 0, label: 'Flat' },
  'bass-boost': { subBass: 5.5, bass: 4, mid: 0, presence: 0.5, treble: 1, label: 'Bass Boost' },
  pop: { subBass: -1, bass: 2.5, mid: 3.5, presence: 2, treble: -0.5, label: 'Pop' },
  rock: { subBass: 4, bass: 2.5, mid: -1.5, presence: 3, treble: 4, label: 'Rock' },
  vocal: { subBass: -2, bass: -1, mid: 3.5, presence: 4, treble: 1.5, label: 'Vocal' },
  acoustic: { subBass: 2.5, bass: 1.5, mid: 1, presence: 2.5, treble: 2, label: 'Acoustic' },
  night: { subBass: -3.5, bass: -2, mid: 1.5, presence: 0.5, treble: -2.5, label: 'Night' },
};

const AUDIO_STORAGE_KEY = 'vox.audio.v1';

interface LegacyEqShape {
  low?: number;
  mid?: number;
  high?: number;
  subBass?: number;
  bass?: number;
  presence?: number;
  treble?: number;
  preset?: string;
}

interface PersistedAudioPrefs {
  volume?: number;
  shuffle?: boolean;
  repeat?: RepeatMode;
  playbackRate?: number;
  eq?: LegacyEqShape;
}

function loadPersistedAudioPrefs(): PersistedAudioPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedAudioPrefs;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Lightweight streaming Web Audio engine with real 5-band hardware EQ:
 * HTMLAudioElement -> MediaElementAudioSourceNode
 *   -> Sub-Bass (60 Hz) -> Bass (230 Hz) -> Mid (910 Hz) -> High-Mid (3.6 kHz) -> Treble (14 kHz)
 *   -> AnalyserNode -> GainNode -> destination
 */
export class AudioEngine {
  private readonly audio: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private subBassFilter: BiquadFilterNode | null = null;
  private bassFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private presenceFilter: BiquadFilterNode | null = null;
  private trebleFilter: BiquadFilterNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;

  private freqScratch = new Uint8Array(1024);
  private timeScratch = new Uint8Array(2048);

  private readonly listeners = new Set<Listener>();
  private callbacks: AudioEngineCallbacks | null = null;
  private rafTimeTimer: number | null = null;
  private sleepInterval: number | null = null;
  private lastMediaPosSync = 0;

  private state: PlayerState;

  constructor() {
    const saved = loadPersistedAudioPrefs();
    const initialVolume =
      typeof saved.volume === 'number' && Number.isFinite(saved.volume)
        ? Math.max(0, Math.min(1, saved.volume))
        : 0.78;
    const initialRate =
      typeof saved.playbackRate === 'number' &&
      [0.75, 1, 1.25, 1.5].includes(saved.playbackRate)
        ? saved.playbackRate
        : 1;
    const initialRepeat: RepeatMode =
      saved.repeat === 'all' || saved.repeat === 'one' ? saved.repeat : 'off';
    const clampDb = (v: unknown, fallback = 0): number =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(-12, Math.min(12, v)) : fallback;
    const validPresetIds = new Set<EqPresetId>([
      'flat',
      'bass-boost',
      'pop',
      'rock',
      'vocal',
      'acoustic',
      'night',
      'custom',
    ]);
    const savedEq = saved.eq;
    const initialEq: EqSettings = savedEq
      ? {
          subBass: clampDb(savedEq.subBass ?? savedEq.low, 0),
          bass: clampDb(savedEq.bass ?? savedEq.low, 0),
          mid: clampDb(savedEq.mid, 0),
          presence: clampDb(
            savedEq.presence ?? (typeof savedEq.high === 'number' ? savedEq.high * 0.5 : 0),
            0
          ),
          treble: clampDb(savedEq.treble ?? savedEq.high, 0),
          preset:
            typeof savedEq.preset === 'string' && validPresetIds.has(savedEq.preset as EqPresetId)
              ? (savedEq.preset as EqPresetId)
              : 'custom',
        }
      : { subBass: 0, bass: 0, mid: 0, presence: 0, treble: 0, preset: 'flat' };

    this.state = {
      currentTrackId: null,
      isPlaying: false,
      isBuffering: false,
      currentTime: 0,
      duration: 0,
      volume: initialVolume,
      isMuted: false,
      shuffle: Boolean(saved.shuffle),
      repeat: initialRepeat,
      playbackRate: initialRate,
      eq: initialEq,
      sleepTimerEndsAt: null,
      playbackError: null,
      sampleRateHz: 48000,
    };

    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.crossOrigin = 'anonymous';
    this.audio.setAttribute('playsinline', '');
    this.audio.volume = initialVolume;
    this.audio.playbackRate = initialRate;
    this.bindAudioEvents();
    this.bindVisibilityLifecycle();
  }

  private bindVisibilityLifecycle(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        // Conserve battery & CPU while backgrounded; native HTMLAudioElement continues playback
        this.stopSmoothClock();
        return;
      }
      if (this.state.isPlaying) {
        if (this.audioCtx?.state === 'suspended') {
          void this.audioCtx.resume();
        }
        this.updateState({ currentTime: this.audio.currentTime });
        this.startSmoothClock();
      }
    });
  }

  private syncMediaSessionPosition(force = false): void {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    const now = Date.now();
    if (!force && now - this.lastMediaPosSync < 1000) return;
    const duration = this.state.duration > 0 ? this.state.duration : this.audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const position = Math.max(0, Math.min(duration, this.audio.currentTime || 0));
    const playbackRate =
      Number.isFinite(this.state.playbackRate) && this.state.playbackRate > 0
        ? this.state.playbackRate
        : 1;
    try {
      navigator.mediaSession.setPositionState({ duration, playbackRate, position });
      this.lastMediaPosSync = now;
    } catch {
      // Ignore platforms with strict MediaSession state validation
    }
  }

  private persistPrefs(): void {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedAudioPrefs = {
        volume: this.state.volume,
        shuffle: this.state.shuffle,
        repeat: this.state.repeat,
        playbackRate: this.state.playbackRate,
        eq: this.state.eq,
      };
      window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }

  public setCallbacks(callbacks: AudioEngineCallbacks): void {
    this.callbacks = callbacks;
  }

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): PlayerState => {
    return this.state;
  };

  private updateState(patch: Partial<PlayerState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private ensureAudioGraph(): void {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      return;
    }

    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(this.audio);

    const subBass = ctx.createBiquadFilter();
    subBass.type = 'lowshelf';
    subBass.frequency.setValueAtTime(60, ctx.currentTime);
    subBass.gain.setValueAtTime(this.state.eq.subBass, ctx.currentTime);

    const bass = ctx.createBiquadFilter();
    bass.type = 'peaking';
    bass.frequency.setValueAtTime(230, ctx.currentTime);
    bass.Q.setValueAtTime(1.0, ctx.currentTime);
    bass.gain.setValueAtTime(this.state.eq.bass, ctx.currentTime);

    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.setValueAtTime(910, ctx.currentTime);
    mid.Q.setValueAtTime(1.0, ctx.currentTime);
    mid.gain.setValueAtTime(this.state.eq.mid, ctx.currentTime);

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.setValueAtTime(3600, ctx.currentTime);
    presence.Q.setValueAtTime(1.0, ctx.currentTime);
    presence.gain.setValueAtTime(this.state.eq.presence, ctx.currentTime);

    const treble = ctx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.setValueAtTime(14000, ctx.currentTime);
    treble.gain.setValueAtTime(this.state.eq.treble, ctx.currentTime);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.82;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -12;

    const gain = ctx.createGain();
    const targetGain = this.state.isMuted ? 0 : this.state.volume;
    gain.gain.setValueAtTime(targetGain, ctx.currentTime);

    source.connect(subBass);
    subBass.connect(bass);
    bass.connect(mid);
    mid.connect(presence);
    presence.connect(treble);
    treble.connect(analyser);
    analyser.connect(gain);
    gain.connect(ctx.destination);

    this.audioCtx = ctx;
    this.sourceNode = source;
    this.subBassFilter = subBass;
    this.bassFilter = bass;
    this.midFilter = mid;
    this.presenceFilter = presence;
    this.trebleFilter = treble;
    this.analyserNode = analyser;
    this.gainNode = gain;
    this.freqScratch = new Uint8Array(analyser.frequencyBinCount);
    this.timeScratch = new Uint8Array(analyser.fftSize);

    this.updateState({ sampleRateHz: ctx.sampleRate });
  }

  private bindAudioEvents(): void {
    this.audio.addEventListener('loadedmetadata', () => {
      const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.state.duration;
      this.audio.playbackRate = this.state.playbackRate;
      this.updateState({
        duration: dur,
        isBuffering: false,
      });
      this.syncMediaSessionPosition(true);
    });

    this.audio.addEventListener('waiting', () => {
      this.updateState({ isBuffering: true });
    });

    this.audio.addEventListener('canplay', () => {
      this.updateState({ isBuffering: false });
    });

    this.audio.addEventListener('play', () => {
      this.updateState({ isPlaying: true, playbackError: null });
      this.syncMediaSessionPosition(true);
      this.startSmoothClock();
    });

    this.audio.addEventListener('pause', () => {
      this.updateState({ isPlaying: false });
      this.syncMediaSessionPosition(true);
      this.stopSmoothClock();
    });

    this.audio.addEventListener('timeupdate', () => {
      if (!this.state.isPlaying) {
        this.updateState({ currentTime: this.audio.currentTime });
      }
      this.syncMediaSessionPosition(false);
    });

    this.audio.addEventListener('ended', () => {
      this.stopSmoothClock();
      if (this.state.repeat === 'one') {
        this.audio.currentTime = 0;
        void this.play();
        return;
      }
      this.updateState({ isPlaying: false });
      this.callbacks?.onTrackEnded();
    });

    this.audio.addEventListener('error', () => {
      this.stopSmoothClock();
      const mediaErr = this.audio.error;
      const reason =
        mediaErr?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
          ? 'Unsupported or corrupted audio stream'
          : mediaErr?.code === MediaError.MEDIA_ERR_DECODE
            ? 'Audio decoding failed for this file'
            : 'Unable to play audio source';

      const failedTrackId = this.state.currentTrackId;
      this.updateState({
        isPlaying: false,
        isBuffering: false,
        playbackError: reason,
      });

      if (failedTrackId) {
        this.callbacks?.onTrackError(failedTrackId, reason);
      }
    });
  }

  private startSmoothClock(): void {
    this.stopSmoothClock();
    let lastEmit = 0;
    const tick = (now: number): void => {
      if (!this.state.isPlaying) {
        return;
      }
      if (now - lastEmit >= 48) {
        lastEmit = now;
        const ct = this.audio.currentTime;
        if (Math.abs(ct - this.state.currentTime) >= 0.02) {
          this.updateState({ currentTime: ct });
        }
      }
      this.rafTimeTimer = window.requestAnimationFrame(tick);
    };
    this.rafTimeTimer = window.requestAnimationFrame(tick);
  }

  private stopSmoothClock(): void {
    if (this.rafTimeTimer !== null) {
      window.cancelAnimationFrame(this.rafTimeTimer);
      this.rafTimeTimer = null;
    }
  }

  public async loadTrack(track: Track, autoPlay: boolean): Promise<void> {
    this.stopSmoothClock();

    let resolvedSrc = track.src;
    if (!resolvedSrc && track.isDemo && track.demoPresetId) {
      resolvedSrc = ensureDemoTrackAudioUrl(track.demoPresetId);
    }

    this.audio.pause();
    this.audio.src = resolvedSrc;
    this.audio.currentTime = 0;
    this.audio.playbackRate = this.state.playbackRate;

    this.updateState({
      currentTrackId: track.id,
      currentTime: 0,
      duration: track.duration > 0 ? track.duration : 0,
      isPlaying: false,
      isBuffering: autoPlay,
      playbackError: null,
    });

    if (autoPlay) {
      await this.play();
    }
  }

  public clearTrack(): void {
    this.stopSmoothClock();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.updateState({
      currentTrackId: null,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      isBuffering: false,
      playbackError: null,
    });
  }

  public async play(): Promise<void> {
    if (!this.audio.src) {
      return;
    }
    this.ensureAudioGraph();
    try {
      await this.audio.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const message = err instanceof Error ? err.message : 'Playback blocked or failed';
      this.updateState({ isPlaying: false, isBuffering: false, playbackError: message });
    }
  }

  public pause(): void {
    this.audio.pause();
  }

  public async togglePlay(): Promise<void> {
    if (this.state.isPlaying) {
      this.pause();
    } else {
      await this.play();
    }
  }

  public seek(timeSec: number): void {
    const maxDur = this.state.duration > 0 ? this.state.duration : this.audio.duration || 0;
    const clamped = Math.max(0, Math.min(maxDur, timeSec));
    if (Number.isFinite(clamped)) {
      this.audio.currentTime = clamped;
      this.updateState({ currentTime: clamped });
      this.syncMediaSessionPosition(true);
    }
  }

  public seekBy(deltaSec: number): void {
    this.seek(this.state.currentTime + deltaSec);
  }

  public setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    const unmuted = clamped > 0 ? false : this.state.isMuted;
    this.applyGain(unmuted ? 0 : clamped);
    this.updateState({
      volume: clamped,
      isMuted: unmuted,
    });
    this.persistPrefs();
  }

  public toggleMute(): void {
    const nextMuted = !this.state.isMuted;
    this.applyGain(nextMuted ? 0 : this.state.volume);
    this.updateState({ isMuted: nextMuted });
  }

  private applyGain(effectiveVolume: number): void {
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(effectiveVolume, this.audioCtx.currentTime, 0.015);
    } else {
      this.audio.volume = effectiveVolume;
    }
  }

  private applyEqNodes(eq: EqSettings): void {
    if (!this.audioCtx) return;
    const t = this.audioCtx.currentTime;
    this.subBassFilter?.gain.setTargetAtTime(eq.subBass, t, 0.02);
    this.bassFilter?.gain.setTargetAtTime(eq.bass, t, 0.02);
    this.midFilter?.gain.setTargetAtTime(eq.mid, t, 0.02);
    this.presenceFilter?.gain.setTargetAtTime(eq.presence, t, 0.02);
    this.trebleFilter?.gain.setTargetAtTime(eq.treble, t, 0.02);
  }

  public setEqBand(band: EqBandId, db: number): void {
    const clamped = Math.max(-12, Math.min(12, Math.round(db * 2) / 2));
    const nextEq: EqSettings = {
      ...this.state.eq,
      [band]: clamped,
      preset: 'custom',
    };
    this.applyEqNodes(nextEq);
    this.updateState({ eq: nextEq });
    this.persistPrefs();
  }

  public applyEqPreset(preset: Exclude<EqPresetId, 'custom'>): void {
    const def = EQ_PRESETS[preset];
    const nextEq: EqSettings = {
      subBass: def.subBass,
      bass: def.bass,
      mid: def.mid,
      presence: def.presence,
      treble: def.treble,
      preset,
    };
    this.applyEqNodes(nextEq);
    this.updateState({ eq: nextEq });
    this.persistPrefs();
  }

  public setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2, rate));
    this.audio.playbackRate = clamped;
    this.updateState({ playbackRate: clamped });
    this.syncMediaSessionPosition(true);
    this.persistPrefs();
  }

  public setSleepTimer(minutes: number | null): void {
    if (this.sleepInterval !== null) {
      window.clearInterval(this.sleepInterval);
      this.sleepInterval = null;
    }
    if (minutes === null || minutes <= 0) {
      this.updateState({ sleepTimerEndsAt: null });
      return;
    }

    const endsAt = Date.now() + minutes * 60_000;
    this.updateState({ sleepTimerEndsAt: endsAt });

    this.sleepInterval = window.setInterval(() => {
      if (this.state.sleepTimerEndsAt === null) {
        if (this.sleepInterval !== null) {
          window.clearInterval(this.sleepInterval);
          this.sleepInterval = null;
        }
        return;
      }
      if (Date.now() >= this.state.sleepTimerEndsAt) {
        if (this.sleepInterval !== null) {
          window.clearInterval(this.sleepInterval);
          this.sleepInterval = null;
        }
        this.pause();
        this.updateState({ sleepTimerEndsAt: null });
        this.callbacks?.onSleepTimerElapsed?.();
      }
    }, 1000);
  }

  public toggleShuffle(): void {
    this.updateState({ shuffle: !this.state.shuffle });
    this.persistPrefs();
  }

  public cycleRepeat(): void {
    const order: readonly RepeatMode[] = ['off', 'all', 'one'];
    const currentIndex = order.indexOf(this.state.repeat);
    const next = order[(currentIndex + 1) % order.length] ?? 'off';
    this.updateState({ repeat: next });
    this.persistPrefs();
  }

  public readFrequencyData(): Uint8Array {
    if (this.analyserNode && this.state.isPlaying) {
      this.analyserNode.getByteFrequencyData(this.freqScratch);
    } else {
      for (let i = 0; i < this.freqScratch.length; i++) {
        this.freqScratch[i] = Math.floor((this.freqScratch[i] ?? 0) * 0.86);
      }
    }
    return this.freqScratch;
  }

  public readTimeDomainData(): Uint8Array {
    if (this.analyserNode && this.state.isPlaying) {
      this.analyserNode.getByteTimeDomainData(this.timeScratch);
    } else {
      for (let i = 0; i < this.timeScratch.length; i++) {
        const cur = this.timeScratch[i] ?? 128;
        this.timeScratch[i] = Math.round(128 + (cur - 128) * 0.84);
      }
    }
    return this.timeScratch;
  }

  public readMetrics(): AudioMetrics {
    const freq = this.readFrequencyData();
    const len = freq.length;
    if (len === 0) {
      return { rms: 0, bass: 0, mid: 0, treble: 0 };
    }

    let bassSum = 0;
    const bassEnd = Math.min(len, 18);
    for (let i = 1; i < bassEnd; i++) {
      bassSum += freq[i] ?? 0;
    }

    let midSum = 0;
    const midEnd = Math.min(len, 140);
    for (let i = bassEnd; i < midEnd; i++) {
      midSum += freq[i] ?? 0;
    }

    let trebleSum = 0;
    const trebleEnd = Math.min(len, 420);
    for (let i = midEnd; i < trebleEnd; i++) {
      trebleSum += freq[i] ?? 0;
    }

    const bass = bassSum / (Math.max(1, bassEnd - 1) * 255);
    const mid = midSum / (Math.max(1, midEnd - bassEnd) * 255);
    const treble = trebleSum / (Math.max(1, trebleEnd - midEnd) * 255);
    const rms = Math.min(1, bass * 0.48 + mid * 0.36 + treble * 0.16);

    return { rms, bass, mid, treble };
  }

  public get hasActiveContext(): boolean {
    return this.sourceNode !== null;
  }
}
