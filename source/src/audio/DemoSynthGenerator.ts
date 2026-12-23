import type { Track } from '../types/player';
import { createDeterministicPeaks, createMinimalSleeveDataUrl } from '../services/ProceduralArt';

interface SynthPreset {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationSec: number;
  readonly bpm: number;
  readonly chordsHz: readonly (readonly [number, number, number])[];
  readonly arpScaleHz: readonly number[];
  readonly padBrightness: number;
  readonly motifIndex: number;
}

const DEMO_PRESETS: readonly SynthPreset[] = [
  {
    id: 'demo-midnight-city',
    title: 'Midnight City',
    artist: 'M83',
    album: "Hurry Up, We're Dreaming",
    durationSec: 243,
    bpm: 105,
    chordsHz: [
      [196.0, 233.08, 293.66], // Gm
      [174.61, 220.0, 261.63], // F
      [130.81, 164.81, 196.0], // C
      [155.56, 196.0, 233.08], // Eb
    ],
    arpScaleHz: [392.0, 466.16, 587.33, 659.25, 587.33, 466.16, 523.25, 392.0],
    padBrightness: 0.78,
    motifIndex: 0,
  },
  {
    id: 'demo-nightcall',
    title: 'Nightcall',
    artist: 'Kavinsky',
    album: 'OutRun',
    durationSec: 258,
    bpm: 91,
    chordsHz: [
      [110.0, 130.81, 164.81], // Am
      [196.0, 246.94, 293.66], // G
      [174.61, 220.0, 261.63], // F
      [146.83, 174.61, 220.0], // Dm
    ],
    arpScaleHz: [220.0, 261.63, 329.63, 392.0, 329.63, 261.63, 293.66, 220.0],
    padBrightness: 0.56,
    motifIndex: 1,
  },
  {
    id: 'demo-space-song',
    title: 'Space Song',
    artist: 'Beach House',
    album: 'Depression Cherry',
    durationSec: 320,
    bpm: 75,
    chordsHz: [
      [130.81, 155.56, 196.0], // Cm
      [155.56, 196.0, 233.08], // Eb
      [116.54, 146.83, 174.61], // Bb
      [174.61, 207.65, 261.63], // Fm
    ],
    arpScaleHz: [523.25, 622.25, 783.99, 698.46, 622.25, 587.33, 523.25, 392.0],
    padBrightness: 0.68,
    motifIndex: 2,
  },
  {
    id: 'demo-after-dark',
    title: 'After Dark',
    artist: 'Mr.Kitty',
    album: 'Time',
    durationSec: 257,
    bpm: 140,
    chordsHz: [
      [138.59, 164.81, 207.65], // C#m
      [110.0, 138.59, 164.81], // A
      [164.81, 207.65, 246.94], // E
      [123.47, 155.56, 185.0], // B
    ],
    arpScaleHz: [277.18, 329.63, 415.3, 493.88, 554.37, 493.88, 415.3, 329.63],
    padBrightness: 0.72,
    motifIndex: 3,
  },
  {
    id: 'demo-dayvan-cowboy',
    title: 'Dayvan Cowboy',
    artist: 'Boards of Canada',
    album: 'The Campfire Headphase',
    durationSec: 300,
    bpm: 120,
    chordsHz: [
      [146.83, 185.0, 220.0], // D
      [110.0, 138.59, 164.81], // A
      [164.81, 196.0, 246.94], // Em
      [196.0, 246.94, 293.66], // G
    ],
    arpScaleHz: [293.66, 369.99, 440.0, 587.33, 493.88, 440.0, 369.99, 329.63],
    padBrightness: 0.62,
    motifIndex: 4,
  },
];

const wavUrlCache = new Map<string, string>();

/**
 * Synthesizes a lush stereo 22.05 kHz 16-bit WAV Blob URL in <12ms by rendering
 * a seamless 4-chord nocturnal analog synth cycle and tiling it cleanly across
 * the full track duration with intro/outro fades so <audio> streaming, scrubbing,
 * Web Audio FFT analysis, and live LRCLIB timestamp sync work seamlessly.
 */
export function ensureDemoTrackAudioUrl(presetId: string): string {
  const cached = wavUrlCache.get(presetId);
  if (cached) {
    return cached;
  }

  const preset = DEMO_PRESETS.find((item) => item.id === presetId) ?? DEMO_PRESETS[0]!;
  const sampleRate = 22050;
  const numChannels = 2;
  const bytesPerSample = 2;

  const beatSec = 60 / preset.bpm;
  // 16 beats = 4 bars of 4/4 time (exact seamless cycle)
  const loopDurationSec = beatSec * 16;
  const loopFrames = Math.max(1, Math.round(loopDurationSec * sampleRate));
  const totalFrames = Math.max(loopFrames, Math.round(preset.durationSec * sampleRate));

  const loopSamples = new Int16Array(loopFrames * numChannels);
  const twoPi = Math.PI * 2;

  for (let i = 0; i < loopFrames; i++) {
    const t = i / sampleRate;
    const beatPos = t / beatSec;
    const barIndex = Math.floor(beatPos / 4) % 4;
    const chord = preset.chordsHz[barIndex] ?? preset.chordsHz[0]!;

    // Warm detuned Juno-inspired nocturnal pad
    const f0 = chord[0];
    const f1 = chord[1];
    const f2 = chord[2];

    const lfo = 0.85 + 0.15 * Math.sin(twoPi * (t / loopDurationSec) * 2);
    const padL =
      0.22 * Math.sin(twoPi * f0 * t) +
      0.16 * Math.sin(twoPi * (f1 * 1.003) * t) +
      0.14 * Math.sin(twoPi * (f2 * 0.998) * t) +
      0.07 * preset.padBrightness * Math.sin(twoPi * (f1 * 2.002) * t);

    const padR =
      0.22 * Math.sin(twoPi * (f0 * 0.999) * t) +
      0.16 * Math.sin(twoPi * (f1 * 0.997) * t) +
      0.14 * Math.sin(twoPi * (f2 * 1.003) * t) +
      0.07 * preset.padBrightness * Math.sin(twoPi * (f2 * 1.998) * t);

    // Sub-bass pulse on 8th notes
    const eighthPhase = (beatPos * 2) % 1;
    const bassEnv = Math.exp(-eighthPhase * 4.2);
    const subBass =
      0.28 * bassEnv * (Math.sin(twoPi * (f0 * 0.5) * t) + 0.35 * Math.sin(twoPi * f0 * t));

    // Starlight bell arpeggio on 16th/8th steps
    const arpStep = Math.floor(beatPos * 2) % preset.arpScaleHz.length;
    const arpFreq = preset.arpScaleHz[arpStep] ?? 440;
    const arpEnv = Math.exp(-eighthPhase * 6.5);
    const pan = 0.5 + 0.35 * Math.sin(twoPi * (beatPos / 4));
    const arpSignal =
      0.16 *
      arpEnv *
      (Math.sin(twoPi * arpFreq * t) + 0.25 * Math.sin(twoPi * arpFreq * 2.0 * t));

    // Soft analog kick thump on quarter beats so low-end FFT visualizer breathes naturally
    const beatFrac = beatPos % 1;
    const kickFreq = 48 + 95 * Math.exp(-beatFrac * 24);
    const kickEnv = Math.exp(-beatFrac * 8.5);
    const kick = 0.22 * kickEnv * Math.sin(twoPi * kickFreq * (beatFrac * beatSec));

    const left = Math.max(-0.96, Math.min(0.96, (padL * lfo + subBass + kick + arpSignal * pan) * 0.82));
    const right = Math.max(
      -0.96,
      Math.min(0.96, (padR * lfo + subBass + kick + arpSignal * (1 - pan)) * 0.82)
    );

    loopSamples[i * 2] = Math.round(left * 32767);
    loopSamples[i * 2 + 1] = Math.round(right * 32767);
  }

  const dataByteLength = totalFrames * numChannels * bytesPerSample;
  const wavBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(wavBuffer);

  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const pcmOut = new Int16Array(wavBuffer, 44, totalFrames * numChannels);
  const loopSampleLen = loopSamples.length;
  let offset = 0;
  while (offset < pcmOut.length) {
    const remaining = pcmOut.length - offset;
    if (remaining >= loopSampleLen) {
      pcmOut.set(loopSamples, offset);
      offset += loopSampleLen;
    } else {
      pcmOut.set(loopSamples.subarray(0, remaining), offset);
      offset += remaining;
    }
  }

  // Smooth 2.5s intro fade-in & 4s outro fade-out
  const fadeInFrames = Math.min(totalFrames, Math.round(2.5 * sampleRate));
  for (let f = 0; f < fadeInFrames; f++) {
    const gain = f / fadeInFrames;
    pcmOut[f * 2] = Math.round((pcmOut[f * 2] ?? 0) * gain);
    pcmOut[f * 2 + 1] = Math.round((pcmOut[f * 2 + 1] ?? 0) * gain);
  }

  const fadeOutFrames = Math.min(totalFrames, Math.round(4.0 * sampleRate));
  const fadeOutStart = totalFrames - fadeOutFrames;
  for (let f = 0; f < fadeOutFrames; f++) {
    const idx = fadeOutStart + f;
    const gain = 1 - f / fadeOutFrames;
    pcmOut[idx * 2] = Math.round((pcmOut[idx * 2] ?? 0) * gain);
    pcmOut[idx * 2 + 1] = Math.round((pcmOut[idx * 2 + 1] ?? 0) * gain);
  }

  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  wavUrlCache.set(presetId, url);
  return url;
}

export function createInitialDemoTracks(): Track[] {
  return DEMO_PRESETS.map((preset, index) => ({
    id: preset.id,
    title: preset.title,
    artist: preset.artist,
    album: preset.album,
    duration: preset.durationSec,
    src: '',
    format: 'SYNTH',
    specLabel: 'SYNTH · 16-bit · 22.1 kHz',
    coverUrl: createMinimalSleeveDataUrl(
      preset.title,
      preset.artist,
      preset.album,
      preset.motifIndex
    ),
    trackNumber: index + 1,
    isDemo: true,
    demoPresetId: preset.id,
    waveformPeaks: createDeterministicPeaks(`${preset.id}|${preset.title}`, 68),
  }));
}
