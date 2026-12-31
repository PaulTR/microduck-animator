import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Code,
  Copy,
  Download,
  FolderOpen,
  Link,
  Play,
  PlaySquare,
  Plus,
  Save,
  Settings,
  Sparkles,
  Square,
  Terminal,
  Trash,
  Unlink,
  Volume2,
} from 'lucide-react';
import {
  DEFAULT_POSE,
  FlashlightColor,
  InterpolationType,
  JOINT_LIMITS,
  Keyframe,
  MicroduckSkill,
  OfficialEmotionSummary,
  PoseValues,
  SavedAnimationSummary,
  SoundTag,
} from './types';
import {
  compileNativeEmotion,
  generateDeployInstructions,
  generatePythonPlaybackScript,
  importNativeEmotionToKeyframes,
  sampleTimeline,
  totalDurationMs,
} from './generators';
import { DuckPreview } from './components/DuckPreview';
import { QuackSynthPanel } from './components/QuackSynthPanel';

const FLASHLIGHT_COLORS: FlashlightColor[] = [
  'off',
  'white',
  'red',
  'green',
  'blue',
  'yellow',
  'cyan',
  'magenta',
];

const SOUND_TAGS: SoundTag[] = [
  '',
  'chirp',
  'greet',
  'inquire',
  'alarm',
  'coo',
  'peck',
  'wheee',
  'bwep',
];

export default function App() {
  const [host, setHost] = useState('http://127.0.0.1:8765');
  const [mockMode, setMockMode] = useState(true);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Mock studio ready');

  const [animationName, setAnimationName] = useState('happy_greeting');
  const [description, setDescription] = useState('Friendly nod and quack for Microduck HRI');
  const [voiceSeed, setVoiceSeed] = useState<number>(4145077059);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioLabel, setAudioLabel] = useState<string>('');

  const [keyframes, setKeyframes] = useState<Keyframe[]>([
    {
      id: 'init-1',
      label: 'Nod down',
      durationMs: 300,
      pauseMs: 80,
      interpolation: 'bezier',
      neck: 0.05,
      head_pitch: 0.55,
      head_yaw: 0.0,
      head_roll: 0.08,
      body_pitch: 0.06,
      body_z: -0.008,
      mouth: 0.0,
      skill: null,
      flashlight: 'cyan',
      soundTag: '',
    },
    {
      id: 'init-2',
      label: 'Quack up!',
      durationMs: 280,
      pauseMs: 140,
      interpolation: 'bezier_clamped',
      neck: -0.05,
      head_pitch: -0.18,
      head_yaw: 0.2,
      head_roll: -0.12,
      body_pitch: 0.0,
      body_z: 0.0,
      mouth: 0.9,
      skill: null,
      flashlight: 'yellow',
      soundTag: 'greet',
    },
    {
      id: 'init-3',
      label: 'Return neutral',
      durationMs: 350,
      pauseMs: 0,
      interpolation: 'bezier_viscous',
      ...DEFAULT_POSE,
      skill: null,
      flashlight: 'off',
      soundTag: '',
    },
  ]);

  // Live pose workbench state
  const [livePose, setLivePose] = useState<PoseValues>({ ...DEFAULT_POSE });
  const [liveFlashlight, setLiveFlashlight] = useState<FlashlightColor>('off');
  const [liveSkill, setLiveSkill] = useState<MicroduckSkill>(null);
  const [liveSoundTag, setLiveSoundTag] = useState<SoundTag>('');
  const [liveStreamPose, setLiveStreamPose] = useState(false);

  // Default timing settings
  const [defDuration, setDefDuration] = useState(320);
  const [defPause, setDefPause] = useState(100);
  const [defInterpolation, setDefInterpolation] = useState<InterpolationType>('bezier');

  // Playback state
  const [playing, setPlaying] = useState(false);
  const [activeFrameId, setActiveFrameId] = useState<string | null>(null);
  const [previewPose, setPreviewPose] = useState<PoseValues>({ ...DEFAULT_POSE });
  const [previewFlashlight, setPreviewFlashlight] = useState<FlashlightColor>('off');
  const [previewSkill, setPreviewSkill] = useState<MicroduckSkill>(null);
  const playbackCancelRef = useRef(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Official & saved libraries
  const [officialEmotions, setOfficialEmotions] = useState<OfficialEmotionSummary[]>([]);
  const [savedAnimations, setSavedAnimations] = useState<SavedAnimationSummary[]>([]);
  const [libraryTab, setLibraryTab] = useState<'official' | 'saved'>('official');

  // Right column code tabs
  const [codeTab, setCodeTab] = useState<'native' | 'python' | 'deploy'>('native');
  const [copied, setCopied] = useState(false);

  const loadLibraries = async () => {
    try {
      const [offRes, savedRes] = await Promise.all([
        fetch('/api/official-emotions'),
        fetch('/api/animations'),
      ]);
      if (offRes.ok) {
        const d = await offRes.json();
        setOfficialEmotions(d.emotions || []);
      }
      if (savedRes.ok) {
        const d = await savedRes.json();
        setSavedAnimations(d.animations || []);
      }
    } catch {
      // ignore on first boot
    }
  };

  useEffect(() => {
    loadLibraries();
  }, []);

  // Push live slider poses to robot when live streaming is enabled
  useEffect(() => {
    if (!playing) {
      setPreviewPose(livePose);
      setPreviewFlashlight(liveFlashlight);
      setPreviewSkill(liveSkill);
    }
    if (connected && !mockMode && liveStreamPose && !playing) {
      const timer = setTimeout(() => {
        fetch('/api/pose-live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...livePose, flashlight: liveFlashlight }),
        }).catch(() => {});
      }, 45);
      return () => clearTimeout(timer);
    }
  }, [livePose, liveFlashlight, liveSkill, connected, mockMode, liveStreamPose, playing]);

  const handleConnect = async () => {
    if (connected) {
      await fetch('/api/disconnect', { method: 'POST' });
      setConnected(false);
      setStatusMessage('Disconnected');
      return;
    }
    setConnecting(true);
    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, mock: mockMode }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setConnected(true);
        setStatusMessage(data.message || 'Connected');
      } else {
        setStatusMessage(data.error || 'Connection failed');
      }
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  };

  const handleReadFromRobot = async () => {
    try {
      const res = await fetch('/api/read', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Read failed');
      const captured: PoseValues = {
        neck: Number(data.neck ?? 0),
        head_pitch: Number(data.head_pitch ?? 0),
        head_yaw: Number(data.head_yaw ?? 0),
        head_roll: Number(data.head_roll ?? 0),
        body_pitch: Number(data.body_pitch ?? 0),
        body_z: Number(data.body_z ?? 0),
        mouth: Number(data.mouth ?? 0),
      };
      setLivePose(captured);
      addKeyframeFromPose(captured, 'Captured pose');
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const addKeyframeFromPose = (pose: PoseValues, label?: string) => {
    const newFrame: Keyframe = {
      id: `kf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      label: label || `Pose ${keyframes.length + 1}`,
      durationMs: defDuration,
      pauseMs: defPause,
      interpolation: defInterpolation,
      ...pose,
      skill: liveSkill,
      flashlight: liveFlashlight,
      soundTag: liveSoundTag,
    };
    setKeyframes((prev) => [...prev, newFrame]);
  };

  const handlePlay = async () => {
    if (keyframes.length === 0 || playing) return;
    playbackCancelRef.current = false;
    setPlaying(true);

    // Audition paired audio in browser
    if (audioUrl) {
      try {
        if (audioElRef.current) {
          audioElRef.current.pause();
        }
        const a = new Audio(audioUrl);
        audioElRef.current = a;
        a.play().catch(() => {});
      } catch {
        // ignore audio error
      }
    }

    // Trigger robot playback in parallel if connected to bridge
    const robotPromise =
      connected && !mockMode
        ? fetch('/api/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keyframes }),
          }).catch(() => {})
        : Promise.resolve();

    const totalMs = totalDurationMs(keyframes);
    const start = performance.now();

    const step = () => {
      if (playbackCancelRef.current) {
        setPlaying(false);
        setActiveFrameId(null);
        return;
      }
      const elapsed = performance.now() - start;
      const { pose, activeFrame } = sampleTimeline(keyframes, elapsed);
      setPreviewPose(pose);
      if (activeFrame) {
        setActiveFrameId(activeFrame.id);
        setPreviewFlashlight(activeFrame.flashlight);
        setPreviewSkill(activeFrame.skill);
      }
      if (elapsed < totalMs) {
        requestAnimationFrame(step);
      } else {
        setPlaying(false);
        setActiveFrameId(null);
      }
    };
    requestAnimationFrame(step);
    await robotPromise;
  };

  const handleStop = async () => {
    playbackCancelRef.current = true;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    setPlaying(false);
    setActiveFrameId(null);
    if (connected) {
      await fetch('/api/stop', { method: 'POST' }).catch(() => {});
    }
  };

  const handleLoadOfficialEmotion = async (em: OfficialEmotionSummary) => {
    try {
      const res = await fetch(`/api/official-emotions/${em.name}`);
      if (!res.ok) throw new Error('Failed to load emotion');
      const native = await res.json();
      const imported = importNativeEmotionToKeyframes(native);
      setKeyframes(imported);
      setAnimationName(em.name);
      setDescription(em.description);
      if (em.sounds && em.sounds.length > 0) {
        const fname = em.sounds[0].split('/').pop() || '';
        setAudioUrl(`/api/official-audio/${fname}`);
        setAudioLabel(fname);
      } else {
        setAudioUrl(null);
        setAudioLabel('');
      }
      setStatusMessage(`Loaded official emotion '${em.name}' (${imported.length} editable keyframes)`);
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const handleLoadSavedAnimation = async (name: string) => {
    try {
      const res = await fetch(`/api/animations/${name}`);
      if (!res.ok) throw new Error('Failed to load animation');
      const native = await res.json();
      setKeyframes(importNativeEmotionToKeyframes(native));
      setAnimationName(name);
      setDescription(native.description || '');
      if (native.voice_seed) setVoiceSeed(native.voice_seed);
      const item = savedAnimations.find((a) => a.name === name);
      if (item?.hasAudio && item.soundFile) {
        setAudioUrl(`/api/animations-audio/${item.soundFile}`);
        setAudioLabel(item.soundFile);
      } else {
        setAudioUrl(null);
        setAudioLabel('');
      }
      setStatusMessage(`Loaded saved animation '${name}'`);
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSaveToWorkspace = async () => {
    try {
      const res = await fetch('/api/animations/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: animationName,
          keyframes,
          voiceSeed,
          description,
          audioSourcePath: audioUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setStatusMessage(
        `Saved animations/${data.name}.json (${data.nativeFrames} native 10 Hz frames${data.hasAudio ? ' + WAV' : ''})`
      );
      await loadLibraries();
    } catch (e: unknown) {
      setStatusMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const handleApplyMouthSync = (envelope: number[]) => {
    if (envelope.length === 0 || keyframes.length === 0) return;
    const totalMs = Math.max(100, totalDurationMs(keyframes));
    let cursor = 0;
    setKeyframes((prev) =>
      prev.map((kf) => {
        const midS = (cursor + kf.durationMs * 0.5) / 1000;
        cursor += kf.durationMs + kf.pauseMs;
        const idx = Math.min(envelope.length - 1, Math.max(0, Math.round(midS / 0.1)));
        return { ...kf, mouth: envelope[idx] };
      })
    );
    setStatusMessage(`Synced mouth openings across ${keyframes.length} keyframes (${(totalMs / 1000).toFixed(1)}s)`);
  };

  const updateKeyframe = (id: string, updates: Partial<Keyframe>) => {
    setKeyframes((kfs) => kfs.map((kf) => (kf.id === id ? { ...kf, ...updates } : kf)));
  };

  const removeKeyframe = (id: string) => {
    setKeyframes((kfs) => kfs.filter((kf) => kf.id !== id));
  };

  const nativeJsonString = useMemo(
    () =>
      JSON.stringify(
        compileNativeEmotion(keyframes, { voiceSeed, description }),
        null,
        2
      ),
    [keyframes, voiceSeed, description]
  );

  const codeString = useMemo(() => {
    if (codeTab === 'native') return nativeJsonString;
    if (codeTab === 'python') return generatePythonPlaybackScript(animationName);
    return generateDeployInstructions(animationName, Boolean(voiceSeed));
  }, [codeTab, nativeJsonString, animationName, voiceSeed]);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(codeString);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadNativeJson = () => {
    const safe = (animationName || 'custom_emotion').replace(/[^a-zA-Z0-9_-]/g, '_');
    const blob = new Blob([nativeJsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safe}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-200 font-sans flex flex-col selection:bg-teal-500/30">
      {/* Header */}
      <header className="bg-neutral-900 border-b border-neutral-800 px-5 py-3 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">
              Microduck HRI Animator
            </h1>
            <p className="text-[11px] text-neutral-400 font-mono">{statusMessage}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 bg-neutral-950 p-1.5 rounded-lg border border-neutral-800">
          <input
            type="text"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            disabled={connected}
            className="bg-transparent border-none text-xs text-neutral-300 px-2.5 py-1.5 w-56 focus:outline-none focus:ring-1 focus:ring-teal-500 rounded disabled:opacity-50 font-mono"
            placeholder="http://127.0.0.1:8765"
          />
          <label className="flex items-center gap-1.5 text-xs text-neutral-400 border-l border-neutral-800 pl-3 cursor-pointer">
            <input
              type="checkbox"
              checked={mockMode}
              onChange={(e) => setMockMode(e.target.checked)}
              disabled={connected}
              className="rounded border-neutral-700 accent-teal-500"
            />
            Mock Mode
          </label>
          <button
            onClick={handleConnect}
            disabled={connecting}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              connected
                ? 'bg-amber-500/15 text-amber-400 hover:bg-amber-500/25'
                : 'bg-teal-500 text-neutral-950 hover:bg-teal-400'
            }`}
          >
            {connected ? <Unlink className="w-3.5 h-3.5" /> : <Link className="w-3.5 h-3.5" />}
            {connecting ? 'Connecting...' : connected ? 'Disconnect' : 'Connect'}
          </button>
        </div>
      </header>

      {/* Main 3-Column Studio */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 gap-5 p-5 overflow-hidden">
        {/* LEFT COLUMN: Keyframes Timeline + Emotion Library */}
        <div className="xl:col-span-4 flex flex-col gap-4 overflow-y-auto pr-1 pb-10 custom-scrollbar">
          {/* Animation Identity + Action Bar */}
          <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] uppercase tracking-wider text-neutral-500">
                  Emotion Name
                </label>
                <input
                  type="text"
                  value={animationName}
                  onChange={(e) => setAnimationName(e.target.value)}
                  className="w-full mt-1 bg-neutral-950 border border-neutral-800 rounded px-2.5 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-teal-500"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-wider text-neutral-500">
                  Paired Audio
                </label>
                <div className="mt-1 bg-neutral-950 border border-neutral-800 rounded px-2.5 py-1.5 text-xs font-mono text-amber-300 truncate">
                  {audioLabel || '(none — use Voice Synth)'}
                </div>
              </div>
            </div>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description for Gemini Live & emotion library..."
              className="w-full bg-neutral-950 border border-neutral-800 rounded px-2.5 py-1.5 text-xs text-neutral-300 focus:outline-none focus:border-teal-500"
            />

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                onClick={handlePlay}
                disabled={playing || keyframes.length === 0}
                className="bg-emerald-500 hover:bg-emerald-400 text-neutral-950 disabled:opacity-50 text-xs font-semibold py-1.5 px-3 rounded-md flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" fill="currentColor" />
                {playing ? 'Playing...' : `Play (${(totalDurationMs(keyframes) / 1000).toFixed(1)}s)`}
              </button>
              <button
                onClick={handleStop}
                disabled={!playing}
                className="bg-amber-500 hover:bg-amber-400 text-neutral-950 disabled:opacity-40 text-xs font-semibold py-1.5 px-3 rounded-md flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" fill="currentColor" /> Stop
              </button>
              <button
                onClick={handleSaveToWorkspace}
                disabled={keyframes.length === 0}
                className="bg-teal-500/20 hover:bg-teal-500/30 text-teal-300 border border-teal-500/40 text-xs font-medium py-1.5 px-3 rounded-md flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> Save to Library
              </button>
              <button
                onClick={handleDownloadNativeJson}
                disabled={keyframes.length === 0}
                className="bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-medium py-1.5 px-2.5 rounded-md flex items-center gap-1"
                title="Download native robotd .json"
              >
                <Download className="w-3.5 h-3.5" /> JSON
              </button>
              <button
                onClick={() => setKeyframes([])}
                disabled={keyframes.length === 0}
                className="ml-auto bg-red-950/60 hover:bg-red-900/60 text-red-300 text-xs py-1.5 px-2.5 rounded-md"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Built-in 14 Official Emotions + Saved Custom Library */}
          <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex gap-1.5">
                <button
                  onClick={() => setLibraryTab('official')}
                  className={`text-xs px-2.5 py-1 rounded-md font-medium ${
                    libraryTab === 'official'
                      ? 'bg-neutral-800 text-white'
                      : 'text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  Official 14 Emotions ({officialEmotions.length})
                </button>
                <button
                  onClick={() => setLibraryTab('saved')}
                  className={`text-xs px-2.5 py-1 rounded-md font-medium flex items-center gap-1 ${
                    libraryTab === 'saved'
                      ? 'bg-neutral-800 text-white'
                      : 'text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  <FolderOpen className="w-3 h-3" /> My Saved ({savedAnimations.length})
                </button>
              </div>
            </div>

            {libraryTab === 'official' ? (
              <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                {officialEmotions.map((em) => (
                  <button
                    key={em.name}
                    onClick={() => handleLoadOfficialEmotion(em)}
                    title={em.description}
                    className="text-left bg-neutral-950 hover:bg-neutral-800/80 border border-neutral-800 rounded-lg px-2.5 py-1.5 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-amber-300">{em.name}</span>
                      <span className="text-[10px] text-neutral-500">{em.duration_s}s</span>
                    </div>
                    <p className="text-[10px] text-neutral-400 truncate mt-0.5">{em.description}</p>
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto custom-scrollbar">
                {savedAnimations.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-3 text-center">
                    No saved animations yet. Click &ldquo;Save to Library&rdquo; above!
                  </p>
                ) : (
                  savedAnimations.map((a) => (
                    <button
                      key={a.name}
                      onClick={() => handleLoadSavedAnimation(a.name)}
                      className="flex items-center justify-between bg-neutral-950 hover:bg-neutral-800/80 border border-neutral-800 rounded-lg px-3 py-1.5 text-left"
                    >
                      <span className="text-xs font-mono text-teal-300">{a.name}</span>
                      <span className="text-[10px] text-neutral-500 font-mono">
                        {a.duration_s.toFixed(1)}s {a.hasAudio ? '🔊' : ''}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Keyframe Cards */}
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <PlaySquare className="w-4 h-4 text-teal-400" /> Keyframes ({keyframes.length})
            </h2>
          </div>

          {keyframes.map((kf, idx) => (
            <div
              key={kf.id}
              className={`rounded-xl border p-3.5 transition-all relative ${
                activeFrameId === kf.id
                  ? 'bg-neutral-800 border-teal-500/60 shadow-[0_0_20px_rgba(20,184,166,0.15)]'
                  : 'bg-neutral-900 border-neutral-800 hover:border-neutral-700'
              }`}
            >
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-teal-400">
                    F{String(idx).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    value={kf.label || ''}
                    onChange={(e) => updateKeyframe(kf.id, { label: e.target.value })}
                    className="bg-transparent text-xs text-white font-medium focus:outline-none border-b border-transparent focus:border-teal-500 w-36"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setLivePose({
                        neck: kf.neck,
                        head_pitch: kf.head_pitch,
                        head_yaw: kf.head_yaw,
                        head_roll: kf.head_roll,
                        body_pitch: kf.body_pitch,
                        body_z: kf.body_z,
                        mouth: kf.mouth,
                      });
                      setLiveFlashlight(kf.flashlight);
                      setLiveSkill(kf.skill);
                    }}
                    className="text-[10px] px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                    title="Load this frame into the live preview sliders"
                  >
                    Preview
                  </button>
                  <button
                    onClick={() => removeKeyframe(kf.id)}
                    className="text-neutral-600 hover:text-red-400 p-1 rounded"
                  >
                    <Trash className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-2.5">
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Dur (ms)</label>
                  <input
                    type="number"
                    value={kf.durationMs}
                    onChange={(e) =>
                      updateKeyframe(kf.id, { durationMs: parseInt(e.target.value, 10) || 50 })
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Pause (ms)</label>
                  <input
                    type="number"
                    value={kf.pauseMs}
                    onChange={(e) =>
                      updateKeyframe(kf.id, { pauseMs: parseInt(e.target.value, 10) || 0 })
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Easing</label>
                  <select
                    value={kf.interpolation}
                    onChange={(e) =>
                      updateKeyframe(kf.id, { interpolation: e.target.value as InterpolationType })
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="linear">Linear</option>
                    <option value="bezier">Bezier</option>
                    <option value="bezier_viscous">Viscous</option>
                    <option value="bezier_clamped">Clamped</option>
                  </select>
                </div>
              </div>

              {/* Compact pose readout & mouth quick slider */}
              <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono text-neutral-400 bg-neutral-950 rounded p-2 mb-2">
                <span>neck {kf.neck.toFixed(2)}</span>
                <span>pitch {kf.head_pitch.toFixed(2)}</span>
                <span>yaw {kf.head_yaw.toFixed(2)}</span>
                <span>roll {kf.head_roll.toFixed(2)}</span>
                <span>bodyP {kf.body_pitch.toFixed(2)}</span>
                <span>bodyZ {kf.body_z.toFixed(3)}</span>
                <span className="col-span-2 text-amber-300">
                  beak {(kf.mouth * 100).toFixed(0)}%
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">LED</label>
                  <select
                    value={kf.flashlight}
                    onChange={(e) =>
                      updateKeyframe(kf.id, { flashlight: e.target.value as FlashlightColor })
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded px-1.5 py-1 text-[11px] text-neutral-300"
                  >
                    {FLASHLIGHT_COLORS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Voice Tag</label>
                  <select
                    value={kf.soundTag}
                    onChange={(e) =>
                      updateKeyframe(kf.id, { soundTag: e.target.value as SoundTag })
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded px-1.5 py-1 text-[11px] text-neutral-300"
                  >
                    {SOUND_TAGS.map((t) => (
                      <option key={t || 'none'} value={t}>
                        {t || '(none)'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Skill</label>
                  <select
                    value={kf.skill || ''}
                    onChange={(e) =>
                      updateKeyframe(kf.id, {
                        skill: (e.target.value || null) as MicroduckSkill,
                      })
                    }
                    className="w-full bg-neutral-950 border border-neutral-800 rounded px-1.5 py-1 text-[11px] text-neutral-300"
                  >
                    <option value="">(stand)</option>
                    <option value="sit">sit</option>
                    <option value="ground_pick">ground_pick</option>
                    <option value="kick_left">kick_left</option>
                    <option value="kick_right">kick_right</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* CENTER COLUMN: Live Rig Preview + Pose Sliders + Voice Synth */}
        <div className="xl:col-span-4 flex flex-col gap-4 overflow-y-auto pr-1 pb-10 custom-scrollbar">
          <DuckPreview
            pose={previewPose}
            flashlight={previewFlashlight}
            skill={previewSkill}
            isPlaying={playing}
          />

          {/* Interactive Pose Workbench */}
          <div className="bg-neutral-900 border border-neutral-800 rounded-xl overflow-hidden">
            <div className="bg-neutral-800/30 px-4 py-3 border-b border-neutral-800 flex items-center justify-between">
              <h2 className="text-sm font-medium text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-teal-400" /> Pose Workbench
              </h2>
              <div className="flex items-center gap-3">
                <label className="text-[11px] text-neutral-400 flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={liveStreamPose}
                    onChange={(e) => setLiveStreamPose(e.target.checked)}
                    disabled={!connected || mockMode}
                    className="accent-teal-500"
                  />
                  Live Puppet
                </label>
                <button
                  onClick={() => {
                    setLivePose({ ...DEFAULT_POSE });
                    setLiveFlashlight('off');
                    setLiveSkill(null);
                  }}
                  className="text-[11px] text-neutral-400 hover:text-white"
                >
                  Zero Pose
                </button>
              </div>
            </div>

            <div className="p-4 flex flex-col gap-2.5">
              {(Object.keys(JOINT_LIMITS) as Array<keyof PoseValues>).map((joint) => {
                const cfg = JOINT_LIMITS[joint];
                return (
                  <div key={joint} className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-neutral-300">{cfg.label}</span>
                      <span className="font-mono text-teal-400">
                        {livePose[joint].toFixed(joint === 'body_z' ? 3 : 2)} {cfg.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={cfg.min}
                      max={cfg.max}
                      step={cfg.step}
                      value={livePose[joint]}
                      onChange={(e) =>
                        setLivePose((p) => ({ ...p, [joint]: parseFloat(e.target.value) }))
                      }
                      className="w-full accent-teal-400"
                    />
                  </div>
                );
              })}

              {/* Expressive defaults row */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-800">
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Face LED</label>
                  <select
                    value={liveFlashlight}
                    onChange={(e) => setLiveFlashlight(e.target.value as FlashlightColor)}
                    className="w-full mt-1 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs text-white"
                  >
                    {FLASHLIGHT_COLORS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Skill</label>
                  <select
                    value={liveSkill || ''}
                    onChange={(e) => setLiveSkill((e.target.value || null) as MicroduckSkill)}
                    className="w-full mt-1 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="">(stand)</option>
                    <option value="sit">sit</option>
                    <option value="ground_pick">ground_pick</option>
                    <option value="kick_left">kick_left</option>
                    <option value="kick_right">kick_right</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Voice Tag</label>
                  <select
                    value={liveSoundTag}
                    onChange={(e) => setLiveSoundTag(e.target.value as SoundTag)}
                    className="w-full mt-1 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs text-white"
                  >
                    {SOUND_TAGS.map((t) => (
                      <option key={t || 'none'} value={t}>
                        {t || '(none)'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Default frame timing */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Def Dur ms</label>
                  <input
                    type="number"
                    value={defDuration}
                    onChange={(e) => setDefDuration(parseInt(e.target.value, 10) || 300)}
                    className="w-full mt-0.5 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Def Pause ms</label>
                  <input
                    type="number"
                    value={defPause}
                    onChange={(e) => setDefPause(parseInt(e.target.value, 10) || 0)}
                    className="w-full mt-0.5 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Def Ease</label>
                  <select
                    value={defInterpolation}
                    onChange={(e) => setDefInterpolation(e.target.value as InterpolationType)}
                    className="w-full mt-0.5 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="bezier">Bezier</option>
                    <option value="bezier_viscous">Viscous</option>
                    <option value="bezier_clamped">Clamped</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  onClick={() => addKeyframeFromPose(livePose)}
                  className="bg-teal-500 hover:bg-teal-400 text-neutral-950 font-semibold py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Add Slider Pose
                </button>
                <button
                  onClick={handleReadFromRobot}
                  disabled={!connected}
                  className="bg-neutral-800 hover:bg-neutral-700 text-teal-300 border border-teal-500/30 font-medium py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Read From Robot
                </button>
              </div>
            </div>
          </div>

          <QuackSynthPanel
            animationName={animationName}
            voiceSeed={voiceSeed}
            onVoiceSeedChange={setVoiceSeed}
            onAudioSynthesized={({ audioUrl: url, fileName }) => {
              setAudioUrl(url);
              setAudioLabel(fileName);
            }}
            onApplyMouthSync={handleApplyMouthSync}
          />
        </div>

        {/* RIGHT COLUMN: Native Emotion JSON + Playback Code + Deploy */}
        <div className="xl:col-span-4 flex flex-col bg-neutral-900 rounded-xl border border-neutral-800 overflow-hidden h-[calc(100vh-110px)]">
          <div className="flex items-center justify-between bg-neutral-950 border-b border-neutral-800 p-2">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCodeTab('native')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                  codeTab === 'native'
                    ? 'bg-neutral-800 text-white'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" /> Native Emotion JSON
              </button>
              <button
                onClick={() => setCodeTab('python')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                  codeTab === 'python'
                    ? 'bg-neutral-800 text-white'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" /> Playback Script
              </button>
              <button
                onClick={() => setCodeTab('deploy')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                  codeTab === 'deploy'
                    ? 'bg-neutral-800 text-white'
                    : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                <Code className="w-3.5 h-3.5" /> Deploy
              </button>
            </div>
            <button
              onClick={handleCopyCode}
              className="text-neutral-400 hover:text-white px-2 py-1 rounded hover:bg-neutral-800 flex items-center gap-1 text-xs"
            >
              <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>

          <div className="flex-1 overflow-auto bg-[#0c0c0c] p-4 text-xs font-mono text-neutral-300 custom-scrollbar">
            <pre className="whitespace-pre-wrap">{codeString}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
