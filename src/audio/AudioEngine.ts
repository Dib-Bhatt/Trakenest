import type {
  AudioClip,
  LatencyProfile,
  MasteringSettings,
  Track,
} from '../types/studio';
import { FxChain } from './FxChain';
import { audioBufferToWav, extractPeaks, MasteringChain } from './MasteringEngine';

interface TrackNodeGraph {
  trackId: string;
  input: GainNode;
  fx: FxChain;
  panner: StereoPannerNode;
  gain: GainNode;
  analyser: AnalyserNode;
  meterData: Float32Array<ArrayBuffer>;
}

const RECORDER_WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.port.onmessage = (e) => {
      if (e.data && typeof e.data.recording === 'boolean') {
        this.recording = e.data.recording;
      }
    };
  }
  process(inputs) {
    if (!this.recording) return true;
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      const copy = new Float32Array(input[0]);
      this.port.postMessage(copy, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterInput: GainNode | null = null;
  private masterChain: MasteringChain | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterMeterData = new Float32Array(new ArrayBuffer(2048 * 4));
  private metronomeGain: GainNode | null = null;

  private trackNodes = new Map<string, TrackNodeGraph>();
  public bufferCache = new Map<string, AudioBuffer>();
  private loadingBuffers = new Map<string, Promise<AudioBuffer | null>>();

  // Playback state
  private isPlaying = false;
  private playStartContextTime = 0;
  private playOffsetSec = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private metronomeTimer: number | null = null;
  private nextBeatTime = 0;
  private nextBeatIndex = 0;
  private loopEnabled = false;
  private loopStart = 0;
  private loopEnd = 16;

  // Input / Monitoring / Recording
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private inputGainNode: GainNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private inputMeterData = new Float32Array(new ArrayBuffer(1024 * 4));
  private workletNode: AudioWorkletNode | null = null;
  private workletLoaded = false;
  private scriptFallbackNode: ScriptProcessorNode | null = null;
  private monitorTargetTrackId: string | null = null;
  private monitorEnabled = false;
  private inputGainValue = 1.0;

  // Recording buffers
  private isRecording = false;
  private recordedChunks: Float32Array[] = [];
  private recordStartTimelineSec = 0;
  private recordPeakAccumulator = 0;
  private recordSamplesSincePeak = 0;
  private liveRecordingPeaks: number[] = [];
  private onLiveRecordProgress: ((peaks: number[], durationSec: number) => void) | null = null;

  private currentTracks: Track[] = [];
  private currentClips: AudioClip[] = [];
  private currentBpm = 110;
  private currentMetronomeEnabled = false;
  private currentTimeSig: '4/4' | '3/4' | '6/8' = '4/4';

  public async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
      } catch {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
      }
      this.masterInput = this.ctx.createGain();
      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 2048;

      this.metronomeGain = this.ctx.createGain();
      this.metronomeGain.gain.value = 0.35;
      this.metronomeGain.connect(this.ctx.destination);

      this.masterChain = new MasteringChain(this.ctx, {
        enabled: true,
        target: 'streaming',
        subDb: 0.8,
        lowMidDb: -1.2,
        presenceDb: 1.0,
        airDb: 1.4,
        glueThresholdDb: -14,
        glueRatio: 2.5,
        tapeWarmth: 0.18,
        stereoWidth: 1.12,
        limiterCeilingDb: -0.3,
        makeupGainDb: 2.0,
      });

      this.masterInput.connect(this.masterChain.input);
      this.masterChain.output.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  public getHardwareLatencyMs(): { baseMs: number; outputMs: number } {
    if (!this.ctx) return { baseMs: 5.3, outputMs: 10.6 };
    const baseMs = Number((((this.ctx as AudioContext & { baseLatency?: number }).baseLatency ?? 0.0053) * 1000).toFixed(1));
    const outputMs = Number((((this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0.01) * 1000).toFixed(1));
    return { baseMs, outputMs };
  }

  public syncTracks(tracks: Track[], mastering: MasteringSettings) {
    this.currentTracks = tracks;
    if (!this.ctx || !this.masterInput) return;

    if (this.masterChain) {
      this.masterChain.update(mastering);
    }

    const anySolo = tracks.some((t) => t.solo);
    const activeIds = new Set(tracks.map((t) => t.id));

    // Remove stale track graphs
    for (const [id, node] of this.trackNodes.entries()) {
      if (!activeIds.has(id)) {
        node.fx.dispose();
        node.gain.disconnect();
        this.trackNodes.delete(id);
      }
    }

    for (const track of tracks) {
      let graph = this.trackNodes.get(track.id);
      if (!graph) {
        const input = this.ctx.createGain();
        const fx = new FxChain(this.ctx, track.fxParams, track.fxBlend, track.fxBypassed);
        const panner = this.ctx.createStereoPanner();
        const gain = this.ctx.createGain();
        const analyser = this.ctx.createAnalyser();
        analyser.fftSize = 1024;

        input.connect(fx.input);
        fx.output.connect(panner);
        panner.connect(gain);
        gain.connect(analyser);
        analyser.connect(this.masterInput);

        graph = {
          trackId: track.id,
          input,
          fx,
          panner,
          gain,
          analyser,
          meterData: new Float32Array(new ArrayBuffer(1024 * 4)),
        };
        this.trackNodes.set(track.id, graph);
      }

      graph.fx.update(track.fxParams, track.fxBlend, track.fxBypassed);
      const now = this.ctx.currentTime;
      graph.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, track.pan)), now, 0.015);
      const audible = anySolo ? track.solo : !track.muted;
      graph.gain.gain.setTargetAtTime(audible ? track.volume : 0, now, 0.015);
    }

    this.rewireMonitor();
  }

  public syncTransportConfig(
    bpm: number,
    timeSig: '4/4' | '3/4' | '6/8',
    metronomeEnabled: boolean,
    loopEnabled: boolean,
    loopStart: number,
    loopEnd: number
  ) {
    this.currentBpm = bpm;
    this.currentTimeSig = timeSig;
    this.currentMetronomeEnabled = metronomeEnabled;
    this.loopEnabled = loopEnabled;
    this.loopStart = loopStart;
    this.loopEnd = Math.max(loopStart + 1, loopEnd);
  }

  public async preloadClips(clips: AudioClip[]): Promise<void> {
    this.currentClips = clips;
    const ctx = await this.ensureContext();
    await Promise.all(
      clips.map(async (clip) => {
        if (this.bufferCache.has(clip.id) || this.bufferCache.has(clip.audioUrl)) {
          const existing = this.bufferCache.get(clip.audioUrl) || this.bufferCache.get(clip.id);
          if (existing) this.bufferCache.set(clip.id, existing);
          return;
        }
        await this.fetchAndDecode(clip.audioUrl, clip.id, ctx);
      })
    );
  }

  private async fetchAndDecode(
    url: string,
    clipId: string,
    ctx: AudioContext
  ): Promise<AudioBuffer | null> {
    if (this.loadingBuffers.has(url)) {
      const buf = await this.loadingBuffers.get(url)!;
      if (buf) this.bufferCache.set(clipId, buf);
      return buf;
    }

    const promise = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.bufferCache.set(url, decoded);
        this.bufferCache.set(clipId, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(url);
      }
    })();

    this.loadingBuffers.set(url, promise);
    return promise;
  }

  public registerClipBuffer(clipId: string, url: string, buffer: AudioBuffer) {
    this.bufferCache.set(clipId, buffer);
    this.bufferCache.set(url, buffer);
  }

  public async decodeFile(file: File): Promise<{ buffer: AudioBuffer; peaks: number[] }> {
    const ctx = await this.ensureContext();
    const arr = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(arr);
    const peaks = extractPeaks(buffer, 140);
    return { buffer, peaks };
  }

  public async play(
    fromSec: number,
    tracks: Track[],
    clips: AudioClip[],
    mastering: MasteringSettings
  ) {
    const ctx = await this.ensureContext();
    this.stopSources();
    this.currentClips = clips;
    this.syncTracks(tracks, mastering);
    await this.preloadClips(clips);

    this.isPlaying = true;
    this.playOffsetSec = Math.max(0, fromSec);
    this.playStartContextTime = ctx.currentTime + 0.025;

    this.scheduleClipsFrom(this.playOffsetSec, this.playStartContextTime);
    this.startMetronomeScheduler();
  }

  private scheduleClipsFrom(offsetSec: number, startCtxTime: number) {
    if (!this.ctx) return;

    for (const clip of this.currentClips) {
      const graph = this.trackNodes.get(clip.trackId);
      const buffer = this.bufferCache.get(clip.id) || this.bufferCache.get(clip.audioUrl);
      if (!graph || !buffer) continue;

      const loops = Math.max(1, clip.loopCount || 1);
      for (let i = 0; i < loops; i++) {
        const clipStart = clip.startTime + i * clip.duration;
        const clipEnd = clipStart + clip.duration;
        if (clipEnd <= offsetSec) continue;

        const src = this.ctx.createBufferSource();
        src.buffer = buffer;

        const clipGain = this.ctx.createGain();
        clipGain.gain.value = clip.gain ?? 1;
        src.connect(clipGain);
        clipGain.connect(graph.input);

        if (clipStart >= offsetSec) {
          const when = startCtxTime + (clipStart - offsetSec);
          const dur = Math.min(clip.duration, Math.max(0.05, buffer.duration - (clip.offset || 0)));
          src.start(when, clip.offset || 0, dur);
        } else {
          const intoClip = offsetSec - clipStart;
          const bufOffset = (clip.offset || 0) + intoClip;
          const remaining = Math.min(clip.duration - intoClip, buffer.duration - bufOffset);
          if (remaining > 0.02) {
            src.start(startCtxTime, bufOffset, remaining);
          } else {
            continue;
          }
        }
        this.activeSources.push(src);
      }
    }
  }

  public pause(): number {
    const current = this.getCurrentTime();
    this.isPlaying = false;
    this.playOffsetSec = current;
    this.stopSources();
    this.stopMetronomeScheduler();
    return current;
  }

  public seek(sec: number, tracks: Track[], clips: AudioClip[], mastering: MasteringSettings) {
    const clamped = Math.max(0, sec);
    this.playOffsetSec = clamped;
    if (this.isPlaying) {
      void this.play(clamped, tracks, clips, mastering);
    }
  }

  private stopSources() {
    for (const s of this.activeSources) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
  }

  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) return this.playOffsetSec;
    let elapsed = this.playOffsetSec + Math.max(0, this.ctx.currentTime - this.playStartContextTime);
    if (this.loopEnabled && elapsed >= this.loopEnd && !this.isRecording) {
      const loopLen = Math.max(1, this.loopEnd - this.loopStart);
      const wrapped = this.loopStart + ((elapsed - this.loopStart) % loopLen);
      this.playOffsetSec = wrapped;
      this.playStartContextTime = this.ctx.currentTime + 0.015;
      this.stopSources();
      this.scheduleClipsFrom(wrapped, this.playStartContextTime);
      elapsed = wrapped;
    }
    return elapsed;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  private startMetronomeScheduler() {
    this.stopMetronomeScheduler();
    if (!this.ctx) return;
    const beatDur = 60 / this.currentBpm;
    const currentBeat = Math.floor(this.playOffsetSec / beatDur);
    this.nextBeatIndex = currentBeat;
    this.nextBeatTime = this.playStartContextTime + (currentBeat * beatDur - this.playOffsetSec);
    if (this.nextBeatTime < this.ctx.currentTime) {
      this.nextBeatIndex += 1;
      this.nextBeatTime += beatDur;
    }

    this.metronomeTimer = window.setInterval(() => {
      if (!this.ctx || !this.isPlaying) return;
      const beatSec = 60 / this.currentBpm;
      const beatsPerBar = this.currentTimeSig === '3/4' ? 3 : this.currentTimeSig === '6/8' ? 6 : 4;
      while (this.nextBeatTime < this.ctx.currentTime + 0.14) {
        if (this.currentMetronomeEnabled && this.nextBeatTime >= this.ctx.currentTime - 0.02) {
          this.triggerClick(this.nextBeatTime, this.nextBeatIndex % beatsPerBar === 0);
        }
        this.nextBeatIndex += 1;
        this.nextBeatTime += beatSec;
      }
    }, 25);
  }

  private stopMetronomeScheduler() {
    if (this.metronomeTimer !== null) {
      window.clearInterval(this.metronomeTimer);
      this.metronomeTimer = null;
    }
  }

  private triggerClick(time: number, accent: boolean) {
    if (!this.ctx || !this.metronomeGain) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, time);
    env.gain.setValueAtTime(accent ? 0.45 : 0.24, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
    osc.connect(env);
    env.connect(this.metronomeGain);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  // MICROPHONE / GUITAR INTERFACE & REAL-TIME LOW-LATENCY MONITORING
  public async initAudioInput(deviceId?: string, rawInputMode = true): Promise<MediaDeviceInfo[]> {
    const ctx = await this.ensureContext();

    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore
      }
      this.micSource = null;
    }

    const constraints: MediaTrackConstraints = {
      echoCancellation: !rawInputMode,
      noiseSuppression: !rawInputMode,
      autoGainControl: !rawInputMode,
      channelCount: 1,
    };
    if (deviceId && deviceId !== 'default') {
      constraints.deviceId = { exact: deviceId };
    }

    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
    this.micSource = ctx.createMediaStreamSource(this.micStream);

    if (!this.inputGainNode) {
      this.inputGainNode = ctx.createGain();
      this.inputGainNode.gain.value = this.inputGainValue;
    }
    if (!this.inputAnalyser) {
      this.inputAnalyser = ctx.createAnalyser();
      this.inputAnalyser.fftSize = 1024;
    }

    this.micSource.connect(this.inputGainNode);
    this.inputGainNode.connect(this.inputAnalyser);

    await this.setupCaptureNode(ctx);
    this.rewireMonitor();

    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audioinput');
  }

  private async setupCaptureNode(ctx: AudioContext) {
    if (!this.inputGainNode) return;

    if (!this.workletLoaded && ctx.audioWorklet) {
      try {
        const blob = new Blob([RECORDER_WORKLET_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        this.workletLoaded = true;
      } catch {
        this.workletLoaded = false;
      }
    }

    if (this.workletLoaded) {
      if (this.workletNode) {
        this.workletNode.disconnect();
      }
      this.workletNode = new AudioWorkletNode(ctx, 'pcm-capture-processor');
      this.workletNode.port.onmessage = (e) => {
        if (this.isRecording && e.data instanceof Float32Array) {
          this.handleCapturedPcm(e.data);
        }
      };
      // Connect through silent sink so AudioWorklet stays active
      const silent = ctx.createGain();
      silent.gain.value = 0;
      this.inputGainNode.connect(this.workletNode);
      this.workletNode.connect(silent);
      silent.connect(ctx.destination);
    } else if (!this.scriptFallbackNode) {
      const proc = ctx.createScriptProcessor(512, 1, 1);
      proc.onaudioprocess = (ev) => {
        if (!this.isRecording) return;
        const data = new Float32Array(ev.inputBuffer.getChannelData(0));
        this.handleCapturedPcm(data);
      };
      const silent = ctx.createGain();
      silent.gain.value = 0;
      this.inputGainNode.connect(proc);
      proc.connect(silent);
      silent.connect(ctx.destination);
      this.scriptFallbackNode = proc;
    }
  }

  private handleCapturedPcm(chunk: Float32Array) {
    this.recordedChunks.push(chunk);
    const sampleRate = this.ctx?.sampleRate || 48000;
    for (let i = 0; i < chunk.length; i++) {
      const abs = Math.abs(chunk[i]);
      if (abs > this.recordPeakAccumulator) this.recordPeakAccumulator = abs;
      this.recordSamplesSincePeak++;
      if (this.recordSamplesSincePeak >= Math.floor(sampleRate * 0.055)) {
        this.liveRecordingPeaks.push(Number(Math.min(1, this.recordPeakAccumulator).toFixed(3)));
        this.recordPeakAccumulator = 0;
        this.recordSamplesSincePeak = 0;
      }
    }

    if (this.onLiveRecordProgress) {
      const totalSamples = this.recordedChunks.reduce((acc, c) => acc + c.length, 0);
      this.onLiveRecordProgress([...this.liveRecordingPeaks], totalSamples / sampleRate);
    }
  }

  public setInputGain(gain: number) {
    this.inputGainValue = Math.max(0, Math.min(2.5, gain));
    if (this.inputGainNode && this.ctx) {
      this.inputGainNode.gain.setTargetAtTime(this.inputGainValue, this.ctx.currentTime, 0.01);
    }
  }

  public setMonitoring(enabled: boolean, trackId: string | null) {
    this.monitorEnabled = enabled;
    this.monitorTargetTrackId = trackId;
    this.rewireMonitor();
  }

  private rewireMonitor() {
    if (!this.inputGainNode) return;
    // Disconnect from all track inputs first
    for (const graph of this.trackNodes.values()) {
      try {
        this.inputGainNode.disconnect(graph.input);
      } catch {
        // not connected
      }
    }

    if (this.monitorEnabled && this.monitorTargetTrackId) {
      const target = this.trackNodes.get(this.monitorTargetTrackId);
      if (target) {
        this.inputGainNode.connect(target.input);
      }
    }
  }

  public hasActiveInput(): boolean {
    return Boolean(this.micStream && this.inputGainNode);
  }

  public async startRecording(
    trackId: string,
    startTimelineSec: number,
    tracks: Track[],
    clips: AudioClip[],
    mastering: MasteringSettings,
    latencyProfile: LatencyProfile,
    onProgress: (peaks: number[], durationSec: number) => void
  ) {
    const ctx = await this.ensureContext();
    if (!this.micStream) {
      await this.initAudioInput(latencyProfile.selectedDeviceId, latencyProfile.rawInputMode);
    }

    this.monitorTargetTrackId = trackId;
    this.rewireMonitor();

    this.recordedChunks = [];
    this.liveRecordingPeaks = [];
    this.recordPeakAccumulator = 0;
    this.recordSamplesSincePeak = 0;
    this.recordStartTimelineSec = startTimelineSec;
    this.onLiveRecordProgress = onProgress;
    this.isRecording = true;

    if (this.workletNode) {
      this.workletNode.port.postMessage({ recording: true });
    }

    // Start playback of existing tracks simultaneously for tight overdubbing
    await this.play(startTimelineSec, tracks, clips, mastering);
    // Keep ctx active
    void ctx;
  }

  public async stopRecording(latencyProfile: LatencyProfile): Promise<{
    wavBlob: Blob;
    buffer: AudioBuffer;
    duration: number;
    startTime: number;
    peaks: number[];
  } | null> {
    this.isRecording = false;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ recording: false });
    }
    this.onLiveRecordProgress = null;
    this.pause();

    if (!this.ctx || this.recordedChunks.length === 0) return null;

    const sampleRate = this.ctx.sampleRate;
    const totalLen = this.recordedChunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen < sampleRate * 0.1) return null;

    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of this.recordedChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    // Compensate for roundtrip hardware + calibrated latency by trimming leading offset samples
    const { baseMs, outputMs } = this.getHardwareLatencyMs();
    const totalLatencyMs = Math.max(
      0,
      baseMs + outputMs + latencyProfile.calibratedOffsetMs
    );
    const trimSamples = Math.min(
      Math.floor(totalLen * 0.4),
      Math.floor((totalLatencyMs / 1000) * sampleRate)
    );

    const trimmedLen = Math.max(1, totalLen - trimSamples);
    const buffer = this.ctx.createBuffer(1, trimmedLen, sampleRate);
    buffer.getChannelData(0).set(merged.subarray(trimSamples));

    const wavArray = audioBufferToWav(buffer);
    const wavBlob = new Blob([wavArray], { type: 'audio/wav' });
    const peaks = extractPeaks(buffer, 140);

    return {
      wavBlob,
      buffer,
      duration: Number(buffer.duration.toFixed(3)),
      startTime: this.recordStartTimelineSec,
      peaks,
    };
  }

  // REAL ACOUSTIC ROUNDTRIP LATENCY TEST
  public async runAcousticLatencyTest(
    deviceId: string,
    rawInputMode: boolean
  ): Promise<{
    roundtripMs: number;
    baseMs: number;
    outputMs: number;
    detected: boolean;
    waveformPreview: number[];
  }> {
    const ctx = await this.ensureContext();
    if (!this.micStream) {
      await this.initAudioInput(deviceId, rawInputMode);
    }

    const { baseMs, outputMs } = this.getHardwareLatencyMs();
    const sampleRate = ctx.sampleRate;
    const captureMs = 420;
    const targetSamples = Math.floor((captureMs / 1000) * sampleRate);
    const captured = new Float32Array(targetSamples);
    let writePtr = 0;

    return new Promise((resolve) => {
      const cleanupListener = () => {
        if (this.workletNode) {
          this.workletNode.port.onmessage = (e) => {
            if (this.isRecording && e.data instanceof Float32Array) {
              this.handleCapturedPcm(e.data);
            }
          };
          this.workletNode.port.postMessage({ recording: false });
        }
      };

      const finish = () => {
        cleanupListener();
        // Find peak after initial 8ms (ignoring electrical crosstalk)
        const minIdx = Math.floor(sampleRate * 0.008);
        let maxVal = 0;
        let maxIdx = -1;
        for (let i = minIdx; i < writePtr; i++) {
          const v = Math.abs(captured[i]);
          if (v > maxVal) {
            maxVal = v;
            maxIdx = i;
          }
        }

        // Build 48-point preview
        const preview: number[] = [];
        const step = Math.max(1, Math.floor(targetSamples / 48));
        for (let i = 0; i < 48; i++) {
          let p = 0;
          for (let j = 0; j < step; j++) {
            const idx = i * step + j;
            if (idx < writePtr) p = Math.max(p, Math.abs(captured[idx]));
          }
          preview.push(Number(Math.min(1, p * 2.5).toFixed(3)));
        }

        const detected = maxVal > 0.025 && maxIdx > minIdx;
        const measuredMs = detected
          ? Number(((maxIdx / sampleRate) * 1000).toFixed(1))
          : Number((baseMs + outputMs + 14).toFixed(1));

        resolve({
          roundtripMs: Math.min(180, Math.max(4, measuredMs)),
          baseMs,
          outputMs,
          detected,
          waveformPreview: preview,
        });
      };

      if (this.workletNode) {
        this.workletNode.port.onmessage = (e) => {
          if (e.data instanceof Float32Array && writePtr < targetSamples) {
            const take = Math.min(e.data.length, targetSamples - writePtr);
            captured.set(e.data.subarray(0, take), writePtr);
            writePtr += take;
            if (writePtr >= targetSamples) {
              finish();
            }
          }
        };
        this.workletNode.port.postMessage({ recording: true });
      }

      // Emit crisp 1.5kHz calibration ping
      const pingTime = ctx.currentTime + 0.01;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1600, pingTime);
      gain.gain.setValueAtTime(0.85, pingTime);
      gain.gain.exponentialRampToValueAtTime(0.001, pingTime + 0.018);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(pingTime);
      osc.stop(pingTime + 0.022);

      window.setTimeout(() => {
        if (writePtr < targetSamples) {
          finish();
        }
      }, captureMs + 80);
    });
  }

  public getInputMeterLevel(): number {
    if (!this.inputAnalyser) return 0;
    this.inputAnalyser.getFloatTimeDomainData(this.inputMeterData);
    let peak = 0;
    for (let i = 0; i < this.inputMeterData.length; i += 2) {
      const v = Math.abs(this.inputMeterData[i]);
      if (v > peak) peak = v;
    }
    return Math.min(1, peak * 1.4);
  }

  public getTrackMeterLevel(trackId: string): number {
    const graph = this.trackNodes.get(trackId);
    if (!graph) return 0;
    graph.analyser.getFloatTimeDomainData(graph.meterData);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < graph.meterData.length; i += 2) {
      const v = Math.abs(graph.meterData[i]);
      sum += v * v;
      if (v > peak) peak = v;
    }
    const rms = Math.sqrt(sum / (graph.meterData.length / 2));
    return Math.min(1, Math.max(rms * 2.1, peak * 0.9));
  }

  public getMasterMeter(): { level: number; peakDb: number; lufsApprox: number } {
    if (!this.masterAnalyser) return { level: 0, peakDb: -60, lufsApprox: -60 };
    this.masterAnalyser.getFloatTimeDomainData(this.masterMeterData);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < this.masterMeterData.length; i += 2) {
      const v = Math.abs(this.masterMeterData[i]);
      sum += v * v;
      if (v > peak) peak = v;
    }
    const rms = Math.sqrt(sum / (this.masterMeterData.length / 2));
    const peakDb = peak > 1e-5 ? 20 * Math.log10(peak) : -60;
    const lufsApprox = rms > 1e-5 ? 20 * Math.log10(rms) - 0.7 : -60;
    return {
      level: Math.min(1, Math.max(rms * 2.1, peak * 0.9)),
      peakDb: Number(Math.max(-60, peakDb).toFixed(1)),
      lufsApprox: Number(Math.max(-60, lufsApprox).toFixed(1)),
    };
  }
}

export const audioEngine = new AudioEngine();
