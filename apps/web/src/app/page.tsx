'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  Globe,
  Layers,
  Shield,
  Zap,
} from 'lucide-react';
import {
  CountUpMetric,
  LiveDot,
  MOTION_EASE,
  ParallaxLayer,
  ParallaxSection,
  PhoneFrame,
  SPRING_CRITICALLY_DAMPED,
  ScrollReveal,
} from '@/components/motion-primitives';
import {
  APK_CONFIG,
  ApkDownloadButton,
  ApkDownloadModal,
} from '@/components/apk-download';
import { ScrollWalkthrough } from '@/components/scroll-walkthrough';
import { SpendCalculator } from '@/components/spend-calculator';
import { KudiLogoPatternBackground } from '@/components/kudi-logo-pattern';
import { CardLogoPattern, type CardPatternVariant } from '@/components/card-logo-pattern';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { useTheme } from '@/components/theme-provider';
import {
  ChainLogoAvatar,
  ChainLogoStack,
  SUPPORTED_TOKENS,
  SupportedBanksPanel,
  TokenLogoAvatar,
  useNigerianBanks,
} from '@/components/ecosystem-logos';
import { usePublicStats } from '@/hooks/use-public-stats';

const FEATURES: Array<{
  tag: string;
  title: string;
  description: string;
  metric: string;
  pattern: CardPatternVariant;
  Icon: React.ElementType;
}> = [
  {
    tag: 'CUSTODY',
    title: 'Multi-Chain Self-Custody',
    description:
      'Deposit Solana USDC, Monad AUSD/USDC, or Stellar USDC into your dedicated embedded wallet. Gas sponsorship and sweeping happen automatically so you never hunt for native tokens.',
    metric: 'Solana · Monad · Stellar',
    pattern: 'chains',
    Icon: Layers,
  },
  {
    tag: 'PAYOUT RAILS',
    title: 'Multi-Rail Failover Engine',
    description:
      'Every Naira transfer routes across our primary and standby rails (Bachs VA → Squad GTCO) with automatic reversal safety if a bank endpoint times out.',
    metric: '99.5% uptime',
    pattern: 'rails',
    Icon: Zap,
  },
  {
    tag: 'FX ORACLE',
    title: 'Transparent Blended P2P Rates',
    description:
      'Live orderbook polling across Binance and Bybit P2P depth locks your rate before you confirm — with full rate-snapshot receipts on every payout.',
    metric: '60s refresh',
    pattern: 'fx',
    Icon: Globe,
  },
  {
    tag: 'COMPLIANCE',
    title: 'Tiered BVN / NIN Verification',
    description:
      'Verify once in under 60 seconds via Dojah or Sumsub to unlock Tier 2 daily payout limits up to ₦10,000,000 with cryptographic audit trails.',
    metric: 'Up to ₦10M/day',
    pattern: 'compliance',
    Icon: Shield,
  },
];

const FAQS = [
  {
    q: 'How fast do Naira payouts arrive in my bank account?',
    a: 'Most payouts settle via NIBSS Instant Payment (NIP) in under 10 seconds. If the primary rail experiences latency, Kudi automatically fails over to the standby rail.',
  },
  {
    q: 'How do I install the Kudi Android APK safely?',
    a: 'Tap "Download Android APK" or visit our /download page to get kudi-android.apk. Open the downloaded file, allow "Install unknown apps" for your browser if prompted, and launch Kudi.',
  },
  {
    q: 'Which stablecoins and networks are supported?',
    a: 'Kudi supports USDC on Solana (SPL), AUSD/USDC on Monad EVM, and USDC on Stellar. Additional networks can be enabled dynamically without requiring an app update.',
  },
  {
    q: 'Are there hidden fees or P2P chat delays?',
    a: 'Never. There are no P2P merchants to wait on and no chats or screenshots. You see the exact Naira amount and live rate before tapping Spend.',
  },
];

export default function LandingPage() {
  const { theme } = useTheme();
  const stats = usePublicStats();
  const { totalCount: directoryBanksCount } = useNigerianBanks();
  const liveBanksCount = Math.max(stats.supportedBanksCount, directoryBanksCount);
  const [apkModalOpen, setApkModalOpen] = React.useState(false);
  const [openFaq, setOpenFaq] = React.useState<number | null>(0);
  const heroRef = React.useRef<HTMLElement>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });

  const smoothHero = useSpring(heroScroll, {
    stiffness: 150,
    damping: 26,
    mass: 0.35,
  });

  const heroCopyY = useTransform(smoothHero, [0, 1], [0, 64]);
  const heroPhoneY = useTransform(smoothHero, [0, 1], [0, -108]);
  const heroPhoneScale = useTransform(smoothHero, [0, 1], [1, 0.95]);
  const heroPhoneRotate = useTransform(smoothHero, [0, 1], [0, -2.5]);
  const floatChipTopY = useTransform(smoothHero, [0, 1], [0, -155]);
  const floatChipBottomY = useTransform(smoothHero, [0, 1], [0, -42]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <SiteHeader onOpenApk={() => setApkModalOpen(true)} />

      <main className="flex-1">
        {/* ─── STAGE 1: SPLIT HERO WITH ANIMATED LOGO PATTERN & MULTI-LAYER PARALLAX ─── */}
        <ParallaxSection zIndex={10} surface="canvas" fullStage recedeOnExit>
          <section ref={heroRef} className="relative py-16 sm:py-24 lg:py-28">
          <KudiLogoPatternBackground variant="hero" />

          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              {/* Left Copy + Primary APK CTA */}
              <motion.div
                style={reduced ? undefined : { y: heroCopyY }}
                className="lg:col-span-7 space-y-6 will-change-transform"
              >
                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.32, ease: MOTION_EASE }}
                >
                  <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface/90 px-3.5 py-1.5 text-[11px] font-bold text-foreground tabular-nums">
                    <LiveDot />
                    <TokenLogoAvatar token={SUPPORTED_TOKENS[0]} size="xs" />
                    <span>
                      Live · 1 USDC = ₦
                      {stats.rateNGN.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </span>
                </motion.div>

                <motion.h1
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.05, ease: MOTION_EASE }}
                  className="text-3xl sm:text-5xl lg:text-[52px] font-bold tracking-[-0.025em] leading-[1.08] text-foreground"
                >
                  Hold stablecoins. Spend Naira to any Nigerian bank.
                </motion.h1>

                <motion.p
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
                  className="max-w-xl text-sm sm:text-base text-muted-foreground leading-relaxed"
                >
                  Deposit USDC or AUSD across Solana, Monad, and Stellar, keep your balance in
                  dollars, and pay any of 284 Nigerian banks in seconds at live P2P rates.
                </motion.p>

                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.15, ease: MOTION_EASE }}
                  className="flex flex-wrap items-center gap-3 pt-1"
                >
                  <ApkDownloadButton
                    onOpen={() => setApkModalOpen(true)}
                    size="lg"
                    label="Download Android APK"
                  />
                  <Link
                    href="/download"
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-surface px-6 text-xs font-bold text-foreground hover:bg-muted active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                  >
                    <span>All Platforms</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </motion.div>

                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.2 }}
                  className="space-y-3 pt-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {stats.activeChains.map((chain) => (
                      <span
                        key={chain.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/90 px-2.5 py-1 text-[11px] font-bold text-foreground"
                      >
                        <ChainLogoAvatar chain={chain} size="xs" />
                        <span>{chain.name}</span>
                      </span>
                    ))}
                    {SUPPORTED_TOKENS.map((token) => (
                      <span
                        key={token.symbol}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/90 px-2.5 py-1 text-[11px] text-muted-foreground"
                      >
                        <TokenLogoAvatar token={token} size="xs" />
                        <span>{token.symbol}</span>
                      </span>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-muted-foreground">
                    <span>{APK_CONFIG.version} · {APK_CONFIG.minAndroid}</span>
                    <span aria-hidden="true">·</span>
                    <span>{liveBanksCount}+ NIP Banks</span>
                    {stats.totalCompletedTransactions !== null && stats.totalCompletedTransactions > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-foreground font-bold tabular-nums">
                          {stats.totalCompletedTransactions.toLocaleString()} settled txs
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Self-Custody Wallets</span>
                  </div>
                </motion.div>
              </motion.div>

              {/* Right Hero Phone Mockup with Multi-Depth Scroll Parallax */}
              <div className="lg:col-span-5 relative flex justify-center lg:justify-end">
                {/* Floating Settlement Depth Chip (faster parallax) */}
                <motion.div
                  style={reduced ? undefined : { y: floatChipTopY }}
                  initial={reduced ? { opacity: 1 } : { opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: reduced ? 0 : 0.45, delay: reduced ? 0 : 0.22, ease: MOTION_EASE }}
                  className="hidden sm:flex absolute -left-2 lg:-left-8 top-10 z-20 items-center gap-2.5 rounded-xl border border-border kudi-glass-chrome px-3.5 py-2.5 text-[11px] shadow-sm will-change-transform"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-white p-0.5 overflow-hidden border border-border/60 shrink-0">
                    <img src="/logos/gtbank.png" alt="GTBank" className="h-full w-full object-contain" />
                  </span>
                  <div>
                    <p className="font-bold text-foreground">₦250,000 Sent</p>
                    <p className="text-[10px] text-muted-foreground">GTBank · 4.2s NIP</p>
                  </div>
                </motion.div>

                {/* Primary Phone */}
                <motion.div
                  style={reduced ? undefined : { y: heroPhoneY, scale: heroPhoneScale, rotate: heroPhoneRotate }}
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.5, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
                  className="relative z-10 will-change-transform"
                >
                  <PhoneFrame
                    src={`/screens/${theme}-home.png`}
                    alt="Kudi mobile app home screen showing USDC balance and confirmed NGN payouts"
                    caption="Kudi Android · Live Balance & Payouts"
                  />
                </motion.div>

                {/* Floating Chain Depth Chip (slower parallax) */}
                <motion.div
                  style={reduced ? undefined : { y: floatChipBottomY }}
                  initial={reduced ? { opacity: 1 } : { opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: reduced ? 0 : 0.45, delay: reduced ? 0 : 0.28, ease: MOTION_EASE }}
                  className="hidden sm:flex absolute right-0 lg:-right-4 bottom-16 z-20 items-center gap-2.5 rounded-xl border border-border kudi-glass-chrome px-3.5 py-2.5 text-[11px] shadow-sm will-change-transform"
                >
                  <ChainLogoStack size="sm" />
                  <div>
                    <p className="font-bold text-foreground">Solana · Monad · Stellar</p>
                    <p className="text-[10px] text-muted-foreground">USDC &amp; AUSD · Zero gas</p>
                  </div>
                </motion.div>
              </div>
            </div>
          </div>
        </section>
        </ParallaxSection>

        {/* ─── STAGE 2: LIVE METRICS STRIP + STICKY-PHONE SCROLL WALKTHROUGH ─── */}
        <ParallaxSection zIndex={20} surface="surface" elevated recedeOnExit={false}>
        <section className="border-b border-border/80">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-border">
              <div className="py-6 sm:py-8 pr-4">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Bank Coverage
                </span>
                <span className="mt-2 block text-2xl sm:text-3xl font-bold text-foreground">
                  <CountUpMetric value={liveBanksCount} suffix="+" />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Nigerian NIP banks &amp; MFBs
                </span>
              </div>

              <div className="py-6 sm:py-8 px-4 sm:px-6">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Median Settlement
                </span>
                <span className="mt-2 block text-2xl sm:text-3xl font-bold text-success">
                  &lt;<CountUpMetric value={stats.medianSettlementSeconds} suffix="s" />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  {stats.totalCompletedTransactions && stats.totalCompletedTransactions > 0
                    ? `${stats.totalCompletedTransactions.toLocaleString()} live settled txs`
                    : 'Direct to recipient bank'}
                </span>
              </div>

              <div className="py-6 sm:py-8 pr-4 lg:px-6">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Rail Reliability
                </span>
                <span className="mt-2 block text-2xl sm:text-3xl font-bold text-foreground">
                  <CountUpMetric value={stats.railReliabilityPct} decimals={1} suffix="%" />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Auto failover Bachs → Squad
                </span>
              </div>

              <div className="py-6 sm:py-8 pl-4 sm:pl-6">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Active Chains
                </span>
                <span className="mt-2 flex items-center gap-2.5 text-2xl sm:text-3xl font-bold text-foreground">
                  <CountUpMetric value={stats.activeChainCount} />
                  <ChainLogoStack size="sm" />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  {stats.activeChains.map((c) => c.name).join(' · ')}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ─── STICKY-PHONE SCROLL WALKTHROUGH ─── */}
        <ScrollWalkthrough theme={theme} />
        </ParallaxSection>

        {/* ─── STAGE 3: LIVE SPEND CALCULATOR ─── */}
        <ParallaxSection zIndex={30} surface="canvas" elevated fullStage recedeOnExit>
          <SpendCalculator
            rateNGN={stats.rateNGN}
            spreadPercentage={stats.spreadPercentage}
            onDownloadClick={() => setApkModalOpen(true)}
          />
        </ParallaxSection>

        {/* ─── STAGE 4: PARALLAX BENTO ARCHITECTURE & SECURITY ─── */}
        <ParallaxSection zIndex={40} surface="surface" elevated fullStage recedeOnExit>
        <section id="security" className="relative py-24 lg:py-32">
          <KudiLogoPatternBackground variant="section" />

          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="max-w-2xl mb-16">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-3">
                INFRASTRUCTURE &amp; TRUST
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-[-0.02em] text-foreground">
                Engineered for reliability, built for everyday Naira spend.
              </h2>
            </ScrollReveal>

            <div className="grid gap-8 md:grid-cols-2 lg:gap-10">
              {FEATURES.map((feat, idx) => {
                const Icon = feat.Icon;
                const parallaxOffset = idx % 2 === 0 ? 44 : -32;
                return (
                  <ParallaxLayer key={feat.title} offset={parallaxOffset}>
                    <ScrollReveal delay={idx * 0.05} className="h-full">
                      <div className="group relative overflow-hidden h-full rounded-xl border border-border bg-surface/95 p-6 flex flex-col justify-between transition-colors hover:border-success/50">
                        <CardLogoPattern variant={feat.pattern} />
                        <div className="relative z-10">
                          <div className="flex items-center justify-between gap-3 mb-4">
                            <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                              {feat.tag}
                            </span>
                            <div className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-background text-success">
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </div>
                          </div>
                          <h3 className="text-lg font-bold text-foreground">{feat.title}</h3>
                          <p className="mt-2.5 text-xs sm:text-[13px] text-muted-foreground leading-relaxed max-w-[92%]">
                            {feat.description}
                          </p>
                        </div>
                        <div className="relative z-10 mt-6 pt-4 border-t border-border/80 flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground uppercase tracking-wider">Spec</span>
                          <span className="font-bold text-foreground">{feat.metric}</span>
                        </div>
                      </div>
                    </ScrollReveal>
                  </ParallaxLayer>
                );
              })}
            </div>

            {/* Supported Chains, Stablecoins & Nigerian Bank Rails */}
            <ScrollReveal delay={0.1} className="mt-12 rounded-xl border border-border bg-surface/95 p-6 space-y-6">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                    Integrated Networks &amp; Stablecoins
                  </span>
                  <span className="text-[11px] font-bold text-success">Multi-Chain Auto-Sweep</span>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {stats.activeChains.map((chain) => (
                    <span
                      key={chain.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                    >
                      <ChainLogoAvatar chain={chain} size="sm" />
                      <span className="font-bold">{chain.name}</span>
                      <span className="text-[10px] text-muted-foreground">{chain.token}</span>
                    </span>
                  ))}
                  {SUPPORTED_TOKENS.map((token) => (
                    <span
                      key={token.symbol}
                      className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                    >
                      <TokenLogoAvatar token={token} size="sm" />
                      <span className="font-bold">{token.symbol}</span>
                      <span className="text-[10px] text-muted-foreground">{token.name}</span>
                    </span>
                  ))}
                </div>
              </div>

              <SupportedBanksPanel />
            </ScrollReveal>
          </div>
        </section>
        </ParallaxSection>

        {/* ─── STAGE 5: FAQ & FINAL APK DOWNLOAD BANNER ─── */}
        <ParallaxSection zIndex={50} surface="canvas" elevated recedeOnExit={false}>
        <section id="faq" className="py-24 lg:py-32">
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <ScrollReveal className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-3">
                  FAQ
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                  Common questions
                </h2>
              </div>
              <Link
                href="/support"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-success hover:underline"
              >
                <span>Visit Help Center</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </ScrollReveal>

            <div className="rounded-xl border border-border bg-surface divide-y divide-border overflow-hidden">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full flex items-center justify-between gap-4 px-5 sm:px-6 py-4 text-left hover:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-success/60 cursor-pointer"
                    >
                      <span className="text-xs sm:text-sm font-bold text-foreground">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-foreground' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={reduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                          transition={reduced ? { duration: 0 } : SPRING_CRITICALLY_DAMPED}
                          className="overflow-hidden"
                        >
                          <div className="px-5 sm:px-6 pb-5 text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                            {item.a}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ─── FINAL APK DOWNLOAD BANNER WITH ANIMATED LOGO PATTERN ─── */}
        <section className="border-t border-border py-24 lg:py-32">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal>
              <div className="relative overflow-hidden rounded-xl border border-border bg-surface px-6 py-10 sm:px-10 sm:py-12 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
                <KudiLogoPatternBackground variant="banner" />

                <div className="relative z-10 max-w-xl space-y-3">
                  <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-success">
                    <LiveDot />
                    Android Direct Release · {APK_CONFIG.version}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                    Ready to spend stablecoins like Naira?
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Download the signed Kudi Android APK ({APK_CONFIG.size},{' '}
                    {APK_CONFIG.minAndroid}) and make your first instant bank transfer in under two
                    minutes.
                  </p>
                </div>

                <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
                  <ApkDownloadButton
                    onOpen={() => setApkModalOpen(true)}
                    size="lg"
                    label="Download Android APK"
                  />
                  <Link
                    href="/download"
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-background px-5 text-xs font-bold text-foreground hover:bg-muted active:scale-[0.97] transition-all"
                  >
                    <span>Release Details</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>
        </ParallaxSection>
      </main>

      <SiteFooter />

      {/* ─── APK DOWNLOAD MODAL ─── */}
      <ApkDownloadModal open={apkModalOpen} onClose={() => setApkModalOpen(false)} />
    </div>
  );
}
