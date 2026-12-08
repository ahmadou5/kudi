'use client';

import React, { useState, useEffect } from 'react';
import {
  loadPayoutRails,
  setActivePayoutProvider,
  loadGlobalProviders,
  setActiveGlobalProvider,
  AdminPayoutRail,
  AdminGlobalProvidersState,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sparkline, SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, Skeleton } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem, AnimatedNumber } from '@/components/motion/primitives';
import { formatNGN } from '@/lib/format';
import { CheckCircle2, AlertCircle, Download, ArrowRight, Globe2 } from 'lucide-react';

const RAIL_SPARKLINES: Record<string, number[]> = {
  BACHS: [99.1, 99.3, 99.4, 99.2, 99.6, 99.5, 99.5],
  SQUAD: [98.4, 98.7, 98.5, 98.8, 99.0, 98.8, 98.9],
};

export default function WalletRailsPage() {
  const [rails, setRails] = useState<AdminPayoutRail[]>([]);
  const [activeRailId, setActiveRailId] = useState<string>('');
  const [globalState, setGlobalState] = useState<AdminGlobalProvidersState | null>(null);
  const [switchingGlobal, setSwitchingGlobal] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([loadPayoutRails(), loadGlobalProviders()]).then(([data, globalData]) => {
      setRails(data);
      const active = data.find((r) => r.active);
      if (active) setActiveRailId(active.id);
      setGlobalState(globalData);
      setLoading(false);
    });
  }, []);

  const handleSetGlobalProvider = async (
    currency: 'USD' | 'GBP' | 'EUR',
    providerId: 'bridge' | 'bvnk' | 'clear_junction'
  ) => {
    const key = `${currency}:${providerId}`;
    setSwitchingGlobal(key);
    setError(null);
    setFeedback(null);
    try {
      const updated = await setActiveGlobalProvider(currency, providerId);
      setGlobalState(updated);
      setFeedback(`${currency} virtual account & payout rail switched to ${providerId.replace('_', ' ').toUpperCase()}.`);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to switch ${currency} provider`);
    } finally {
      setSwitchingGlobal(null);
    }
  };

  const handleSetActive = async (id: string) => {
    setSwitching(id);
    setError(null);
    setFeedback(null);
    try {
      await setActivePayoutProvider(id);
      setActiveRailId(id);
      setRails((prev) => prev.map((r) => ({ ...r, active: r.id === id })));
      setFeedback(`Active primary payout rail switched to ${id}.`);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to switch payout rail to ${id}`);
    } finally {
      setSwitching(null);
    }
  };

  const exportCSV = () => {
    window.open('/api/admin/reconciliation/export-csv', '_blank');
  };

  const orderedRails = [...rails].sort((a, b) =>
    a.id === activeRailId ? -1 : b.id === activeRailId ? 1 : 0
  );

  const poolSegments = rails.map((rail, idx) => ({
    key: rail.id,
    label: rail.name,
    value: rail.balanceNGN,
    displayValue: formatNGN(rail.balanceNGN, { compact: true }),
    tone: (idx === 0 ? 'success' : 'muted') as 'success' | 'muted',
  }));

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="Payout Rails & Treasury"
        subtitle="Primary NGN disbursement provider selection and hot automatic failover order."
        actions={
          <Button variant="secondary" size="sm" onClick={exportCSV}>
            <Download className="h-3.5 w-3.5" />
            <span>Export Audit CSV</span>
          </Button>
        }
      />

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-red-700 dark:text-destructive font-medium flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Float Pool Share Overview */}
      {rails.length > 0 && (
        <StaggerItem index={0}>
          <div className="rounded-xl border border-border bg-card px-5 py-4">
            <p className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground mb-2">
              Total NGN Float Pool Distribution
            </p>
            <SegmentedDistributionBar
              segments={poolSegments}
              ariaLabel="Payout rail float pool distribution"
            />
          </div>
        </StaggerItem>
      )}

      {/* Provider Cards Grid (Flat surfaces, 1px dividers — NO nested cards) */}
      <StaggerItem index={1}>
        {loading && rails.length === 0 ? (
          <div className="grid gap-5 md:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <Skeleton className="h-5 w-44" />
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-9 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className={`grid gap-5 ${rails.length <= 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
            {rails.map((rail) => {
              const isPrimary = activeRailId === rail.id;
              const spark = RAIL_SPARKLINES[rail.id] ?? [99.0, 99.1, 99.2, rail.successRate];
              return (
                <Card
                  key={rail.id}
                  className={`flex flex-col justify-between transition-colors ${
                    isPrimary ? 'border-emerald-600/45 dark:border-emerald-500/40' : ''
                  }`}
                >
                  <div>
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 pb-4 border-b border-border">
                      <h2 className="font-mono text-[16px] font-bold text-foreground">
                        {rail.name}
                      </h2>
                      {isPrimary ? (
                        <Badge variant="success" live>
                          ACTIVE PRIMARY
                        </Badge>
                      ) : (
                        <Badge variant="outline">HOT STANDBY</Badge>
                      )}
                    </div>

                    {/* Hero Float Balance */}
                    <div className="py-4 border-b border-border flex items-end justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-[0.08em] text-muted-foreground block">
                          Available Float Pool
                        </span>
                        <AnimatedNumber
                          value={rail.balanceNGN}
                          format={(n) => formatNGN(n)}
                          className="font-mono text-[26px] font-bold text-emerald-700 dark:text-emerald-400 mt-1 block leading-none"
                        />
                      </div>
                      <Sparkline
                        data={spark}
                        tone={rail.successRate >= 99 ? 'success' : 'warning'}
                        width={56}
                        height={22}
                        label={`${rail.name} success rate trend`}
                      />
                    </div>

                    {/* 2-Column Telemetry Strip (1px divider, no nested boxes) */}
                    <div className="grid grid-cols-2 divide-x divide-border border-b border-border py-3.5 text-xs font-mono">
                      <div className="pr-4">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                          Avg Latency
                        </span>
                        <span className="text-[15px] font-bold text-foreground tabular-nums mt-0.5 block">
                          {rail.latencyMs}ms
                        </span>
                      </div>
                      <div className="pl-4">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                          Success Rate
                        </span>
                        <span className="text-[15px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5 block">
                          {rail.successRate}%
                        </span>
                      </div>
                    </div>

                    {/* Supported Rails */}
                    <div className="py-4 text-[11.5px] text-muted-foreground space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                        Supported Rails
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {rail.supportedRails.map((r, i) => (
                          <Badge key={i} variant="secondary">
                            {r}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-border">
                    <Button
                      variant={isPrimary ? 'secondary' : 'primary'}
                      size="sm"
                      disabled={isPrimary || switching !== null}
                      loading={switching === rail.id}
                      onClick={() => handleSetActive(rail.id)}
                      className="w-full"
                    >
                      {isPrimary ? 'Currently Primary Rail' : 'Set as Primary Rail'}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </StaggerItem>

      {/* Failover Architecture Card (Flat horizontal chain, zero nested card bloat) */}
      <StaggerItem index={2}>
        <Card
          title="Dynamic Multi-Provider Failover Architecture"
          subtitle="Automatic failover rules triggered when 5xx errors or latency thresholds exceed limits"
          headerAction={
            <Badge variant="success" live>
              Auto-Failover Armed
            </Badge>
          }
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            {orderedRails.map((rail, idx) => (
              <React.Fragment key={rail.id}>
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border bg-secondary font-mono text-xs font-bold text-foreground">
                    {idx + 1}
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-foreground text-xs block truncate">
                      {rail.name}
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground block">
                      {idx === 0 ? 'Primary Rail (Priority 1)' : `Hot Standby (Priority ${idx + 1})`}
                    </span>
                  </div>
                </div>
                {idx < orderedRails.length - 1 && (
                  <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 hidden sm:block" />
                )}
              </React.Fragment>
            ))}
          </div>
        </Card>
      </StaggerItem>

      {/* Global Fiat BaaS Rails (USD · GBP · EUR) */}
      {globalState && (
        <StaggerItem index={3}>
          <Card
            title="Global Fiat BaaS Rails (USD · GBP · EUR)"
            subtitle="Configure primary virtual account provisioning and outbound payout providers per currency"
            headerAction={
              <Badge variant="outline">
                <Globe2 className="h-3 w-3 mr-1" />
                Bridge · BVNK · Clear Junction
              </Badge>
            }
          >
            <div className="space-y-5">
              {/* Provider Key Health Row */}
              <div className="grid gap-3 md:grid-cols-3">
                {globalState.providers.map((prov) => (
                  <div
                    key={prov.id}
                    className="rounded-xl border border-border bg-muted/20 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-foreground">{prov.name}</span>
                      <Badge variant={prov.configured ? 'success' : 'secondary'}>
                        {prov.configured ? 'API Keys Ready' : 'Not Configured'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {prov.supportedCurrencies.map((c) => {
                        const isPrimary = globalState.activeByCurrency[c] === prov.id;
                        return (
                          <span
                            key={c}
                            className={`px-2 py-0.5 rounded-md font-mono text-[11px] border ${
                              isPrimary
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-bold'
                                : 'border-border bg-background text-muted-foreground'
                            }`}
                          >
                            {c}{isPrimary ? ' · Active' : ''}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Per-Currency Active Provider Switcher */}
              <div className="grid gap-4 md:grid-cols-3 border-t border-border pt-4">
                {(
                  [
                    { currency: 'USD' as const, flag: '🇺🇸', rail: 'ACH & Fedwire' },
                    { currency: 'GBP' as const, flag: '🇬🇧', rail: 'UK Faster Payments (FPS)' },
                    { currency: 'EUR' as const, flag: '🇪🇺', rail: 'SEPA & SEPA Instant' },
                  ]
                ).map(({ currency, flag, rail }) => {
                  const activeProvId = globalState.activeByCurrency[currency];
                  const eligible = globalState.providers.filter((p) =>
                    p.supportedCurrencies.includes(currency)
                  );
                  return (
                    <div key={currency} className="rounded-xl border border-border bg-card p-4 space-y-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base">{flag}</span>
                          <span className="font-bold text-sm text-foreground">{currency} Rail</span>
                        </div>
                        <span className="text-[11px] font-mono text-muted-foreground block mt-0.5">
                          {rail}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2">
                        {eligible.map((p) => {
                          const isSelected = activeProvId === p.id;
                          const isBusy = switchingGlobal === `${currency}:${p.id}`;
                          return (
                            <Button
                              key={p.id}
                              size="sm"
                              variant={isSelected ? 'primary' : 'outline'}
                              disabled={isSelected || Boolean(switchingGlobal)}
                              onClick={() => void handleSetGlobalProvider(currency, p.id)}
                              className="justify-between w-full"
                            >
                              <span>{p.name}</span>
                              <span className="font-mono text-[10px] opacity-80">
                                {isBusy ? 'Switching…' : isSelected ? 'Primary' : 'Set Primary'}
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>
        </StaggerItem>
      )}
    </PageReveal>
  );
}
