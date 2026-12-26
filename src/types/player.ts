export type RepeatMode = 'off' | 'all' | 'one';

export type ThemeMode =
  | 'light'
  | 'dark'
  | 'cobalt'
  | 'brutalist'
  | 'crimson-bloom'
  | 'blue-reef'
  | 'glacier-slate'
  | 'forest-vinyl'
  | 'amber-tape'
  | 'graphite-lime';

export interface ThemeChangeOrigin {
  readonly x: number;
  readonly y: number;
}

export type TrackSortKey = 'default' | 'title' | 'artist' | 'duration';

export type AudioFormat = 'FLAC' | 'WAV' | 'MP3' | 'M4A' | 'OGG' | 'SYNTH';

export type EqBandId = 'subBass' | 'bass' | 'mid' | 'presence' | 'treble';

export type EqPresetId =
  | 'flat'
  | 'bass-boost'
  | 'pop'
  | 'rock'
  | 'vocal'
  | 'acoustic'
  | 'night'
  | 'custom';

export type AudioVisualizerStyle = 'bars' | 'ribbon' | 'spectrum' | 'oscilloscope';

export type MediaVisualizerStyle = 'vinyl-sleeve' | 'turntable' | 'pulse-halo' | 'minimal-frame';

export interface VisualPreferences {
  readonly audioVisualizer: AudioVisualizerStyle;
  readonly mediaVisualizer: MediaVisualizerStyle;
}

export interface IntroPreferences {
  readonly playOnLaunch: boolean;
  readonly soundEnabled: boolean;
}

export interface EqSettings {
  readonly subBass: number;
  readonly bass: number;
  readonly mid: number;
  readonly presence: number;
  readonly treble: number;
  readonly preset: EqPresetId;
}

export interface Track {
  readonly id: string;
  readonly fingerprint?: string;
  readonly originalFilename?: string;
  readonly filePath?: string;
  readonly coverFilename?: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly duration: number;
  readonly src: string;
  readonly format: AudioFormat;
  readonly specLabel: string;
  readonly coverUrl: string;
  readonly hasEmbeddedCover?: boolean;
  readonly trackNumber?: number;
  readonly fileSize?: number;
  readonly isDemo?: boolean;
  readonly demoPresetId?: string;
  readonly waveformPeaks: readonly number[];
  readonly errorReason?: string;
}

export interface Playlist {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly coverUrl: string;
  readonly customCover?: boolean;
  readonly trackIds: readonly string[];
  readonly isSystem?: boolean;
}

export interface ArtistInfo {
  readonly name: string;
  readonly subtitle: string;
  readonly summary: string;
  readonly thumbnailUrl: string | null;
  readonly source: string;
  readonly cachedOffline?: boolean;
}

export interface ArtistInfoState {
  readonly artistKey: string;
  readonly status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'offline';
  readonly info: ArtistInfo | null;
}

export interface LyricLine {
  readonly id: string;
  readonly timeSec: number;
  readonly text: string;
}

export interface LyricsSearchCandidate {
  readonly id: string;
  readonly trackName: string;
  readonly artistName: string;
  readonly albumName: string;
  readonly duration: number;
  readonly hasSynced: boolean;
  readonly instrumental: boolean;
  readonly syncedLyrics: string | null;
  readonly plainLyrics: string | null;
}

export type LyricsStatus =
  | 'idle'
  | 'loading'
  | 'synced'
  | 'plain'
  | 'instrumental'
  | 'unmatched'
  | 'offline';

export interface LyricsState {
  readonly trackId: string | null;
  readonly status: LyricsStatus;
  readonly lines: readonly LyricLine[];
  readonly plainText: string | null;
  readonly activeLineIndex: number;
  readonly sourceLabel: string;
}

export interface PlayerState {
  readonly currentTrackId: string | null;
  readonly isPlaying: boolean;
  readonly isBuffering: boolean;
  readonly currentTime: number;
  readonly duration: number;
  readonly volume: number;
  readonly isMuted: boolean;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
  readonly playbackRate: number;
  readonly eq: EqSettings;
  readonly sleepTimerEndsAt: number | null;
  readonly playbackError: string | null;
  readonly sampleRateHz: number;
}

export interface IngestNotice {
  readonly id: string;
  readonly tone: 'neutral' | 'amber' | 'error';
  readonly message: string;
  readonly timestamp: number;
}

export interface AudioMetrics {
  readonly rms: number;
  readonly bass: number;
  readonly mid: number;
  readonly treble: number;
}
