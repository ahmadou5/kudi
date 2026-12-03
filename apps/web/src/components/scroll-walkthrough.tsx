'use client';

import * as React from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
} from 'framer-motion';
import { ArrowDownLeft, Building2, CheckCircle2, TrendingUp } from 'lucide-react';
import { MOTION_EASE, PhoneFrame } from './motion-primitives';

interface WalkthroughStep {
  number: string;
  tag: string;
  title: string;
  description: string;
  metric: string;
  screenKey: 'deposit-sheet' | 'rates' | 'bank-picker' | 'home';
  screenCaption: string;
  Icon: React.ElementType;
}

const STEPS: WalkthroughStep[] = [
  {
    number: '01',
    tag: 'MULTI-CHAIN DEPOSIT',
    title: 'Fund with Solana USDC or Monad AUSD',
    description:
      'Every Kudi account gets dedicated self-custody deposit addresses with QR sharing. Send stablecoins from any exchange or wallet — gas is abstracted behind the scenes.',
    metric: 'Solana SPL · Monad EVM',
    screenKey: 'deposit-sheet',
    screenCaption: 'Instant Deposit QR Sheet',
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
    Icon: CheckCircle2,
  },
];

export function ScrollWalkthrough({ theme }: { theme: 'dark' | 'light' }) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = React.useState(0);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start center', 'end center'],
  });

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
      className="border-t border-border py-20 lg:py-28"
    >
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-2xl mb-12 lg:mb-16">
          <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-3">
            HOW KUDI WORKS
          </p>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-foreground">
            From on-chain USDC to a Nigerian bank alert in four taps.
          </h2>
          <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
            Scroll through the live app flow — or tap any step to preview the exact screen inside
            Kudi.
          </p>
        </div>

        <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
          {/* Left: 4 Scrollable / Clickable Story Beats */}
          <div className="lg:col-span-6 space-y-4">
            {STEPS.map((step, idx) => {
              const isActive = idx === activeIndex;
              const StepIcon = step.Icon;
              return (
                <button
                  key={step.number}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`w-full text-left rounded-xl border p-5 sm:p-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer ${
                    isActive
                      ? 'border-success bg-surface'
                      : 'border-border bg-surface/50 hover:bg-surface'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums ${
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

                  <h3 className="text-base sm:text-lg font-bold text-foreground">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                    {step.description}
                  </p>

                  <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground uppercase tracking-wider">
                      Capability
                    </span>
                    <span className="font-bold text-foreground tabular-nums">{step.metric}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Sticky Flat Phone Frame with Scroll-Synced Crossfade */}
          <div className="lg:col-span-6 lg:sticky lg:top-24 flex flex-col items-center">
            <div className="w-full rounded-xl border border-border bg-surface p-6 sm:p-8 flex flex-col items-center">
              {/* Step indicator pills */}
              <div className="mb-6 flex items-center gap-2">
                {STEPS.map((s, idx) => (
                  <button
                    key={s.number}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`Preview step ${s.number}: ${s.title}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === activeIndex
                        ? 'w-8 bg-success'
                        : 'w-2 bg-border hover:bg-muted-foreground'
                    }`}
                  />
                ))}
              </div>

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${theme}-${activeStep.screenKey}`}
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
                  transition={{ duration: reduced ? 0 : 0.24, ease: MOTION_EASE }}
                >
                  <PhoneFrame
                    src={screenSrc}
                    alt={`Kudi mobile app — ${activeStep.screenCaption}`}
                    caption={`${activeStep.number} · ${activeStep.screenCaption}`}
                  />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

