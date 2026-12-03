import * as React from 'react';
import { cn } from '@/lib/cn';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', loading = false, disabled, children, ...props }, ref) => {
    const variantStyles = {
      primary:
        'bg-primary text-primary-foreground hover:opacity-90 font-bold shadow-xs',
      secondary:
        'bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border font-medium',
      outline:
        'border border-border bg-transparent hover:bg-muted text-foreground font-medium',
      destructive:
        'bg-destructive/12 text-destructive border border-destructive/30 hover:bg-destructive/20 font-medium',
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
          'inline-flex items-center justify-center whitespace-nowrap font-mono transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
          variantStyles,
          sizeStyles,
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
