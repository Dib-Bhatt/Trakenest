import type {
  AudioClip,
  MasteringAnalysis,
  MasteringSettings,
  MasteringTarget,
  Track,
} from '../types/studio';
import { FxChain } from './FxChain';

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

function gainToDb(gain: number): number {
  if (gain <= 1e-6) return -120;
  return 20 * Math.log10(gain);
}

function createTapeWarmthCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buf = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buf);
  const k = 1 + Math.max(0, Math.min(1, amount)) * 3.2;
  const denom = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * k) / denom;
  }
  return curve;
}

export class MasteringChain {
  public readonly input: GainNode;
  public readonly output: GainNode;

  private bypassDry: GainNode;
  private wetOut: GainNode;

  private subEq: BiquadFilterNode;
  private lowMidEq: BiquadFilterNode;
  private presenceEq: BiquadFilterNode;
  private airEq: BiquadFilterNode;
  private glueComp: DynamicsCompressorNode;
  private exciter: WaveShaperNode;

  // M/S Stereo Width Matrix
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;
  private midGain: GainNode;
  private sideGain: GainNode;

  private makeupGain: GainNode;
  private limiter: DynamicsCompressorNode;
  private ceilingGain: GainNode;

  private ctx: BaseAudioContext;
  private currentWarmthKey = '';

  constructor(ctx: BaseAudioContext, settings: MasteringSettings) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.bypassDry = ctx.createGain();
    this.wetOut = ctx.createGain();

    this.subEq = ctx.createBiquadFilter();
    this.subEq.type = 'lowshelf';
    this.subEq.frequency.value = 48;

    this.lowMidEq = ctx.createBiquadFilter();
    this.lowMidEq.type = 'peaking';
    this.lowMidEq.frequency.value = 280;
    this.lowMidEq.Q.value = 1.0;

    this.presenceEq = ctx.createBiquadFilter();
    this.presenceEq.type = 'peaking';
    this.presenceEq.frequency.value = 3200;
    this.presenceEq.Q.value = 0.9;

    this.airEq = ctx.createBiquadFilter();
    this.airEq.type = 'highshelf';
    this.airEq.frequency.value = 11000;

    this.glueComp = ctx.createDynamicsCompressor();
    this.glueComp.knee.value = 8;
    this.glueComp.attack.value = 0.015;
    this.glueComp.release.value = 0.16;

    this.exciter = ctx.createWaveShaper();
    this.exciter.oversample = '2x';

    // Mid/Side Stereo Widener:
    // L_out = L*(1+w)/2 + R*(1-w)/2 ; simpler exact M/S via gain matrix:
    // M = 0.5*(L+R), S = 0.5*(L-R); L_out = M*1 + S*width, R_out = M*1 - S*width
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.midGain = ctx.createGain();
    this.sideGain = ctx.createGain();

    const midL = ctx.createGain();
    const midR = ctx.createGain();
    midL.gain.value = 0.5;
    midR.gain.value = 0.5;

    const sideL = ctx.createGain();
    const sideR = ctx.createGain();
    sideL.gain.value = 0.5;
    sideR.gain.value = -0.5;

    const sideInvert = ctx.createGain();
    sideInvert.gain.value = -1;

    this.makeupGain = ctx.createGain();

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.ratio.value = 20;
    this.limiter.knee.value = 0.5;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.06;

    this.ceilingGain = ctx.createGain();

    // Bypass path
    this.input.connect(this.bypassDry);
    this.bypassDry.connect(this.output);

    // Master Chain path
    this.input.connect(this.subEq);
    this.subEq.connect(this.lowMidEq);
    this.lowMidEq.connect(this.presenceEq);
    this.presenceEq.connect(this.airEq);
    this.airEq.connect(this.glueComp);
    this.glueComp.connect(this.exciter);

    // M/S matrix
    this.exciter.connect(this.splitter);
    this.splitter.connect(midL, 0);
    this.splitter.connect(midR, 1);
    midL.connect(this.midGain);
    midR.connect(this.midGain);

    this.splitter.connect(sideL, 0);
    this.splitter.connect(sideR, 1);
    sideL.connect(this.sideGain);
    sideR.connect(this.sideGain);

    // Recombine M + S -> Left, M - S -> Right
    this.midGain.connect(this.merger, 0, 0);
    this.sideGain.connect(this.merger, 0, 0);

    this.midGain.connect(this.merger, 0, 1);
    this.sideGain.connect(sideInvert);
    sideInvert.connect(this.merger, 0, 1);

    this.merger.connect(this.makeupGain);
    this.makeupGain.connect(this.limiter);
    this.limiter.connect(this.ceilingGain);
    this.ceilingGain.connect(this.wetOut);
    this.wetOut.connect(this.output);

    this.update(settings);
  }

  public update(settings: MasteringSettings) {
    const now = this.ctx.currentTime;
    this.bypassDry.gain.setTargetAtTime(settings.enabled ? 0 : 1, now, 0.012);
    this.wetOut.gain.setTargetAtTime(settings.enabled ? 1 : 0, now, 0.012);

    this.subEq.gain.setTargetAtTime(settings.subDb, now, 0.015);
    this.lowMidEq.gain.setTargetAtTime(settings.lowMidDb, now, 0.015);
    this.presenceEq.gain.setTargetAtTime(settings.presenceDb, now, 0.015);
    this.airEq.gain.setTargetAtTime(settings.airDb, now, 0.015);

    this.glueComp.threshold.setTargetAtTime(settings.glueThresholdDb, now, 0.015);
    this.glueComp.ratio.setTargetAtTime(settings.glueRatio, now, 0.015);

    const warmthKey = settings.tapeWarmth.toFixed(2);
    if (warmthKey !== this.currentWarmthKey) {
      this.exciter.curve = createTapeWarmthCurve(settings.tapeWarmth);
      this.currentWarmthKey = warmthKey;
    }

    this.midGain.gain.setTargetAtTime(1.0, now, 0.015);
    this.sideGain.gain.setTargetAtTime(settings.stereoWidth, now, 0.015);

    this.makeupGain.gain.setTargetAtTime(dbToGain(settings.makeupGainDb), now, 0.015);
    this.limiter.threshold.setTargetAtTime(settings.limiterCeilingDb - 0.5, now, 0.015);
    this.ceilingGain.gain.setTargetAtTime(dbToGain(settings.limiterCeilingDb), now, 0.015);
  }
}

export function extractPeaks(buffer: AudioBuffer, numPeaks = 160): number[] {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const blockSize = Math.max(1, Math.floor(ch0.length / numPeaks));
  const peaks: number[] = [];

  for (let i = 0; i < numPeaks; i++) {
    const start = i * blockSize;
    const end = Math.min(ch0.length, start + blockSize);
    let maxVal = 0;
    for (let j = start; j < end; j += Math.max(1, Math.floor(blockSize / 24))) {
      const v = Math.max(Math.abs(ch0[j]), Math.abs(ch1[j]));
      if (v > maxVal) maxVal = v;
    }
    peaks.push(Number(Math.min(1, maxVal).toFixed(3)));
  }
  return peaks;
}

export function audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const dataSize = length * numChannels * bytesPerSample;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return arrayBuffer;
}

export function getProjectDuration(clips: AudioClip[]): number {
  let maxEnd = 8;
  for (const clip of clips) {
    const total = clip.startTime + clip.duration * Math.max(1, clip.loopCount || 1);
    if (total > maxEnd) maxEnd = total;
  }
  return Math.min(300, Math.ceil(maxEnd * 10) / 10);
}

async function renderTimelineOffline(
  tracks: Track[],
  clips: AudioClip[],
  bufferCache: Map<string, AudioBuffer>,
  mastering?: MasteringSettings
): Promise<AudioBuffer> {
  const sampleRate = 48000;
  const duration = Math.max(4, getProjectDuration(clips));
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);

  const anySolo = tracks.some((t) => t.solo);
  const masterInput = ctx.createGain();

  if (mastering) {
    const masterChain = new MasteringChain(ctx, mastering);
    masterInput.connect(masterChain.input);
    masterChain.output.connect(ctx.destination);
  } else {
    masterInput.connect(ctx.destination);
  }

  for (const track of tracks) {
    const audible = anySolo ? track.solo : !track.muted;
    if (!audible) continue;

    const trackClips = clips.filter((c) => c.trackId === track.id);
    if (trackClips.length === 0) continue;

    const fxChain = new FxChain(ctx, track.fxParams, track.fxBlend, track.fxBypassed);
    const panner = ctx.createStereoPanner();
    panner.pan.value = track.pan;
    const vol = ctx.createGain();
    vol.gain.value = track.volume;

    fxChain.output.connect(panner);
    panner.connect(vol);
    vol.connect(masterInput);

    for (const clip of trackClips) {
      const buf = bufferCache.get(clip.id) || bufferCache.get(clip.audioUrl);
      if (!buf) continue;
      const loops = Math.max(1, clip.loopCount || 1);
      for (let i = 0; i < loops; i++) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const clipGain = ctx.createGain();
        clipGain.gain.value = clip.gain ?? 1;
        src.connect(clipGain);
        clipGain.connect(fxChain.input);

        const startAt = Math.max(0, clip.startTime + i * clip.duration);
        const playDur = Math.min(clip.duration, Math.max(0.05, buf.duration - (clip.offset || 0)));
        src.start(startAt, clip.offset || 0, playDur);
      }
    }
  }

  return ctx.startRendering();
}

function measureBufferStats(buf: AudioBuffer) {
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
  let sumSq = 0;
  let peak = 0;
  let activeCount = 0;

  // Approximate 3-band spectral energy via simple 1-pole crossover filters
  let lpState = 0;
  let hpState = 0;
  let prevSample = 0;
  let lowEnergy = 0;
  let midEnergy = 0;
  let highEnergy = 0;

  const alphaLow = 0.032; // ~250 Hz @ 48kHz
  const alphaHigh = 0.62; // ~4 kHz @ 48kHz

  for (let i = 0; i < ch0.length; i++) {
    const mono = 0.5 * (ch0[i] + ch1[i]);
    const absMax = Math.max(Math.abs(ch0[i]), Math.abs(ch1[i]));
    if (absMax > peak) peak = absMax;
    if (absMax > 0.002) {
      sumSq += mono * mono;
      activeCount++;
    }

    lpState = lpState + alphaLow * (mono - lpState);
    hpState = alphaHigh * (hpState + mono - prevSample);
    prevSample = mono;
    const mid = mono - lpState - hpState;

    lowEnergy += lpState * lpState;
    midEnergy += mid * mid;
    highEnergy += hpState * hpState;
  }

  const rms = activeCount > 0 ? Math.sqrt(sumSq / activeCount) : 1e-5;
  const lufs = Math.max(-48, Math.min(-4, gainToDb(rms) - 0.69));
  const peakDb = Math.max(-60, gainToDb(Math.max(1e-5, peak)));
  const dynamicRangeDb = Math.max(2, peakDb - gainToDb(rms));

  const totalSpec = Math.max(1e-9, lowEnergy + midEnergy + highEnergy);
  return {
    lufs: Number(lufs.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
    dynamicRangeDb: Number(dynamicRangeDb.toFixed(1)),
    lowPct: Math.round((lowEnergy / totalSpec) * 100),
    midPct: Math.round((midEnergy / totalSpec) * 100),
    highPct: Math.round((highEnergy / totalSpec) * 100),
  };
}

export async function analyzeAndAutoMaster(
  tracks: Track[],
  clips: AudioClip[],
  bufferCache: Map<string, AudioBuffer>,
  target: MasteringTarget
): Promise<{ settings: MasteringSettings; analysis: MasteringAnalysis }> {
  const rawBuffer = await renderTimelineOffline(tracks, clips, bufferCache);
  const rawStats = measureBufferStats(rawBuffer);

  const targetLufsMap: Record<MasteringTarget, number> = {
    streaming: -14.0,
    club: -9.5,
    'warm-analog': -12.0,
    acoustic: -16.0,
    broadcast: -16.0,
  };
  const targetLufs = targetLufsMap[target];

  // Solve corrective EQ from spectral balance
  let subDb = 0.6;
  let lowMidDb = -1.0;
  let presenceDb = 0.8;
  let airDb = 1.2;

  if (rawStats.lowPct > 42) {
    subDb = -0.8;
    lowMidDb = -2.4;
  } else if (rawStats.lowPct < 22) {
    subDb = 2.0;
  }

  if (rawStats.midPct > 55) {
    lowMidDb -= 1.0;
  }

  if (rawStats.highPct < 14) {
    presenceDb = 1.6;
    airDb = 2.6;
  } else if (rawStats.highPct > 30) {
    airDb = -0.5;
  }

  const neededGain = Math.max(0, Math.min(10, targetLufs - rawStats.lufs));

  const settings: MasteringSettings = {
    enabled: true,
    target,
    subDb: Number(subDb.toFixed(1)),
    lowMidDb: Number(lowMidDb.toFixed(1)),
    presenceDb: Number(presenceDb.toFixed(1)),
    airDb: Number(airDb.toFixed(1)),
    glueThresholdDb: target === 'club' ? -18 : target === 'acoustic' ? -12 : -15,
    glueRatio: target === 'club' ? 3.5 : target === 'acoustic' ? 1.8 : 2.5,
    tapeWarmth: target === 'warm-analog' ? 0.38 : target === 'acoustic' ? 0.14 : 0.22,
    stereoWidth: target === 'acoustic' ? 1.06 : target === 'broadcast' ? 1.0 : 1.18,
    limiterCeilingDb: target === 'streaming' ? -1.0 : -0.3,
    makeupGainDb: Number(neededGain.toFixed(1)),
  };

  const masteredBuffer = await renderTimelineOffline(tracks, clips, bufferCache, settings);
  const masteredStats = measureBufferStats(masteredBuffer);

  const notes: string[] = [];
  if (lowMidDb <= -1.8) notes.push('Cleaned 280 Hz low-mid buildup for vocal & guitar separation');
  if (airDb >= 2.0) notes.push('Added 11 kHz harmonic air shelf to open top-end detail');
  if (subDb >= 1.5) notes.push('Reinforced 48 Hz sub weight for full-range translation');
  notes.push(
    `Calibrated bus compression (${settings.glueRatio}:1) and brickwall ceiling (${settings.limiterCeilingDb} dBFS) to target ${targetLufs} LUFS`
  );

  return {
    settings,
    analysis: {
      analyzedAt: Date.now(),
      rawLufs: rawStats.lufs,
      masteredLufs: masteredStats.lufs,
      rawPeakDb: rawStats.peakDb,
      masteredPeakDb: masteredStats.peakDb,
      dynamicRangeDb: masteredStats.dynamicRangeDb,
      spectralBalance: {
        lowPct: masteredStats.lowPct,
        midPct: masteredStats.midPct,
        highPct: masteredStats.highPct,
      },
      notes,
    },
  };
}

export async function exportMasteredWav(
  tracks: Track[],
  clips: AudioClip[],
  bufferCache: Map<string, AudioBuffer>,
  mastering: MasteringSettings
): Promise<Blob> {
  const rendered = await renderTimelineOffline(tracks, clips, bufferCache, mastering);
  const wav = audioBufferToWav(rendered);
  return new Blob([wav], { type: 'audio/wav' });
}
