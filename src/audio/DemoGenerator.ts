import { audioBufferToWav, extractPeaks } from './MasteringEngine';

// Karplus-Strong physical plucked string synthesis for realistic guitar/bass stems
function synthesizePluckedNote(
  sampleRate: number,
  freq: number,
  durationSec: number,
  brightness = 0.48,
  amplitude = 0.5
): Float32Array {
  const totalSamples = Math.floor(sampleRate * durationSec);
  const output = new Float32Array(totalSamples);
  const delayLen = Math.max(2, Math.round(sampleRate / freq));
  const ring = new Float32Array(delayLen);

  // Pick excitation burst (warm low-passed noise)
  let lp = 0;
  for (let i = 0; i < delayLen; i++) {
    const noise = Math.random() * 2 - 1;
    lp = lp + 0.55 * (noise - lp);
    ring[i] = lp * amplitude;
  }

  let ptr = 0;
  const damp = 0.9965;
  for (let i = 0; i < totalSamples; i++) {
    const curr = ring[ptr];
    const next = ring[(ptr + 1) % delayLen];
    const filtered = damp * (brightness * curr + (1 - brightness) * next);
    ring[ptr] = filtered;
    ptr = (ptr + 1) % delayLen;

    // Gentle body fade-out at end
    const tailFade = i > totalSamples - 1200 ? (totalSamples - i) / 1200 : 1;
    output[i] = curr * tailFade;
  }
  return output;
}

function addIntoBuffer(dest: Float32Array, src: Float32Array, startSample: number, gain = 1) {
  for (let i = 0; i < src.length; i++) {
    const idx = startSample + i;
    if (idx >= 0 && idx < dest.length) {
      dest[idx] += src[i] * gain;
    }
  }
}

export async function generateStarterStemWav(
  role: 'acoustic-guitar' | 'bass' | 'lead-guitar' | 'drums',
  bpm = 110,
  bars = 4
): Promise<{ wavBlob: Blob; duration: number; peaks: number[] }> {
  const sampleRate = 48000;
  const beatSec = 60 / bpm;
  const totalSec = beatSec * 4 * bars;
  const totalSamples = Math.ceil(sampleRate * totalSec);
  const ctx = new OfflineAudioContext(1, totalSamples, sampleRate);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const data = buffer.getChannelData(0);

  if (role === 'acoustic-guitar') {
    // Progression: Am9 -> Fmaj7 -> Cmaj7 -> G6 arpeggio
    const chords = [
      [220.0, 261.63, 329.63, 392.0, 493.88],
      [174.61, 220.0, 261.63, 329.63, 440.0],
      [130.81, 196.0, 246.94, 329.63, 392.0],
      [196.0, 246.94, 293.66, 329.63, 440.0],
    ];
    for (let bar = 0; bar < bars; bar++) {
      const chord = chords[bar % chords.length];
      const pattern = [0, 1, 2, 3, 4, 2, 3, 1];
      for (let step = 0; step < 8; step++) {
        const noteFreq = chord[pattern[step]];
        const startTime = (bar * 4 + step * 0.5) * beatSec;
        const plucked = synthesizePluckedNote(sampleRate, noteFreq, 1.35, 0.44, 0.42);
        addIntoBuffer(data, plucked, Math.floor(startTime * sampleRate), 0.72);
      }
    }
  } else if (role === 'bass') {
    const roots = [110.0, 87.31, 65.41, 98.0];
    for (let bar = 0; bar < bars; bar++) {
      const root = roots[bar % roots.length];
      const steps = [0, 1.5, 2, 3, 3.5];
      for (let i = 0; i < steps.length; i++) {
        const freq = i === 4 ? root * 1.5 : root;
        const startTime = (bar * 4 + steps[i]) * beatSec;
        const len = i === 0 ? beatSec * 1.4 : beatSec * 0.65;
        const startSample = Math.floor(startTime * sampleRate);
        const numS = Math.floor(len * sampleRate);
        for (let s = 0; s < numS; s++) {
          const t = s / sampleRate;
          const env = Math.min(1, s / 220) * Math.exp(-t * 3.1);
          const wave =
            0.75 * Math.sin(2 * Math.PI * freq * t) +
            0.25 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t * 6);
          const idx = startSample + s;
          if (idx < data.length) data[idx] += wave * env * 0.62;
        }
      }
    }
  } else if (role === 'lead-guitar') {
    // Expressive upper-register melodic phrase
    const melody: Array<[number, number, number]> = [
      [0.5, 659.25, 1.2],
      [2.0, 587.33, 0.9],
      [3.0, 523.25, 1.1],
      [4.5, 440.0, 1.4],
      [6.5, 523.25, 0.9],
      [7.5, 587.33, 1.0],
      [8.5, 659.25, 1.4],
      [10.5, 783.99, 1.3],
      [12.0, 659.25, 1.0],
      [13.5, 587.33, 1.2],
      [15.0, 493.88, 1.4],
    ];
    for (const [beatOffset, freq, durBeats] of melody) {
      if (beatOffset >= bars * 4) continue;
      const startSample = Math.floor(beatOffset * beatSec * sampleRate);
      const plucked = synthesizePluckedNote(sampleRate, freq, durBeats * beatSec, 0.56, 0.45);
      addIntoBuffer(data, plucked, startSample, 0.78);
    }
  } else {
    // Drums groove
    return generateDrumBeatWav('indie-rock', bpm, bars);
  }

  const wavBuffer = audioBufferToWav(buffer);
  const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
  const peaks = extractPeaks(buffer, 140);
  return { wavBlob, duration: totalSec, peaks };
}

export type BeatStyle = 'indie-rock' | 'lofi-boom' | 'pop-funk' | 'trap-808';

export async function generateDrumBeatWav(
  style: BeatStyle,
  bpm = 110,
  bars = 4
): Promise<{ wavBlob: Blob; duration: number; peaks: number[] }> {
  const sampleRate = 48000;
  const beatSec = 60 / bpm;
  const sixteenthSec = beatSec / 4;
  const totalSec = beatSec * 4 * bars;
  const totalSamples = Math.ceil(sampleRate * totalSec);
  const ctx = new OfflineAudioContext(1, totalSamples, sampleRate);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const data = buffer.getChannelData(0);

  const addKick = (startSample: number, subDecay = 12) => {
    const len = Math.floor(sampleRate * 0.36);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const freq = 48 + 115 * Math.exp(-t * 28);
      const env = Math.exp(-t * subDecay);
      const click = i < 180 ? (1 - i / 180) * 0.25 : 0;
      const idx = startSample + i;
      if (idx < data.length) data[idx] += (Math.sin(2 * Math.PI * freq * t) * env + click) * 0.78;
    }
  };

  const addSnare = (startSample: number, crispness = 16) => {
    const len = Math.floor(sampleRate * 0.24);
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const body = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 22) * 0.45;
      const noise = (Math.random() * 2 - 1) * Math.exp(-t * crispness) * 0.52;
      const idx = startSample + i;
      if (idx < data.length) data[idx] += (body + noise) * 0.65;
    }
  };

  const addHat = (startSample: number, open = false, accent = 1) => {
    const len = Math.floor(sampleRate * (open ? 0.26 : 0.06));
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const n = Math.random() * 2 - 1;
      const hp = n - prev * 0.88;
      prev = n;
      const env = Math.exp(-t * (open ? 14 : 65));
      const idx = startSample + i;
      if (idx < data.length) data[idx] += hp * env * 0.22 * accent;
    }
  };

  const patterns: Record<
    BeatStyle,
    { kicks: number[]; snares: number[]; hats: number[]; openHats: number[] }
  > = {
    'indie-rock': {
      kicks: [0, 3, 6, 8, 10],
      snares: [4, 12],
      hats: [0, 2, 4, 6, 8, 10, 12, 14],
      openHats: [14],
    },
    'lofi-boom': {
      kicks: [0, 7, 10],
      snares: [4, 12],
      hats: [0, 2, 4, 6, 8, 10, 12, 14],
      openHats: [],
    },
    'pop-funk': {
      kicks: [0, 4, 8, 12, 14],
      snares: [4, 12],
      hats: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      openHats: [10],
    },
    'trap-808': {
      kicks: [0, 3, 8, 11],
      snares: [8],
      hats: [0, 2, 4, 5, 6, 8, 10, 12, 13, 14, 15],
      openHats: [6],
    },
  };

  const pat = patterns[style];
  for (let bar = 0; bar < bars; bar++) {
    for (let step = 0; step < 16; step++) {
      const timeSec = (bar * 16 + step) * sixteenthSec;
      const sampleIdx = Math.floor(timeSec * sampleRate);
      if (pat.kicks.includes(step)) addKick(sampleIdx, style === 'trap-808' ? 6 : 12);
      if (pat.snares.includes(step)) addSnare(sampleIdx, style === 'lofi-boom' ? 22 : 15);
      if (pat.hats.includes(step)) {
        addHat(sampleIdx, pat.openHats.includes(step), step % 2 === 0 ? 1 : 0.65);
      }
    }
  }

  const wavBuffer = audioBufferToWav(buffer);
  const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
  const peaks = extractPeaks(buffer, 140);
  return { wavBlob, duration: totalSec, peaks };
}
