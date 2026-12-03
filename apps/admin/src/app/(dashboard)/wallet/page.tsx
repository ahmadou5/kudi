'use client';

import React, { useState, useEffect } from 'react';
import { loadPayoutRails, setActivePayoutProvider, AdminPayoutRail } from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sparkline, SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, Skeleton } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem, AnimatedNumber } from '@/components/motion/primitives';
import { formatNGN } from '@/lib/format';
import { CheckCircle2, AlertCircle, Download, ArrowRight } from 'lucide-react';

const RAIL_SPARKLINES: Record<string, number[]> = {
  BACHS: [99.1, 99.3, 99.4, 99.2, 99.6, 99.5, 99.5],
  SQUAD: [98.4, 98.7, 98.5, 98.8, 99.0, 98.8, 98.9],
};

export default function WalletRailsPage() {
  const [rails, setRails] = useState<AdminPayoutRail[]>([]);
  const [activeRailId, setActiveRailId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [switching, setSwitching] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadPayoutRails().then((data) => {
      setRails(data);
      const active = data.find((r) => r.active);
      if (active) setActiveRailId(active.id);
      setLoading(false);
    });
  }, []);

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
    </PageReveal>
  );
}
