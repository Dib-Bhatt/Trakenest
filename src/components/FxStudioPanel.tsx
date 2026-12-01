import React, { useMemo, useState } from 'react';
import { Power, Save, Search, Sliders, Sparkles } from 'lucide-react';
import { FX_PRESETS } from '../audio/fxPresets';
import type { DriveType, FxParams, FxPreset, ReverbType, Track } from '../types/studio';

interface FxStudioPanelProps {
  tracks: Track[];
  selectedTrackId: string | null;
  onSelectTrack: (trackId: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
}

const CUSTOM_PRESETS_KEY = 'pulsestage_custom_fx_presets';

function loadCustomPresets(): FxPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as FxPreset[];
  } catch {
    return [];
  }
}

export const FxStudioPanel: React.FC<FxStudioPanelProps> = ({
  tracks,
  selectedTrackId,
  onSelectTrack,
  onUpdateTrack,
}) => {
  const activeTrack = tracks.find((t) => t.id === selectedTrackId) || tracks[0];
  const [customPresets, setCustomPresets] = useState<FxPreset[]>(loadCustomPresets);
  const [category, setCategory] = useState<string>('All');
  const [instrumentFilter, setInstrumentFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [customName, setCustomName] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);

  const allPresets = useMemo(() => [...customPresets, ...FX_PRESETS], [customPresets]);

  const filteredPresets = useMemo(() => {
    return allPresets.filter((p) => {
      if (instrumentFilter !== 'all' && p.instrument !== instrumentFilter && p.instrument !== 'all') {
        return false;
      }
      if (category !== 'All' && p.category !== category) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.genre.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allPresets, category, instrumentFilter, search]);

  if (!activeTrack) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
        Add a track first to configure FX.
      </div>
    );
  }

  const updateParam = <K extends keyof FxParams>(key: K, value: FxParams[K]) => {
    onUpdateTrack(activeTrack.id, {
      fxBypassed: false,
      fxParams: {
        ...activeTrack.fxParams,
        [key]: value,
      },
    });
  };

  const applyPreset = (preset: FxPreset) => {
    onUpdateTrack(activeTrack.id, {
      fxPresetId: preset.id,
      fxBypassed: false,
      fxParams: { ...preset.params },
    });
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const name = customName.trim();
    if (!name) return;
    const newPreset: FxPreset = {
      id: `custom-${Date.now().toString(36)}`,
      name,
      instrument: activeTrack.instrument === 'synth' ? 'all' : activeTrack.instrument,
      genre: 'Custom Chain',
      category: 'Custom',
      description: `Saved from ${activeTrack.name}`,
      accentColor: activeTrack.color,
      params: { ...activeTrack.fxParams },
    };
    const next = [newPreset, ...customPresets];
    setCustomPresets(next);
    localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
    onUpdateTrack(activeTrack.id, { fxPresetId: newPreset.id });
    setCustomName('');
    setShowSaveForm(false);
  };

  const activePreset = allPresets.find((p) => p.id === activeTrack.fxPresetId);

  const categories = [
    'All',
    'Recommended',
    'Rock & Metal',
    'Indie & Shoegaze',
    'Pop & R&B',
    'Acoustic & Blues',
    'Custom',
  ];

  return (
    <div className="flex-1 bg-[#0B0D10] flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left: Genre FX Preset Browser */}
      <div className="flex-1 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-[#222834]">
        {/* Track Selector & Search Header */}
        <div className="p-4 bg-[#11141B] border-b border-[#222834] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto">
              {tracks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTrack(t.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                    t.id === activeTrack.id
                      ? 'bg-[#1D2330] border-slate-400 text-white'
                      : 'bg-[#0B0D10] border-[#252C3A] text-slate-400 hover:text-white'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: t.color }}
                  />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search guitar, vocal, fuzz..."
                className="bg-[#0B0D10] border border-[#252C3A] rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500 w-56"
              />
            </div>
          </div>

          {/* Instrument + Genre Category Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-[#0B0D10] p-1 rounded-md border border-[#222834]">
              {(
                [
                  { id: 'all', label: 'All Instruments' },
                  { id: 'guitar', label: 'Guitar' },
                  { id: 'voice', label: 'Voice / Vocal' },
                  { id: 'bass', label: 'Bass' },
                  { id: 'drums', label: 'Drums' },
                ] as const
              ).map((inst) => (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => setInstrumentFilter(inst.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    instrumentFilter === inst.id
                      ? 'bg-[#222834] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {inst.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    category === cat
                      ? 'bg-rose-600 text-white'
                      : 'bg-[#161A22] text-slate-400 hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Preset Cards Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredPresets.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-sm text-slate-400">
              <p>No presets match your filter.</p>
              <button
                type="button"
                onClick={() => {
                  setCategory('All');
                  setInstrumentFilter('all');
                  setSearch('');
                }}
                className="mt-2 text-xs text-rose-400 underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredPresets.map((preset) => {
                const isActive = activeTrack.fxPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`group text-left rounded-lg overflow-hidden border transition-all cursor-pointer bg-[#12151C] ${
                      isActive
                        ? 'border-white ring-1 ring-white/50'
                        : 'border-[#232936] hover:border-[#3D465A]'
                    }`}
                  >
                    <div className="relative h-28 w-full overflow-hidden bg-[#181C24]">
                      {preset.image ? (
                        <img
                          src={preset.image}
                          alt={preset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div
                          className="w-full h-full relative flex items-center justify-center"
                          style={{
                            background: `radial-gradient(circle at 30% 25%, ${preset.accentColor}55, #11141B 75%)`,
                          }}
                        >
                          <svg
                            viewBox="0 0 120 48"
                            className="w-24 h-10 opacity-45"
                            fill="none"
                          >
                            <path
                              d="M2 24 C18 6, 30 42, 46 24 C62 6, 74 42, 90 24 C102 10, 112 34, 118 24"
                              stroke="white"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                            />
                          </svg>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                      <div className="absolute bottom-2 left-2.5 right-2.5">
                        <div className="text-xs font-semibold text-white truncate">
                          {preset.name}
                        </div>
                        <div className="text-[11px] text-slate-300 truncate">
                          {preset.instrument.toUpperCase()} · {preset.genre}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Blend & Active Preset Bar (inspired by video's Blend bar) */}
        <div className="px-4 py-3 bg-[#11141B] border-t border-[#222834] flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: activePreset?.accentColor || activeTrack.color }}
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {activePreset ? activePreset.name : 'Custom Tone Chain'}
              </div>
              <div className="text-[11px] text-slate-400 truncate max-w-xs">
                {activePreset?.description || 'Modified DSP parameters'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2.5 text-xs text-slate-300">
              <span>Blend</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={activeTrack.fxBlend}
                onChange={(e) =>
                  onUpdateTrack(activeTrack.id, { fxBlend: Number(e.target.value) })
                }
                className="studio-slider w-32"
              />
              <span className="font-mono text-white w-9 text-right tabular-nums">
                {Math.round(activeTrack.fxBlend * 100)}%
              </span>
            </label>

            <button
              type="button"
              onClick={() =>
                onUpdateTrack(activeTrack.id, { fxBypassed: !activeTrack.fxBypassed })
              }
              className={`px-3 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                activeTrack.fxBypassed
                  ? 'bg-[#0B0D10] border-[#2A3140] text-slate-400'
                  : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{activeTrack.fxBypassed ? 'Bypassed' : 'Active'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right: Live DSP Pedal & Vocal Rack Modules */}
      <div className="w-full lg:w-[400px] xl:w-[440px] bg-[#101319] flex flex-col min-h-0 overflow-y-auto p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-rose-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              Signal Rack · {activeTrack.name}
            </h3>
          </div>

          <button
            type="button"
            onClick={() => setShowSaveForm((s) => !s)}
            className="px-2.5 py-1 rounded bg-[#1A1F2A] border border-[#2C3444] hover:border-slate-400 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Preset</span>
          </button>
        </div>

        {showSaveForm && (
          <form onSubmit={handleSaveCustomPreset} className="flex gap-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Custom preset name..."
              className="flex-1 bg-[#0B0D10] border border-[#2D3546] rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <button
              type="submit"
              className="px-3 py-1.5 bg-rose-600 text-white text-xs font-medium rounded cursor-pointer"
            >
              Save
            </button>
          </form>
        )}

        {/* Module 1: Amp / Drive & Cabinet */}
        <div className="bg-[#151922] border border-[#232936] rounded-lg p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Preamp &amp; Saturation</span>
            <select
              value={activeTrack.fxParams.driveType}
              onChange={(e) => updateParam('driveType', e.target.value as DriveType)}
              className="bg-[#0B0D10] border border-[#2A3140] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="clean">Clean Preamp</option>
              <option value="warm-tube">Warm Tube</option>
              <option value="tape-sat">Analog Tape Sat</option>
              <option value="overdrive">Crunch Overdrive</option>
              <option value="70s-fuzz">70s Silicon Fuzz</option>
              <option value="90s-metal">90s High-Gain Stack</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Drive</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {Math.round(activeTrack.fxParams.driveAmount * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={activeTrack.fxParams.driveAmount}
                onChange={(e) => updateParam('driveAmount', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Cab Tone</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {(activeTrack.fxParams.cabHz / 1000).toFixed(1)}kHz
                </span>
              </div>
              <input
                type="range"
                min={1800}
                max={20000}
                step={100}
                value={activeTrack.fxParams.cabHz}
                onChange={(e) => updateParam('cabHz', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>
          </div>
        </div>

        {/* Module 2: Dynamics & Filter */}
        <div className="bg-[#151922] border border-[#232936] rounded-lg p-3.5 space-y-3">
          <span className="text-xs font-semibold text-white block">Dynamics &amp; High-Pass</span>
          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">HPF</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.highpassHz}Hz
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={450}
                step={5}
                value={activeTrack.fxParams.highpassHz}
                onChange={(e) => updateParam('highpassHz', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Comp Thresh</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.compThresholdDb}dB
                </span>
              </div>
              <input
                type="range"
                min={-45}
                max={0}
                step={1}
                value={activeTrack.fxParams.compThresholdDb}
                onChange={(e) => updateParam('compThresholdDb', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Ratio</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.compRatio}:1
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={0.5}
                value={activeTrack.fxParams.compRatio}
                onChange={(e) => updateParam('compRatio', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>
          </div>
        </div>

        {/* Module 3: 3-Band EQ */}
        <div className="bg-[#151922] border border-[#232936] rounded-lg p-3.5 space-y-3">
          <span className="text-xs font-semibold text-white block">3-Band Sculpting EQ</span>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Low Shelf</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.eqLowDb >= 0 ? '+' : ''}
                  {activeTrack.fxParams.eqLowDb.toFixed(1)}dB
                </span>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={activeTrack.fxParams.eqLowDb}
                onChange={(e) => updateParam('eqLowDb', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">High Shelf</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.eqHighDb >= 0 ? '+' : ''}
                  {activeTrack.fxParams.eqHighDb.toFixed(1)}dB
                </span>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={activeTrack.fxParams.eqHighDb}
                onChange={(e) => updateParam('eqHighDb', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Mid Gain</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.eqMidDb >= 0 ? '+' : ''}
                  {activeTrack.fxParams.eqMidDb.toFixed(1)}dB
                </span>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={activeTrack.fxParams.eqMidDb}
                onChange={(e) => updateParam('eqMidDb', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Mid Freq</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.eqMidFreq}Hz
                </span>
              </div>
              <input
                type="range"
                min={250}
                max={4500}
                step={25}
                value={activeTrack.fxParams.eqMidFreq}
                onChange={(e) => updateParam('eqMidFreq', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>
          </div>
        </div>

        {/* Module 4: Modulation, Delay & Reverb */}
        <div className="bg-[#151922] border border-[#232936] rounded-lg p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              <span>Modulation, Delay &amp; Space</span>
            </span>
            <select
              value={activeTrack.fxParams.reverbType}
              onChange={(e) => updateParam('reverbType', e.target.value as ReverbType)}
              className="bg-[#0B0D10] border border-[#2A3140] rounded px-2 py-1 text-xs text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="room">Studio Room</option>
              <option value="spring">Spring Tank</option>
              <option value="plate">Vintage Plate</option>
              <option value="hall">Concert Hall</option>
              <option value="shimmer">Shimmer Wash</option>
              <option value="arena">Arena</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Chorus Mix</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {Math.round(activeTrack.fxParams.chorusMix * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={activeTrack.fxParams.chorusMix}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateTrack(activeTrack.id, {
                    fxBypassed: false,
                    fxParams: {
                      ...activeTrack.fxParams,
                      chorusMix: val,
                      chorusDepth: val > 0 && activeTrack.fxParams.chorusDepth === 0 ? 0.5 : activeTrack.fxParams.chorusDepth,
                    },
                  });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Reverb Mix</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {Math.round(activeTrack.fxParams.reverbMix * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={activeTrack.fxParams.reverbMix}
                onChange={(e) => updateParam('reverbMix', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Delay Time</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {activeTrack.fxParams.delayTimeMs}ms
                </span>
              </div>
              <input
                type="range"
                min={40}
                max={800}
                step={5}
                value={activeTrack.fxParams.delayTimeMs}
                onChange={(e) => updateParam('delayTimeMs', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">Delay Mix</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {Math.round(activeTrack.fxParams.delayMix * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={activeTrack.fxParams.delayMix}
                onChange={(e) => updateParam('delayMix', Number(e.target.value))}
                className="studio-slider w-full"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
