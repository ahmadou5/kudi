'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  Coins,
  Loader2,
  Mail,
  Search,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { KudiLogoPatternBackground } from '@/components/kudi-logo-pattern';
import {
  MOTION_EASE,
  SPRING_CRITICALLY_DAMPED,
  ScrollReveal,
} from '@/components/motion-primitives';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { API_BASE_URL } from '@/lib/site-config';

type TopicId = 'all' | 'getting-started' | 'deposits' | 'payouts' | 'rates' | 'kyc' | 'security';

interface Topic {
  id: Exclude<TopicId, 'all'>;
  title: string;
  description: string;
  Icon: React.ElementType;
}

interface HelpArticle {
  id: string;
  topic: Exclude<TopicId, 'all'>;
  question: string;
  answer: string;
}

const TOPICS: Topic[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    description: 'Installing the Kudi Android APK, signing in with email OTP, and setting up your wallet.',
    Icon: Smartphone,
  },
  {
    id: 'deposits',
    title: 'Deposits & Chains',
    description: 'Funding with Solana USDC, Monad AUSD/USDC, or Stellar USDC, gas abstraction, and deposit confirmations.',
    Icon: Coins,
  },
  {
    id: 'payouts',
    title: 'Naira Payouts & Banks',
    description: 'Sending to 284 Nigerian NIP banks, NUBAN lookup, settlement speed, and rail failover.',
    Icon: Building2,
  },
  {
    id: 'rates',
    title: 'Rates & Fees',
    description: 'How Kudi blends Binance and Bybit P2P orderbooks and locks your quote before payout.',
    Icon: TrendingUp,
  },
  {
    id: 'kyc',
    title: 'KYC & Tier Limits',
    description: 'BVN/NIN verification via Dojah or Sumsub, Tier 1 vs Tier 2 daily payout limits.',
    Icon: UserCheck,
  },
  {
    id: 'security',
    title: 'Security & Recovery',
    description: 'Wallet architecture, biometric lock, transaction PIN safety, and avoiding phishing scams.',
    Icon: ShieldCheck,
  },
];

const ARTICLES: HelpArticle[] = [
  {
    id: 'install-apk',
    topic: 'getting-started',
    question: 'How do I install the Kudi Android APK?',
    answer:
      'Visit the Download page for the latest signed Android release or early access link. Once you download kudi-android.apk, open it from your notifications, enable "Install unknown apps" for your browser if prompted, and launch Kudi.',
  },
  {
    id: 'supported-chains',
    topic: 'deposits',
    question: 'Which stablecoins and networks can I deposit?',
    answer:
      'Kudi supports USDC on Solana (SPL), AUSD/USDC on Monad EVM, and USDC on Stellar. Always match the selected network in Kudi with the withdrawal network on your exchange or external wallet.',
  },
  {
    id: 'gas-fees',
    topic: 'deposits',
    question: 'Do I need SOL, MON, or XLM for gas fees?',
    answer:
      'No. Gas sponsorship and sweeping are handled automatically in the background so you can deposit and spend stablecoins without holding native gas tokens.',
  },
  {
    id: 'payout-speed',
    topic: 'payouts',
    question: 'How long does a Naira bank payout take?',
    answer:
      'Most transfers settle via NIBSS Instant Payment (NIP) in under 10 seconds. Kudi routes payouts across regulated settlement partners (such as Bachs VA, Squad GTCO, and Monnify) with automatic failover and balance reversal safety.',
  },
  {
    id: 'wrong-account',
    topic: 'payouts',
    question: 'How does Kudi prevent sending to the wrong bank account?',
    answer:
      'Before you confirm any payout, Kudi performs a live NUBAN name enquiry against the recipient bank so you can verify the exact account holder name before authorizing.',
  },
  {
    id: 'rate-lock',
    topic: 'rates',
    question: 'How are NGN exchange rates calculated?',
    answer:
      'Kudi polls live P2P depth across Binance and Bybit every 60 seconds and locks your exact rate and Naira payout amount on the confirmation screen — with a full rate snapshot stored on every receipt.',
  },
  {
    id: 'kyc-tiers',
    topic: 'kyc',
    question: 'What are the KYC tiers and daily payout limits?',
    answer:
      'Tier 1 supports daily payouts up to ₦100,000. Completing BVN or NIN verification with a quick liveness check via our hosted compliance providers (Dojah or Sumsub) typically takes under 60 seconds and unlocks Tier 2 daily payout limits up to ₦5,000,000 (₦2,000,000 per transaction).',
  },
  {
    id: 'wallet-custody',
    topic: 'security',
    question: 'How are deposits and wallets secured in Kudi?',
    answer:
      'Kudi uses Privy embedded authentication for your wallet interface and Privy server-managed sweep wallets (Track A) with automated gas sponsorship to credit your unified balance across chains. Kudi support will never ask for your wallet PIN, email OTP, or external wallet recovery phrase — anyone asking on Telegram, X, or WhatsApp is a scammer.',
  },
];

export function SupportView() {
  const reduced = useReducedMotion();
  const [selectedTopic, setSelectedTopic] = React.useState<TopicId>('all');
  const [query, setQuery] = React.useState('');
  const [openArticle, setOpenArticle] = React.useState<string | null>(ARTICLES[0].id);

  // Support ticket form state
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [category, setCategory] = React.useState('TRANSACTION_ISSUE');
  const [transactionRef, setTransactionRef] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [ticketNumber, setTicketNumber] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState('');

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter your name and a valid email address.');
      return;
    }
    if (subject.trim().length < 3 || message.trim().length < 5) {
      setFormError('Please enter a subject and describe your issue.');
      return;
    }

    setFormError('');
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/support/public/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          category,
          transactionRef: transactionRef.trim() || undefined,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        setFormError(json?.error?.message || json?.message || 'Could not submit request.');
        return;
      }
      setTicketNumber(json?.data?.ticket?.ticketNumber || 'RECEIVED');
      setFullName('');
      setEmail('');
      setTransactionRef('');
      setSubject('');
      setMessage('');
    } catch {
      setFormError('Network error — please try again or email support@kudi.app.');
    } finally {
      setSubmitting(false);
    }
  };

  const normalizedQuery = query.trim().toLowerCase();

  const filteredArticles = React.useMemo(() => {
    return ARTICLES.filter((art) => {
      const matchesTopic = selectedTopic === 'all' || art.topic === selectedTopic;
      const matchesQuery =
        !normalizedQuery ||
        art.question.toLowerCase().includes(normalizedQuery) ||
        art.answer.toLowerCase().includes(normalizedQuery);
      return matchesTopic && matchesQuery;
    });
  }, [selectedTopic, normalizedQuery]);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <SiteHeader />

      {/* ─── ANTI-PHISHING SECURITY NOTICE ─── */}
      <div
        id="security"
        role="note"
        className="border-b border-warning/30 bg-warning/10 px-5 py-2.5 text-center text-[11px] text-foreground"
      >
        <div className="mx-auto max-w-6xl flex items-center justify-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden="true" />
          <span>
            Kudi support will <strong>never</strong> ask for your recovery phrase, private keys,
            wallet PIN, or email OTP.
          </span>
        </div>
      </div>

      <main className="flex-1">
        {/* ─── HERO + LIVE SEARCH ─── */}
        <section className="relative overflow-hidden py-16 sm:py-20">
          <KudiLogoPatternBackground variant="hero" />

          <div className="relative z-10 mx-auto max-w-4xl px-5 sm:px-8 space-y-6">
            <motion.p
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.3, ease: MOTION_EASE }}
              className="text-[11px] uppercase tracking-widest text-success font-bold"
            >
              SUPPORT &amp; HELP CENTER
            </motion.p>

            <motion.h1
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.05, ease: MOTION_EASE }}
              className="text-3xl sm:text-5xl font-bold tracking-[-0.025em] leading-[1.08] text-foreground"
            >
              We&apos;re here to help.
            </motion.h1>

            <motion.p
              initial={reduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.36, delay: reduced ? 0 : 0.1, ease: MOTION_EASE }}
              className="max-w-2xl text-sm sm:text-base text-muted-foreground leading-relaxed"
            >
              Search answers about deposits, instant Naira bank payouts, KYC verification, and
              wallet security — or message our support team directly.
            </motion.p>

            <form
              onSubmit={(e) => e.preventDefault()}
              role="search"
              className="relative max-w-xl pt-2"
            >
              <label htmlFor="support-search" className="sr-only">
                Search Kudi help articles
              </label>
              <Search
                className="pointer-events-none absolute left-4 top-[calc(50%+4px)] -translate-y-1/2 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                id="support-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search deposits, NIP banks, KYC limits, APK..."
                className="w-full h-12 rounded-full border border-border bg-surface pl-11 pr-10 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3.5 top-[calc(50%+4px)] -translate-y-1/2 grid h-6 w-6 place-items-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>
        </section>

        {/* ─── INTERACTIVE TOPIC CARDS ─── */}
        <section className="border-t border-border py-14 sm:py-16 bg-surface">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
              <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-foreground">
                Browse by topic
              </h2>
              {selectedTopic !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedTopic('all')}
                  className="text-xs font-bold text-success hover:underline cursor-pointer"
                >
                  Show all topics
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {TOPICS.map((topic) => {
                const Icon = topic.Icon;
                const active = selectedTopic === topic.id;
                const count = ARTICLES.filter((a) => a.topic === topic.id).length;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setSelectedTopic(active ? 'all' : topic.id)}
                    aria-pressed={active}
                    className={`text-left rounded-xl border p-5 transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer ${
                      active
                        ? 'border-success bg-background'
                        : 'border-border bg-background/70 hover:bg-background'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div
                        className={`grid h-9 w-9 place-items-center rounded-lg border ${
                          active
                            ? 'border-success bg-success/15 text-success'
                            : 'border-border bg-surface text-muted-foreground'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {count} {count === 1 ? 'guide' : 'guides'}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-foreground">{topic.title}</h3>
                    <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                      {topic.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ─── FILTERED HELP ARTICLES ─── */}
        <section className="border-t border-border py-14 sm:py-20">
          <div className="mx-auto max-w-4xl px-5 sm:px-8">
            <div className="flex items-center justify-between gap-3 mb-6">
              <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] text-foreground">
                {selectedTopic === 'all'
                  ? 'Help Articles'
                  : TOPICS.find((t) => t.id === selectedTopic)?.title}
              </h2>
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredArticles.length} {filteredArticles.length === 1 ? 'result' : 'results'}
              </span>
            </div>

            {filteredArticles.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface p-8 text-center space-y-3">
                <p className="text-sm font-bold text-foreground">No matching articles found.</p>
                <p className="text-xs text-muted-foreground">
                  Try a different keyword or reach out directly to our support team below.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSelectedTopic('all');
                  }}
                  className="inline-flex h-9 items-center justify-center rounded-full border border-border bg-background px-4 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-surface divide-y divide-border overflow-hidden">
                {filteredArticles.map((art) => {
                  const isOpen = openArticle === art.id;
                  return (
                    <div key={art.id}>
                      <button
                        type="button"
                        onClick={() => setOpenArticle(isOpen ? null : art.id)}
                        aria-expanded={isOpen}
                        className="w-full flex items-center justify-between gap-4 px-5 sm:px-6 py-4 text-left hover:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-success/60 cursor-pointer"
                      >
                        <span className="text-xs sm:text-sm font-bold text-foreground">
                          {art.question}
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
                              {art.answer}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ─── LOG A SUPPORT REQUEST ─── */}
            <ScrollReveal className="mt-12">
              <div
                id="contact-support"
                className="relative overflow-hidden rounded-xl border border-border bg-surface p-6 sm:p-8 space-y-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-[11px] uppercase tracking-widest text-success font-bold">
                      DIRECT SUPPORT
                    </p>
                    <h2 className="text-lg sm:text-xl font-bold text-foreground">
                      Log a support request
                    </h2>
                    <p className="text-xs text-muted-foreground max-w-md leading-relaxed">
                      Include your transaction reference (never your PIN or recovery phrase) and our
                      ops team will respond directly.
                    </p>
                  </div>
                  <a
                    href="mailto:support@kudi.app?subject=Kudi%20Support%20Request"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-background px-4 text-xs font-bold text-foreground hover:bg-muted transition-colors shrink-0"
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>support@kudi.app</span>
                  </a>
                </div>

                {ticketNumber ? (
                  <div className="rounded-xl border border-success/40 bg-success/10 p-5 flex items-start gap-3">
                    <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1.5">
                      <p className="text-sm font-bold text-foreground">
                        Support ticket #{ticketNumber} logged
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Our operations team has been notified. If you use the Kudi app with this
                        email, you’ll also receive replies directly in-app under Settings → Support.
                      </p>
                      <button
                        type="button"
                        onClick={() => setTicketNumber(null)}
                        className="text-xs font-bold text-success hover:underline cursor-pointer"
                      >
                        Log another request
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitTicket} className="space-y-4" noValidate>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block space-y-1.5">
                        <span className="text-[11px] font-bold text-foreground">Full Name *</span>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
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
                        <span className="text-[11px] font-bold text-foreground">Category</span>
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                        >
                          <option value="TRANSACTION_ISSUE">Transaction Issue</option>
                          <option value="PAYOUT">Naira Payout</option>
                          <option value="DEPOSIT">Crypto Deposit</option>
                          <option value="KYC">KYC & Limits</option>
                          <option value="ACCOUNT">Account</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-[11px] font-bold text-foreground">
                          Transaction Reference (optional)
                        </span>
                        <input
                          type="text"
                          value={transactionRef}
                          onChange={(e) => setTransactionRef(e.target.value)}
                          placeholder="e.g. KUD-PAY-92841..."
                          className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1.5">
                      <span className="text-[11px] font-bold text-foreground">Subject *</span>
                      <input
                        type="text"
                        required
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="Payout delayed to GTBank"
                        className="w-full h-11 rounded-lg border border-border bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-[11px] font-bold text-foreground">Describe the issue *</span>
                      <textarea
                        rows={3}
                        required
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Share what happened and any helpful details…"
                        className="w-full rounded-lg border border-border bg-background p-3.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-success/60 resize-y"
                      />
                    </label>

                    {formError && (
                      <p role="alert" className="text-xs font-bold text-destructive">
                        {formError}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs font-bold hover:opacity-90 active:scale-[0.97] disabled:opacity-60 transition-all cursor-pointer"
                      >
                        {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                        <span>{submitting ? 'Submitting…' : 'Submit Support Request'}</span>
                      </button>
                      <Link
                        href="/download"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <span>Get Latest APK</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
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

