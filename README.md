# Microduck HRI Animator

Character-first Mac web app for creating expressive Human-Robot Interaction (HRI) animations and synthesized voices for **Pollen Robotics Microduck** — inspired by [`PaulTR/Open_Duck_Mini_Animator`](https://github.com/PaulTR/Open_Duck_Mini_Animator) and integrated with [`pollen-robotics/microduck_emotions`](https://github.com/pollen-robotics/microduck_emotions).

## Features
* **Official 14 Microduck Emotions:** Load, preview, and remix `sad`, `devastated`, `curious`, `mmh`, `yes`, `yes_fast`, `no`, `defiant`, `angry`, `mock`, `excited`, `impatient`, `laugh`, and `play_dead` (including their `.wav` sounds).
* **Native Microduck HRI Channels:** `neck`, `head_pitch`, `head_yaw`, `head_roll`, `body_pitch`, `body_z`, beak `mouth` (`0..1`), `skill` (`sit`, `ground_pick`, `kick_left`, `kick_right`), RGB face `flashlight`, and voice-bank `soundTag`.
* **Bezier Keyframe Timeline & Dual-View Rig Preview:** Live side + front animated Microduck rig updates in real time as you pose sliders or play back `linear`, `bezier`, `bezier_viscous`, or `bezier_clamped` timelines.
* **Built-In `quack.py` Voice Synthesizer:** Synthesize 48 kHz duck voices using Pollen's Rust-ported `Personality(seed)` RNG, preview in browser, and **Auto-Sync Beak Keyframes** from the audio envelope.
* **Native `robotd` Emotion Export:** Compiles resampled 10 Hz (`step_s: 0.1`, `voice_seed`) `<name>.json` + `<name>.wav` files ready for `/var/lib/robot/emotions/` on your Microduck, plus Python playback and `duckctl scp` deploy snippets.

## Prerequisites
* **Node.js ≥ 20** and **npm**
* **Python 3.11+** (optional `numpy` for the full `pollen_quack_py` synth; automatically falls back to a zero-dependency pure-Python synthesizer otherwise)
* Optional: clone [`pollen-robotics/microduck_emotions`](https://github.com/pollen-robotics/microduck_emotions) beside this repo (at `../microduck_emotions` or `../official/microduck_emotions`, or set `OFFICIAL_EMOTIONS_DIR`) to enable the 14 built-in presets and authentic `quack.py` engine.

## How to Start

### 1. Install & Run (Mock / Studio Mode — No Hardware Required)
```bash
npm install
npm run dev
```
Open **http://127.0.0.1:3100** in your browser.
- Leave **Mock Mode** checked and click **Connect** to test posing, timeline playback, voice synthesis, and JSON/WAV export immediately.

### 2. Connect to a Real Microduck (Live Puppeteering & Playback)
1. Start the companion local bridge (`microduck-gemini-live`'s `uv run microduck-hub`, default `http://127.0.0.1:8765`) and connect it to your Microduck over Hugging Face Rendezvous.
2. In the Animator top bar, uncheck **Mock Mode**, confirm `http://127.0.0.1:8765`, and click **Connect**.
3. Use **Read From Robot** to capture physical head poses, toggle **Live Puppet** to stream slider changes live, or press **Play** to run your animation on the robot.

### 3. Production Build
```bash
npm run lint
npm run build
npm start
```

## Optional Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3100` | HTTP server port |
| `OFFICIAL_EMOTIONS_DIR` | `../official/microduck_emotions` or `../microduck_emotions` | Path to cloned `pollen-robotics/microduck_emotions` |
| `ANIMATIONS_DIR` | `./animations` | Output directory for saved `<name>.json` + `<name>.wav` |
| `PYTHON_BIN` | auto-detected venv or `python3` | Python binary used to invoke `scripts/synth_quack.py` |

## Deploying Custom Emotions Directly onto Microduck
Click **Save to Library**, then copy the saved pair from `animations/<name>.json` and `animations/<name>.wav` onto your duck:
```bash
# Hold the face RESET pinhole 5 s to enable Wi-Fi SSH for 30 min, then:
duckctl scp animations/<name>.json animations/<name>.wav :/tmp/
duckctl ssh -- "sudo mkdir -p /var/lib/robot/emotions && sudo mv /tmp/<name>.json /tmp/<name>.wav /var/lib/robot/emotions/ && sudo systemctl restart robotd"
duckctl do <name>
```
