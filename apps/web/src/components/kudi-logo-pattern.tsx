'use client';

import * as React from 'react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion';

/**
 * Crisp inline vector version of the Kudi tri-arc orbital mark
 * (Emerald Green #26CF7E, Warm Amber #F59E0B, Neutral Foreground).
 */
export function KudiLogoMark({
  className = 'h-8 w-8',
  monochrome = false,
}: {
  className?: string;
  monochrome?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Top-right emerald arc */}
      <path
        d="M55 24C75.5 23 91 37 92.5 55.5"
        stroke={monochrome ? 'currentColor' : '#26CF7E'}
        strokeWidth="15"
        strokeLinecap="round"
      />
      {/* Bottom amber arc */}
      <path
        d="M91 74C82.5 91.5 63.5 98.5 47 91.5"
        stroke={monochrome ? 'currentColor' : '#F59E0B'}
        strokeWidth="15"
        strokeLinecap="round"
      />
      {/* Left crisp arc */}
      <path
        d="M32 82C21.5 66 25.5 45.5 41 36.5"
        stroke="currentColor"
        strokeWidth="15"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Animated Kudi tri-arc orbital background pattern with scroll-linked parallax depth.
 * Strictly GPU-composited (transform + opacity) and automatically static under reduced motion.
 */
export function KudiLogoPatternBackground({
  variant = 'hero',
  className = '',
}: {
  variant?: 'hero' | 'section' | 'banner';
  className?: string;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start end', 'end start'],
  });

  // Critically damped spring smoothing for fluid scroll-linked parallax
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 160,
    damping: 30,
    mass: 0.4,
  });

  const layerSlowY = useTransform(smoothProgress, [0, 1], [36, -36]);
  const layerFastY = useTransform(smoothProgress, [0, 1], [-48, 48]);
  const layerRotate = useTransform(smoothProgress, [0, 1], [-14, 18]);
  const layerRotateReverse = useTransform(smoothProgress, [0, 1], [16, -16]);

  if (variant === 'banner') {
    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
      >
        <div className="absolute inset-0 kudi-dot-grid opacity-30" />
        <motion.div
          style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
          className="absolute -right-20 -top-24 opacity-[0.09] dark:opacity-[0.11] text-foreground"
        >
          <div className="animate-kudi-orbit">
            <KudiLogoMark className="h-[320px] w-[320px]" />
          </div>
        </motion.div>
        <motion.div
          style={reduced ? undefined : { y: layerFastY, rotate: layerRotateReverse }}
          className="absolute -left-16 -bottom-24 opacity-[0.06] text-foreground"
        >
          <div className="animate-kudi-orbit-slow">
            <KudiLogoMark className="h-[220px] w-[220px]" monochrome />
          </div>
        </motion.div>
      </div>
    );
  }

  if (variant === 'section') {
    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
      >
        <motion.div
          style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
          className="absolute -right-28 top-12 opacity-[0.05] dark:opacity-[0.07] text-foreground"
        >
          <div className="animate-kudi-orbit-slow">
            <KudiLogoMark className="h-[380px] w-[380px]" />
          </div>
        </motion.div>
        <motion.div
          style={reduced ? undefined : { y: layerFastY, rotate: layerRotateReverse }}
          className="absolute -left-24 bottom-8 opacity-[0.04] text-foreground"
        >
          <div className="animate-kudi-orbit">
            <KudiLogoMark className="h-[260px] w-[260px]" monochrome />
          </div>
        </motion.div>
      </div>
    );
  }

  // Hero variant: subtle architectural dot-grid + 3 depth-layered Kudi orbital marks
  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
    >
      {/* Subtle architectural dot-grid faded at edges */}
      <div
        className="absolute inset-0 kudi-dot-grid opacity-35 dark:opacity-25"
        style={{
          maskImage: 'radial-gradient(ellipse 75% 65% at 50% 40%, black 20%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 65% at 50% 40%, black 20%, transparent 100%)',
        }}
      />

      {/* Primary orbital mark behind right hero column */}
      <motion.div
        style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
        className="absolute right-[-6%] top-[6%] opacity-[0.09] dark:opacity-[0.12] text-foreground"
      >
        <div className="animate-kudi-orbit">
          <KudiLogoMark className="h-[420px] w-[420px] sm:h-[520px] sm:w-[520px]" />
        </div>
      </motion.div>

      {/* Secondary counter-rotating mark on bottom-left */}
      <motion.div
        style={reduced ? undefined : { y: layerFastY, rotate: layerRotateReverse }}
        className="absolute -left-24 bottom-[-10%] opacity-[0.05] dark:opacity-[0.07] text-foreground"
      >
        <div className="animate-kudi-orbit-slow">
          <KudiLogoMark className="h-[300px] w-[300px]" />
        </div>
      </motion.div>

      {/* Subtle fine accent ring near upper center */}
      <motion.div
        style={reduced ? undefined : { y: layerFastY }}
        className="hidden lg:block absolute left-[42%] top-[12%] opacity-[0.06] text-foreground"
      >
        <div className="animate-kudi-orbit">
          <KudiLogoMark className="h-[110px] w-[110px]" monochrome />
        </div>
      </motion.div>
    </div>
  );
}

