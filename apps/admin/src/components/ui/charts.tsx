'use client';

import * as React from 'react';
import { cn } from '@/lib/cn';

interface VolumePoint {
  label: string;
  usdc: number;
  ngn: number;
}

export function VolumeAreaChart({ data, className }: { data: VolumePoint[]; className?: string }) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground">
        No settlement volume recorded in this window.
      </div>
    );
  }

  const maxVal = Math.max(...data.map((d) => d.usdc));
  const minVal = Math.min(...data.map((d) => d.usdc)) * 0.8;
  const range = maxVal - minVal || 1;

  const width = 640;
  const height = 180;
  const padding = 16;

  const points = data.map((d, i) => {
    const x = padding + (i / Math.max(data.length - 1, 1)) * (width - padding * 2);
    const y = height - padding - ((d.usdc - minVal) / range) * (height - padding * 2);
    return { x, y, ...d };
  });

  const pathD = points.reduce((acc, p, i) => {
    if (i === 0) return `M ${p.x} ${p.y}`;
    const prev = points[i - 1];
    const cx = (prev.x + p.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${p.y}, ${p.x} ${p.y}`;
  }, '');

  const areaD = `${pathD} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`;

  return (
    <div className={cn('relative w-full', className)}>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id="expoVolumeGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--accent))" stopOpacity="0.24" />
            <stop offset="100%" stopColor="hsl(var(--accent))" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((p, i) => {
          const y = height - padding - p * (height - padding * 2);
          return (
            <line
              key={i}
              x1={padding}
              y1={y}
              x2={width - padding}
              y2={y}
              stroke="currentColor"
              strokeOpacity="0.08"
            />
          );
        })}

        <path d={areaD} fill="url(#expoVolumeGradient)" />
        <path
          d={pathD}
          fill="none"
          stroke="hsl(var(--accent))"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {points.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={hoveredIdx === i ? 5 : 3.5}
            fill="hsl(var(--card))"
            stroke="hsl(var(--accent))"
            strokeWidth="2"
            className="cursor-pointer transition-all"
            onMouseEnter={() => setHoveredIdx(i)}
            onMouseLeave={() => setHoveredIdx(null)}
          />
        ))}
      </svg>

      <div className="flex justify-between px-2 text-[11px] font-mono text-muted-foreground mt-2 border-t border-border pt-2">
        {data.map((d, i) => (
          <span key={i} className={cn(hoveredIdx === i && 'text-foreground font-semibold')}>
            {d.label}
          </span>
        ))}
      </div>

      {hoveredIdx !== null && (
        <div className="absolute top-1 right-2 rounded-md border border-border bg-popover px-3 py-1.5 text-xs shadow-glow-sm">
          <p className="font-medium text-foreground">{data[hoveredIdx].label}</p>
          <p className="font-mono text-primary font-semibold">
            ${data[hoveredIdx].usdc.toLocaleString()} USDC · ₦{(data[hoveredIdx].ngn / 1_000_000).toFixed(2)}M
          </p>
        </div>
      )}
    </div>
  );
}
