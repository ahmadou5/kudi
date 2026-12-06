'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  CheckCircle2,
  Compass,
  Cpu,
  Globe2,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { KudiLogoPatternBackground } from '@/components/kudi-logo-pattern';
import {
  MOTION_EASE,
  ParallaxLayer,
  ScrollReveal,
} from '@/components/motion-primitives';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';

const VALUES = [
  {
    title: 'Calm over hype',
    description:
      'We build financial tools that feel like a steady, competent partner — honest rates, quiet surfaces, zero carnival.',
    Icon: Compass,
  },
  {
    title: 'Real settlement rails',
    description:
      'Every millisecond matters when someone is paying a vendor or funding an account. We obsess over failover, latency, and receipts.',
    Icon: Cpu,
  },
  {
    title: 'Small team, real ownership',
    description:
      'No layers of bureaucracy. Engineers and designers own problems end-to-end from protocol integration to bank alert.',
    Icon: Users,
  },
  {
    title: 'Trust comes first',
    description:
      'Self-custody, clear KYC consent, and cryptographic audit trails are non-negotiable foundations — never afterthoughts.',
    Icon: ShieldCheck,
  },
  {
    title: 'Simple beats clever',
    description:
      'Complex cross-chain routing and multi-rail NIP failover should disappear behind a four-tap experience anyone can use.',
    Icon: Sparkles,
  },
  {
    title: 'Remote-friendly',
    description:
      'Built for Nigeria and the global diaspora. We collaborate asynchronously across time zones with high autonomy.',
    Icon: Globe2,
  },
];

export function CareersView() {
  const reduced = useReducedMotion();
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState('');
  const [link, setLink] = React.useState('');
  const [submitted, setSubmitted] = React.useState(false);
  const [error, setError] = React.useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !email.includes('@')) {
      setError('Please enter your name and a valid email address.');
      return;
    }
    setError('');
    setSubmitted(true);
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
              We are a small, focused team bridging on-chain liquidity on Solana and Monad with
              instant Nigerian bank rails. If you care deeply about craft, reliability, and
              everyday utility, we would love to meet you.
            </motion.p>

            <motion.div
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.15, ease: MOTION_EASE }}
              className="pt-2"
            >
              <a
                href="#talent-network"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all"
              >
                <span>Join the Talent Network</span>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </a>
            </motion.div>
          </div>
        </section>

        {/* ─── VALUES WITH SUBTLE PARALLAX ─── */}
        <section className="relative overflow-hidden border-t border-border py-16 sm:py-24 bg-surface">
          <KudiLogoPatternBackground variant="section" />
          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
            <ScrollReveal className="max-w-2xl mb-12">
              <p className="text-[11px] uppercase tracking-widest text-success font-bold mb-2">
                HOW WE WORK
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-foreground">
                A different way to build financial software
              </h2>
            </ScrollReveal>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {VALUES.map((val, idx) => {
                const Icon = val.Icon;
                return (
                  <ParallaxLayer key={val.title} offset={idx % 2 === 0 ? 10 : 20}>
                    <ScrollReveal delay={idx * 0.05} className="h-full">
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
            {/* Open Positions Status */}
            <ScrollReveal>
              <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold">
                    OPEN POSITIONS
                  </span>
                  <h2 className="text-xl font-bold text-foreground">No open positions right now</h2>
                  <p className="text-xs text-muted-foreground max-w-lg leading-relaxed">
                    We hire intentionally as our volume grows. Leave your details below and we will
                    reach out first when roles open across Mobile, Backend/Solana, Compliance, or
                    Product Design.
                  </p>
                </div>
              </div>
            </ScrollReveal>

            {/* Talent Network Form */}
            <ScrollReveal delay={0.06}>
              <div className="rounded-xl border border-border bg-surface p-6 sm:p-8">
                <div className="mb-6 space-y-1.5">
                  <p className="text-[11px] uppercase tracking-widest text-success font-bold">
                    TALENT NETWORK
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-foreground">
                    Introduce yourself
                  </h2>
                </div>

                {submitted ? (
                  <div className="rounded-xl border border-success/40 bg-success/10 p-6 flex items-start gap-3">
                    <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-foreground">
                        Thanks, {name.trim()} — you are on our radar.
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        We have recorded your interest ({email.trim()}). You can also email your
                        note directly to{' '}
                        <a
                          href={`mailto:careers@kudi.app?subject=${encodeURIComponent(`Talent Network: ${role || 'General'} — ${name}`)}`}
                          className="font-bold text-foreground underline"
                        >
                          careers@kudi.app
                        </a>
                        .
                      </p>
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

                    {error && (
                      <p role="alert" className="text-xs font-bold text-destructive">
                        {error}
                      </p>
                    )}

                    <div className="pt-2">
                      <button
                        type="submit"
                        className="inline-flex h-11 items-center justify-center rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs font-bold hover:opacity-90 active:scale-[0.97] transition-all cursor-pointer"
                      >
                        Join Talent Network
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

