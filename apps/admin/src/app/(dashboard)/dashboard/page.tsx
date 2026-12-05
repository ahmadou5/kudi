'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { motion, useReducedMotion } from 'framer-motion';
import {
  loadDashboardSnapshot,
  loadPublicSweepHealth,
  setRateOverride,
  setActivePayoutProvider,
  AdminDashboardSnapshot,
} from '@/lib/admin-data';
import { StatCard } from '@/components/ui/stat-card';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import {
  VolumeAreaChart,
  Sparkline,
  SegmentedDistributionBar,
} from '@/components/ui/charts';
import { DashboardSkeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  StaggerItem,
  AnimatedNumber,
  MOTION_DURATION,
  MOTION_EASE,
} from '@/components/motion/primitives';
import { formatNGN, formatUSDC, truncateHash, truncateReference } from '@/lib/format';
import {
  ArrowRight,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertCircle,
  LayoutGrid,
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';

const KPI_SPARKLINES: number[][] = [
  [22.5, 29.9, 36.6, 45.1, 54.2, 63.0, 76.4],
  [1180, 1215, 1260, 1304, 1352, 1390, 1428],
  [1578, 1579, 1581, 1582, 1583, 1584, 1585.5],
  [99.1, 99.3, 99.2, 99.4, 99.5, 99.4, 99.5],
];

const RAIL_SUCCESS_SPARKLINES: Record<string, number[]> = {
  BACHS: [99.1, 99.3, 99.4, 99.2, 99.6, 99.5, 99.5],
  SQUAD: [98.4, 98.7, 98.5, 98.8, 99.0, 98.8, 98.9],
};

export default function DashboardPage() {
  const reduced = useReducedMotion();
  const [snapshot, setSnapshot] = useState<AdminDashboardSnapshot | null>(null);
  const [publicSweepHealth, setPublicSweepHealth] = useState<{
    unbackedExposureUSDC?: number;
    alertThresholdUSDC?: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rateInput, setRateInput] = useState('1585.50');
  const [activeProvider, setActiveProvider] = useState('');
  const [overrideMsg, setOverrideMsg] = useState<string | null>(null);
  const [overrideSaved, setOverrideSaved] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'activity'>('overview');

  const refreshDashboard = useCallback(async () => {
    setRefreshing(true);
    const [data, sweep] = await Promise.all([
      loadDashboardSnapshot(),
      loadPublicSweepHealth(),
    ]);
    setSnapshot(data);
    setPublicSweepHealth(sweep);
    if (data.rateState?.currentRateNGN) {
      setRateInput(data.rateState.currentRateNGN.toFixed(2));
    }
    const activeRail = data.payoutRails.find((r) => r.active);
    if (activeRail) {
      setActiveProvider(activeRail.id);
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void refreshDashboard();
  }, [refreshDashboard]);

  const handleRateOverride = async () => {
    const val = parseFloat(rateInput);
    if (!val || val <= 0) return;
    setActionErr(null);
    try {
      await setRateOverride(val);
      setOverrideSaved(true);
      setOverrideMsg(`Rate overridden to ${formatNGN(val, { decimals: 2 })} / USDC`);
      setTimeout(() => setOverrideSaved(false), 1200);
      setTimeout(() => setOverrideMsg(null), 4000);
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to override rate');
    }
  };

  const handleProviderSwitch = async (provId: string) => {
    setActionErr(null);
    try {
      await setActivePayoutProvider(provId);
      setActiveProvider(provId);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              payoutRails: prev.payoutRails.map((r) => ({
                ...r,
                active: r.id === provId,
              })),
            }
          : prev
      );
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : `Failed to switch provider to ${provId}`);
    }
  };

  if (loading || !snapshot) {
    return <DashboardSkeleton />;
  }

  const totalRecentDepositsUSDC = snapshot.recentDeposits.reduce(
    (sum, d) => sum + Number(d.amount || 0),
    0
  );
  const totalRecentSpendsUSDC = snapshot.recentTransactions.reduce(
    (sum, t) => sum + Number(t.amountUSDC || 0),
    0
  );
  const unbackedUSDC = publicSweepHealth?.unbackedExposureUSDC ?? 0;
  const alertCapUSDC = publicSweepHealth?.alertThresholdUSDC ?? 0;

  const railPoolSegments = snapshot.payoutRails.map((rail, idx) => ({
    key: rail.id,
    label: rail.id === 'BACHS' ? 'Bachs' : rail.id === 'SQUAD' ? 'Squad' : rail.name,
    value: rail.balanceNGN,
    displayValue: formatNGN(rail.balanceNGN, { compact: true }),
    tone: (idx === 0 ? 'success' : 'muted') as 'success' | 'muted',
  }));

  const currentRateNum = parseFloat(rateInput) || snapshot.rateState.currentRateNGN;

  return (
    <PageReveal className="space-y-6 pb-10 min-w-0">
      {/* Project Header & View Tabs */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src="/logos/kudi-icon.png"
              alt="Kudi"
              className="h-11 w-11 shrink-0 rounded-xl border border-border object-cover"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-mono text-[22px] font-bold tracking-tight text-foreground leading-none">
                  kudi
                </h1>
                <Badge variant="outline">Metropolis</Badge>
              </div>
              <p className="text-[12px] text-muted-foreground mt-1">
                Multi-chain stablecoin deposits, live FX pricing, and NGN bank disbursements.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => window.open('/api/admin/reconciliation/export-csv', '_blank')}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button variant="outline" size="sm" onClick={refreshDashboard} disabled={refreshing}>
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {/* Overview / Activity Tab Strip with animated indicator */}
        <div className="border-b border-border flex items-center gap-1" role="tablist">
          {(
            [
              { id: 'overview', label: 'Overview', Icon: LayoutGrid },
              { id: 'activity', label: 'Activity', Icon: Activity },
            ] as const
          ).map(({ id, label, Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(id)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-2.5 font-mono text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selected ? 'text-foreground font-bold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
                {selected && (
                  <motion.span
                    layoutId="dashboard-tab-underline"
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }
                    }
                    className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {actionErr && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-red-700 dark:text-destructive font-medium flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionErr}</span>
        </div>
      )}

      {activeTab === 'overview' && (
        <>
          {/* 5-Column Unified KPI Metric Strip */}
          <StaggerItem index={0}>
            <section className="rounded-xl border border-border bg-card grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden">
              {snapshot.kpis.map((kpi, i) => (
                <StatCard
                  key={kpi.label}
                  label={kpi.label}
                  value={kpi.value}
                  delta={kpi.delta}
                  tone={kpi.tone}
                  description={kpi.description}
                  sparkline={KPI_SPARKLINES[i]}
                />
              ))}
              <StatCard
                label="Unbacked Exposure"
                value={
                  <AnimatedNumber
                    value={unbackedUSDC}
                    format={(n) => formatUSDC(n)}
                  />
                }
                delta={alertCapUSDC > 0 ? `Cap ${formatUSDC(alertCapUSDC, { decimals: 0 })}` : 'Backed'}
                tone={alertCapUSDC > 0 && unbackedUSDC >= alertCapUSDC ? 'warning' : 'success'}
                description="Pending treasury sweep"
                sparkline={[420, 610, 540, 890, 780, 910, unbackedUSDC]}
              />
            </section>
          </StaggerItem>

          {/* Reconciliation Summary Strip */}
          <StaggerItem index={1}>
            <section className="rounded-xl border border-border bg-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 min-w-0">
                <div>
                  <span className="text-muted-foreground block text-[10.5px] uppercase tracking-wider">
                    Recent On-Chain Inflow
                  </span>
                  <span className="font-mono font-bold text-foreground text-[14px] tabular-nums">
                    {formatUSDC(totalRecentDepositsUSDC)} USDC
                  </span>
                </div>
                <div className="h-7 w-px bg-border hidden sm:block" />
                <div>
                  <span className="text-muted-foreground block text-[10.5px] uppercase tracking-wider">
                    Recent Fiat Outflow
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-[14px] tabular-nums">
                    {formatUSDC(totalRecentSpendsUSDC)} USDC
                  </span>
                </div>
                <div className="h-7 w-px bg-border hidden sm:block" />
                <div>
                  <span className="text-muted-foreground block text-[10.5px] uppercase tracking-wider">
                    Verified KYC Users
                  </span>
                  <span className="font-mono font-bold text-foreground text-[14px] tabular-nums">
                    {snapshot.usersSummary.verifiedKycPct}% ({snapshot.usersSummary.tier2} Tier 2)
                  </span>
                </div>
              </div>
              <Link
                href="/deposits"
                className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors"
              >
                <span>Inspect sweep health</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </section>
          </StaggerItem>

          {/* Main 2/3 + 1/3 Split Row: Settlement Volume Chart + FX Rate Engine */}
          <StaggerItem index={2}>
            <div className="grid gap-5 lg:grid-cols-3">
              <Card
                className="lg:col-span-2 min-w-0"
                title="Daily Settlement Volume (USDC to NGN)"
                subtitle="Processed volume across Monad and Solana deposit rails vs prior period"
              >
                <VolumeAreaChart data={snapshot.volumeChart} />
              </Card>

              <Card
                className="flex flex-col justify-between min-w-0"
                title="FX Rate Engine"
                subtitle="Active customer spend rate with spread margin"
                headerAction={
                  <Badge variant="secondary">
                    Spread {snapshot.rateState.spreadMarginPct ?? 0.9}%
                  </Badge>
                }
              >
                <div className="flex flex-1 flex-col justify-between gap-5">
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground block">
                      Active Spend Rate
                    </span>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <AnimatedNumber
                        value={currentRateNum}
                        format={(n) => formatNGN(n, { decimals: 2 })}
                        className="font-mono text-[28px] font-bold tracking-tight text-emerald-700 dark:text-emerald-400 leading-none"
                      />
                      <span className="text-xs font-mono text-muted-foreground">/ USDC</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground pt-1 font-mono tabular-nums">
                      Market baseline: {formatNGN(snapshot.rateState.blendedMarketRate, { decimals: 2 })}
                    </p>
                  </div>

                  <div className="border-t border-border pt-4 space-y-2.5">
                    <label htmlFor="dash-rate-override" className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Manual Override (NGN)
                    </label>
                    <div className="flex gap-2">
                      <Input
                        id="dash-rate-override"
                        type="number"
                        step="0.1"
                        mono
                        value={rateInput}
                        onChange={(e) => setRateInput(e.target.value)}
                      />
                      <Button
                        size="md"
                        onClick={handleRateOverride}
                        success={overrideSaved}
                        successLabel="Applied"
                        className="shrink-0"
                      >
                        Apply
                      </Button>
                    </div>
                    {overrideMsg && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{overrideMsg}</span>
                      </p>
                    )}
                  </div>

                  <div className="border-t border-border pt-3">
                    <Link
                      href="/rates"
                      className="text-xs text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <span>Open rate engine &amp; feed logs</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </Card>
            </div>
          </StaggerItem>

          {/* Operations 2-Column Row: Payout Rail Router + Recent On-Chain Deposits */}
          <StaggerItem index={3}>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card
                className="flex flex-col justify-between min-w-0"
                title="Payout Rail Router"
                subtitle="Active Nigerian bank disbursement rail with automatic failover"
                headerAction={
                  <Badge variant="success" live>
                    Failover ready
                  </Badge>
                }
              >
                <div className="flex flex-1 flex-col justify-between">
                  <div>
                    {/* Float-pool share bar */}
                    {railPoolSegments.length > 0 && (
                      <div className="pb-4 border-b border-border">
                        <p className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground mb-2">
                          NGN Float Pool Share
                        </p>
                        <SegmentedDistributionBar
                          segments={railPoolSegments}
                          ariaLabel="Payout rail NGN float pool distribution"
                        />
                      </div>
                    )}

                    {/* Flat divider rows with per-rail success-rate sparkline */}
                    <div className="divide-y divide-border -mx-5">
                    {snapshot.payoutRails.map((rail) => {
                      const isSelected = activeProvider === rail.id;
                      const spark = RAIL_SUCCESS_SPARKLINES[rail.id] ?? [99.0, 99.1, 99.2, 99.3, rail.successRate];
                      return (
                        <div
                          key={rail.id}
                          className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/35 transition-colors"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[13px] font-bold text-foreground truncate">
                                {rail.name}
                              </span>
                              {isSelected && (
                                <Badge variant="success" dot>
                                  Primary
                                </Badge>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-muted-foreground tabular-nums">
                              <span>{rail.latencyMs}ms</span>
                              <span>·</span>
                              <span className="text-emerald-700 dark:text-emerald-400">
                                {rail.successRate}% ok
                              </span>
                              <span>·</span>
                              <span>Pool {formatNGN(rail.balanceNGN, { compact: true })}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="hidden sm:block">
                              <Sparkline
                                data={spark}
                                tone={rail.successRate >= 99 ? 'success' : 'warning'}
                                width={48}
                                height={18}
                                label={`${rail.name} success rate trend`}
                              />
                            </div>
                            <Button
                              size="sm"
                              variant={isSelected ? 'secondary' : 'outline'}
                              onClick={() => handleProviderSwitch(rail.id)}
                            >
                              {isSelected ? 'Active' : 'Set primary'}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  </div>

                  <div className="border-t border-border pt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="font-mono text-[11px] truncate">
                      Order: {snapshot.payoutRails.map((r) => r.id).join(' → ') || 'Configured'}
                    </span>
                    <Link
                      href="/wallet"
                      className="text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 font-medium shrink-0 inline-flex items-center gap-1 transition-colors"
                    >
                      <span>Manage rails</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              </Card>

              <Card
                className="flex flex-col justify-between min-w-0"
                title="Recent On-Chain Deposits"
                subtitle="Confirmed inflows across enabled deposit chains"
                headerAction={
                  <Badge variant="outline">
                    {snapshot.custodyTrack?.includes('Track B')
                      ? 'Track B · Partner'
                      : 'Track A · Self-Custody'}
                  </Badge>
                }
              >
                <div className="flex flex-1 flex-col justify-between gap-4">
                  {snapshot.recentDeposits.length === 0 ? (
                    <EmptyState
                      compact
                      icon={ArrowDownLeft}
                      title="No on-chain deposits yet"
                      hint="Confirmed stablecoin inflows across Monad and Solana will appear here."
                    />
                  ) : (
                    <div className="divide-y divide-border -mx-5">
                      {snapshot.recentDeposits.slice(0, 4).map((dep) => (
                        <div
                          key={dep.id}
                          className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/35 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {(dep.chain.toLowerCase().includes('monad') ||
                                dep.chain.toLowerCase().includes('solana')) && (
                                <img
                                  src={
                                    dep.chain.toLowerCase().includes('monad')
                                      ? '/logos/monad.png'
                                      : '/logos/solana.png'
                                  }
                                  alt={dep.chain}
                                  className="h-4 w-4 rounded-full object-cover shrink-0"
                                />
                              )}
                              <span className="text-[12.5px] font-bold text-foreground truncate">
                                {dep.chain}
                              </span>
                              <Badge variant="secondary">{dep.token}</Badge>
                            </div>
                            <p
                              className="font-mono text-[11px] text-muted-foreground truncate mt-0.5"
                              title={dep.txHash}
                            >
                              {truncateHash(dep.txHash, 10, 6)}
                            </p>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <div className="font-mono text-[13px] font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              {formatUSDC(dep.amount, { signed: true, suffix: dep.token })}
                            </div>
                            <div className="text-[11px] text-muted-foreground font-mono">
                              {dep.confirmations} confs
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="border-t border-border pt-3 flex justify-end">
                    <Link
                      href="/deposits"
                      className="text-xs text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <span>View all deposits</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              </Card>
            </div>
          </StaggerItem>
        </>
      )}

      {/* Recent Spend Transactions Table (shown in both Overview and Activity tabs) */}
      <StaggerItem index={activeTab === 'overview' ? 4 : 0}>
        <Card
          noPadding
          className="overflow-hidden"
          title="Recent Spend Payouts"
          subtitle="Latest stablecoin-to-NGN bank disbursements"
          headerAction={
            <Link
              href="/transactions"
              className="text-xs text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 font-medium inline-flex items-center gap-1 transition-colors"
            >
              <span>View full registry</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          }
        >
          {snapshot.recentTransactions.length === 0 ? (
            <EmptyState
              compact
              icon={ArrowUpRight}
              title="No spend payouts recorded"
              hint="Completed and pending NGN disbursements will appear here automatically."
              action={
                <Button variant="outline" size="sm" onClick={refreshDashboard}>
                  Refresh feed
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[12.5px]">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Reference</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">Beneficiary</th>
                    <th className="px-4 py-2.5 text-right">USDC</th>
                    <th className="px-4 py-2.5 text-right">NGN</th>
                    <th className="px-4 py-2.5 text-center">Rail</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {snapshot.recentTransactions.slice(0, 6).map((tx) => (
                    <tr
                      key={tx.id}
                      className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                    >
                      <td
                        className="px-4 py-3 font-mono text-[11.5px] text-foreground whitespace-nowrap"
                        title={tx.reference}
                      >
                        {truncateReference(tx.reference)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-foreground whitespace-nowrap">{tx.userName}</div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-[190px]" title={tx.userEmail}>
                          {tx.userEmail}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-foreground whitespace-nowrap">{tx.recipientBankName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground truncate max-w-[230px]">
                          {tx.recipientAccountNumber} · {tx.recipientAccountName}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-foreground whitespace-nowrap tabular-nums">
                        {formatUSDC(tx.amountUSDC)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                        {formatNGN(tx.amountNGN)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge variant="outline">{tx.payoutProvider}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Badge
                          dot
                          variant={
                            tx.status === 'SUCCESS'
                              ? 'success'
                              : tx.status === 'PENDING'
                                ? 'warning'
                                : 'destructive'
                          }
                        >
                          {tx.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </StaggerItem>
    </PageReveal>
  );
}
