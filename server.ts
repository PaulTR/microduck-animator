import express from 'express';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { compileNativeEmotion, sampleTimeline, totalDurationMs } from './src/generators';
import { Keyframe } from './src/types';

const app = express();
const PORT = Number(process.env.PORT || 3100);

const ROOT_DIR = path.resolve(process.cwd(), '..');
const OFFICIAL_EMOTIONS_DIR =
  process.env.OFFICIAL_EMOTIONS_DIR ||
  (fs.existsSync(path.join(ROOT_DIR, 'official', 'microduck_emotions'))
    ? path.join(ROOT_DIR, 'official', 'microduck_emotions')
    : path.join(ROOT_DIR, 'microduck_emotions'));
const ANIMATIONS_DIR = process.env.ANIMATIONS_DIR || path.join(process.cwd(), 'animations');
const SYNTH_DIR = path.join(ANIMATIONS_DIR, '_synth');

fs.mkdirSync(ANIMATIONS_DIR, { recursive: true });
fs.mkdirSync(SYNTH_DIR, { recursive: true });

app.use(express.json({ limit: '5mb' }));

let connectionMode: 'mock' | 'bridge' = 'mock';
let bridgeUrl: string | null = null;
let stopPlaybackRequested = false;

async function callBridgeRpc(method: string, params: Record<string, unknown> = {}) {
  if (!bridgeUrl) throw new Error('Not connected to Microduck Hub Bridge');
  const resp = await fetch(`${bridgeUrl.replace(/\/$/, '')}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params }),
  });
  const data = (await resp.json()) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(String(data.error || `Bridge HTTP ${resp.status}`));
  }
  return data;
}

// ── Connection & Robot State ────────────────────────────────────────────────

app.post('/api/connect', async (req, res) => {
  const { host, mock } = req.body as { host?: string; mock?: boolean };
  if (mock) {
    connectionMode = 'mock';
    bridgeUrl = null;
    return res.json({ success: true, mode: 'mock', message: 'Connected in Mock / Studio mode' });
  }
  if (!host) {
    return res.status(400).json({ error: 'Bridge URL required (e.g. http://127.0.0.1:8765)' });
  }
  try {
    const cleanHost = host.replace(/\/$/, '');
    const resp = await fetch(`${cleanHost}/api/status`);
    if (!resp.ok) throw new Error(`Bridge returned HTTP ${resp.status}`);
    const status = await resp.json();
    connectionMode = 'bridge';
    bridgeUrl = cleanHost;
    return res.json({
      success: true,
      mode: 'bridge',
      message: `Connected to Microduck Bridge (${cleanHost})`,
      bridgeStatus: status,
    });
  } catch (err: unknown) {
    connectionMode = 'mock';
    bridgeUrl = null;
    return res.status(502).json({
      error: `Could not reach Microduck Hub Bridge at ${host}: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

app.post('/api/disconnect', (_req, res) => {
  bridgeUrl = null;
  connectionMode = 'mock';
  res.json({ success: true });
});

app.post('/api/read', async (_req, res) => {
  if (connectionMode === 'mock') {
    const rand = (lo: number, hi: number) =>
      Math.round((lo + Math.random() * (hi - lo)) * 1000) / 1000;
    return res.json({
      neck: rand(-0.25, 0.25),
      head_pitch: rand(-0.35, 0.45),
      head_yaw: rand(-0.75, 0.75),
      head_roll: rand(-0.2, 0.2),
      body_pitch: rand(-0.08, 0.14),
      body_z: rand(-0.02, 0.01),
      mouth: rand(0, 0.8),
    });
  }
  try {
    const state = (await callBridgeRpc('robot.state', {})) as Record<string, unknown>;
    const result = (state.result || state) as Record<string, unknown>;
    const head = (result.head as number[]) || [0, 0, 0, 0];
    return res.json({
      neck: Number(head[0] ?? 0),
      head_pitch: Number(head[1] ?? 0),
      head_yaw: Number(head[2] ?? 0),
      head_roll: Number(head[3] ?? 0),
      body_pitch: 0,
      body_z: 0,
      mouth: 0,
    });
  } catch (err: unknown) {
    return res.status(500).json({
      error: `Failed to read robot state: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

app.post('/api/pose-live', async (req, res) => {
  if (connectionMode !== 'bridge' || !bridgeUrl) {
    return res.json({ success: true, mode: 'mock' });
  }
  const { neck, head_pitch, head_yaw, head_roll, body_pitch, body_z, mouth, flashlight } = req.body;
  try {
    await callBridgeRpc('robot.head', {
      neck_pitch: Number(neck || 0),
      head_pitch: Number(head_pitch || 0),
      head_yaw: Number(head_yaw || 0),
      head_roll: Number(head_roll || 0),
      alpha: 0.45,
    });
    await callBridgeRpc('robot.pose', {
      z: Number(body_z || 0),
      roll: 0,
      pitch: Number(body_pitch || 0),
      active: true,
    });
    await callBridgeRpc('robot.mouth', { open: Math.max(0, Math.min(1, Number(mouth || 0))) });
    if (flashlight && flashlight !== 'off') {
      await callBridgeRpc('robot.flashlight', { on: true, toggle: false, color: flashlight });
    }
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/play', async (req, res) => {
  const { keyframes } = req.body as { keyframes: Keyframe[] };
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    return res.status(400).json({ error: 'No keyframes to play' });
  }
  stopPlaybackRequested = false;

  if (connectionMode !== 'bridge' || !bridgeUrl) {
    return res.json({ success: true, mode: 'mock' });
  }

  const totalMs = totalDurationMs(keyframes);
  const start = Date.now();
  const stepMs = 50; // 20 Hz over LAN/Rendezvous control lane
  let lastFrameIndex = -1;

  try {
    while (!stopPlaybackRequested) {
      const elapsed = Date.now() - start;
      if (elapsed > totalMs) break;
      const { pose, activeFrame, frameIndex } = sampleTimeline(keyframes, elapsed);

      await callBridgeRpc('robot.head', {
        neck_pitch: pose.neck,
        head_pitch: pose.head_pitch,
        head_yaw: pose.head_yaw,
        head_roll: pose.head_roll,
        alpha: 0.5,
      });
      await callBridgeRpc('robot.pose', {
        z: pose.body_z,
        roll: 0,
        pitch: pose.body_pitch,
        active: true,
      });
      await callBridgeRpc('robot.mouth', { open: Math.max(0, Math.min(1, pose.mouth)) });

      if (activeFrame && frameIndex !== lastFrameIndex) {
        lastFrameIndex = frameIndex;
        if (activeFrame.skill) {
          const skillName = activeFrame.skill === 'sit' ? 'sit_toggle' : activeFrame.skill;
          await callBridgeRpc('robot.do', { skill: skillName }).catch(() => {});
        }
        if (activeFrame.soundTag) {
          await callBridgeRpc('robot.sound', { tag: activeFrame.soundTag }).catch(() => {});
        }
        if (activeFrame.flashlight === 'off') {
          await callBridgeRpc('robot.flashlight', { on: false, toggle: false, color: 'white' }).catch(
            () => {}
          );
        } else {
          await callBridgeRpc('robot.flashlight', {
            on: true,
            toggle: false,
            color: activeFrame.flashlight,
          }).catch(() => {});
        }
      }

      await new Promise((r) => setTimeout(r, stepMs));
    }

    await callBridgeRpc('robot.head', {
      neck_pitch: 0,
      head_pitch: 0,
      head_yaw: 0,
      head_roll: 0,
    }).catch(() => {});
    await callBridgeRpc('robot.pose', { z: 0, roll: 0, pitch: 0, active: false }).catch(() => {});
    await callBridgeRpc('robot.mouth', { open: 0 }).catch(() => {});
    return res.json({ success: true });
  } catch (err: unknown) {
    return res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/stop', async (_req, res) => {
  stopPlaybackRequested = true;
  if (connectionMode === 'bridge' && bridgeUrl) {
    await callBridgeRpc('robot.stop', {}).catch(() => {});
    await callBridgeRpc('robot.mouth', { open: 0 }).catch(() => {});
  }
  res.json({ success: true });
});

app.post('/api/trigger-official-emotion', async (req, res) => {
  const { name } = req.body as { name: string };
  if (connectionMode !== 'bridge' || !bridgeUrl) {
    return res.json({ success: true, mode: 'mock', message: `Mock triggered emotion '${name}'` });
  }
  try {
    const out = await callBridgeRpc('robot.do', { skill: name });
    res.json({ success: true, out });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ── Official microduck_emotions Library ─────────────────────────────────────

app.get('/api/official-emotions', (_req, res) => {
  const indexPath = path.join(OFFICIAL_EMOTIONS_DIR, 'emotions.json');
  if (!fs.existsSync(indexPath)) {
    return res.json({ emotions: [], missing: true });
  }
  try {
    const raw = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
    res.json(raw);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/official-emotions/:name', (req, res) => {
  const safe = req.params.name.replace(/[^a-zA-Z0-9_-]/g, '');
  const kfPath = path.join(OFFICIAL_EMOTIONS_DIR, 'keyframes', `${safe}.json`);
  if (!fs.existsSync(kfPath)) {
    return res.status(404).json({ error: `Official emotion '${safe}' not found` });
  }
  res.json(JSON.parse(fs.readFileSync(kfPath, 'utf-8')));
});

app.get('/api/official-audio/:filename', (req, res) => {
  const base = path.basename(req.params.filename);
  const full = path.join(OFFICIAL_EMOTIONS_DIR, 'sounds', base);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

// ── Saved Custom Animations (shared with Gemini Live & Mac Control App) ─────

app.get('/api/animations', (_req, res) => {
  const files = fs.readdirSync(ANIMATIONS_DIR).filter((f) => f.endsWith('.json'));
  const list = files.map((file) => {
    const name = file.replace(/\.json$/, '');
    const full = path.join(ANIMATIONS_DIR, file);
    const wavPath = path.join(ANIMATIONS_DIR, `${name}.wav`);
    try {
      const data = JSON.parse(fs.readFileSync(full, 'utf-8'));
      const kfs = Array.isArray(data.keyframes) ? data.keyframes : [];
      const dur = kfs.length > 0 ? Number(kfs[kfs.length - 1].t ?? 0) : 0;
      return {
        name,
        duration_s: dur,
        keyframeCount: kfs.length,
        hasAudio: fs.existsSync(wavPath),
        soundFile: fs.existsSync(wavPath) ? `${name}.wav` : undefined,
        description: data.description || '',
      };
    } catch {
      return { name, duration_s: 0, keyframeCount: 0, hasAudio: false };
    }
  });
  res.json({ animations: list });
});

app.get('/api/animations/:name', (req, res) => {
  const safe = req.params.name.replace(/[^a-zA-Z0-9_-]/g, '');
  const full = path.join(ANIMATIONS_DIR, `${safe}.json`);
  if (!fs.existsSync(full)) return res.status(404).json({ error: 'Animation not found' });
  res.json(JSON.parse(fs.readFileSync(full, 'utf-8')));
});

app.get('/api/animations-audio/:filename', (req, res) => {
  const base = path.basename(req.params.filename);
  const full = path.join(ANIMATIONS_DIR, base);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

app.post('/api/animations/save', (req, res) => {
  const { name, keyframes, voiceSeed, description, audioSourcePath } = req.body as {
    name: string;
    keyframes: Keyframe[];
    voiceSeed?: number;
    description?: string;
    audioSourcePath?: string;
  };
  const safe = (name || 'custom_emotion').replace(/[^a-zA-Z0-9_-]/g, '_');
  const native = compileNativeEmotion(keyframes || [], { voiceSeed, description });
  const jsonOut = path.join(ANIMATIONS_DIR, `${safe}.json`);
  fs.writeFileSync(jsonOut, JSON.stringify(native, null, 2));

  // If a synthesized or official audio file is paired, copy it beside <safe>.json as <safe>.wav
  let copiedAudio = false;
  if (audioSourcePath) {
    let resolvedSrc: string | null = null;
    if (audioSourcePath.startsWith('/api/synth/audio/')) {
      resolvedSrc = path.join(SYNTH_DIR, path.basename(audioSourcePath.split('?')[0]));
    } else if (audioSourcePath.startsWith('/api/official-audio/')) {
      resolvedSrc = path.join(
        OFFICIAL_EMOTIONS_DIR,
        'sounds',
        path.basename(audioSourcePath.split('?')[0])
      );
    } else if (audioSourcePath.startsWith('/api/animations-audio/')) {
      resolvedSrc = path.join(ANIMATIONS_DIR, path.basename(audioSourcePath.split('?')[0]));
    }
    if (resolvedSrc && fs.existsSync(resolvedSrc)) {
      const wavOut = path.join(ANIMATIONS_DIR, `${safe}.wav`);
      if (path.resolve(resolvedSrc) !== path.resolve(wavOut)) {
        fs.copyFileSync(resolvedSrc, wavOut);
      }
      copiedAudio = true;
    }
  }

  res.json({
    success: true,
    name: safe,
    jsonPath: jsonOut,
    hasAudio: copiedAudio,
    nativeFrames: native.keyframes.length,
  });
});

// ── quack.py Voice Synthesizer ──────────────────────────────────────────────

app.post('/api/synth/quack', (req, res) => {
  const payload = req.body as Record<string, unknown>;
  const safe = String(payload.name || 'quack').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safe}.wav`;
  const outPath = path.join(SYNTH_DIR, fileName);

  const scriptPath = path.join(process.cwd(), 'scripts', 'synth_quack.py');
  const venvPy = path.join(ROOT_DIR, 'microduck-gemini-live', '.venv', 'bin', 'python3');
  const localVenvPy = path.join(process.cwd(), '.venv', 'bin', 'python3');
  const pyBin =
    process.env.PYTHON_BIN ||
    (fs.existsSync(venvPy) ? venvPy : fs.existsSync(localVenvPy) ? localVenvPy : 'python3');
  const py = spawn(pyBin, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  py.stdout.on('data', (chunk) => (stdout += chunk.toString()));
  py.stderr.on('data', (chunk) => (stderr += chunk.toString()));
  py.on('close', (code) => {
    if (code !== 0) {
      return res.status(500).json({ error: stderr.trim() || `synth_quack.py exited with ${code}` });
    }
    try {
      const parsed = JSON.parse(stdout);
      res.json({
        ...parsed,
        fileName,
        audioUrl: `/api/synth/audio/${fileName}`,
      });
    } catch {
      res.status(500).json({ error: `Invalid output from synth_quack.py: ${stdout}` });
    }
  });
  py.stdin.write(JSON.stringify({ ...payload, output_path: outPath }));
  py.stdin.end();
});

app.get('/api/synth/audio/:filename', (req, res) => {
  const base = path.basename(req.params.filename);
  const full = path.join(SYNTH_DIR, base);
  if (!fs.existsSync(full)) return res.status(404).end();
  res.sendFile(full);
});

// ── Vite SPA Setup ──────────────────────────────────────────────────────────

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Microduck HRI Animator running on http://127.0.0.1:${PORT}`);
  });
}

startServer();
