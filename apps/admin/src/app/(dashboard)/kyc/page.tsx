'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  loadKycQueue,
  loadIdentityProviderConfig,
  submitKycDecision,
  AdminKycQueueItem,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
  UserCheck,
  Search,
  RefreshCw,
  X,
  ExternalLink,
} from 'lucide-react';

export default function KycReviewPage() {
  const [queue, setQueue] = useState<AdminKycQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [identityProvider, setIdentityProvider] = useState<string | null>(null);
  const [identityReady, setIdentityReady] = useState(false);

  // Inspection / decision modal state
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
    loadIdentityProviderConfig().then((cfg) => {
      setIdentityProvider(cfg?.provider ?? null);
      setIdentityReady(true);
    });
  }, [refreshQueue]);

  const handleDecision = async (
    item: AdminKycQueueItem,
    decision: 'VERIFIED' | 'REJECTED',
    tier: 'TIER_1' | 'TIER_2' = item.requestedTier,
    reason?: string
  ) => {
    setBusyId(item.userId);
    setError(null);
    setFeedback(null);
    try {
      const result = await submitKycDecision(item.userId, decision, decision === 'VERIFIED' ? tier : 'UNVERIFIED', reason);
      setQueue((prev) =>
        prev.map((row) =>
          row.userId === item.userId
            ? {
                ...row,
                status: result.kycStatus as AdminKycQueueItem['status'],
                requestedTier: (result.kycTier === 'TIER_2' ? 'TIER_2' : 'TIER_1') as 'TIER_1' | 'TIER_2',
              }
            : row
        )
      );
      setSelectedItem(null);
      setRejectReason('');
      setFeedback(`KYC for ${item.userName} updated to ${result.kycStatus} (${result.kycTier}). Audit log recorded.`);
      setTimeout(() => setFeedback(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save KYC decision');
    } finally {
      setBusyId(null);
    }
  };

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

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header (Expo.dev style) */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-tight text-foreground">KYC Compliance</h1>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            BVN & NIN verification queue with persisted tier decisions and SEC/CBN audit logging.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant={identityProvider ? 'success' : identityReady ? 'warning' : 'secondary'}
            className="px-2.5 py-1"
          >
            {identityReady
              ? identityProvider
                ? `Provider: ${identityProvider}`
                : 'No provider configured'
              : 'Loading provider...'}
          </Badge>
          <Button variant="outline" size="sm" onClick={refreshQueue}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400 font-semibold flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search applicant name, email, or document..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5">
          {(['ALL', 'PENDING', 'VERIFIED', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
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

      {/* Queue Table */}
      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-muted-foreground">Loading KYC compliance queue...</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={UserCheck}
            title="KYC Review Queue is Clear"
            description="No customer verification requests matched your current filter."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/70 bg-muted/40 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Applicant Profile</th>
                  <th className="px-4 py-3">Submitted Documents</th>
                  <th className="px-4 py-3 text-center">Tier</th>
                  <th className="px-4 py-3 text-center">Liveness Score</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Updated At</th>
                  <th className="px-4 py-3 text-right">Compliance Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-muted/40 transition-colors">
                    <td className="px-4 py-4">
                      <Link href={`/users/${item.userId}`} className="font-semibold text-foreground hover:underline">
                        {item.userName}
                      </Link>
                      <div className="font-mono text-[10px] text-muted-foreground">{item.userEmail || item.userId}</div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="font-medium text-foreground">{item.documentType}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        BVN: {item.bvn} · NIN: {item.nin}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-bold text-foreground">
                        {item.requestedTier}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-center font-mono">
                      <span className="text-emerald-400 font-bold">{item.livenessConfidenceScore}%</span>
                      <span className="text-[10px] text-muted-foreground block">Biometric Match</span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <Badge
                        variant={
                          item.status === 'VERIFIED'
                            ? 'success'
                            : item.status === 'PENDING'
                            ? 'warning'
                            : 'destructive'
                        }
                        className="text-[10px]"
                      >
                        {item.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-[11px] text-muted-foreground">
                      {new Date(item.submittedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedItem(item);
                            setSelectedTier(item.requestedTier);
                            setRejectReason('');
                          }}
                          className="h-8 px-2.5 text-xs gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Review</span>
                        </Button>
                        {item.status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={busyId === item.userId}
                            onClick={() => void handleDecision(item, 'VERIFIED', item.requestedTier)}
                            className="h-8 px-2.5 text-xs font-semibold gap-1"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{busyId === item.userId ? '...' : 'Approve'}</span>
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

      {/* KYC Inspection & Decision Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md animate-fade-in">
          <div className="fixed inset-0" onClick={() => setSelectedItem(null)} />
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-border/80 bg-card p-6 shadow-glow z-10 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border/70">
              <div>
                <h3 className="font-display text-xl font-bold text-foreground">KYC Compliance Review</h3>
                <p className="text-xs text-muted-foreground">{selectedItem.userName} · {selectedItem.userEmail}</p>
              </div>
              <button
                onClick={() => setSelectedItem(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">Document Method</span>
                <span className="font-semibold text-foreground mt-1 block">{selectedItem.documentType}</span>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">Current Status</span>
                <Badge
                  variant={
                    selectedItem.status === 'VERIFIED'
                      ? 'success'
                      : selectedItem.status === 'PENDING'
                      ? 'warning'
                      : 'destructive'
                  }
                  className="mt-1 text-[10px]"
                >
                  {selectedItem.status}
                </Badge>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Assign KYC Tier on Approval</label>
              <div className="flex gap-2">
                {(['TIER_1', 'TIER_2'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTier(t)}
                    className={`flex-1 rounded-xl border px-3 py-2 text-xs font-mono font-semibold transition-all cursor-pointer ${
                      selectedTier === t
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-border/70 bg-muted/30 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Rejection Reason (optional, sent to user)</label>
              <textarea
                rows={2}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g., Document mismatch or blurry selfie — please resubmit."
                className="w-full rounded-xl border border-border/80 bg-background/80 p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-silver-400"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border/60">
              <Link
                href={`/users/${selectedItem.userId}`}
                className="inline-flex items-center gap-1 text-xs text-silver-300 hover:text-foreground font-medium"
              >
                <span>Open Full Profile</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busyId === selectedItem.userId}
                  onClick={() => void handleDecision(selectedItem, 'REJECTED', selectedTier, rejectReason.trim() || undefined)}
                  className="text-xs gap-1"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Reject</span>
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busyId === selectedItem.userId}
                  onClick={() => void handleDecision(selectedItem, 'VERIFIED', selectedTier)}
                  className="text-xs gap-1 font-semibold"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Approve {selectedTier}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
