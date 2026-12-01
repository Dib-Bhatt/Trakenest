import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { generateStarterStemWav } from '../audio/DemoGenerator';
import type {
  AudioClip,
  Collaborator,
  MasteringSettings,
  StudioProject,
  TimelineComment,
  Track,
} from '../types/studio';

const GUEST_COLORS = ['#10B981', '#F59E0B', '#3B82F6', '#EC4899', '#8B5CF6', '#06B6D4'];

function getOrCreateLocalIdentity(): { id: string; name: string; color: string } {
  const stored = localStorage.getItem('pulsestage_identity');
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as { id: string; name: string; color: string };
      if (parsed.id && parsed.name && parsed.color) return parsed;
    } catch {
      // ignore
    }
  }
  const num = Math.floor(10 + Math.random() * 89);
  const identity = {
    id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: `Producer ${num}`,
    color: GUEST_COLORS[num % GUEST_COLORS.length],
  };
  localStorage.setItem('pulsestage_identity', JSON.stringify(identity));
  return identity;
}

export function useCollabProject(projectId: string) {
  const [identity, setIdentity] = useState(getOrCreateLocalIdentity);
  const [project, setProject] = useState<StudioProject | null>(null);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const [connected, setConnected] = useState(false);
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingQueueRef = useRef<Array<{ type: string; payload: unknown }>>([]);
  const seededProjectsRef = useRef<Set<string>>(new Set());

  const sendEvent = useCallback((type: string, payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    } else {
      pendingQueueRef.current.push({ type, payload });
    }
  }, []);

  const uploadAudioBlob = useCallback(
    async (projId: string, clipId: string, blob: Blob): Promise<string> => {
      const res = await fetch(`/api/projects/${projId}/audio/${clipId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: blob,
      });
      if (!res.ok) throw new Error('Failed to upload audio clip');
      const data = (await res.json()) as { audioUrl: string };
      return data.audioUrl;
    },
    []
  );

  // Seed starter audio stems automatically if this is a brand-new demo project with 0 clips
  const seedDemoStemsIfNeeded = useCallback(
    async (proj: StudioProject) => {
      if (
        !proj.id.startsWith('demo-') &&
        !proj.name.toLowerCase().includes('(demo session)')
      ) {
        return;
      }
      if (proj.clips.length > 0 || seededProjectsRef.current.has(proj.id)) {
        return;
      }
      seededProjectsRef.current.add(proj.id);
      setIsSeedingDemo(true);
      try {
        const stemRoles: Array<{
          trackId: string;
          role: 'acoustic-guitar' | 'bass' | 'lead-guitar' | 'drums';
          clipName: string;
          startTime: number;
        }> = [
          {
            trackId: 'trk-guitar-1',
            role: 'acoustic-guitar',
            clipName: 'Acoustic Chord Arp',
            startTime: 0,
          },
          {
            trackId: 'trk-bass-1',
            role: 'bass',
            clipName: 'Warm Finger Bass',
            startTime: 0,
          },
          {
            trackId: 'trk-guitar-2',
            role: 'lead-guitar',
            clipName: 'Ambient Lead Riff',
            startTime: 0,
          },
          {
            trackId: 'trk-drums-1',
            role: 'drums',
            clipName: 'Indie Drum Groove',
            startTime: 0,
          },
        ];

        const createdClips: AudioClip[] = [];
        for (const spec of stemRoles) {
          const track = proj.tracks.find((t) => t.id === spec.trackId);
          if (!track) continue;
          const { wavBlob, duration, peaks } = await generateStarterStemWav(
            spec.role,
            proj.bpm,
            4
          );
          const clipId = `clip-demo-${spec.role}-${proj.id}`;
          const audioUrl = await uploadAudioBlob(proj.id, clipId, wavBlob);
          const clip: AudioClip = {
            id: clipId,
            trackId: track.id,
            name: spec.clipName,
            audioUrl,
            startTime: spec.startTime,
            duration,
            offset: 0,
            sourceDuration: duration,
            gain: 1,
            loopCount: 2,
            peaks,
            color: track.color,
          };
          createdClips.push(clip);
        }

        if (createdClips.length > 0) {
          setProject((prev) => {
            if (!prev || prev.id !== proj.id) return prev;
            const existingIds = new Set(prev.clips.map((c) => c.id));
            const uniqueNew = createdClips.filter((c) => !existingIds.has(c.id));
            return { ...prev, clips: [...prev.clips, ...uniqueNew] };
          });
          for (const clip of createdClips) {
            sendEvent('clip:create', { clip });
          }
          void audioEngine.preloadClips(createdClips);
        }
      } catch (err) {
        console.error('Failed to seed starter stems:', err);
      } finally {
        setIsSeedingDemo(false);
      }
    },
    [sendEvent, uploadAudioBlob]
  );

  useEffect(() => {
    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${proto}://${window.location.host}/ws?projectId=${encodeURIComponent(
        projectId
      )}&userId=${encodeURIComponent(identity.id)}&name=${encodeURIComponent(
        identity.name
      )}&color=${encodeURIComponent(identity.color)}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnected(true);
        while (pendingQueueRef.current.length > 0) {
          const item = pendingQueueRef.current.shift();
          if (item) ws.send(JSON.stringify(item));
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            project?: StudioProject;
            collaborators?: Collaborator[];
            payload?: Record<string, unknown>;
          };

          switch (msg.type) {
            case 'session:init': {
              if (msg.project) {
                setProject(msg.project);
                void audioEngine.preloadClips(msg.project.clips);
                void seedDemoStemsIfNeeded(msg.project);
              }
              if (msg.collaborators) {
                setCollaborators(msg.collaborators);
              }
              break;
            }
            case 'presence:update': {
              if (msg.collaborators) {
                setCollaborators(msg.collaborators);
              }
              break;
            }
            case 'project:meta': {
              const d = msg.payload || {};
              setProject((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  ...(typeof d.name === 'string' ? { name: d.name } : {}),
                  ...(typeof d.bpm === 'number' ? { bpm: d.bpm } : {}),
                  ...(d.timeSignature
                    ? { timeSignature: d.timeSignature as '4/4' | '3/4' | '6/8' }
                    : {}),
                  ...(d.mastering
                    ? { mastering: { ...prev.mastering, ...(d.mastering as Partial<MasteringSettings>) } }
                    : {}),
                };
              });
              break;
            }
            case 'track:create': {
              const track = msg.payload?.track as Track | undefined;
              if (!track) break;
              setProject((prev) => {
                if (!prev || prev.tracks.some((t) => t.id === track.id)) return prev;
                return { ...prev, tracks: [...prev.tracks, track] };
              });
              break;
            }
            case 'track:update': {
              const trackId = msg.payload?.trackId as string;
              const patch = msg.payload?.patch as Partial<Track> | undefined;
              if (!trackId || !patch) break;
              setProject((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
                };
              });
              break;
            }
            case 'track:delete': {
              const trackId = msg.payload?.trackId as string;
              setProject((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  tracks: prev.tracks.filter((t) => t.id !== trackId),
                  clips: prev.clips.filter((c) => c.trackId !== trackId),
                };
              });
              break;
            }
            case 'clip:create': {
              const clip = msg.payload?.clip as AudioClip | undefined;
              if (!clip) break;
              setProject((prev) => {
                if (!prev || prev.clips.some((c) => c.id === clip.id)) return prev;
                return { ...prev, clips: [...prev.clips, clip] };
              });
              void audioEngine.preloadClips([clip]);
              break;
            }
            case 'clip:update': {
              const clipId = msg.payload?.clipId as string;
              const patch = msg.payload?.patch as Partial<AudioClip> | undefined;
              if (!clipId || !patch) break;
              setProject((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
                };
              });
              break;
            }
            case 'clip:delete': {
              const clipId = msg.payload?.clipId as string;
              setProject((prev) => {
                if (!prev) return prev;
                return { ...prev, clips: prev.clips.filter((c) => c.id !== clipId) };
              });
              break;
            }
            case 'comment:create': {
              const comment = msg.payload?.comment as TimelineComment | undefined;
              if (!comment) break;
              setProject((prev) => {
                if (!prev || prev.comments.some((c) => c.id === comment.id)) return prev;
                return { ...prev, comments: [...prev.comments, comment] };
              });
              break;
            }
            case 'comment:delete': {
              const commentId = msg.payload?.commentId as string;
              setProject((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  comments: prev.comments.filter((c) => c.id !== commentId),
                };
              });
              break;
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!cancelled) {
          reconnectTimerRef.current = window.setTimeout(connect, 1500);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [projectId, identity.id, identity.name, identity.color, seedDemoStemsIfNeeded]);

  // Optimistic mutation helpers
  const updateProjectMeta = useCallback(
    (patch: Partial<Pick<StudioProject, 'name' | 'bpm' | 'timeSignature' | 'mastering'>>) => {
      setProject((prev) => (prev ? { ...prev, ...patch } : prev));
      sendEvent('project:meta', patch);
    },
    [sendEvent]
  );

  const createTrack = useCallback(
    (track: Track) => {
      setProject((prev) => {
        if (!prev || prev.tracks.some((t) => t.id === track.id)) return prev;
        return { ...prev, tracks: [...prev.tracks, track] };
      });
      sendEvent('track:create', { track });
    },
    [sendEvent]
  );

  const updateTrack = useCallback(
    (trackId: string, patch: Partial<Track>) => {
      setProject((prev) =>
        prev
          ? { ...prev, tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)) }
          : prev
      );
      sendEvent('track:update', { trackId, patch });
    },
    [sendEvent]
  );

  const deleteTrack = useCallback(
    (trackId: string) => {
      setProject((prev) =>
        prev
          ? {
              ...prev,
              tracks: prev.tracks.filter((t) => t.id !== trackId),
              clips: prev.clips.filter((c) => c.trackId !== trackId),
            }
          : prev
      );
      sendEvent('track:delete', { trackId });
    },
    [sendEvent]
  );

  const createClip = useCallback(
    (clip: AudioClip) => {
      setProject((prev) => {
        if (!prev || prev.clips.some((c) => c.id === clip.id)) return prev;
        return { ...prev, clips: [...prev.clips, clip] };
      });
      sendEvent('clip:create', { clip });
    },
    [sendEvent]
  );

  const updateClip = useCallback(
    (clipId: string, patch: Partial<AudioClip>) => {
      setProject((prev) =>
        prev
          ? { ...prev, clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) }
          : prev
      );
      sendEvent('clip:update', { clipId, patch });
    },
    [sendEvent]
  );

  const deleteClip = useCallback(
    (clipId: string) => {
      setProject((prev) =>
        prev ? { ...prev, clips: prev.clips.filter((c) => c.id !== clipId) } : prev
      );
      sendEvent('clip:delete', { clipId });
    },
    [sendEvent]
  );

  const createComment = useCallback(
    (timeSec: number, text: string) => {
      const comment: TimelineComment = {
        id: `cmt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        authorName: identity.name,
        authorColor: identity.color,
        timeSec,
        text,
        createdAt: Date.now(),
      };
      setProject((prev) => (prev ? { ...prev, comments: [...prev.comments, comment] } : prev));
      sendEvent('comment:create', { comment });
    },
    [identity.name, identity.color, sendEvent]
  );

  const deleteComment = useCallback(
    (commentId: string) => {
      setProject((prev) =>
        prev ? { ...prev, comments: prev.comments.filter((c) => c.id !== commentId) } : prev
      );
      sendEvent('comment:delete', { commentId });
    },
    [sendEvent]
  );

  const updateIdentityName = useCallback(
    (newName: string) => {
      const trimmed = newName.trim().slice(0, 32) || 'Studio Guest';
      setIdentity((prev) => {
        const next = { ...prev, name: trimmed };
        localStorage.setItem('pulsestage_identity', JSON.stringify(next));
        return next;
      });
      sendEvent('presence:cursor', { name: trimmed });
    },
    [sendEvent]
  );

  const updatePresence = useCallback(
    (patch: { activeTrackId?: string | null; isRecording?: boolean; cursorTime?: number }) => {
      sendEvent('presence:cursor', patch);
    },
    [sendEvent]
  );

  return {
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
  };
}
