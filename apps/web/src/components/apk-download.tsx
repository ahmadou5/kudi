'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { MOTION_EASE } from './motion-primitives';
import { generateQrMatrix } from '@/lib/qr-code';
import { API_BASE_URL, SITE_URL } from '@/lib/site-config';

const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;

function parseConfiguredHttpUrl(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Not an absolute HTTP(S) URL
  }
  return null;
}

function parseConfiguredApkUrl(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const httpUrl = parseConfiguredHttpUrl(trimmed);
  if (httpUrl) return httpUrl;
  // Allow an explicit app-relative path only if deliberately configured via env var
  if (trimmed.startsWith('/') && trimmed.length > 1 && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return null;
}

const configuredApkUrl = parseConfiguredApkUrl(process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL);
const configuredGithubReleasesUrl = parseConfiguredHttpUrl(
  process.env.NEXT_PUBLIC_GITHUB_RELEASES_URL
);
const rawSha256 = (process.env.NEXT_PUBLIC_APK_SHA256 || '').trim();
const verifiedSha256 = SHA256_REGEX.test(rawSha256) ? rawSha256.toLowerCase() : null;

export const APK_CONFIG = {
  url: configuredApkUrl,
  isApkAvailable: configuredApkUrl !== null,
  githubReleasesUrl: configuredGithubReleasesUrl,
  earlyAccessHref: configuredGithubReleasesUrl || '/support#contact-support',
  earlyAccessIsExternal: configuredGithubReleasesUrl !== null,
  version: (process.env.NEXT_PUBLIC_APK_VERSION || '').trim() || 'v1.0.0',
  size: (process.env.NEXT_PUBLIC_APK_SIZE || '').trim() || '38.4 MB',
  minAndroid: 'Android 8.0+',
  sha256: verifiedSha256,
} as const;

export function getScannableApkUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('https://') || url.startsWith('http://')) {
    return url;
  }
  if (url.startsWith('/')) {
    return `${SITE_URL}${url}`;
  }
  return null;
}

/**
 * Real ISO/IEC 18004 scannable QR code SVG with a 4-module white quiet zone.
 * Renders null if no valid scannable URL is provided.
 */
export function ApkQrCode({
  url,
  className = 'h-24 w-24',
}: {
  url: string | null;
  className?: string;
}) {
  const scannableUrl = getScannableApkUrl(url);

  const { viewBoxSize, pathData } = React.useMemo(() => {
    if (!scannableUrl) return { viewBoxSize: 0, pathData: '' };
    const matrix = generateQrMatrix(scannableUrl);
    if (!matrix) return { viewBoxSize: 0, pathData: '' };

    const quietZone = 4;
    const { size, modules } = matrix;
    const segments: string[] = [];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r * size + c]) {
          segments.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
        }
      }
    }

    return {
      viewBoxSize: size + quietZone * 2,
      pathData: segments.join(''),
    };
  }, [scannableUrl]);

  if (!scannableUrl || !pathData || viewBoxSize === 0) {
    return null;
  }

  return (
    <svg
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      className={`shrink-0 rounded-lg border border-border bg-white ${className}`}
      role="img"
      aria-label={`QR code to download Kudi Android APK from ${scannableUrl}`}
      shapeRendering="crispEdges"
    >
      <rect width={viewBoxSize} height={viewBoxSize} fill="#FFFFFF" />
      <path d={pathData} fill="#0D0F10" />
    </svg>
  );
}

export function ApkSha256Badge({ sha256 }: { sha256: string | null }) {
  const [copied, setCopied] = React.useState(false);

  if (!sha256 || !SHA256_REGEX.test(sha256)) {
    return null;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(sha256);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[10px]">
      <span className="truncate text-muted-foreground">
        SHA-256: <code className="text-foreground font-mono">{sha256}</code>
      </span>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy APK SHA-256 checksum"
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-success" aria-hidden="true" />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" aria-hidden="true" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}

export function ApkDownloadButton({
  onOpen,
  variant = 'primary',
  size = 'md',
  label,
  className = '',
}: {
  onOpen: () => void;
  variant?: 'primary' | 'secondary';
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const resolvedLabel =
    label ?? (APK_CONFIG.isApkAvailable ? 'Download Android APK' : 'Request Early Access');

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
      {APK_CONFIG.isApkAvailable ? (
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span>{resolvedLabel}</span>
    </motion.button>
  );
}

export type EarlyAccessPlatform = 'ANDROID' | 'IOS' | 'BOTH';

export function EarlyAccessForm({
  defaultPlatform = 'ANDROID',
  source = 'MODAL',
}: {
  defaultPlatform?: EarlyAccessPlatform;
  source?: string;
}) {
  const [email, setEmail] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [platform, setPlatform] = React.useState<EarlyAccessPlatform>(defaultPlatform);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submittedMsg, setSubmittedMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    setPlatform(defaultPlatform);
  }, [defaultPlatform]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/early-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          fullName: fullName.trim() || undefined,
          platform,
          source,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || 'Unable to submit right now. Please try again.');
      }
      setSubmittedMsg(
        data?.message || "You're on the Early Access list! We'll email you updates soon."
      );
      setEmail('');
      setFullName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit right now.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedMsg) {
    return (
      <div className="rounded-xl border border-success/40 bg-success/10 p-4 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Spot reserved</span>
        </div>
        <p className="text-xs text-foreground leading-relaxed">{submittedMsg}</p>
        <button
          type="button"
          onClick={() => setSubmittedMsg(null)}
          className="text-[11px] font-bold text-muted-foreground hover:text-foreground underline cursor-pointer"
        >
          Register another email
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div>
          <label htmlFor="early-access-email" className="block text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
            Email address *
          </label>
          <input
            id="early-access-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
          />
        </div>
        <div>
          <label htmlFor="early-access-name" className="block text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
            Name (optional)
          </label>
          <input
            id="early-access-name"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Amina Yusuf"
            className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
          />
        </div>
      </div>

      <div>
        <span className="block text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
          Platform
        </span>
        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-background p-1">
          {(
            [
              { value: 'ANDROID', label: 'Android' },
              { value: 'IOS', label: 'iOS' },
              { value: 'BOTH', label: 'Both' },
            ] as const
          ).map((opt) => {
            const active = platform === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPlatform(opt.value)}
                className={`h-8 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11px] text-red-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-5 text-xs font-bold hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Joining Early Access...</span>
          </>
        ) : (
          <>
            <Mail className="h-4 w-4" aria-hidden="true" />
            <span>Join Early Access</span>
          </>
        )}
      </button>
    </form>
  );
}

export function ApkDownloadModal({
  open,
  onClose,
  defaultPlatform = 'ANDROID',
}: {
  open: boolean;
  onClose: () => void;
  defaultPlatform?: EarlyAccessPlatform;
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
    const scannable = getScannableApkUrl(APK_CONFIG.url);
    if (!scannable) return;
    try {
      await navigator.clipboard.writeText(scannable);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1600);
    } catch {
      // Clipboard unavailable
    }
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
                  {APK_CONFIG.isApkAvailable ? (
                    <Smartphone className="h-5 w-5 text-success" aria-hidden="true" />
                  ) : (
                    <Clock className="h-5 w-5 text-success" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2 id="apk-modal-title" className="text-base font-bold text-foreground">
                    {APK_CONFIG.isApkAvailable
                      ? 'Download Kudi for Android'
                      : 'Android Release Build Coming Soon'}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {APK_CONFIG.isApkAvailable
                      ? `Direct signed APK · ${APK_CONFIG.version} · ${APK_CONFIG.minAndroid}`
                      : `Signed production APK in release prep · ${APK_CONFIG.minAndroid}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close download modal"
                className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {APK_CONFIG.isApkAvailable && APK_CONFIG.url ? (
              <>
                {/* Body — Live APK Available */}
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
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border bg-background px-4 text-xs font-bold text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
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
                          Launch Kudi, sign in with email OTP, and spend USDC or AUSD across
                          Solana, Monad, and Stellar to any Nigerian bank.
                        </span>
                      </li>
                    </ol>
                  </div>

                  {/* Real Scannable Desktop QR + Optional Verified SHA-256 */}
                  <div className="border-t border-border pt-4 space-y-3">
                    <div className="flex items-center gap-4">
                      <ApkQrCode url={APK_CONFIG.url} className="h-24 w-24" />
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                          <ShieldCheck className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                          <span>Scan on Android</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          On desktop? Scan this QR code with your Android camera to open the direct
                          signed APK link on your phone.
                        </p>
                      </div>
                    </div>
                    <ApkSha256Badge sha256={APK_CONFIG.sha256} />
                  </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between border-t border-border bg-background px-6 py-3 text-[11px] text-muted-foreground">
                  <span>iOS TestFlight coming soon</span>
                  <a
                    href={APK_CONFIG.githubReleasesUrl || APK_CONFIG.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-foreground hover:text-success transition-colors"
                  >
                    <span>
                      {APK_CONFIG.githubReleasesUrl ? 'GitHub Releases' : 'Direct link'}
                    </span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </>
            ) : (
              <>
                {/* Body — Release Build Coming Soon / Early Access */}
                <div className="px-6 py-5 space-y-5">
                  <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-background text-center">
                    <div className="px-3 py-2.5">
                      <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                        Status
                      </span>
                      <span className="mt-0.5 block text-xs font-bold text-success">
                        Coming Soon
                      </span>
                    </div>
                    <div className="px-3 py-2.5">
                      <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                        Target Build
                      </span>
                      <span className="mt-0.5 block text-xs font-bold tabular-nums">
                        {APK_CONFIG.version}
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

                  <div className="rounded-xl border border-border bg-background p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                      <ShieldCheck className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                      <span>Get notified first</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Leave your email and we&apos;ll send your signed release link and product updates as soon as early access opens.
                    </p>
                  </div>

                  <EarlyAccessForm defaultPlatform={defaultPlatform} source="MODAL" />

                  {APK_CONFIG.githubReleasesUrl && (
                    <a
                      href={APK_CONFIG.githubReleasesUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-background px-4 text-xs font-bold text-foreground hover:bg-muted transition-colors"
                    >
                      <span>View GitHub Releases</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between border-t border-border bg-background px-6 py-3 text-[11px] text-muted-foreground">
                  <span>iOS TestFlight also in prep</span>
                  <Link
                    href="/support"
                    onClick={onClose}
                    className="inline-flex items-center gap-1 text-foreground hover:text-success transition-colors"
                  >
                    <span>Support</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
