'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { useTheme } from './theme-provider';
import { APK_CONFIG, ApkDownloadButton, ApkDownloadModal } from './apk-download';
import { KudiLogoMark } from './kudi-logo-pattern';
import { ScrollProgressBar, SPRING_CRITICALLY_DAMPED } from './motion-primitives';

const NAV_LINKS = [
  { label: 'How it works', href: '/#how-it-works' },
  { label: 'Rates', href: '/#calculator' },
  { label: 'Download', href: '/download' },
  { label: 'Support', href: '/support' },
  { label: 'Careers', href: '/careers' },
];

export function SiteHeader({ onOpenApk }: { onOpenApk?: () => void }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const reduced = useReducedMotion();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [internalModalOpen, setInternalModalOpen] = React.useState(false);

  const openModal = onOpenApk ?? (() => setInternalModalOpen(true));

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  return (
    <>
      <ScrollProgressBar />
      <header className="sticky top-0 z-40 border-b border-border/80 kudi-glass-chrome">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link
            href="/"
            aria-label="Kudi homepage"
            className="group flex items-center gap-2.5 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 rounded-lg"
          >
            <div className="grid h-8 w-8 place-items-center rounded-lg border border-border bg-surface transition-transform duration-300 group-hover:rotate-45">
              <KudiLogoMark className="h-5 w-5 text-foreground" />
            </div>
            <span className="text-base font-bold tracking-tight text-foreground">Kudi</span>
            <span className="hidden sm:inline-flex items-center rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              NGN
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-xs">
            {NAV_LINKS.map((item) => {
              const isActive =
                item.href !== '/' && !item.href.startsWith('/#') && pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`transition-colors ${
                    isActive
                      ? 'font-bold text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <motion.button
              type="button"
              onClick={toggleTheme}
              whileTap={reduced ? undefined : { scale: 0.94 }}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="grid h-9 w-9 place-items-center rounded-full border border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </motion.button>

            <ApkDownloadButton
              onOpen={openModal}
              size="sm"
              label={APK_CONFIG.isApkAvailable ? 'Get APK' : 'Early Access'}
              className="hidden sm:inline-flex"
            />

            <motion.button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              whileTap={reduced ? undefined : { scale: 0.94 }}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden grid h-9 w-9 place-items-center rounded-full border border-border bg-surface text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </motion.button>
          </div>
        </div>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              initial={reduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={reduced ? { duration: 0 } : SPRING_CRITICALLY_DAMPED}
              className="md:hidden overflow-hidden border-t border-border bg-background"
            >
              <nav aria-label="Mobile navigation" className="px-5 py-4 space-y-1">
                {NAV_LINKS.map((item) => {
                  const isActive =
                    item.href !== '/' && !item.href.startsWith('/#') && pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`block rounded-lg px-3 py-2.5 text-xs transition-colors ${
                        isActive
                          ? 'bg-surface font-bold text-foreground border border-border'
                          : 'text-muted-foreground hover:bg-surface hover:text-foreground'
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
                <div className="pt-3">
                  <ApkDownloadButton
                    onOpen={() => {
                      setMobileOpen(false);
                      openModal();
                    }}
                    size="md"
                    label={APK_CONFIG.isApkAvailable ? 'Download Android APK' : 'Request Early Access'}
                    className="w-full"
                  />
                </div>
              </nav>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {!onOpenApk && (
        <ApkDownloadModal
          open={internalModalOpen}
          onClose={() => setInternalModalOpen(false)}
        />
      )}
    </>
  );
}

export function SiteFooter({ supportedBanksCount = 284 }: { supportedBanksCount?: number }) {
  const banksCount = supportedBanksCount > 0 ? supportedBanksCount : 284;

  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto max-w-6xl px-5 sm:px-8 py-12">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-3">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <div className="grid h-7 w-7 place-items-center rounded-md border border-border bg-background">
                <KudiLogoMark className="h-4 w-4 text-foreground" />
              </div>
              <span className="text-sm font-bold text-foreground">Kudi</span>
            </Link>
            <p className="max-w-xs text-xs text-muted-foreground leading-relaxed">
              Multi-chain stablecoin wallet built for instant Naira bank payouts across{' '}
              {banksCount}+ Nigerian NIP banks.
            </p>
          </div>

          {/* Product */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-foreground">
              Product
            </h3>
            <ul className="space-y-2 text-xs text-muted-foreground">
              <li>
                <Link href="/download" className="hover:text-foreground transition-colors">
                  Download App
                </Link>
              </li>
              <li>
                <Link href="/#how-it-works" className="hover:text-foreground transition-colors">
                  How it works
                </Link>
              </li>
              <li>
                <Link href="/#calculator" className="hover:text-foreground transition-colors">
                  Live NGN Rates
                </Link>
              </li>
              <li>
                <Link href="/#security" className="hover:text-foreground transition-colors">
                  Security &amp; Rails
                </Link>
              </li>
            </ul>
          </div>

          {/* Company */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-foreground">
              Company
            </h3>
            <ul className="space-y-2 text-xs text-muted-foreground">
              <li>
                <Link href="/careers" className="hover:text-foreground transition-colors">
                  Careers
                </Link>
              </li>
              <li>
                <Link href="/support" className="hover:text-foreground transition-colors">
                  Support Center
                </Link>
              </li>
              <li>
                <a
                  href="mailto:support@kudi.app"
                  className="hover:text-foreground transition-colors"
                >
                  Contact Us
                </a>
              </li>
            </ul>
          </div>

          {/* Legal */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-foreground">
              Legal &amp; Trust
            </h3>
            <ul className="space-y-2 text-xs text-muted-foreground">
              <li>
                <Link href="/privacy" className="hover:text-foreground transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-foreground transition-colors">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/support#security" className="hover:text-foreground transition-colors">
                  Anti-Phishing Notice
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] text-muted-foreground">
          <span>© {new Date().getFullYear()} Kudi. All rights reserved.</span>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/privacy" className="hover:text-foreground transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground transition-colors">
              Terms
            </Link>
            <Link href="/support" className="hover:text-foreground transition-colors">
              Support
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
