import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from './audio/AudioEngine';
import { generateDrumBeatWav, type BeatStyle } from './audio/DemoGenerator';
import { DEFAULT_FX_PARAMS, FX_PRESETS, TRACK_COLORS } from './audio/fxPresets';
import { audioBufferToWav, exportMasteredWav } from './audio/MasteringEngine';
import { BeatGeneratorModal } from './components/BeatGeneratorModal';
import { CloudHubModal } from './components/CloudHubModal';
import { FxStudioPanel } from './components/FxStudioPanel';
import { LatencyModal } from './components/LatencyModal';
import { MasteringView } from './components/MasteringView';
import { MixerConsole } from './components/MixerConsole';
import { TimelineView } from './components/TimelineView';
import { TopBar } from './components/TopBar';
import { TransportBar } from './components/TransportBar';
import { useCollabProject } from './collab/useCollab';
import type {
  AudioClip,
  LatencyProfile,
  Track,
  TrackInstrument,
  WorkspaceView,
} from './types/studio';

const LATENCY_STORAGE_KEY = 'pulsestage_latency_profile';

function loadLatencyProfile(): LatencyProfile {
  try {
    const raw = localStorage.getItem(LATENCY_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as LatencyProfile;
    }
  } catch {
    // ignore
  }
  return {
    hardwareBaseMs: 5.3,
    hardwareOutputMs: 10.6,
    calibratedOffsetMs: 0,
    rawInputMode: true,
    selectedDeviceId: 'default',
    lastTestedAt: null,
  };
}

function getInitialProjectId(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get('project') || 'demo-midnight';
}

export default function App() {
  const [projectId, setProjectId] = useState<string>(getInitialProjectId);
  const {
    identity,
    updateIdentityName,
    project,
    collaborators,
    connected,
    isSeedingDemo,
    uploadAudioBlob,
    updateProjectMeta,
    createTrack,
    updateTrack,
    deleteTrack,
    createClip,
    updateClip,
    deleteClip,
    createComment,
    deleteComment,
    updatePresence,
  } = useCollabProject(projectId);

  const [activeView, setActiveView] = useState<WorkspaceView>('arrange');
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStart, setLoopStart] = useState(0);
  const [loopEnd, setLoopEnd] = useState(16);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);

  const [monitorEnabled, setMonitorEnabled] = useState(false);
  const [inputGain, setInputGain] = useState(1.0);
  const [inputLevel, setInputLevel] = useState(0);
  const [latencyProfile, setLatencyProfile] = useState<LatencyProfile>(loadLatencyProfile);

  const [recordingTrackId, setRecordingTrackId] = useState<string | null>(null);
  const [recordingStartTime, setRecordingStartTime] = useState(0);
  const [recordingPeaks, setRecordingPeaks] = useState<number[]>([]);
  const [recordingDuration, setRecordingDuration] = useState(0);

  const [showLatencyModal, setShowLatencyModal] = useState(false);
  const [showCloudHub, setShowCloudHub] = useState(false);
  const [showBeatModal, setShowBeatModal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3600);
  }, []);

  // Select default track when project loads
  useEffect(() => {
    if (project && project.tracks.length > 0) {
      if (!selectedTrackId || !project.tracks.some((t) => t.id === selectedTrackId)) {
        setSelectedTrackId(project.tracks[0].id);
      }
    }
  }, [project, selectedTrackId]);

  // Sync tracks & mastering to Web Audio DSP graph in real time
  useEffect(() => {
    if (!project) return;
    audioEngine.syncTracks(project.tracks, project.mastering);
  }, [project]);

  // Sync transport & metronome settings
  useEffect(() => {
    if (!project) return;
    audioEngine.syncTransportConfig(
      project.bpm,
      project.timeSignature,
      metronomeEnabled,
      loopEnabled,
      loopStart,
      loopEnd
    );
  }, [project, metronomeEnabled, loopEnabled, loopStart, loopEnd]);

  // Sync monitor target to armed track or selected track
  useEffect(() => {
    if (!project) return;
    const armed = project.tracks.find((t) => t.armed);
    const targetId = armed?.id || selectedTrackId || project.tracks[0]?.id || null;
    audioEngine.setMonitoring(monitorEnabled, targetId);
  }, [monitorEnabled, project, selectedTrackId]);

  // Update URL when switching projects
  const handleSwitchProject = useCallback((nextId: string) => {
    audioEngine.pause();
    setIsPlaying(false);
    setCurrentTime(0);
    setSelectedClipId(null);
    setSelectedTrackId(null);
    setProjectId(nextId);
    const url = new URL(window.location.href);
    url.searchParams.set('project', nextId);
    window.history.replaceState({}, '', url.toString());
  }, []);

  // Playhead & live input meter animation loop
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (isPlaying || isRecording) {
        setCurrentTime(audioEngine.getCurrentTime());
      }
      if (monitorEnabled || isRecording) {
        setInputLevel(audioEngine.getInputMeterLevel());
      } else {
        setInputLevel(0);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, isRecording, monitorEnabled]);

  const handleUpdateLatencyProfile = useCallback((patch: Partial<LatencyProfile>) => {
    setLatencyProfile((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(LATENCY_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const handlePlayPause = useCallback(async () => {
    if (!project) return;
    if (isPlaying) {
      const t = audioEngine.pause();
      setIsPlaying(false);
      setCurrentTime(t);
    } else {
      await audioEngine.play(currentTime, project.tracks, project.clips, project.mastering);
      setIsPlaying(true);
    }
  }, [project, isPlaying, currentTime]);

  const handleStop = useCallback(async () => {
    if (isRecording) {
      // Stop recording cleanly too
      setIsRecording(false);
      const res = await audioEngine.stopRecording(latencyProfile);
      setIsPlaying(false);
      updatePresence({ isRecording: false });
      if (res && project && recordingTrackId) {
        const clipId = `clip-${Date.now().toString(36)}`;
        const audioUrl = await uploadAudioBlob(project.id, clipId, res.wavBlob);
        audioEngine.registerClipBuffer(clipId, audioUrl, res.buffer);
        const trk = project.tracks.find((t) => t.id === recordingTrackId);
        createClip({
          id: clipId,
          trackId: recordingTrackId,
          name: `${trk?.name || 'Take'} #${project.clips.length + 1}`,
          audioUrl,
          startTime: res.startTime,
          duration: res.duration,
          offset: 0,
          sourceDuration: res.duration,
          gain: 1,
          loopCount: 1,
          peaks: res.peaks,
          color: trk?.color,
        });
      }
      setRecordingTrackId(null);
      return;
    }

    audioEngine.pause();
    setIsPlaying(false);
    setCurrentTime(0);
    audioEngine.seek(0, project?.tracks || [], project?.clips || [], project?.mastering || {
      enabled: true,
      target: 'streaming',
      subDb: 0.8,
      lowMidDb: -1.2,
      presenceDb: 1,
      airDb: 1.4,
      glueThresholdDb: -14,
      glueRatio: 2.5,
      tapeWarmth: 0.18,
      stereoWidth: 1.12,
      limiterCeilingDb: -0.3,
      makeupGainDb: 2,
    });
  }, [
    isRecording,
    latencyProfile,
    updatePresence,
    project,
    recordingTrackId,
    uploadAudioBlob,
    createClip,
  ]);

  const handleRewind = useCallback(() => {
    if (!project) return;
    setCurrentTime(0);
    audioEngine.seek(0, project.tracks, project.clips, project.mastering);
  }, [project]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      if (!project) return;
      setCurrentTime(timeSec);
      audioEngine.seek(timeSec, project.tracks, project.clips, project.mastering);
    },
    [project]
  );

  const handleToggleMonitor = useCallback(async () => {
    if (!monitorEnabled) {
      try {
        await audioEngine.initAudioInput(
          latencyProfile.selectedDeviceId,
          latencyProfile.rawInputMode
        );
        const hw = audioEngine.getHardwareLatencyMs();
        handleUpdateLatencyProfile({ hardwareBaseMs: hw.baseMs, hardwareOutputMs: hw.outputMs });
        setMonitorEnabled(true);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Microphone permission needed for live input monitoring.'
        );
      }
    } else {
      setMonitorEnabled(false);
    }
  }, [monitorEnabled, latencyProfile, handleUpdateLatencyProfile, showToast]);

  const handleToggleRecord = useCallback(async () => {
    if (!project) return;

    if (isRecording) {
      setIsRecording(false);
      updatePresence({ isRecording: false });
      const res = await audioEngine.stopRecording(latencyProfile);
      setIsPlaying(false);

      if (res && recordingTrackId) {
        try {
          const clipId = `clip-${Date.now().toString(36)}`;
          const audioUrl = await uploadAudioBlob(project.id, clipId, res.wavBlob);
          audioEngine.registerClipBuffer(clipId, audioUrl, res.buffer);
          const trk = project.tracks.find((t) => t.id === recordingTrackId);
          createClip({
            id: clipId,
            trackId: recordingTrackId,
            name: `${trk?.name || 'Take'} #${project.clips.length + 1}`,
            audioUrl,
            startTime: res.startTime,
            duration: res.duration,
            offset: 0,
            sourceDuration: res.duration,
            gain: 1,
            loopCount: 1,
            peaks: res.peaks,
            color: trk?.color,
          });
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Failed to save recorded take.');
        }
      }
      setRecordingTrackId(null);
      return;
    }

    // Start recording onto armed track (or selected track)
    const targetTrack =
      project.tracks.find((t) => t.armed) ||
      project.tracks.find((t) => t.id === selectedTrackId) ||
      project.tracks[0];
    if (!targetTrack) {
      showToast('Create a track before recording.');
      return;
    }

    if (!targetTrack.armed) {
      updateTrack(targetTrack.id, { armed: true });
    }

    try {
      setRecordingTrackId(targetTrack.id);
      setRecordingStartTime(currentTime);
      setRecordingPeaks([]);
      setRecordingDuration(0);
      setIsRecording(true);
      setIsPlaying(true);
      updatePresence({ isRecording: true, activeTrackId: targetTrack.id });

      await audioEngine.startRecording(
        targetTrack.id,
        currentTime,
        project.tracks,
        project.clips,
        project.mastering,
        latencyProfile,
        (peaks, durationSec) => {
          setRecordingPeaks(peaks);
          setRecordingDuration(durationSec);
        }
      );
    } catch (err) {
      setIsRecording(false);
      setIsPlaying(false);
      setRecordingTrackId(null);
      updatePresence({ isRecording: false });
      showToast(
        err instanceof Error
          ? err.message
          : 'Microphone access required to record audio.'
      );
    }
  }, [
    project,
    isRecording,
    latencyProfile,
    recordingTrackId,
    selectedTrackId,
    currentTime,
    updateTrack,
    updatePresence,
    uploadAudioBlob,
    createClip,
    showToast,
  ]);

  // Spacebar Play/Pause shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        void handlePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePlayPause]);

  const handleAddTrack = useCallback(
    (instrument: TrackInstrument) => {
      if (!project) return;
      const count = project.tracks.filter((t) => t.instrument === instrument).length + 1;
      const labels: Record<TrackInstrument, string> = {
        guitar: 'Guitar',
        voice: 'Voice/Audio',
        bass: 'Bass',
        drums: 'Drums',
        synth: 'Synth',
      };
      const defaultPresetId: Record<TrackInstrument, string> = {
        guitar: 'acoustic-studio',
        voice: 'pop-radio-lead',
        bass: 'punchy-pbass',
        drums: 'analog-drum-bus',
        synth: 'ambient-clean',
      };
      const preset = FX_PRESETS.find((p) => p.id === defaultPresetId[instrument]);
      const newTrack: Track = {
        id: `trk-${Date.now().toString(36)}`,
        name: count > 1 ? `${labels[instrument]} ${count}` : labels[instrument],
        instrument,
        color: TRACK_COLORS[instrument] || '#E14D43',
        volume: 0.9,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        fxPresetId: preset?.id || null,
        fxBlend: 1,
        fxBypassed: false,
        fxParams: preset ? { ...preset.params } : { ...DEFAULT_FX_PARAMS },
      };
      createTrack(newTrack);
      setSelectedTrackId(newTrack.id);
    },
    [project, createTrack]
  );

  const handleDuplicateClip = useCallback(
    (clipId: string) => {
      if (!project) return;
      const src = project.clips.find((c) => c.id === clipId);
      if (!src) return;
      const span = src.duration * Math.max(1, src.loopCount || 1);
      const copy: AudioClip = {
        ...src,
        id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        startTime: Number((src.startTime + span).toFixed(3)),
      };
      createClip(copy);
      setSelectedClipId(copy.id);
    },
    [project, createClip]
  );

  const handleSplitClipAtPlayhead = useCallback(
    (clipId: string) => {
      if (!project) return;
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return;
      const relTime = currentTime - clip.startTime;
      if (relTime <= 0.1 || relTime >= clip.duration - 0.1) {
        showToast('Move the playhead inside the clip to split it.');
        return;
      }

      const ratio = relTime / clip.duration;
      const splitPeakIdx = Math.max(1, Math.min(clip.peaks.length - 1, Math.round(clip.peaks.length * ratio)));
      const leftPeaks = clip.peaks.slice(0, splitPeakIdx);
      const rightPeaks = clip.peaks.slice(splitPeakIdx);

      updateClip(clip.id, {
        duration: Number(relTime.toFixed(3)),
        loopCount: 1,
        peaks: leftPeaks,
      });

      const rightClip: AudioClip = {
        ...clip,
        id: `clip-${Date.now().toString(36)}-split`,
        name: `${clip.name} (2)`,
        startTime: Number(currentTime.toFixed(3)),
        duration: Number((clip.duration - relTime).toFixed(3)),
        offset: Number(((clip.offset || 0) + relTime).toFixed(3)),
        loopCount: 1,
        peaks: rightPeaks.length > 0 ? rightPeaks : clip.peaks,
      };
      createClip(rightClip);
      setSelectedClipId(rightClip.id);
    },
    [project, currentTime, updateClip, createClip, showToast]
  );

  const handleImportAudio = useCallback(
    async (trackId: string, file: File) => {
      if (!project) return;
      try {
        const { buffer, peaks } = await audioEngine.decodeFile(file);
        const wavArray = audioBufferToWav(buffer);
        const wavBlob = new Blob([wavArray], { type: 'audio/wav' });
        const clipId = `clip-${Date.now().toString(36)}`;
        const audioUrl = await uploadAudioBlob(project.id, clipId, wavBlob);
        audioEngine.registerClipBuffer(clipId, audioUrl, buffer);

        const track = project.tracks.find((t) => t.id === trackId);
        const cleanName = file.name.replace(/\.[^/.]+$/, '');
        createClip({
          id: clipId,
          trackId,
          name: cleanName,
          audioUrl,
          startTime: currentTime,
          duration: Number(buffer.duration.toFixed(3)),
          offset: 0,
          sourceDuration: Number(buffer.duration.toFixed(3)),
          gain: 1,
          loopCount: 1,
          peaks,
          color: track?.color,
        });
        showToast(`Imported "${cleanName}"`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to decode imported audio file.');
      }
    },
    [project, currentTime, uploadAudioBlob, createClip, showToast]
  );

  const handleGenerateBeat = useCallback(
    async (style: BeatStyle, bars: number) => {
      if (!project) return;
      let drumsTrack = project.tracks.find((t) => t.instrument === 'drums');
      if (!drumsTrack) {
        const preset = FX_PRESETS.find((p) => p.id === 'analog-drum-bus');
        drumsTrack = {
          id: `trk-${Date.now().toString(36)}`,
          name: 'Drums',
          instrument: 'drums',
          color: TRACK_COLORS.drums,
          volume: 0.85,
          pan: 0,
          muted: false,
          solo: false,
          armed: false,
          fxPresetId: preset?.id || null,
          fxBlend: 0.9,
          fxBypassed: false,
          fxParams: preset ? { ...preset.params } : { ...DEFAULT_FX_PARAMS },
        };
        createTrack(drumsTrack);
      }

      const { wavBlob, duration, peaks } = await generateDrumBeatWav(style, project.bpm, bars);
      const clipId = `clip-beat-${Date.now().toString(36)}`;
      const audioUrl = await uploadAudioBlob(project.id, clipId, wavBlob);
      const ctx = await audioEngine.ensureContext();
      const decoded = await ctx.decodeAudioData(await wavBlob.arrayBuffer());
      audioEngine.registerClipBuffer(clipId, audioUrl, decoded);

      createClip({
        id: clipId,
        trackId: drumsTrack.id,
        name: `${style.replace('-', ' ')} (${bars} bars)`,
        audioUrl,
        startTime: currentTime,
        duration,
        offset: 0,
        sourceDuration: duration,
        gain: 1,
        loopCount: 1,
        peaks,
        color: drumsTrack.color,
      });
    },
    [project, currentTime, createTrack, uploadAudioBlob, createClip]
  );

  const handleExportWav = useCallback(async () => {
    if (!project || project.clips.length === 0) {
      showToast('Add or record audio before exporting WAV.');
      return;
    }
    setIsExporting(true);
    try {
      await audioEngine.preloadClips(project.clips);
      const blob = await exportMasteredWav(
        project.tracks,
        project.clips,
        audioEngine.bufferCache,
        project.mastering
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-mastered.wav`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Mastered 48kHz WAV exported.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'WAV export failed.');
    } finally {
      setIsExporting(false);
    }
  }, [project, showToast]);

  if (!project) {
    return (
      <div className="min-h-screen bg-[#0B0D10] text-white flex items-center justify-center">
        <div className="text-sm text-slate-400">Connecting to cloud studio session...</div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#0B0D10] text-[#F2F4F8] flex flex-col overflow-hidden">
      <TopBar
        projectName={project.name}
        onRenameProject={(name) => updateProjectMeta({ name })}
        activeView={activeView}
        onSelectView={setActiveView}
        collaborators={collaborators}
        connected={connected}
        onOpenCloudHub={() => setShowCloudHub(true)}
        onExportWav={handleExportWav}
        isExporting={isExporting}
      />

      <TransportBar
        currentTime={currentTime}
        bpm={project.bpm}
        timeSignature={project.timeSignature}
        isPlaying={isPlaying}
        isRecording={isRecording}
        loopEnabled={loopEnabled}
        metronomeEnabled={metronomeEnabled}
        snapEnabled={snapEnabled}
        monitorEnabled={monitorEnabled}
        inputLevel={inputLevel}
        latencyProfile={latencyProfile}
        onPlayPause={handlePlayPause}
        onStop={handleStop}
        onRewind={handleRewind}
        onToggleRecord={handleToggleRecord}
        onToggleLoop={() => setLoopEnabled((v) => !v)}
        onToggleMetronome={() => setMetronomeEnabled((v) => !v)}
        onToggleSnap={() => setSnapEnabled((v) => !v)}
        onToggleMonitor={handleToggleMonitor}
        onChangeBpm={(bpm) => updateProjectMeta({ bpm })}
        onChangeTimeSig={(timeSignature) => updateProjectMeta({ timeSignature })}
        onOpenLatencyModal={() => setShowLatencyModal(true)}
        onOpenBeatModal={() => setShowBeatModal(true)}
      />

      {isSeedingDemo && (
        <div className="px-4 py-1.5 bg-[#151922] border-b border-[#222834] text-xs text-slate-300">
          Synthesizing starter multi-track guitar, bass, and drum stems...
        </div>
      )}

      {activeView === 'arrange' && (
        <TimelineView
          tracks={project.tracks}
          clips={project.clips}
          comments={project.comments}
          collaborators={collaborators}
          bpm={project.bpm}
          timeSignature={project.timeSignature}
          currentTime={currentTime}
          snapEnabled={snapEnabled}
          loopEnabled={loopEnabled}
          loopStart={loopStart}
          loopEnd={loopEnd}
          isRecording={isRecording}
          recordingTrackId={recordingTrackId}
          recordingStartTime={recordingStartTime}
          recordingPeaks={recordingPeaks}
          recordingDuration={recordingDuration}
          selectedTrackId={selectedTrackId}
          selectedClipId={selectedClipId}
          latencyProfile={latencyProfile}
          onSelectTrack={(id) => {
            setSelectedTrackId(id);
            updatePresence({ activeTrackId: id });
          }}
          onSelectClip={setSelectedClipId}
          onSeek={handleSeek}
          onUpdateLoopRange={(s, e) => {
            setLoopStart(s);
            setLoopEnd(e);
          }}
          onOpenFxForTrack={(id) => {
            setSelectedTrackId(id);
            setActiveView('fx');
          }}
          onAddTrack={handleAddTrack}
          onUpdateTrack={updateTrack}
          onDeleteTrack={deleteTrack}
          onUpdateClip={updateClip}
          onDuplicateClip={handleDuplicateClip}
          onSplitClipAtPlayhead={handleSplitClipAtPlayhead}
          onDeleteClip={deleteClip}
          onImportAudioToTrack={handleImportAudio}
          onAddComment={createComment}
          onDeleteComment={deleteComment}
          onOpenLatencyModal={() => setShowLatencyModal(true)}
        />
      )}

      {activeView === 'mixer' && (
        <MixerConsole
          tracks={project.tracks}
          mastering={project.mastering}
          onUpdateTrack={updateTrack}
          onUpdateMastering={(patch) =>
            updateProjectMeta({ mastering: { ...project.mastering, ...patch } })
          }
          onOpenFxForTrack={(id) => {
            setSelectedTrackId(id);
            setActiveView('fx');
          }}
        />
      )}

      {activeView === 'fx' && (
        <FxStudioPanel
          tracks={project.tracks}
          selectedTrackId={selectedTrackId}
          onSelectTrack={setSelectedTrackId}
          onUpdateTrack={updateTrack}
        />
      )}

      {activeView === 'master' && (
        <MasteringView
          tracks={project.tracks}
          clips={project.clips}
          mastering={project.mastering}
          onUpdateMastering={(patch) =>
            updateProjectMeta({ mastering: { ...project.mastering, ...patch } })
          }
          onExportWav={handleExportWav}
          isExporting={isExporting}
        />
      )}

      <LatencyModal
        open={showLatencyModal}
        profile={latencyProfile}
        inputGain={inputGain}
        onChangeInputGain={(g) => {
          setInputGain(g);
          audioEngine.setInputGain(g);
        }}
        onUpdateProfile={handleUpdateLatencyProfile}
        onClose={() => setShowLatencyModal(false)}
      />

      <CloudHubModal
        open={showCloudHub}
        currentProjectId={project.id}
        identity={identity}
        collaborators={collaborators}
        onUpdateName={updateIdentityName}
        onSwitchProject={handleSwitchProject}
        onClose={() => setShowCloudHub(false)}
      />

      <BeatGeneratorModal
        open={showBeatModal}
        bpm={project.bpm}
        onGenerateBeat={handleGenerateBeat}
        onClose={() => setShowBeatModal(false)}
      />

      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#181C24] border border-[#343E52] text-xs font-medium text-white shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
