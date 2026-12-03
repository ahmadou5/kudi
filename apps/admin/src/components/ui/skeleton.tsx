import * as React from 'react';
import { cn } from '@/lib/cn';

export function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={cn('skeleton-shimmer rounded-md', className)} style={style} aria-hidden="true" />;
}

/**
 * Standardized Page Header used across every route:
 * Title, optional inline badge, one-line muted subtitle, and wrapping-safe right action cluster.
 */
export function PageHeader({
  title,
  badge,
  subtitle,
  actions,
  leading,
  className,
}: {
  title: React.ReactNode;
  badge?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  leading?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
        className
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        {leading && <div className="shrink-0">{leading}</div>}
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-[20px] font-bold tracking-tight text-foreground leading-tight">
              {title}
            </h1>
            {badge}
          </div>
          {subtitle && (
            <p className="mt-1 text-[12px] text-muted-foreground leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * Exact-geometry Dashboard skeleton matching the 5-col KPI strip, reconciliation strip,
 * 2/3+1/3 chart & FX engine row, 2-col ops row, and recent payouts table.
 * Eliminates layout shift on load.
 */
export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Skeleton className="h-11 w-11 rounded-xl shrink-0" />
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-4 w-20 rounded-md" />
            </div>
            <Skeleton className="h-3.5 w-72 max-w-[60vw]" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-28 rounded-full" />
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-border pb-2.5 flex items-center gap-2">
        <Skeleton className="h-7 w-24 rounded-md" />
        <Skeleton className="h-7 w-24 rounded-md" />
      </div>

      {/* 5-Column Unified KPI Metric Strip */}
      <div className="rounded-xl border border-border bg-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 lg:divide-x divide-border">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx} className="p-4 space-y-2.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-7 w-32" />
            <div className="flex items-center justify-between gap-2 pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-12 rounded" />
            </div>
          </div>
        ))}
      </div>

      {/* Reconciliation Summary Strip */}
      <div className="rounded-xl border border-border bg-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-8">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="space-y-1.5">
              <Skeleton className="h-2.5 w-28" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
        <Skeleton className="h-3.5 w-36" />
      </div>

      {/* Main 2/3 + 1/3 Split Row */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3.5">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-52" />
              <Skeleton className="h-3 w-64" />
            </div>
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>
          <Skeleton className="h-[230px] w-full rounded-lg" />
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3.5">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-44" />
            </div>
            <Skeleton className="h-5 w-20 rounded-md" />
          </div>
          <div className="space-y-2 py-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-3 w-36" />
          </div>
          <div className="border-t border-border pt-4 space-y-2">
            <Skeleton className="h-3 w-32" />
            <div className="flex gap-2">
              <Skeleton className="h-9 flex-1 rounded-md" />
              <Skeleton className="h-9 w-20 rounded-full" />
            </div>
          </div>
        </div>
      </div>

      {/* Operations 2-Column Row */}
      <div className="grid gap-5 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, idx) => (
          <div key={idx} className="rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-border pb-3.5">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-5 w-24 rounded-md" />
            </div>
            {Array.from({ length: 3 }).map((__, r) => (
              <Skeleton key={r} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ))}
      </div>

      {/* Bottom Table Skeleton */}
      <TableSkeleton rows={5} />
    </div>
  );
}

export function ChartSkeleton({ height = 220 }: { height?: number }) {
  return (
    <div
      style={{ height }}
      className="w-full rounded-lg border border-dashed border-border/70 bg-muted/20 p-4 flex flex-col justify-between"
      aria-busy="true"
    >
      <div className="flex justify-between">
        <Skeleton className="h-3 w-12" />
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="flex items-end gap-2 h-2/3">
        {[40, 55, 48, 72, 65, 84, 92].map((pct, i) => (
          <Skeleton
            key={i}
            className="flex-1 rounded-sm"
            style={{ height: `${pct}%` } as React.CSSProperties}
          />
        ))}
      </div>
      <div className="flex justify-between">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-2.5 w-6" />
        ))}
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden" aria-busy="true">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
        <Skeleton className="h-3.5 w-36" />
        <Skeleton className="h-3.5 w-24" />
      </div>
      <div className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-5 py-3.5 flex items-center justify-between gap-4">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-28 hidden sm:block" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-16 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
