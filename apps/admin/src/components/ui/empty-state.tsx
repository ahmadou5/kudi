import * as React from 'react';
import { cn } from '@/lib/cn';
import { Inbox } from 'lucide-react';

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  hint,
  action,
  compact = false,
  className,
}: {
  icon?: React.ElementType;
  title: string;
  description?: string;
  hint?: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'min-h-[140px] px-5 py-6' : 'min-h-[210px] px-6 py-10',
        className
      )}
    >
      <div className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-muted/60 text-muted-foreground mb-3">
        <Icon className="h-4.5 w-4.5" strokeWidth={1.6} />
      </div>
      <h4 className="text-[13px] font-bold text-foreground">{title}</h4>
      {(description || hint) && (
        <p className="mt-1 max-w-sm text-[11.5px] text-muted-foreground leading-relaxed">
          {description || hint}
        </p>
      )}
      {action && <div className="mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}
