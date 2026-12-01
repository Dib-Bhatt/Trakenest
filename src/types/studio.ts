export type TrackInstrument = 'guitar' | 'voice' | 'bass' | 'drums' | 'synth';

export type DriveType =
  | 'clean'
  | 'warm-tube'
  | 'overdrive'
  | '70s-fuzz'
  | '90s-metal'
  | 'tape-sat';

export type ReverbType = 'room' | 'plate' | 'hall' | 'spring' | 'shimmer' | 'arena';

export interface FxParams {
  highpassHz: number;
  gateThresholdDb: number;
  compThresholdDb: number;
  compRatio: number;
  driveType: DriveType;
  driveAmount: number; // 0 to 1
  cabHz: number; // 1800 to 20000
  eqLowDb: number; // -12 to +12
  eqMidDb: number; // -12 to +12
  eqMidFreq: number; // 250 to 4500
  eqHighDb: number; // -12 to +12
  chorusRate: number; // 0.1 to 6 Hz
  chorusDepth: number; // 0 to 1
  chorusMix: number; // 0 to 1
  delayTimeMs: number; // 20 to 800
  delayFeedback: number; // 0 to 0.85
  delayMix: number; // 0 to 1
  reverbType: ReverbType;
  reverbMix: number; // 0 to 1
}

export interface FxPreset {
  id: string;
  name: string;
  instrument: 'guitar' | 'voice' | 'bass' | 'drums' | 'all';
  genre: string;
  category:
    | 'Recommended'
    | 'Rock & Metal'
    | 'Indie & Shoegaze'
    | 'Pop & R&B'
    | 'Acoustic & Blues'
    | 'Custom';
  description: string;
  image?: string;
  accentColor: string;
  params: FxParams;
}

export interface AudioClip {
  id: string;
  trackId: string;
  name: string;
  audioUrl: string;
  startTime: number; // seconds on timeline
  duration: number; // playable duration in seconds
  offset: number; // trim start offset within source buffer in seconds
  sourceDuration: number; // total duration of underlying buffer
  gain: number; // 0 to 2 linear gain
  loopCount: number; // 1 = no extra loops, >1 repeats
  peaks: number[]; // normalized 0..1 waveform envelope
  color?: string;
}

export interface Track {
  id: string;
  name: string;
  instrument: TrackInstrument;
  color: string;
  volume: number; // 0 to 1.5 (1 = 0dB)
  pan: number; // -1 to +1
  muted: boolean;
  solo: boolean;
  armed: boolean;
  fxPresetId: string | null;
  fxBlend: number; // 0 to 1
  fxBypassed: boolean;
  fxParams: FxParams;
}

export type MasteringTarget =
  | 'streaming'
  | 'club'
  | 'warm-analog'
  | 'acoustic'
  | 'broadcast';

export interface MasteringSettings {
  enabled: boolean;
  target: MasteringTarget;
  subDb: number; // 45 Hz shelf
  lowMidDb: number; // 280 Hz cut/boost
  presenceDb: number; // 3.2 kHz boost/cut
  airDb: number; // 11 kHz shelf
  glueThresholdDb: number;
  glueRatio: number;
  tapeWarmth: number; // 0 to 1
  stereoWidth: number; // 0.5 to 1.6
  limiterCeilingDb: number; // -3 to -0.1
  makeupGainDb: number; // 0 to 12
}

export interface MasteringAnalysis {
  analyzedAt: number;
  rawLufs: number;
  masteredLufs: number;
  rawPeakDb: number;
  masteredPeakDb: number;
  dynamicRangeDb: number;
  spectralBalance: {
    lowPct: number;
    midPct: number;
    highPct: number;
  };
  notes: string[];
}

export interface TimelineComment {
  id: string;
  authorName: string;
  authorColor: string;
  timeSec: number;
  text: string;
  createdAt: number;
}

export interface Collaborator {
  id: string;
  name: string;
  color: string;
  activeTrackId?: string | null;
  isRecording?: boolean;
  cursorTime?: number;
}

export interface StudioProject {
  id: string;
  name: string;
  bpm: number;
  timeSignature: '4/4' | '3/4' | '6/8';
  updatedAt: number;
  tracks: Track[];
  clips: AudioClip[];
  mastering: MasteringSettings;
  comments: TimelineComment[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  bpm: number;
  trackCount: number;
  clipCount: number;
  activeCollaborators: number;
  updatedAt: number;
}

export interface LatencyProfile {
  hardwareBaseMs: number;
  hardwareOutputMs: number;
  calibratedOffsetMs: number;
  rawInputMode: boolean; // disables browser AEC/AGC/NS
  selectedDeviceId: string;
  lastTestedAt: number | null;
}

export type WorkspaceView = 'arrange' | 'mixer' | 'fx' | 'master';
