import { useEffect, useId, useState } from 'react';
import { scoreTone } from '../../lib/format';

/** Radial gauge from 0 to 100 that sweeps to its value. */
export function ScoreRing({ score, size = 148, stroke = 11 }: { score: number; size?: number; stroke?: number }) {
  const gradientId = useId();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(score));
    return () => cancelAnimationFrame(frame);
  }, [score]);

  const { from, to, label } = scoreTone(score);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const circle = { cx: size / 2, cy: size / 2, r: radius, fill: 'none', strokeWidth: stroke };

  return (
    <div
      role="img"
      aria-label={`Privacy score ${score} out of 100: ${label}`}
      className="relative shrink-0"
      style={{ width: size, height: size }}
    >
      <div className="absolute inset-3 rounded-full opacity-25 blur-2xl" style={{ background: to }} />
      <svg width={size} height={size} className="relative -rotate-90">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle {...circle} stroke="rgb(255 255 255 / 0.07)" />
        <circle
          {...circle}
          stroke={`url(#${gradientId})`}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - shown / 100)}
          // A round cap would leave a dot at zero.
          opacity={shown > 0 ? 1 : 0}
          style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[40px] leading-none font-semibold tracking-tight tabular-nums">{score}</span>
        <span className="mt-1.5 text-[11px] text-faint tabular-nums">out of 100</span>
      </div>
    </div>
  );
}
