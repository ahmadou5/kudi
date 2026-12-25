'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  loadKycQueue,
  loadIdentityProviderConfig,
  loadSystemSettings,
  submitKycDecision,
  AdminKycQueueItem,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, TableSkeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  StaggerItem,
  DrawerPanel,
  CopyButton,
  MorphActionButton,
  RelativeTime,
} from '@/components/motion/primitives';
import { formatNGN, maskDocumentId } from '@/lib/format';
import {
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
  UserCheck,
  Search,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';

function isActualIdentifier(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') return false;
  const lower = trimmed.toLowerCase();
  if (lower.includes('submitted') || lower.includes('masked') || lower.includes('n/a') || lower.includes('none')) {
    return false;
  }
  return /^[A-Za-z0-9-]{6,}$/.test(trimmed);
}

function getLivenessBadgeMeta(item: AdminKycQueueItem): {
  label: string;
  variant: 'success' | 'warning' | 'destructive' | 'secondary';
  barClass: string;
} {
  const score = item.livenessConfidenceScore;
  if (item.status === 'REJECTED') {
    return { label: 'Rejected', variant: 'destructive', barClass: 'bg-destructive' };
  }
  if (score === null || score <= 0) {
    return { label: 'Not Scored', variant: 'secondary', barClass: 'bg-muted-foreground/40' };
  }
  if (item.status === 'VERIFIED' || score >= 85) {
    return {
      label: item.status === 'VERIFIED' ? 'Verified' : 'High Confidence',
      variant: 'success',
      barClass: 'bg-emerald-500',
    };
  }
  return { label: 'Manual Review', variant: 'warning', barClass: 'bg-amber-500' };
}

export default function KycReviewPage() {
  const [queue, setQueue] = useState<AdminKycQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [approvedId, setApprovedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [identityProvider, setIdentityProvider] = useState<string | null>(null);
  const [identityReady, setIdentityReady] = useState(false);
  const [dailyLimits, setDailyLimits] = useState<{ tier1: number; tier2: number }>({
    tier1: 50000,
    tier2: 5000000,
  });

  // Side-by-side inspection drawer state
  const [selectedItem, setSelectedItem] = useState<AdminKycQueueItem | null>(null);
  const [selectedTier, setSelectedTier] = useState<'TIER_1' | 'TIER_2'>('TIER_2');
  const [rejectReason, setRejectReason] = useState('');

  const refreshQueue = useCallback(async () => {
    setLoading(true);
    const data = await loadKycQueue();
    setQueue(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshQueue();
    Promise.all([loadIdentityProviderConfig(), loadSystemSettings()]).then(([cfg, settings]) => {
      setIdentityProvider(cfg?.provider ?? null);
      setIdentityReady(true);
      if (settings) {
        setDailyLimits({
          tier1: settings.tier1DailyLimitNGN ?? 50000,
          tier2: settings.maxDailySpendLimitNGN ?? 5000000,
        });
      }
    });
  }, [refreshQueue]);

  const handleDecision = useCallback(
    async (
      item: AdminKycQueueItem,
      decision: 'VERIFIED' | 'REJECTED',
      tier: 'TIER_1' | 'TIER_2' = item.requestedTier === 'TIER_2' ? 'TIER_2' : 'TIER_1',
      reason?: string
    ) => {
      setBusyId(item.userId);
      setError(null);
      setFeedback(null);
      try {
        const result = await submitKycDecision(
          item.userId,
          decision,
          decision === 'VERIFIED' ? tier : 'UNVERIFIED',
          reason
        );
        const resolvedTier = (
          decision === 'REJECTED'
            ? 'UNVERIFIED'
            : result.kycTier === 'TIER_2'
              ? 'TIER_2'
              : result.kycTier === 'TIER_1'
                ? 'TIER_1'
                : 'UNVERIFIED'
        ) as AdminKycQueueItem['requestedTier'];

        setQueue((prev) =>
          prev.map((row) =>
            row.userId === item.userId
              ? {
                  ...row,
                  status: result.kycStatus as AdminKycQueueItem['status'],
                  requestedTier: resolvedTier,
                  currentTier: resolvedTier,
                  rejectionReason: decision === 'REJECTED' ? (reason || row.rejectionReason || null) : null,
                }
              : row
          )
        );
        if (decision === 'VERIFIED') {
          setApprovedId(item.userId);
          setTimeout(() => setApprovedId(null), 1200);
        }
        setSelectedItem(null);
        setRejectReason('');
        setFeedback(`KYC for ${item.userName} updated to ${result.kycStatus} (${result.kycTier}). Audit log recorded.`);
        setTimeout(() => setFeedback(null), 5000);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save KYC decision');
      } finally {
        setBusyId(null);
      }
    },
    []
  );

  // Keyboard shortcuts when review drawer is open: A = Approve, R = Reject
  useEffect(() => {
    if (!selectedItem || busyId === selectedItem.userId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        void handleDecision(selectedItem, 'VERIFIED', selectedTier);
      } else if (key === 'r') {
        e.preventDefault();
        void handleDecision(selectedItem, 'REJECTED', selectedTier, rejectReason.trim() || undefined);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem, selectedTier, rejectReason, busyId, handleDecision]);

  const filtered = queue.filter((item) => {
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        item.userName.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.documentType.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const pendingCount = queue.filter((q) => q.status === 'PENDING').length;
  const hasFilters = statusFilter !== 'ALL' || searchQuery.trim().length > 0;

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="KYC Compliance"
        subtitle="BVN & NIN verification queue with persisted tier decisions and SEC/CBN audit logging."
        actions={
          <>
            <Badge
              dot
              live={Boolean(identityProvider)}
              variant={identityProvider ? 'success' : identityReady ? 'warning' : 'secondary'}
              className="px-2.5 py-1"
            >
              {identityReady
                ? identityProvider
                  ? `Provider: ${identityProvider}`
                  : 'No provider configured'
                : 'Loading provider...'}
            </Badge>
            <MorphActionButton
              variant="outline"
              label="Refresh"
              successLabel="Synced"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onAction={refreshQueue}
            />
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

      {/* Search & Status Filters */}
      <StaggerItem index={0}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative flex-1 max-w-md min-w-0">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search applicant name, email, or document..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>
          <div
            role="group"
            aria-label="Filter KYC queue by status"
            className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5 self-start sm:self-auto"
          >
            {(['ALL', 'PENDING', 'VERIFIED', 'REJECTED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  statusFilter === st
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {st}
                {st === 'PENDING' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </button>
            ))}
          </div>
        </div>
      </StaggerItem>

      {/* Queue Table */}
      <StaggerItem index={1}>
        {loading && queue.length === 0 ? (
          <TableSkeleton rows={4} />
        ) : (
          <Card noPadding className="overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState
                icon={UserCheck}
                title="KYC Review Queue is Clear"
                description={
                  hasFilters
                    ? 'No customer verification requests matched your current filter.'
                    : 'All pending BVN/NIN verification submissions have been reviewed.'
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setSearchQuery('');
                      }}
                    >
                      Reset filters
                    </Button>
                  ) : null
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Applicant Profile</th>
                      <th className="px-3 py-2.5">Submitted Documents</th>
                      <th className="px-3 py-2.5 text-center">Tier</th>
                      <th className="px-3 py-2.5 text-center">Liveness</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-right">Updated</th>
                      <th className="px-4 py-2.5 text-right">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((item) => (
                      <tr
                        key={item.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <Link
                            href={`/users/${item.userId}`}
                            className="font-bold text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap"
                          >
                            {item.userName}
                          </Link>
                          <div className="font-mono text-[10.5px] text-muted-foreground truncate max-w-[190px]">
                            {item.userEmail || item.userId}
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="font-medium text-foreground">{item.documentType}</div>
                          <div className="font-mono text-[10.5px] text-muted-foreground mt-0.5 tabular-nums">
                            {isActualIdentifier(item.bvn) || isActualIdentifier(item.nin) ? (
                              <>
                                BVN: {isActualIdentifier(item.bvn) ? maskDocumentId(item.bvn) : item.bvn || '—'} · NIN:{' '}
                                {isActualIdentifier(item.nin) ? maskDocumentId(item.nin) : item.nin || '—'}
                              </>
                            ) : (
                              <>
                                Method: {item.kycMethod || item.documentType}
                                {item.kycProvider ? ` · ${item.kycProvider}` : ''}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-center whitespace-nowrap">
                          <Badge variant="outline">{item.currentTier || item.requestedTier}</Badge>
                        </td>
                        <td className="px-3 py-3.5 text-center font-mono whitespace-nowrap tabular-nums">
                          {item.livenessConfidenceScore !== null && item.livenessConfidenceScore > 0 ? (
                            <>
                              <span
                                className={`font-bold ${
                                  item.status === 'REJECTED'
                                    ? 'text-red-700 dark:text-destructive'
                                    : item.livenessConfidenceScore >= 85
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {item.livenessConfidenceScore}%
                              </span>
                              <span className="text-[10px] text-muted-foreground block">Biometric</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-center whitespace-nowrap">
                          <Badge
                            dot
                            variant={
                              item.status === 'VERIFIED'
                                ? 'success'
                                : item.status === 'PENDING'
                                  ? 'warning'
                                  : 'destructive'
                            }
                          >
                            {item.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <RelativeTime value={item.submittedAt} showAbsolute />
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedItem(item);
                                setSelectedTier(item.requestedTier === 'TIER_2' ? 'TIER_2' : 'TIER_1');
                                setRejectReason(item.rejectionReason || '');
                              }}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Review</span>
                            </Button>
                            {item.status === 'PENDING' && (
                              <Button
                                size="sm"
                                variant="success"
                                loading={busyId === item.userId}
                                success={approvedId === item.userId}
                                successLabel="Approved"
                                onClick={() =>
                                  void handleDecision(
                                    item,
                                    'VERIFIED',
                                    item.requestedTier === 'TIER_2' ? 'TIER_2' : 'TIER_1'
                                  )
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Approve</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </StaggerItem>

      {/* Side-by-Side KYC Compliance Review Drawer with A / R Shortcuts */}
      <DrawerPanel
        isOpen={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        widthClass="max-w-[600px]"
        title="KYC Compliance Review"
        subtitle={selectedItem ? `${selectedItem.userName} · ${selectedItem.userEmail}` : undefined}
        headerBadge={
          selectedItem ? (
            <Badge
              dot
              variant={
                selectedItem.status === 'VERIFIED'
                  ? 'success'
                  : selectedItem.status === 'PENDING'
                    ? 'warning'
                    : 'destructive'
              }
            >
              {selectedItem.status}
            </Badge>
          ) : null
        }
        footer={
          selectedItem ? (
            <>
              <Link
                href={`/users/${selectedItem.userId}`}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground font-medium transition-colors"
              >
                <span>Open Full Profile</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  loading={busyId === selectedItem.userId}
                  onClick={() =>
                    void handleDecision(
                      selectedItem,
                      'REJECTED',
                      selectedTier,
                      rejectReason.trim() || undefined
                    )
                  }
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Reject</span>
                  <kbd className="ml-0.5 rounded border border-destructive/30 px-1 text-[9.5px] opacity-75">R</kbd>
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busyId === selectedItem.userId}
                  onClick={() => void handleDecision(selectedItem, 'VERIFIED', selectedTier)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Approve {selectedTier}</span>
                  <kbd className="ml-0.5 rounded border border-primary-foreground/30 px-1 text-[9.5px] opacity-75">A</kbd>
                </Button>
              </div>
            </>
          ) : null
        }
      >
        {selectedItem && (() => {
          const livenessMeta = getLivenessBadgeMeta(selectedItem);
          const score = selectedItem.livenessConfidenceScore;
          const hasRealBvn = isActualIdentifier(selectedItem.bvn);
          const hasRealNin = isActualIdentifier(selectedItem.nin);

          return (
          <div className="grid gap-6 sm:grid-cols-2 text-xs">
            {/* Left Column: Applicant Verification Evidence */}
            <div className="space-y-4">
              <div className="border-b border-border pb-3">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                  Biometric Liveness Confidence
                </span>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span
                    className={`font-mono text-2xl font-bold tabular-nums ${
                      selectedItem.status === 'REJECTED'
                        ? 'text-red-700 dark:text-destructive'
                        : score !== null && score >= 85
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-foreground'
                    }`}
                  >
                    {score !== null && score > 0 ? `${score}%` : '—'}
                  </span>
                  <Badge variant={livenessMeta.variant} dot>
                    {livenessMeta.label}
                  </Badge>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full ${livenessMeta.barClass}`}
                    style={{ width: `${Math.min(100, Math.max(0, score ?? 0))}%` }}
                  />
                </div>
              </div>

              <div className="divide-y divide-border">
                <div className="py-2.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                    Verification Method &amp; Provider
                  </span>
                  <span className="font-bold text-foreground mt-0.5 block">
                    {selectedItem.kycMethod || selectedItem.documentType}
                  </span>
                  {(selectedItem.kycProvider || identityProvider) && (
                    <span className="font-mono text-[10.5px] text-muted-foreground block mt-0.5">
                      Provider: {selectedItem.kycProvider || identityProvider}
                    </span>
                  )}
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                      BVN
                    </span>
                    <span className="font-mono font-bold text-foreground tabular-nums">
                      {hasRealBvn ? maskDocumentId(selectedItem.bvn) : selectedItem.bvn || 'Not provided'}
                    </span>
                  </div>
                  {hasRealBvn && <CopyButton value={selectedItem.bvn} label="Copy BVN" />}
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                      NIN
                    </span>
                    <span className="font-mono font-bold text-foreground tabular-nums">
                      {hasRealNin ? maskDocumentId(selectedItem.nin) : selectedItem.nin || 'Not provided'}
                    </span>
                  </div>
                  {hasRealNin && <CopyButton value={selectedItem.nin} label="Copy NIN" />}
                </div>
                {selectedItem.rejectionReason && (
                  <div className="py-2.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-red-700 dark:text-destructive block">
                      Previous Rejection Reason
                    </span>
                    <span className="text-foreground mt-0.5 block leading-relaxed">
                      {selectedItem.rejectionReason}
                    </span>
                  </div>
                )}
                <div className="py-2.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                    Submitted At
                  </span>
                  <RelativeTime value={selectedItem.submittedAt} showAbsolute className="text-foreground mt-0.5 block" />
                </div>
              </div>
            </div>

            {/* Right Column: Compliance Decision Controls */}
            <div className="space-y-4 sm:border-l sm:border-border sm:pl-5">
              <div className="space-y-2">
                <span className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground block">
                  Assign KYC Tier on Approval
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(['TIER_1', 'TIER_2'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSelectedTier(t)}
                      className={`rounded-lg border px-3 py-2.5 text-xs font-mono font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selectedTier === t
                          ? 'border-emerald-600/50 bg-emerald-500/12 text-emerald-800 dark:border-emerald-500/60 dark:text-emerald-400'
                          : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span className="block">{t}</span>
                      <span className="text-[10px] font-normal opacity-80 block mt-0.5">
                        {formatNGN(t === 'TIER_2' ? dailyLimits.tier2 : dailyLimits.tier1, { compact: true })}/day
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="kyc-reject-reason"
                  className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground block"
                >
                  Rejection Reason (optional)
                </label>
                <textarea
                  id="kyc-reject-reason"
                  rows={4}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g., Document mismatch or blurry selfie — please resubmit."
                  className="w-full rounded-lg border border-input bg-background p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="rounded-lg border border-border bg-muted/30 p-3 text-[11px] text-muted-foreground flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Shortcuts: press <strong className="text-foreground">A</strong> to approve{' '}
                  {selectedTier}, <strong className="text-foreground">R</strong> to reject, or{' '}
                  <strong className="text-foreground">Esc</strong> to close.
                </span>
              </div>
            </div>
          </div>
          );
        })()}
      </DrawerPanel>
    </PageReveal>
  );
}
