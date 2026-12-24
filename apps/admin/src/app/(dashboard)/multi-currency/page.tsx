'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { CurrencyLogo } from '@/components/ui/CurrencyLogo';
import { PageHeader } from '@/components/ui/skeleton';
import {
  MorphActionButton,
  PageReveal,
  RollingNumber,
  SPRING_INTERACTIVE,
  STAGGER_STEP_S,
  SharedTabGroup,
  StaggerItem,
} from '@/components/motion/primitives';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  Globe,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';

interface CurrencySummary {
  asset: string;
  totalAvailable: number;
  totalReserved: number;
  holdersCount: number;
  virtualAccountsCount: number;
}

interface ConversionRow {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userEmail: string;
  fromAsset: string;
  toAsset: string;
  fromAmount: number;
  toAmount: number;
  rate: number;
  createdAt: string;
}

interface GlobalPayoutRow {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userEmail: string;
  currency: string;
  amountFiat: number;
  amountUSDC: number;
  feeFiat: number;
  exchangeRate: number;
  recipientName: string;
  recipientAccount: string;
  recipientBankCode: string;
  provider: string;
  status: string;
  failureReason: string | null;
  createdAt: string;
}

interface VirtualAccountRow {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  currency: string;
  provider: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  iban: string | null;
  routingNumber: string | null;
  sortCode: string | null;
  createdAt: string;
}

interface MultiCurrencyResponse {
  success: boolean;
  timestamp: string;
  totals: {
    conversions24h: number;
    conversionsAllTime: number;
    globalPayoutsCount: number;
    globalVirtualAccountsCount: number;
  };
  currencies: CurrencySummary[];
  conversions: ConversionRow[];
  globalPayouts: GlobalPayoutRow[];
  virtualAccounts: VirtualAccountRow[];
}

const CURRENCY_META: Record<string, { symbol: string; label: string; rail: string }> = {
  USD: { symbol: '$', label: 'US Dollar', rail: 'ACH / Wire' },
  EUR: { symbol: '€', label: 'Euro', rail: 'SEPA IBAN' },
  GBP: { symbol: '£', label: 'British Pound', rail: 'Faster Payments' },
  NGN: { symbol: '₦', label: 'Nigerian Naira', rail: 'NIP Instant' },
  USDC: { symbol: '$', label: 'USD Coin', rail: 'On-Chain' },
};

function formatCurrencyAmount(amount: number, asset: string): string {
  const meta = CURRENCY_META[asset] || { symbol: '', label: asset, rail: '' };
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: asset === 'USDC' ? 4 : 2,
  });
  return asset === 'USDC' ? `${formatted} USDC` : `${meta.symbol}${formatted}`;
}

export default function MultiCurrencyPage() {
  const [data, setData] = useState<MultiCurrencyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<'conversions' | 'payouts' | 'accounts'>('conversions');
  const [currencyFilter, setCurrencyFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const loadData = useCallback(async (): Promise<boolean> => {
    setRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (currencyFilter !== 'ALL') params.set('currency', currencyFilter);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/admin/multi-currency?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.message || `Failed to load multi-currency data (${res.status})`);
      }
      setData(json);
      setError(null);
      return true;
    } catch (err: any) {
      setError(err?.message || 'Unable to load multi-currency telemetry');
      return false;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currencyFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <PageReveal className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          title="Multi-Currency & FX Conversions"
          subtitle="Track USD, EUR, GBP & NGN wallet balances, instant conversions, global payouts, and virtual accounts"
        />
        <MorphActionButton
          label="Refresh"
          successLabel="Synced"
          retryLabel="Retry"
          icon={<RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />}
          onAction={loadData}
        />
      </div>

      {error && (
        <Card className="border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        </Card>
      )}

      {/* Currency Balance Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {(data?.currencies || ['USD', 'EUR', 'GBP', 'NGN', 'USDC'].map((asset) => ({
          asset,
          totalAvailable: 0,
          totalReserved: 0,
          holdersCount: 0,
          virtualAccountsCount: 0,
        }))).map((item, idx) => {
          const meta = CURRENCY_META[item.asset] || { symbol: '', label: item.asset, rail: '' };
          return (
            <StaggerItem key={item.asset} index={idx}>
              <Card className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <CurrencyLogo currency={item.asset} size={20} />
                    <span>{item.asset} · {meta.label}</span>
                  </span>
                </div>
                <div className="text-xl font-semibold text-white">
                  {loading ? (
                    '—'
                  ) : (
                    <RollingNumber value={formatCurrencyAmount(item.totalAvailable, item.asset)} />
                  )}
                </div>
                <p className="text-xs text-zinc-400">
                  {item.holdersCount} wallets · {item.virtualAccountsCount} accounts · {meta.rail}
                </p>
              </Card>
            </StaggerItem>
          );
        })}
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <StaggerItem index={5}>
          <Card className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-zinc-400">24h Conversions</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                <RollingNumber value={String(data?.totals.conversions24h ?? 0)} />
              </p>
              <p className="text-xs text-zinc-500">
                {data?.totals.conversionsAllTime ?? 0} total all-time
              </p>
            </div>
            <ArrowLeftRight className="h-5 w-5 text-emerald-400" />
          </Card>
        </StaggerItem>
        <StaggerItem index={6}>
          <Card className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-zinc-400">Global Fiat Payouts</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                <RollingNumber value={String(data?.totals.globalPayoutsCount ?? 0)} />
              </p>
              <p className="text-xs text-zinc-500">USD (ACH/Wire) · EUR (SEPA) · GBP (FPS)</p>
            </div>
            <ArrowUpRight className="h-5 w-5 text-sky-400" />
          </Card>
        </StaggerItem>
        <StaggerItem index={7}>
          <Card className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs uppercase tracking-wider text-zinc-400">Global Virtual Accounts</p>
              <p className="mt-1 text-2xl font-semibold text-white">
                <RollingNumber value={String(data?.totals.globalVirtualAccountsCount ?? 0)} />
              </p>
              <p className="text-xs text-zinc-500">Provisioned USD, EUR & GBP receiving accounts</p>
            </div>
            <Building2 className="h-5 w-5 text-violet-400" />
          </Card>
        </StaggerItem>
      </div>

      {/* Filter Bar + Tabbed Tables */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <SharedTabGroup
              layoutId="mc-section-tabs"
              value={activeTab}
              onChange={setActiveTab}
              options={[
                { value: 'conversions', label: `Conversions (${data?.conversions.length ?? 0})` },
                { value: 'payouts', label: `Global Payouts (${data?.globalPayouts.length ?? 0})` },
                { value: 'accounts', label: `Virtual Accounts (${data?.virtualAccounts.length ?? 0})` },
              ]}
            />

            <SharedTabGroup
              layoutId="mc-currency-filter"
              value={currencyFilter}
              onChange={setCurrencyFilter}
              pillClassName="bg-emerald-500/20 border border-emerald-400/30"
              options={['ALL', 'USD', 'EUR', 'GBP', 'NGN', 'USDC'].map((curr) => ({
                value: curr,
                label:
                  curr === 'ALL' ? (
                    'ALL'
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <CurrencyLogo currency={curr} size={14} />
                      <span>{curr}</span>
                    </span>
                  ),
              }))}
            />
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user, ref, IBAN…"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Conversions Table */}
        {activeTab === 'conversions' && (
          <div className="overflow-x-auto">
            {data?.conversions && data.conversions.length > 0 ? (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                    <th className="py-2 pr-4">User</th>
                    <th className="py-2 pr-4">Pair</th>
                    <th className="py-2 pr-4">From</th>
                    <th className="py-2 pr-4">To</th>
                    <th className="py-2 pr-4">Rate</th>
                    <th className="py-2 pr-4">Reference</th>
                    <th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  <AnimatePresence initial={false}>
                    {data.conversions.map((row, idx) => (
                      <motion.tr
                        key={row.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ ...SPRING_INTERACTIVE, delay: Math.min(idx, 10) * STAGGER_STEP_S }}
                        className="text-zinc-200"
                      >
                      <td className="py-2.5 pr-4">
                        <div className="text-xs font-medium text-white">{row.userName}</div>
                        <div className="text-[11px] text-zinc-500">{row.userEmail}</div>
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant="outline" className="inline-flex items-center gap-1.5">
                          <CurrencyLogo currency={row.fromAsset} size={14} />
                          <span>{row.fromAsset} → {row.toAsset}</span>
                          <CurrencyLogo currency={row.toAsset} size={14} />
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-rose-300">
                        -{formatCurrencyAmount(row.fromAmount, row.fromAsset)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-emerald-300">
                        +{formatCurrencyAmount(row.toAmount, row.toAsset)}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-zinc-400">
                        {row.rate ? row.rate.toFixed(4) : '—'}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[11px] text-zinc-400">
                        {row.reference}
                      </td>
                      <td className="py-2.5 text-xs text-zinc-400">
                        {new Date(row.createdAt).toLocaleString()}
                      </td>
                    </motion.tr>
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            ) : (
              <div className="py-10 text-center text-xs text-zinc-500">
                No FX conversions found for the current filter yet.
              </div>
            )}
          </div>
        )}

        {/* Global Payouts Table */}
        {activeTab === 'payouts' && (
          <div className="overflow-x-auto">
            {data?.globalPayouts && data.globalPayouts.length > 0 ? (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                    <th className="py-2 pr-4">User</th>
                    <th className="py-2 pr-4">Currency</th>
                    <th className="py-2 pr-4">Amount</th>
                    <th className="py-2 pr-4">Recipient</th>
                    <th className="py-2 pr-4">Provider</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  <AnimatePresence initial={false}>
                    {data.globalPayouts.map((row, idx) => (
                      <motion.tr
                        key={row.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ ...SPRING_INTERACTIVE, delay: Math.min(idx, 10) * STAGGER_STEP_S }}
                        className="text-zinc-200"
                      >
                      <td className="py-2.5 pr-4">
                        <div className="text-xs font-medium text-white">{row.userName}</div>
                        <div className="text-[11px] text-zinc-500">{row.userEmail}</div>
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant="secondary" className="inline-flex items-center gap-1.5">
                          <CurrencyLogo currency={row.currency} size={14} />
                          <span>{row.currency}</span>
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-white">
                        {formatCurrencyAmount(row.amountFiat, row.currency)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="text-xs text-white">{row.recipientName}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {row.recipientAccount}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-xs uppercase text-zinc-300">
                        {row.provider}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge
                          variant={
                            row.status === 'COMPLETED' || row.status === 'SUCCESS'
                              ? 'success'
                              : row.status === 'FAILED'
                                ? 'destructive'
                                : 'warning'
                          }
                        >
                          {row.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-xs text-zinc-400">
                        {new Date(row.createdAt).toLocaleString()}
                      </td>
                    </motion.tr>
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            ) : (
              <div className="py-10 text-center text-xs text-zinc-500">
                No USD, EUR, or GBP payouts found yet.
              </div>
            )}
          </div>
        )}

        {/* Virtual Accounts Table */}
        {activeTab === 'accounts' && (
          <div className="overflow-x-auto">
            {data?.virtualAccounts && data.virtualAccounts.length > 0 ? (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                    <th className="py-2 pr-4">User</th>
                    <th className="py-2 pr-4">Currency</th>
                    <th className="py-2 pr-4">Bank / Provider</th>
                    <th className="py-2 pr-4">Account / IBAN</th>
                    <th className="py-2">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.virtualAccounts.map((va) => (
                    <tr key={va.id} className="text-zinc-200">
                      <td className="py-2.5 pr-4">
                        <div className="text-xs font-medium text-white">{va.userName}</div>
                        <div className="text-[11px] text-zinc-500">{va.userEmail}</div>
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge variant="outline" className="inline-flex items-center gap-1.5">
                          <CurrencyLogo currency={va.currency} size={14} />
                          <span>{va.currency}</span>
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="text-xs text-white">{va.bankName}</div>
                        <div className="text-[11px] uppercase text-zinc-500">{va.provider}</div>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-zinc-300">
                        {va.iban || va.accountNumber}
                        {va.routingNumber ? ` · Routing ${va.routingNumber}` : ''}
                        {va.sortCode ? ` · Sort ${va.sortCode}` : ''}
                      </td>
                      <td className="py-2.5 text-xs text-zinc-400">
                        {new Date(va.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="py-10 text-center text-xs text-zinc-500">
                No virtual accounts provisioned for the current filter yet.
              </div>
            )}
          </div>
        )}
      </Card>
    </PageReveal>
  );
}

