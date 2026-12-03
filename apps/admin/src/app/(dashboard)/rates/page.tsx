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
import { TrendingUp, RefreshCw, CheckCircle2, AlertCircle, Zap, RotateCcw } from 'lucide-react';

export default function RatesPage() {
  const [rateState, setRateState] = useState<AdminRateState | null>(null);
  const [overrideValue, setOverrideValue] = useState('1585.50');
  const [spreadMargin, setSpreadMargin] = useState('0.9');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await setRateOverride(val);
      await refreshRates();
      setNotice(`Manual rate override applied and audit-logged: ₦${val.toFixed(2)} / USDC`);
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply rate override');
    } finally {
      setSaving(false);
    }
  };

  const handleClearOverride = async () => {
    setSaving(true);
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
      setSaving(false);
    }
  };

  const handleUpdateSpread = async () => {
    const pct = parseFloat(spreadMargin);
    if (Number.isNaN(pct) || pct < 0 || pct > 15) {
      setError('Spread percentage must be between 0% and 15%.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateRateSpread(pct);
      await refreshRates();
      setNotice(`Spread margin buffer persisted to ${pct}% and audit-logged.`);
      setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update spread buffer');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !rateState) {
    return <div className="p-8 text-center text-xs text-muted-foreground">Loading FX rate engine...</div>;
  }

  const state = rateState!;

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header (Expo.dev style) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[20px] font-bold tracking-tight text-foreground">FX Rate Engine</h1>
            {state.isOverridden && (
              <Badge variant="warning">MANUAL OVERRIDE</Badge>
            )}
          </div>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Live oracle polling, spread margin buffers, and persisted RateFeedLog snapshots.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={state.isStale ? 'destructive' : 'success'} className="px-2.5 py-1">
            {(() => {
              if (!state.lastPolledAt || state.lastPolledAt === 'Never') return 'Not polled';
              const parsed = new Date(state.lastPolledAt);
              return Number.isNaN(parsed.getTime())
                ? `Updated: ${state.lastPolledAt}`
                : `Updated: ${parsed.toLocaleTimeString()}`;
            })()}
          </Badge>
          <Button variant="outline" size="sm" onClick={refreshRates}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400 font-semibold flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Rates Grid */}
      <div className="grid gap-6 md:grid-cols-3">
        <Card title="Active Conversion Rate" subtitle="Customer spend rate used in instant NGN conversion">
          <div className="mt-2 space-y-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <span className="text-[10px] uppercase font-bold text-emerald-400 tracking-wider block">
                {state.isOverridden ? 'Fixed Override Rate' : 'Live Spend Rate'}
              </span>
              <p className="font-mono text-3xl font-bold text-emerald-400 mt-1">
                ₦{state.currentRateNGN.toFixed(2)}
              </p>
              <span className="text-xs font-mono text-muted-foreground">NGN per 1.00 USDC / AUSD</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Spread Buffer:</span>
              <span className="font-mono font-bold text-foreground">{state.spreadMarginPct}%</span>
            </div>
          </div>
        </Card>

        <Card title="Upstream Bid Feed" subtitle={`Latest logged source: ${state.source || 'live-oracle'}`}>
          <div className="mt-2 space-y-3">
            <div className="rounded-xl border border-border/60 bg-muted/40 p-4">
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                Market Bid Baseline
              </span>
              <p className="font-mono text-3xl font-bold text-foreground mt-1">
                ₦{state.binanceP2PRate.toFixed(2)}
              </p>
              <span className="text-xs font-mono text-muted-foreground">
                Blended raw: ₦{state.blendedMarketRate.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Feed Health:</span>
              <span className={`font-mono font-bold ${state.isStale ? 'text-amber-400' : 'text-emerald-400'}`}>
                {state.isStale ? 'STALE' : 'HEALTHY'}
              </span>
            </div>
          </div>
        </Card>

        <Card title="Upstream Ask Feed" subtitle="Liquidity ask benchmark for treasury settlement">
          <div className="mt-2 space-y-3">
            <div className="rounded-xl border border-border/60 bg-muted/40 p-4">
              <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                Market Ask Baseline
              </span>
              <p className="font-mono text-3xl font-bold text-foreground mt-1">
                ₦{state.bybitP2PRate.toFixed(2)}
              </p>
              <span className="text-xs font-mono text-muted-foreground">
                Snapshots logged: {state.history?.length ?? 0}
              </span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Mode:</span>
              <span className="font-mono font-bold text-foreground">
                {state.isOverridden ? 'MANUAL OVERRIDE' : 'AUTO ORACLE'}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Manual Override & Spread Configuration */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Manual Rate Override" subtitle="Force a fixed exchange rate or revert back to live polling">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Exchange Rate (NGN / USDC)</label>
              <Input
                type="number"
                step="0.01"
                mono
                value={overrideValue}
                onChange={(e) => setOverrideValue(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" disabled={saving} onClick={handleApplyOverride} className="font-semibold text-xs gap-2">
                <Zap className="h-4 w-4" />
                <span>{saving ? 'Applying...' : 'Broadcast Rate Override'}</span>
              </Button>
              {state.isOverridden && (
                <Button variant="outline" disabled={saving} onClick={handleClearOverride} className="text-xs gap-1.5">
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Revert to Live Oracle</span>
                </Button>
              )}
            </div>
          </div>
        </Card>

        <Card title="Spread Margin Buffer" subtitle="Persisted algorithmic safety margin over raw FX prices">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Spread Percentage (%)</label>
              <Input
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
              variant="outline"
              disabled={saving}
              onClick={handleUpdateSpread}
              className="text-xs font-semibold"
            >
              {saving ? 'Saving...' : 'Save Spread Buffer'}
            </Button>
          </div>
        </Card>
      </div>

      {/* Recent RateFeedLog History */}
      <Card title="Recent Rate Feed Snapshots" subtitle="Latest persisted oracle readings from RateFeedLog">
        {!state.history || state.history.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">No rate feed logs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="pb-2.5 pt-1">Timestamp</th>
                  <th className="pb-2.5 pt-1">Source</th>
                  <th className="pb-2.5 pt-1 text-right">Bid (NGN)</th>
                  <th className="pb-2.5 pt-1 text-right">Ask (NGN)</th>
                  <th className="pb-2.5 pt-1 text-right">Blended Spend Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {[...state.history].reverse().slice(0, 15).map((row, idx) => (
                  <tr key={idx} className="hover:bg-muted/40 transition-colors">
                    <td className="py-2.5 font-mono text-[11px] text-muted-foreground">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-foreground">{row.source}</td>
                    <td className="py-2.5 text-right font-mono text-muted-foreground">₦{row.bidRate.toFixed(2)}</td>
                    <td className="py-2.5 text-right font-mono text-muted-foreground">₦{row.askRate.toFixed(2)}</td>
                    <td className="py-2.5 text-right font-mono font-bold text-emerald-400">₦{row.blendedRate.toFixed(2)}</td>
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
