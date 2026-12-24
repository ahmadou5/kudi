'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  loadPayoutRails,
  setActivePayoutProvider,
  loadGlobalProviders,
  setActiveGlobalProvider,
  loadSystemSettings,
  updateFailoverConfig,
  AdminPayoutRail,
  AdminGlobalProvidersState,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, Skeleton } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem, AnimatedNumber, ToggleSwitch } from '@/components/motion/primitives';
import { formatNGN } from '@/lib/format';
import {
  CheckCircle2,
  AlertCircle,
  Download,
  Globe2,
  ArrowUp,
  ArrowDown,
  Save,
  KeyRound,
  Landmark,
  RefreshCw,
} from 'lucide-react';

export default function WalletRailsPage() {
  const [rails, setRails] = useState<AdminPayoutRail[]>([]);
  const [activeRailId, setActiveRailId] = useState<string>('');
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useState<boolean>(true);
  const [failoverOrder, setFailoverOrder] = useState<string[]>([]);
  const [savedFailoverOrder, setSavedFailoverOrder] = useState<string[]>([]);
  const [savingFailover, setSavingFailover] = useState(false);

  const [globalState, setGlobalState] = useState<AdminGlobalProvidersState | null>(null);
  const [switchingGlobal, setSwitchingGlobal] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [railsData, globalData, settingsData] = await Promise.all([
      loadPayoutRails(),
      loadGlobalProviders(),
      loadSystemSettings(),
    ]);
    setRails(railsData);
    const active = railsData.find((r) => r.active);
    if (active) setActiveRailId(active.id);

    setAutoFailoverEnabled(Boolean(settingsData?.autoFailoverEnabled));

    // Build initial failover order from backend settings.failoverOrder (aligned with known rails)
    const railIds = railsData.map((r) => r.id.toUpperCase());
    const fromSettings = (settingsData?.failoverOrder || [])
      .map((id) => id.toUpperCase())
      .filter((id) => railIds.includes(id));
    const mergedOrder = [
      ...fromSettings,
      ...railIds.filter((id) => !fromSettings.includes(id)),
    ];
    // Ensure active primary is first if settings had no saved order
    const finalOrder =
      fromSettings.length > 0
        ? mergedOrder
        : active
          ? [active.id.toUpperCase(), ...mergedOrder.filter((id) => id !== active.id.toUpperCase())]
          : mergedOrder;

    setFailoverOrder(finalOrder);
    setSavedFailoverOrder(finalOrder);
    setGlobalState(globalData);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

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
      setFeedback(
        `${currency} virtual account & payout rail switched to ${providerId.replace('_', ' ').toUpperCase()}.`
      );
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
      setFailoverOrder((prev) => {
        const upper = id.toUpperCase();
        const rest = prev.filter((item) => item !== upper);
        return [upper, ...rest];
      });
      setFeedback(`Active primary payout rail switched to ${id}.`);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to switch payout rail to ${id}`);
    } finally {
      setSwitching(null);
    }
  };

  const moveFailoverIndex = (index: number, delta: -1 | 1) => {
    setFailoverOrder((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleToggleAutoFailover = async (nextEnabled: boolean) => {
    setSavingFailover(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await updateFailoverConfig(nextEnabled, failoverOrder);
      setAutoFailoverEnabled(res.autoFailoverEnabled);
      if (Array.isArray(res.failoverOrder) && res.failoverOrder.length > 0) {
        const normalized = res.failoverOrder.map((r) => r.toUpperCase());
        setFailoverOrder(normalized);
        setSavedFailoverOrder(normalized);
      }
      setFeedback(
        `Automatic failover ${nextEnabled ? 'ENABLED' : 'DISABLED'} and audit-logged.`
      );
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update failover setting');
    } finally {
      setSavingFailover(false);
    }
  };

  const handleSaveFailoverOrder = async () => {
    setSavingFailover(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await updateFailoverConfig(autoFailoverEnabled, failoverOrder);
      const saved =
        Array.isArray(res.failoverOrder) && res.failoverOrder.length > 0
          ? res.failoverOrder.map((r) => r.toUpperCase())
          : failoverOrder;
      setFailoverOrder(saved);
      setSavedFailoverOrder(saved);
      setFeedback(`Failover priority order saved: ${saved.join(' → ')}.`);
      setTimeout(() => setFeedback(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save failover priority order');
    } finally {
      setSavingFailover(false);
    }
  };

  const exportCSV = () => {
    window.open('/api/admin/reconciliation/export-csv', '_blank', 'noopener,noreferrer');
  };

  const orderDirty =
    failoverOrder.length !== savedFailoverOrder.length ||
    failoverOrder.some((id, idx) => savedFailoverOrder[idx] !== id);

  const orderedRails = failoverOrder
    .map((id) => rails.find((r) => r.id.toUpperCase() === id))
    .filter((r): r is AdminPayoutRail => Boolean(r));

  const poolSegments = rails.map((rail, idx) => ({
    key: rail.id,
    label: rail.name,
    value: rail.balanceNGN,
    displayValue: formatNGN(rail.balanceNGN, { compact: true }),
    tone: (idx === 0 ? 'success' : idx === 1 ? 'primary' : 'muted') as 'success' | 'primary' | 'muted',
  }));

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="Payout Rails & Treasury"
        subtitle="Monnify, Squad & Bachs NGN disbursement provider selection, credential health, and failover priority routing."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void fetchAll()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={exportCSV}>
              <Download className="h-3.5 w-3.5" />
              <span>Export Audit CSV</span>
            </Button>
          </>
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

      {/* Provider Cards Grid (Monnify, Squad, Bachs) */}
      <StaggerItem index={1}>
        {loading && rails.length === 0 ? (
          <div className="grid gap-5 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-border bg-card p-5 space-y-4">
                <Skeleton className="h-5 w-44" />
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-9 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : rails.length === 0 ? (
          <Card>
            <EmptyState
              icon={Landmark}
              title="No NGN payout rails loaded"
              description="Unable to load payout rail telemetry from the admin API."
              action={
                <Button variant="outline" size="sm" onClick={() => void fetchAll()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </Button>
              }
            />
          </Card>
        ) : (
          <div className={`grid gap-5 ${rails.length <= 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
            {rails.map((rail) => {
              const isPrimary = activeRailId === rail.id;
              const isConfigured = rail.configured;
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
                      <div className="min-w-0">
                        <h2 className="font-mono text-[16px] font-bold text-foreground truncate">
                          {rail.name}
                        </h2>
                        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                          {isConfigured === true ? (
                            <Badge variant="success" dot>
                              <KeyRound className="h-2.5 w-2.5" />
                              Configured
                            </Badge>
                          ) : isConfigured === false ? (
                            <Badge
                              variant="warning"
                              dot
                              title={
                                rail.missingCredentials?.length
                                  ? `Missing: ${rail.missingCredentials.join(', ')}`
                                  : 'Provider environment credentials are not configured'
                              }
                            >
                              <KeyRound className="h-2.5 w-2.5" />
                              Missing Env Credentials
                            </Badge>
                          ) : (
                            <Badge variant="outline">Credential Status N/A</Badge>
                          )}
                        </div>
                      </div>
                      {isPrimary ? (
                        <Badge variant="success" live>
                          ACTIVE PRIMARY
                        </Badge>
                      ) : (
                        <Badge variant="outline">HOT STANDBY</Badge>
                      )}
                    </div>

                    {/* Hero Float Balance */}
                    <div className="py-4 border-b border-border">
                      <span className="text-[10px] font-mono uppercase tracking-[0.08em] text-muted-foreground block">
                        Available Float Pool
                      </span>
                      <AnimatedNumber
                        value={rail.balanceNGN}
                        format={(n) => formatNGN(n)}
                        className="font-mono text-[26px] font-bold text-emerald-700 dark:text-emerald-400 mt-1 block leading-none"
                      />
                    </div>

                    {/* 2-Column Telemetry Strip */}
                    <div className="grid grid-cols-2 divide-x divide-border border-b border-border py-3.5 text-xs font-mono">
                      <div className="pr-4">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                          Avg Latency
                        </span>
                        <span className="text-[15px] font-bold text-foreground tabular-nums mt-0.5 block">
                          {rail.latencyMs > 0 ? `${rail.latencyMs}ms` : '—'}
                        </span>
                      </div>
                      <div className="pl-4">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                          Success Rate
                        </span>
                        <span className="text-[15px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5 block">
                          {rail.successRate > 0 ? `${rail.successRate}%` : '—'}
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

      {/* Interactive Failover Priority Order Editor (SRS FR-5.9) */}
      {orderedRails.length > 0 && (
        <StaggerItem index={2}>
          <Card
            title="Dynamic Multi-Provider Failover Priority"
            subtitle="Reorder NGN payout providers for automatic failover when 5xx errors or latency thresholds exceed limits"
            headerAction={
              <div className="flex items-center gap-3">
                <Badge
                  variant={autoFailoverEnabled ? 'success' : 'warning'}
                  live={autoFailoverEnabled}
                  dot={!autoFailoverEnabled}
                >
                  {autoFailoverEnabled ? 'Auto-Failover Armed' : 'Auto-Failover Disabled'}
                </Badge>
                <ToggleSwitch
                  checked={autoFailoverEnabled}
                  disabled={savingFailover}
                  onChange={(next) => void handleToggleAutoFailover(next)}
                  label="Toggle automatic failover"
                />
              </div>
            }
          >
            <div className="space-y-4">
              <div className="divide-y divide-border rounded-lg border border-border overflow-hidden">
                {orderedRails.map((rail, idx) => (
                  <div
                    key={rail.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 bg-card hover:bg-muted/25 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-secondary font-mono text-xs font-bold text-foreground">
                        {idx + 1}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-foreground text-xs truncate">
                            {rail.name}
                          </span>
                          <Badge variant="outline">{rail.id}</Badge>
                          {rail.configured === false && (
                            <Badge variant="warning">Missing Env Credentials</Badge>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-muted-foreground block mt-0.5">
                          {idx === 0
                            ? 'Primary Rail (Priority 1)'
                            : `Hot Standby (Priority ${idx + 1})`}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-7 w-7"
                        disabled={idx === 0 || savingFailover}
                        onClick={() => moveFailoverIndex(idx, -1)}
                        title="Move higher priority"
                        aria-label={`Move ${rail.name} up`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-7 w-7"
                        disabled={idx === orderedRails.length - 1 || savingFailover}
                        onClick={() => moveFailoverIndex(idx, 1)}
                        title="Move lower priority"
                        aria-label={`Move ${rail.name} down`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="font-mono text-[11px] text-muted-foreground">
                  Active failover chain: <strong className="text-foreground">{failoverOrder.join(' → ')}</strong>
                </span>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!orderDirty || savingFailover}
                  loading={savingFailover}
                  onClick={() => void handleSaveFailoverOrder()}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Failover Order</span>
                </Button>
              </div>
            </div>
          </Card>
        </StaggerItem>
      )}

      {/* Global Fiat BaaS Rails (USD · GBP · EUR) */}
      {globalState && globalState.providers.length > 0 && (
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
                            {c}
                            {isPrimary ? ' · Active' : ''}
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
