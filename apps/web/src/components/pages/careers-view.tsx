'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  Compass,
  Cpu,
  Globe2,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { KudiLogoPatternBackground } from '@/components/kudi-logo-pattern';
import {
  MOTION_EASE,
  ParallaxLayer,
  ScrollReveal,
} from '@/components/motion-primitives';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';

interface OpenPosition {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  compensation?: string | null;
  description: string;
  requirements?: string | null;
  createdAt: string;
}

const VALUES = [
  {
    title: 'Calm over hype',
    description:
      'Honest rates, quiet surfaces, and zero carnival.',
    Icon: Compass,
  },
  {
    title: 'Real settlement rails',
    description:
      'We obsess over failover, latency, and instant bank receipts.',
    Icon: Cpu,
  },
  {
    title: 'Small team, real ownership',
    description:
      'No bureaucracy. Own problems end-to-end from protocol to bank alert.',
    Icon: Users,
  },
  {
    title: 'Trust comes first',
    description:
      'Self-custody, clear KYC consent, and audit trails from day one.',
    Icon: ShieldCheck,
  },
  {
    title: 'Simple beats clever',
    description:
      'Multi-chain routing and NIP failover hidden behind four taps.',
    Icon: Sparkles,
  },
  {
    title: 'Remote-friendly',
    description:
      'Built for Nigeria and the diaspora. Async, high-autonomy work.',
    Icon: Globe2,
  },
];

function getApiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL || 'https://api.usekudi.fun').replace(/\/+$/, '');
}

export function CareersView() {
  const reduced = useReducedMotion();

  // Live open positions from API
  const [positions, setPositions] = React.useState<OpenPosition[]>([]);
  const [loadingPositions, setLoadingPositions] = React.useState(true);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);

  // Application form state
  const [selectedPosition, setSelectedPosition] = React.useState<OpenPosition | null>(null);
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState('');
  const [link, setLink] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [submittedName, setSubmittedName] = React.useState('');
  const [submittedEmail, setSubmittedEmail] = React.useState('');
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    const loadPositions = async () => {
      try {
        const res = await fetch(`${getApiBase()}/api/v1/careers/positions`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json();
        const list = json?.data?.positions;
        if (!cancelled && Array.isArray(list)) {
          setPositions(list);
        }
      } catch {
        // Keep graceful empty state if API is unreachable
      } finally {
        if (!cancelled) setLoadingPositions(false);
      }
    };
    void loadPositions();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleApplyToPosition = (pos: OpenPosition) => {
    setSelectedPosition(pos);
    setRole(pos.title);
    setSubmitted(false);
    setError('');
    const el = document.getElementById('introduce-yourself');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2 || !trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter your name and a valid email address.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      const res = await fetch(`${getApiBase()}/api/v1/careers/applications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: trimmedName,
          email: trimmedEmail,
          roleFocus: role.trim() || selectedPosition?.title || undefined,
          portfolioUrl: link.trim() || undefined,
          message: message.trim() || undefined,
          positionId: selectedPosition?.id || undefined,
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        const msg =
          json?.error?.message ||
          json?.message ||
          'Could not send your introduction. Please try again.';
        setError(msg);
        return;
      }

      setSubmittedName(trimmedName);
      setSubmittedEmail(trimmedEmail);
      setSubmitted(true);
      setName('');
      setEmail('');
      setRole('');
      setLink('');
      setMessage('');
      setSelectedPosition(null);
    } catch {
      setError('Network error — please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <SiteHeader />

      <main className="flex-1">
        {/* ─── HERO ─── */}
        <section className="relative overflow-hidden py-16 sm:py-24">
          <KudiLogoPatternBackground variant="hero" />

          <div className="relative z-10 mx-auto max-w-4xl px-5 sm:px-8 space-y-6">
            <motion.p
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.3, ease: MOTION_EASE }}
              className="text-[11px] uppercase tracking-widest text-success font-bold"
            >
              CAREERS AT KUDI
            </motion.p>

            <motion.h1
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.05, ease: MOTION_EASE }}
              className="text-3xl sm:text-5xl font-bold tracking-[-0.025em] leading-[1.08] text-foreground"
            >
              Build the future of stablecoin-to-Naira money movement.
            </motion.h1>

            <motion.p
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
              className="max-w-2xl text-sm sm:text-base text-muted-foreground leading-relaxed"
            >
              Small team bridging Solana, Monad, and Stellar liquidity with instant Nigerian bank
              rails. If you care about craft and reliability, say hello.
            </motion.p>

            <motion.div
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.15, ease: MOTION_EASE }}
              className="pt-2 flex flex-wrap items-center gap-3"
            >
              <a
                href="#talent-network"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all"
              >
                <span>{positions.length > 0 ? `View ${positions.length} Open Role${positions.length > 1 ? 's' : ''}` : 'Join Talent Network'}</span>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </a>
            </motion.div>
          </div>
        </section>

        {/* ─── VALUES WITH SUBTLE PARALLAX ─── */}
        <section className="relative border-t border-border py-20 sm:py-28 bg-surface">
          <KudiLogoPatternBackground variant="section" />
          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="max-w-2xl mb-12">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-2">
                HOW WE WORK
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                A calmer way to build financial software
              </h2>
            </ScrollReveal>

            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {VALUES.map((val, idx) => {
                const Icon = val.Icon;
                return (
                  <ParallaxLayer key={val.title} offset={idx % 2 === 0 ? 28 : -20}>
                    <ScrollReveal delay={idx * 0.04} className="h-full">
                      <div className="h-full rounded-xl border border-border bg-background/95 p-6 space-y-3">
                        <div className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-surface text-success">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <h3 className="text-base font-bold text-foreground">{val.title}</h3>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {val.description}
                        </p>
                      </div>
                    </ScrollReveal>
                  </ParallaxLayer>
                );
              })}
            </div>
          </div>
        </section>

        {/* ─── OPEN POSITIONS & TALENT NETWORK ─── */}
        <section id="talent-network" className="border-t border-border py-16 sm:py-24">
          <div className="mx-auto max-w-4xl px-5 sm:px-8 space-y-12">
            {/* Open Positions List */}
            <ScrollReveal>
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <span className="text-[11px] uppercase tracking-widest text-success font-bold">
                      OPEN POSITIONS
                    </span>
                    <h2 className="mt-1 text-xl sm:text-2xl font-bold tracking-[-0.02em] text-foreground">
                      {loadingPositions
                        ? 'Checking open roles…'
                        : positions.length > 0
                        ? `${positions.length} open role${positions.length > 1 ? 's' : ''}`
                        : 'No open positions right now'}
                    </h2>
                  </div>
                </div>

                {loadingPositions ? (
                  <div className="space-y-3">
                    <div className="h-24 rounded-xl border border-border bg-surface animate-pulse" />
                  </div>
                ) : positions.length === 0 ? (
                  <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
                    <p className="text-xs text-muted-foreground max-w-lg leading-relaxed">
                      We hire intentionally as volume grows. Introduce yourself below and we’ll
                      reach out first when roles open across Mobile, Backend/Solana, Compliance, or
                      Design.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {positions.map((pos) => {
                      const isExpanded = expandedId === pos.id;
                      return (
                        <div
                          key={pos.id}
                          className="rounded-xl border border-border bg-surface p-6 transition-colors hover:border-success/50"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center rounded-md border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-success">
                                  {pos.department}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                  <MapPin className="h-3 w-3" aria-hidden="true" />
                                  {pos.location}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                  <Briefcase className="h-3 w-3" aria-hidden="true" />
                                  {pos.employmentType}
                                </span>
                                {pos.compensation && (
                                  <span className="text-[11px] font-semibold text-foreground">
                                    · {pos.compensation}
                                  </span>
                                )}
                              </div>

                              <h3 className="text-lg font-bold text-foreground">{pos.title}</h3>
                              <p
                                className={`text-xs text-muted-foreground leading-relaxed whitespace-pre-line ${
                                  isExpanded ? '' : 'line-clamp-2'
                                }`}
                              >
                                {pos.description}
                              </p>

                              {isExpanded && pos.requirements && (
                                <div className="pt-3 space-y-1">
                                  <p className="text-[10px] font-bold uppercase tracking-widest text-foreground">
                                    What we look for
                                  </p>
                                  <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                                    {pos.requirements}
                                  </p>
                                </div>
                              )}
                            </div>

                            <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleApplyToPosition(pos)}
                                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-4 text-xs font-bold hover:opacity-90 active:scale-[0.97] transition-all cursor-pointer"
                              >
                                <span>Apply</span>
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setExpandedId(isExpanded ? null : pos.id)}
                                className="text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              >
                                {isExpanded ? 'Show less' : 'Read details'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </ScrollReveal>

            {/* Talent Network / Application Form */}
            <ScrollReveal delay={0.06}>
              <div id="introduce-yourself" className="scroll-mt-24 rounded-xl border border-border bg-surface p-6 sm:p-8">
                <div className="mb-6 space-y-1.5">
                  <p className="text-[11px] uppercase tracking-widest text-success font-bold">
                    {selectedPosition ? 'ROLE APPLICATION' : 'TALENT NETWORK'}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-foreground">
                    Introduce yourself
                  </h2>
                  {selectedPosition && (
                    <div className="pt-2">
                      <span className="inline-flex items-center gap-2 rounded-full border border-success/40 bg-success/10 px-3 py-1 text-xs font-semibold text-success">
                        <span>Applying for: {selectedPosition.title}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPosition(null);
                            setRole('');
                          }}
                          aria-label="Clear selected position"
                          className="hover:opacity-75 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </div>
                  )}
                </div>

                {submitted ? (
                  <div className="rounded-xl border border-success/40 bg-success/10 p-6 flex items-start gap-3">
                    <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-2">
                      <p className="text-sm font-bold text-foreground">
                        Thanks, {submittedName} — we’ve received your info.
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Our team reviews every submission directly ({submittedEmail}). We’ll reach
                        out if there’s a fit.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSubmitted(false)}
                        className="text-xs font-bold text-success hover:underline cursor-pointer"
                      >
                        Send another submission
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block space-y-1.5">
                        <span className="text-[11px] font-bold text-foreground">Full Name *</span>
                        <input
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Adaeze Okafor"
                          className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                        />
                      </label>

                      <label className="block space-y-1.5">
                        <span className="text-[11px] font-bold text-foreground">Email Address *</span>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@domain.com"
                          className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                        />
                      </label>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block space-y-1.5">
                        <span className="text-[11px] font-bold text-foreground">Area of Focus</span>
                        <input
                          type="text"
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          placeholder="React Native, Solana, Backend, Design..."
                          className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                        />
                      </label>

                      <label className="block space-y-1.5">
                        <span className="text-[11px] font-bold text-foreground">
                          GitHub / Portfolio / LinkedIn
                        </span>
                        <input
                          type="url"
                          value={link}
                          onChange={(e) => setLink(e.target.value)}
                          placeholder="https://github.com/..."
                          className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1.5">
                      <span className="text-[11px] font-bold text-foreground">
                        Short Note (optional)
                      </span>
                      <textarea
                        rows={3}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Tell us what you’ve built or what you’d love to work on at Kudi…"
                        className="w-full rounded-lg border border-border bg-background p-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60 resize-y"
                      />
                    </label>

                    {error && (
                      <p role="alert" className="text-xs font-bold text-destructive">
                        {error}
                      </p>
                    )}

                    <div className="pt-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs font-bold hover:opacity-90 active:scale-[0.97] disabled:opacity-60 transition-all cursor-pointer"
                      >
                        {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                        <span>
                          {submitting
                            ? 'Sending…'
                            : selectedPosition
                            ? `Apply for ${selectedPosition.title}`
                            : 'Submit Introduction'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </ScrollReveal>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
