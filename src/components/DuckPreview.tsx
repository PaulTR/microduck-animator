import React from 'react';
import { FlashlightColor, MicroduckSkill, PoseValues } from '../types';

interface DuckPreviewProps {
  pose: PoseValues;
  flashlight: FlashlightColor;
  skill: MicroduckSkill;
  isPlaying: boolean;
}

const FLASHLIGHT_HEX: Record<FlashlightColor, string> = {
  off: 'transparent',
  white: '#f8fafc',
  red: '#ef4444',
  green: '#22c55e',
  blue: '#3b82f6',
  yellow: '#facc15',
  cyan: '#22d3ee',
  magenta: '#e879f9',
};

export const DuckPreview: React.FC<DuckPreviewProps> = ({
  pose,
  flashlight,
  skill,
  isPlaying,
}) => {
  const radToDeg = (r: number) => (r * 180) / Math.PI;
  const bodyZPx = -pose.body_z * 900 + (skill === 'sit' ? 28 : 0);
  const bodyPitchDeg = radToDeg(pose.body_pitch);
  const neckDeg = radToDeg(pose.neck);
  const headPitchDeg = radToDeg(pose.head_pitch);
  const headYawDeg = radToDeg(pose.head_yaw);
  const headRollDeg = radToDeg(pose.head_roll);
  const jawAngleDeg = pose.mouth * 34;

  // Front view yaw shift projection
  const yawOffsetX = Math.sin(pose.head_yaw) * 26;
  const yawScaleX = Math.max(0.45, Math.cos(pose.head_yaw * 0.65));
  const ledColor = FLASHLIGHT_HEX[flashlight];

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
            Live Microduck Rig Preview
          </span>
          {isPlaying && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-400 animate-pulse">
              PLAYING
            </span>
          )}
          {skill === 'sit' && (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400">
              SEATED
            </span>
          )}
        </div>
        <span className="text-[11px] font-mono text-neutral-500">
          beak {(pose.mouth * 100).toFixed(0)}% · yaw {headYawDeg.toFixed(0)}°
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* SIDE VIEW */}
        <div className="bg-neutral-950 rounded-lg border border-neutral-800/80 p-2 relative">
          <span className="absolute top-2 left-2.5 text-[10px] font-mono text-neutral-500">
            SIDE PROFILE
          </span>
          <svg viewBox="0 0 220 200" className="w-full h-44">
            {/* Floor */}
            <line x1="15" y1="178" x2="205" y2="178" stroke="#262626" strokeWidth="2" />
            <line
              x1="35"
              y1="178"
              x2="185"
              y2="178"
              stroke="#14b8a6"
              strokeOpacity="0.2"
              strokeWidth="1"
            />

            {/* Feet & legs */}
            <g transform={`translate(105, 176)`}>
              {/* Foot */}
              <rect x="-14" y="-6" width="36" height="6" rx="3" fill="#f59e0b" />
              {/* Lower leg */}
              <line
                x1="0"
                y1="-6"
                x2={skill === 'sit' ? -14 : -4}
                y2={-38 + bodyZPx * 0.55}
                stroke="#737373"
                strokeWidth="7"
                strokeLinecap="round"
              />
              {/* Upper leg */}
              <line
                x1={skill === 'sit' ? -14 : -4}
                y1={-38 + bodyZPx * 0.55}
                x2="0"
                y2={-66 + bodyZPx}
                stroke="#a3a3a3"
                strokeWidth="8"
                strokeLinecap="round"
              />

              {/* Trunk / Body */}
              <g transform={`translate(0, ${-68 + bodyZPx}) rotate(${bodyPitchDeg})`}>
                <rect x="-26" y="-26" width="50" height="36" rx="14" fill="#e5e5e5" stroke="#525252" strokeWidth="2" />
                <circle cx="0" cy="-6" r="5" fill="#404040" />

                {/* Neck pivot */}
                <g transform={`translate(8, -22) rotate(${neckDeg})`}>
                  <line x1="0" y1="0" x2="4" y2="-28" stroke="#525252" strokeWidth="9" strokeLinecap="round" />

                  {/* Head pivot */}
                  <g transform={`translate(4, -28) rotate(${headPitchDeg})`}>
                    {/* Head shell */}
                    <rect x="-22" y="-20" width="44" height="30" rx="12" fill="#f5f5f5" stroke="#525252" strokeWidth="2" />
                    {/* Eye */}
                    <circle cx="9" cy="-8" r="4.5" fill="#171717" />
                    <circle cx="10.5" cy="-9.5" r="1.4" fill="#ffffff" />

                    {/* Flashlight LED glow */}
                    {flashlight !== 'off' && (
                      <>
                        <circle cx="22" cy="-5" r="4" fill={ledColor} />
                        <polygon
                          points="24,-8 72,-22 72,12 24,-2"
                          fill={ledColor}
                          fillOpacity="0.18"
                        />
                      </>
                    )}

                    {/* Upper beak */}
                    <path d="M 20 -2 L 48 1 L 46 7 L 20 6 Z" fill="#f59e0b" stroke="#b45309" strokeWidth="1" />
                    {/* Articulated lower jaw / beak */}
                    <g transform={`translate(20, 6) rotate(${jawAngleDeg})`}>
                      <path d="M 0 0 L 25 1 L 23 6 L 0 5 Z" fill="#d97706" stroke="#92400e" strokeWidth="1" />
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </svg>
        </div>

        {/* FRONT VIEW */}
        <div className="bg-neutral-950 rounded-lg border border-neutral-800/80 p-2 relative">
          <span className="absolute top-2 left-2.5 text-[10px] font-mono text-neutral-500">
            FRONT VIEW
          </span>
          <svg viewBox="0 0 220 200" className="w-full h-44">
            <line x1="15" y1="178" x2="205" y2="178" stroke="#262626" strokeWidth="2" />

            <g transform="translate(110, 176)">
              {/* Left & Right Feet */}
              <rect x="-32" y="-6" width="22" height="6" rx="3" fill="#f59e0b" />
              <rect x="10" y="-6" width="22" height="6" rx="3" fill="#f59e0b" />
              {/* Legs */}
              <line x1="-21" y1="-6" x2="-19" y2={-64 + bodyZPx} stroke="#a3a3a3" strokeWidth="7" strokeLinecap="round" />
              <line x1="21" y1="-6" x2="19" y2={-64 + bodyZPx} stroke="#a3a3a3" strokeWidth="7" strokeLinecap="round" />

              {/* Body */}
              <g transform={`translate(0, ${-68 + bodyZPx})`}>
                <rect x="-28" y="-26" width="56" height="36" rx="14" fill="#e5e5e5" stroke="#525252" strokeWidth="2" />
                {/* Neck */}
                <line x1="0" y1="-26" x2={yawOffsetX * 0.2} y2="-52" stroke="#525252" strokeWidth="10" strokeLinecap="round" />

                {/* Head (roll + yaw projection + pitch shift) */}
                <g
                  transform={`translate(${yawOffsetX * 0.35}, ${-52 + Math.sin(pose.head_pitch) * 10}) rotate(${headRollDeg})`}
                >
                  <rect
                    x={-26 * yawScaleX}
                    y="-22"
                    width={52 * yawScaleX}
                    height="32"
                    rx="12"
                    fill="#f5f5f5"
                    stroke="#525252"
                    strokeWidth="2"
                  />
                  {/* Eyes */}
                  <circle cx={(-11 + yawOffsetX * 0.35) * yawScaleX} cy="-8" r="4" fill="#171717" />
                  <circle cx={(11 + yawOffsetX * 0.35) * yawScaleX} cy="-8" r="4" fill="#171717" />

                  {/* Flashlight LED */}
                  {flashlight !== 'off' && (
                    <circle
                      cx={yawOffsetX * 0.35}
                      cy="-14"
                      r="5"
                      fill={ledColor}
                      stroke="#ffffff"
                      strokeWidth="1"
                    />
                  )}

                  {/* Upper Beak */}
                  <rect
                    x={-14 * yawScaleX + yawOffsetX * 0.4}
                    y="-1"
                    width={28 * yawScaleX}
                    height="7"
                    rx="3"
                    fill="#f59e0b"
                  />
                  {/* Lower Beak drops open with mouth */}
                  <rect
                    x={-12 * yawScaleX + yawOffsetX * 0.4}
                    y={6 + pose.mouth * 11}
                    width={24 * yawScaleX}
                    height="6"
                    rx="3"
                    fill="#d97706"
                  />
                </g>
              </g>
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
};
