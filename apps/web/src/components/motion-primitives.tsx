'use client';

import * as React from 'react';
import {
  MotionConfig,
  motion,
  useInView,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';

export const MOTION_EASE = [0.2, 0, 0, 1] as const;

/** Apple-style critically damped spring (no overshoot) for UI transitions */
export const SPRING_CRITICALLY_DAMPED = {
  type: 'spring' as const,
  bounce: 0,
  duration: 0.38,
};

/** Subtle momentum spring for physical / gesture-driven interactions */
export const SPRING_MOMENTUM = {
  type: 'spring' as const,
  bounce: 0.16,
  duration: 0.42,
};

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/**
 * Apple-style layered parallax stage wrapper.
 * Gives each homepage section its own viewport chapter with an elevated top curtain lip
 * and optional gentle recede-on-exit (scale + opacity) as the next chapter glides over it.
 * Note: keep `recedeOnExit={false}` on sections containing `position: sticky` children.
 */
export function ParallaxSection({
  children,
  id,
  zIndex = 10,
  surface = 'canvas',
  elevated = false,
  fullStage = false,
  recedeOnExit = true,
  className = '',
}: {
  children: React.ReactNode;
  id?: string;
  zIndex?: number;
  surface?: 'canvas' | 'surface';
  elevated?: boolean;
  fullStage?: boolean;
  recedeOnExit?: boolean;
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start start', 'end start'],
  });

  const smooth = useSpring(scrollYProgress, {
    stiffness: 150,
    damping: 28,
    mass: 0.35,
  });

  const scale = useTransform(smooth, [0, 1], [1, 0.965]);
  const opacity = useTransform(smooth, [0, 0.85, 1], [1, 0.96, 0.72]);

  const bgCls = surface === 'surface' ? 'bg-surface' : 'bg-background';
  const curtainCls = elevated
    ? 'rounded-t-[26px] sm:rounded-t-[36px] border-t border-border shadow-[0_-24px_60px_-20px_rgba(0,0,0,0.45)] -mt-6 sm:-mt-8'
    : '';
  const stageCls = fullStage ? 'lg:min-h-[88vh] flex flex-col justify-center' : '';

  return (
    <div
      id={id}
      ref={ref}
      style={{ zIndex }}
      className={`relative ${bgCls} ${curtainCls} ${stageCls} ${className}`}
    >
      {recedeOnExit && !reduced ? (
        <motion.div
          style={{ scale, opacity }}
          className="w-full origin-top will-change-transform"
        >
          {children}
        </motion.div>
      ) : (
        <div className="w-full">{children}</div>
      )}
    </div>
  );
}

/**
 * Scroll-linked parallax depth layer using spring-smoothed progress.
 * Strictly animates compositor-only `transform` (y / scale / rotate) and disables under reduced motion.
 */
export function ParallaxLayer({
  children,
  offset = 56,
  scaleRange,
  rotateRange,
  className = '',
}: {
  children: React.ReactNode;
  offset?: number;
  scaleRange?: [number, number];
  rotateRange?: [number, number];
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });

  const smooth = useSpring(scrollYProgress, {
    stiffness: 150,
    damping: 26,
    mass: 0.35,
  });

  const y = useTransform(smooth, [0, 1], [offset, -offset]);
  const scale = useTransform(
    smooth,
    [0, 0.5, 1],
    scaleRange ? [scaleRange[0], 1, scaleRange[1]] : [1, 1, 1]
  );
  const rotate = useTransform(
    smooth,
    [0, 1],
    rotateRange ? [rotateRange[0], rotateRange[1]] : [0, 0]
  );

  return (
    <div ref={ref} className={`relative ${className}`}>
      <motion.div
        style={
          reduced
            ? undefined
            : {
                y,
                ...(scaleRange ? { scale } : {}),
                ...(rotateRange ? { rotate } : {}),
              }
        }
        className="will-change-transform"
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * 2px hairline scroll progress bar pinned to the top of the viewport.
 */
export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className="fixed top-0 left-0 right-0 z-50 h-[2px] origin-left bg-success motion-reduce:hidden"
    />
  );
}

/**
 * Flat scroll-triggered reveal (transform + opacity only, 60fps).
 */
export function ScrollReveal({
  children,
  className = '',
  delay = 0,
  y = 22,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: reduced ? 0 : 0.44, delay: reduced ? 0 : delay, ease: MOTION_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Subtle pulsing live status indicator dot.
 */
export function LiveDot({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2 w-2 rounded-full bg-success animate-live-dot ${className}`}
    />
  );
}

/**
 * Animated tabular count-up triggered when entering the viewport.
 */
export function CountUpMetric({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const reduced = useReducedMotion();
  const [display, setDisplay] = React.useState(value);

  React.useEffect(() => {
    if (!inView) return;
    if (reduced) {
      setDisplay(value);
      return;
    }
    const duration = 650;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(value * eased);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, value, reduced]);

  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(display);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * Flagship hardware phone mockup wrapping real Kudi app screenshots:
 * anodized titanium frame, side hardware buttons, integrated Dynamic Island status bar,
 * exact screenshot fit, bottom home indicator, and realistic elevation shadow.
 */
export function PhoneFrame({
  src,
  alt,
  caption,
  className = '',
}: {
  src: string;
  alt: string;
  caption?: string;
  className?: string;
}) {
  const isLightScreen = src.includes('light-');

  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <div className="relative">
        {/* Left hardware buttons (mute + volume up/down) */}
        <span
          aria-hidden="true"
          className="absolute -left-[3px] top-[88px] h-7 w-[3px] rounded-l-sm bg-zinc-600/80 dark:bg-zinc-500/70"
        />
        <span
          aria-hidden="true"
          className="absolute -left-[3px] top-[132px] h-12 w-[3px] rounded-l-sm bg-zinc-600/80 dark:bg-zinc-500/70"
        />
        <span
          aria-hidden="true"
          className="absolute -left-[3px] top-[190px] h-12 w-[3px] rounded-l-sm bg-zinc-600/80 dark:bg-zinc-500/70"
        />
        {/* Right hardware button (power) */}
        <span
          aria-hidden="true"
          className="absolute -right-[3px] top-[148px] h-16 w-[3px] rounded-r-sm bg-zinc-600/80 dark:bg-zinc-500/70"
        />

        {/* Outer Titanium Chassis */}
        <div className="relative w-[284px] sm:w-[308px] rounded-[46px] p-[9px] bg-gradient-to-b from-zinc-700 via-zinc-900 to-zinc-800 shadow-[0_28px_70px_-18px_rgba(0,0,0,0.55),0_0_0_1px_rgba(255,255,255,0.12)_inset]">
          {/* Inner Screen Bezel */}
          <div
            className={`relative overflow-hidden rounded-[38px] ring-1 ring-black/80 ${
              isLightScreen ? 'bg-[#F8FAFC] text-zinc-900' : 'bg-[#0D0F10] text-zinc-100'
            }`}
          >
            {/* Realistic Top Status Bar + Dynamic Island */}
            <div
              aria-hidden="true"
              className="relative z-10 flex items-center justify-between px-6 pt-3 pb-2 text-[10px] font-bold select-none"
            >
              <span className="tabular-nums tracking-tight">9:41</span>
              <div className="h-[22px] w-[78px] rounded-full bg-black ring-1 ring-white/10 flex items-center justify-end pr-2">
                <span className="h-2 w-2 rounded-full bg-zinc-800 ring-1 ring-zinc-700" />
              </div>
              <div className="flex items-center gap-1.5">
                {/* Signal bars */}
                <span className="inline-flex items-end gap-[1.5px] h-2.5">
                  <span className="w-[2px] h-1 rounded-full bg-current opacity-85" />
                  <span className="w-[2px] h-1.5 rounded-full bg-current opacity-85" />
                  <span className="w-[2px] h-2 rounded-full bg-current opacity-85" />
                  <span className="w-[2px] h-2.5 rounded-full bg-current" />
                </span>
                {/* Battery */}
                <span className="inline-flex items-center">
                  <span className="h-[10px] w-[18px] rounded-[3px] border border-current/80 p-[1.5px] flex items-center">
                    <span className="h-full w-[82%] rounded-[1px] bg-current" />
                  </span>
                </span>
              </div>
            </div>

            {/* App Screenshot */}
            <div className="relative w-full aspect-[9/19.2] overflow-hidden">
              <img
                src={src}
                alt={alt}
                className="h-full w-full object-cover object-top select-none"
                loading="eager"
                decoding="async"
              />
            </div>

            {/* Bottom Home Indicator */}
            <div aria-hidden="true" className="flex justify-center pt-1.5 pb-2.5">
              <span className="h-1 w-28 rounded-full bg-current opacity-25" />
            </div>

            {/* Subtle top glass reflection */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[38px] bg-gradient-to-tr from-transparent via-white/[0.02] to-white/[0.06]"
            />
          </div>
        </div>
      </div>

      {caption && (
        <span className="mt-4 text-[11px] uppercase tracking-wider text-muted-foreground">
          {caption}
        </span>
      )}
    </div>
  );
}
