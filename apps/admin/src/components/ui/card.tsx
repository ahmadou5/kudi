import * as React from 'react';
import { cn } from '@/lib/cn';

interface CardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerAction?: React.ReactNode;
  noPadding?: boolean;
}

export function Card({
  className,
  title,
  subtitle,
  headerAction,
  noPadding = false,
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-card',
        !noPadding && 'p-5',
        className
      )}
      {...props}
    >
      {(title || subtitle || headerAction) && (
        <div
          className={cn(
            'flex items-start justify-between gap-4 border-b border-border',
            noPadding ? 'px-5 py-4' : 'mb-4 pb-3.5'
          )}
        >
          <div className="min-w-0">
            {title && (
              <h3 className="text-[14px] font-bold tracking-tight text-foreground leading-snug">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-[11.5px] text-muted-foreground mt-0.5 leading-normal">
                {subtitle}
              </p>
            )}
          </div>
          {headerAction && <div className="shrink-0 flex items-center gap-2">{headerAction}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
