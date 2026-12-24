'use client';

import * as React from 'react';
import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  APK_CONFIG,
  ApkQrCode,
  ApkSha256Badge,
  getScannableApkUrl,
} from '@/components/apk-download';
import { KudiLogoPatternBackground } from '@/components/kudi-logo-pattern';
import {
  LiveDot,
  MOTION_EASE,
  ParallaxLayer,
  PhoneFrame,
  ScrollReveal,
} from '@/components/motion-primitives';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { useTheme } from '@/components/theme-provider';
import { usePublicStats } from '@/hooks/use-public-stats';

const DESKTOP_BROWSERS = [
  { name: 'Chrome', status: 'Coming Soon' },
  { name: 'Brave', status: 'Coming Soon' },
  { name: 'Firefox', status: 'Coming Soon' },
  { name: 'Edge', status: 'Coming Soon' },
  { name: 'Opera', status: 'Coming Soon' },
];

function formatChainNames(names: string[]): string {
  if (names.length === 0) return 'Solana, Monad, or Stellar';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} or ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
}

export function DownloadView() {
  const { theme } = useTheme();
  const stats = usePublicStats();
  const reduced = useReducedMotion();
  const [downloaded, setDownloaded] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  const banksCount = stats.supportedBanksCount;
  const chainSummary = formatChainNames(stats.activeChains.map((c) => c.name));

  const installSteps = React.useMemo(
    () => [
      {
        step: '01',
        title: APK_CONFIG.isApkAvailable
          ? 'Download kudi-android.apk'
          : 'Get the signed release build',
        detail: APK_CONFIG.isApkAvailable
          ? 'Tap the direct download button above to save the signed release build to your Android device.'
          : 'Request early access or follow our GitHub Releases page to get the signed APK as soon as the release is published.',
      },
      {
        step: '02',
        title: 'Allow browser installation',
        detail:
          'Open the downloaded APK from your notifications and enable "Install unknown apps" for your browser if prompted.',
      },
      {
        step: '03',
        title: 'Sign in and fund your wallet',
        detail: `Launch Kudi, verify with email OTP, deposit USDC or AUSD on ${chainSummary}, and send Naira to any of ${banksCount}+ Nigerian banks.`,
      },
    ],
    [banksCount, chainSummary]
  );

  const handleDownload = () => {
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2500);
  };

  const handleCopy = async () => {
    const scannable = getScannableApkUrl(APK_CONFIG.url);
    if (!scannable) return;
    try {
      await navigator.clipboard.writeText(scannable);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <SiteHeader />

      <main className="flex-1">
        {/* ─── HERO ─── */}
        <section className="relative overflow-hidden py-16 sm:py-24">
          <KudiLogoPatternBackground variant="hero" />

          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7 space-y-6">
                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.32, ease: MOTION_EASE }}
                >
                  <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface/90 px-3.5 py-1.5 text-[11px] font-bold text-foreground">
                    <LiveDot />
                    <span>
                      {APK_CONFIG.isApkAvailable
                        ? `Direct Signed Release · ${APK_CONFIG.version}`
                        : `Release Build Coming Soon · ${APK_CONFIG.minAndroid}`}
                    </span>
                  </span>
                </motion.div>

                <motion.h1
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.05, ease: MOTION_EASE }}
                  className="text-3xl sm:text-5xl font-bold tracking-[-0.025em] leading-[1.08] text-foreground"
                >
                  Download Kudi
                </motion.h1>

                <motion.p
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
                  className="max-w-xl text-sm sm:text-base text-muted-foreground leading-relaxed"
                >
                  {APK_CONFIG.isApkAvailable
                    ? 'Your multi-chain stablecoin wallet, built for instant Naira payouts. Install the verified Android APK today — iOS TestFlight and desktop extensions are next.'
                    : 'Your multi-chain stablecoin wallet, built for instant Naira payouts. Our signed Android release build is currently in final verification — request early access to get notified first.'}
                </motion.p>

                {/* Primary Android Action */}
                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.14, ease: MOTION_EASE }}
                  className="flex flex-wrap items-center gap-3 pt-1"
                >
                  {APK_CONFIG.isApkAvailable && APK_CONFIG.url ? (
                    <>
                      <a
                        href={APK_CONFIG.url}
                        download="kudi-android.apk"
                        onClick={handleDownload}
                        className="inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                      >
                        {downloaded ? (
                          <>
                            <Check className="h-4 w-4 text-success" aria-hidden="true" />
                            <span>Download Started</span>
                          </>
                        ) : (
                          <>
                            <Download className="h-4 w-4" aria-hidden="true" />
                            <span>Download Android APK ({APK_CONFIG.size})</span>
                          </>
                        )}
                      </a>

                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-xs font-bold text-foreground hover:bg-muted active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                            <span>APK Link Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy APK Link</span>
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <>
                      {APK_CONFIG.githubReleasesUrl ? (
                        <a
                          href={APK_CONFIG.githubReleasesUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                        >
                          <span>View GitHub Releases</span>
                          <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        </a>
                      ) : (
                        <Link
                          href="/support#contact-support"
                          className="inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                        >
                          <span>Request Early Access</span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      )}

                      {APK_CONFIG.githubReleasesUrl && (
                        <Link
                          href="/support#contact-support"
                          className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-xs font-bold text-foreground hover:bg-muted active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                        >
                          <span>Request Early Access</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </>
                  )}
                </motion.div>

                {/* Release Metadata Grid */}
                <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-surface/95 text-center max-w-md">
                  <div className="px-3 py-3">
                    <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                      {APK_CONFIG.isApkAvailable ? 'Version' : 'Status'}
                    </span>
                    <span className="mt-1 block text-xs font-bold tabular-nums">
                      {APK_CONFIG.isApkAvailable ? APK_CONFIG.version : 'Coming Soon'}
                    </span>
                  </div>
                  <div className="px-3 py-3">
                    <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                      {APK_CONFIG.isApkAvailable ? 'Size' : 'Target Build'}
                    </span>
                    <span className="mt-1 block text-xs font-bold tabular-nums">
                      {APK_CONFIG.isApkAvailable ? APK_CONFIG.size : APK_CONFIG.version}
                    </span>
                  </div>
                  <div className="px-3 py-3">
                    <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                      Minimum OS
                    </span>
                    <span className="mt-1 block text-xs font-bold">{APK_CONFIG.minAndroid}</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 relative flex justify-center lg:justify-end min-h-[560px] sm:min-h-[620px] items-center">
                {/* Left background phone (Rates) — slower parallax, subtle tilt */}
                <div className="hidden sm:block absolute -left-14 lg:-left-20 top-14 z-0 opacity-85 scale-[0.8] origin-center pointer-events-none">
                  <ParallaxLayer offset={24} rotateRange={[-7, -5]}>
                    <PhoneFrame
                      src={`/screens/${theme}-rates.png`}
                      alt="Kudi live P2P exchange rates screen"
                    />
                  </ParallaxLayer>
                </div>

                {/* Right background phone (Bank Picker) — faster parallax, opposite tilt */}
                <div className="hidden sm:block absolute -right-12 lg:-right-16 bottom-6 z-0 opacity-85 scale-[0.8] origin-center pointer-events-none">
                  <ParallaxLayer offset={82} rotateRange={[5, 8]}>
                    <PhoneFrame
                      src={`/screens/${theme}-bank-picker.png`}
                      alt={`Kudi ${banksCount}+ Nigerian NUBAN bank picker screen`}
                    />
                  </ParallaxLayer>
                </div>

                {/* Primary foreground phone (Home) */}
                <div className="relative z-10">
                  <ParallaxLayer offset={52} rotateRange={[1, -1.5]}>
                    <PhoneFrame
                      src={`/screens/${theme}-home.png`}
                      alt="Kudi mobile app home screen showing USDC balance and instant NGN payouts"
                      caption={
                        APK_CONFIG.isApkAvailable
                          ? `Kudi Android · ${APK_CONFIG.version}`
                          : 'Kudi Android · Release Preview'
                      }
                    />
                  </ParallaxLayer>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ─── KUDI ON MOBILE ─── */}
        <section className="border-t border-border py-16 sm:py-20 bg-surface">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="mb-10">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-2">
                MOBILE PLATFORMS
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                Kudi on Mobile
              </h2>
              <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
                Your stablecoin wallet and instant Naira bank rail, wherever you go.
              </p>
            </ScrollReveal>

            <div className="grid gap-5 md:grid-cols-2">
              <ScrollReveal>
                <div
                  className={`h-full rounded-xl border ${
                    APK_CONFIG.isApkAvailable ? 'border-success/50' : 'border-border'
                  } bg-background p-6 flex flex-col justify-between gap-6`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      {APK_CONFIG.isApkAvailable ? (
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-success">
                          <LiveDot />
                          Available Now
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-success">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          Release Build Coming Soon
                        </span>
                      )}
                      <Smartphone className="h-5 w-5 text-success" aria-hidden="true" />
                    </div>
                    <h3 className="text-lg font-bold text-foreground">Android Direct APK</h3>
                    <p className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                      Signed production build for {APK_CONFIG.minAndroid}. Full support for{' '}
                      {chainSummary}, live P2P rates, and {banksCount}+ Nigerian NIP banks.
                    </p>

                    {APK_CONFIG.isApkAvailable && APK_CONFIG.url && (
                      <div className="pt-2 space-y-3">
                        <div className="flex items-center gap-4">
                          <ApkQrCode url={APK_CONFIG.url} className="h-20 w-20" />
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            Scan with your Android camera to download the verified APK directly to
                            your phone.
                          </p>
                        </div>
                        <ApkSha256Badge sha256={APK_CONFIG.sha256} />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-border">
                    {APK_CONFIG.isApkAvailable && APK_CONFIG.url ? (
                      <>
                        <a
                          href={APK_CONFIG.url}
                          download="kudi-android.apk"
                          onClick={handleDownload}
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-5 text-xs font-bold hover:opacity-90 active:scale-[0.97] transition-all"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Download APK</span>
                        </a>
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                          Verified release
                        </span>
                      </>
                    ) : APK_CONFIG.githubReleasesUrl ? (
                      <>
                        <a
                          href={APK_CONFIG.githubReleasesUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-5 text-xs font-bold hover:opacity-90 active:scale-[0.97] transition-all"
                        >
                          <span>GitHub Releases</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                        <Link
                          href="/support#contact-support"
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-surface px-4 text-xs font-bold text-foreground hover:bg-muted transition-colors"
                        >
                          <span>Request Early Access</span>
                        </Link>
                      </>
                    ) : (
                      <Link
                        href="/support#contact-support"
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-5 text-xs font-bold hover:opacity-90 active:scale-[0.97] transition-all"
                      >
                        <span>Request Early Access</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              </ScrollReveal>

              <ScrollReveal delay={0.06}>
                <div className="h-full rounded-xl border border-border bg-background p-6 flex flex-col justify-between gap-6">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Coming Soon
                      </span>
                      <Smartphone className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                    </div>
                    <h3 className="text-lg font-bold text-foreground">iOS · TestFlight Beta</h3>
                    <p className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                      Native iOS build with Face ID authentication and instant NIP payouts is
                      currently in internal testing. Reach out to support to request early
                      TestFlight access.
                    </p>
                  </div>

                  <div className="pt-4 border-t border-border">
                    <a
                      href="mailto:support@kudi.app?subject=Kudi%20iOS%20TestFlight%20Access"
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-xs font-bold text-foreground hover:bg-muted active:scale-[0.97] transition-all"
                    >
                      <span>Request iOS Beta Invite</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </ScrollReveal>
            </div>
          </div>
        </section>

        {/* ─── 3-STEP ANDROID INSTALLATION ─── */}
        <section className="relative overflow-hidden border-t border-border py-16 sm:py-20">
          <KudiLogoPatternBackground variant="section" />
          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="mb-10">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-2">
                QUICK SETUP
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                Install in three steps
              </h2>
            </ScrollReveal>

            <div className="grid gap-5 md:grid-cols-3">
              {installSteps.map((item, idx) => (
                <ScrollReveal key={item.step} delay={idx * 0.06}>
                  <div className="h-full rounded-xl border border-border bg-surface/95 p-6 space-y-3">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-success/40 bg-success/10 text-xs font-bold text-success tabular-nums">
                      {item.step}
                    </span>
                    <h3 className="text-base font-bold text-foreground">{item.title}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">{item.detail}</p>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>

        {/* ─── KUDI ON DESKTOP ─── */}
        <section className="border-t border-border py-16 sm:py-20 bg-surface">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-widest text-muted-foreground font-bold mb-2">
                  ROADMAP
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                  Kudi on Desktop
                </h2>
                <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
                  Browser extensions for desktop treasury and stablecoin-to-NGN workflows.
                </p>
              </div>
              <Link
                href="/support"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-success hover:underline"
              >
                <span>Need installation help?</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </ScrollReveal>

            <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
              {DESKTOP_BROWSERS.map((browser, idx) => (
                <ScrollReveal key={browser.name} delay={idx * 0.04}>
                  <div className="rounded-xl border border-border bg-background p-5 flex flex-col justify-between gap-4">
                    <div className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-surface text-muted-foreground">
                      {idx % 2 === 0 ? (
                        <Globe className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Laptop className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-foreground">{browser.name}</h3>
                      <span className="mt-1 inline-block text-[10px] uppercase tracking-wider text-muted-foreground">
                        {browser.status}
                      </span>
                    </div>
                  </div>
                </ScrollReveal>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter supportedBanksCount={banksCount} />
    </div>
  );
}
