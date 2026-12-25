'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'ghost' | 'success';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
  /** When true, morphs the button label to an animated check icon for crisp confirmation feedback. */
  success?: boolean;
  successLabel?: string;
}

const BUTTON_MORPH_SPRING = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 32,
  mass: 0.72,
};

const CONTENT_EASE = [0.2, 0, 0, 1] as const;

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
      style,
      ...props
    },
    ref
  ) => {
    const reduced = useReducedMotion();
    const sizerRef = React.useRef<HTMLSpanElement | null>(null);
    const [measuredWidth, setMeasuredWidth] = React.useState<number | null>(null);

    const isIconOnly = size === 'icon';
    const isFullWidth = typeof className === 'string' && /\bw-full\b/.test(className);
    const morphState = loading ? 'loading' : success ? 'success' : 'idle';

    React.useEffect(() => {
      if (isIconOnly || isFullWidth) {
        setMeasuredWidth(null);
        return;
      }
      const el = sizerRef.current;
      if (!el) return;
      const update = () => {
        const next = Math.ceil(el.getBoundingClientRect().width);
        if (next > 0) setMeasuredWidth(next);
      };
      update();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }, [morphState, isIconOnly, isFullWidth, children, successLabel]);

    const variantStyles = {
      primary:
        'bg-primary text-primary-foreground border-transparent hover:opacity-90 font-bold shadow-xs',
      secondary:
        'bg-secondary text-secondary-foreground hover:bg-secondary/80 border-border font-medium',
      outline:
        'border-border bg-transparent hover:bg-muted text-foreground font-medium',
      destructive:
        'bg-destructive/10 text-red-700 dark:text-destructive border-destructive/35 hover:bg-destructive/20 font-medium',
      success:
        'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/35 hover:bg-emerald-500/20 font-medium',
      ghost:
        'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted font-medium',
    }[variant];

    const heightStyles = {
      sm: 'h-8 text-[12px]',
      md: 'h-9 text-[12px]',
      lg: 'h-10 text-[13px]',
      icon: 'h-8 w-8 p-0',
    }[size];

    const padStyles = {
      sm: 'px-3.5 gap-1.5',
      md: 'px-4 gap-2',
      lg: 'px-5 gap-2',
      icon: 'p-0',
    }[size];

    const circlePx = {
      sm: 32,
      md: 36,
      lg: 40,
      icon: 32,
    }[size];

    const shouldAnimateWidth = !isIconOnly && !isFullWidth;
    const targetWidth =
      !shouldAnimateWidth
        ? undefined
        : loading
          ? circlePx
          : measuredWidth !== null
            ? measuredWidth
            : 'auto';

    const contentTransition = reduced
      ? { duration: 0 }
      : { duration: 0.16, ease: CONTENT_EASE };

    return (
      <motion.button
        ref={ref}
        disabled={disabled || loading}
        animate={shouldAnimateWidth ? { width: targetWidth } : undefined}
        transition={reduced ? { duration: 0 } : BUTTON_MORPH_SPRING}
        whileTap={reduced || disabled || loading ? undefined : { scale: 0.97 }}
        style={style}
        className={cn(
          'relative inline-flex items-center justify-center overflow-hidden whitespace-nowrap rounded-full border font-mono transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
          variantStyles,
          heightStyles,
          success &&
            'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
          className
        )}
        {...(props as any)}
      >
        {/* Intrinsic width sizer for distortion-free spring morphing */}
        {shouldAnimateWidth && (
          <span
            ref={sizerRef}
            aria-hidden="true"
            className="pointer-events-none invisible inline-flex items-center whitespace-nowrap"
          >
            {loading ? (
              <span style={{ width: circlePx }} className="inline-block" />
            ) : success ? (
              <span className={cn('inline-flex items-center', padStyles)}>
                <span className="h-3.5 w-3.5 shrink-0" />
                <span>{successLabel}</span>
              </span>
            ) : (
              <span className={cn('inline-flex items-center', padStyles)}>{children}</span>
            )}
          </span>
        )}

        {/* Animated content layer */}
        <span
          className={cn(
            shouldAnimateWidth ? 'absolute inset-0' : 'w-full h-full',
            'flex items-center justify-center'
          )}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {loading ? (
              <motion.span
                key="loading"
                initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.65 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.65 }}
                transition={contentTransition}
                className="inline-flex items-center justify-center"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              </motion.span>
            ) : success ? (
              <motion.span
                key="success"
                initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.85, y: 3 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: -3 }}
                transition={contentTransition}
                className={cn('inline-flex items-center', padStyles)}
              >
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                >
                  <motion.path
                    d="M3.2 8.4L6.4 11.6L12.8 4.8"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: reduced ? 1 : 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: reduced ? 0 : 0.24, ease: CONTENT_EASE }}
                  />
                </svg>
                {!isIconOnly && <span>{successLabel}</span>}
              </motion.span>
            ) : (
              <motion.span
                key="idle"
                initial={reduced ? { opacity: 1 } : { opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3 }}
                transition={contentTransition}
                className={cn('inline-flex items-center', padStyles)}
              >
                {children}
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </motion.button>
    );
  }
);

Button.displayName = 'Button';
