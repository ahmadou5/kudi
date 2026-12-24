'use client';

import * as React from 'react';
import { ArrowDown, ArrowRight } from 'lucide-react';
import {
  LiveDot,
  RollingNumber,
  SPRING_INTERACTIVE,
  ScrollReveal,
  SharedTabGroup,
} from './motion-primitives';
import { motion } from 'framer-motion';
import { CardLogoPattern } from './card-logo-pattern';
import { CurrencyLogo } from './currency-logo';
import { ChainLogoAvatar, SUPPORTED_CHAINS, type ChainInfo } from './ecosystem-logos';
import { APK_CONFIG } from './apk-download';
import {
  DEFAULT_FIAT_WITHDRAWAL_FEE,
  calculateFiatWithdrawalFeeNGN,
  formatPayoutRailLabel,
  type FiatWithdrawalFeeConfig,
} from '@/hooks/use-public-stats';

const QUICK_AMOUNTS = [25, 100, 500, 1000] as const;

type TargetFiat = 'NGN' | 'USD' | 'EUR' | 'GBP';

const TARGET_FIAT_OPTIONS: Array<{
  code: TargetFiat;
  symbol: string;
  rail: string;
  rateFromUsd: (rateNGN: number) => number;
}> = [
  { code: 'NGN', symbol: '₦', rail: 'NGN · Instant NIP', rateFromUsd: (r) => r },
  { code: 'USD', symbol: '$', rail: 'USD · ACH / Wire', rateFromUsd: () => 1.0 },
  { code: 'EUR', symbol: '€', rail: 'EUR · SEPA IBAN', rateFromUsd: () => 0.92 },
  { code: 'GBP', symbol: '£', rail: 'GBP · Faster Payments', rateFromUsd: () => 0.79 },
];

interface SpendOption {
  key: string;
  symbol: string;
  chain: ChainInfo;
}

function buildSpendOptions(chains: ChainInfo[]): SpendOption[] {
  const source = chains.length > 0 ? chains : SUPPORTED_CHAINS;
  const options: SpendOption[] = [];
  const seen = new Set<string>();

  for (const chain of source) {
    const tokenList =
      Array.isArray(chain.tokens) && chain.tokens.length > 0
        ? chain.tokens
        : [chain.token.split(/\s+/)[0] || 'USDC'];

    for (const rawSymbol of tokenList) {
      const symbol = rawSymbol.trim().toUpperCase();
      if (!symbol) continue;
      const key = `${chain.id}:${symbol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ key, symbol, chain });
    }
  }

  return options.length > 0
    ? options
    : [{ key: 'solana:USDC', symbol: 'USDC', chain: SUPPORTED_CHAINS[0] }];
}

function formatSettlementFeeLabel(
  fee: FiatWithdrawalFeeConfig,
  spreadPercentage: number
): string {
  const parts: string[] = [];
  if (fee.flatNGN > 0) {
    parts.push(`₦${fee.flatNGN.toLocaleString('en-NG')} flat`);
  }
  if (fee.percent > 0) {
    parts.push(`${fee.percent}%`);
  }
  const feePart = parts.length > 0 ? parts.join(' + ') : '₦0 flat';
  return `${feePart} · ${spreadPercentage}% spread`;
}

export function SpendCalculator({
  rateNGN = 1585.5,
  spreadPercentage = 0.9,
  fiatWithdrawalFee = DEFAULT_FIAT_WITHDRAWAL_FEE,
  activePaymentProvider = 'bachs',
  activeChains = SUPPORTED_CHAINS,
  onDownloadClick,
}: {
  rateNGN?: number;
  spreadPercentage?: number;
  fiatWithdrawalFee?: FiatWithdrawalFeeConfig;
  activePaymentProvider?: string;
  activeChains?: ChainInfo[];
  onDownloadClick: () => void;
}) {
  const spendOptions = React.useMemo(() => buildSpendOptions(activeChains), [activeChains]);
  const [selectedKey, setSelectedKey] = React.useState<string>(spendOptions[0].key);
  const [targetFiat, setTargetFiat] = React.useState<TargetFiat>('NGN');
  const [rawAmount, setRawAmount] = React.useState<string>('100');

  React.useEffect(() => {
    if (!spendOptions.some((opt) => opt.key === selectedKey)) {
      setSelectedKey(spendOptions[0].key);
    }
  }, [spendOptions, selectedKey]);

  const selectedOption =
    spendOptions.find((opt) => opt.key === selectedKey) ?? spendOptions[0];
  const selectedFiatMeta =
    TARGET_FIAT_OPTIONS.find((f) => f.code === targetFiat) ?? TARGET_FIAT_OPTIONS[0];

  const numericAmount = Math.max(0, parseFloat(rawAmount) || 0);
  const effectiveRate = selectedFiatMeta.rateFromUsd(rateNGN);
  const grossOutput = numericAmount * effectiveRate;
  const ngnCalc = calculateFiatWithdrawalFeeNGN(numericAmount * rateNGN, fiatWithdrawalFee);
  const feeOutput = targetFiat === 'NGN' ? ngnCalc.feeNGN : 0;
  const netOutput = targetFiat === 'NGN' ? ngnCalc.netAmountNGN : grossOutput;

  const numFormatter = React.useMemo(
    () =>
      new Intl.NumberFormat('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    []
  );

  const formattedNetOutput = numFormatter.format(netOutput);
  const formattedGrossOutput = numFormatter.format(grossOutput);
  const formattedFeeOutput = numFormatter.format(feeOutput);
  const railLabel = formatPayoutRailLabel(activePaymentProvider);
  const feeLabel = formatSettlementFeeLabel(fiatWithdrawalFee, spreadPercentage);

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
              Exact NGN, USD, EUR &amp; GBP conversion before you send.
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Live FX rates with settlement fees shown upfront. Convert stablecoins to Naira,
              Dollars, Euros, or Pounds instantly.
            </p>

            <div className="border-t border-border pt-5 grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  Payout Rails
                </span>
                <span className="mt-1 block font-bold text-foreground">{railLabel}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                  Settlement Fee
                </span>
                <span className="mt-1 block font-bold text-success">{feeLabel}</span>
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
                  <span>1 {selectedOption.symbol} = </span>
                  <RollingNumber
                    value={`${selectedFiatMeta.symbol}${effectiveRate.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: targetFiat === 'NGN' ? 2 : 4,
                    })}`}
                  />
                </span>
              </div>

              {/* Card Body */}
              <div className="relative z-10 p-5 sm:p-6 space-y-5">
                {/* Input Block */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="kudi-spend-input"
                      className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold"
                    >
                      You spend ({selectedOption.symbol} on {selectedOption.chain.name})
                    </label>
                  </div>

                  {/* Dynamic Active Chain & Token Selector */}
                  <div
                    role="group"
                    aria-label="Select network and stablecoin"
                    className="flex flex-wrap gap-1.5"
                  >
                    {spendOptions.map((opt) => {
                      const active = opt.key === selectedOption.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setSelectedKey(opt.key)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'border-success bg-success/10 text-foreground'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <ChainLogoAvatar chain={opt.chain} size="xs" />
                          <span>{opt.symbol}</span>
                          <span className="text-[10px] font-normal text-muted-foreground">
                            {opt.chain.name}
                          </span>
                        </button>
                      );
                    })}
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
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground shrink-0">
                      <ChainLogoAvatar chain={selectedOption.chain} size="xs" />
                      <span>
                        {selectedOption.symbol} · {selectedOption.chain.name}
                      </span>
                    </span>
                  </div>

                  {/* Quick Amount Chips */}
                  <div className="flex flex-wrap gap-2">
                    {QUICK_AMOUNTS.map((amt) => {
                      const active = numericAmount === amt;
                      return (
                        <motion.button
                          key={amt}
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          transition={SPRING_INTERACTIVE}
                          onClick={() => setRawAmount(String(amt))}
                          className={`relative rounded-lg border px-3 py-1 text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'border-success text-success'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="calc-quick-amount"
                              transition={SPRING_INTERACTIVE}
                              className="absolute inset-0 rounded-lg bg-success/10"
                            />
                          )}
                          <span className="relative z-10">${amt.toLocaleString()}</span>
                        </motion.button>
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
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="block text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                      {targetFiat === 'NGN'
                        ? 'Recipient receives in any Nigerian bank (net of settlement fee)'
                        : `Converted ${targetFiat} balance or global payout`}
                    </span>
                    <SharedTabGroup
                      layoutId="calc-target-fiat"
                      value={targetFiat}
                      onChange={setTargetFiat}
                      options={TARGET_FIAT_OPTIONS.map((opt) => ({
                        value: opt.code,
                        label: (
                          <span className="inline-flex items-center gap-1.5">
                            <CurrencyLogo currency={opt.code} size={14} />
                            <span>{opt.code}</span>
                          </span>
                        ),
                      }))}
                    />
                  </div>
                  <div className="rounded-xl border border-border bg-background px-4 py-4 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-2xl sm:text-4xl font-bold text-success tabular-nums">
                        <RollingNumber value={`${selectedFiatMeta.symbol}${formattedNetOutput}`} />
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground uppercase tracking-wider">
                        <CurrencyLogo currency={selectedFiatMeta.code} size={15} />
                        <span>{selectedFiatMeta.rail}</span>
                      </span>
                    </div>
                    {numericAmount > 0 && targetFiat === 'NGN' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 text-[11px] text-muted-foreground tabular-nums">
                        <span>Gross value: ₦{formattedGrossOutput}</span>
                        <span>
                          Settlement fee:{' '}
                          <strong className="text-foreground">
                            {feeOutput > 0 ? `−₦${formattedFeeOutput}` : '₦0.00'}
                          </strong>
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* CTA */}
                <button
                  type="button"
                  onClick={onDownloadClick}
                  className="w-full inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary-bg))] text-[hsl(var(--primary-fg))] px-6 text-xs font-bold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 cursor-pointer"
                >
                  <span>
                    {APK_CONFIG.isApkAvailable
                      ? `Spend ${numericAmount > 0 ? `$${numericAmount.toLocaleString()} ` : ''}${selectedOption.symbol} (${selectedOption.chain.name}) in Kudi App`
                      : `Request Early Access — Spend ${numericAmount > 0 ? `$${numericAmount.toLocaleString()} ` : ''}${selectedOption.symbol}`}
                  </span>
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
