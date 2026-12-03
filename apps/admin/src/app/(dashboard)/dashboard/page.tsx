'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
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
import { VolumeAreaChart } from '@/components/ui/charts';
import { DashboardSkeleton } from '@/components/ui/skeleton';
import {
  ArrowRight,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertCircle,
  LayoutDashboard,
  Activity,
} from 'lucide-react';

export default function DashboardPage() {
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
      setOverrideMsg(`Rate overridden to ₦${val.toFixed(2)} / USDC`);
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

  const totalRecentDepositsUSDC = snapshot.recentDeposits.reduce((sum, d) => sum + Number(d.amount || 0), 0);
  const totalRecentSpendsUSDC = snapshot.recentTransactions.reduce((sum, t) => sum + Number(t.amountUSDC || 0), 0);
  const unbackedDisplay =
    publicSweepHealth?.unbackedExposureUSDC !== undefined
      ? `$${publicSweepHealth.unbackedExposureUSDC.toFixed(2)}`
      : '$0.00';

  return (
    <div className="space-y-6 pb-10">
      {/* Expo.dev-exact Project Header (Kudi 3-arc logo + Space Mono title + pill actions) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <img
              src="/logos/kudi-icon.png"
              alt="Kudi"
              className="h-11 w-11 rounded-xl border border-border object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-mono text-[22px] tracking-tight text-foreground leading-none">
                  kudi
                </h1>
                <Badge variant="outline">Metropolis</Badge>
              </div>
              <p className="text-[12px] text-muted-foreground mt-1">
                Multi-chain stablecoin deposits, live FX pricing, and NGN bank disbursements.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => window.open('/api/admin/reconciliation/export-csv', '_blank')}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={refreshDashboard} disabled={refreshing}>
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {/* Expo.dev-style Overview / Activity Tab Strip */}
        <div className="border-b border-border pb-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
              activeTab === 'overview'
                ? 'bg-secondary text-foreground border border-border'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            <span>Overview</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
              activeTab === 'activity'
                ? 'bg-secondary text-foreground border border-border'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Activity</span>
          </button>
        </div>
      </div>

      {actionErr && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive font-medium flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionErr}</span>
        </div>
      )}

      {/* Unified Metric Strip (no clipping, crisp 1px hairlines) */}
      <section className="rounded-lg border border-border bg-card grid sm:grid-cols-2 xl:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-border">
        {snapshot.kpis.map((kpi, i) => (
          <StatCard
            key={i}
            label={kpi.label}
            value={kpi.value}
            delta={kpi.delta}
            tone={kpi.tone}
            description={kpi.description}
          />
        ))}
        <StatCard
          label="Unbacked Exposure"
          value={unbackedDisplay}
          delta={
            publicSweepHealth?.alertThresholdUSDC
              ? `Cap $${publicSweepHealth.alertThresholdUSDC.toLocaleString()}`
              : 'Backed'
          }
          tone={
            publicSweepHealth?.unbackedExposureUSDC &&
            publicSweepHealth?.alertThresholdUSDC &&
            publicSweepHealth.unbackedExposureUSDC >= publicSweepHealth.alertThresholdUSDC
              ? 'warning'
              : 'success'
          }
          description="Credited deposits pending sweep"
        />
      </section>

      {/* Reconciliation Summary Strip */}
      <section className="rounded-lg border border-border bg-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <span className="text-muted-foreground block text-[11px]">Recent On-Chain Inflow</span>
            <span className="font-mono font-semibold text-foreground text-[14px]">
              ${totalRecentDepositsUSDC.toLocaleString('en-US', { minimumFractionDigits: 2 })} USDC
            </span>
          </div>
          <div className="h-7 w-px bg-border hidden sm:block" />
          <div>
            <span className="text-muted-foreground block text-[11px]">Recent Fiat Outflow</span>
            <span className="font-mono font-semibold text-emerald-400 text-[14px]">
              ${totalRecentSpendsUSDC.toLocaleString('en-US', { minimumFractionDigits: 2 })} USDC
            </span>
          </div>
          <div className="h-7 w-px bg-border hidden sm:block" />
          <div>
            <span className="text-muted-foreground block text-[11px]">Verified KYC Users</span>
            <span className="font-mono font-semibold text-foreground text-[14px]">
              {snapshot.usersSummary.verifiedKycPct}% ({snapshot.usersSummary.tier2} Tier 2)
            </span>
          </div>
        </div>
        <Link
          href="/deposits"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          <span>Inspect sweep health</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </section>

      {/* Volume Chart + Quick Rate Override */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Daily Settlement Volume (USDC to NGN)"
          subtitle="7-day processed volume across Monad and Solana deposit rails"
          headerAction={<Badge variant="outline" className="font-mono">7d</Badge>}
        >
          <VolumeAreaChart data={snapshot.volumeChart} />
        </Card>

        <Card
          title="FX Rate Engine"
          subtitle="Active customer spend rate with spread margin"
          headerAction={
            <Badge variant="secondary" className="font-mono">
              Spread {snapshot.rateState.spreadMarginPct ?? 0.9}%
            </Badge>
          }
        >
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-muted/40 p-3.5">
              <span className="text-[11px] font-medium text-muted-foreground block">
                Active Spend Rate
              </span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="font-mono text-2xl font-semibold text-emerald-400">
                  ₦{rateInput}
                </span>
                <span className="text-xs font-mono text-muted-foreground">/ USDC</span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 font-mono">
                Market: ₦{snapshot.rateState.blendedMarketRate.toFixed(2)}
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-foreground">Manual Override (NGN)</label>
              <div className="flex gap-2">
                <Input
                  type="number"
                  step="0.1"
                  mono
                  value={rateInput}
                  onChange={(e) => setRateInput(e.target.value)}
                />
                <Button size="md" onClick={handleRateOverride} className="shrink-0">
                  Apply
                </Button>
              </div>
              {overrideMsg && (
                <p className="text-xs text-emerald-400 font-medium flex items-center gap-1.5 pt-0.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{overrideMsg}</span>
                </p>
              )}
            </div>

            <div className="border-t border-border pt-3">
              <Link
                href="/rates"
                className="text-xs text-primary hover:underline font-medium inline-flex items-center gap-1"
              >
                <span>Open rate engine & feed logs</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </Card>
      </div>

      {/* Payout Rails & Multi-Chain Custody */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card
          title="Payout Rail Router"
          subtitle="Active Nigerian bank disbursement rail with automatic failover"
          headerAction={<Badge variant="success">Failover ready</Badge>}
        >
          <div className="divide-y divide-border rounded-md border border-border overflow-hidden">
            {snapshot.payoutRails.map((rail) => {
              const isSelected = activeProvider === rail.id;
              return (
                <div
                  key={rail.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 bg-background/40 hover:bg-muted/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-foreground truncate">{rail.name}</span>
                      {isSelected && <Badge variant="success">Primary</Badge>}
                    </div>
                    <div className="mt-1 flex items-center gap-2.5 text-[11px] font-mono text-muted-foreground">
                      <span>{rail.latencyMs}ms</span>
                      <span>·</span>
                      <span>{rail.successRate}% ok</span>
                      <span>·</span>
                      <span>Pool ₦{(rail.balanceNGN / 1_000_000).toFixed(1)}M</span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={isSelected ? 'secondary' : 'outline'}
                    onClick={() => handleProviderSwitch(rail.id)}
                  >
                    {isSelected ? 'Active' : 'Set primary'}
                  </Button>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-mono text-[11px]">
              Order: {snapshot.payoutRails.map((r) => r.id).join(' → ') || 'Configured'}
            </span>
            <Link href="/wallet" className="text-primary hover:underline font-medium">
              Manage rails →
            </Link>
          </div>
        </Card>

        <Card
          title="Recent On-Chain Deposits"
          subtitle="Confirmed inflows across enabled deposit chains"
          headerAction={
            <Badge variant="outline">
              {snapshot.custodyTrack?.includes('Track B') ? 'Track B · Partner' : 'Track A · Self-Custody'}
            </Badge>
          }
        >
          {snapshot.recentDeposits.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">No deposits recorded yet.</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border overflow-hidden">
              {snapshot.recentDeposits.slice(0, 4).map((dep) => (
                <div
                  key={dep.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-background/40 hover:bg-muted/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {(dep.chain.toLowerCase().includes('monad') || dep.chain.toLowerCase().includes('solana')) && (
                        <img
                          src={dep.chain.toLowerCase().includes('monad') ? '/logos/monad.png' : '/logos/solana.png'}
                          alt={dep.chain}
                          className="h-4 w-4 rounded-full object-cover shrink-0"
                        />
                      )}
                      <span className="text-[12.5px] font-bold text-foreground">{dep.chain}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {dep.token}
                      </Badge>
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground truncate mt-0.5">
                      {dep.txHash.slice(0, 14)}...{dep.txHash.slice(-6)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-[13px] font-semibold text-emerald-400">
                      +{dep.amount.toFixed(2)} {dep.token}
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono">
                      {dep.confirmations} confs
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex justify-end">
            <Link href="/deposits" className="text-xs text-primary hover:underline font-medium">
              View all deposits →
            </Link>
          </div>
        </Card>
      </div>

      {/* Recent Spend Transactions Table */}
      <Card className="p-0 overflow-hidden">
        <div className="px-5 pt-5 pb-3 border-b border-border flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-foreground">Recent Spend Payouts</h3>
            <p className="text-[12px] text-muted-foreground">Latest stablecoin-to-NGN bank disbursements</p>
          </div>
          <Link href="/transactions" className="text-xs text-primary hover:underline font-medium">
            View full registry →
          </Link>
        </div>
        {snapshot.recentTransactions.length === 0 ? (
          <p className="py-10 text-center text-xs text-muted-foreground">No spend payouts recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-border bg-muted/40 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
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
                  <tr key={tx.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-[12px] text-foreground">{tx.reference}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">{tx.userName}</div>
                      <div className="text-[11px] text-muted-foreground">{tx.userEmail}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-foreground">{tx.recipientBankName}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {tx.recipientAccountNumber} · {tx.recipientAccountName}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-foreground">
                      ${tx.amountUSDC.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-emerald-400">
                      ₦{tx.amountNGN.toLocaleString('en-NG')}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {tx.payoutProvider}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Badge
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
    </div>
  );
}
