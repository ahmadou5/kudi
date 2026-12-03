import * as React from 'react';
import { cn } from '@/lib/cn';

export function StatCard({
  label,
  value,
  delta,
  tone = 'primary',
  description,
}: {
  label: string;
  value: string;
  delta: string;
  tone?: 'primary' | 'success' | 'warning' | 'muted';
  description?: string;
}) {
  const deltaTone = {
    primary: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    success: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    warning: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    muted: 'text-muted-foreground bg-muted border-border',
  }[tone];

  return (
    <div className="min-w-0 p-4 flex flex-col justify-between gap-2">
      <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground leading-tight">
        {label}
      </p>
      <p
        className="font-mono text-[20px] font-bold tracking-tight text-foreground truncate"
        title={value}
      >
        {value}
      </p>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11px] text-muted-foreground truncate">
          {description || ''}
        </span>
        {delta && delta !== '—' && (
          <span
            className={cn(
              'shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-mono font-bold leading-none',
              deltaTone
            )}
          >
            {delta}
          </span>
        )}
      </div>
    </div>
  );
}
