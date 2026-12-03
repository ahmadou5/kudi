import * as React from 'react';
import { cn } from '@/lib/cn';

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' | 'silver';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  const variantStyles = {
    default: 'border-foreground/20 bg-foreground/10 text-foreground',
    secondary: 'border-border bg-secondary text-secondary-foreground',
    destructive: 'border-destructive/30 bg-destructive/12 text-destructive',
    outline: 'border-border bg-transparent text-muted-foreground',
    success: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400',
    warning: 'border-amber-500/30 bg-amber-500/12 text-amber-400',
    silver: 'border-border bg-muted text-muted-foreground',
  }[variant];

  return (
    <div
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide leading-tight transition-colors',
        variantStyles,
        className
      )}
      {...props}
    />
  );
}
