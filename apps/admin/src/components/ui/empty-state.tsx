import * as React from 'react';
import { cn } from '@/lib/cn';
import { Inbox } from 'lucide-react';

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ElementType;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-h-[210px] flex-col items-center justify-center p-8 text-center', className)}>
      <div className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-secondary/50 text-muted-foreground mb-3">
        <Icon className="h-5 w-5" strokeWidth={1.6} />
      </div>
      <h4 className="text-[14px] font-bold text-foreground">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
