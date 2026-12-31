#!/usr/bin/env python3
"""CLI bridge for official/microduck_emotions/quack.py.

Reads JSON synth parameters from stdin, writes a 48 kHz mono 16-bit WAV file,
and prints JSON metadata including a 10 Hz (0.1s) normalized mouth envelope so
the Microduck HRI Animator can auto-sync beak keyframes to synthesized speech.
"""
from __future__ import annotations

import json
import math
import sys
import wave
from pathlib import Path

import os

ROOT = Path(__file__).resolve().parents[2]
_env_emotions = os.environ.get("OFFICIAL_EMOTIONS_DIR")
if _env_emotions:
    EMOTIONS_DIR = Path(_env_emotions)
elif (ROOT / "official" / "microduck_emotions").exists():
    EMOTIONS_DIR = ROOT / "official" / "microduck_emotions"
else:
    EMOTIONS_DIR = ROOT / "microduck_emotions"
if EMOTIONS_DIR.exists():
    sys.path.insert(0, str(EMOTIONS_DIR))

try:
    import numpy as np
except ImportError:
    np = None  # type: ignore[assignment]


def _pure_python_fallback(params: dict, out_path: Path) -> dict:
    """Pure-Python fallback synthesizer when numpy/scipy are not installed."""
    sr = 48_000
    dur = max(0.05, float(params.get("duration_s", 0.8)))
    n_samples = int(round(dur * sr))
    contour = params.get("contour") or [{"t": 0.0, "hz": 320.0}, {"t": dur, "hz": 240.0}]
    pts = sorted([(float(p["t"]), float(p["hz"])) for p in contour], key=lambda x: x[0])
    if len(pts) == 1:
        pts.append((dur, pts[0][1]))

    quackiness = float(params.get("quackiness", 0.65))
    brightness = float(params.get("brightness", 0.3))
    am_rate = float(params.get("am_rate_hz", 32.0))
    env_type = params.get("envType", "expdecay")
    attack_s = max(0.002, float(params.get("attack_s", 0.015)))
    decay_s = max(0.02, float(params.get("decay_s", dur * 0.55)))

    def interp_freq(t: float) -> float:
        if t <= pts[0][0]:
            return pts[0][1]
        if t >= pts[-1][0]:
            return pts[-1][1]
        for i in range(len(pts) - 1):
            t0, f0 = pts[i]
            t1, f1 = pts[i + 1]
            if t0 <= t <= t1:
                w = (t - t0) / max(t1 - t0, 1e-6)
                return f0 + (f1 - f0) * w
        return pts[-1][1]

    phase = 0.0
    raw = []
    peak = 1e-9
    for i in range(n_samples):
        t = i / sr
        f = interp_freq(t)
        phase += 2.0 * math.pi * f / sr
        val = (
            math.sin(phase)
            + (0.45 + 0.35 * brightness) * math.sin(2.0 * phase)
            + (0.25 + 0.25 * brightness) * math.sin(3.0 * phase)
        )
        am = 1.0 - (0.45 * quackiness) * (0.5 + 0.5 * math.sin(2.0 * math.pi * am_rate * t))
        if env_type == "bell":
            rel_start = max(dur - decay_s, 0.0)
            if t < attack_s:
                env = t / attack_s
            elif t > rel_start:
                env = max(0.0, 1.0 - (t - rel_start) / decay_s)
            else:
                env = 1.0
        else:
            env = min(1.0, t / attack_s) * math.exp(-max(0.0, t - attack_s) / decay_s)
        sample = val * am * env
        raw.append(sample)
        if abs(sample) > peak:
            peak = abs(sample)

    scale = 0.707 / peak
    pcm = bytearray()
    for s in raw:
        v = max(-32768, min(32767, int(s * scale * 32767.0)))
        pcm.extend(v.to_bytes(2, "little", signed=True))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(bytes(pcm))

    step_n = int(sr * 0.1)
    mouth_env = []
    for start in range(0, n_samples, step_n):
        chunk = raw[start : start + step_n]
        rms = math.sqrt(sum(c * c for c in chunk) / max(1, len(chunk)))
        mouth_env.append(round(min(1.0, (rms / peak) * 2.2), 3))

    return {
        "engine": "pure_python_fallback",
        "path": str(out_path),
        "sample_rate": sr,
        "duration_s": round(dur, 3),
        "seed": int(params.get("seed", 4145077059)),
        "mouth_envelope": mouth_env,
    }


def main() -> int:
    payload = json.loads(sys.stdin.read())
    out_path = Path(payload["output_path"])
    seed = int(payload.get("seed", 4145077059))
    dur = max(0.05, float(payload.get("duration_s", 0.8)))
    contour = payload.get("contour") or [{"t": 0.0, "hz": 320.0}, {"t": dur, "hz": 220.0}]
    contour_pts = [(float(p["t"]), float(p["hz"])) for p in contour]
    env_type = payload.get("envType", "expdecay")
    attack_s = float(payload.get("attack_s", 0.015))
    decay_s = float(payload.get("decay_s", dur * 0.5))

    if np is None:
        print(json.dumps(_pure_python_fallback(payload, out_path)))
        return 0

    try:
        import quack as q  # type: ignore[import-not-found]
    except Exception:
        print(json.dumps(_pure_python_fallback(payload, out_path)))
        return 0

    # If scipy is unavailable, patch pink_noise to a pure-numpy leaky integrator so quack.py works!
    try:
        import scipy.signal  # noqa: F401
    except ImportError:
        def _numpy_pink_noise(n, nrng):
            a = 0.985 ** (q.TUNED_SR / q.SR)
            white = nrng.standard_normal(n)
            out = np.empty(n, dtype=np.float64)
            acc = 0.0
            for i in range(n):
                acc = a * acc + white[i]
                out[i] = acc
            return out / (np.abs(out).max() + 1e-9)

        q.pink_noise = _numpy_pink_noise

    personality = q.Personality(seed)
    mods = {}
    for key in ("quackiness", "brightness", "nasal", "am_rate_hz"):
        if key in payload and payload[key] is not None:
            mods[key] = float(payload[key])

    env = ("bell", attack_s, decay_s) if env_type == "bell" else ("expdecay", attack_s, decay_s)
    sig = q.quack(
        personality,
        dur=dur,
        contour=contour_pts,
        env=env,
        mods=mods or None,
        crackle=float(payload.get("crackle", 0.0)),
        peak_dbfs=-3.0,
    )
    q.write_wav(out_path, sig, peak_dbfs=-3.0)

    # Compute 0.1 s RMS envelope normalized to 0..1 for mouth sync
    step_n = int(q.SR * 0.1)
    peak = float(np.max(np.abs(sig)) + 1e-9)
    mouth_env = []
    for start in range(0, len(sig), step_n):
        seg = sig[start : start + step_n]
        rms = float(np.sqrt(np.mean(seg * seg))) if len(seg) else 0.0
        level = min(1.0, max(0.0, (rms / peak) * 2.4))
        mouth_env.append(round(level if level > 0.08 else 0.0, 3))

    print(
        json.dumps(
            {
                "engine": "pollen_quack_py",
                "path": str(out_path),
                "sample_rate": q.SR,
                "duration_s": round(len(sig) / q.SR, 3),
                "seed": seed,
                "pitch_center_hz": round(personality.pitch_center_hz, 1),
                "mouth_envelope": mouth_env,
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
