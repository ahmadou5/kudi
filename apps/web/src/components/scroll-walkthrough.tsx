'use client';

import * as React from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from 'framer-motion';
import { ArrowDownLeft, Building2, CheckCircle2, TrendingUp } from 'lucide-react';
import { PhoneFrame, SPRING_CRITICALLY_DAMPED } from './motion-primitives';
import { KudiLogoPatternBackground } from './kudi-logo-pattern';
import { CardLogoPattern, type CardPatternVariant } from './card-logo-pattern';
import {
  ChainLogoStack,
  SUPPORTED_CHAINS,
  SUPPORTED_TOKENS,
  TokenLogoAvatar,
  type ChainInfo,
} from './ecosystem-logos';
import { formatPayoutRailLabel } from '@/hooks/use-public-stats';

interface WalkthroughStep {
  number: string;
  shortLabel: string;
  tag: string;
  title: string;
  description: string;
  metric: string;
  screenKey: 'deposit-sheet' | 'rates' | 'bank-picker' | 'send-usd' | 'send-gbp' | 'home';
  screenCaption: string;
  pattern: CardPatternVariant;
  Icon: React.ElementType;
}

function formatChainList(chains: ChainInfo[]): string {
  const names = chains.map((c) => c.name);
  if (names.length === 0) return 'Solana, Monad, or Stellar';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
}

export function ScrollWalkthrough({
  theme,
  activeChains = SUPPORTED_CHAINS,
  supportedBanksCount = 284,
  activePaymentProvider = 'bachs',
  medianSettlementSeconds = 10,
}: {
  theme: 'dark' | 'light';
  activeChains?: ChainInfo[];
  supportedBanksCount?: number;
  activePaymentProvider?: string;
  medianSettlementSeconds?: number;
}) {
  const reduced = useReducedMotion();
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [direction, setDirection] = React.useState(1);
  const cardRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const isManualClickRef = React.useRef(false);

  const chains = activeChains.length > 0 ? activeChains : SUPPORTED_CHAINS;
  const banksCount = supportedBanksCount > 0 ? supportedBanksCount : 284;
  const settlementSeconds = medianSettlementSeconds > 0 ? medianSettlementSeconds : 10;

  const steps: WalkthroughStep[] = React.useMemo(
    () => [
      {
        number: '01',
        shortLabel: 'Deposit',
        tag: 'MULTI-CHAIN DEPOSIT',
        title: 'Deposit USDC or AUSD',
        description: `Fund from ${formatChainList(chains)}. Gas is sponsored automatically.`,
        metric: chains.map((c) => c.name).join(' · '),
        screenKey: 'deposit-sheet',
        screenCaption: 'Instant Deposit Sheet',
        pattern: 'chains',
        Icon: ArrowDownLeft,
      },
      {
        number: '02',
        shortLabel: 'Convert',
        tag: 'MULTI-CURRENCY CONVERT',
        title: 'Convert USD, EUR, GBP & NGN',
        description:
          'Swap between USDC, NGN, USD, EUR, and GBP at live rates with transparent fees shown upfront.',
        metric: 'USD · EUR · GBP · NGN',
        screenKey: 'rates',
        screenCaption: 'Instant Multi-Currency Convert',
        pattern: 'fx',
        Icon: TrendingUp,
      },
      {
        number: '03',
        shortLabel: 'Banks',
        tag: 'LOCAL & GLOBAL RAILS',
        title: `Send to ${banksCount}+ local & global banks`,
        description:
          'GTBank, OPay, Moniepoint, Zenith, Kuda via NIP — plus USD ACH/Wire, EUR SEPA & GBP Faster Payments.',
        metric: `${banksCount}+ NIP + Global`,
        screenKey: 'bank-picker',
        screenCaption: 'Local & Global Bank Payouts',
        pattern: 'banks',
        Icon: Building2,
      },
      {
        number: '04',
        shortLabel: 'USD',
        tag: 'USD ACH & FEDWIRE',
        title: 'Send USD via ACH & Wire',
        description:
          'Payout straight from your USD balance to US bank accounts via ACH or Fedwire with zero hidden markups.',
        metric: 'USD · ACH / Fedwire',
        screenKey: 'send-usd',
        screenCaption: 'Send USD (ACH / Fedwire)',
        pattern: 'fx',
        Icon: CheckCircle2,
      },
      {
        number: '05',
        shortLabel: 'GBP',
        tag: 'UK FASTER PAYMENTS',
        title: 'Send GBP via Faster Payments',
        description:
          'Transfer Pounds to any UK sort code & account number via Faster Payments — plus EUR SEPA IBAN.',
        metric: 'GBP · UK Faster Payments',
        screenKey: 'send-gbp',
        screenCaption: 'Send GBP (UK Faster Payments)',
        pattern: 'rails',
        Icon: CheckCircle2,
      },
    ],
    [chains, banksCount, activePaymentProvider, settlementSeconds]
  );

  const selectStep = React.useCallback((nextIdx: number, fromClick = false) => {
    setActiveIndex((prev) => {
      if (prev === nextIdx) return prev;
      setDirection(nextIdx > prev ? 1 : -1);
      return nextIdx;
    });
    if (fromClick) {
      isManualClickRef.current = true;
      window.setTimeout(() => {
        isManualClickRef.current = false;
      }, 650);
    }
  }, []);

  // 1:1 viewport-center IntersectionObserver locked directly to each desktop step card
  React.useEffect(() => {
    const els = cardRefs.current.filter((el): el is HTMLButtonElement => el !== null);
    if (els.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (isManualClickRef.current) return;
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length > 0) {
          const idx = Number(visible[0].target.getAttribute('data-step-index'));
          if (!Number.isNaN(idx)) selectStep(idx);
        }
      },
      {
        rootMargin: '-34% 0px -38% 0px',
        threshold: [0.1, 0.4, 0.75],
      }
    );

    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [selectStep]);

  const activeStep = steps[activeIndex];
  const screenSrc = `/screens/${theme}-${activeStep.screenKey}.png`;

  return (
    <section
      id="how-it-works"
      className="relative border-t border-border py-16 sm:py-24 lg:py-28"
    >
      <KudiLogoPatternBackground variant="section" />

      <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-xl mb-10 lg:mb-14">
          <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-2.5">
            HOW KUDI WORKS
          </p>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-[-0.02em] text-foreground">
            USDC to Naira bank alert in four taps.
          </h2>
        </div>

        {/* ─── MOBILE VIEW (< lg): Interactive 4-Tab Switcher + Phone + Active Card ─── */}
        <div className="lg:hidden space-y-6">
          {/* Compact 4-step pill bar */}
          <div
            role="tablist"
            aria-label="Walkthrough steps"
            className="grid grid-cols-4 gap-1.5 rounded-xl border border-border bg-surface p-1.5"
          >
            {steps.map((step, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={step.number}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => selectStep(idx, true)}
                  className={`relative rounded-lg py-2 px-1 text-center transition-colors cursor-pointer ${
                    isActive
                      ? 'text-foreground font-bold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="mobile-step-pill"
                      transition={reduced ? { duration: 0 } : SPRING_CRITICALLY_DAMPED}
                      className="absolute inset-0 rounded-lg border border-success/50 bg-background"
                    />
                  )}
                  <span className="relative z-10 block text-[10px] text-success tabular-nums">
                    {step.number}
                  </span>
                  <span className="relative z-10 block text-[11px] truncate">
                    {step.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Interactive Phone Stage — stationary hardware, animated screen */}
          <div className="relative overflow-hidden rounded-2xl border border-border bg-surface/90 p-5 flex flex-col items-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(16,185,129,0.08),transparent_64%)]"
            />
            <div className="relative z-10">
              <PhoneFrame
                src={screenSrc}
                alt={`Kudi mobile app — ${activeStep.screenCaption}`}
                caption={`${activeStep.number} · ${activeStep.screenCaption}`}
                transitionKey={`mobile-${theme}-${activeStep.screenKey}`}
                direction={direction}
                compact
              />
            </div>
          </div>

          {/* Active Step Summary Card */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`mobile-card-${activeStep.number}`}
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? { opacity: 1 } : { opacity: 0, y: -6 }}
              transition={reduced ? { duration: 0 } : SPRING_CRITICALLY_DAMPED}
              className="group relative overflow-hidden rounded-2xl border border-success bg-surface p-5"
            >
              <CardLogoPattern variant={activeStep.pattern} />
              <div className="relative z-10">
                <div className="flex items-center gap-2 mb-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-success bg-success/15 text-[10px] font-bold text-success tabular-nums">
                    {activeStep.number}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                    {activeStep.tag}
                  </span>
                </div>
                <h3 className="text-base font-bold text-foreground">{activeStep.title}</h3>
                <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-[85%]">
                  {activeStep.description}
                </p>
                <div className="mt-4 pt-3 border-t border-border/80 flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground uppercase tracking-wider">Spec</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {activeStep.metric}
                  </span>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* ─── DESKTOP VIEW (lg+): 1:1 Scroll-Synced Cards + Full-Height Centered Phone Stage ─── */}
        <div className="hidden lg:grid gap-10 lg:grid-cols-12 lg:items-stretch">
          {/* Left: 4 Crisp Cards synced 1:1 to viewport center */}
          <div className="lg:col-span-6 space-y-5">
            {steps.map((step, idx) => {
              const isActive = idx === activeIndex;
              const StepIcon = step.Icon;
              return (
                <motion.button
                  key={step.number}
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  data-step-index={idx}
                  type="button"
                  onClick={() => selectStep(idx, true)}
                  aria-current={isActive ? 'step' : undefined}
                  whileTap={reduced ? undefined : { scale: 0.99 }}
                  className={`group relative overflow-hidden w-full text-left rounded-2xl border p-6 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer ${
                    isActive
                      ? 'border-success bg-surface shadow-sm opacity-100'
                      : 'border-border bg-surface/55 opacity-65 hover:opacity-100 hover:bg-surface'
                  }`}
                >
                  {/* Spring-animated active left accent bar */}
                  {isActive && (
                    <motion.span
                      layoutId="walkthrough-active-bar"
                      transition={reduced ? { duration: 0 } : SPRING_CRITICALLY_DAMPED}
                      className="absolute left-0 top-4 bottom-4 w-[3px] rounded-r-full bg-success z-20"
                    />
                  )}

                  <CardLogoPattern variant={step.pattern} />

                  <div className="relative z-10">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-md border text-[10px] font-bold tabular-nums ${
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

                    <h3 className="text-lg font-bold text-foreground">{step.title}</h3>
                    <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-[78%]">
                      {step.description}
                    </p>

                    <div className="mt-5 pt-3 border-t border-border/80 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-muted-foreground uppercase tracking-wider">Spec</span>
                      <span className="inline-flex items-center gap-2 font-bold text-foreground tabular-nums">
                        {step.number === '01' && (
                          <>
                            <ChainLogoStack size="xs" chains={chains} />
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

          {/* Right: Full-height stage matching all 4 cards, phone vertically centered */}
          <div className="lg:col-span-6">
            <div className="relative h-full overflow-hidden rounded-3xl border border-border bg-surface/85 px-8 py-10 flex flex-col items-center justify-center">
              {/* Subtle radial ambient spotlight centered behind phone */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(16,185,129,0.08),transparent_62%)]"
              />

              <div className="relative z-10 lg:sticky lg:top-24 flex flex-col items-center">
                {/* Step progress pills */}
                <div className="mb-6 flex items-center gap-2">
                  {steps.map((s, idx) => (
                    <button
                      key={s.number}
                      type="button"
                      onClick={() => selectStep(idx, true)}
                      aria-label={`Preview step ${s.number}: ${s.title}`}
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        idx === activeIndex
                          ? 'w-10 bg-success'
                          : 'w-2.5 bg-border hover:bg-muted-foreground'
                      }`}
                    />
                  ))}
                </div>

                <PhoneFrame
                  src={screenSrc}
                  alt={`Kudi mobile app — ${activeStep.screenCaption}`}
                  caption={`${activeStep.number} · ${activeStep.screenCaption}`}
                  transitionKey={`${theme}-${activeStep.screenKey}`}
                  direction={direction}
                  compact
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
