'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  loadReconciliation,
  AdminReconciliationSummary,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { TableSkeleton, Skeleton } from '@/components/ui/skeleton';
import { ChainLogo } from '@/components/ui/ChainTokenLogo';
import { AnimatedNumber, RelativeTime } from '@/components/motion/primitives';
import { formatNGN, formatUSDC } from '@/lib/format';
import { Download, RefreshCw, Scale, CheckCircle2, AlertTriangle } from 'lucide-react';

export function ReconciliationView({
  initialFrom = '',
  initialTo = '',
  showToolbar = true,
}: {
  initialFrom?: string;
  initialTo?: string;
  showToolbar?: boolean;
}) {
  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(initialTo);
  const [data, setData] = useState<AdminReconciliationSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchRecon = useCallback(async (from: string, to: string) => {
    setLoading(true);
    const res = await loadReconciliation({
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });
    setData(res);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchRecon(fromDate, toDate);
  }, [fetchRecon, fromDate, toDate]);

  const exportCsv = () => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    const qs = params.toString();
    window.open(`/api/admin/reconciliation/export-csv${qs ? `?${qs}` : ''}`, '_blank', 'noopener,noreferrer');
  };

  if (loading && !data) {
    return (
      <div className="space-y-5" aria-busy="true">
        <div className="rounded-xl border border-border bg-card grid sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="p-4 space-y-2">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-7 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
        <TableSkeleton rows={4} />
      </div>
    );
  }

  const delta = data?.netDeltaUSDC ?? 0;
  const hasDrift = Math.abs(delta) > 1;
  const unbacked = data?.unbackedExposureUSDC ?? 0;

  return (
    <div className="space-y-5">
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
            {data?.generatedAt && (
              <span>
                Snapshot: <RelativeTime value={data.generatedAt} showAbsolute />
              </span>
            )}
            {data && (
              <Badge
                dot
                variant={hasDrift || unbacked > 0 ? 'warning' : 'success'}
              >
                {data.status || (hasDrift ? 'DRIFT DETECTED' : 'BALANCED')}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border bg-card px-2 h-8 gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-[110px] bg-transparent font-mono text-[11px] text-foreground focus:outline-none"
                aria-label="Reconciliation from date"
              />
              <span className="text-muted-foreground text-[10px]">→</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-[110px] bg-transparent font-mono text-[11px] text-foreground focus:outline-none"
                aria-label="Reconciliation to date"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchRecon(fromDate, toDate)}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button variant="primary" size="sm" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
          </div>
        </div>
      )}

      {!data ? (
        <Card>
          <EmptyState
            icon={Scale}
            title="Reconciliation snapshot unavailable"
            description="Unable to load aggregate crypto deposit and fiat payout totals from the reconciliation API."
            action={
              <Button variant="outline" size="sm" onClick={() => void fetchRecon(fromDate, toDate)}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {/* 4-Column Financial Reconciliation Strip */}
          <section className="rounded-xl border border-border bg-card grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden">
            <div className="p-4 space-y-1">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground block">
                Crypto Deposits Received
              </span>
              <p className="font-mono text-2xl font-bold text-foreground tabular-nums">
                <AnimatedNumber value={data.totalCryptoDepositsUSDC} format={(n) => formatUSDC(n)} />
              </p>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums block">
                Swept: {formatUSDC(data.totalCryptoSweptUSDC)}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground block">
                Fiat &amp; Global Payouts Disbursed
              </span>
              <p className="font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                <AnimatedNumber value={data.totalPayoutsDisbursedUSDC} format={(n) => formatUSDC(n)} />
              </p>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums block">
                NGN: {formatNGN(data.totalNgnPayoutsNGN)}
                {data.totalGlobalPayoutsUSDC > 0
                  ? ` · Global: ${formatUSDC(data.totalGlobalPayoutsUSDC)}`
                  : ''}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">
                  Net Mismatch Delta
                </span>
                {hasDrift ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                )}
              </div>
              <p
                className={`font-mono text-2xl font-bold tabular-nums ${
                  hasDrift
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {formatUSDC(delta, { signed: true })}
              </p>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums block">
                Liabilities: {formatUSDC(data.totalUserLiabilitiesUSDC)}
                {data.totalCryptoWithdrawalsUSDC > 0
                  ? ` · Withdrawals: ${formatUSDC(data.totalCryptoWithdrawalsUSDC)}`
                  : ''}
              </span>
            </div>

            <div className="p-4 space-y-1">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground block">
                Unbacked Exposure
              </span>
              <p
                className={`font-mono text-2xl font-bold tabular-nums ${
                  unbacked > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                <AnimatedNumber value={unbacked} format={(n) => formatUSDC(n)} />
              </p>
              <span className="font-mono text-[11px] text-muted-foreground block">
                Pending / unswept custody inflows
              </span>
            </div>
          </section>

          {/* Breakdown Tables */}
          <div className="grid gap-5 lg:grid-cols-2">
            <Card
              noPadding
              className="overflow-hidden"
              title="Crypto Inflows by Chain"
              subtitle="Deposited, swept, and unswept stablecoin volume per blockchain"
            >
              {data.byChain.length === 0 ? (
                <EmptyState
                  compact
                  icon={Scale}
                  title="No chain inflows in window"
                  hint="Confirmed stablecoin deposits grouped by chain will appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-[12px]">
                    <thead className="border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5">Chain</th>
                        <th className="px-3 py-2.5 text-right">Deposits</th>
                        <th className="px-3 py-2.5 text-right">Received</th>
                        <th className="px-3 py-2.5 text-right">Swept</th>
                        <th className="px-4 py-2.5 text-right">Unswept</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.byChain.map((row) => (
                        <tr key={row.chain} className="hover:bg-muted/30 transition-colors">
                          <td className="px-4 py-2.5 font-bold text-foreground capitalize">
                            <div className="inline-flex items-center gap-2">
                              <ChainLogo chainId={row.chain} name={row.chain} size={18} />
                              <span>{row.chain}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                            {row.depositCount.toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-foreground">
                            {formatUSDC(row.depositedUSDC)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatUSDC(row.sweptUSDC)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                            {formatUSDC(row.unsweptUSDC)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card
              noPadding
              className="overflow-hidden"
              title="Fiat & Global Payouts by Provider"
              subtitle="Settled disbursement totals by payout rail"
            >
              {data.byProvider.length === 0 ? (
                <EmptyState
                  compact
                  icon={Scale}
                  title="No payouts recorded in window"
                  hint="Settled NGN and global payout disbursements by rail will appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-[12px]">
                    <thead className="border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2.5">Provider</th>
                        <th className="px-3 py-2.5 text-right">Count</th>
                        <th className="px-3 py-2.5 text-right">USDC Value</th>
                        <th className="px-4 py-2.5 text-right">Fiat Disbursed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.byProvider.map((row) => (
                        <tr key={`${row.provider}-${row.currency}`} className="hover:bg-muted/30 transition-colors">
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline">{row.provider}</Badge>
                              {row.currency && (
                                <span className="font-mono text-[10.5px] text-muted-foreground">
                                  {row.currency}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                            {row.count.toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-foreground">
                            {formatUSDC(row.amountUSDC)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {row.currency === 'NGN' || !row.currency
                              ? formatNGN(row.amountFiat)
                              : `${row.amountFiat.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${row.currency}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
