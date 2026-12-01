import React from 'react';
import {
  Activity,
  Drum,
  Headphones,
  Magnet,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';
import type { LatencyProfile } from '../types/studio';

interface TransportBarProps {
  currentTime: number;
  bpm: number;
  timeSignature: '4/4' | '3/4' | '6/8';
  isPlaying: boolean;
  isRecording: boolean;
  loopEnabled: boolean;
  metronomeEnabled: boolean;
  snapEnabled: boolean;
  monitorEnabled: boolean;
  inputLevel: number;
  latencyProfile: LatencyProfile;
  onPlayPause: () => void;
  onStop: () => void;
  onRewind: () => void;
  onToggleRecord: () => void;
  onToggleLoop: () => void;
  onToggleMetronome: () => void;
  onToggleSnap: () => void;
  onToggleMonitor: () => void;
  onChangeBpm: (bpm: number) => void;
  onChangeTimeSig: (sig: '4/4' | '3/4' | '6/8') => void;
  onOpenLatencyModal: () => void;
  onOpenBeatModal: () => void;
}

function formatTimecode(sec: number): string {
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  const tenths = Math.floor((sec % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatBarBeat(sec: number, bpm: number, sig: '4/4' | '3/4' | '6/8'): string {
  const beatsPerBar = sig === '3/4' ? 3 : sig === '6/8' ? 6 : 4;
  const totalBeats = (sec * bpm) / 60;
  const bar = Math.floor(totalBeats / beatsPerBar) + 1;
  const beat = Math.floor(totalBeats % beatsPerBar) + 1;
  return `${bar}.${beat}`;
}

export const TransportBar: React.FC<TransportBarProps> = ({
  currentTime,
  bpm,
  timeSignature,
  isPlaying,
  isRecording,
  loopEnabled,
  metronomeEnabled,
  snapEnabled,
  monitorEnabled,
  inputLevel,
  latencyProfile,
  onPlayPause,
  onStop,
  onRewind,
  onToggleRecord,
  onToggleLoop,
  onToggleMetronome,
  onToggleSnap,
  onToggleMonitor,
  onChangeBpm,
  onChangeTimeSig,
  onOpenLatencyModal,
  onOpenBeatModal,
}) => {
  const totalLatencyMs = (
    latencyProfile.hardwareBaseMs +
    latencyProfile.hardwareOutputMs +
    latencyProfile.calibratedOffsetMs
  ).toFixed(1);

  return (
    <div className="bg-[#11141B] border-b border-[#222834] px-4 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
      {/* Left: Timecode + BPM + Grid Tools */}
      <div className="flex items-center gap-3">
        <div className="bg-[#0B0D10] border border-[#252B38] rounded-md px-3 py-1.5 flex items-baseline gap-2.5">
          <span className="font-mono text-base font-semibold text-white tracking-tight tabular-nums">
            {formatTimecode(currentTime)}
          </span>
          <span className="text-slate-600">·</span>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            Bar {formatBarBeat(currentTime, bpm, timeSignature)}
          </span>
        </div>

        <div className="flex items-center bg-[#0B0D10] border border-[#252B38] rounded-md overflow-hidden">
          <button
            type="button"
            onClick={() => onChangeBpm(Math.max(40, bpm - 1))}
            className="px-2 py-1.5 text-xs text-slate-400 hover:text-white hover:bg-[#1A1F29] cursor-pointer"
            title="Decrease BPM"
          >
            -
          </button>
          <input
            type="number"
            min={40}
            max={240}
            value={bpm}
            onChange={(e) => onChangeBpm(Math.max(40, Math.min(240, Number(e.target.value) || 110)))}
            className="w-12 bg-transparent text-center font-mono text-xs font-semibold text-white focus:outline-none tabular-nums"
          />
          <span className="text-[11px] text-slate-500 pr-1.5">BPM</span>
          <button
            type="button"
            onClick={() => onChangeBpm(Math.min(240, bpm + 1))}
            className="px-2 py-1.5 text-xs text-slate-400 hover:text-white hover:bg-[#1A1F29] cursor-pointer"
            title="Increase BPM"
          >
            +
          </button>
        </div>

        <select
          value={timeSignature}
          onChange={(e) => onChangeTimeSig(e.target.value as '4/4' | '3/4' | '6/8')}
          className="bg-[#0B0D10] border border-[#252B38] rounded-md px-2 py-1.5 font-mono text-xs text-slate-300 focus:outline-none cursor-pointer"
          aria-label="Time signature"
        >
          <option value="4/4">4/4</option>
          <option value="3/4">3/4</option>
          <option value="6/8">6/8</option>
        </select>

        <button
          type="button"
          onClick={onToggleMetronome}
          className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            metronomeEnabled
              ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
              : 'bg-[#0B0D10] border-[#252B38] text-slate-400 hover:text-white'
          }`}
          title="Toggle Metronome Click"
        >
          <Timer className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Click</span>
        </button>

        <button
          type="button"
          onClick={onToggleSnap}
          className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            snapEnabled
              ? 'bg-sky-500/15 border-sky-500/50 text-sky-300'
              : 'bg-[#0B0D10] border-[#252B38] text-slate-400 hover:text-white'
          }`}
          title="Snap clips to beat grid"
        >
          <Magnet className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Snap</span>
        </button>
      </div>

      {/* Center: Core Transport (Rewind, Play/Pause, Stop, Record, Loop) */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onRewind}
          className="p-2 rounded-md bg-[#181C24] border border-[#282F3E] text-slate-300 hover:text-white hover:border-[#3A4458] transition-colors cursor-pointer"
          title="Return to start"
          aria-label="Rewind to start"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onPlayPause}
          className={`px-4 py-2 rounded-md font-medium text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            isPlaying
              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
              : 'bg-white text-[#0B0D10] hover:bg-slate-200'
          }`}
          title="Play / Pause (Space)"
        >
          {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={onStop}
          className="p-2 rounded-md bg-[#181C24] border border-[#282F3E] text-slate-300 hover:text-white hover:border-[#3A4458] transition-colors cursor-pointer"
          title="Stop playback"
          aria-label="Stop"
        >
          <Square className="w-4 h-4 fill-current" />
        </button>

        <button
          type="button"
          onClick={onToggleRecord}
          className={`px-4 py-2 rounded-md font-semibold text-xs flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            isRecording
              ? 'bg-rose-600 text-white ring-2 ring-rose-400/50'
              : 'bg-rose-600/20 border border-rose-500/50 text-rose-300 hover:bg-rose-600 hover:text-white'
          }`}
          title="Record audio onto armed track"
        >
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isRecording ? 'bg-white animate-pulse' : 'bg-rose-500'
            }`}
          />
          <span>{isRecording ? 'Stop Rec' : 'Record'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
          className={`p-2 rounded-md border transition-colors cursor-pointer ${
            loopEnabled
              ? 'bg-violet-500/20 border-violet-500/50 text-violet-300'
              : 'bg-[#181C24] border-[#282F3E] text-slate-400 hover:text-white'
          }`}
          title="Toggle Loop Playback"
          aria-label="Toggle Loop"
        >
          <Repeat className="w-4 h-4" />
        </button>
      </div>

      {/* Right: Low-Latency Monitor, Beat Generator & Latency Calibration */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenBeatModal}
          className="px-2.5 py-1.5 rounded-md bg-[#181C24] border border-[#282F3E] hover:border-[#3A4458] text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          title="Generate backing drum groove"
        >
          <Drum className="w-3.5 h-3.5 text-amber-400" />
          <span>Add Beat</span>
        </button>

        <button
          type="button"
          onClick={onToggleMonitor}
          className={`px-3 py-1.5 rounded-md border text-xs font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            monitorEnabled
              ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
              : 'bg-[#181C24] border-[#282F3E] text-slate-300 hover:text-white'
          }`}
          title="Live low-latency input monitoring through active track FX"
        >
          <Headphones className="w-3.5 h-3.5" />
          <span>Monitor</span>
          <span className="w-10 h-1.5 bg-[#0B0D10] rounded-full overflow-hidden hidden sm:block">
            <span
              className="block h-full bg-emerald-400 transition-all duration-75"
              style={{ width: `${Math.min(100, Math.round(inputLevel * 100))}%` }}
            />
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenLatencyModal}
          className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            latencyProfile.lastTestedAt
              ? 'bg-[#181C24] border-[#282F3E] text-slate-200 hover:border-[#3A4458]'
              : 'bg-amber-500/15 border-amber-500/50 text-amber-300 hover:bg-amber-500/25'
          }`}
          title="Perform latency calibration & configure low-latency audio input"
        >
          {latencyProfile.lastTestedAt ? (
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Mic className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span className="font-mono tabular-nums">{totalLatencyMs} ms</span>
          {!latencyProfile.lastTestedAt && <span className="hidden xl:inline">· Test</span>}
        </button>
      </div>
    </div>
  );
};
