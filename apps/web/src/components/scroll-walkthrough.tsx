'use client';

import * as React from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import { ArrowDownLeft, Building2, CheckCircle2, TrendingUp } from 'lucide-react';
import { MOTION_EASE, PhoneFrame } from './motion-primitives';
import { KudiLogoPatternBackground } from './kudi-logo-pattern';
import { CardLogoPattern, type CardPatternVariant } from './card-logo-pattern';
import {
  ChainLogoStack,
  SUPPORTED_TOKENS,
  TokenLogoAvatar,
} from './ecosystem-logos';

interface WalkthroughStep {
  number: string;
  tag: string;
  title: string;
  description: string;
  metric: string;
  screenKey: 'deposit-sheet' | 'rates' | 'bank-picker' | 'home';
  screenCaption: string;
  pattern: CardPatternVariant;
  Icon: React.ElementType;
}

const STEPS: WalkthroughStep[] = [
  {
    number: '01',
    tag: 'MULTI-CHAIN DEPOSIT',
    title: 'Fund with Solana, Monad, or Stellar',
    description:
      'Every Kudi account gets dedicated self-custody deposit addresses with QR sharing. Deposit USDC or AUSD from any exchange or wallet — gas is abstracted behind the scenes.',
    metric: 'Solana · Monad · Stellar',
    screenKey: 'deposit-sheet',
    screenCaption: 'Instant Deposit QR Sheet',
    pattern: 'chains',
    Icon: ArrowDownLeft,
  },
  {
    number: '02',
    tag: 'LIVE FX ORACLE',
    title: 'Real-time P2P rates, zero hidden markup',
    description:
      'Our rate engine blends live Binance and Bybit P2P orderbook depth every minute so you always see the exact Naira payout before you confirm.',
    metric: 'Blended P2P · 60s refresh',
    screenKey: 'rates',
    screenCaption: 'Live Exchange Rates Screen',
    pattern: 'fx',
    Icon: TrendingUp,
  },
  {
    number: '03',
    tag: 'NIGERIA BANK COVERAGE',
    title: 'Send to any of 284 Nigerian banks',
    description:
      'Search GTBank, OPay, Moniepoint, PalmPay, Access, Zenith, Kuda, UBA, or any microfinance bank. Instant NUBAN name verification prevents wrong transfers.',
    metric: '284 NIP banks & MFBs',
    screenKey: 'bank-picker',
    screenCaption: '284-Bank NUBAN Picker',
    pattern: 'banks',
    Icon: Building2,
  },
  {
    number: '04',
    tag: 'INSTANT SETTLEMENT',
    title: 'Naira lands in seconds with failover',
    description:
      'Automatic multi-rail failover (Bachs → Squad) ensures payouts clear even when a single banking partner degrades, with instant receipt confirmation.',
    metric: '< 10s median payout',
    screenKey: 'home',
    screenCaption: 'Confirmed Payout Feed',
    pattern: 'rails',
    Icon: CheckCircle2,
  },
];

export function ScrollWalkthrough({ theme }: { theme: 'dark' | 'light' }) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = React.useState(0);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 25%', 'end 75%'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 160,
    damping: 28,
    mass: 0.35,
  });

  const phoneTilt = useTransform(smoothProgress, [0, 0.5, 1], [-2, 0, 2]);

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    const idx = Math.min(STEPS.length - 1, Math.max(0, Math.floor(latest * STEPS.length)));
    setActiveIndex(idx);
  });

  const activeStep = STEPS[activeIndex];
  const screenSrc = `/screens/${theme}-${activeStep.screenKey}.png`;

  return (
    <section
      id="how-it-works"
      ref={containerRef}
      className="relative border-t border-border py-24 sm:py-32 lg:py-40"
    >
      <KudiLogoPatternBackground variant="section" />

      <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-2xl mb-16 lg:mb-24">
          <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-3">
            HOW KUDI WORKS
          </p>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-[-0.02em] text-foreground">
            From on-chain USDC to a Nigerian bank alert in four taps.
          </h2>
          <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
            Scroll through the live app flow — or tap any step to preview the exact screen inside
            Kudi.
          </p>
        </div>

        <div className="grid gap-12 lg:grid-cols-12 lg:items-start">
          {/* Left: 4 Spacious Scroll Story Beats giving parallax & sticky phone generous runway */}
          <div className="lg:col-span-6 space-y-8 lg:space-y-24 lg:py-10">
            {STEPS.map((step, idx) => {
              const isActive = idx === activeIndex;
              const StepIcon = step.Icon;
              return (
                <motion.button
                  key={step.number}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-current={isActive ? 'step' : undefined}
                  whileTap={reduced ? undefined : { scale: 0.99 }}
                  className={`group relative overflow-hidden w-full text-left rounded-2xl border p-6 sm:p-8 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer ${
                    isActive
                      ? 'border-success bg-surface shadow-sm opacity-100'
                      : 'border-border bg-surface/60 opacity-70 hover:opacity-100 hover:bg-surface'
                  }`}
                >
                  <CardLogoPattern variant={step.pattern} />
                  <div className="relative z-10">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums ${
                          isActive
                            ? 'border-success bg-success/15 text-success'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {step.number}
                      </span>
                      <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                        {step.tag}
                      </span>
                    </div>
                    <StepIcon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-success' : 'text-muted-foreground'
                      }`}
                      aria-hidden="true"
                    />
                  </div>

                  <h3 className="text-lg sm:text-xl font-bold text-foreground">
                    {step.title}
                  </h3>
                  <p className="mt-3 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    {step.description}
                  </p>

                  <div className="mt-6 pt-4 border-t border-border flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-muted-foreground uppercase tracking-wider">
                      Capability
                    </span>
                    <span className="inline-flex items-center gap-2 font-bold text-foreground tabular-nums">
                      {step.number === '01' && (
                        <>
                          <ChainLogoStack size="xs" />
                          <TokenLogoAvatar token={SUPPORTED_TOKENS[0]} size="xs" />
                        </>
                      )}
                      <span>{step.metric}</span>
                    </span>
                  </div>
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* Right: Sticky Flagship Phone Frame with Scroll-Synced Crossfade & Subtle Tilt */}
          <div className="lg:col-span-6 lg:sticky lg:top-24 flex flex-col items-center">
            <div className="w-full rounded-2xl border border-border bg-surface/90 p-8 sm:p-10 flex flex-col items-center">
              {/* Step indicator pills */}
              <div className="mb-8 flex items-center gap-2">
                {STEPS.map((s, idx) => (
                  <button
                    key={s.number}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`Preview step ${s.number}: ${s.title}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === activeIndex
                        ? 'w-10 bg-success'
                        : 'w-2.5 bg-border hover:bg-muted-foreground'
                    }`}
                  />
                ))}
              </div>

              <motion.div style={reduced ? undefined : { rotate: phoneTilt }}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`${theme}-${activeStep.screenKey}`}
                    initial={reduced ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduced ? { opacity: 1 } : { opacity: 0, y: -12, scale: 0.98 }}
                    transition={{ duration: reduced ? 0 : 0.28, ease: MOTION_EASE }}
                  >
                    <PhoneFrame
                      src={screenSrc}
                      alt={`Kudi mobile app — ${activeStep.screenCaption}`}
                      caption={`${activeStep.number} · ${activeStep.screenCaption}`}
                    />
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
