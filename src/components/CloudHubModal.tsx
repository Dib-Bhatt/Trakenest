import React, { useEffect, useState } from 'react';
import { Check, Cloud, Copy, GitFork, Plus, Users, X } from 'lucide-react';
import type { Collaborator, ProjectSummary } from '../types/studio';

interface CloudHubModalProps {
  open: boolean;
  currentProjectId: string;
  identity: { id: string; name: string; color: string };
  collaborators: Collaborator[];
  onUpdateName: (name: string) => void;
  onSwitchProject: (projectId: string) => void;
  onClose: () => void;
}

export const CloudHubModal: React.FC<CloudHubModalProps> = ({
  open,
  currentProjectId,
  identity,
  collaborators,
  onUpdateName,
  onSwitchProject,
  onClose,
}) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [nameDraft, setNameDraft] = useState(identity.name);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadProjects = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/projects');
      if (res.ok) {
        const list = (await res.json()) as ProjectSummary[];
        setProjects(list);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setNameDraft(identity.name);
      void loadProjects();
    }
  }, [open, identity.name]);

  if (!open) return null;

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleCreateProject = async (mode: 'blank' | 'demo' | 'fork', sourceId?: string) => {
    setCreating(true);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          sourceProjectId: sourceId,
        }),
      });
      if (res.ok) {
        const created = (await res.json()) as { id: string };
        onSwitchProject(created.id);
        onClose();
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#12151C] border border-[#283042] rounded-xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-[#222834] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-4 h-4 text-sky-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Cloud Collaboration Hub · No Login Required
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

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Identity & Room Invite */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-[#0B0D10] border border-[#222834] rounded-lg p-3.5 space-y-2">
              <label className="text-xs font-medium text-slate-300 block">
                Your Producer Name (Instant Guest ID)
              </label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdateName(nameDraft);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => onUpdateName(nameDraft)}
                  className="flex-1 bg-[#141821] border border-[#2A3140] rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-rose-500"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded bg-[#222834] hover:bg-[#2C3445] text-xs text-white cursor-pointer"
                >
                  Save
                </button>
              </form>
            </div>

            <div className="bg-[#0B0D10] border border-[#222834] rounded-lg p-3.5 flex flex-col justify-between space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{collaborators.length} Active in Room</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Room Link'}</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-xs text-slate-300">
                {collaborators.map((c) => (
                  <span key={c.id} className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: c.color }}
                    />
                    <span>{c.name}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Create / Remix Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Cloud Studio Sessions
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreateProject('fork', currentProjectId)}
                className="px-3 py-1.5 rounded-md bg-[#1A1F2A] border border-[#2C3444] hover:border-slate-400 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <GitFork className="w-3.5 h-3.5 text-violet-400" />
                <span>Fork Current</span>
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreateProject('demo')}
                className="px-3 py-1.5 rounded-md bg-[#1A1F2A] border border-[#2C3444] hover:border-slate-400 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                <span>New Demo Jam</span>
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreateProject('blank')}
                className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Blank Session</span>
              </button>
            </div>
          </div>

          {/* Cloud Projects List */}
          <div className="border border-[#222834] rounded-lg divide-y divide-[#1D2330] bg-[#0B0D10]">
            {loading ? (
              <div className="p-6 text-center text-xs text-slate-400">Loading cloud sessions...</div>
            ) : projects.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No cloud projects yet.</div>
            ) : (
              projects.map((p) => {
                const isCurrent = p.id === currentProjectId;
                return (
                  <div
                    key={p.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#12161F] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate flex items-center gap-2">
                        <span className="truncate">{p.name}</span>
                        {isCurrent && (
                          <span className="text-[11px] font-mono text-emerald-400">· Current</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                        {p.bpm} BPM · {p.trackCount} tracks · {p.clipCount} clips ·{' '}
                        {p.activeCollaborators} online
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCreateProject('fork', p.id)}
                        className="px-2.5 py-1.5 rounded bg-[#181C24] border border-[#282F3E] hover:border-slate-400 text-xs text-slate-300 cursor-pointer"
                      >
                        Remix
                      </button>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => {
                            onSwitchProject(p.id);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded bg-white text-[#0B0D10] hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                        >
                          Open
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
