import React, { useState } from 'react';
import { Drum, X } from 'lucide-react';
import type { BeatStyle } from '../audio/DemoGenerator';

interface BeatGeneratorModalProps {
  open: boolean;
  bpm: number;
  onGenerateBeat: (style: BeatStyle, bars: number) => Promise<void>;
  onClose: () => void;
}

const BEAT_STYLES: Array<{ id: BeatStyle; name: string; desc: string }> = [
  { id: 'indie-rock', name: 'Indie Rock Pocket', desc: 'Driving kick/snare & crisp 8th hi-hats' },
  { id: 'lofi-boom', name: 'Lo-Fi Boom Bap', desc: 'Laid-back dusty snare & warm sub thump' },
  { id: 'pop-funk', name: 'Pop Funk 16ths', desc: 'Tight four-on-the-floor kick & busy 16th hats' },
  { id: 'trap-808', name: 'Trap 808 Groove', desc: 'Deep sustained 808 kick & rapid hat rolls' },
];

export const BeatGeneratorModal: React.FC<BeatGeneratorModalProps> = ({
  open,
  bpm,
  onGenerateBeat,
  onClose,
}) => {
  const [style, setStyle] = useState<BeatStyle>('indie-rock');
  const [bars, setBars] = useState(4);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleCreate = async () => {
    setBusy(true);
    try {
      await onGenerateBeat(style, bars);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#12151C] border border-[#283042] rounded-xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#222834] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Drum className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Add Backing Drum Groove
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 gap-2">
            {BEAT_STYLES.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setStyle(b.id)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  style === b.id
                    ? 'bg-[#1A202C] border-amber-500'
                    : 'bg-[#0B0D10] border-[#222834] hover:border-[#364054]'
                }`}
              >
                <div className="text-xs font-semibold text-white">{b.name}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{b.desc}</div>
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between bg-[#0B0D10] border border-[#222834] rounded-md p-3">
            <span className="text-xs text-slate-300">
              Length at <span className="font-mono text-white">{bpm} BPM</span>
            </span>
            <div className="flex items-center gap-1.5">
              {[2, 4, 8].map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBars(b)}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer ${
                    bars === b
                      ? 'bg-amber-500 text-black font-semibold'
                      : 'bg-[#161A22] text-slate-300 hover:text-white'
                  }`}
                >
                  {b} Bars
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#0E1117] border-t border-[#222834] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleCreate}
            className="px-4 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black text-xs font-semibold cursor-pointer"
          >
            {busy ? 'Synthesizing...' : 'Add Beat to Timeline'}
          </button>
        </div>
      </div>
    </div>
  );
};
