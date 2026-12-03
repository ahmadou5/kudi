import * as React from 'react';
import { cn } from '@/lib/cn';

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'silver';
  /** Render a color-independent status dot inside the badge */
  dot?: boolean;
  /** Subtle live pulse on the status dot */
  live?: boolean;
}

export function Badge({
  className,
  variant = 'default',
  dot = false,
  live = false,
  children,
  ...props
}: BadgeProps) {
  const variantStyles = {
    default: 'border-foreground/20 bg-foreground/10 text-foreground',
    secondary: 'border-border bg-secondary text-secondary-foreground',
    destructive:
      'border-red-500/35 bg-red-500/10 text-red-700 dark:border-destructive/35 dark:bg-destructive/12 dark:text-destructive',
    outline: 'border-border bg-transparent text-muted-foreground',
    success:
      'border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/12 dark:text-emerald-400',
    warning:
      'border-amber-600/30 bg-amber-500/12 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/12 dark:text-amber-400',
    silver: 'border-border bg-muted text-muted-foreground',
  }[variant];

  const dotColor = {
    default: 'bg-foreground',
    secondary: 'bg-muted-foreground',
    destructive: 'bg-red-600 dark:bg-destructive',
    outline: 'bg-muted-foreground',
    success: 'bg-emerald-600 dark:bg-emerald-400',
    warning: 'bg-amber-600 dark:bg-amber-400',
    silver: 'bg-muted-foreground',
  }[variant];

  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide leading-tight transition-colors tabular-nums',
        variantStyles,
        className
      )}
      {...props}
    >
      {(dot || live) && (
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 shrink-0 rounded-full',
            dotColor,
            live && 'animate-live-dot'
          )}
        />
      )}
      {children}
    </div>
  );
}
