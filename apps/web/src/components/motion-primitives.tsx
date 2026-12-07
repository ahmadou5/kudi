'use client';

import * as React from 'react';
import {
  AnimatePresence,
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
 * chamfered brushed-titanium rim, anodized chassis, sleek side buttons,
 * proportional Dynamic Island with optical lens glint, exact 390:844 fit,
 * overlaid home indicator, and realistic multi-layer elevation shadow.
 */
export function PhoneFrame({
  src,
  alt,
  caption,
  compact = false,
  transitionKey,
  direction = 1,
  className = '',
}: {
  src: string;
  alt: string;
  caption?: string;
  compact?: boolean;
  transitionKey?: string;
  direction?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const isLightScreen = src.includes('light-');
  const widthCls = compact ? 'w-[244px] sm:w-[264px]' : 'w-[288px] sm:w-[310px]';
  const outerRadius = compact ? 'rounded-[42px]' : 'rounded-[48px]';
  const innerRadius = compact ? 'rounded-[36px]' : 'rounded-[41px]';
  const screenRadius = compact ? 'rounded-[34px]' : 'rounded-[39px]';
  const bezelPad = compact ? 'p-[6px]' : 'p-[7px]';
  const screenKey = transitionKey ?? src;

  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <div className="relative group/phone">
        {/* Soft ambient grounding glow behind device so titanium edges read crisply */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-4 rounded-[56px] bg-radial from-success/[0.10] via-transparent to-transparent blur-2xl opacity-75 dark:opacity-100"
        />

        {/* Left hardware buttons (action + volume up/down) */}
        <span
          aria-hidden="true"
          className={`absolute -left-[2.5px] ${
            compact ? 'top-[78px] h-5' : 'top-[90px] h-6'
          } w-[2.5px] rounded-l-full bg-gradient-to-b from-zinc-400 via-zinc-500 to-zinc-700`}
        />
        <span
          aria-hidden="true"
          className={`absolute -left-[2.5px] ${
            compact ? 'top-[114px] h-10' : 'top-[132px] h-11'
          } w-[2.5px] rounded-l-full bg-gradient-to-b from-zinc-400 via-zinc-500 to-zinc-700`}
        />
        <span
          aria-hidden="true"
          className={`absolute -left-[2.5px] ${
            compact ? 'top-[164px] h-10' : 'top-[188px] h-11'
          } w-[2.5px] rounded-l-full bg-gradient-to-b from-zinc-400 via-zinc-500 to-zinc-700`}
        />
        {/* Right hardware button (power) */}
        <span
          aria-hidden="true"
          className={`absolute -right-[2.5px] ${
            compact ? 'top-[130px] h-14' : 'top-[150px] h-16'
          } w-[2.5px] rounded-r-full bg-gradient-to-b from-zinc-400 via-zinc-500 to-zinc-700`}
        />

        {/* Brushed Titanium Outer Rim (1.5px metallic specular border) */}
        <div
          className={`relative ${widthCls} ${outerRadius} p-[1.5px] bg-gradient-to-b from-zinc-400/75 via-zinc-600/45 to-zinc-400/60 shadow-[0_32px_70px_-18px_rgba(0,0,0,0.68),0_12px_28px_-10px_rgba(0,0,0,0.45)]`}
        >
          {/* Anodized Titanium Inner Chassis */}
          <div
            className={`relative ${innerRadius} ${bezelPad} bg-gradient-to-b from-[#1d1f23] via-[#0e1012] to-[#17191d] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]`}
          >
            {/* OLED Display Container */}
            <div
              className={`relative overflow-hidden ${screenRadius} ring-1 ring-black ${
                isLightScreen ? 'bg-[#F8FAFC] text-zinc-900' : 'bg-[#0D0F10] text-zinc-100'
              }`}
            >
              {/* Proportional Top Status Bar + Dynamic Island */}
              <div
                aria-hidden="true"
                className={`relative z-20 flex items-center justify-between ${
                  compact ? 'px-5 pt-2.5 pb-1.5 text-[9.5px]' : 'px-6 pt-3 pb-1.5 text-[10.5px]'
                } font-semibold select-none`}
              >
                <span className="tabular-nums tracking-tight">9:41</span>

                {/* Dynamic Island with optical camera lens glint */}
                <div
                  className={`${
                    compact ? 'h-[17px] w-[62px]' : 'h-[20px] w-[74px]'
                  } rounded-full bg-black ring-1 ring-white/[0.08] flex items-center justify-end pr-1.5 shadow-inner`}
                >
                  <span
                    className={`${
                      compact ? 'h-[7px] w-[7px]' : 'h-[8px] w-[8px]'
                    } rounded-full bg-gradient-to-br from-indigo-950 via-slate-900 to-sky-900/70 ring-1 ring-white/[0.12]`}
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Signal bars */}
                  <span className="inline-flex items-end gap-[1.5px] h-2">
                    <span className="w-[1.5px] h-[3px] rounded-full bg-current opacity-85" />
                    <span className="w-[1.5px] h-[4.5px] rounded-full bg-current opacity-85" />
                    <span className="w-[1.5px] h-[6.5px] rounded-full bg-current opacity-85" />
                    <span className="w-[1.5px] h-2 rounded-full bg-current" />
                  </span>
                  {/* Battery */}
                  <span className="inline-flex items-center gap-[1px]">
                    <span className="h-[9px] w-[16px] rounded-[2.5px] border border-current/80 p-[1.5px] flex items-center">
                      <span className="h-full w-[82%] rounded-[1px] bg-current" />
                    </span>
                    <span className="h-[3.5px] w-[1.5px] rounded-r-full bg-current/70" />
                  </span>
                </div>
              </div>

              {/* Exact 390:844 App Screenshot — hardware stays stationary while screen transitions */}
              <div className="relative w-full aspect-[390/844] overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.img
                    key={screenKey}
                    src={src}
                    alt={alt}
                    initial={
                      reduced
                        ? { opacity: 1 }
                        : { opacity: 0, y: direction * 14, scale: 0.985 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      reduced
                        ? { opacity: 0 }
                        : { opacity: 0, y: direction * -10, scale: 0.99 }
                    }
                    transition={reduced ? { duration: 0 } : SPRING_CRITICALLY_DAMPED}
                    className="absolute inset-0 h-full w-full object-cover object-top select-none"
                    loading="eager"
                    decoding="async"
                  />
                </AnimatePresence>

                {/* Bottom safe-area scrim + Home Indicator */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center pt-5 pb-1.5 bg-gradient-to-t ${
                    isLightScreen
                      ? 'from-[#F8FAFC] via-[#F8FAFC]/75 to-transparent'
                      : 'from-[#0D0F10] via-[#0D0F10]/75 to-transparent'
                  }`}
                >
                  <span className="h-[3.5px] w-24 rounded-full bg-current opacity-30" />
                </div>
              </div>

              {/* Subtle diagonal OLED glass sheen */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 z-30 ${screenRadius} bg-gradient-to-tr from-transparent via-white/[0.015] to-white/[0.055]`}
              />
            </div>
          </div>
        </div>
      </div>

      {caption && (
        <span className="mt-4 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
          {caption}
        </span>
      )}
    </div>
  );
}
