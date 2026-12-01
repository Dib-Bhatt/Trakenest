import type { DriveType, FxParams, ReverbType } from '../types/studio';

const impulseCache = new Map<string, AudioBuffer>();

function createDriveCurve(type: DriveType, amount: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const amt = Math.max(0, Math.min(1, amount));

  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    if (type === 'clean' || amt < 0.02) {
      curve[i] = x;
    } else if (type === 'warm-tube') {
      const k = 1 + amt * 8;
      curve[i] = Math.tanh(x * k + 0.08 * amt * x * x) / Math.tanh(k);
    } else if (type === 'tape-sat') {
      const k = 1 + amt * 5.5;
      curve[i] = Math.tanh(x * k) / Math.tanh(k);
    } else if (type === 'overdrive') {
      const k = 2 + amt * 22;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    } else if (type === '70s-fuzz') {
      const k = 4 + amt * 42;
      const y = Math.tanh(x * k);
      curve[i] = Math.sign(y) * Math.pow(Math.abs(y), 0.72);
    } else {
      // 90s-metal hard asymmetric clipping
      const k = 6 + amt * 55;
      const driven = x * k;
      curve[i] = Math.max(-0.85, Math.min(0.85, Math.tanh(driven)));
    }
  }
  return curve;
}

export function getImpulseResponse(
  ctx: BaseAudioContext,
  type: ReverbType
): AudioBuffer {
  const key = `${ctx.sampleRate}:${type}`;
  const cached = impulseCache.get(key);
  if (cached && ctx instanceof AudioContext) {
    return cached;
  }

  const durations: Record<ReverbType, number> = {
    room: 0.75,
    spring: 1.3,
    plate: 1.85,
    hall: 2.6,
    shimmer: 3.4,
    arena: 4.1,
  };
  const decays: Record<ReverbType, number> = {
    room: 3.8,
    spring: 2.7,
    plate: 2.5,
    hall: 2.2,
    shimmer: 1.7,
    arena: 1.6,
  };

  const duration = durations[type] || 1.6;
  const decay = decays[type] || 2.4;
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    const damp = type === 'room' || type === 'spring' ? 0.55 : type === 'shimmer' ? 0.92 : 0.78;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      let sample = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      if (type === 'spring') {
        sample *= 0.8 + 0.2 * Math.sin(i * 0.035);
      } else if (type === 'shimmer') {
        sample += 0.14 * Math.sin(i * (ch === 0 ? 0.18 : 0.19)) * Math.pow(1 - t, decay * 1.4);
      }
      lp = lp + damp * (sample - lp);
      data[i] = lp * (i < 160 ? i / 160 : 1);
    }
  }

  if (ctx instanceof AudioContext) {
    impulseCache.set(key, impulse);
  }
  return impulse;
}

export class FxChain {
  public readonly input: GainNode;
  public readonly output: GainNode;

  private dryGain: GainNode;
  private wetGain: GainNode;
  private hpf: BiquadFilterNode;
  private comp: DynamicsCompressorNode;
  private driveInGain: GainNode;
  private shaper: WaveShaperNode;
  private cabFilter: BiquadFilterNode;
  private eqLow: BiquadFilterNode;
  private eqMid: BiquadFilterNode;
  private eqHigh: BiquadFilterNode;

  private chorusDry: GainNode;
  private chorusWet: GainNode;
  private chorusDelay: DelayNode;
  private chorusLfo: OscillatorNode;
  private chorusLfoGain: GainNode;

  private delayDry: GainNode;
  private delayWet: GainNode;
  private delayNode: DelayNode;
  private delayFeedback: GainNode;
  private delayTone: BiquadFilterNode;

  private reverbDry: GainNode;
  private reverbWet: GainNode;
  private convolver: ConvolverNode;

  private ctx: BaseAudioContext;
  private currentReverbType: ReverbType | null = null;
  private currentDriveKey = '';
  private disposed = false;

  constructor(ctx: BaseAudioContext, initialParams: FxParams, blend = 1, bypassed = false) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    // 1. Pre High-Pass Filter
    this.hpf = ctx.createBiquadFilter();
    this.hpf.type = 'highpass';

    // 2. Dynamics Compressor
    this.comp = ctx.createDynamicsCompressor();

    // 3. Amp / Saturation Waveshaper + Cab LPF
    this.driveInGain = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';
    this.cabFilter = ctx.createBiquadFilter();
    this.cabFilter.type = 'lowpass';

    // 4. 3-Band EQ
    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 115;

    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.Q.value = 1.1;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 4800;

    // 5. Modulation (Chorus)
    this.chorusDry = ctx.createGain();
    this.chorusWet = ctx.createGain();
    this.chorusDelay = ctx.createDelay(0.1);
    this.chorusDelay.delayTime.value = 0.018;
    this.chorusLfo = ctx.createOscillator();
    this.chorusLfo.type = 'sine';
    this.chorusLfoGain = ctx.createGain();
    this.chorusLfo.connect(this.chorusLfoGain);
    this.chorusLfoGain.connect(this.chorusDelay.delayTime);
    this.chorusLfo.start();

    // 6. Stereo / Tape Delay
    this.delayDry = ctx.createGain();
    this.delayWet = ctx.createGain();
    this.delayNode = ctx.createDelay(1.5);
    this.delayFeedback = ctx.createGain();
    this.delayTone = ctx.createBiquadFilter();
    this.delayTone.type = 'lowpass';
    this.delayTone.frequency.value = 3800;

    this.delayNode.connect(this.delayTone);
    this.delayTone.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);

    // 7. Convolution Reverb
    this.reverbDry = ctx.createGain();
    this.reverbWet = ctx.createGain();
    this.convolver = ctx.createConvolver();

    // Wire Dry path
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    // Wire Wet DSP Chain
    this.input.connect(this.hpf);
    this.hpf.connect(this.comp);
    this.comp.connect(this.driveInGain);
    this.driveInGain.connect(this.shaper);
    this.shaper.connect(this.cabFilter);
    this.cabFilter.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);

    // Chorus stage
    const postChorus = ctx.createGain();
    this.eqHigh.connect(this.chorusDry);
    this.chorusDry.connect(postChorus);
    this.eqHigh.connect(this.chorusDelay);
    this.chorusDelay.connect(this.chorusWet);
    this.chorusWet.connect(postChorus);

    // Delay stage
    const postDelay = ctx.createGain();
    postChorus.connect(this.delayDry);
    this.delayDry.connect(postDelay);
    postChorus.connect(this.delayNode);
    this.delayNode.connect(this.delayWet);
    this.delayWet.connect(postDelay);

    // Reverb stage
    postDelay.connect(this.reverbDry);
    this.reverbDry.connect(this.wetGain);
    postDelay.connect(this.convolver);
    this.convolver.connect(this.reverbWet);
    this.reverbWet.connect(this.wetGain);

    this.wetGain.connect(this.output);

    this.update(initialParams, blend, bypassed);
  }

  public update(params: FxParams, blend: number, bypassed: boolean) {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const t = now + 0.015;

    const effectiveBlend = bypassed ? 0 : Math.max(0, Math.min(1, blend));
    this.dryGain.gain.setTargetAtTime(1 - effectiveBlend, now, 0.012);
    this.wetGain.gain.setTargetAtTime(effectiveBlend, now, 0.012);

    this.hpf.frequency.setTargetAtTime(Math.max(20, Math.min(600, params.highpassHz)), now, 0.012);

    this.comp.threshold.setTargetAtTime(Math.max(-50, Math.min(0, params.compThresholdDb)), now, 0.015);
    this.comp.ratio.setTargetAtTime(Math.max(1, Math.min(20, params.compRatio)), now, 0.015);
    this.comp.attack.setTargetAtTime(0.004, now, 0.01);
    this.comp.release.setTargetAtTime(0.14, now, 0.01);

    const driveKey = `${params.driveType}:${params.driveAmount.toFixed(2)}`;
    if (driveKey !== this.currentDriveKey) {
      this.shaper.curve = createDriveCurve(params.driveType, params.driveAmount);
      this.currentDriveKey = driveKey;
    }

    // Compensate gain for heavy distortion so volume stays balanced
    const driveCompensation =
      params.driveType === 'clean' ? 1.0 : Math.max(0.45, 1.0 - params.driveAmount * 0.42);
    this.driveInGain.gain.setTargetAtTime(1.0 + params.driveAmount * 0.4, now, 0.015);
    this.cabFilter.frequency.setTargetAtTime(
      Math.max(1200, Math.min(20000, params.cabHz)),
      now,
      0.015
    );

    this.eqLow.gain.setTargetAtTime(params.eqLowDb, now, 0.015);
    this.eqMid.frequency.setTargetAtTime(params.eqMidFreq, now, 0.015);
    this.eqMid.gain.setTargetAtTime(params.eqMidDb, now, 0.015);
    this.eqHigh.gain.setTargetAtTime(params.eqHighDb, now, 0.015);

    this.chorusLfo.frequency.setTargetAtTime(params.chorusRate, now, 0.02);
    this.chorusLfoGain.gain.setTargetAtTime(params.chorusDepth * 0.006, now, 0.02);
    const cMix = Math.max(0, Math.min(1, params.chorusMix));
    this.chorusDry.gain.setTargetAtTime(1 - cMix * 0.35, now, 0.015);
    this.chorusWet.gain.setTargetAtTime(cMix, now, 0.015);

    this.delayNode.delayTime.setTargetAtTime(
      Math.max(0.02, Math.min(1.2, params.delayTimeMs / 1000)),
      now,
      0.02
    );
    this.delayFeedback.gain.setTargetAtTime(
      Math.max(0, Math.min(0.84, params.delayFeedback)),
      now,
      0.015
    );
    const dMix = Math.max(0, Math.min(1, params.delayMix));
    this.delayDry.gain.setTargetAtTime(driveCompensation, now, 0.015);
    this.delayWet.gain.setTargetAtTime(dMix * driveCompensation, now, 0.015);

    if (this.currentReverbType !== params.reverbType) {
      this.convolver.buffer = getImpulseResponse(this.ctx, params.reverbType);
      this.currentReverbType = params.reverbType;
    }
    const rMix = Math.max(0, Math.min(1, params.reverbMix));
    this.reverbDry.gain.setTargetAtTime(1 - rMix * 0.25, t, 0.015);
    this.reverbWet.gain.setTargetAtTime(rMix * 0.85, t, 0.015);
  }

  public dispose() {
    this.disposed = true;
    try {
      this.chorusLfo.stop();
      this.chorusLfo.disconnect();
      this.input.disconnect();
      this.output.disconnect();
    } catch {
      // ignore already disconnected nodes
    }
  }
}
