import React, { useState } from 'react';
import { Volume2, Wand2, Sparkles, RefreshCw } from 'lucide-react';
import { QuackContourPoint } from '../types';

interface QuackSynthPanelProps {
  animationName: string;
  voiceSeed: number;
  onVoiceSeedChange: (seed: number) => void;
  onAudioSynthesized: (info: {
    audioUrl: string;
    fileName: string;
    mouthEnvelope: number[];
    durationS: number;
  }) => void;
  onApplyMouthSync: (envelope: number[]) => void;
}

const CONTOUR_PRESETS: Record<
  string,
  {
    label: string;
    duration_s: number;
    envType: 'expdecay' | 'bell';
    attack_s: number;
    decay_s: number;
    quackiness: number;
    brightness: number;
    nasal: number;
    am_rate_hz: number;
    crackle: number;
    contour: QuackContourPoint[];
  }
> = {
  nod_quack: {
    label: 'Nod Quack (Yes)',
    duration_s: 0.45,
    envType: 'expdecay',
    attack_s: 0.012,
    decay_s: 0.28,
    quackiness: 0.75,
    brightness: 0.35,
    nasal: 0.6,
    am_rate_hz: 34,
    crackle: 0.02,
    contour: [
      { t: 0.0, hz: 340 },
      { t: 0.14, hz: 320 },
      { t: 0.45, hz: 270 },
    ],
  },
  curious_chirp: {
    label: 'Curious Chirp?',
    duration_s: 0.55,
    envType: 'bell',
    attack_s: 0.03,
    decay_s: 0.15,
    quackiness: 0.45,
    brightness: 0.48,
    nasal: 0.45,
    am_rate_hz: 28,
    crackle: 0.0,
    contour: [
      { t: 0.0, hz: 250 },
      { t: 0.35, hz: 360 },
      { t: 0.55, hz: 460 },
    ],
  },
  sad_coo: {
    label: 'Sad Coo',
    duration_s: 1.2,
    envType: 'bell',
    attack_s: 0.08,
    decay_s: 0.45,
    quackiness: 0.25,
    brightness: 0.15,
    nasal: 0.35,
    am_rate_hz: 20,
    crackle: 0.0,
    contour: [
      { t: 0.0, hz: 310 },
      { t: 0.5, hz: 245 },
      { t: 1.2, hz: 175 },
    ],
  },
  angry_bark: {
    label: 'Angry Bark',
    duration_s: 0.38,
    envType: 'expdecay',
    attack_s: 0.004,
    decay_s: 0.22,
    quackiness: 1.0,
    brightness: 0.65,
    nasal: 0.9,
    am_rate_hz: 48,
    crackle: 0.12,
    contour: [
      { t: 0.0, hz: 430 },
      { t: 0.06, hz: 500 },
      { t: 0.38, hz: 230 },
    ],
  },
  excited_trill: {
    label: 'Excited Trill',
    duration_s: 0.95,
    envType: 'bell',
    attack_s: 0.02,
    decay_s: 0.18,
    quackiness: 0.7,
    brightness: 0.55,
    nasal: 0.6,
    am_rate_hz: 38,
    crackle: 0.03,
    contour: [
      { t: 0.0, hz: 280 },
      { t: 0.25, hz: 380 },
      { t: 0.5, hz: 330 },
      { t: 0.75, hz: 470 },
      { t: 0.95, hz: 540 },
    ],
  },
};

export const QuackSynthPanel: React.FC<QuackSynthPanelProps> = ({
  animationName,
  voiceSeed,
  onVoiceSeedChange,
  onAudioSynthesized,
  onApplyMouthSync,
}) => {
  const [presetKey, setPresetKey] = useState<string>('nod_quack');
  const [durationS, setDurationS] = useState<number>(0.45);
  const [envType, setEnvType] = useState<'expdecay' | 'bell'>('expdecay');
  const [attackS, setAttackS] = useState<number>(0.012);
  const [decayS, setDecayS] = useState<number>(0.28);
  const [quackiness, setQuackiness] = useState<number>(0.75);
  const [brightness, setBrightness] = useState<number>(0.35);
  const [nasal, setNasal] = useState<number>(0.6);
  const [amRateHz, setAmRateHz] = useState<number>(34);
  const [crackle, setCrackle] = useState<number>(0.02);
  const [contour, setContour] = useState<QuackContourPoint[]>(CONTOUR_PRESETS.nod_quack.contour);

  const [synthesizing, setSynthesizing] = useState(false);
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);
  const [lastEnvelope, setLastEnvelope] = useState<number[]>([]);
  const [engineLabel, setEngineLabel] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const applyPreset = (key: string) => {
    const p = CONTOUR_PRESETS[key];
    if (!p) return;
    setPresetKey(key);
    setDurationS(p.duration_s);
    setEnvType(p.envType);
    setAttackS(p.attack_s);
    setDecayS(p.decay_s);
    setQuackiness(p.quackiness);
    setBrightness(p.brightness);
    setNasal(p.nasal);
    setAmRateHz(p.am_rate_hz);
    setCrackle(p.crackle);
    setContour(p.contour.map((c) => ({ ...c })));
  };

  const handleSynthesize = async () => {
    setSynthesizing(true);
    setError(null);
    try {
      const safeName = (animationName || 'custom_quack').replace(/[^a-zA-Z0-9_-]/g, '_');
      const res = await fetch('/api/synth/quack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: safeName,
          seed: voiceSeed,
          duration_s: durationS,
          contour,
          envType,
          attack_s: attackS,
          decay_s: decayS,
          quackiness,
          brightness,
          nasal,
          am_rate_hz: amRateHz,
          crackle,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Synthesis failed');
      }
      const url = `${data.audioUrl}?t=${Date.now()}`;
      setLastAudioUrl(url);
      setLastEnvelope(data.mouth_envelope || []);
      setEngineLabel(data.engine || '');
      onAudioSynthesized({
        audioUrl: url,
        fileName: data.fileName,
        mouthEnvelope: data.mouth_envelope || [],
        durationS: data.duration_s || durationS,
      });
      // Immediately audition the synthesized quack
      const audio = new Audio(url);
      audio.play().catch(() => {});
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSynthesizing(false);
    }
  };

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-xl overflow-hidden">
      <div className="bg-neutral-800/30 px-4 py-3 border-b border-neutral-800 flex items-center justify-between">
        <h3 className="text-sm font-medium text-white flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-amber-400" /> Duck Voice Synth (`quack.py`)
        </h3>
        <span className="text-[11px] font-mono text-neutral-500">48 kHz WAV</span>
      </div>

      <div className="p-4 flex flex-col gap-3">
        {/* Preset buttons */}
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(CONTOUR_PRESETS).map(([k, p]) => (
            <button
              key={k}
              onClick={() => applyPreset(k)}
              className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                presetKey === k
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Seed + Duration */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-neutral-400 flex items-center justify-between">
              Voice Seed
              <button
                onClick={() => onVoiceSeedChange(Math.floor(Math.random() * 4_000_000_000))}
                className="text-teal-400 hover:text-teal-300 flex items-center gap-1"
                title="Random duck identity"
              >
                <RefreshCw className="w-3 h-3" /> Random
              </button>
            </label>
            <input
              type="number"
              value={voiceSeed}
              onChange={(e) => onVoiceSeedChange(parseInt(e.target.value, 10) || 4145077059)}
              className="bg-neutral-950 border border-neutral-800 rounded px-2.5 py-1 text-xs font-mono text-white focus:outline-none focus:border-amber-500"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-neutral-400">Duration (s): {durationS.toFixed(2)}</label>
            <input
              type="range"
              min={0.12}
              max={2.5}
              step={0.05}
              value={durationS}
              onChange={(e) => {
                const nextDur = parseFloat(e.target.value);
                const ratio = nextDur / Math.max(0.05, durationS);
                setDurationS(nextDur);
                setContour((pts) =>
                  pts.map((pt, idx) => ({
                    t: idx === pts.length - 1 ? nextDur : Number((pt.t * ratio).toFixed(2)),
                    hz: pt.hz,
                  }))
                );
              }}
              className="accent-amber-400"
            />
          </div>
        </div>

        {/* Timbre sliders */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <div>
            <div className="flex justify-between text-neutral-400 mb-0.5">
              <span>Quackiness</span>
              <span className="font-mono">{quackiness.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={quackiness}
              onChange={(e) => setQuackiness(parseFloat(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="flex justify-between text-neutral-400 mb-0.5">
              <span>Brightness</span>
              <span className="font-mono">{brightness.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={brightness}
              onChange={(e) => setBrightness(parseFloat(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="flex justify-between text-neutral-400 mb-0.5">
              <span>Nasal</span>
              <span className="font-mono">{nasal.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={nasal}
              onChange={(e) => setNasal(parseFloat(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="flex justify-between text-neutral-400 mb-0.5">
              <span>AM Buzz (Hz)</span>
              <span className="font-mono">{amRateHz}</span>
            </div>
            <input
              type="range"
              min={12}
              max={65}
              step={1}
              value={amRateHz}
              onChange={(e) => setAmRateHz(parseFloat(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
        </div>

        {/* Pitch contour points */}
        <div className="bg-neutral-950 border border-neutral-800 rounded-lg p-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-medium text-neutral-400">Pitch Contour (t s → Hz)</span>
            <button
              onClick={() =>
                setContour((pts) => [
                  ...pts,
                  { t: Number((durationS * 0.8).toFixed(2)), hz: 320 },
                ].sort((a, b) => a.t - b.t))
              }
              className="text-[11px] text-teal-400 hover:text-teal-300"
            >
              + Point
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {contour.map((pt, idx) => (
              <div key={idx} className="flex items-center gap-2 text-xs">
                <input
                  type="number"
                  step={0.05}
                  value={pt.t}
                  onChange={(e) =>
                    setContour((pts) =>
                      pts.map((c, i) => (i === idx ? { ...c, t: parseFloat(e.target.value) || 0 } : c))
                    )
                  }
                  className="w-16 bg-neutral-900 border border-neutral-800 rounded px-2 py-0.5 font-mono text-white"
                />
                <span className="text-neutral-500">s →</span>
                <input
                  type="number"
                  step={10}
                  value={pt.hz}
                  onChange={(e) =>
                    setContour((pts) =>
                      pts.map((c, i) => (i === idx ? { ...c, hz: parseFloat(e.target.value) || 200 } : c))
                    )
                  }
                  className="w-20 bg-neutral-900 border border-neutral-800 rounded px-2 py-0.5 font-mono text-amber-300"
                />
                <span className="text-neutral-500">Hz</span>
                {contour.length > 2 && (
                  <button
                    onClick={() => setContour((pts) => pts.filter((_, i) => i !== idx))}
                    className="ml-auto text-neutral-600 hover:text-red-400 text-[11px]"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-2">
          <button
            onClick={handleSynthesize}
            disabled={synthesizing}
            className="flex-1 bg-amber-500 hover:bg-amber-400 text-neutral-950 font-medium py-2 px-3 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {synthesizing ? 'Synthesizing...' : 'Synthesize & Preview Quack'}
          </button>
          <button
            onClick={() => onApplyMouthSync(lastEnvelope)}
            disabled={lastEnvelope.length === 0}
            className="bg-teal-500/20 hover:bg-teal-500/30 text-teal-300 border border-teal-500/40 font-medium py-2 px-3 rounded-lg text-xs flex items-center gap-1.5 transition-colors disabled:opacity-40"
            title="Apply the synthesized audio's 10 Hz amplitude envelope to your keyframes' mouth opening"
          >
            <Sparkles className="w-3.5 h-3.5" /> Sync Beak
          </button>
        </div>

        {error && <p className="text-xs text-red-400 font-mono">{error}</p>}

        {lastAudioUrl && (
          <div className="flex flex-col gap-1.5">
            <audio controls src={lastAudioUrl} className="w-full h-8" />
            {engineLabel && (
              <span className="text-[10px] font-mono text-neutral-500">
                Engine: {engineLabel} · {lastEnvelope.length} mouth envelope frames (0.1s)
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
