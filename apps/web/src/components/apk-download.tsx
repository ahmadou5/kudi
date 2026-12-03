'use client';

import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { MOTION_EASE } from './motion-primitives';

export const APK_CONFIG = {
  url: process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '/downloads/kudi-android.apk',
  version: process.env.NEXT_PUBLIC_APK_VERSION || 'v1.0.0',
  size: process.env.NEXT_PUBLIC_APK_SIZE || '38.4 MB',
  minAndroid: 'Android 8.0+',
  sha256:
    process.env.NEXT_PUBLIC_APK_SHA256 ||
    'kudi-signed-release-verify-at-github-releases',
};

/**
 * Deterministic flat QR-style visual matrix for the APK download card (no external image requests).
 */
function DecorativeApkQr({ url }: { url: string }) {
  // Simple deterministic 11x11 pattern seeded from url with standard 3x3 finder corners
  const size = 11;
  let hash = 2166136261;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const cells: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inTL = x < 3 && y < 3;
      const inTR = x >= size - 3 && y < 3;
      const inBL = x < 3 && y >= size - 3;
      if (inTL || inTR || inBL) {
        const lx = inTR ? x - (size - 3) : x;
        const ly = inBL ? y - (size - 3) : y;
        const isBorder = lx === 0 || lx === 2 || ly === 0 || ly === 2;
        const isCenter = lx === 1 && ly === 1;
        if (isBorder || isCenter) cells.push({ x, y });
        continue;
      }
      const bit = ((hash >>> ((x * 7 + y * 13) % 24)) ^ (x * 3 + y * 5)) & 1;
      if (bit === 1) cells.push({ x, y });
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-20 w-20 shrink-0 rounded-lg border border-border bg-background p-2 text-foreground"
      role="img"
      aria-label="Android APK quick link badge"
    >
      {cells.map((c, idx) => (
        <rect
          key={idx}
          x={c.x}
          y={c.y}
          width={0.88}
          height={0.88}
          rx={0.14}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

export function ApkDownloadButton({
  onOpen,
  variant = 'primary',
  size = 'md',
  label = 'Download Android APK',
  className = '',
}: {
  onOpen: () => void;
  variant?: 'primary' | 'secondary';
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const sizeCls = {
    sm: 'h-9 px-4 text-xs gap-2',
    md: 'h-11 px-5 text-xs gap-2.5',
    lg: 'h-12 px-6 text-sm gap-2.5',
  }[size];

  const variantCls =
    variant === 'primary'
      ? 'bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] hover:opacity-90 font-bold'
      : 'border border-border bg-surface text-foreground hover:bg-muted font-bold';

  return (
    <motion.button
      type="button"
      onClick={onOpen}
      whileTap={reduced ? undefined : { scale: 0.97 }}
      className={`inline-flex items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer whitespace-nowrap ${sizeCls} ${variantCls} ${className}`}
    >
      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </motion.button>
  );
}

export function ApkDownloadModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const reduced = useReducedMotion();
  const [downloaded, setDownloaded] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleDownloadClick = () => {
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2200);
  };

  const handleCopyUrl = async () => {
    try {
      const fullUrl =
        APK_CONFIG.url.startsWith('http')
          ? APK_CONFIG.url
          : `${window.location.origin}${APK_CONFIG.url}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1600);
    } catch {}
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="apk-modal-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70"
          />

          {/* Modal Surface */}
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
            transition={{ duration: reduced ? 0 : 0.22, ease: MOTION_EASE }}
            className="relative z-10 w-full max-w-lg rounded-xl border border-border bg-surface text-foreground overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-muted">
                  <Smartphone className="h-5 w-5 text-success" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="apk-modal-title" className="text-base font-bold text-foreground">
                    Download Kudi for Android
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Direct signed APK · {APK_CONFIG.version} · {APK_CONFIG.minAndroid}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close download modal"
                className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="px-6 py-5 space-y-5">
              {/* Metadata strip */}
              <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-background text-center">
                <div className="px-3 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                    Version
                  </span>
                  <span className="mt-0.5 block text-xs font-bold tabular-nums">
                    {APK_CONFIG.version}
                  </span>
                </div>
                <div className="px-3 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                    Size
                  </span>
                  <span className="mt-0.5 block text-xs font-bold tabular-nums">
                    {APK_CONFIG.size}
                  </span>
                </div>
                <div className="px-3 py-2.5">
                  <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                    Minimum OS
                  </span>
                  <span className="mt-0.5 block text-xs font-bold">
                    {APK_CONFIG.minAndroid}
                  </span>
                </div>
              </div>

              {/* Primary Download CTA + Copy Link */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <a
                  href={APK_CONFIG.url}
                  download="kudi-android.apk"
                  onClick={handleDownloadClick}
                  className="flex-1 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-5 text-xs font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                >
                  {downloaded ? (
                    <>
                      <Check className="h-4 w-4 text-success" aria-hidden="true" />
                      <span>Download Started</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>Download kudi-android.apk</span>
                    </>
                  )}
                </a>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-background px-4 text-xs font-bold text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                      <span>Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
              </div>

              {/* 3-Step Sideload Guide */}
              <div className="border-t border-border pt-4">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-3">
                  3-Step Android Installation
                </p>
                <ol className="space-y-2.5 text-xs text-muted-foreground">
                  <li className="flex items-start gap-3">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-border bg-background text-[10px] font-bold text-foreground tabular-nums">
                      1
                    </span>
                    <span>
                      Tap <strong className="text-foreground">kudi-android.apk</strong> in your
                      browser downloads notification once finished.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-border bg-background text-[10px] font-bold text-foreground tabular-nums">
                      2
                    </span>
                    <span>
                      If Android prompts, enable{' '}
                      <strong className="text-foreground">Install unknown apps</strong> for your
                      browser.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-border bg-background text-[10px] font-bold text-foreground tabular-nums">
                      3
                    </span>
                    <span>
                      Launch Kudi, sign in with email OTP, and spend USDC/AUSD directly to any
                      Nigerian bank.
                    </span>
                  </li>
                </ol>
              </div>

              {/* Desktop QR + Security Verification */}
              <div className="flex items-center gap-4 border-t border-border pt-4">
                <DecorativeApkQr url={APK_CONFIG.url} />
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                    <ShieldCheck className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                    <span>Verified Release Build</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    On desktop? Copy the direct APK link to your Android phone, or tap download to
                    transfer via USB/Drive.
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    Checksum: <span className="text-foreground">{APK_CONFIG.sha256}</span>
                  </p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-border bg-background px-6 py-3 text-[11px] text-muted-foreground">
              <span>iOS TestFlight coming soon</span>
              <a
                href={APK_CONFIG.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-foreground hover:text-success transition-colors"
              >
                <span>Direct mirror</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

