import React, { useState } from 'react';
import { Cloud, Download, Share2, Check } from 'lucide-react';
import type { Collaborator, WorkspaceView } from '../types/studio';

interface TopBarProps {
  projectName: string;
  onRenameProject: (name: string) => void;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  collaborators: Collaborator[];
  connected: boolean;
  onOpenCloudHub: () => void;
  onExportWav: () => void;
  isExporting: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  onRenameProject,
  activeView,
  onSelectView,
  collaborators,
  connected,
  onOpenCloudHub,
  onExportWav,
  isExporting,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const [copiedLink, setCopiedLink] = useState(false);

  const commitName = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) {
      onRenameProject(trimmed);
    } else {
      setDraftName(projectName);
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      onOpenCloudHub();
    }
  };

  const views: Array<{ id: WorkspaceView; label: string }> = [
    { id: 'arrange', label: 'Arrange' },
    { id: 'mixer', label: 'Mixer' },
    { id: 'fx', label: 'FX Rack' },
    { id: 'master', label: 'Master' },
  ];

  return (
    <header className="h-14 px-5 bg-[#0B0D10] border-b border-[#222834] flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Brand Wordmark + Project Title */}
      <div className="flex items-center gap-4 min-w-0">
        <button
          type="button"
          onClick={onOpenCloudHub}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-rose-400 transition-colors cursor-pointer"
        >
          PulseStage
        </button>

        <span className="h-4 w-px bg-[#262C38] hidden sm:block shrink-0" />

        {editingName ? (
          <input
            type="text"
            value={draftName}
            autoFocus
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') {
                setDraftName(projectName);
                setEditingName(false);
              }
            }}
            className="bg-[#161A22] border border-[#343C4E] rounded px-2.5 py-1 text-sm text-white focus:outline-none focus:border-rose-500 w-56"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftName(projectName);
              setEditingName(true);
            }}
            title="Click to rename session"
            className="hidden sm:block text-sm font-medium text-slate-300 hover:text-white truncate max-w-[220px] cursor-pointer text-left"
          >
            {projectName}
          </button>
        )}
      </div>

      {/* Zone 2: Primary Navigation */}
      <nav className="flex items-center gap-5 overflow-x-auto">
        {views.map((v) => {
          const active = activeView === v.id;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelectView(v.id)}
              className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'text-white border-rose-500'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {v.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenCloudHub}
          className="py-1.5 text-sm font-medium text-slate-400 hover:text-white border-b-2 border-transparent whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
        >
          <Cloud className="w-4 h-4" />
          <span>Cloud Hub</span>
        </button>
      </nav>

      {/* Zone 3: Collaboration & Export Action */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenCloudHub}
          className="hidden md:flex items-center gap-2 text-xs text-slate-400 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Live studio room collaborators (no login required)"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              connected ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
          />
          <span className="tabular-nums">
            {collaborators.length} {collaborators.length === 1 ? 'online' : 'online'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleCopyInvite}
          className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161A22] border border-[#2A3140] hover:border-[#3D465A] rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
          <span>{copiedLink ? 'Link Copied' : 'Invite'}</span>
        </button>

        <button
          type="button"
          onClick={onExportWav}
          disabled={isExporting}
          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-50 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{isExporting ? 'Rendering...' : 'Export WAV'}</span>
        </button>
      </div>
    </header>
  );
};
