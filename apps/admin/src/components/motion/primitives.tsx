'use client';

import * as React from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from 'framer-motion';
import { Check, Copy, X } from 'lucide-react';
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
}: {
  index?: number;
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const capped = Math.min(index, 7);
  return (
    <motion.div
      initial={{ opacity: 0, y: reduced ? 0 : 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: MOTION_DURATION.base,
        delay: reduced ? 0 : capped * 0.04,
        ease: MOTION_EASE.standard,
      }}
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
        transition={
          reduced
            ? { duration: 0 }
            : { duration: MOTION_DURATION.fast, ease: MOTION_EASE.standard }
        }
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

