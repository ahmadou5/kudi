'use client';

import * as React from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from 'framer-motion';
import { AlertCircle, Check, Copy, Loader2, RotateCcw, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/format';

// ─── LOCKED MOTION TOKENS ───────────────────────────────────────────────
export const MOTION_DURATION = {
  fast: 0.12,
  base: 0.2,
  slow: 0.32,
  chart: 0.6,
} as const;

export const MOTION_EASE = {
  standard: [0.2, 0, 0, 1] as const,
  emphasized: [0.3, 0, 0, 1.1] as const,
};

/** Snappy spring for drags, toggles, shared-element pills & morphing controls */
export const SPRING_INTERACTIVE = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 28,
};

/** 45ms cascade stagger between sibling list/grid items */
export const STAGGER_STEP_S = 0.045;

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }}
    >
      {children}
    </MotionConfig>
  );
}

// ─── PAGE ENTER & STAGGER ───────────────────────────────────────────────
export function PageReveal({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0, y: reduced ? 0 : 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  index = 0,
  children,
  className,
  layout = false,
}: {
  index?: number;
  children: React.ReactNode;
  className?: string;
  layout?: boolean;
}) {
  const reduced = useReducedMotion();
  const capped = Math.min(index, 12);
  return (
    <motion.div
      layout={layout}
      initial={{ opacity: 0, y: reduced ? 0 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: reduced ? 1 : 0.96, y: reduced ? 0 : -6 }}
      transition={
        reduced
          ? { duration: 0 }
          : {
              ...SPRING_INTERACTIVE,
              delay: capped * STAGGER_STEP_S,
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

// ─── ANIMATED KPI NUMBER (count-up on mount + flash on live update) ─────
export function AnimatedNumber({
  value,
  format,
  className,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = React.useState<number>(reduced ? value : 0);
  const [flash, setFlash] = React.useState<'up' | 'down' | null>(null);
  const prevRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;

    if (prev !== null && prev !== value) {
      setFlash(value > prev ? 'up' : 'down');
      const t = setTimeout(() => setFlash(null), 650);
      if (reduced) {
        setDisplay(value);
        return () => clearTimeout(t);
      }
      const start = prev;
      const diff = value - start;
      const startTime = performance.now();
      const duration = 320;
      let raf = 0;
      const step = (now: number) => {
        const progress = Math.min((now - startTime) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplay(start + diff * eased);
        if (progress < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      return () => {
        clearTimeout(t);
        cancelAnimationFrame(raf);
      };
    }

    if (reduced) {
      setDisplay(value);
      return;
    }

    const startTime = performance.now();
    const duration = 480;
    let raf = 0;
    const step = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced]);

  return (
    <span
      className={cn(
        'tabular-nums transition-colors duration-300',
        flash === 'up' && 'text-emerald-600 dark:text-emerald-400',
        flash === 'down' && 'text-red-600 dark:text-destructive',
        className
      )}
    >
      {format(display)}
    </span>
  );
}

// ─── LIVE INDICATOR DOT ─────────────────────────────────────────────────
export function LiveDot({
  tone = 'success',
  className,
}: {
  tone?: 'success' | 'warning' | 'destructive' | 'muted';
  className?: string;
}) {
  const color = {
    success: 'bg-emerald-500 dark:bg-emerald-400',
    warning: 'bg-amber-500 dark:bg-amber-400',
    destructive: 'bg-red-500 dark:bg-destructive',
    muted: 'bg-muted-foreground',
  }[tone];

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
        color,
        tone !== 'muted' && 'animate-live-dot',
        className
      )}
    />
  );
}

// ─── UNIFORM COPY BUTTON ────────────────────────────────────────────────
export function CopyButton({
  value,
  label = 'Copy',
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? 'Copied!' : label}
      aria-label={copied ? 'Copied' : label}
      className={cn(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
        copied && 'text-emerald-600 dark:text-emerald-400',
        className
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

// ─── STANDARDIZED RELATIVE TIME WITH ABSOLUTE TOOLTIP ───────────────────
export function RelativeTime({
  value,
  className,
  showAbsolute = false,
}: {
  value: string | Date | number | null | undefined;
  className?: string;
  showAbsolute?: boolean;
}) {
  const absolute = formatAbsoluteTime(value);
  const relative = formatRelativeTime(value);
  return (
    <time
      dateTime={typeof value === 'string' ? value : undefined}
      title={absolute}
      className={cn('font-mono tabular-nums', className)}
    >
      {showAbsolute ? absolute : relative}
    </time>
  );
}

// ─── ANIMATED ACCESSIBLE TOGGLE SWITCH ──────────────────────────────────
export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  size = 'sm',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  size?: 'sm' | 'md';
}) {
  const reduced = useReducedMotion();
  const trackSize = size === 'md' ? 'h-6 w-11' : 'h-5 w-9';
  const thumbSize = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  const translateX = size === 'md' ? (checked ? 22 : 2) : checked ? 18 : 2;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:opacity-50 disabled:pointer-events-none cursor-pointer',
        trackSize,
        checked
          ? 'bg-emerald-600 dark:bg-emerald-500 border-emerald-600 dark:border-emerald-500'
          : 'bg-secondary border-border'
      )}
    >
      <motion.span
        animate={{ x: translateX }}
        transition={reduced ? { duration: 0 } : SPRING_INTERACTIVE}
        className={cn(
          'inline-block rounded-full bg-white shadow-xs',
          thumbSize
        )}
      />
    </button>
  );
}

// ─── RIGHT-SIDE DRAWER (Audit Trail, KYC Review, Deposit Detail) ────────
export function DrawerPanel({
  isOpen,
  onClose,
  title,
  subtitle,
  headerBadge,
  footer,
  widthClass = 'max-w-[520px]',
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerBadge?: React.ReactNode;
  footer?: React.ReactNode;
  widthClass?: string;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();

  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="drawer-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATION.fast }}
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={onClose}
            className="fixed inset-0 bg-black/65"
          />
          <motion.aside
            initial={{ opacity: 0, x: reduced ? 0 : 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: reduced ? 0 : 20 }}
            transition={{ duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }}
            className={cn(
              'relative z-10 flex h-full w-full flex-col border-l border-border bg-card shadow-popover',
              widthClass
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[15px] font-bold text-foreground tracking-tight">
                    {title}
                  </h2>
                  {headerBadge}
                </div>
                {subtitle && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground truncate">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="flex items-center justify-between gap-3 border-t border-border bg-card px-5 py-3.5 shrink-0">
                {footer}
              </div>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── CENTERED MODAL (Add EVM Chain, Confirmations — sticky header/footer)
export function ModalDialog({
  isOpen,
  onClose,
  title,
  subtitle,
  footer,
  maxWidthClass = 'max-w-xl',
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();

  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATION.fast }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={onClose}
            className="fixed inset-0 bg-black/65"
          />
          <motion.div
            initial={{ opacity: 0, scale: reduced ? 1 : 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.98 }}
            transition={{ duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }}
            className={cn(
              'relative z-10 flex max-h-[86vh] w-full flex-col rounded-xl border border-border bg-card shadow-popover overflow-hidden',
              maxWidthClass
            )}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 shrink-0">
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold text-foreground tracking-tight">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

            {footer && (
              <div className="flex items-center justify-end gap-2 border-t border-border bg-card px-5 py-3.5 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── SHARED-ELEMENT TAB GROUP (layoutId + spring 400/28) ────────────────
export interface SharedTabOption<T extends string> {
  value: T;
  label: React.ReactNode;
  activeClassName?: string;
}

export function SharedTabGroup<T extends string>({
  layoutId,
  options,
  value,
  onChange,
  className,
  pillClassName,
}: {
  layoutId: string;
  options: Array<SharedTabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  className?: string;
  pillClassName?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <div
      className={cn(
        'inline-flex items-center rounded-lg border border-white/10 bg-black/30 p-0.5',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer select-none',
              active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={reduced ? { duration: 0 } : SPRING_INTERACTIVE}
                className={cn(
                  'absolute inset-0 rounded-md bg-white/15',
                  pillClassName,
                  opt.activeClassName
                )}
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ─── MORPHING ACTION BUTTON (idle -> spinner circle -> check / retry+cancel) ───
export type MorphActionState = 'idle' | 'loading' | 'success' | 'error';

const MORPH_SPRING = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 32,
  mass: 0.72,
};

export function MorphActionButton({
  label,
  icon,
  successLabel = 'Done',
  retryLabel = 'Retry',
  onAction,
  resetDelayMs = 1500,
  disabled = false,
  variant = 'secondary',
  size = 'sm',
  className,
}: {
  label: string;
  icon?: React.ReactNode;
  successLabel?: string;
  retryLabel?: string;
  onAction: () => Promise<boolean | void> | boolean | void;
  resetDelayMs?: number;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive' | 'success' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [state, setState] = React.useState<MorphActionState>('idle');
  const [measuredWidth, setMeasuredWidth] = React.useState<number | null>(null);
  const contentRef = React.useRef<HTMLSpanElement | null>(null);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  React.useEffect(() => {
    const el = contentRef.current;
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
  }, [state, label, successLabel, retryLabel]);

  const runAction = async () => {
    if (disabled || state === 'loading') return;
    if (timerRef.current) clearTimeout(timerRef.current);
    setState('loading');
    try {
      const result = await onAction();
      if (result === false) {
        setState('error');
        return;
      }
      setState('success');
      timerRef.current = setTimeout(() => setState('idle'), resetDelayMs);
    } catch {
      setState('error');
    }
  };

  const handleCancel = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (timerRef.current) clearTimeout(timerRef.current);
    setState('idle');
  };

  const heightCls = {
    sm: 'h-8 text-[12px]',
    md: 'h-9 text-[12px]',
    lg: 'h-10 text-[13px]',
  }[size];

  const circleSizePx = {
    sm: 32,
    md: 36,
    lg: 40,
  }[size];

  const padCls = {
    sm: 'px-3.5',
    md: 'px-4',
    lg: 'px-5',
  }[size];

  const idleTone = {
    primary:
      'bg-primary text-primary-foreground border-transparent hover:opacity-90 font-bold shadow-xs',
    secondary:
      'bg-secondary text-secondary-foreground border-border hover:bg-secondary/80 font-medium',
    outline:
      'bg-transparent text-foreground border-border hover:bg-muted font-medium',
    destructive:
      'bg-destructive/10 text-red-700 dark:text-destructive border-destructive/35 hover:bg-destructive/20 font-medium',
    success:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/35 hover:bg-emerald-500/20 font-medium',
    ghost:
      'bg-transparent text-muted-foreground border-transparent hover:text-foreground hover:bg-muted font-medium',
  }[variant];

  const shellTone =
    state === 'loading'
      ? 'border-border bg-secondary text-foreground'
      : state === 'success'
        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
        : state === 'error'
          ? 'border-destructive/45 bg-destructive/12 text-red-700 dark:text-rose-200 font-medium'
          : idleTone;

  const targetWidth =
    state === 'loading'
      ? circleSizePx
      : measuredWidth !== null
        ? measuredWidth
        : 'auto';

  const contentTransition = reduced
    ? { duration: 0 }
    : { duration: 0.16, ease: MOTION_EASE.standard };

  return (
    <motion.div
      animate={{ width: targetWidth }}
      transition={reduced ? { duration: 0 } : MORPH_SPRING}
      whileTap={
        reduced || disabled || state === 'loading' || state === 'error'
          ? undefined
          : { scale: 0.96 }
      }
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-mono select-none transition-colors duration-200',
        heightCls,
        shellTone,
        disabled && state === 'idle' && 'opacity-45 pointer-events-none',
        className
      )}
    >
      {/* Hidden/inline intrinsic sizer so width springs without FLIP text distortion */}
      <span
        ref={contentRef}
        aria-hidden="true"
        className="pointer-events-none invisible inline-flex items-center whitespace-nowrap"
      >
        {state === 'loading' ? (
          <span style={{ width: circleSizePx }} className="inline-block" />
        ) : state === 'success' ? (
          <span className={cn('inline-flex items-center gap-1.5', padCls)}>
            <span className="h-3.5 w-3.5 shrink-0" />
            <span>{successLabel}</span>
          </span>
        ) : state === 'error' ? (
          <span className="inline-flex items-center gap-1 px-1.5">
            <span className="ml-1 h-3.5 w-3.5 shrink-0" />
            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold">
              <span className="h-3 w-3 shrink-0" />
              <span>{retryLabel}</span>
            </span>
            <span className="h-6 w-6 shrink-0" />
          </span>
        ) : (
          <span className={cn('inline-flex items-center gap-1.5', padCls)}>
            {icon}
            <span>{label}</span>
          </span>
        )}
      </span>

      {/* Interactive animated foreground layer */}
      <div className="absolute inset-0 flex items-center justify-center">
        <AnimatePresence mode="popLayout" initial={false}>
          {state === 'loading' ? (
            <motion.span
              key="loading"
              initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.65 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.65 }}
              transition={contentTransition}
              className="inline-flex items-center justify-center"
              aria-label="Loading"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </motion.span>
          ) : state === 'success' ? (
            <motion.span
              key="success"
              initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.85, y: 3 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: -3 }}
              transition={contentTransition}
              className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', padCls)}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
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
                  transition={{ duration: reduced ? 0 : 0.24, ease: MOTION_EASE.standard }}
                />
              </svg>
              <span>{successLabel}</span>
            </motion.span>
          ) : state === 'error' ? (
            <motion.div
              key="error"
              initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
              transition={contentTransition}
              className="inline-flex items-center gap-1 px-1.5 whitespace-nowrap"
            >
              <AlertCircle className="ml-1 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-rose-400" />
              <button
                type="button"
                onClick={() => void runAction()}
                className="inline-flex items-center gap-1 rounded-full bg-destructive/20 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-white hover:bg-destructive/35 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{retryLabel}</span>
              </button>
              <button
                type="button"
                onClick={handleCancel}
                aria-label="Cancel"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-red-600 dark:text-rose-300 hover:bg-destructive/20 transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          ) : (
            <motion.button
              key="idle"
              type="button"
              disabled={disabled}
              onClick={() => void runAction()}
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={contentTransition}
              className={cn(
                'inline-flex h-full w-full items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                padCls
              )}
            >
              {icon}
              <span>{label}</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

// ─── LAYOUT-ANIMATED LIST (staggered enter + smooth slide on removal) ───
export function AnimatedList({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div layout className={className}>
      <AnimatePresence mode="popLayout" initial={false}>
        {children}
      </AnimatePresence>
    </motion.div>
  );
}

export function AnimatedListItem({
  index = 0,
  children,
  className,
}: {
  index?: number;
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const capped = Math.min(index, 12);
  return (
    <motion.div
      layout
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -6 }}
      transition={
        reduced
          ? { duration: 0 }
          : {
              ...SPRING_INTERACTIVE,
              delay: capped * STAGGER_STEP_S,
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

// ─── ROLLING ODOMETER NUMBER (each digit rolls into new value) ──────────
const ROLLING_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

function RollingDigit({ digit }: { digit: number }) {
  const reduced = useReducedMotion();
  return (
    <span
      aria-hidden="true"
      className="relative inline-block h-[1.15em] w-[0.62em] overflow-hidden align-bottom leading-[1.15em]"
    >
      <motion.span
        initial={false}
        animate={{ y: `-${digit * 10}%` }}
        transition={reduced ? { duration: 0 } : SPRING_INTERACTIVE}
        className="flex flex-col will-change-transform"
      >
        {ROLLING_DIGITS.map((d) => (
          <span key={d} className="block h-[1.15em] text-center leading-[1.15em]">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

export function RollingNumber({
  value,
  className,
}: {
  /** Formatted string such as "$1,250.50" or "₦48,250.00" */
  value: string;
  className?: string;
}) {
  const chars = Array.from(value);
  return (
    <span
      aria-label={value}
      className={cn('inline-flex items-baseline tabular-nums', className)}
    >
      {chars.map((char, idx) => {
        const isDigit = char >= '0' && char <= '9';
        // Anchor key from right so adding/removing leading digits preserves existing columns
        const key = `${chars.length - idx}-${isDigit ? 'd' : char}`;
        if (!isDigit) {
          return (
            <span key={key} aria-hidden="true" className="inline-block leading-[1.15em]">
              {char}
            </span>
          );
        }
        return <RollingDigit key={key} digit={Number(char)} />;
      })}
    </span>
  );
}

