'use client';

import * as React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { formatNGN, formatUSDC } from '@/lib/format';
import { ChartSkeleton } from './skeleton';

// ─── TINY 7-POINT SPARKLINE (KPI cards, payout rails, infra latency) ───
export function Sparkline({
  data,
  tone = 'success',
  width = 64,
  height = 22,
  className,
  label = 'Trend sparkline',
}: {
  data: number[];
  tone?: 'success' | 'warning' | 'destructive' | 'muted';
  width?: number;
  height?: number;
  className?: string;
  label?: string;
}) {
  if (!data || data.length < 2) return null;

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pad = 2;
  const points = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / range) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const strokeColor = {
    success: 'hsl(var(--success))',
    warning: 'hsl(var(--warning))',
    destructive: 'hsl(var(--destructive))',
    muted: 'hsl(var(--muted-foreground))',
  }[tone];

  const lastPoint = points[points.length - 1].split(',');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className={cn('shrink-0 overflow-visible', className)}
    >
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points.join(' ')}
      />
      <circle
        cx={lastPoint[0]}
        cy={lastPoint[1]}
        r="2"
        fill={strokeColor}
      />
    </svg>
  );
}

// ─── DASHBOARD VOLUME AREA CHART (honest available range, optional prior period) ─
export interface VolumePoint {
  label: string;
  usdc: number;
  ngn: number;
  prevNgn?: number;
}

function ChartEmptyBaseline({
  message,
  height = 220,
}: {
  message: string;
  height?: number;
}) {
  return (
    <div
      style={{ height }}
      className="relative flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/15 px-4 text-center"
    >
      <div className="w-full border-t border-dashed border-border/80 absolute top-1/2 left-0" />
      <span className="relative z-10 rounded-md bg-card px-3 py-1.5 text-[11.5px] font-mono text-muted-foreground border border-border">
        {message}
      </span>
    </div>
  );
}

export function VolumeAreaChart({
  data,
  loading = false,
  className,
  period: controlledPeriod,
  onPeriodChange,
}: {
  data: VolumePoint[];
  loading?: boolean;
  className?: string;
  period?: '7d' | '30d' | '90d';
  onPeriodChange?: (p: '7d' | '30d' | '90d') => void;
}) {
  const reduced = useReducedMotion();
  const period = controlledPeriod ?? '7d';

  const series = React.useMemo(
    () =>
      (data || []).map((p) => ({
        label: p.label,
        usdc: Number.isFinite(p.usdc) ? p.usdc : 0,
        ngn: Number.isFinite(p.ngn) ? p.ngn : 0,
        ...(typeof p.prevNgn === 'number' && Number.isFinite(p.prevNgn)
          ? { prevNgn: p.prevNgn }
          : {}),
      })),
    [data]
  );

  const hasPriorSeries = React.useMemo(
    () => series.some((p) => typeof p.prevNgn === 'number'),
    [series]
  );

  if (loading) return <ChartSkeleton height={232} />;

  return (
    <div className={cn('w-full space-y-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4 text-[11px] font-mono text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              Settlement volume ({series.length > 0 ? `${series.length}d` : period})
            </span>
          </span>
          {hasPriorSeries && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 border-t border-dashed border-muted-foreground" />
              <span>Prior period</span>
            </span>
          )}
        </div>

        {onPeriodChange ? (
          <div
            role="group"
            aria-label="Volume time range"
            className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
          >
            {(['7d', '30d', '90d'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onPeriodChange(p)}
                className={cn(
                  'rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  period === p
                    ? 'bg-secondary text-foreground font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {p}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-mono text-[10.5px] text-muted-foreground">
            Last {series.length || 7} days
          </span>
        )}
      </div>

      {series.length === 0 ? (
        <ChartEmptyBaseline message="No settlement volume recorded in this window." height={224} />
      ) : (
        <div
          className="h-[224px] w-full"
          role="img"
          aria-label={`Daily settlement volume chart for last ${series.length} days`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="kudiVolumeEmerald" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--success))" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="hsl(var(--success))" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke="hsl(var(--border))"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11, fontFamily: 'var(--font-space-mono)' }}
                dy={6}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={54}
                tickFormatter={(v: number) => formatNGN(v, { compact: true })}
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10.5, fontFamily: 'var(--font-space-mono)' }}
              />
              <Tooltip
                cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3', strokeOpacity: 0.6 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const point = payload[0]?.payload as VolumePoint | undefined;
                  if (!point) return null;
                  return (
                    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-[11px] font-mono shadow-popover space-y-1">
                      <p className="font-bold text-foreground">{label}</p>
                      <p className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">
                        {formatNGN(point.ngn)}
                      </p>
                      <p className="text-muted-foreground tabular-nums">
                        {formatUSDC(point.usdc)} USDC
                      </p>
                      {typeof point.prevNgn === 'number' && (
                        <p className="text-[10px] text-muted-foreground border-t border-border pt-1 tabular-nums">
                          Prior: {formatNGN(point.prevNgn, { compact: true })}
                        </p>
                      )}
                    </div>
                  );
                }}
              />
              {hasPriorSeries && (
                <Area
                  type="monotone"
                  dataKey="prevNgn"
                  stroke="hsl(var(--muted-foreground))"
                  strokeOpacity={0.5}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  fill="none"
                  isAnimationActive={!reduced}
                  animationDuration={600}
                />
              )}
              <Area
                type="monotone"
                dataKey="ngn"
                stroke="hsl(var(--success))"
                strokeWidth={2}
                fill="url(#kudiVolumeEmerald)"
                activeDot={{ r: 4, fill: 'hsl(var(--card))', stroke: 'hsl(var(--success))', strokeWidth: 2 }}
                isAnimationActive={!reduced}
                animationDuration={600}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ─── FX RATE HISTORY CHART (1h/6h/24h + spread band + override marker) ──
export interface RateHistoryPoint {
  time: string;
  bidRate: number;
  askRate: number;
  blendedRate: number;
  isOverride?: boolean;
}

export function RateHistoryChart({
  history,
  isOverridden = false,
  overrideRate,
  loading = false,
  className,
}: {
  history: Array<{
    source: string;
    bidRate: number;
    askRate: number;
    blendedRate: number;
    createdAt: string;
  }>;
  isOverridden?: boolean;
  overrideRate?: number;
  loading?: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [windowRange, setWindowRange] = React.useState<'1h' | '6h' | '24h' | 'all'>('24h');

  const points = React.useMemo(() => {
    if (!history || history.length === 0) return [];
    const sorted = [...history]
      .filter((row) => row && row.createdAt)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const hoursMap: Record<'1h' | '6h' | '24h', number> = { '1h': 1, '6h': 6, '24h': 24 };
    const filtered =
      windowRange === 'all'
        ? sorted
        : sorted.filter((row) => {
            const ts = new Date(row.createdAt).getTime();
            if (Number.isNaN(ts)) return false;
            return ts >= Date.now() - hoursMap[windowRange] * 3_600_000;
          });

    return filtered.map((row) => {
      const d = new Date(row.createdAt);
      const hh = Number.isNaN(d.getTime()) ? '' : String(d.getHours()).padStart(2, '0');
      const mm = Number.isNaN(d.getTime()) ? '' : String(d.getMinutes()).padStart(2, '0');
      const low = Math.min(row.bidRate, row.askRate);
      const high = Math.max(row.bidRate, row.askRate);
      return {
        time: hh ? `${hh}:${mm}` : row.createdAt.slice(11, 16),
        bidRate: low,
        askRate: high,
        spreadBand: [low, high] as [number, number],
        blendedRate: row.blendedRate,
        source: row.source,
      };
    });
  }, [history, windowRange]);

  if (loading) return <ChartSkeleton height={230} />;

  const lastPoint = points[points.length - 1];

  return (
    <div className={cn('w-full space-y-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>Blended Spend</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-amber-500" />
            <span>Ask</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-muted-foreground" />
            <span>Bid</span>
          </span>
          {isOverridden && (
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              <span>Manual Override</span>
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="Rate history window"
          className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
        >
          {(['1h', '6h', '24h', 'all'] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindowRange(w)}
              className={cn(
                'rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                windowRange === w
                  ? 'bg-secondary text-foreground font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {w === 'all' ? 'All' : w}
            </button>
          ))}
        </div>
      </div>

      {points.length === 0 ? (
        <ChartEmptyBaseline
          message={
            history.length > 0 && windowRange !== 'all'
              ? `No RateFeedLog snapshots recorded in the last ${windowRange}. Select "All" to inspect older readings.`
              : 'No RateFeedLog snapshots recorded in this window.'
          }
          height={220}
        />
      ) : (
        <div className="h-[224px] w-full" role="img" aria-label={`FX rate history over ${windowRange}`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="kudiSpreadBand" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--warning))" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="hsl(var(--warning))" stopOpacity={0.04} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11, fontFamily: 'var(--font-space-mono)' }}
                dy={6}
              />
              <YAxis
                domain={['dataMin - 2', 'dataMax + 2']}
                axisLine={false}
                tickLine={false}
                width={58}
                tickFormatter={(v: number) => `₦${v.toFixed(0)}`}
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10.5, fontFamily: 'var(--font-space-mono)' }}
              />
              <Tooltip
                cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3', strokeOpacity: 0.6 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as {
                    bidRate: number;
                    askRate: number;
                    blendedRate: number;
                    source: string;
                  };
                  return (
                    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-[11px] font-mono shadow-popover space-y-1">
                      <p className="font-bold text-foreground">{label} · {row.source}</p>
                      <p className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">
                        Spend: ₦{row.blendedRate.toFixed(2)}
                      </p>
                      <p className="text-amber-700 dark:text-amber-400 tabular-nums">
                        Ask: ₦{row.askRate.toFixed(2)}
                      </p>
                      <p className="text-muted-foreground tabular-nums">
                        Bid: ₦{row.bidRate.toFixed(2)}
                      </p>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="spreadBand"
                stroke="none"
                fill="url(#kudiSpreadBand)"
                isAnimationActive={!reduced}
                animationDuration={600}
              />
              <Line
                type="monotone"
                dataKey="bidRate"
                stroke="hsl(var(--muted-foreground))"
                strokeWidth={1.5}
                strokeDasharray="3 3"
                dot={false}
                isAnimationActive={!reduced}
                animationDuration={600}
              />
              <Line
                type="monotone"
                dataKey="askRate"
                stroke="hsl(var(--warning))"
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={!reduced}
                animationDuration={600}
              />
              <Line
                type="monotone"
                dataKey="blendedRate"
                stroke="hsl(var(--success))"
                strokeWidth={2.2}
                dot={{ r: 3, fill: 'hsl(var(--card))', stroke: 'hsl(var(--success))', strokeWidth: 1.5 }}
                activeDot={{ r: 5 }}
                isAnimationActive={!reduced}
                animationDuration={600}
              />
              {isOverridden && overrideRate && (
                <ReferenceLine
                  y={overrideRate}
                  stroke="hsl(var(--warning))"
                  strokeDasharray="4 4"
                />
              )}
              {isOverridden && lastPoint && overrideRate && (
                <ReferenceDot
                  x={lastPoint.time}
                  y={overrideRate}
                  r={5}
                  fill="hsl(var(--warning))"
                  stroke="hsl(var(--card))"
                  strokeWidth={2}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ─── SEGMENTED DISTRIBUTION BAR (Sweeps, Tiers, Tx Status, Rail Pools) ──
export interface DistributionSegment {
  key: string;
  label: string;
  value: number;
  displayValue?: string;
  tone: 'success' | 'warning' | 'destructive' | 'muted' | 'primary';
}

export function SegmentedDistributionBar({
  segments,
  ariaLabel,
  className,
}: {
  segments: DistributionSegment[];
  ariaLabel: string;
  className?: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);

  const barTone = {
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    destructive: 'bg-red-500 dark:bg-destructive',
    muted: 'bg-muted-foreground/45',
    primary: 'bg-foreground',
  };

  const dotTone = {
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    destructive: 'bg-red-500 dark:bg-destructive',
    muted: 'bg-muted-foreground/60',
    primary: 'bg-foreground',
  };

  return (
    <div className={cn('space-y-2', className)} aria-label={ariaLabel}>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
        {total > 0 ? (
          segments.map((seg) => {
            if (seg.value <= 0) return null;
            const pct = (seg.value / total) * 100;
            return (
              <div
                key={seg.key}
                style={{ width: `${pct}%` }}
                title={`${seg.label}: ${seg.displayValue ?? seg.value} (${pct.toFixed(0)}%)`}
                className={cn('h-full transition-[width] duration-300 first:rounded-l-full last:rounded-r-full', barTone[seg.tone])}
              />
            );
          })
        ) : (
          <div className="h-full w-full bg-muted" />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono">
        {segments.map((seg) => (
          <span key={seg.key} className="inline-flex items-center gap-1.5 text-muted-foreground tabular-nums">
            <span aria-hidden="true" className={cn('h-2 w-2 rounded-full shrink-0', dotTone[seg.tone])} />
            <span>{seg.label}</span>
            <span className="font-bold text-foreground">{seg.displayValue ?? seg.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── EXPOSURE GAUGE (Unbacked exposure vs alert cap on /deposits) ───────
export function ExposureGauge({
  currentUSDC,
  capUSDC,
  className,
}: {
  currentUSDC: number;
  capUSDC: number;
  className?: string;
}) {
  const safeCap = capUSDC > 0 ? capUSDC : 5000;
  const pct = Math.min(100, Math.max(0, (currentUSDC / safeCap) * 100));
  const tone =
    pct >= 80
      ? 'bg-red-500 dark:bg-destructive'
      : pct >= 40
        ? 'bg-amber-500'
        : 'bg-emerald-500';
  const statusLabel = pct >= 80 ? 'NEAR CAP' : pct >= 40 ? 'ELEVATED' : 'WITHIN CAP';

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
        <span className="text-muted-foreground">
          Unbacked Exposure vs Alert Cap ({statusLabel})
        </span>
        <span className="font-bold text-foreground tabular-nums">
          {formatUSDC(currentUSDC)} / {formatUSDC(safeCap, { decimals: 0 })} ({pct.toFixed(1)}%)
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          style={{ width: `${Math.max(pct, currentUSDC > 0 ? 2 : 0)}%` }}
          className={cn('h-full rounded-full transition-[width] duration-300', tone)}
        />
      </div>
    </div>
  );
}
