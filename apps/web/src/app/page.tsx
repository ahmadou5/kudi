'use client';

import * as React from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  Globe,
  Layers,
  Moon,
  Shield,
  Sun,
  Zap,
} from 'lucide-react';
import {
  CountUpMetric,
  LiveDot,
  MOTION_EASE,
  PhoneFrame,
  ScrollProgressBar,
  ScrollReveal,
} from '@/components/motion-primitives';
import {
  APK_CONFIG,
  ApkDownloadButton,
  ApkDownloadModal,
} from '@/components/apk-download';
import { ScrollWalkthrough } from '@/components/scroll-walkthrough';
import { SpendCalculator } from '@/components/spend-calculator';

const BANKS = [
  'GTBank',
  'OPay',
  'Moniepoint',
  'PalmPay',
  'Access Bank',
  'Zenith Bank',
  'Kuda',
  'UBA',
  'First Bank',
  'Wema Bank',
  'Stanbic IBTC',
  '+273 more NIP banks',
];

const FEATURES = [
  {
    tag: 'CUSTODY',
    title: 'Multi-Chain Self-Custody',
    description:
      'Deposit Solana USDC or Monad AUSD into your dedicated embedded wallet. Gas sponsorship and sweeping happen automatically so you never hunt for native tokens.',
    metric: 'Solana · Monad',
    Icon: Layers,
  },
  {
    tag: 'PAYOUT RAILS',
    title: 'Multi-Rail Failover Engine',
    description:
      'Every Naira transfer routes across our primary and standby rails (Bachs VA → Squad GTCO) with automatic reversal safety if a bank endpoint times out.',
    metric: '99.5% uptime',
    Icon: Zap,
  },
  {
    tag: 'FX ORACLE',
    title: 'Transparent Blended P2P Rates',
    description:
      'Live orderbook polling across Binance and Bybit P2P depth locks your rate before you confirm — with full rate-snapshot receipts on every payout.',
    metric: '60s refresh',
    Icon: Globe,
  },
  {
    tag: 'COMPLIANCE',
    title: 'Tiered BVN / NIN Verification',
    description:
      'Verify once in under 60 seconds via Dojah or Sumsub to unlock Tier 2 daily payout limits up to ₦10,000,000 with cryptographic audit trails.',
    metric: 'Up to ₦10M/day',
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
    a: 'Tap "Download Android APK" anywhere on this page to download kudi-android.apk. Open the downloaded file, allow "Install unknown apps" for your browser if prompted, and launch Kudi.',
  },
  {
    q: 'Which stablecoins and networks are supported?',
    a: 'Kudi supports USDC on Solana and AUSD/USDC on Monad EVM. Additional EVM chains can be enabled dynamically without requiring an app update.',
  },
  {
    q: 'Are there hidden fees or P2P chat delays?',
    a: 'Never. There are no P2P merchants to wait on and no chats or screenshots. You see the exact Naira amount and live rate before tapping Spend.',
  },
];

export default function LandingPage() {
  const [theme, setTheme] = React.useState<'dark' | 'light'>('dark');
  const [apkModalOpen, setApkModalOpen] = React.useState(false);
  const [openFaq, setOpenFaq] = React.useState<number | null>(0);
  const heroRef = React.useRef<HTMLElement>(null);
  const reduced = useReducedMotion();

  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroPhoneY = useTransform(heroScroll, [0, 1], [0, -28]);

  // Sync theme with documentElement & Playwright harness event
  React.useEffect(() => {
    const sync = (next: 'dark' | 'light') => {
      setTheme(next);
      document.documentElement.setAttribute('data-theme', next);
      if (next === 'dark') {
        document.documentElement.classList.add('dark');
        document.documentElement.classList.remove('light');
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
      }
    };

    try {
      const saved = localStorage.getItem('kudi-web-theme');
      if (saved === 'light' || saved === 'dark') sync(saved);
    } catch {}

    const onHarnessSync = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail === 'dark' || detail === 'light') sync(detail);
    };
    window.addEventListener('kudi-theme-sync', onHarnessSync);
    return () => window.removeEventListener('kudi-theme-sync', onHarnessSync);
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    if (next === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
    }
    try {
      localStorage.setItem('kudi-web-theme', next);
    } catch {}
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <ScrollProgressBar />

      {/* ─── STICKY HEADER ─── */}
      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5 sm:px-8">
          <a
            href="#"
            className="flex items-center gap-2.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 rounded-lg"
          >
            <img
              src="/logos/kudi-icon.png"
              alt="Kudi"
              className="h-8 w-8 rounded-lg border border-border object-cover"
            />
            <span className="text-base font-bold tracking-tight text-foreground">Kudi</span>
            <span className="hidden sm:inline-flex items-center rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              NGN
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-xs">
            <a
              href="#how-it-works"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              How it works
            </a>
            <a
              href="#calculator"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              Rates
            </a>
            <a
              href="#security"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              Security
            </a>
            <a
              href="#faq"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="grid h-9 w-9 place-items-center rounded-full border border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <ApkDownloadButton
              onOpen={() => setApkModalOpen(true)}
              size="sm"
              label="Get APK"
            />
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ─── SPLIT HERO ─── */}
        <section ref={heroRef} className="py-14 sm:py-20 lg:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              {/* Left Copy + Primary APK CTA */}
              <div className="lg:col-span-7 space-y-6">
                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.32, ease: MOTION_EASE }}
                >
                  <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-1.5 text-[11px] font-bold text-foreground">
                    <LiveDot />
                    <span>Live · 1 USDC = ₦1,585.50</span>
                  </span>
                </motion.div>

                <motion.h1
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.05, ease: MOTION_EASE }}
                  className="text-3xl sm:text-5xl lg:text-[52px] font-bold tracking-tight leading-[1.1] text-foreground"
                >
                  Hold stablecoins. Spend Naira to any Nigerian bank.
                </motion.h1>

                <motion.p
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
                  className="max-w-xl text-sm sm:text-base text-muted-foreground leading-relaxed"
                >
                  Deposit Solana USDC or Monad AUSD, keep your balance in dollars, and pay any of
                  284 Nigerian banks in seconds at live P2P rates — no P2P merchants, no waiting.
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
                  <a
                    href="#calculator"
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-surface px-6 text-xs font-bold text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                  >
                    <span>Calculate NGN Payout</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                </motion.div>

                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.2 }}
                  className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-[11px] text-muted-foreground"
                >
                  <span>{APK_CONFIG.version} · {APK_CONFIG.minAndroid}</span>
                  <span aria-hidden="true">·</span>
                  <span>284 NIP Banks</span>
                  <span aria-hidden="true">·</span>
                  <span>Self-Custody Wallets</span>
                </motion.div>
              </div>

              {/* Right Hero Phone Mockup with Subtle Scroll Parallax */}
              <div className="lg:col-span-5 flex justify-center lg:justify-end">
                <motion.div
                  style={reduced ? undefined : { y: heroPhoneY }}
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.45, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
                >
                  <PhoneFrame
                    src={`/screens/${theme}-home.png`}
                    alt="Kudi mobile app home screen showing USDC balance and confirmed NGN payouts"
                    caption="Kudi Android · Live Balance & Payouts"
                  />
                </motion.div>
              </div>
            </div>
          </div>
        </section>

        {/* ─── METRICS STRIP ─── */}
        <section className="border-t border-border bg-surface">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-border">
              <div className="py-6 sm:py-8 pr-4">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Bank Coverage
                </span>
                <span className="mt-2 block text-2xl sm:text-3xl font-bold text-foreground">
                  <CountUpMetric value={284} suffix="+" />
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
                  &lt;<CountUpMetric value={10} suffix="s" />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Direct to recipient bank
                </span>
              </div>

              <div className="py-6 sm:py-8 pr-4 lg:px-6">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Rail Reliability
                </span>
                <span className="mt-2 block text-2xl sm:text-3xl font-bold text-foreground">
                  <CountUpMetric value={99.5} decimals={1} suffix="%" />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Auto failover Bachs → Squad
                </span>
              </div>

              <div className="py-6 sm:py-8 pl-4 sm:pl-6">
                <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
                  Deposit Chains
                </span>
                <span className="mt-2 block text-2xl sm:text-3xl font-bold text-foreground">
                  <CountUpMetric value={2} />
                </span>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Solana USDC · Monad AUSD
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ─── STICKY-PHONE SCROLL WALKTHROUGH ─── */}
        <ScrollWalkthrough theme={theme} />

        {/* ─── LIVE SPEND CALCULATOR ─── */}
        <SpendCalculator onDownloadClick={() => setApkModalOpen(true)} />

        {/* ─── FLAT BENTO ARCHITECTURE & SECURITY ─── */}
        <section id="security" className="border-t border-border py-20 lg:py-28">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="max-w-2xl mb-12">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-3">
                INFRASTRUCTURE &amp; TRUST
              </p>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-foreground">
                Engineered for reliability, built for everyday Naira spend.
              </h2>
            </ScrollReveal>

            <div className="grid gap-5 md:grid-cols-2">
              {FEATURES.map((feat, idx) => {
                const Icon = feat.Icon;
                return (
                  <ScrollReveal key={feat.title} delay={idx * 0.05}>
                    <div className="h-full rounded-xl border border-border bg-surface p-6 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-3 mb-4">
                          <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                            {feat.tag}
                          </span>
                          <div className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-background text-success">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </div>
                        </div>
                        <h3 className="text-lg font-bold text-foreground">{feat.title}</h3>
                        <p className="mt-2.5 text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                          {feat.description}
                        </p>
                      </div>
                      <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground uppercase tracking-wider">Spec</span>
                        <span className="font-bold text-foreground">{feat.metric}</span>
                      </div>
                    </div>
                  </ScrollReveal>
                );
              })}
            </div>

            {/* Supported Banks Strip */}
            <ScrollReveal delay={0.1} className="mt-10 rounded-xl border border-border bg-surface p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                  Supported Nigerian Bank Rails
                </span>
                <span className="text-[11px] font-bold text-success">Instant NUBAN Lookup</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {BANKS.map((bank) => (
                  <span
                    key={bank}
                    className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
                  >
                    {bank}
                  </span>
                ))}
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* ─── FAQ ─── */}
        <section id="faq" className="border-t border-border py-20 lg:py-24">
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <ScrollReveal className="mb-10">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-3">
                FAQ
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Common questions
              </h2>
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
                    {isOpen && (
                      <div className="px-5 sm:px-6 pb-5 text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ─── FINAL APK DOWNLOAD BANNER ─── */}
        <section className="border-t border-border py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal>
              <div className="rounded-xl border border-border bg-surface px-6 py-10 sm:px-10 sm:py-12 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
                <div className="max-w-xl space-y-3">
                  <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-success">
                    <LiveDot />
                    Android Direct Release · {APK_CONFIG.version}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    Ready to spend stablecoins like Naira?
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    Download the signed Kudi Android APK ({APK_CONFIG.size},{' '}
                    {APK_CONFIG.minAndroid}) and make your first instant bank transfer in under two
                    minutes.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <ApkDownloadButton
                    onOpen={() => setApkModalOpen(true)}
                    size="lg"
                    label="Download Android APK"
                  />
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>
      </main>

      {/* ─── FOOTER ─── */}
      <footer className="border-t border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <img
              src="/logos/kudi-icon.png"
              alt="Kudi"
              className="h-6 w-6 rounded-md border border-border object-cover"
            />
            <span className="font-bold text-foreground">Kudi</span>
            <span>© {new Date().getFullYear()} · Multi-Chain NGN Spend</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <a href="#how-it-works" className="hover:text-foreground transition-colors">
              How it works
            </a>
            <a href="#calculator" className="hover:text-foreground transition-colors">
              Rates
            </a>
            <a href="#faq" className="hover:text-foreground transition-colors">
              FAQ
            </a>
            <a
              href={process.env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3001'}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Ops Console →
            </a>
          </div>
        </div>
      </footer>

      {/* ─── APK DOWNLOAD MODAL ─── */}
      <ApkDownloadModal open={apkModalOpen} onClose={() => setApkModalOpen(false)} />
    </div>
  );
}
