'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  loadDeposits,
  loadOperatorAlerts,
  loadSweepHealth,
  loadChainsState,
  loadCustodySummary,
  requeueSweep,
  recheckSweep,
  resolveOperatorAlert,
  normalizeSweepStatus,
  isSweptStatus,
  isSweepRetryableStatus,
  isSweepProcessingStatus,
  AdminChainItem,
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
import { PageReveal, StaggerItem, MorphActionButton, RelativeTime } from '@/components/motion/primitives';
import { formatUSDC, getExplorerTxUrl, truncateHash } from '@/lib/format';
import {
  Search,
  Layers,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  RotateCcw,
  RefreshCw,
  X,
} from 'lucide-react';

function getCreditStatusMeta(status: string): {
  label: string;
  variant: 'success' | 'warning' | 'destructive';
} {
  const upper = (status || '').toUpperCase();
  if (upper === 'CONFIRMED' || upper === 'CREDITED' || upper === 'SUCCESS') {
    return { label: 'CREDITED', variant: 'success' };
  }
  if (upper === 'FAILED' || upper === 'REJECTED') {
    return { label: upper, variant: 'destructive' };
  }
  return { label: upper || 'PENDING', variant: 'warning' };
}

export default function DepositsPage() {
  const [deposits, setDeposits] = useState<AdminDeposit[]>([]);
  const [alerts, setAlerts] = useState<OperatorAlert[]>([]);
  const [sweepHealth, setSweepHealth] = useState<SweepHealth | null>(null);
  const [chains, setChains] = useState<AdminChainItem[]>([]);
  const [custodyTrack, setCustodyTrack] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [chainFilter, setChainFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [requeueing, setRequeueing] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState<string | null>(null);
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [selectedDeposit, setSelectedDeposit] = useState<AdminDeposit | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const showBanner = (tone: 'success' | 'error', message: string) => {
    setActionBanner({ tone, message });
    setTimeout(() => {
      setActionBanner((curr) => (curr?.message === message ? null : curr));
    }, 6000);
  };

  async function refreshDeposits() {
    setLoading(true);
    const [data, alertData, healthData, chainsData, custodyData] = await Promise.all([
      loadDeposits(),
      loadOperatorAlerts(),
      loadSweepHealth(),
      loadChainsState(),
      loadCustodySummary(),
    ]);
    setDeposits(data);
    setAlerts(alertData);
    setSweepHealth(healthData);
    setChains(chainsData.chains);
    if (custodyData?.custodyTrack) {
      setCustodyTrack(custodyData.custodyTrack);
    }
    setLoading(false);
  }

  async function handleResolveAlert(alertId: string) {
    setResolvingAlertId(alertId);
    try {
      await resolveOperatorAlert(alertId);
      setAlerts((prev) => prev.filter((a) => a.id !== alertId));
      showBanner('success', 'Operator alert marked as resolved.');
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'Failed to resolve operator alert.'
      );
    } finally {
      setResolvingAlertId(null);
    }
  }

  async function handleRequeue(signature: string) {
    setRequeueing(signature);
    try {
      await requeueSweep(signature);
      await refreshDeposits();
      showBanner('success', `Sweep requeued for ${truncateHash(signature, 8, 6)}.`);
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'Failed to requeue deposit sweep.'
      );
    } finally {
      setRequeueing(null);
    }
  }

  async function handleRecheck(signature: string) {
    setRechecking(signature);
    try {
      await recheckSweep(signature);
      await refreshDeposits();
      showBanner('success', `Sweep recheck scheduled for ${truncateHash(signature, 8, 6)}.`);
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'Failed to schedule sweep recheck.'
      );
    } finally {
      setRechecking(null);
    }
  }

  useEffect(() => {
    void refreshDeposits();
  }, []);

  const sweepSummary = useMemo(
    () =>
      deposits.reduce(
        (acc, dep) => {
          const status = normalizeSweepStatus(dep.sweepStatus);
          acc[status] = (acc[status] || 0) + 1;
          return acc;
        },
        {} as Record<string, number>
      ),
    [deposits]
  );

  const needsActionDeposits = useMemo(
    () => deposits.filter((dep) => isSweepRetryableStatus(dep.sweepStatus)),
    [deposits]
  );

  // Dynamic chain filter options: ALL + configured chains (incl. Stellar & custom EVMs) + chains present in deposits
  const chainOptions = useMemo(() => {
    const map = new Map<string, string>();
    const addOption = (rawLabel: string) => {
      const clean = rawLabel.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };

    for (const c of chains) {
      addOption(c.shortName || c.name);
    }
    for (const d of deposits) {
      if (d.chain) addOption(d.chain);
    }
    if (map.size === 0) {
      addOption('Monad');
      addOption('Solana');
      addOption('Stellar');
    }
    return ['ALL', ...Array.from(map.values())];
  }, [chains, deposits]);

  const filtered = deposits.filter((dep) => {
    if (chainFilter !== 'ALL') {
      const filterLower = chainFilter.toLowerCase();
      const depChainLower = (dep.chain || '').toLowerCase();
      if (!depChainLower.includes(filterLower) && !filterLower.includes(depChainLower)) {
        return false;
      }
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        (dep.txHash || '').toLowerCase().includes(q) ||
        (dep.userName || '').toLowerCase().includes(q) ||
        (dep.token || '').toLowerCase().includes(q) ||
        (dep.chain || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const hasFilters = chainFilter !== 'ALL' || searchQuery.trim().length > 0;
  const visibleAlerts = showAllAlerts ? alerts : alerts.slice(0, 4);

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="On-Chain Deposits"
        badge={
          <Badge variant="outline">
            {custodyTrack || 'Custody Loading...'}
          </Badge>
        }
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
                {sweepHealth
                  ? Math.max(sweepHealth.summary.exhaustedCount, needsActionDeposits.length)
                  : needsActionDeposits.length}
              </span>
            </div>
            <MorphActionButton
              variant="outline"
              label="Refresh"
              successLabel="Synced"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onAction={refreshDeposits}
            />
          </div>
        }
      />

      {actionBanner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 animate-fade-in ${
            actionBanner.tone === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-destructive/30 bg-destructive/10 text-red-700 dark:text-destructive'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {actionBanner.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span className="break-words">{actionBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded hover:bg-secondary transition-colors cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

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
                {sweepHealth.summary.exhaustedCount > 0 || sweepHealth.summary.failedUSDC > 0 ? (
                  <Badge variant="warning" dot>
                    {Math.max(sweepHealth.summary.exhaustedCount, sweepHealth.exhausted.length)} failed
                  </Badge>
                ) : (
                  <Badge variant="success" dot>
                    {sweepHealth.status || 'Healthy'}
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
                    .map(
                      (a) =>
                        `${a.accessMode} ${a.count}× ${formatUSDC(a.amountUSDC)} (${a.chain}/${normalizeSweepStatus(a.sweepStatus)})`
                    )
                    .join(' · ')}
                </p>
              )}
            </div>
          </Card>
        </StaggerItem>
      )}

      {/* Open Operator Alerts (with Show all toggle) */}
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
            headerAction={
              alerts.length > 4 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAllAlerts((prev) => !prev)}
                >
                  {showAllAlerts ? 'Show fewer' : `Show all (${alerts.length})`}
                </Button>
              ) : null
            }
          >
            <div className="divide-y divide-border">
              {visibleAlerts.map((alert) => (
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
              placeholder="Search by transaction hash, chain, token, or user..."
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
            {chainOptions.map((chain) => (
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
                    : 'Confirmed stablecoin inflows across enabled chains will appear here.'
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
                      const normalizedSweep = normalizeSweepStatus(dep.sweepStatus);
                      const swept = isSweptStatus(dep.sweepStatus);
                      const retryable = isSweepRetryableStatus(dep.sweepStatus);
                      const processing = isSweepProcessingStatus(dep.sweepStatus);
                      const creditMeta = getCreditStatusMeta(dep.status);
                      const explorerUrl = getExplorerTxUrl(dep.chain, dep.txHash, chains);

                      return (
                        <tr
                          key={dep.id}
                          onClick={() => setSelectedDeposit(dep)}
                          className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors cursor-pointer"
                        >
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-foreground">
                              <span title={dep.txHash}>{truncateHash(dep.txHash, 6, 4)}</span>
                              {explorerUrl && (
                                <button
                                  type="button"
                                  aria-label="Open transaction in block explorer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    window.open(explorerUrl, '_blank', 'noopener,noreferrer');
                                  }}
                                  className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                >
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-foreground">{dep.chain}</span>
                              <Badge variant={dep.chain.toLowerCase().includes('monad') ? 'silver' : 'outline'}>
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
                            <Badge variant={creditMeta.variant} dot>
                              {creditMeta.label}
                            </Badge>
                          </td>
                          <td className="px-2.5 py-3 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-1.5">
                              <Badge
                                dot
                                variant={
                                  swept
                                    ? 'success'
                                    : processing
                                      ? 'silver'
                                      : retryable
                                        ? 'destructive'
                                        : 'warning'
                                }
                              >
                                {normalizedSweep}
                              </Badge>
                              {!swept && (
                                <div className="inline-flex items-center gap-0.5">
                                  {retryable && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-6 px-1.5 text-[10px]"
                                      disabled={requeueing === dep.txHash || rechecking === dep.txHash}
                                      onClick={() => void handleRequeue(dep.txHash)}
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
                                    onClick={() => void handleRecheck(dep.txHash)}
                                  >
                                    <RefreshCw
                                      className={`h-3 w-3 ${rechecking === dep.txHash ? 'animate-spin' : ''}`}
                                    />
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
        chains={chains}
        onClose={() => setSelectedDeposit(null)}
        onRequeue={handleRequeue}
        onRecheck={handleRecheck}
        isRequeueing={Boolean(selectedDeposit && requeueing === selectedDeposit.txHash)}
        isRechecking={Boolean(selectedDeposit && rechecking === selectedDeposit.txHash)}
      />
    </PageReveal>
  );
}
