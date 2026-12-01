import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';

interface FxParams {
  highpassHz: number;
  gateThresholdDb: number;
  compThresholdDb: number;
  compRatio: number;
  driveType: string;
  driveAmount: number;
  cabHz: number;
  eqLowDb: number;
  eqMidDb: number;
  eqMidFreq: number;
  eqHighDb: number;
  chorusRate: number;
  chorusDepth: number;
  chorusMix: number;
  delayTimeMs: number;
  delayFeedback: number;
  delayMix: number;
  reverbType: string;
  reverbMix: number;
}

interface Track {
  id: string;
  name: string;
  instrument: string;
  color: string;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  armed: boolean;
  fxPresetId: string | null;
  fxBlend: number;
  fxBypassed: boolean;
  fxParams: FxParams;
}

interface AudioClip {
  id: string;
  trackId: string;
  name: string;
  audioUrl: string;
  startTime: number;
  duration: number;
  offset: number;
  sourceDuration: number;
  gain: number;
  loopCount: number;
  peaks: number[];
  color?: string;
}

interface TimelineComment {
  id: string;
  authorName: string;
  authorColor: string;
  timeSec: number;
  text: string;
  createdAt: number;
}

interface MasteringSettings {
  enabled: boolean;
  target: string;
  subDb: number;
  lowMidDb: number;
  presenceDb: number;
  airDb: number;
  glueThresholdDb: number;
  glueRatio: number;
  tapeWarmth: number;
  stereoWidth: number;
  limiterCeilingDb: number;
  makeupGainDb: number;
}

interface StudioProject {
  id: string;
  name: string;
  bpm: number;
  timeSignature: '4/4' | '3/4' | '6/8';
  updatedAt: number;
  tracks: Track[];
  clips: AudioClip[];
  mastering: MasteringSettings;
  comments: TimelineComment[];
}

interface Collaborator {
  id: string;
  name: string;
  color: string;
  activeTrackId?: string | null;
  isRecording?: boolean;
  cursorTime?: number;
}

interface RoomClient {
  ws: WebSocket;
  user: Collaborator;
}

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.studio-data');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');

fs.mkdirSync(AUDIO_DIR, { recursive: true });

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
}

function createBaseFxParams(overrides: Partial<FxParams> = {}): FxParams {
  return {
    highpassHz: 70,
    gateThresholdDb: -70,
    compThresholdDb: -18,
    compRatio: 3,
    driveType: 'clean',
    driveAmount: 0.08,
    cabHz: 18000,
    eqLowDb: 0,
    eqMidDb: 0,
    eqMidFreq: 1200,
    eqHighDb: 0,
    chorusRate: 0.8,
    chorusDepth: 0,
    chorusMix: 0,
    delayTimeMs: 280,
    delayFeedback: 0.2,
    delayMix: 0,
    reverbType: 'room',
    reverbMix: 0.12,
    ...overrides,
  };
}

function createDefaultDemoProject(id = 'demo-midnight'): StudioProject {
  return {
    id,
    name: 'Midnight Horizon (Demo Session)',
    bpm: 110,
    timeSignature: '4/4',
    updatedAt: Date.now(),
    tracks: [
      {
        id: 'trk-guitar-1',
        name: 'Guitar',
        instrument: 'guitar',
        color: '#E14D43',
        volume: 0.88,
        pan: -0.22,
        muted: false,
        solo: false,
        armed: false,
        fxPresetId: 'acoustic-studio',
        fxBlend: 0.9,
        fxBypassed: false,
        fxParams: createBaseFxParams({
          highpassHz: 95,
          compThresholdDb: -20,
          compRatio: 3.5,
          driveType: 'warm-tube',
          driveAmount: 0.06,
          cabHz: 17000,
          eqLowDb: 1.5,
          eqMidDb: -1.8,
          eqMidFreq: 480,
          eqHighDb: 3.2,
          reverbType: 'hall',
          reverbMix: 0.22,
        }),
      },
      {
        id: 'trk-bass-1',
        name: 'Bass',
        instrument: 'bass',
        color: '#3B82F6',
        volume: 0.92,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        fxPresetId: 'punchy-pbass',
        fxBlend: 1,
        fxBypassed: false,
        fxParams: createBaseFxParams({
          highpassHz: 35,
          compThresholdDb: -20,
          compRatio: 5.5,
          driveType: 'warm-tube',
          driveAmount: 0.22,
          cabHz: 4200,
          eqLowDb: 3.5,
          eqMidDb: 2.5,
          eqMidFreq: 850,
          eqHighDb: 0.5,
          reverbType: 'room',
          reverbMix: 0.03,
        }),
      },
      {
        id: 'trk-guitar-2',
        name: 'Guitar 2',
        instrument: 'guitar',
        color: '#9333EA',
        volume: 0.78,
        pan: 0.28,
        muted: false,
        solo: false,
        armed: false,
        fxPresetId: 'bright-reverb',
        fxBlend: 0.95,
        fxBypassed: false,
        fxParams: createBaseFxParams({
          highpassHz: 90,
          compThresholdDb: -20,
          compRatio: 3.2,
          driveType: 'warm-tube',
          driveAmount: 0.14,
          cabHz: 11000,
          eqLowDb: -0.5,
          eqMidDb: 1.5,
          eqMidFreq: 2100,
          eqHighDb: 4.0,
          chorusRate: 0.9,
          chorusDepth: 0.25,
          chorusMix: 0.22,
          reverbType: 'plate',
          reverbMix: 0.42,
        }),
      },
      {
        id: 'trk-drums-1',
        name: 'Drums',
        instrument: 'drums',
        color: '#F59E0B',
        volume: 0.85,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        fxPresetId: 'analog-drum-bus',
        fxBlend: 0.85,
        fxBypassed: false,
        fxParams: createBaseFxParams({
          highpassHz: 30,
          compThresholdDb: -17,
          compRatio: 4,
          driveType: 'tape-sat',
          driveAmount: 0.26,
          eqLowDb: 2.2,
          eqMidDb: -1.2,
          eqMidFreq: 400,
          eqHighDb: 2.6,
          reverbType: 'room',
          reverbMix: 0.14,
        }),
      },
      {
        id: 'trk-voice-1',
        name: 'Voice/Audio',
        instrument: 'voice',
        color: '#10B981',
        volume: 0.95,
        pan: 0,
        muted: false,
        solo: false,
        armed: true,
        fxPresetId: 'pop-radio-lead',
        fxBlend: 1,
        fxBypassed: false,
        fxParams: createBaseFxParams({
          highpassHz: 105,
          gateThresholdDb: -58,
          compThresholdDb: -22,
          compRatio: 5,
          driveType: 'tape-sat',
          driveAmount: 0.14,
          cabHz: 19500,
          eqLowDb: -1.0,
          eqMidDb: 2.2,
          eqMidFreq: 3100,
          eqHighDb: 4.5,
          delayTimeMs: 220,
          delayFeedback: 0.16,
          delayMix: 0.1,
          reverbType: 'plate',
          reverbMix: 0.22,
        }),
      },
    ],
    clips: [],
    mastering: {
      enabled: true,
      target: 'streaming',
      subDb: 0.8,
      lowMidDb: -1.2,
      presenceDb: 1.0,
      airDb: 1.4,
      glueThresholdDb: -14,
      glueRatio: 2.5,
      tapeWarmth: 0.18,
      stereoWidth: 1.12,
      limiterCeilingDb: -0.3,
      makeupGainDb: 2.0,
    },
    comments: [
      {
        id: 'cmt-1',
        authorName: 'Session Host',
        authorColor: '#10B981',
        timeSec: 2.18,
        text: 'Verse guitar arp locked — arm Voice/Audio to overdub vocals or switch Guitar 2 to 70s Fuzz!',
        createdAt: Date.now(),
      },
    ],
  };
}

function createBlankProject(id: string, name: string): StudioProject {
  return {
    id,
    name: name || 'Untitled Session',
    bpm: 120,
    timeSignature: '4/4',
    updatedAt: Date.now(),
    tracks: [
      {
        id: `trk-${Date.now()}-1`,
        name: 'Guitar',
        instrument: 'guitar',
        color: '#E14D43',
        volume: 0.9,
        pan: 0,
        muted: false,
        solo: false,
        armed: true,
        fxPresetId: 'acoustic-studio',
        fxBlend: 1,
        fxBypassed: false,
        fxParams: createBaseFxParams(),
      },
      {
        id: `trk-${Date.now()}-2`,
        name: 'Voice/Audio',
        instrument: 'voice',
        color: '#10B981',
        volume: 0.95,
        pan: 0,
        muted: false,
        solo: false,
        armed: false,
        fxPresetId: 'pop-radio-lead',
        fxBlend: 1,
        fxBypassed: false,
        fxParams: createBaseFxParams({
          highpassHz: 105,
          compThresholdDb: -22,
          compRatio: 5,
          eqHighDb: 4.0,
          reverbType: 'plate',
          reverbMix: 0.22,
        }),
      },
    ],
    clips: [],
    mastering: {
      enabled: true,
      target: 'streaming',
      subDb: 0.8,
      lowMidDb: -1.2,
      presenceDb: 1.0,
      airDb: 1.4,
      glueThresholdDb: -14,
      glueRatio: 2.5,
      tapeWarmth: 0.18,
      stereoWidth: 1.12,
      limiterCeilingDb: -0.3,
      makeupGainDb: 2.0,
    },
    comments: [],
  };
}

const projects = new Map<string, StudioProject>();
const rooms = new Map<string, Map<string, RoomClient>>();

function loadProjectsFromDisk() {
  try {
    if (fs.existsSync(PROJECTS_FILE)) {
      const raw = fs.readFileSync(PROJECTS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StudioProject[];
      for (const p of parsed) {
        if (p && p.id) projects.set(p.id, p);
      }
    }
  } catch (err) {
    console.error('Failed to load projects:', err);
  }
  if (!projects.has('demo-midnight')) {
    projects.set('demo-midnight', createDefaultDemoProject('demo-midnight'));
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const list = Array.from(projects.values());
      fs.writeFileSync(PROJECTS_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (err) {
      console.error('Failed to save projects:', err);
    }
  }, 400);
}

loadProjectsFromDisk();

function getOrCreateProject(id: string): StudioProject {
  const safeId = sanitizeId(id);
  let proj = projects.get(safeId);
  if (!proj) {
    proj = safeId.startsWith('demo-')
      ? createDefaultDemoProject(safeId)
      : createBlankProject(safeId, `Studio Room ${safeId.slice(-4)}`);
    projects.set(safeId, proj);
    scheduleSave();
  }
  return proj;
}

function getCollaborators(projectId: string): Collaborator[] {
  const room = rooms.get(projectId);
  if (!room) return [];
  return Array.from(room.values()).map((c) => c.user);
}

function broadcastRoom(projectId: string, payload: unknown, excludeUserId?: string) {
  const room = rooms.get(projectId);
  if (!room) return;
  const msg = JSON.stringify(payload);
  for (const [uid, client] of room.entries()) {
    if (uid !== excludeUserId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // List public cloud projects (no login required)
  app.get('/api/projects', (_req, res) => {
    const summaries = Array.from(projects.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        bpm: p.bpm,
        trackCount: p.tracks.length,
        clipCount: p.clips.length,
        activeCollaborators: rooms.get(p.id)?.size ?? 0,
        updatedAt: p.updatedAt,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    res.json(summaries);
  });

  // Get single project
  app.get('/api/projects/:id', (req, res) => {
    const proj = getOrCreateProject(req.params.id);
    res.json(proj);
  });

  // Create or fork project
  app.post('/api/projects', (req, res) => {
    const body = req.body as {
      name?: string;
      mode?: 'blank' | 'demo' | 'fork';
      sourceProjectId?: string;
    };
    const newId = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    let proj: StudioProject;

    if (body.mode === 'fork' && body.sourceProjectId && projects.has(sanitizeId(body.sourceProjectId))) {
      const source = projects.get(sanitizeId(body.sourceProjectId))!;
      proj = JSON.parse(JSON.stringify(source)) as StudioProject;
      proj.id = newId;
      proj.name = body.name || `${source.name} (Remix)`;
      proj.updatedAt = Date.now();
    } else if (body.mode === 'demo') {
      proj = createDefaultDemoProject(newId);
      if (body.name) proj.name = body.name;
    } else {
      proj = createBlankProject(newId, body.name || 'New Studio Session');
    }

    projects.set(newId, proj);
    scheduleSave();
    res.status(201).json(proj);
  });

  // Upload audio clip binary (WAV/WebM/etc.)
  app.post(
    '/api/projects/:projectId/audio/:clipId',
    express.raw({ type: '*/*', limit: '50mb' }),
    (req, res) => {
      const clipId = sanitizeId(req.params.clipId);
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        res.status(400).json({ error: 'Empty audio payload' });
        return;
      }
      const filePath = path.join(AUDIO_DIR, `${clipId}.wav`);
      fs.writeFileSync(filePath, buf);
      res.json({ audioUrl: `/api/audio/${clipId}`, size: buf.length });
    }
  );

  // Serve persisted audio clip
  app.get('/api/audio/:clipId', (req, res) => {
    const clipId = sanitizeId(req.params.clipId);
    const filePath = path.join(AUDIO_DIR, `${clipId}.wav`);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Audio clip not found' });
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'public, max-age=31536000');
    fs.createReadStream(filePath).pipe(res);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const projectId = sanitizeId(url.searchParams.get('projectId') || 'demo-midnight');
    const userId = sanitizeId(url.searchParams.get('userId') || `guest-${Math.random().toString(36).slice(2, 8)}`);
    const userName = (url.searchParams.get('name') || 'Studio Guest').slice(0, 32);
    const userColor = (url.searchParams.get('color') || '#10B981').slice(0, 20);

    const project = getOrCreateProject(projectId);
    let room = rooms.get(projectId);
    if (!room) {
      room = new Map();
      rooms.set(projectId, room);
    }

    const collaborator: Collaborator = {
      id: userId,
      name: userName,
      color: userColor,
      activeTrackId: null,
      isRecording: false,
      cursorTime: 0,
    };
    room.set(userId, { ws, user: collaborator });

    // Send initial authoritative state
    ws.send(
      JSON.stringify({
        type: 'session:init',
        project,
        collaborators: getCollaborators(projectId),
      })
    );

    // Notify peers
    broadcastRoom(
      projectId,
      {
        type: 'presence:update',
        collaborators: getCollaborators(projectId),
      },
      userId
    );

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type: string; payload?: Record<string, unknown> };
        const p = getOrCreateProject(projectId);
        const data = msg.payload || {};

        switch (msg.type) {
          case 'project:meta': {
            if (typeof data.name === 'string') p.name = data.name.slice(0, 80);
            if (typeof data.bpm === 'number') p.bpm = Math.max(40, Math.min(240, data.bpm));
            if (data.timeSignature === '4/4' || data.timeSignature === '3/4' || data.timeSignature === '6/8') {
              p.timeSignature = data.timeSignature;
            }
            if (data.mastering && typeof data.mastering === 'object') {
              p.mastering = { ...p.mastering, ...(data.mastering as Partial<MasteringSettings>) };
            }
            p.updatedAt = Date.now();
            scheduleSave();
            broadcastRoom(projectId, { type: 'project:meta', payload: data }, userId);
            break;
          }

          case 'track:create': {
            const track = data.track as Track | undefined;
            if (track && track.id && !p.tracks.some((t) => t.id === track.id)) {
              p.tracks.push(track);
              p.updatedAt = Date.now();
              scheduleSave();
              broadcastRoom(projectId, { type: 'track:create', payload: { track } }, userId);
            }
            break;
          }

          case 'track:update': {
            const trackId = data.trackId as string;
            const patch = data.patch as Partial<Track> | undefined;
            if (trackId && patch) {
              const idx = p.tracks.findIndex((t) => t.id === trackId);
              if (idx !== -1) {
                p.tracks[idx] = { ...p.tracks[idx], ...patch };
                p.updatedAt = Date.now();
                scheduleSave();
                broadcastRoom(projectId, { type: 'track:update', payload: { trackId, patch } }, userId);
              }
            }
            break;
          }

          case 'track:delete': {
            const trackId = data.trackId as string;
            p.tracks = p.tracks.filter((t) => t.id !== trackId);
            p.clips = p.clips.filter((c) => c.trackId !== trackId);
            p.updatedAt = Date.now();
            scheduleSave();
            broadcastRoom(projectId, { type: 'track:delete', payload: { trackId } }, userId);
            break;
          }

          case 'clip:create': {
            const clip = data.clip as AudioClip | undefined;
            if (clip && clip.id && !p.clips.some((c) => c.id === clip.id)) {
              p.clips.push(clip);
              p.updatedAt = Date.now();
              scheduleSave();
              broadcastRoom(projectId, { type: 'clip:create', payload: { clip } }, userId);
            }
            break;
          }

          case 'clip:update': {
            const clipId = data.clipId as string;
            const patch = data.patch as Partial<AudioClip> | undefined;
            if (clipId && patch) {
              const idx = p.clips.findIndex((c) => c.id === clipId);
              if (idx !== -1) {
                p.clips[idx] = { ...p.clips[idx], ...patch };
                p.updatedAt = Date.now();
                scheduleSave();
                broadcastRoom(projectId, { type: 'clip:update', payload: { clipId, patch } }, userId);
              }
            }
            break;
          }

          case 'clip:delete': {
            const clipId = data.clipId as string;
            p.clips = p.clips.filter((c) => c.id !== clipId);
            p.updatedAt = Date.now();
            scheduleSave();
            broadcastRoom(projectId, { type: 'clip:delete', payload: { clipId } }, userId);
            break;
          }

          case 'comment:create': {
            const comment = data.comment as TimelineComment | undefined;
            if (comment && comment.id && !p.comments.some((c) => c.id === comment.id)) {
              p.comments.push(comment);
              p.updatedAt = Date.now();
              scheduleSave();
              broadcastRoom(projectId, { type: 'comment:create', payload: { comment } }, userId);
            }
            break;
          }

          case 'comment:delete': {
            const commentId = data.commentId as string;
            p.comments = p.comments.filter((c) => c.id !== commentId);
            p.updatedAt = Date.now();
            scheduleSave();
            broadcastRoom(projectId, { type: 'comment:delete', payload: { commentId } }, userId);
            break;
          }

          case 'presence:cursor': {
            const client = room?.get(userId);
            if (client) {
              if (typeof data.activeTrackId !== 'undefined') {
                client.user.activeTrackId = data.activeTrackId as string | null;
              }
              if (typeof data.isRecording === 'boolean') {
                client.user.isRecording = data.isRecording;
              }
              if (typeof data.cursorTime === 'number') {
                client.user.cursorTime = data.cursorTime;
              }
              if (typeof data.name === 'string') {
                client.user.name = data.name.slice(0, 32);
              }
              broadcastRoom(
                projectId,
                {
                  type: 'presence:update',
                  collaborators: getCollaborators(projectId),
                },
                userId
              );
            }
            break;
          }
        }
      } catch (err) {
        console.error('WS message error:', err);
      }
    });

    ws.on('close', () => {
      const r = rooms.get(projectId);
      if (r) {
        r.delete(userId);
        broadcastRoom(projectId, {
          type: 'presence:update',
          collaborators: getCollaborators(projectId),
        });
        if (r.size === 0) {
          rooms.delete(projectId);
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PulseStage Studio server listening on http://localhost:${PORT}`);
  });
}

startServer();
