import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle2, Mic, Sliders, X } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import type { LatencyProfile } from '../types/studio';

interface LatencyModalProps {
  open: boolean;
  profile: LatencyProfile;
  inputGain: number;
  onChangeInputGain: (gain: number) => void;
  onUpdateProfile: (patch: Partial<LatencyProfile>) => void;
  onClose: () => void;
}

export const LatencyModal: React.FC<LatencyModalProps> = ({
  open,
  profile,
  inputGain,
  onChangeInputGain,
  onUpdateProfile,
  onClose,
}) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [testing, setTesting] = useState(false);
  const [inputLevel, setInputLevel] = useState(0);
  const [testResult, setTestResult] = useState<{
    roundtripMs: number;
    detected: boolean;
    waveformPreview: number[];
  } | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const setup = async () => {
      try {
        const list = await audioEngine.initAudioInput(
          profile.selectedDeviceId,
          profile.rawInputMode
        );
        if (!active) return;
        setDevices(list);
        const hw = audioEngine.getHardwareLatencyMs();
        onUpdateProfile({ hardwareBaseMs: hw.baseMs, hardwareOutputMs: hw.outputMs });
        setPermissionError(null);
      } catch (err) {
        if (!active) return;
        setPermissionError(
          err instanceof Error
            ? err.message
            : 'Microphone / audio interface permission is required for live input & calibration.'
        );
      }
    };
    void setup();

    const meterId = window.setInterval(() => {
      setInputLevel(audioEngine.getInputMeterLevel());
    }, 50);

    return () => {
      active = false;
      window.clearInterval(meterId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, profile.selectedDeviceId, profile.rawInputMode]);

  if (!open) return null;

  const handleRunTest = async () => {
    setTesting(true);
    setPermissionError(null);
    try {
      const res = await audioEngine.runAcousticLatencyTest(
        profile.selectedDeviceId,
        profile.rawInputMode
      );
      setTestResult({
        roundtripMs: res.roundtripMs,
        detected: res.detected,
        waveformPreview: res.waveformPreview,
      });
      const extraOffset = Math.max(
        0,
        Number((res.roundtripMs - (res.baseMs + res.outputMs)).toFixed(1))
      );
      onUpdateProfile({
        hardwareBaseMs: res.baseMs,
        hardwareOutputMs: res.outputMs,
        calibratedOffsetMs: extraOffset,
        lastTestedAt: Date.now(),
      });
    } catch (err) {
      setPermissionError(
        err instanceof Error ? err.message : 'Unable to run acoustic calibration test.'
      );
    } finally {
      setTesting(false);
    }
  };

  const totalCompensation = (
    profile.hardwareBaseMs +
    profile.hardwareOutputMs +
    profile.calibratedOffsetMs
  ).toFixed(1);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#12151C] border border-[#283042] rounded-xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#222834] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Low-Latency Audio I/O &amp; Sync Calibration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {permissionError && (
            <div className="p-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
              {permissionError}
            </div>
          )}

          {/* Input Device + Raw Mode */}
          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-slate-400" />
                <span>Audio Interface / Microphone Input</span>
              </span>
              <select
                value={profile.selectedDeviceId}
                onChange={(e) => onUpdateProfile({ selectedDeviceId: e.target.value })}
                className="w-full bg-[#0B0D10] border border-[#283042] rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
              >
                <option value="default">System Default Input</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Audio Input ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center justify-between bg-[#0B0D10] border border-[#222834] rounded-md p-3">
              <div>
                <div className="text-xs font-medium text-white">
                  Direct Raw Capture (Bypass Browser DSP)
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Disables echo cancellation &amp; AGC to eliminate 40–100 ms buffer delay for guitar &amp; vocals.
                </div>
              </div>
              <input
                type="checkbox"
                checked={profile.rawInputMode}
                onChange={(e) => onUpdateProfile({ rawInputMode: e.target.checked })}
                className="w-4 h-4 accent-emerald-500 cursor-pointer"
              />
            </div>

            {/* Input Gain & Live Meter */}
            <div className="bg-[#0B0D10] border border-[#222834] rounded-md p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Input Gain Trim</span>
                <span className="font-mono text-white tabular-nums">
                  {Math.round(inputGain * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.4}
                step={0.05}
                value={inputGain}
                onChange={(e) => onChangeInputGain(Number(e.target.value))}
                className="studio-slider w-full"
              />
              <div className="h-2 bg-[#161A22] rounded overflow-hidden">
                <div
                  className="h-full transition-all duration-75"
                  style={{
                    width: `${Math.min(100, Math.round(inputLevel * 100))}%`,
                    backgroundColor: inputLevel > 0.88 ? '#EF4444' : '#10B981',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Acoustic Roundtrip Ping Test */}
          <div className="bg-[#0B0D10] border border-[#222834] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-white">
                  Acoustic / Loopback Latency Test
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Plays a short calibration click and measures exact roundtrip sync offset.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunTest}
                disabled={testing}
                className="px-3.5 py-2 rounded-md bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {testing ? 'Listening...' : 'Perform Test'}
              </button>
            </div>

            {testResult && (
              <div className="pt-2 border-t border-[#1D2330] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {testResult.detected
                        ? 'Acoustic impulse locked'
                        : 'Hardware driver latency measured'}
                    </span>
                  </span>
                  <span className="font-mono text-white font-semibold tabular-nums">
                    {testResult.roundtripMs} ms roundtrip
                  </span>
                </div>
                <div className="h-10 bg-[#12151C] rounded flex items-center gap-0.5 px-2">
                  {testResult.waveformPreview.map((v, idx) => (
                    <div
                      key={idx}
                      className="flex-1 bg-emerald-400 rounded-sm"
                      style={{ height: `${Math.max(8, Math.round(v * 100))}%` }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Manual Fine Tune & Summary */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-slate-400" />
                <span>Manual Sync Compensation Offset</span>
              </span>
              <span className="font-mono text-emerald-400 font-semibold tabular-nums">
                Total: {totalCompensation} ms
              </span>
            </div>
            <input
              type="range"
              min={-20}
              max={120}
              step={0.5}
              value={profile.calibratedOffsetMs}
              onChange={(e) =>
                onUpdateProfile({
                  calibratedOffsetMs: Number(e.target.value),
                  lastTestedAt: Date.now(),
                })
              }
              className="studio-slider w-full"
            />
            <div className="flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
              <span>HW Base: {profile.hardwareBaseMs} ms</span>
              <span>HW Output: {profile.hardwareOutputMs} ms</span>
              <span>Custom Offset: {profile.calibratedOffsetMs} ms</span>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#0E1117] border-t border-[#222834] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-white text-[#0B0D10] text-xs font-semibold hover:bg-slate-200 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
