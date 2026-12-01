import React, { useState } from 'react';
import { Download, Power, Sliders, Sparkles, Wand2 } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { analyzeAndAutoMaster } from '../audio/MasteringEngine';
import type {
  AudioClip,
  MasteringAnalysis,
  MasteringSettings,
  MasteringTarget,
  Track,
} from '../types/studio';

interface MasteringViewProps {
  tracks: Track[];
  clips: AudioClip[];
  mastering: MasteringSettings;
  onUpdateMastering: (patch: Partial<MasteringSettings>) => void;
  onExportWav: () => void;
  isExporting: boolean;
}

const TARGET_PROFILES: Array<{
  id: MasteringTarget;
  label: string;
  targetLufs: string;
  desc: string;
}> = [
  {
    id: 'streaming',
    label: 'Streaming Standard',
    targetLufs: '-14.0 LUFS',
    desc: 'Balanced dynamics & -1.0 dBTP ceiling for Spotify, Apple Music, and YouTube.',
  },
  {
    id: 'club',
    label: 'Club & Modern Punch',
    targetLufs: '-9.5 LUFS',
    desc: 'Firm bus compression, sub weight, and loud competitive limiting.',
  },
  {
    id: 'warm-analog',
    label: 'Warm Analog Tape',
    targetLufs: '-12.0 LUFS',
    desc: 'Smooth harmonic tape saturation, gentle top-end sheen, and wide M/S depth.',
  },
  {
    id: 'acoustic',
    label: 'Acoustic & Open',
    targetLufs: '-16.0 LUFS',
    desc: 'Preserves natural transient headroom for acoustic guitars, folk, and vocal leads.',
  },
  {
    id: 'broadcast',
    label: 'Broadcast Clarity',
    targetLufs: '-16.0 LUFS',
    desc: 'Focused mono-compatible center image with controlled low-mids.',
  },
];

export const MasteringView: React.FC<MasteringViewProps> = ({
  tracks,
  clips,
  mastering,
  onUpdateMastering,
  onExportWav,
  isExporting,
}) => {
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MasteringAnalysis | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAutoMaster = async (target: MasteringTarget = mastering.target) => {
    if (clips.length === 0) {
      setErrorMsg('Record or import at least one audio clip before running Auto-Master.');
      return;
    }
    setErrorMsg(null);
    setAnalyzing(true);
    try {
      await audioEngine.preloadClips(clips);
      const result = await analyzeAndAutoMaster(
        tracks,
        clips,
        audioEngine.bufferCache,
        target
      );
      onUpdateMastering(result.settings);
      setAnalysis(result.analysis);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-master analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="flex-1 bg-[#0B0D10] overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#222834]">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Automated Mastering Suite
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Offline multi-track spectral &amp; loudness analysis with real-time M/S limiting.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onUpdateMastering({ enabled: !mastering.enabled })}
              className={`px-3.5 py-2 rounded-md border text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
                mastering.enabled
                  ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                  : 'bg-[#161A22] border-[#2A3140] text-slate-400 hover:text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{mastering.enabled ? 'Master Active (A)' : 'Bypassed Raw (B)'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleAutoMaster(mastering.target)}
              disabled={analyzing}
              className="px-4 py-2 rounded-md bg-white hover:bg-slate-200 disabled:opacity-50 text-[#0B0D10] text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Wand2 className="w-4 h-4" />
              <span>{analyzing ? 'Analyzing Mix...' : 'Analyze & Auto-Master'}</span>
            </button>

            <button
              type="button"
              onClick={onExportWav}
              disabled={isExporting || clips.length === 0}
              className="px-4 py-2 rounded-md bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{isExporting ? 'Rendering...' : 'Export WAV'}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Target Profile Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {TARGET_PROFILES.map((prof) => {
            const active = mastering.target === prof.id;
            return (
              <button
                key={prof.id}
                type="button"
                onClick={() => {
                  onUpdateMastering({ target: prof.id });
                  if (clips.length > 0) {
                    void handleAutoMaster(prof.id);
                  }
                }}
                className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#181D27] border-rose-500'
                    : 'bg-[#12151C] border-[#222834] hover:border-[#364054]'
                }`}
              >
                <div className="text-xs font-semibold text-white">{prof.label}</div>
                <div className="font-mono text-[11px] text-rose-400 mt-1 tabular-nums">
                  {prof.targetLufs}
                </div>
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{prof.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Before / After Analysis Readout */}
        {analysis && (
          <div className="bg-[#12151C] border border-[#222834] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <h3 className="font-display text-sm font-semibold text-white">
                  Mix Analysis &amp; Mastering Report
                </h3>
              </div>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                48 kHz Stereo Render
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-[#0B0D10] border border-[#1E2430] rounded-md p-3">
                <div className="text-[11px] text-slate-400">Integrated Loudness</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-sm text-slate-500 line-through tabular-nums">
                    {analysis.rawLufs}
                  </span>
                  <span className="font-mono text-lg font-bold text-emerald-400 tabular-nums">
                    {analysis.masteredLufs} LUFS
                  </span>
                </div>
              </div>

              <div className="bg-[#0B0D10] border border-[#1E2430] rounded-md p-3">
                <div className="text-[11px] text-slate-400">True Peak Ceiling</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-sm text-slate-500 tabular-nums">
                    {analysis.rawPeakDb}
                  </span>
                  <span className="font-mono text-lg font-bold text-white tabular-nums">
                    {analysis.masteredPeakDb} dBFS
                  </span>
                </div>
              </div>

              <div className="bg-[#0B0D10] border border-[#1E2430] rounded-md p-3">
                <div className="text-[11px] text-slate-400">Dynamic Range</div>
                <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                  {analysis.dynamicRangeDb} dB
                </div>
              </div>

              <div className="bg-[#0B0D10] border border-[#1E2430] rounded-md p-3">
                <div className="text-[11px] text-slate-400">Spectral Balance</div>
                <div className="mt-2 flex items-center gap-1 h-2.5 rounded overflow-hidden bg-[#161A22]">
                  <div
                    className="h-full bg-amber-500"
                    style={{ width: `${analysis.spectralBalance.lowPct}%` }}
                    title={`Low ${analysis.spectralBalance.lowPct}%`}
                  />
                  <div
                    className="h-full bg-sky-500"
                    style={{ width: `${analysis.spectralBalance.midPct}%` }}
                    title={`Mid ${analysis.spectralBalance.midPct}%`}
                  />
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${analysis.spectralBalance.highPct}%` }}
                    title={`High ${analysis.spectralBalance.highPct}%`}
                  />
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                  <span>L {analysis.spectralBalance.lowPct}%</span>
                  <span>M {analysis.spectralBalance.midPct}%</span>
                  <span>H {analysis.spectralBalance.highPct}%</span>
                </div>
              </div>
            </div>

            <div className="space-y-1 pt-2 border-t border-[#1E2430]">
              {analysis.notes.map((note, idx) => (
                <div key={idx} className="text-xs text-slate-300">
                  · {note}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Manual Fine-Tuning Mastering Rack */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 4-Band Linear Tone EQ */}
          <div className="bg-[#12151C] border border-[#222834] rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-sky-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                4-Band Mastering EQ
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {[
                { label: 'Sub Weight (48 Hz)', key: 'subDb' as const, min: -6, max: 6 },
                { label: 'Low-Mid Clarity (280 Hz)', key: 'lowMidDb' as const, min: -6, max: 6 },
                { label: 'Presence (3.2 kHz)', key: 'presenceDb' as const, min: -6, max: 6 },
                { label: 'Harmonic Air (11 kHz)', key: 'airDb' as const, min: -6, max: 6 },
              ].map((band) => (
                <label key={band.key} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">{band.label}</span>
                    <span className="font-mono text-white tabular-nums">
                      {mastering[band.key] >= 0 ? '+' : ''}
                      {mastering[band.key].toFixed(1)} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={band.min}
                    max={band.max}
                    step={0.2}
                    value={mastering[band.key]}
                    onChange={(e) =>
                      onUpdateMastering({ [band.key]: Number(e.target.value), enabled: true })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Bus Glue, Tape Exciter, M/S Width & Limiter */}
          <div className="bg-[#12151C] border border-[#222834] rounded-lg p-5 space-y-4">
            <h3 className="font-display text-sm font-semibold text-white">
              Bus Glue, Stereo M/S &amp; Brickwall Limiter
            </h3>

            <div className="grid grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Glue Threshold</span>
                  <span className="font-mono text-white tabular-nums">
                    {mastering.glueThresholdDb} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-30}
                  max={-2}
                  step={1}
                  value={mastering.glueThresholdDb}
                  onChange={(e) =>
                    onUpdateMastering({ glueThresholdDb: Number(e.target.value), enabled: true })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Tape Warmth</span>
                  <span className="font-mono text-white tabular-nums">
                    {Math.round(mastering.tapeWarmth * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  value={mastering.tapeWarmth}
                  onChange={(e) =>
                    onUpdateMastering({ tapeWarmth: Number(e.target.value), enabled: true })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Stereo M/S Width</span>
                  <span className="font-mono text-white tabular-nums">
                    {Math.round(mastering.stereoWidth * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.02}
                  value={mastering.stereoWidth}
                  onChange={(e) =>
                    onUpdateMastering({ stereoWidth: Number(e.target.value), enabled: true })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Makeup Loudness</span>
                  <span className="font-mono text-white tabular-nums">
                    +{mastering.makeupGainDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.2}
                  value={mastering.makeupGainDb}
                  onChange={(e) =>
                    onUpdateMastering({ makeupGainDb: Number(e.target.value), enabled: true })
                  }
                  className="studio-slider w-full"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
