export type InterpolationType = 'linear' | 'bezier' | 'bezier_viscous' | 'bezier_clamped';

export type FlashlightColor =
  | 'off'
  | 'white'
  | 'red'
  | 'green'
  | 'blue'
  | 'yellow'
  | 'cyan'
  | 'magenta';

export type SoundTag =
  | ''
  | 'chirp'
  | 'greet'
  | 'inquire'
  | 'alarm'
  | 'coo'
  | 'peck'
  | 'wheee'
  | 'bwep';

export type MicroduckSkill = null | 'sit' | 'ground_pick' | 'kick_left' | 'kick_right';

export interface PoseValues {
  /** Neck pitch delta from HOME (rad). Positive tilts neck forward/down. */
  neck: number;
  /** Head pitch delta from HOME (rad). Positive tilts beak down. */
  head_pitch: number;
  /** Head yaw delta from HOME (rad). Positive turns to duck's left. */
  head_yaw: number;
  /** Head roll delta from HOME (rad). */
  head_roll: number;
  /** Body pitch delta (rad). Positive bows forward. */
  body_pitch: number;
  /** Body z height delta (m). Negative crouches. */
  body_z: number;
  /** Beak opening: 0.0 closed, 1.0 fully open. */
  mouth: number;
}

export interface Keyframe extends PoseValues {
  id: string;
  label?: string;
  durationMs: number;
  pauseMs: number;
  interpolation: InterpolationType;
  skill: MicroduckSkill;
  flashlight: FlashlightColor;
  soundTag: SoundTag;
}

export interface NativeEmotionKeyframe {
  t: number;
  neck: number;
  head_pitch: number;
  head_yaw: number;
  head_roll: number;
  body_pitch: number;
  body_z: number;
  twist: [number, number, number];
  skill: string | null;
  soften: boolean;
  relax: boolean;
  mouth: number;
}

export interface NativeEmotionFile {
  step_s: number;
  voice_seed?: number;
  sound_at_s?: number;
  description?: string;
  keyframes: NativeEmotionKeyframe[];
}

export interface OfficialEmotionSummary {
  name: string;
  button: string;
  press: string;
  duration_s: number;
  description: string;
  keyframes: string;
  sounds: string[];
  sound_at_s: number;
  robot_note?: string;
}

export interface SavedAnimationSummary {
  name: string;
  duration_s: number;
  keyframeCount: number;
  hasAudio: boolean;
  soundFile?: string;
  description?: string;
}

export interface QuackContourPoint {
  t: number;
  hz: number;
}

export interface QuackSynthRequest {
  name: string;
  seed: number;
  duration_s: number;
  contour: QuackContourPoint[];
  envType: 'expdecay' | 'bell';
  attack_s: number;
  decay_s: number;
  quackiness: number;
  brightness: number;
  nasal: number;
  am_rate_hz: number;
  crackle: number;
}

export const DEFAULT_POSE: PoseValues = {
  neck: 0,
  head_pitch: 0,
  head_yaw: 0,
  head_roll: 0,
  body_pitch: 0,
  body_z: 0,
  mouth: 0,
};

export const JOINT_LIMITS: Record<
  keyof PoseValues,
  { min: number; max: number; step: number; unit: string; label: string }
> = {
  neck: { min: -0.9, max: 0.9, step: 0.01, unit: 'rad', label: 'Neck Pitch' },
  head_pitch: { min: -0.9, max: 0.9, step: 0.01, unit: 'rad', label: 'Head Pitch (+down)' },
  head_yaw: { min: -2.2, max: 2.2, step: 0.02, unit: 'rad', label: 'Head Yaw (+left)' },
  head_roll: { min: -0.35, max: 0.35, step: 0.01, unit: 'rad', label: 'Head Roll' },
  body_pitch: { min: -0.3, max: 0.35, step: 0.01, unit: 'rad', label: 'Body Pitch (+bow)' },
  body_z: { min: -0.05, max: 0.03, step: 0.002, unit: 'm', label: 'Body Z (-crouch)' },
  mouth: { min: 0, max: 1, step: 0.02, unit: '0..1', label: 'Beak Mouth' },
};
