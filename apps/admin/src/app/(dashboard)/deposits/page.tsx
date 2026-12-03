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
import {
  Search,
  Layers,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Clock3,
  RotateCcw,
  RefreshCw,
  Info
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
    const [data, alertData, healthData, publicHealthData] = await Promise.all([
      loadDeposits(),
      loadOperatorAlerts(),
      loadSweepHealth(),
      loadPublicSweepHealth()
    ]);
    setDeposits(data);
    setAlerts(alertData);
    setSweepHealth(healthData);
    // Merge public health data (unbacked exposure, alert threshold) into sweepHealth
    if (publicHealthData) {
      setSweepHealth(prev => prev ? { ...prev, ...publicHealthData } : publicHealthData as SweepHealth);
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
    (dep) => ['SWEEP_FAILED', 'SWEEP_BLOCKED'].includes(dep.sweepStatus || '') && (dep.sweepAttemptCount || 0) >= 4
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

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header (Expo.dev style) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[20px] font-bold tracking-tight text-foreground">On-Chain Deposits</h1>
            <Badge variant="outline">Track A · Privy KMS</Badge>
          </div>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Multi-chain custody inflows, ledger credits, and treasury sweep backing status.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="rounded-md border border-border bg-card px-3 py-1.5 text-right">
            <span className="font-mono text-[10px] uppercase text-muted-foreground block">Swept</span>
            <span className="font-mono text-sm font-bold text-emerald-400">
              {sweepHealth ? `$${sweepHealth.summary.sweptUSDC.toFixed(0)}` : (sweepSummary.SWEPT || 0)}
            </span>
          </div>
          <div className="rounded-md border border-border bg-card px-3 py-1.5 text-right">
            <span className="font-mono text-[10px] uppercase text-muted-foreground block">Needs Action</span>
            <span className="font-mono text-sm font-bold text-amber-400">
              {sweepHealth ? sweepHealth.summary.exhaustedCount : exhausted.length}
            </span>
          </div>
        </div>
      </div>

{/* Server-computed sweep health — augments (not replaces) the client-side
          derivation above; the client-side counts keep working if the endpoint fails. */}
      {sweepHealth ? (
        <div className="rounded-xl border border-border/60 bg-card/70 p-4">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-4 w-4 text-sky-300" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-foreground">Sweep Health (server)</div>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                <Badge variant="silver" className="font-mono">
                  pending ${sweepHealth.summary.pendingUSDC.toFixed(2)}
                </Badge>
                <Badge variant="silver" className="font-mono">
                  processing ${sweepHealth.summary.processingUSDC.toFixed(2)}
                </Badge>
                <Badge variant="warning" className="font-mono">
                  failed ${sweepHealth.summary.failedUSDC.toFixed(2)} · blocked ${sweepHealth.summary.blockedUSDC.toFixed(2)}
                </Badge>
                <Badge variant="outline" className="font-mono">
                  float exposure ${sweepHealth.summary.floatExposureUSDC.toFixed(2)}
                </Badge>
                {sweepHealth.staleProcessing.length > 0 && (
                  <Badge variant="warning" className="font-mono">
                    {sweepHealth.staleProcessing.length} stale processing ({'>'}10 min)
                  </Badge>
                )}
                {sweepHealth.summary.exhaustedCount > 0 && (
                  <Badge variant="warning" className="font-mono">
                    {sweepHealth.summary.exhaustedCount} exhausted
                  </Badge>
                )}
              </div>
              {sweepHealth.accessibility.filter((a) => a.accessMode !== 'SERVER_CUSTODY').length > 0 && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Non-server-custody exposure:{' '}
                  {sweepHealth.accessibility
                    .filter((a) => a.accessMode !== 'SERVER_CUSTODY')
                    .map((a) => `${a.accessMode} ${a.count}× $${a.amountUSDC.toFixed(2)} (${a.chain}/${a.sweepStatus})`)
                    .join(' · ')}
                </p>
              )}
              {/* New unbacked exposure metrics from reconciliation */}
              {sweepHealth.unbackedExposureUSDC !== undefined && (
                <div className="mt-3 pt-3 border-t border-border/40">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] mb-1">
                    <span className="text-xs font-semibold text-foreground">Unbacked Exposure</span>
                    <Badge variant={
                      sweepHealth.alertThresholdUSDC && sweepHealth.unbackedExposureUSDC >= sweepHealth.alertThresholdUSDC * 5
                        ? 'destructive'
                        : sweepHealth.alertThresholdUSDC && sweepHealth.unbackedExposureUSDC >= sweepHealth.alertThresholdUSDC
                          ? 'warning'
                          : 'success'
                    } className="font-mono">
                      ${sweepHealth.unbackedExposureUSDC.toFixed(2)} USDC
                    </Badge>
                    {sweepHealth.alertThresholdUSDC && (
                      <Badge variant="silver" className="font-mono">
                        alert at ${sweepHealth.alertThresholdUSDC.toLocaleString()} USDC
                      </Badge>
                    )}
                    {sweepHealth.latestSnapshotUnbackedUSDC !== undefined && (
                      <Badge variant="outline" className="font-mono">
                        last snapshot: ${sweepHealth.latestSnapshotUnbackedUSDC.toFixed(2)}
                      </Badge>
                    )}
                  </div>
                  {sweepHealth.unbackedByStatus && Object.keys(sweepHealth.unbackedByStatus).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-muted-foreground">
                      {Object.entries(sweepHealth.unbackedByStatus).map(([status, amount]) => (
                        <Badge key={status} variant="silver" className="font-mono">
                          {status}: ${amount.toFixed(2)}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {alerts.length > 0 ? (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-300" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-foreground">Open Operator Alerts</div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {alerts.slice(0, 4).map((alert) => (
                  <div key={alert.id} className="rounded-lg border border-border/60 bg-card/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">{alert.title}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge
                          variant={alert.severity === 'HIGH' || alert.severity === 'CRITICAL' ? 'warning' : 'silver'}
                          className="text-[10px]"
                        >
                          {alert.severity}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={resolvingAlertId === alert.id}
                          onClick={() => void handleResolveAlert(alert.id)}
                          className="h-6 px-2 text-[10px]"
                        >
                          {resolvingAlertId === alert.id ? '...' : 'Resolve'}
                        </Button>
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{alert.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-2 max-w-md flex-1">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by transaction hash or user..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-2 text-xs" onClick={() => void refreshDeposits()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <div className="inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5">
            {['ALL', 'Monad', 'Solana', 'Polygon'].map((chain) => (
              <button
                key={chain}
                onClick={() => setChainFilter(chain)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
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
      </div>

      {/* Deposits Table */}
      <Card className="p-0 overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No deposit transactions found"
            description="No on-chain deposits matched your query."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">Tx Hash</th>
                  <th className="px-3 py-2.5">Chain</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
                  <th className="px-3 py-2.5 text-center whitespace-nowrap">Confs</th>
                  <th className="px-3 py-2.5 text-center">Credit</th>
                  <th className="px-3 py-2.5 text-center">Sweep</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((dep) => (
                  <tr
                    key={dep.id}
                    className="hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => setSelectedDeposit(dep)}
                  >
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-foreground">
                        <span>
                          {dep.txHash.length > 16
                            ? `${dep.txHash.slice(0, 8)}...${dep.txHash.slice(-6)}`
                            : dep.txHash}
                        </span>
                        <ExternalLink
                          className="h-3 w-3 text-muted-foreground opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                          onClick={(e) => {
                            e.stopPropagation();
                            const isSolana = dep.chain.toLowerCase().includes('solana');
                            const url = isSolana
                              ? `https://explorer.solana.com/tx/${dep.txHash}?cluster=devnet`
                              : `https://testnet.monadexplorer.com/tx/${dep.txHash}`;
                            window.open(url, '_blank');
                          }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{dep.chain}</span>
                        <Badge variant={dep.chain.includes('Monad') ? 'silver' : 'outline'}>
                          {dep.token}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-foreground">{dep.userName}</td>
                    <td className="px-4 py-3.5 text-right font-mono font-bold text-emerald-400 text-sm">
                      +{dep.amount.toFixed(2)} {dep.token}
                    </td>
                    <td className="px-4 py-3.5 text-center font-mono text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        {dep.confirmations} confs
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <Badge variant="success" className="text-[10px]">
                        CREDITED
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-col items-center gap-1">
                        <Badge
                          variant={
                            dep.sweepStatus === 'SWEPT'
                              ? 'success'
                              : dep.sweepStatus === 'SWEEP_PROCESSING'
                              ? 'silver'
                              : 'warning'
                          }
                          className="text-[10px]"
                        >
                          {dep.sweepStatus || 'UNKNOWN'}
                        </Badge>
                        {['SWEEP_FAILED', 'SWEEP_BLOCKED'].includes(dep.sweepStatus || '') &&
                        (dep.sweepAttemptCount || 0) >= 4 ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 font-medium">
                            <AlertTriangle className="h-3 w-3" /> action
                          </span>
                        ) : dep.nextSweepAttemptAt && dep.sweepStatus !== 'SWEPT' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                            <Clock3 className="h-3 w-3" /> retry {dep.sweepAttemptCount || 0}/4
                          </span>
                        ) : null}
                        {dep.sweepTxHash ? (
                          <span className="max-w-[180px] truncate font-mono text-[10px] text-emerald-300" title={dep.sweepTxHash}>
                            sweep {dep.sweepTxHash.slice(0, 10)}...{dep.sweepTxHash.slice(-6)}
                          </span>
                        ) : null}
                        {dep.sweepError ? (
                          <div className="relative group max-w-[190px]">
                            <button
                              onClick={() => setSelectedDeposit(dep)}
                              className="flex items-center gap-1 text-[10px] text-amber-300/90 hover:text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-0.5 max-w-[190px] truncate transition-colors cursor-pointer"
                            >
                              <Info className="h-3 w-3 shrink-0 text-amber-400" />
                              <span className="truncate">{dep.sweepError}</span>
                            </button>
                            {/* Hover Tooltip Box */}
                            <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 hidden group-hover:block z-40 w-72 p-2.5 rounded-lg border border-amber-500/30 bg-black/95 text-amber-200 font-mono text-[10px] shadow-xl whitespace-pre-wrap break-all pointer-events-none">
                              <span className="font-bold block text-amber-300 text-[11px] mb-1">
                                Complete Sweep Error Trace (Click to open modal):
                              </span>
                              {dep.sweepError}
                            </div>
                          </div>
                        ) : null}
                        {dep.sweepStatus !== 'SWEPT' ? (
                          <div className="flex flex-wrap items-center justify-center gap-1 mt-0.5">
                            {['SWEEP_FAILED', 'SWEEP_BLOCKED'].includes(dep.sweepStatus || '') ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[10px]"
                                disabled={requeueing === dep.txHash || rechecking === dep.txHash}
                                onClick={() => handleRequeue(dep.txHash)}
                              >
                                <RotateCcw className="mr-1 h-3 w-3" />
                                {requeueing === dep.txHash ? 'Retrying' : 'Retry'}
                              </Button>
                            ) : null}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-[10px]"
                              disabled={requeueing === dep.txHash || rechecking === dep.txHash}
                              onClick={() => handleRecheck(dep.txHash)}
                            >
                              <RefreshCw className="mr-1 h-3 w-3" />
                              {rechecking === dep.txHash ? 'Checking' : 'Recheck'}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-[11px] text-muted-foreground">
                      {dep.createdAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Transaction & Sweep Details Modal */}
      <DepositDetailModal
        deposit={selectedDeposit}
        onClose={() => setSelectedDeposit(null)}
        onRequeue={handleRequeue}
        onRecheck={handleRecheck}
        isRequeueing={Boolean(selectedDeposit && requeueing === selectedDeposit.txHash)}
        isRechecking={Boolean(selectedDeposit && rechecking === selectedDeposit.txHash)}
      />
    </div>
  );
}
