import * as React from 'react';
import { cn } from '@/lib/cn';

interface CardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerAction?: React.ReactNode;
}

export function Card({ className, title, subtitle, headerAction, children, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-card p-5',
        className
      )}
      {...props}
    >
      {(title || subtitle || headerAction) && (
        <div className="flex items-start justify-between gap-4 mb-4 pb-3 border-b border-border">
          <div className="min-w-0">
            {title && (
              <h3 className="text-[14px] font-semibold tracking-tight text-foreground leading-snug">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-[12px] text-muted-foreground mt-0.5 leading-normal">
                {subtitle}
              </p>
            )}
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
