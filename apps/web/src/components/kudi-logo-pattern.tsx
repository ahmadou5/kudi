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
 * Animated Kudi tri-arc orbital background pattern with pronounced scroll-linked parallax depth.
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

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 130,
    damping: 26,
    mass: 0.4,
  });

  const layerSlowY = useTransform(smoothProgress, [0, 1], [95, -95]);
  const layerFastY = useTransform(smoothProgress, [0, 1], [-120, 120]);
  const layerMidY = useTransform(smoothProgress, [0, 1], [65, -80]);
  const layerRotate = useTransform(smoothProgress, [0, 1], [-32, 42]);
  const layerRotateReverse = useTransform(smoothProgress, [0, 1], [38, -36]);

  if (variant === 'banner') {
    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
      >
        <div className="absolute inset-0 kudi-dot-grid opacity-35" />
        <motion.div
          style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
          className="absolute -right-16 -top-20 opacity-[0.18] dark:opacity-[0.22] text-foreground will-change-transform"
        >
          <div className="animate-kudi-orbit">
            <KudiLogoMark className="h-[340px] w-[340px]" />
          </div>
        </motion.div>
        <motion.div
          style={reduced ? undefined : { y: layerFastY, rotate: layerRotateReverse }}
          className="absolute -left-16 -bottom-24 opacity-[0.11] dark:opacity-[0.14] text-foreground will-change-transform"
        >
          <div className="animate-kudi-orbit-slow">
            <KudiLogoMark className="h-[240px] w-[240px]" />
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
        <div
          className="absolute inset-0 kudi-dot-grid opacity-25 dark:opacity-20"
          style={{
            maskImage: 'radial-gradient(ellipse 80% 70% at 50% 50%, black 15%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 50% 50%, black 15%, transparent 100%)',
          }}
        />
        <motion.div
          style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
          className="absolute -right-24 top-16 opacity-[0.13] dark:opacity-[0.17] text-foreground will-change-transform"
        >
          <div className="relative flex items-center justify-center">
            <span className="absolute h-[480px] w-[480px] rounded-full border border-dashed border-border/70" />
            <div className="animate-kudi-orbit-slow">
              <KudiLogoMark className="h-[380px] w-[380px]" />
            </div>
          </div>
        </motion.div>
        <motion.div
          style={reduced ? undefined : { y: layerFastY, rotate: layerRotateReverse }}
          className="absolute -left-24 bottom-12 opacity-[0.11] dark:opacity-[0.15] text-foreground will-change-transform"
        >
          <div className="animate-kudi-orbit">
            <KudiLogoMark className="h-[280px] w-[280px]" />
          </div>
        </motion.div>
      </div>
    );
  }

  // Hero variant: architectural dot-grid + 3 visible depth-layered Kudi orbital marks + dashed orbit rings
  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`}
    >
      {/* Subtle architectural dot-grid faded at edges */}
      <div
        className="absolute inset-0 kudi-dot-grid opacity-45 dark:opacity-30"
        style={{
          maskImage: 'radial-gradient(ellipse 75% 65% at 50% 42%, black 25%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 65% at 50% 42%, black 25%, transparent 100%)',
        }}
      />

      {/* Primary orbital mark + dashed ring behind right hero phone */}
      <motion.div
        style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
        className="absolute right-[-4%] lg:right-[2%] top-[4%] opacity-[0.18] dark:opacity-[0.22] text-foreground will-change-transform"
      >
        <div className="relative flex items-center justify-center">
          <span className="absolute h-[560px] w-[560px] rounded-full border border-dashed border-border/80" />
          <span className="absolute h-[420px] w-[420px] rounded-full border border-border/50" />
          <div className="animate-kudi-orbit">
            <KudiLogoMark className="h-[420px] w-[420px] sm:h-[500px] sm:w-[500px]" />
          </div>
        </div>
      </motion.div>

      {/* Secondary counter-rotating mark on bottom-left */}
      <motion.div
        style={reduced ? undefined : { y: layerFastY, rotate: layerRotateReverse }}
        className="absolute -left-20 bottom-[-6%] opacity-[0.12] dark:opacity-[0.16] text-foreground will-change-transform"
      >
        <div className="animate-kudi-orbit-slow">
          <KudiLogoMark className="h-[310px] w-[310px]" />
        </div>
      </motion.div>

      {/* Midground orbital accent near upper center */}
      <motion.div
        style={reduced ? undefined : { y: layerMidY, rotate: layerRotate }}
        className="hidden lg:block absolute left-[44%] top-[10%] opacity-[0.14] dark:opacity-[0.18] text-foreground will-change-transform"
      >
        <div className="animate-kudi-orbit">
          <KudiLogoMark className="h-[116px] w-[116px]" />
        </div>
      </motion.div>

      {/* Parallax Chain Logo Pattern: Solana, Monad & Stellar */}
      <motion.div
        style={reduced ? undefined : { y: layerFastY, rotate: layerRotate }}
        className="hidden sm:flex absolute left-[5%] top-[14%] h-16 w-16 items-center justify-center rounded-2xl border border-border/60 bg-surface/60 p-3 opacity-[0.18] dark:opacity-[0.22] will-change-transform"
      >
        <img src="/logos/solana.png" alt="" className="h-full w-full object-contain" />
      </motion.div>

      <motion.div
        style={reduced ? undefined : { y: layerMidY, rotate: layerRotateReverse }}
        className="hidden md:flex absolute left-[46%] bottom-[14%] h-20 w-20 items-center justify-center rounded-2xl border border-border/60 bg-surface/60 p-3.5 opacity-[0.16] dark:opacity-[0.2] will-change-transform"
      >
        <img src="/logos/monad.png" alt="" className="h-full w-full object-contain" />
      </motion.div>

      <motion.div
        style={reduced ? undefined : { y: layerSlowY, rotate: layerRotate }}
        className="hidden sm:flex absolute right-[6%] bottom-[10%] h-16 w-16 items-center justify-center rounded-2xl border border-border/60 bg-surface/60 p-3 opacity-[0.16] dark:opacity-[0.22] will-change-transform"
      >
        <img
          src="/logos/stellar.svg"
          alt=""
          className="h-full w-full object-contain dark:invert"
        />
      </motion.div>
    </div>
  );
}
