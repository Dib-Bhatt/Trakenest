import React, { useEffect, useState } from 'react';
import { SlidersHorizontal, Volume2 } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { FX_PRESETS } from '../audio/fxPresets';
import type { MasteringSettings, Track } from '../types/studio';

interface MixerConsoleProps {
  tracks: Track[];
  mastering: MasteringSettings;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onUpdateMastering: (patch: Partial<MasteringSettings>) => void;
  onOpenFxForTrack: (trackId: string) => void;
}

function gainToDbLabel(vol: number): string {
  if (vol <= 0.005) return '-∞ dB';
  const db = 20 * Math.log10(vol);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

function panLabel(pan: number): string {
  if (Math.abs(pan) < 0.04) return 'C';
  return pan < 0 ? `${Math.round(Math.abs(pan) * 100)}L` : `${Math.round(pan * 100)}R`;
}

export const MixerConsole: React.FC<MixerConsoleProps> = ({
  tracks,
  mastering,
  onUpdateTrack,
  onUpdateMastering,
  onOpenFxForTrack,
}) => {
  const [meters, setMeters] = useState<Record<string, number>>({});
  const [masterMeter, setMasterMeter] = useState({ level: 0, peakDb: -60, lufsApprox: -60 });

  useEffect(() => {
    const id = window.setInterval(() => {
      const next: Record<string, number> = {};
      for (const t of tracks) {
        next[t.id] = audioEngine.getTrackMeterLevel(t.id);
      }
      setMeters(next);
      setMasterMeter(audioEngine.getMasterMeter());
    }, 45);
    return () => window.clearInterval(id);
  }, [tracks]);

  return (
    <div className="flex-1 bg-[#0B0D10] flex flex-col min-h-0 overflow-hidden">
      <div className="h-10 px-5 bg-[#11141B] border-b border-[#222834] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-sm font-semibold text-white">Multi-Track Mixing Console</h2>
          <span className="text-slate-600">·</span>
          <span className="text-xs text-slate-400">
            {tracks.length} Channels · Real-time 3-Band EQ &amp; Panning
          </span>
        </div>
        <span className="text-xs text-slate-400 hidden sm:inline">
          Double-click Pan to center
        </span>
      </div>

      <div className="flex-1 flex overflow-x-auto p-5 gap-3 items-stretch min-h-0">
        {tracks.map((track) => {
          const level = meters[track.id] || 0;
          const preset = FX_PRESETS.find((p) => p.id === track.fxPresetId);

          return (
            <div
              key={track.id}
              className="w-44 shrink-0 bg-[#12151C] border border-[#232936] rounded-lg flex flex-col justify-between p-3"
            >
              {/* Channel Header */}
              <div>
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#222834]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: track.color }}
                    />
                    <span className="text-xs font-semibold text-white truncate">{track.name}</span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 uppercase">
                    {track.instrument}
                  </span>
                </div>

                {/* FX Slot */}
                <div className="mt-2.5 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onOpenFxForTrack(track.id)}
                    className="flex-1 px-2 py-1 rounded bg-[#1A1F2A] border border-[#2A3244] hover:border-slate-400 text-[11px] text-slate-200 truncate flex items-center gap-1.5 cursor-pointer"
                    title="Edit track FX"
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                    <span className="truncate">{preset ? preset.name : 'No FX'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { fxBypassed: !track.fxBypassed })}
                    className={`px-1.5 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                      track.fxBypassed
                        ? 'bg-[#0B0D10] border-[#252C3A] text-slate-500'
                        : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    }`}
                    title="Bypass FX"
                  >
                    {track.fxBypassed ? 'OFF' : 'ON'}
                  </button>
                </div>

                {/* 3-Band EQ Strip */}
                <div className="mt-3 space-y-2 pb-3 border-b border-[#222834]">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">High</span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {track.fxParams.eqHighDb >= 0 ? '+' : ''}
                      {track.fxParams.eqHighDb.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={track.fxParams.eqHighDb}
                    onChange={(e) =>
                      onUpdateTrack(track.id, {
                        fxParams: { ...track.fxParams, eqHighDb: Number(e.target.value) },
                      })
                    }
                    className="studio-slider w-full"
                  />

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Mid</span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {track.fxParams.eqMidDb >= 0 ? '+' : ''}
                      {track.fxParams.eqMidDb.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={track.fxParams.eqMidDb}
                    onChange={(e) =>
                      onUpdateTrack(track.id, {
                        fxParams: { ...track.fxParams, eqMidDb: Number(e.target.value) },
                      })
                    }
                    className="studio-slider w-full"
                  />

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Low</span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {track.fxParams.eqLowDb >= 0 ? '+' : ''}
                      {track.fxParams.eqLowDb.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={track.fxParams.eqLowDb}
                    onChange={(e) =>
                      onUpdateTrack(track.id, {
                        fxParams: { ...track.fxParams, eqLowDb: Number(e.target.value) },
                      })
                    }
                    className="studio-slider w-full"
                  />
                </div>
              </div>

              {/* Pan + Mute/Solo + Fader & VU Meter */}
              <div className="mt-3 flex-1 flex flex-col justify-end gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Pan</span>
                    <span className="font-mono text-slate-200 tabular-nums">
                      {panLabel(track.pan)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.02}
                    value={track.pan}
                    onDoubleClick={() => onUpdateTrack(track.id, { pan: 0 })}
                    onChange={(e) => onUpdateTrack(track.id, { pan: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { muted: !track.muted })}
                    className={`py-1 rounded text-xs font-semibold cursor-pointer ${
                      track.muted
                        ? 'bg-amber-500 text-black'
                        : 'bg-[#0B0D10] border border-[#252C3A] text-slate-400 hover:text-white'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { solo: !track.solo })}
                    className={`py-1 rounded text-xs font-semibold cursor-pointer ${
                      track.solo
                        ? 'bg-sky-500 text-black'
                        : 'bg-[#0B0D10] border border-[#252C3A] text-slate-400 hover:text-white'
                    }`}
                  >
                    S
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateTrack(track.id, { armed: !track.armed })}
                    className={`py-1 rounded text-xs font-semibold cursor-pointer ${
                      track.armed
                        ? 'bg-rose-600 text-white'
                        : 'bg-[#0B0D10] border border-[#252C3A] text-slate-400 hover:text-white'
                    }`}
                  >
                    R
                  </button>
                </div>

                {/* Vertical Meter + Fader */}
                <div className="flex items-center justify-center gap-4 py-2 bg-[#0D1016] border border-[#1E2430] rounded-md px-3">
                  {/* Live VU Bar */}
                  <div className="w-3 h-32 bg-[#080A0D] rounded-sm overflow-hidden flex flex-col justify-end p-0.5 border border-[#1E2430]">
                    <div
                      className="w-full rounded-[1px] transition-all duration-75"
                      style={{
                        height: `${Math.min(100, Math.round(level * 100))}%`,
                        backgroundColor:
                          level > 0.88 ? '#EF4444' : level > 0.65 ? '#F59E0B' : '#10B981',
                      }}
                    />
                  </div>

                  {/* Fader Control */}
                  <div className="flex flex-col items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={1.3}
                      step={0.01}
                      value={track.volume}
                      onChange={(e) =>
                        onUpdateTrack(track.id, { volume: Number(e.target.value) })
                      }
                      className="studio-slider w-24 -rotate-90 my-10"
                      aria-label={`${track.name} fader`}
                    />
                  </div>
                </div>

                <div className="text-center font-mono text-xs text-slate-300 tabular-nums">
                  {gainToDbLabel(track.volume)}
                </div>
              </div>
            </div>
          );
        })}

        {/* Master Stereo Bus */}
        <div className="w-52 shrink-0 bg-[#151922] border border-[#2F374A] rounded-lg flex flex-col justify-between p-3.5 ml-auto">
          <div>
            <div className="flex items-center justify-between pb-2 border-b border-[#262D3D]">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-rose-400" />
                <span className="text-xs font-bold text-white uppercase tracking-wider">
                  Master Bus
                </span>
              </div>
              <button
                type="button"
                onClick={() => onUpdateMastering({ enabled: !mastering.enabled })}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  mastering.enabled
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'bg-[#0B0D10] text-slate-400 border border-[#282F3E]'
                }`}
              >
                {mastering.enabled ? 'Master ON' : 'Bypass'}
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="bg-[#0B0D10] border border-[#222834] rounded p-2.5 space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Peak</span>
                  <span className="font-mono text-white tabular-nums">
                    {masterMeter.peakDb.toFixed(1)} dBFS
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Momentary</span>
                  <span className="font-mono text-emerald-400 tabular-nums">
                    {masterMeter.lufsApprox.toFixed(1)} LUFS
                  </span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Stereo Width</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {Math.round(mastering.stereoWidth * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.02}
                  value={mastering.stereoWidth}
                  onChange={(e) => onUpdateMastering({ stereoWidth: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Output Gain</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    +{mastering.makeupGainDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.2}
                  value={mastering.makeupGainDb}
                  onChange={(e) => onUpdateMastering({ makeupGainDb: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 bg-[#0B0D10] border border-[#222834] rounded-md p-3 flex items-center justify-center gap-3">
            <div className="w-4 h-36 bg-[#07080A] rounded-sm overflow-hidden flex flex-col justify-end p-0.5 border border-[#1E2430]">
              <div
                className="w-full rounded-[1px] transition-all duration-75"
                style={{
                  height: `${Math.min(100, Math.round(masterMeter.level * 100))}%`,
                  backgroundColor:
                    masterMeter.level > 0.92
                      ? '#EF4444'
                      : masterMeter.level > 0.7
                      ? '#F59E0B'
                      : '#10B981',
                }}
              />
            </div>
            <div className="w-4 h-36 bg-[#07080A] rounded-sm overflow-hidden flex flex-col justify-end p-0.5 border border-[#1E2430]">
              <div
                className="w-full rounded-[1px] transition-all duration-75"
                style={{
                  height: `${Math.min(100, Math.round(masterMeter.level * 96))}%`,
                  backgroundColor:
                    masterMeter.level > 0.92
                      ? '#EF4444'
                      : masterMeter.level > 0.7
                      ? '#F59E0B'
                      : '#10B981',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
