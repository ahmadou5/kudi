'use client';

import * as React from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { LiveDot, ScrollReveal } from './motion-primitives';
import { CardLogoPattern } from './card-logo-pattern';

const QUICK_AMOUNTS = [25, 100, 500, 1000] as const;

export function SpendCalculator({
  rateNGN = 1585.5,
  spreadPercentage = 0.9,
  onDownloadClick,
}: {
  rateNGN?: number;
  spreadPercentage?: number;
  onDownloadClick: () => void;
}) {
  const [token, setToken] = React.useState<'USDC' | 'AUSD'>('USDC');
  const [rawAmount, setRawAmount] = React.useState<string>('100');

  const numericAmount = Math.max(0, parseFloat(rawAmount) || 0);
  const ngnTotal = numericAmount * rateNGN;

  const formattedNGN = new Intl.NumberFormat('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(ngnTotal);

  return (
    <section id="calculator" className="border-t border-border py-20 lg:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          {/* Left Narrative */}
          <ScrollReveal className="lg:col-span-5 space-y-5">
            <p className="text-[11px] uppercase tracking-widest text-success font-bold">
              LIVE SPEND CALCULATOR
            </p>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-foreground">
              Know the exact Naira payout before you send.
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Rates refresh every 60 seconds from blended Binance &amp; Bybit P2P orderbooks. No
              surprise spread at settlement — what you preview is what lands in the bank account.
            </p>

            <div className="border-t border-border pt-5 grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  Payout Rails
                </span>
                <span className="mt-1 block font-bold text-foreground">
                  Bachs VA → Squad
                </span>
              </div>
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  Settlement Fee
                </span>
                <span className="mt-1 block font-bold text-success">
                  ₦0 flat · {spreadPercentage}% spread
                </span>
              </div>
            </div>
          </ScrollReveal>

          {/* Right Flat Calculator Card */}
          <ScrollReveal delay={0.08} className="lg:col-span-7">
            <div className="group relative rounded-xl border border-border bg-surface overflow-hidden">
              <CardLogoPattern variant="fx" className="opacity-[0.1] dark:opacity-[0.14]" />
              {/* Card Header */}
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 sm:px-6 py-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Instant Conversion
                  </span>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-[11px] font-bold text-success tabular-nums">
                  <LiveDot />
                  1 {token} = ₦{rateNGN.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {/* Card Body */}
              <div className="relative z-10 p-5 sm:p-6 space-y-5">
                {/* Input Block */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label
                      htmlFor="kudi-spend-input"
                      className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold"
                    >
                      You spend ({token} float)
                    </label>
                    <div
                      role="group"
                      aria-label="Select stablecoin"
                      className="inline-flex rounded-lg border border-border bg-background p-0.5"
                    >
                      {(['USDC', 'AUSD'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setToken(t)}
                          className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-colors cursor-pointer ${
                            token === t
                              ? 'bg-surface text-foreground border border-border'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3 focus-within:border-success transition-colors">
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <span className="text-xl font-bold text-muted-foreground">$</span>
                      <input
                        id="kudi-spend-input"
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        value={rawAmount}
                        onChange={(e) => setRawAmount(e.target.value)}
                        className="w-full bg-transparent text-2xl sm:text-3xl font-bold text-foreground tabular-nums outline-none"
                        aria-label="Amount in stablecoin"
                      />
                    </div>
                    <span className="text-xs font-bold text-muted-foreground shrink-0">
                      {token} · {token === 'USDC' ? 'Solana' : 'Monad'}
                    </span>
                  </div>

                  {/* Quick Amount Chips */}
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {QUICK_AMOUNTS.map((amt) => {
                      const active = numericAmount === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setRawAmount(String(amt))}
                          className={`rounded-lg border px-3 py-1 text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'border-success bg-success/10 text-success'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          ${amt.toLocaleString()}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Divider Arrow */}
                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-border" />
                  <div className="grid h-7 w-7 place-items-center rounded-full border border-border bg-background text-muted-foreground">
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <div className="h-px flex-1 bg-border" />
                </div>

                {/* Output Block */}
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-muted-foreground font-bold mb-2">
                    Recipient receives in any Nigerian bank
                  </span>
                  <div className="rounded-xl border border-border bg-background px-4 py-4 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-2xl sm:text-4xl font-bold text-success tabular-nums">
                      ₦{formattedNGN}
                    </span>
                    <span className="text-[11px] text-muted-foreground uppercase tracking-wider">
                      NGN · Instant NIP
                    </span>
                  </div>
                </div>

                {/* CTA */}
                <button
                  type="button"
                  onClick={onDownloadClick}
                  className="w-full inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
                >
                  <span>Spend {numericAmount > 0 ? `$${numericAmount.toLocaleString()} ` : ''}{token} in Kudi Android App</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}

