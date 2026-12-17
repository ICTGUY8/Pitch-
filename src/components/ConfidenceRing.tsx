import React from 'react';

interface ConfidenceRingProps {
  value: number; // 0..1
  size?: number;
  label?: string;
}

export const ConfidenceRing: React.FC<ConfidenceRingProps> = ({
  value,
  size = 56,
  label = 'Index',
}) => {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const strokeWidth = 4;
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div
      className="inline-flex flex-col items-center gap-0.5 shrink-0"
      title={`${pct}% model calibration score`}
    >
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          {/* Outer precision tick track */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius + 2.5}
            fill="none"
            stroke="var(--ring-track)"
            strokeWidth="1"
            strokeDasharray="2 3"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--ring-track)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute flex flex-col items-center leading-none">
          <span className="font-mono-num text-[11px] font-extrabold text-[var(--text-primary)]">
            {pct}
          </span>
          <span className="text-[7.5px] font-mono-num uppercase text-[var(--text-muted)]">%</span>
        </div>
      </div>
      {label && (
        <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </span>
      )}
    </div>
  );
};
