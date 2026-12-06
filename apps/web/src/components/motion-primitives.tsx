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
 * Scroll-linked parallax depth layer using spring-smoothed progress.
 * Strictly animates compositor-only `transform` (y / scale) and disables under reduced motion.
 */
export function ParallaxLayer({
  children,
  offset = 32,
  scaleRange,
  className = '',
}: {
  children: React.ReactNode;
  offset?: number;
  scaleRange?: [number, number];
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });

  const smooth = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 32,
    mass: 0.35,
  });

  const y = useTransform(smooth, [0, 1], [offset, -offset]);
  const scale = useTransform(smooth, [0, 0.5, 1], scaleRange ? [scaleRange[0], 1, scaleRange[1]] : [1, 1, 1]);

  return (
    <div ref={ref} className={className}>
      <motion.div
        style={reduced ? undefined : scaleRange ? { y, scale } : { y }}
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
  y = 14,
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
      transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : delay, ease: MOTION_EASE }}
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
    const duration = 600;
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
 * Flat hardware phone frame (no glows, no glassmorphism) wrapping real Kudi app screenshots.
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
  return (
    <div className={`inline-flex flex-col items-center ${className}`}>
      <div className="relative w-[272px] sm:w-[292px] rounded-[34px] border border-border bg-surface p-2.5">
        {/* Top speaker notch pill */}
        <div
          aria-hidden="true"
          className="mx-auto mb-2 h-1.5 w-16 rounded-full bg-border"
        />
        <div className="relative aspect-[9/19.2] w-full overflow-hidden rounded-[24px] border border-border bg-background">
          <img
            src={src}
            alt={alt}
            className="h-full w-full object-cover object-top select-none"
            loading="eager"
            decoding="async"
          />
        </div>
      </div>
      {caption && (
        <span className="mt-3 text-[11px] uppercase tracking-wider text-muted-foreground">
          {caption}
        </span>
      )}
    </div>
  );
}

