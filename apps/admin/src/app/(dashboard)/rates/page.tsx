'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  loadRateEngineState,
  setRateOverride,
  clearRateOverride,
  updateRateSpread,
  AdminRateState,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { RateHistoryChart } from '@/components/ui/charts';
import { PageHeader, ChartSkeleton, TableSkeleton, Skeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  StaggerItem,
  AnimatedNumber,
  RelativeTime,
} from '@/components/motion/primitives';
import { formatNGN } from '@/lib/format';
import {
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Zap,
  RotateCcw,
  Activity,
} from 'lucide-react';

export default function RatesPage() {
  const [rateState, setRateState] = useState<AdminRateState | null>(null);
  const [overrideValue, setOverrideValue] = useState('1585.50');
  const [spreadMargin, setSpreadMargin] = useState('0.9');
  const [loading, setLoading] = useState(true);
  const [savingOverride, setSavingOverride] = useState(false);
  const [savingSpread, setSavingSpread] = useState(false);
  const [overrideSuccess, setOverrideSuccess] = useState(false);
  const [spreadSuccess, setSpreadSuccess] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshRates = useCallback(async () => {
    setLoading(true);
    const data = await loadRateEngineState();
    setRateState(data);
    setOverrideValue(data.currentRateNGN > 0 ? data.currentRateNGN.toFixed(2) : '');
    setSpreadMargin(String(data.spreadMarginPct ?? 0.9));
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshRates();
  }, [refreshRates]);

  const handleApplyOverride = async () => {
    const val = parseFloat(overrideValue);
    if (!val || val <= 0) {
      setError('Enter a valid positive NGN/USDC rate.');
      return;
    }
    setSavingOverride(true);
    setError(null);
    setNotice(null);
    try {
      await setRateOverride(val);
      await refreshRates();
      setOverrideSuccess(true);
      setTimeout(() => setOverrideSuccess(false), 1200);
      setNotice(`Manual rate override applied and audit-logged: ${formatNGN(val, { decimals: 2 })} / USDC`);
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply rate override');
    } finally {
      setSavingOverride(false);
    }
  };

  const handleClearOverride = async () => {
    setSavingOverride(true);
    setError(null);
    setNotice(null);
    try {
      await clearRateOverride();
      await refreshRates();
      setNotice('Manual rate override cleared — live FX oracle polling resumed.');
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear rate override');
    } finally {
      setSavingOverride(false);
    }
  };

  const handleUpdateSpread = async () => {
    const pct = parseFloat(spreadMargin);
    if (Number.isNaN(pct) || pct < 0 || pct > 15) {
      setError('Spread percentage must be between 0% and 15%.');
      return;
    }
    setSavingSpread(true);
    setError(null);
    setNotice(null);
    try {
      await updateRateSpread(pct);
      await refreshRates();
      setSpreadSuccess(true);
      setTimeout(() => setSpreadSuccess(false), 1200);
      setNotice(`Spread margin buffer persisted to ${pct}% and audit-logged.`);
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update spread buffer');
    } finally {
      setSavingSpread(false);
    }
  };

  if (loading && !rateState) {
    return (
      <div className="space-y-6 pb-12" aria-busy="true" aria-label="Loading FX rate engine">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-3.5 w-80 max-w-[70vw]" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-7 w-28 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="p-5 space-y-2.5">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-8 w-36" />
              <Skeleton className="h-3 w-44" />
            </div>
          ))}
        </div>
        <ChartSkeleton height={260} />
        <TableSkeleton rows={5} />
      </div>
    );
  }

  const state = rateState!;
  const isUnpolled = !state.lastPolledAt || state.lastPolledAt === 'Never';
  const bidVal = Math.min(state.binanceP2PRate, state.bybitP2PRate);
  const askVal = Math.max(state.binanceP2PRate, state.bybitP2PRate);
  const spreadBps = bidVal > 0 ? (((askVal - bidVal) / bidVal) * 10000).toFixed(0) : '0';

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="FX Rate Engine"
        badge={
          state.isOverridden ? (
            <Badge variant="warning" dot>
              MANUAL OVERRIDE
            </Badge>
          ) : null
        }
        subtitle="Live oracle polling, spread margin buffers, and persisted RateFeedLog snapshots."
        actions={
          <>
            <Badge
              variant={isUnpolled ? 'secondary' : state.isStale ? 'destructive' : 'success'}
              live={!isUnpolled && !state.isStale}
              dot={isUnpolled || Boolean(state.isStale)}
              className="px-2.5 py-1"
            >
              {isUnpolled ? 'Not polled' : `Updated: ${state.lastPolledAt}`}
            </Badge>
            <Button variant="outline" size="sm" onClick={refreshRates} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </>
        }
      />

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-red-700 dark:text-destructive font-medium flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Unified 3-Column Rate Strip (Flat surface, 1px dividers — no nested cards) */}
      <StaggerItem index={0}>
        <section className="rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border overflow-hidden">
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                {state.isOverridden ? 'Fixed Override Rate' : 'Active Spend Rate'}
              </span>
              <Badge variant={state.isOverridden ? 'warning' : 'success'} dot>
                {state.isOverridden ? 'Override' : 'Live'}
              </Badge>
            </div>
            <div>
              <AnimatedNumber
                value={state.currentRateNGN}
                format={(n) => formatNGN(n, { decimals: 2 })}
                className="font-mono text-[28px] font-bold tracking-tight text-emerald-700 dark:text-emerald-400 leading-none block"
              />
              <span className="text-[11px] font-mono text-muted-foreground mt-1.5 block">
                NGN per 1.00 USDC / AUSD
              </span>
            </div>
            <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] font-mono">
              <span className="text-muted-foreground">Spread Buffer</span>
              <span className="font-bold text-foreground tabular-nums">{state.spreadMarginPct}%</span>
            </div>
          </div>

          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                Upstream Bid Baseline
              </span>
              <Badge variant={state.isStale ? 'warning' : 'success'} dot>
                {state.isStale ? 'STALE' : 'HEALTHY'}
              </Badge>
            </div>
            <div>
              <AnimatedNumber
                value={bidVal}
                format={(n) => formatNGN(n, { decimals: 2 })}
                className="font-mono text-[28px] font-bold tracking-tight text-foreground leading-none block"
              />
              <span className="text-[11px] font-mono text-muted-foreground mt-1.5 block tabular-nums">
                Blended raw: {formatNGN(state.blendedMarketRate, { decimals: 2 })}
              </span>
            </div>
            <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] font-mono">
              <span className="text-muted-foreground">Oracle Source</span>
              <span className="font-bold text-foreground truncate max-w-[140px]">
                {state.source || 'BLENDED_P2P'}
              </span>
            </div>
          </div>

          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                Upstream Ask Baseline
              </span>
              <Badge variant="outline">
                {state.isOverridden ? 'MANUAL' : 'AUTO ORACLE'}
              </Badge>
            </div>
            <div>
              <AnimatedNumber
                value={askVal}
                format={(n) => formatNGN(n, { decimals: 2 })}
                className="font-mono text-[28px] font-bold tracking-tight text-foreground leading-none block"
              />
              <span className="text-[11px] font-mono text-muted-foreground mt-1.5 block tabular-nums">
                Bid/Ask spread: {spreadBps} bps
              </span>
            </div>
            <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] font-mono">
              <span className="text-muted-foreground">Snapshots Logged</span>
              <span className="font-bold text-foreground tabular-nums">
                {state.history?.length ?? 0}
              </span>
            </div>
          </div>
        </section>
      </StaggerItem>

      {/* 24h FX Rate History Chart (Bid / Ask / Blended + Spread Band + Override Marker) */}
      <StaggerItem index={1}>
        <Card
          title="FX Oracle Rate Trajectory"
          subtitle="Bid, ask spread band, and blended customer spend rate from RateFeedLog"
        >
          <RateHistoryChart
            history={state.history ?? []}
            isOverridden={state.isOverridden}
            overrideRate={state.isOverridden ? state.currentRateNGN : undefined}
          />
        </Card>
      </StaggerItem>

      {/* Manual Override & Spread Configuration */}
      <StaggerItem index={2}>
        <div className="grid gap-5 md:grid-cols-2">
          <Card
            title="Manual Rate Override"
            subtitle="Force a fixed exchange rate or revert back to live polling"
          >
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="rates-override-input"
                  className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                >
                  Exchange Rate (NGN / USDC)
                </label>
                <Input
                  id="rates-override-input"
                  type="number"
                  step="0.01"
                  mono
                  value={overrideValue}
                  onChange={(e) => setOverrideValue(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  loading={savingOverride}
                  success={overrideSuccess}
                  successLabel="Broadcasted"
                  onClick={handleApplyOverride}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Broadcast Rate Override</span>
                </Button>
                {state.isOverridden && (
                  <Button
                    variant="outline"
                    disabled={savingOverride}
                    onClick={handleClearOverride}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Revert to Live Oracle</span>
                  </Button>
                )}
              </div>
            </div>
          </Card>

          <Card
            title="Spread Margin Buffer"
            subtitle="Persisted algorithmic safety margin over raw FX prices"
          >
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="rates-spread-input"
                  className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                >
                  Spread Percentage (0–15%)
                </label>
                <Input
                  id="rates-spread-input"
                  type="number"
                  step="0.1"
                  min="0"
                  max="15"
                  mono
                  value={spreadMargin}
                  onChange={(e) => setSpreadMargin(e.target.value)}
                />
              </div>
              <Button
                variant="secondary"
                loading={savingSpread}
                success={spreadSuccess}
                successLabel="Saved"
                onClick={handleUpdateSpread}
              >
                <span>Save Spread Buffer</span>
              </Button>
            </div>
          </Card>
        </div>
      </StaggerItem>

      {/* Recent RateFeedLog History */}
      <StaggerItem index={3}>
        <Card
          noPadding
          className="overflow-hidden"
          title="Recent Rate Feed Snapshots"
          subtitle="Latest persisted oracle readings from RateFeedLog"
        >
          {!state.history || state.history.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No rate feed logs recorded yet"
              description="Persisted Bid, Ask, and Blended Spend Rate snapshots will populate here once the FX oracle polls."
              action={
                <Button variant="outline" size="sm" onClick={refreshRates}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Poll Oracle Now</span>
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5 text-right">Bid (NGN)</th>
                    <th className="px-4 py-2.5 text-right">Ask (NGN)</th>
                    <th className="px-5 py-2.5 text-right">Blended Spend Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {[...state.history].reverse().slice(0, 15).map((row, idx) => (
                    <tr
                      key={idx}
                      className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                    >
                      <td className="px-5 py-3 font-mono text-[11.5px] text-muted-foreground whitespace-nowrap">
                        <RelativeTime value={row.createdAt} showAbsolute />
                      </td>
                      <td className="px-4 py-3 font-mono text-[11.5px] text-foreground whitespace-nowrap">
                        <Badge variant="outline">{row.source}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatNGN(row.bidRate, { decimals: 2 })}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatNGN(row.askRate, { decimals: 2 })}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        {formatNGN(row.blendedRate, { decimals: 2 })}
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
