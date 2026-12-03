'use client';

import * as React from 'react';
import { cn } from '@/lib/cn';
import { Sparkline } from './charts';

export function StatCard({
  label,
  value,
  delta,
  tone = 'primary',
  description,
  sparkline,
}: {
  label: string;
  value: React.ReactNode;
  delta?: string;
  tone?: 'primary' | 'success' | 'warning' | 'destructive' | 'muted';
  description?: string;
  sparkline?: number[];
}) {
  const deltaTone = {
    primary:
      'text-emerald-800 dark:text-emerald-400 bg-emerald-500/10 border-emerald-600/25 dark:border-emerald-500/25',
    success:
      'text-emerald-800 dark:text-emerald-400 bg-emerald-500/10 border-emerald-600/25 dark:border-emerald-500/25',
    warning:
      'text-amber-800 dark:text-amber-400 bg-amber-500/12 border-amber-600/25 dark:border-amber-500/25',
    destructive:
      'text-red-700 dark:text-destructive bg-red-500/10 border-red-500/25 dark:border-destructive/30',
    muted: 'text-muted-foreground bg-muted border-border',
  }[tone];

  const sparkTone =
    tone === 'warning'
      ? 'warning'
      : tone === 'destructive'
        ? 'destructive'
        : tone === 'muted'
          ? 'muted'
          : 'success';

  return (
    <div className="min-w-0 p-4 flex flex-col justify-between gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground leading-tight">
          {label}
        </p>
        {delta && delta !== '—' && (
          <span
            className={cn(
              'shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none tabular-nums',
              deltaTone
            )}
          >
            {delta}
          </span>
        )}
      </div>

      <div className="flex items-end justify-between gap-3 min-w-0">
        <p
          className="font-mono text-[20px] font-bold tracking-tight text-foreground leading-none tabular-nums whitespace-nowrap"
          title={typeof value === 'string' ? value : undefined}
        >
          {value}
        </p>
        {sparkline && sparkline.length > 1 && (
          <Sparkline data={sparkline} tone={sparkTone} width={44} height={18} />
        )}
      </div>

      {description && (
        <p
          className="text-[11px] text-muted-foreground leading-snug truncate"
          title={description}
        >
          {description}
        </p>
      )}
    </div>
  );
}
