'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle, HelpCircle, X, ShieldAlert } from 'lucide-react';

interface ConfirmActionModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'primary' | 'destructive' | 'warning';
  isLoading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmActionModal({
  isOpen,
  title,
  description,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  variant = 'warning',
  isLoading = false,
  onConfirm,
  onCancel,
}: ConfirmActionModalProps) {
  if (!isOpen) return null;

  const iconTone =
    variant === 'destructive'
      ? 'text-destructive bg-destructive/10 border-destructive/25'
      : variant === 'warning'
      ? 'text-amber-400 bg-amber-500/10 border-amber-500/25'
      : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25';

  const confirmButtonVariant = variant === 'destructive' ? 'destructive' : 'primary';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 animate-fade-in"
      onClick={onCancel}
    >
      <div
        className="relative w-full max-w-md rounded-xl border border-border bg-popover p-5 shadow-glow space-y-4 animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border ${iconTone}`}>
              {variant === 'destructive' ? (
                <ShieldAlert className="h-4 w-4" strokeWidth={1.75} />
              ) : variant === 'warning' ? (
                <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
              )}
            </div>
            <div>
              <h3 className="text-[14px] font-bold text-foreground leading-snug">{title}</h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">Operator confirmation required</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed border-t border-border pt-3">
          {description}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={onCancel} disabled={isLoading}>
            {cancelText}
          </Button>
          <Button variant={confirmButtonVariant} size="sm" onClick={onConfirm} loading={isLoading}>
            {confirmText}
          </Button>
        </div>
      </div>
    </div>
  );
}
