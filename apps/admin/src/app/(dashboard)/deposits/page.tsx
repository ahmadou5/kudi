'use client';

import React, { useState, useEffect } from 'react';
import {
  loadDeposits,
  loadOperatorAlerts,
  loadSweepHealth,
  loadPublicSweepHealth,
  requeueSweep,
  recheckSweep,
  resolveOperatorAlert,
  AdminDeposit,
  OperatorAlert,
  SweepHealth,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { DepositDetailModal } from '@/components/DepositDetailModal';
import { SegmentedDistributionBar, ExposureGauge } from '@/components/ui/charts';
import { PageHeader, TableSkeleton } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem, RelativeTime } from '@/components/motion/primitives';
import { formatUSDC, truncateHash } from '@/lib/format';
import {
  Search,
  Layers,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';

export default function DepositsPage() {
  const [deposits, setDeposits] = useState<AdminDeposit[]>([]);
  const [alerts, setAlerts] = useState<OperatorAlert[]>([]);
  const [sweepHealth, setSweepHealth] = useState<SweepHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [chainFilter, setChainFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [requeueing, setRequeueing] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState<string | null>(null);
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null);
  const [selectedDeposit, setSelectedDeposit] = useState<AdminDeposit | null>(null);

  async function handleResolveAlert(alertId: string) {
    setResolvingAlertId(alertId);
    try {
      await resolveOperatorAlert(alertId);
      setAlerts((prev) => prev.filter((a) => a.id !== alertId));
    } catch {
      // keep visible if failed
    } finally {
      setResolvingAlertId(null);
    }
  }

  async function refreshDeposits() {
    setLoading(true);
    const [data, alertData, healthData, publicHealthData] = await Promise.all([
      loadDeposits(),
      loadOperatorAlerts(),
      loadSweepHealth(),
      loadPublicSweepHealth(),
    ]);
    setDeposits(data);
    setAlerts(alertData);
    if (healthData && publicHealthData) {
      setSweepHealth({ ...healthData, ...publicHealthData });
    } else {
      setSweepHealth(healthData ?? (publicHealthData as SweepHealth | null));
    }
    setLoading(false);
  }

  async function handleRequeue(signature: string) {
    setRequeueing(signature);
    const ok = await requeueSweep(signature);
    if (ok) await refreshDeposits();
    setRequeueing(null);
  }

  async function handleRecheck(signature: string) {
    setRechecking(signature);
    const ok = await recheckSweep(signature);
    if (ok) await refreshDeposits();
    setRechecking(null);
  }

  useEffect(() => {
    void refreshDeposits();
  }, []);

  const sweepSummary = deposits.reduce((acc, dep) => {
    const status = dep.sweepStatus || 'UNKNOWN';
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const exhausted = deposits.filter(
    (dep) =>
      ['SWEEP_FAILED', 'SWEEP_BLOCKED'].includes(dep.sweepStatus || '') &&
      (dep.sweepAttemptCount || 0) >= 4
  );

  const filtered = deposits.filter((dep) => {
    if (chainFilter !== 'ALL' && !dep.chain.includes(chainFilter)) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        dep.txHash.toLowerCase().includes(q) ||
        dep.userName.toLowerCase().includes(q) ||
        dep.token.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const hasFilters = chainFilter !== 'ALL' || searchQuery.trim().length > 0;

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="On-Chain Deposits"
        badge={<Badge variant="outline">Track A · Privy KMS</Badge>}
        subtitle="Multi-chain custody inflows, ledger credits, and treasury sweep backing status."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-border bg-card px-3 py-1.5 text-right">
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground block">
                Swept
              </span>
              <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {sweepHealth
                  ? formatUSDC(sweepHealth.summary.sweptUSDC, { decimals: 0 })
                  : sweepSummary.SWEPT || 0}
              </span>
            </div>
            <div className="rounded-lg border border-border bg-card px-3 py-1.5 text-right">
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground block">
                Needs Action
              </span>
              <span className="font-mono text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                {sweepHealth ? sweepHealth.summary.exhaustedCount : exhausted.length}
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={() => void refreshDeposits()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {/* Server-Computed Sweep Health: Stacked Sweep-Status Bar + Unbacked Exposure Gauge */}
      {sweepHealth && (
        <StaggerItem index={0}>
          <Card
            title="Sweep Health & Treasury Backing"
            subtitle="Server-computed sweep pipeline breakdown and unbacked float exposure vs alert cap"
            headerAction={
              <div className="flex items-center gap-1.5">
                {sweepHealth.staleProcessing.length > 0 && (
                  <Badge variant="warning" dot>
                    {sweepHealth.staleProcessing.length} stale
                  </Badge>
                )}
                {sweepHealth.summary.exhaustedCount > 0 ? (
                  <Badge variant="warning" dot>
                    {sweepHealth.summary.exhaustedCount} exhausted
                  </Badge>
                ) : (
                  <Badge variant="success" dot>
                    Healthy
                  </Badge>
                )}
              </div>
            }
          >
            <div className="space-y-5">
              <SegmentedDistributionBar
                ariaLabel="Deposit sweep status distribution"
                segments={[
                  {
                    key: 'swept',
                    label: 'Swept',
                    value: sweepHealth.summary.sweptUSDC,
                    displayValue: formatUSDC(sweepHealth.summary.sweptUSDC, { decimals: 0 }),
                    tone: 'success',
                  },
                  {
                    key: 'pending',
                    label: 'Pending',
                    value: sweepHealth.summary.pendingUSDC,
                    displayValue: formatUSDC(sweepHealth.summary.pendingUSDC),
                    tone: 'muted',
                  },
                  {
                    key: 'processing',
                    label: 'Processing',
                    value: sweepHealth.summary.processingUSDC,
                    displayValue: formatUSDC(sweepHealth.summary.processingUSDC),
                    tone: 'primary',
                  },
                  {
                    key: 'failed',
                    label: 'Failed',
                    value: sweepHealth.summary.failedUSDC,
                    displayValue: formatUSDC(sweepHealth.summary.failedUSDC),
                    tone: 'destructive',
                  },
                  {
                    key: 'blocked',
                    label: 'Blocked',
                    value: sweepHealth.summary.blockedUSDC,
                    displayValue: formatUSDC(sweepHealth.summary.blockedUSDC),
                    tone: 'warning',
                  },
                ]}
              />

              {sweepHealth.unbackedExposureUSDC !== undefined && (
                <div className="border-t border-border pt-4">
                  <ExposureGauge
                    currentUSDC={sweepHealth.unbackedExposureUSDC}
                    capUSDC={sweepHealth.alertThresholdUSDC ?? 5000}
                  />
                </div>
              )}

              {sweepHealth.accessibility.filter((a) => a.accessMode !== 'SERVER_CUSTODY').length > 0 && (
                <p className="border-t border-border pt-3 text-[11px] text-muted-foreground font-mono">
                  Non-server-custody exposure:{' '}
                  {sweepHealth.accessibility
                    .filter((a) => a.accessMode !== 'SERVER_CUSTODY')
                    .map((a) => `${a.accessMode} ${a.count}× ${formatUSDC(a.amountUSDC)} (${a.chain}/${a.sweepStatus})`)
                    .join(' · ')}
                </p>
              )}
            </div>
          </Card>
        </StaggerItem>
      )}

      {/* Open Operator Alerts (Flat divider rows, mobile-safe — fixes 390px overflow) */}
      {alerts.length > 0 && (
        <StaggerItem index={1}>
          <Card
            noPadding
            className="border-amber-600/35 dark:border-amber-500/30 overflow-hidden"
            title={
              <span className="inline-flex items-center gap-2 text-amber-800 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Open Operator Alerts ({alerts.length})</span>
              </span>
            }
          >
            <div className="divide-y divide-border">
              {alerts.slice(0, 4).map((alert) => (
                <div
                  key={alert.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-foreground break-words">
                        {alert.title}
                      </span>
                      <Badge
                        dot
                        variant={
                          alert.severity === 'CRITICAL'
                            ? 'destructive'
                            : alert.severity === 'HIGH'
                              ? 'warning'
                              : 'silver'
                        }
                      >
                        {alert.severity}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11.5px] text-muted-foreground leading-relaxed break-words">
                      {alert.body}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={resolvingAlertId === alert.id}
                    onClick={() => void handleResolveAlert(alert.id)}
                    className="shrink-0 self-start sm:self-center"
                  >
                    {resolvingAlertId === alert.id ? 'Resolving...' : 'Resolve'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </StaggerItem>
      )}

      {/* Filter & Search Bar */}
      <StaggerItem index={2}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative flex-1 max-w-md min-w-0">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by transaction hash or user..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>

          <div
            role="group"
            aria-label="Filter deposits by chain"
            className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5 self-start sm:self-auto"
          >
            {['ALL', 'Monad', 'Solana', 'Polygon'].map((chain) => (
              <button
                key={chain}
                type="button"
                onClick={() => setChainFilter(chain)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  chainFilter === chain
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {chain}
              </button>
            ))}
          </div>
        </div>
      </StaggerItem>

      {/* Deposits Table */}
      <StaggerItem index={3}>
        {loading && deposits.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : (
          <Card noPadding className="overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState
                icon={Layers}
                title="No deposit transactions found"
                description={
                  hasFilters
                    ? 'No on-chain deposits matched your current search or chain filter.'
                    : 'Confirmed stablecoin inflows across Monad and Solana will appear here.'
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setChainFilter('ALL');
                        setSearchQuery('');
                      }}
                    >
                      Reset filters
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => void refreshDeposits()}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Refresh feed</span>
                    </Button>
                  )
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-[11.5px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">Tx Hash</th>
                      <th className="px-2.5 py-2.5">Chain</th>
                      <th className="px-2.5 py-2.5">Customer</th>
                      <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Amount</th>
                      <th className="px-2 py-2.5 text-center whitespace-nowrap">Confs</th>
                      <th className="px-2 py-2.5 text-center">Credit</th>
                      <th className="px-2.5 py-2.5">Sweep</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((dep) => {
                      const needsAction =
                        ['SWEEP_FAILED', 'SWEEP_BLOCKED'].includes(dep.sweepStatus || '') &&
                        (dep.sweepAttemptCount || 0) >= 4;
                      return (
                        <tr
                          key={dep.id}
                          onClick={() => setSelectedDeposit(dep)}
                          className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors cursor-pointer"
                        >
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-foreground">
                              <span title={dep.txHash}>{truncateHash(dep.txHash, 6, 4)}</span>
                              <button
                                type="button"
                                aria-label="Open transaction in block explorer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const isSolana = dep.chain.toLowerCase().includes('solana');
                                  const url = isSolana
                                    ? `https://explorer.solana.com/tx/${dep.txHash}?cluster=devnet`
                                    : `https://testnet.monadexplorer.com/tx/${dep.txHash}`;
                                  window.open(url, '_blank');
                                }}
                                className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              >
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </button>
                            </div>
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-foreground">{dep.chain}</span>
                              <Badge variant={dep.chain.includes('Monad') ? 'silver' : 'outline'}>
                                {dep.token}
                              </Badge>
                            </div>
                          </td>
                          <td className="px-2.5 py-3 font-medium text-foreground whitespace-nowrap">
                            {dep.userName}
                          </td>
                          <td className="px-2.5 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                            {formatUSDC(dep.amount, { signed: true, suffix: dep.token })}
                          </td>
                          <td className="px-2 py-3 text-center font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span>{dep.confirmations}</span>
                            </span>
                          </td>
                          <td className="px-2 py-3 text-center whitespace-nowrap">
                            <Badge variant="success" dot>
                              CREDITED
                            </Badge>
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-1.5">
                              <Badge
                                dot
                                variant={
                                  dep.sweepStatus === 'SWEPT'
                                    ? 'success'
                                    : dep.sweepStatus === 'SWEEP_PROCESSING'
                                      ? 'silver'
                                      : needsAction
                                        ? 'destructive'
                                        : 'warning'
                                }
                              >
                                {dep.sweepStatus || 'PENDING'}
                              </Badge>
                              {dep.sweepStatus !== 'SWEPT' && (
                                <div className="inline-flex items-center gap-0.5">
                                  {['SWEEP_FAILED', 'SWEEP_BLOCKED'].includes(dep.sweepStatus || '') && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-6 px-1.5 text-[10px]"
                                      disabled={requeueing === dep.txHash || rechecking === dep.txHash}
                                      onClick={() => handleRequeue(dep.txHash)}
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      <span>{requeueing === dep.txHash ? '...' : 'Retry'}</span>
                                    </Button>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="Recheck sweep status"
                                    aria-label="Recheck sweep status"
                                    className="h-6 w-6"
                                    disabled={requeueing === dep.txHash || rechecking === dep.txHash}
                                    onClick={() => handleRecheck(dep.txHash)}
                                  >
                                    <RefreshCw className={`h-3 w-3 ${rechecking === dep.txHash ? 'animate-spin' : ''}`} />
                                  </Button>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            <RelativeTime value={dep.createdAt} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </StaggerItem>

      <DepositDetailModal
        deposit={selectedDeposit}
        onClose={() => setSelectedDeposit(null)}
        onRequeue={handleRequeue}
        onRecheck={handleRecheck}
        isRequeueing={Boolean(selectedDeposit && requeueing === selectedDeposit.txHash)}
        isRechecking={Boolean(selectedDeposit && rechecking === selectedDeposit.txHash)}
      />
    </PageReveal>
  );
}
