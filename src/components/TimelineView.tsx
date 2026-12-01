import React, { useRef, useState } from 'react';
import {
  Copy,
  Drum,
  Guitar,
  MessageSquarePlus,
  Mic,
  Music,
  Plus,
  Repeat,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Upload,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FX_PRESETS, TRACK_COLORS } from '../audio/fxPresets';
import type {
  AudioClip,
  Collaborator,
  LatencyProfile,
  TimelineComment,
  Track,
  TrackInstrument,
} from '../types/studio';
import { WaveformCanvas } from './WaveformCanvas';

interface TimelineViewProps {
  tracks: Track[];
  clips: AudioClip[];
  comments: TimelineComment[];
  collaborators: Collaborator[];
  bpm: number;
  timeSignature: '4/4' | '3/4' | '6/8';
  currentTime: number;
  snapEnabled: boolean;
  loopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  isRecording: boolean;
  recordingTrackId: string | null;
  recordingStartTime: number;
  recordingPeaks: number[];
  recordingDuration: number;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  latencyProfile: LatencyProfile;
  onSelectTrack: (trackId: string) => void;
  onSelectClip: (clipId: string | null) => void;
  onSeek: (timeSec: number) => void;
  onUpdateLoopRange: (start: number, end: number) => void;
  onOpenFxForTrack: (trackId: string) => void;
  onAddTrack: (instrument: TrackInstrument) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onDeleteTrack: (trackId: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<AudioClip>) => void;
  onDuplicateClip: (clipId: string) => void;
  onSplitClipAtPlayhead: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onImportAudioToTrack: (trackId: string, file: File) => void;
  onAddComment: (timeSec: number, text: string) => void;
  onDeleteComment: (commentId: string) => void;
  onOpenLatencyModal: () => void;
}

function InstrumentIcon({ instrument, className }: { instrument: TrackInstrument; className?: string }) {
  switch (instrument) {
    case 'guitar':
      return <Guitar className={className} />;
    case 'voice':
      return <Mic className={className} />;
    case 'bass':
      return <Waves className={className} />;
    case 'drums':
      return <Drum className={className} />;
    default:
      return <Music className={className} />;
  }
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  tracks,
  clips,
  comments,
  collaborators,
  bpm,
  timeSignature,
  currentTime,
  snapEnabled,
  loopEnabled,
  loopStart,
  loopEnd,
  isRecording,
  recordingTrackId,
  recordingStartTime,
  recordingPeaks,
  recordingDuration,
  selectedTrackId,
  selectedClipId,
  latencyProfile,
  onSelectTrack,
  onSelectClip,
  onSeek,
  onUpdateLoopRange,
  onOpenFxForTrack,
  onAddTrack,
  onUpdateTrack,
  onDeleteTrack,
  onUpdateClip,
  onDuplicateClip,
  onSplitClipAtPlayhead,
  onDeleteClip,
  onImportAudioToTrack,
  onAddComment,
  onDeleteComment,
  onOpenLatencyModal,
}) => {
  const [pxPerSec, setPxPerSec] = useState(44);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [showCommentInput, setShowCommentInput] = useState(false);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [trackNameDraft, setTrackNameDraft] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importTargetTrackRef = useRef<string | null>(null);
  const dragStateRef = useRef<{
    clipId: string;
    startX: number;
    origStart: number;
  } | null>(null);

  const beatsPerBar = timeSignature === '3/4' ? 3 : timeSignature === '6/8' ? 6 : 4;
  const beatSec = 60 / bpm;
  const barSec = beatSec * beatsPerBar;

  const maxClipEnd = clips.reduce(
    (acc, c) => Math.max(acc, c.startTime + c.duration * Math.max(1, c.loopCount || 1)),
    0
  );
  const totalTimelineSec = Math.max(40, Math.ceil((maxClipEnd + 16) / barSec) * barSec);
  const timelineWidthPx = totalTimelineSec * pxPerSec;

  const snapTime = (t: number): number => {
    const clamped = Math.max(0, t);
    if (!snapEnabled) return Number(clamped.toFixed(3));
    const grid = beatSec / 2; // 8th-note snap
    return Number((Math.round(clamped / grid) * grid).toFixed(3));
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    onSeek(snapTime(x / pxPerSec));
  };

  const handleClipMouseDown = (e: React.MouseEvent, clip: AudioClip) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    onSelectTrack(clip.trackId);

    const startX = e.clientX;
    const origStart = clip.startTime;
    dragStateRef.current = { clipId: clip.id, startX, origStart };

    const handleMove = (mv: MouseEvent) => {
      if (!dragStateRef.current) return;
      const dx = mv.clientX - dragStateRef.current.startX;
      const newStart = snapTime(dragStateRef.current.origStart + dx / pxPerSec);
      onUpdateClip(clip.id, { startTime: newStart });
    };

    const handleUp = () => {
      dragStateRef.current = null;
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;

  const barsCount = Math.ceil(totalTimelineSec / barSec);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0B0D10] select-none">
      {/* Hidden file input for audio import */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = importTargetTrackRef.current || tracks[0]?.id;
          if (file && targetId) {
            onImportAudioToTrack(targetId, file);
          }
          e.target.value = '';
        }}
      />

      {/* Timeline Secondary Toolbar */}
      <div className="h-10 px-4 bg-[#11141B] border-b border-[#222834] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          {!latencyProfile.lastTestedAt && (
            <button
              type="button"
              onClick={onOpenLatencyModal}
              className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-2 cursor-pointer"
            >
              <span>Latency test recommended to lock overdubs to grid</span>
              <span className="underline font-semibold">Perform test</span>
            </button>
          )}
          {latencyProfile.lastTestedAt && (
            <span className="text-xs text-slate-400">
              Sync calibrated ·{' '}
              <span className="font-mono text-slate-200 tabular-nums">
                {(
                  latencyProfile.hardwareBaseMs +
                  latencyProfile.hardwareOutputMs +
                  latencyProfile.calibratedOffsetMs
                ).toFixed(1)}{' '}
                ms
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Comment trigger */}
          {showCommentInput ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (commentText.trim()) {
                  onAddComment(currentTime, commentText.trim());
                  setCommentText('');
                  setShowCommentInput(false);
                }
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={commentText}
                autoFocus
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={`Note at ${currentTime.toFixed(1)}s...`}
                className="bg-[#0B0D10] border border-[#2D3546] rounded px-2.5 py-1 text-xs text-white w-52 focus:outline-none focus:border-rose-500"
              />
              <button
                type="submit"
                className="px-2.5 py-1 bg-rose-600 text-white text-xs font-medium rounded cursor-pointer"
              >
                Post
              </button>
              <button
                type="button"
                onClick={() => setShowCommentInput(false)}
                className="px-2 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowCommentInput(true)}
              className="px-2.5 py-1 rounded bg-[#181C24] border border-[#282F3E] hover:border-[#3A4458] text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5 text-sky-400" />
              <span>Add Note</span>
            </button>
          )}

          <div className="flex items-center bg-[#181C24] border border-[#282F3E] rounded overflow-hidden">
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.max(18, z - 8))}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-[#222834] cursor-pointer"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono text-[11px] text-slate-400 tabular-nums">
              {Math.round((pxPerSec / 44) * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.min(120, z + 8))}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-[#222834] cursor-pointer"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Selected Clip Floating Context Bar */}
      {selectedClip && (
        <div className="h-10 px-4 bg-[#161B24] border-b border-[#2A3140] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-semibold text-white truncate">{selectedClip.name}</span>
            <span className="text-slate-600">·</span>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              Start {selectedClip.startTime.toFixed(2)}s · Dur{' '}
              {(selectedClip.duration * (selectedClip.loopCount || 1)).toFixed(2)}s
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="flex items-center gap-1.5 text-xs text-slate-300 mr-2">
              <span>Gain</span>
              <input
                type="range"
                min={0.2}
                max={2}
                step={0.05}
                value={selectedClip.gain ?? 1}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, { gain: Number(e.target.value) })
                }
                className="studio-slider w-20"
              />
            </label>

            <button
              type="button"
              onClick={() =>
                onUpdateClip(selectedClip.id, {
                  loopCount:
                    (selectedClip.loopCount || 1) >= 4
                      ? 1
                      : (selectedClip.loopCount || 1) + 1,
                })
              }
              className="px-2.5 py-1 rounded bg-[#222834] hover:bg-[#2C3445] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Repeat className="w-3.5 h-3.5 text-violet-400" />
              <span>Loop x{selectedClip.loopCount || 1}</span>
            </button>

            <button
              type="button"
              onClick={() => onSplitClipAtPlayhead(selectedClip.id)}
              className="px-2.5 py-1 rounded bg-[#222834] hover:bg-[#2C3445] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              title="Split clip at current playhead position"
            >
              <Scissors className="w-3.5 h-3.5 text-amber-400" />
              <span>Split</span>
            </button>

            <button
              type="button"
              onClick={() => onDuplicateClip(selectedClip.id)}
              className="px-2.5 py-1 rounded bg-[#222834] hover:bg-[#2C3445] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-sky-400" />
              <span>Duplicate</span>
            </button>

            <button
              type="button"
              onClick={() => onDeleteClip(selectedClip.id)}
              className="px-2.5 py-1 rounded bg-rose-600/20 hover:bg-rose-600 text-xs text-rose-300 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Multi-Track Area */}
      <div className="flex-1 flex min-h-0 overflow-auto relative">
        {/* Left Track Headers Column */}
        <div className="w-[230px] sm:w-[270px] shrink-0 bg-[#11141B] border-r border-[#222834] sticky left-0 z-20 flex flex-col">
          {/* Header corner spacer matching Ruler */}
          <div className="h-9 px-3 border-b border-[#222834] flex items-center justify-between text-xs font-medium text-slate-400 shrink-0 bg-[#11141B]">
            <span>Tracks ({tracks.length})</span>
            <button
              type="button"
              onClick={() => setShowAddMenu((v) => !v)}
              className="px-2 py-0.5 rounded bg-[#1C212C] hover:bg-[#283040] text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>

          {showAddMenu && (
            <div className="p-2.5 bg-[#161B24] border-b border-[#283040] grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'guitar', label: 'Guitar' },
                  { id: 'voice', label: 'Voice / Mic' },
                  { id: 'bass', label: 'Bass' },
                  { id: 'drums', label: 'Drums' },
                  { id: 'synth', label: 'Synth / Keys' },
                ] as Array<{ id: TrackInstrument; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onAddTrack(item.id);
                    setShowAddMenu(false);
                  }}
                  className="px-2.5 py-1.5 rounded bg-[#1E2430] hover:bg-[#2A3242] text-xs text-slate-200 flex items-center gap-2 cursor-pointer"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: TRACK_COLORS[item.id] }}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Track Rows */}
          {tracks.map((track) => {
            const isSelected = track.id === selectedTrackId;
            const activePreset = FX_PRESETS.find((p) => p.id === track.fxPresetId);
            const activePeers = collaborators.filter((c) => c.activeTrackId === track.id);

            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack(track.id)}
                className={`h-24 px-3 py-2 border-b border-[#222834] flex flex-col justify-between cursor-pointer transition-colors ${
                  isSelected ? 'bg-[#181D27]' : 'bg-[#11141B] hover:bg-[#141821]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-6 h-6 rounded flex items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: track.color }}
                    >
                      <InstrumentIcon instrument={track.instrument} className="w-3.5 h-3.5" />
                    </span>

                    {editingTrackId === track.id ? (
                      <input
                        type="text"
                        value={trackNameDraft}
                        autoFocus
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setTrackNameDraft(e.target.value)}
                        onBlur={() => {
                          if (trackNameDraft.trim()) {
                            onUpdateTrack(track.id, { name: trackNameDraft.trim() });
                          }
                          setEditingTrackId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (trackNameDraft.trim()) {
                              onUpdateTrack(track.id, { name: trackNameDraft.trim() });
                            }
                            setEditingTrackId(null);
                          }
                        }}
                        className="bg-[#0B0D10] border border-[#343C4E] rounded px-1.5 py-0.5 text-xs text-white w-24 focus:outline-none"
                      />
                    ) : (
                      <span
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setTrackNameDraft(track.name);
                          setEditingTrackId(track.id);
                        }}
                        className="text-sm font-medium text-white truncate"
                        title="Double-click to rename track"
                      >
                        {track.name}
                      </span>
                    )}

                    {activePeers.map((peer) => (
                      <span
                        key={peer.id}
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: peer.color }}
                        title={`${peer.name} is editing`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        importTargetTrackRef.current = track.id;
                        fileInputRef.current?.click();
                      }}
                      className="p-1 text-slate-400 hover:text-white rounded hover:bg-[#232936] cursor-pointer"
                      title="Import audio file to track"
                    >
                      <Upload className="w-3.5 h-3.5" />
                    </button>
                    {tracks.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteTrack(track.id);
                        }}
                        className="p-1 text-slate-500 hover:text-rose-400 rounded hover:bg-[#232936] cursor-pointer"
                        title="Remove track"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* FX Preset trigger + M / S / Arm + Volume */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenFxForTrack(track.id);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 truncate max-w-[120px] cursor-pointer border ${
                      track.fxBypassed || !activePreset
                        ? 'bg-[#0B0D10] border-[#282F3E] text-slate-400 hover:text-white'
                        : 'bg-[#1D2330] border-[#343E52] text-slate-100 hover:border-slate-400'
                    }`}
                    title="Open genre FX rack & presets"
                  >
                    <SlidersHorizontal className="w-3 h-3 shrink-0" style={{ color: track.color }} />
                    <span className="truncate">
                      {activePreset ? activePreset.name : '+ FX'}
                    </span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { muted: !track.muted });
                      }}
                      className={`w-6 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                        track.muted
                          ? 'bg-amber-500 text-black'
                          : 'bg-[#0B0D10] text-slate-400 hover:text-white border border-[#252C3A]'
                      }`}
                      title="Mute"
                    >
                      M
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { solo: !track.solo });
                      }}
                      className={`w-6 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                        track.solo
                          ? 'bg-sky-500 text-black'
                          : 'bg-[#0B0D10] text-slate-400 hover:text-white border border-[#252C3A]'
                      }`}
                      title="Solo"
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(track.id, { armed: !track.armed });
                      }}
                      className={`w-6 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                        track.armed
                          ? 'bg-rose-600 text-white'
                          : 'bg-[#0B0D10] text-slate-400 hover:text-white border border-[#252C3A]'
                      }`}
                      title="Arm for recording & live monitoring"
                    >
                      R
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="range"
                    min={0}
                    max={1.3}
                    step={0.01}
                    value={track.volume}
                    onChange={(e) =>
                      onUpdateTrack(track.id, { volume: Number(e.target.value) })
                    }
                    className="studio-slider flex-1"
                    aria-label={`${track.name} volume`}
                  />
                  <span className="font-mono text-[10px] text-slate-400 w-9 text-right tabular-nums">
                    {Math.round(track.volume * 100)}%
                  </span>
                </div>
              </div>
            );
          })}

          <div className="p-3">
            <button
              type="button"
              onClick={() => setShowAddMenu((v) => !v)}
              className="w-full py-2 rounded-md border border-dashed border-[#2C3444] hover:border-slate-500 text-xs font-medium text-slate-400 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Track</span>
            </button>
          </div>
        </div>

        {/* Right Timeline Grid & Clips */}
        <div
          className="flex-1 relative min-w-0"
          style={{ minWidth: `${timelineWidthPx}px` }}
          onClick={() => onSelectClip(null)}
        >
          {/* Ruler */}
          <div
            onClick={handleRulerClick}
            className="h-9 bg-[#11141B] border-b border-[#222834] sticky top-0 z-10 cursor-pointer relative"
            style={{ width: `${timelineWidthPx}px` }}
          >
            {/* Loop region overlay on ruler */}
            {loopEnabled && (
              <div
                className="absolute top-0 bottom-0 bg-violet-500/20 border-x-2 border-violet-400 pointer-events-auto"
                style={{
                  left: `${loopStart * pxPerSec}px`,
                  width: `${Math.max(12, (loopEnd - loopStart) * pxPerSec)}px`,
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onUpdateLoopRange(0, Math.max(8, barSec * 4));
                }}
                title="Loop Region"
              />
            )}

            {/* Bar numbers and beat ticks */}
            {Array.from({ length: barsCount }).map((_, barIdx) => {
              const left = barIdx * barSec * pxPerSec;
              return (
                <div
                  key={barIdx}
                  className="absolute top-0 bottom-0 border-l border-[#2B3242] pl-1.5 pt-1 pointer-events-none"
                  style={{ left: `${left}px`, width: `${barSec * pxPerSec}px` }}
                >
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {barIdx + 1}
                  </span>
                </div>
              );
            })}

            {/* Timestamped Collaboration Comments Pins */}
            {comments.map((cmt) => (
              <div
                key={cmt.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSeek(cmt.timeSec);
                }}
                className="absolute bottom-0.5 -translate-x-1/2 group z-20 cursor-pointer"
                style={{ left: `${cmt.timeSec * pxPerSec}px` }}
              >
                <div
                  className="w-3 h-3 rounded-full border border-[#0B0D10]"
                  style={{ backgroundColor: cmt.authorColor }}
                />
                <div className="hidden group-hover:block absolute left-1/2 -translate-x-1/2 top-5 w-56 p-2 rounded bg-[#181C24] border border-[#2D3546] shadow-xl text-xs z-30">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-white truncate">{cmt.authorName}</span>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onDeleteComment(cmt.id);
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  </div>
                  <p className="text-slate-300 leading-snug">{cmt.text}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Track Lanes */}
          <div className="relative" style={{ width: `${timelineWidthPx}px` }}>
            {/* Vertical Beat Grid Lines */}
            <div className="absolute inset-0 pointer-events-none">
              {Array.from({ length: barsCount }).map((_, barIdx) => (
                <div
                  key={barIdx}
                  className="absolute top-0 bottom-0 border-l border-[#1C212C]"
                  style={{ left: `${barIdx * barSec * pxPerSec}px` }}
                />
              ))}
            </div>

            {tracks.map((track) => {
              const trackClips = clips.filter((c) => c.trackId === track.id);
              const isRecHere = isRecording && recordingTrackId === track.id;

              return (
                <div
                  key={track.id}
                  onClick={() => onSelectTrack(track.id)}
                  className={`h-24 border-b border-[#1D222E] relative ${
                    track.id === selectedTrackId ? 'bg-[#12161F]/60' : 'bg-transparent'
                  }`}
                >
                  {trackClips.map((clip) => {
                    const loops = Math.max(1, clip.loopCount || 1);
                    const totalDur = clip.duration * loops;
                    const leftPx = clip.startTime * pxPerSec;
                    const singleWidthPx = Math.max(16, clip.duration * pxPerSec);
                    const totalWidthPx = Math.max(16, totalDur * pxPerSec);
                    const isSel = clip.id === selectedClipId;

                    return (
                      <div
                        key={clip.id}
                        onMouseDown={(e) => handleClipMouseDown(e, clip)}
                        className={`absolute top-2 bottom-2 rounded-md overflow-hidden cursor-grab active:cursor-grabbing transition-shadow ${
                          isSel ? 'ring-2 ring-white z-10' : 'ring-1 ring-white/15 hover:ring-white/40'
                        }`}
                        style={{
                          left: `${leftPx}px`,
                          width: `${totalWidthPx}px`,
                          backgroundColor: track.color,
                        }}
                      >
                        {/* Clip Header Strip */}
                        <div className="h-5 px-2 bg-black/30 flex items-center justify-between text-[11px] font-medium text-white truncate">
                          <span className="truncate">{clip.name}</span>
                          {loops > 1 && (
                            <span className="font-mono text-[10px] opacity-80 ml-1">x{loops}</span>
                          )}
                        </div>

                        {/* Rendered Waveforms for each loop iteration */}
                        <div className="flex items-center h-[calc(100%-20px)]">
                          {Array.from({ length: loops }).map((_, loopIdx) => (
                            <div
                              key={loopIdx}
                              className={`h-full flex items-center ${
                                loopIdx > 0 ? 'border-l border-dashed border-white/30 opacity-85' : ''
                              }`}
                              style={{ width: `${singleWidthPx}px` }}
                            >
                              <WaveformCanvas
                                peaks={clip.peaks}
                                widthPx={singleWidthPx}
                                heightPx={58}
                                gain={clip.gain ?? 1}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {/* Live Recording Clip Preview */}
                  {isRecHere && (
                    <div
                      className="absolute top-2 bottom-2 rounded-md overflow-hidden bg-rose-600 ring-2 ring-rose-300 z-10"
                      style={{
                        left: `${recordingStartTime * pxPerSec}px`,
                        width: `${Math.max(14, recordingDuration * pxPerSec)}px`,
                      }}
                    >
                      <div className="h-5 px-2 bg-black/35 text-[11px] font-semibold text-white flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                        <span>Recording...</span>
                      </div>
                      <div className="h-[calc(100%-20px)] flex items-center">
                        <WaveformCanvas
                          peaks={recordingPeaks}
                          widthPx={Math.max(14, recordingDuration * pxPerSec)}
                          heightPx={58}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Playhead Line */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none z-30"
              style={{ left: `${currentTime * pxPerSec}px` }}
            >
              <div className="w-3 h-3 -ml-[5px] -mt-1 bg-white rotate-45 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
