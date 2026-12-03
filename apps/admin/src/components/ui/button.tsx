'use client';

import * as React from 'react';
import { cn } from '@/lib/cn';
import { Check, Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost' | 'success';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
  /** When true, morphs the button label to a check icon for crisp confirmation feedback. */
  success?: boolean;
  successLabel?: string;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      loading = false,
      success = false,
      successLabel = 'Done',
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const variantStyles = {
      primary:
        'bg-primary text-primary-foreground hover:opacity-90 font-bold shadow-xs',
      secondary:
        'bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border font-medium',
      outline:
        'border border-border bg-transparent hover:bg-muted text-foreground font-medium',
      destructive:
        'bg-destructive/10 text-red-700 dark:text-destructive border border-destructive/35 hover:bg-destructive/20 font-medium',
      success:
        'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/35 hover:bg-emerald-500/20 font-medium',
      ghost:
        'text-muted-foreground hover:text-foreground hover:bg-muted font-medium',
    }[variant];

    const sizeStyles = {
      sm: 'h-8 px-3.5 text-[12px] rounded-full gap-1.5',
      md: 'h-9 px-4 text-[12px] rounded-full gap-2',
      lg: 'h-10 px-5 text-[13px] rounded-full gap-2',
      icon: 'h-8 w-8 p-0 rounded-full justify-center',
    }[size];

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center whitespace-nowrap font-mono transition-[colors,opacity,transform] duration-120 active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
          variantStyles,
          sizeStyles,
          success && 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
          className
        )}
        {...props}
      >
        {loading ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            {children}
          </>
        ) : success ? (
          <>
            <Check className="h-3.5 w-3.5 shrink-0" />
            {size !== 'icon' && <span>{successLabel}</span>}
          </>
        ) : (
          children
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
