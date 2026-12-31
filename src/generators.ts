import {
  DEFAULT_POSE,
  InterpolationType,
  Keyframe,
  NativeEmotionFile,
  NativeEmotionKeyframe,
  PoseValues,
} from './types';

export function easeT(t: number, interp: InterpolationType): number {
  const x = Math.max(0, Math.min(1, t));
  switch (interp) {
    case 'bezier':
      return x * x * (3 - 2 * x);
    case 'bezier_viscous':
      return x * x * x * (x * (x * 6 - 15) + 10);
    case 'bezier_clamped':
      return 1 - (1 - x) ** 3;
    case 'linear':
    default:
      return x;
  }
}

export function totalDurationMs(keyframes: Keyframe[]): number {
  return keyframes.reduce((sum, kf) => sum + Math.max(0, kf.durationMs) + Math.max(0, kf.pauseMs), 0);
}

/**
 * Samples the editor's Bezier keyframe sequence at an arbitrary timestamp `tMs`.
 */
export function sampleTimeline(
  keyframes: Keyframe[],
  tMs: number
): { pose: PoseValues; activeFrame: Keyframe | null; frameIndex: number } {
  if (keyframes.length === 0) {
    return { pose: { ...DEFAULT_POSE }, activeFrame: null, frameIndex: -1 };
  }

  let cursor = 0;
  let prev: PoseValues = { ...DEFAULT_POSE };

  for (let i = 0; i < keyframes.length; i++) {
    const kf = keyframes[i];
    const dur = Math.max(1, kf.durationMs);
    const pause = Math.max(0, kf.pauseMs);

    if (tMs <= cursor + dur) {
      const u = easeT((tMs - cursor) / dur, kf.interpolation);
      return {
        pose: {
          neck: prev.neck + (kf.neck - prev.neck) * u,
          head_pitch: prev.head_pitch + (kf.head_pitch - prev.head_pitch) * u,
          head_yaw: prev.head_yaw + (kf.head_yaw - prev.head_yaw) * u,
          head_roll: prev.head_roll + (kf.head_roll - prev.head_roll) * u,
          body_pitch: prev.body_pitch + (kf.body_pitch - prev.body_pitch) * u,
          body_z: prev.body_z + (kf.body_z - prev.body_z) * u,
          mouth: prev.mouth + (kf.mouth - prev.mouth) * u,
        },
        activeFrame: kf,
        frameIndex: i,
      };
    }
    cursor += dur;
    prev = {
      neck: kf.neck,
      head_pitch: kf.head_pitch,
      head_yaw: kf.head_yaw,
      head_roll: kf.head_roll,
      body_pitch: kf.body_pitch,
      body_z: kf.body_z,
      mouth: kf.mouth,
    };

    if (tMs <= cursor + pause) {
      return { pose: prev, activeFrame: kf, frameIndex: i };
    }
    cursor += pause;
  }

  const last = keyframes[keyframes.length - 1];
  return { pose: prev, activeFrame: last, frameIndex: keyframes.length - 1 };
}

/**
 * Resamples the editor keyframes into the exact 0.1 s format parsed by
 * `official/microduck/robotd/src/emotion.rs` (`/var/lib/robot/emotions/<name>.json`).
 */
export function compileNativeEmotion(
  keyframes: Keyframe[],
  options: { voiceSeed?: number; description?: string; stepS?: number } = {}
): NativeEmotionFile {
  const stepS = options.stepS ?? 0.1;
  const totalS = Math.max(stepS, totalDurationMs(keyframes) / 1000);
  const count = Math.ceil(totalS / stepS) + 1;

  // Record the earliest timestamp where a keyframe asks for skill="sit"
  let sitTimestamp: number | null = null;
  let acc = 0;
  for (const kf of keyframes) {
    if (kf.skill === 'sit' && sitTimestamp === null) {
      sitTimestamp = acc;
    }
    acc += (Math.max(0, kf.durationMs) + Math.max(0, kf.pauseMs)) / 1000;
  }

  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const out: NativeEmotionKeyframe[] = [];

  for (let i = 0; i < count; i++) {
    const t = Math.round(i * stepS * 1000) / 1000;
    const { pose } = sampleTimeline(keyframes, t * 1000);
    const triggerSit =
      sitTimestamp !== null && Math.abs(t - sitTimestamp) < stepS * 0.51 ? 'sit' : null;
    out.push({
      t,
      neck: round3(pose.neck),
      head_pitch: round3(pose.head_pitch),
      head_yaw: round3(pose.head_yaw),
      head_roll: round3(pose.head_roll),
      body_pitch: round3(pose.body_pitch),
      body_z: round3(pose.body_z),
      twist: [0, 0, 0],
      skill: triggerSit,
      soften: false,
      relax: false,
      mouth: Math.max(0, Math.min(1, round3(pose.mouth))),
    });
  }

  const file: NativeEmotionFile = {
    step_s: stepS,
    keyframes: out,
  };
  if (options.voiceSeed) {
    file.voice_seed = options.voiceSeed;
  }
  if (options.description) {
    file.description = options.description;
  }
  return file;
}

/**
 * Converts a 0.1 s official Microduck emotion file into editable Bezier keyframes
 * (grouping redundant flat steps while keeping peaks and mouth transitions crisp).
 */
export function importNativeEmotionToKeyframes(native: NativeEmotionFile): Keyframe[] {
  const src = native.keyframes || [];
  if (src.length === 0) return [];

  const result: Keyframe[] = [];
  let prevT = 0;

  for (let i = 0; i < src.length; i++) {
    const k = src[i];
    const isEdge = i === 0 || i === src.length - 1;
    const hasSkill = Boolean(k.skill);
    let keep = isEdge || hasSkill;

    if (!keep && result.length > 0) {
      const prev = src[i - 1];
      const next = src[i + 1];
      const channels: Array<keyof PoseValues> = [
        'neck',
        'head_pitch',
        'head_yaw',
        'head_roll',
        'body_pitch',
        'body_z',
        'mouth',
      ];
      // Keep points where slope changes significantly or every 0.3s max
      const dtSinceLast = k.t - prevT;
      if (dtSinceLast >= 0.3) {
        keep = true;
      } else {
        for (const ch of channels) {
          const vPrev = Number(prev[ch] ?? 0);
          const vCur = Number(k[ch] ?? 0);
          const vNext = Number(next[ch] ?? 0);
          const d1 = vCur - vPrev;
          const d2 = vNext - vCur;
          if (Math.abs(d1 - d2) > 0.045) {
            keep = true;
            break;
          }
        }
      }
    }

    if (keep) {
      const durMs = i === 0 ? 100 : Math.max(50, Math.round((k.t - prevT) * 1000));
      prevT = k.t;
      result.push({
        id: `imp-${i}-${Math.random().toString(36).slice(2, 7)}`,
        label: k.skill ? `t=${k.t.toFixed(1)}s (${k.skill})` : `t=${k.t.toFixed(1)}s`,
        durationMs: durMs,
        pauseMs: 0,
        interpolation: 'bezier',
        neck: Number(k.neck ?? 0),
        head_pitch: Number(k.head_pitch ?? 0),
        head_yaw: Number(k.head_yaw ?? 0),
        head_roll: Number(k.head_roll ?? 0),
        body_pitch: Number(k.body_pitch ?? 0),
        body_z: Number(k.body_z ?? 0),
        mouth: Number(k.mouth ?? 0),
        skill: k.skill === 'sit' ? 'sit' : null,
        flashlight: 'off',
        soundTag: '',
      });
    }
  }
  return result;
}

export function generatePythonPlaybackScript(name: string): string {
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'custom_emotion';
  return `#!/usr/bin/env python3
"""Replay a Microduck HRI Animator emotion live over the local Microduck Hub Bridge
(or directly via HF Rendezvous JSON-RPC).

Usage:
    python3 play_${safe}.py animations/${safe}.json --bridge http://127.0.0.1:8765
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
from pathlib import Path


def rpc(bridge_url: str, method: str, params: dict) -> None:
    req = urllib.request.Request(
        f"{bridge_url.rstrip('/')}/api/rpc",
        data=json.dumps({"method": method, "params": params}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        resp.read()


def play_native_emotion(json_path: Path, bridge_url: str, hz: float = 20.0) -> None:
    data = json.loads(json_path.read_text())
    keys = data["keyframes"]
    if not keys:
        return
    total_s = keys[-1]["t"]
    t0 = time.monotonic()
    dt = 1.0 / hz
    sit_sent = False

    while True:
        elapsed = time.monotonic() - t0
        if elapsed > total_s:
            break
        # Find bracketing keyframes
        a = keys[0]
        b = keys[-1]
        for i in range(len(keys) - 1):
            if keys[i]["t"] <= elapsed <= keys[i + 1]["t"]:
                a, b = keys[i], keys[i + 1]
                break
        span = max(b["t"] - a["t"], 1e-6)
        w = max(0.0, min(1.0, (elapsed - a["t"]) / span))
        lerp = lambda k: a.get(k, 0.0) + (b.get(k, 0.0) - a.get(k, 0.0)) * w

        if not sit_sent and a.get("skill") == "sit":
            rpc(bridge_url, "robot.do", {"skill": "sit_toggle"})
            sit_sent = True

        rpc(bridge_url, "robot.head", {
            "neck_pitch": lerp("neck"),
            "head_pitch": lerp("head_pitch"),
            "head_yaw": lerp("head_yaw"),
            "head_roll": lerp("head_roll"),
            "alpha": 0.45,
        })
        rpc(bridge_url, "robot.pose", {
            "z": lerp("body_z"),
            "roll": 0.0,
            "pitch": lerp("body_pitch"),
            "active": True,
        })
        rpc(bridge_url, "robot.mouth", {"open": max(0.0, min(1.0, lerp("mouth")))})
        time.sleep(dt)

    # Return cleanly to neutral
    rpc(bridge_url, "robot.head", {"neck_pitch": 0, "head_pitch": 0, "head_yaw": 0, "head_roll": 0})
    rpc(bridge_url, "robot.pose", {"z": 0, "roll": 0, "pitch": 0, "active": False})
    rpc(bridge_url, "robot.mouth", {"open": 0})


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("json_file", type=Path)
    p.add_argument("--bridge", default="http://127.0.0.1:8765")
    args = p.parse_args()
    play_native_emotion(args.json_file, args.bridge)
`;
}

export function generateDeployInstructions(name: string, hasVoiceSeed: boolean): string {
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'custom_emotion';
  return `# Deploy "${safe}" natively onto your Microduck

Microduck's \`robotd\` reads custom emotions directly from \`/var/lib/robot/emotions/\`.
${
  hasVoiceSeed
    ? 'Because this file includes "voice_seed", your duck will automatically re-voice the .wav into its OWN personal voice on startup!'
    : 'Because no voice_seed is set, your duck will play the .wav file verbatim.'
}

## 1. Enable Wi-Fi SSH on your Microduck (shipping OS)
Hold the face RESET pinhole for 5 seconds until the duck honks and the network LED blinks blue (opens SSH on Wi-Fi for 30 minutes).

## 2. Copy the emotion files onto your robot via duckctl
duckctl scp animations/${safe}.json animations/${safe}.wav :/tmp/
duckctl ssh -- "sudo mkdir -p /var/lib/robot/emotions && sudo mv /tmp/${safe}.json /tmp/${safe}.wav /var/lib/robot/emotions/ && sudo systemctl restart robotd"

## 3. Trigger it from CLI, Gamepad, or Gemini Live!
# Run via CLI / BLE:
duckctl do ${safe}

# Bind to a gamepad button (e.g. X):
duckctl ssh -- sudo robotctl pad bind x ${safe}

# Or trigger directly from microduck-gemini-live:
# Gemini Live automatically discovers every saved animation in microduck-animator/animations/
# and exposes trigger_emotion(name="${safe}")!
`;
}
