'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  loadRateEngineState,
  setRateOverride,
  clearRateOverride,
  updateRateSpread,
  setRateEnginePaused,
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
  MorphActionButton,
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
  PauseCircle,
  PlayCircle,
  AlertTriangle,
} from 'lucide-react';

export default function RatesPage() {
  const [rateState, setRateState] = useState<AdminRateState | null>(null);
  const [overrideValue, setOverrideValue] = useState('');
  const [spreadMargin, setSpreadMargin] = useState('0.9');
  const [loading, setLoading] = useState(true);
  const [savingOverride, setSavingOverride] = useState(false);
  const [savingSpread, setSavingSpread] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);
  const [overrideSuccess, setOverrideSuccess] = useState(false);
  const [spreadSuccess, setSpreadSuccess] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshRates = useCallback(async () => {
    setLoading(true);
    const data = await loadRateEngineState();
    setRateState(data);
    setOverrideValue(data.currentRateNGN > 0 ? data.currentRateNGN.toFixed(2) : '');
    setSpreadMargin(String(data.spreadMarginPct ?? data.spreadPercentage ?? 0.9));
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshRates();
  }, [refreshRates]);

  const handleTogglePause = async () => {
    if (!rateState) return;
    const currentlyPaused = Boolean(rateState.isPaused || rateState.paused);
    const nextPaused = !currentlyPaused;
    setTogglingPause(true);
    setError(null);
    setNotice(null);
    try {
      await setRateEnginePaused(nextPaused);
      await refreshRates();
      setNotice(
        nextPaused
          ? 'FX rate feed PAUSED — automatic oracle polling halted and last rate frozen.'
          : 'FX rate feed RESUMED — live oracle polling active.'
      );
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle rate feed pause state');
    } finally {
      setTogglingPause(false);
    }
  };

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
  const isPaused = Boolean(state.isPaused || state.paused);
  const isUnpolled = !state.lastPolledAt || state.lastPolledAt === 'Never';

  const binanceRate =
    typeof state.binanceP2PRate === 'number' && Number.isFinite(state.binanceP2PRate) && state.binanceP2PRate > 0
      ? state.binanceP2PRate
      : null;
  const bybitRate =
    typeof state.bybitP2PRate === 'number' && Number.isFinite(state.bybitP2PRate) && state.bybitP2PRate > 0
      ? state.bybitP2PRate
      : null;

  const hasBothQuotes = binanceRate !== null && bybitRate !== null;
  const quoteDivergenceNGN = hasBothQuotes ? Math.abs(binanceRate - bybitRate) : null;
  const quoteDivergenceBps =
    hasBothQuotes && Math.min(binanceRate, bybitRate) > 0
      ? Math.round((quoteDivergenceNGN! / Math.min(binanceRate, bybitRate)) * 10000)
      : null;
  const spreadPct = state.spreadMarginPct ?? state.spreadPercentage ?? 0;

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="FX Rate Engine"
        badge={
          <div className="flex items-center gap-1.5">
            {isPaused && (
              <Badge variant="destructive" dot>
                RATE FEED PAUSED
              </Badge>
            )}
            {state.isOverridden && (
              <Badge variant="warning" dot>
                MANUAL OVERRIDE
              </Badge>
            )}
          </div>
        }
        subtitle="Live Binance & Bybit P2P oracle polling, spread margin buffers, pause controls, and RateFeedLog snapshots."
        actions={
          <>
            <Badge
              variant={isPaused ? 'destructive' : isUnpolled ? 'secondary' : state.isStale ? 'destructive' : 'success'}
              live={!isPaused && !isUnpolled && !state.isStale}
              dot={isPaused || isUnpolled || Boolean(state.isStale)}
              className="px-2.5 py-1"
            >
              {isPaused
                ? 'Feed Paused'
                : isUnpolled
                  ? 'Not polled'
                  : `Updated: ${state.lastPolledAt}`}
            </Badge>
            <Button
              variant={isPaused ? 'primary' : 'destructive'}
              size="sm"
              loading={togglingPause}
              onClick={handleTogglePause}
            >
              {isPaused ? (
                <>
                  <PlayCircle className="h-3.5 w-3.5" />
                  <span>Resume Feed</span>
                </>
              ) : (
                <>
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>Pause Feed</span>
                </>
              )}
            </Button>
            <MorphActionButton
              variant="outline"
              label="Refresh"
              successLabel="Synced"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onAction={refreshRates}
            />
          </>
        }
      />

      {isPaused && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-red-700 dark:text-destructive flex flex-wrap items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">FX Rate Feed is PAUSED (SRS FR-4.3)</p>
              <p className="text-muted-foreground">
                Automated market polling is suspended. Customer quotes remain frozen at the last active rate until resumed.
                {state.pausedAt && (
                  <span className="ml-1 font-mono">
                    (Paused <RelativeTime value={state.pausedAt} showAbsolute />)
                  </span>
                )}
              </p>
            </div>
          </div>
          <Button size="sm" variant="primary" loading={togglingPause} onClick={handleTogglePause}>
            <PlayCircle className="h-3.5 w-3.5" />
            <span>Resume Live Polling</span>
          </Button>
        </div>
      )}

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

      {/* Unified 3-Column Rate Strip: Active Spend Rate | Binance P2P Quote | Bybit P2P Quote */}
      <StaggerItem index={0}>
        <section className="rounded-xl border border-border bg-card grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border overflow-hidden">
          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                {state.isOverridden ? 'Fixed Override Rate' : 'Active Spend Rate'}
              </span>
              <Badge
                variant={isPaused ? 'destructive' : state.isOverridden ? 'warning' : 'success'}
                dot
              >
                {isPaused ? 'Paused' : state.isOverridden ? 'Override' : 'Live'}
              </Badge>
            </div>
            <div>
              {state.currentRateNGN > 0 ? (
                <AnimatedNumber
                  value={state.currentRateNGN}
                  format={(n) => formatNGN(n, { decimals: 2 })}
                  className="font-mono text-[28px] font-bold tracking-tight text-emerald-700 dark:text-emerald-400 leading-none block"
                />
              ) : (
                <span className="font-mono text-[28px] font-bold text-muted-foreground leading-none block">
                  —
                </span>
              )}
              <span className="text-[11px] font-mono text-muted-foreground mt-1.5 block tabular-nums">
                Blended raw:{' '}
                {state.blendedMarketRate > 0
                  ? formatNGN(state.blendedMarketRate, { decimals: 2 })
                  : '—'}
              </span>
            </div>
            <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] font-mono">
              <span className="text-muted-foreground">Spread Buffer</span>
              <span className="font-bold text-foreground tabular-nums">{spreadPct}%</span>
            </div>
          </div>

          <div className="p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                Binance P2P Quote
              </span>
              <Badge variant={binanceRate !== null ? (state.isStale ? 'warning' : 'success') : 'secondary'} dot>
                {binanceRate === null ? 'NO QUOTE' : state.isStale ? 'STALE' : 'HEALTHY'}
              </Badge>
            </div>
            <div>
              {binanceRate !== null ? (
                <AnimatedNumber
                  value={binanceRate}
                  format={(n) => formatNGN(n, { decimals: 2 })}
                  className="font-mono text-[28px] font-bold tracking-tight text-foreground leading-none block"
                />
              ) : (
                <span className="font-mono text-[28px] font-bold text-muted-foreground leading-none block">
                  —
                </span>
              )}
              <span className="text-[11px] font-mono text-muted-foreground mt-1.5 block tabular-nums">
                {binanceRate !== null && state.blendedMarketRate > 0
                  ? `vs Blended: ${binanceRate - state.blendedMarketRate >= 0 ? '+' : ''}${formatNGN(
                      binanceRate - state.blendedMarketRate,
                      { decimals: 2 }
                    )}`
                  : 'Awaiting Binance P2P quote'}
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
                Bybit P2P Quote
              </span>
              <Badge variant={bybitRate !== null ? 'outline' : 'secondary'} dot={bybitRate === null}>
                {bybitRate === null ? 'NO QUOTE' : state.isOverridden ? 'MANUAL' : 'LIVE FEED'}
              </Badge>
            </div>
            <div>
              {bybitRate !== null ? (
                <AnimatedNumber
                  value={bybitRate}
                  format={(n) => formatNGN(n, { decimals: 2 })}
                  className="font-mono text-[28px] font-bold tracking-tight text-foreground leading-none block"
                />
              ) : (
                <span className="font-mono text-[28px] font-bold text-muted-foreground leading-none block">
                  —
                </span>
              )}
              <span className="text-[11px] font-mono text-muted-foreground mt-1.5 block tabular-nums">
                {quoteDivergenceBps !== null && quoteDivergenceNGN !== null
                  ? `Binance/Bybit divergence: ${formatNGN(quoteDivergenceNGN, { decimals: 2 })} (${quoteDivergenceBps} bps)`
                  : 'Divergence unavailable'}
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
                        {row.bidRate > 0 ? formatNGN(row.bidRate, { decimals: 2 }) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground tabular-nums whitespace-nowrap">
                        {row.askRate > 0 ? formatNGN(row.askRate, { decimals: 2 }) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                        {row.blendedRate > 0 ? formatNGN(row.blendedRate, { decimals: 2 }) : '—'}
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
