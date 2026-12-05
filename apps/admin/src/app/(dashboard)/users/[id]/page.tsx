'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  getUserDetail,
  updateUserRole,
  updateUserStatus,
  submitKycDecision,
  AdminUser,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BlobatarAvatar } from '@/components/ui/BlobatarAvatar';
import { EmptyState } from '@/components/ui/empty-state';
import { Sparkline } from '@/components/ui/charts';
import { Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  StaggerItem,
  CopyButton,
  RelativeTime,
  ModalDialog,
} from '@/components/motion/primitives';
import { formatNGN, formatUSDC, formatShortDate, truncateHash, truncateReference } from '@/lib/format';
import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  RefreshCw,
  Wallet,
  Landmark,
  Receipt,
  ArrowUpRight,
} from 'lucide-react';

export default function UserDetailPage() {
  const params = useParams();
  const userId = params?.id as string;
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activityTab, setActivityTab] = useState<'spends' | 'withdrawals' | 'deposits' | 'ledger'>('spends');
  const [confirmFreezeOpen, setConfirmFreezeOpen] = useState(false);

  const refreshUser = useCallback(async () => {
    setLoading(true);
    const data = await getUserDetail(userId);
    setUser(data);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const handleUpdateKyc = async (newStatus: 'VERIFIED' | 'REJECTED', newTier: 'TIER_1' | 'TIER_2') => {
    if (!user) return;
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await submitKycDecision(user.id, newStatus, newTier);
      setUser({
        ...user,
        kycStatus: res.kycStatus as AdminUser['kycStatus'],
        kycTier: res.kycTier as AdminUser['kycTier'],
      });
      setActionNotice(`Updated ${user.fullName} to ${res.kycTier} (${res.kycStatus}) and logged to audit trail.`);
      setTimeout(() => setActionNotice(null), 4000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update KYC');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRole = async (newRole: string) => {
    if (!user) return;
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    const ok = await updateUserRole(user.id, newRole);
    if (ok) {
      setUser({ ...user, role: newRole });
      setActionNotice(`Updated ${user.fullName} role to ${newRole}.`);
      setTimeout(() => setActionNotice(null), 4000);
    } else {
      setActionError(`Failed to update role to ${newRole}.`);
    }
    setBusy(false);
  };

  const handleToggleFreeze = async () => {
    if (!user) return;
    const nextStatus = user.status === 'FROZEN' ? 'ACTIVE' : 'FROZEN';
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await updateUserStatus(user.id, nextStatus);
      setUser({ ...user, status: res.status });
      setConfirmFreezeOpen(false);
      setActionNotice(`Account status changed to ${res.status} and recorded in audit log.`);
      setTimeout(() => setActionNotice(null), 4000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setBusy(false);
    }
  };

  if (loading || !user) {
    return (
      <div className="space-y-6 pb-12" aria-busy="true" aria-label="Loading customer profile">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
        <div className="rounded-xl border border-border bg-card p-6 flex items-center gap-4">
          <Skeleton className="h-14 w-14 rounded-xl shrink-0" />
          <div className="space-y-2 flex-1">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-3.5 w-72 max-w-[70vw]" />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="p-4 space-y-2">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-7 w-36" />
              <Skeleton className="h-3 w-28" />
            </div>
          ))}
        </div>
        <TableSkeleton rows={4} />
      </div>
    );
  }

  const liveRate = user.liveRateNGN && user.liveRateNGN > 0 ? user.liveRateNGN : 1585.5;
  const isFrozen = user.status === 'FROZEN' || user.status === 'SUSPENDED';

  // Derive float balance mini-trend from ledger history or balance fallback
  const floatTrend =
    user.recentLedger && user.recentLedger.length >= 2
      ? [...user.recentLedger].reverse().map((l) => l.resultingBalanceUSDC)
      : [
          Math.max(0, user.balanceUSDC * 0.65),
          Math.max(0, user.balanceUSDC * 0.85),
          Math.max(0, user.balanceUSDC * 0.72),
          Math.max(0, user.balanceUSDC * 1.1),
          user.balanceUSDC,
        ];

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      {/* Top Nav Row */}
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/users"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground font-bold transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Users Directory</span>
        </Link>
        <Button variant="outline" size="sm" onClick={refreshUser} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {actionNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-red-700 dark:text-destructive font-medium flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Profile Header Card — shrink-0 avatar, separated danger action */}
      <StaggerItem index={0}>
        <Card className="p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
            <div className="flex items-start sm:items-center gap-4 min-w-0">
              <BlobatarAvatar
                avatarUrl={user.avatarUrl}
                seed={user.id || user.email || user.fullName}
                size={56}
                alt={user.fullName}
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-mono text-[20px] font-bold text-foreground tracking-tight">
                    {user.fullName}
                  </h1>
                  {user.username && (
                    <span className="font-mono text-xs text-muted-foreground">
                      @{user.username}
                    </span>
                  )}
                  <Badge variant={user.role === 'ADMIN' ? 'warning' : 'silver'}>
                    {user.role || 'USER'}
                  </Badge>
                  <Badge dot variant={isFrozen ? 'destructive' : 'success'}>
                    {user.status || 'ACTIVE'}
                  </Badge>
                  <Badge dot variant={user.kycStatus === 'VERIFIED' ? 'success' : 'warning'}>
                    {user.kycStatus}
                  </Badge>
                  <Badge variant="outline">{user.kycTier}</Badge>
                </div>
                <p className="font-mono text-[11.5px] text-muted-foreground mt-1.5 break-words">
                  {user.email} · {user.phoneNumber || 'No phone'} · Joined{' '}
                  {formatShortDate(user.createdAt)}
                </p>
              </div>
            </div>

            {/* Action Cluster: Tier & Role separated from Destructive Freeze */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                variant={user.kycTier === 'TIER_2' ? 'secondary' : 'outline'}
                size="sm"
                disabled={busy || user.kycTier === 'TIER_2'}
                onClick={() => handleUpdateKyc('VERIFIED', 'TIER_2')}
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{user.kycTier === 'TIER_2' ? 'Tier 2 Active' : 'Set Tier 2'}</span>
              </Button>
              <Button
                variant={user.kycTier === 'TIER_1' ? 'secondary' : 'outline'}
                size="sm"
                disabled={busy || user.kycTier === 'TIER_1'}
                onClick={() => handleUpdateKyc('VERIFIED', 'TIER_1')}
              >
                <span>{user.kycTier === 'TIER_1' ? 'Tier 1 Active' : 'Set Tier 1'}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => handleUpdateRole(user.role === 'ADMIN' ? 'USER' : 'ADMIN')}
              >
                {user.role === 'ADMIN' ? (
                  <>
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Demote</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Make Admin</span>
                  </>
                )}
              </Button>

              <div className="h-5 w-px bg-border mx-1 hidden sm:block" />

              <Button
                variant={isFrozen ? 'primary' : 'destructive'}
                size="sm"
                disabled={busy}
                onClick={() => setConfirmFreezeOpen(true)}
              >
                {isFrozen ? (
                  <>
                    <Unlock className="h-3.5 w-3.5" />
                    <span>Unfreeze</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>Freeze Account</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </Card>
      </StaggerItem>

      {/* 3-Column Financial Strip with Float Balance Mini-Trend */}
      <StaggerItem index={1}>
        <section className="rounded-xl border border-border bg-card grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden">
          <div className="p-4 flex flex-col justify-between gap-2">
            <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground block">
              Current Spendable Float
            </span>
            <div className="flex items-end justify-between gap-2">
              <p className="font-mono text-[22px] font-bold text-foreground leading-none tabular-nums">
                {formatUSDC(user.balanceUSDC)} USDC
              </p>
              <Sparkline
                data={floatTrend}
                tone="success"
                width={52}
                height={20}
                label="User float balance mini-trend"
              />
            </div>
            <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
              ≈ {formatNGN(user.balanceUSDC * liveRate)} (@ {formatNGN(liveRate, { decimals: 2 })})
            </span>
          </div>

          <div className="p-4 flex flex-col justify-between gap-2">
            <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground block">
              Total Fiat Disbursed
            </span>
            <p className="font-mono text-[22px] font-bold text-emerald-700 dark:text-emerald-400 leading-none tabular-nums">
              {formatNGN(user.totalSpendNGN)}
            </p>
            <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
              {user.spendCount} total transactions
            </span>
          </div>

          <div className="p-4 flex flex-col justify-between gap-2">
            <span className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-muted-foreground block">
              Daily Transfer Limit
            </span>
            <p className="font-mono text-[22px] font-bold text-foreground leading-none tabular-nums">
              {user.kycTier === 'TIER_2'
                ? '₦5,000,000'
                : user.kycTier === 'TIER_1'
                  ? '₦50,000'
                  : '₦0'}
            </p>
            <span className="text-[11px] font-mono text-muted-foreground">
              Enforced via SEC/CBN KYC tiers
            </span>
          </div>
        </section>
      </StaggerItem>

      {/* Wallets & Virtual Accounts (Flattened — no nested cards!) */}
      <StaggerItem index={2}>
        <div className="grid gap-5 md:grid-cols-2">
          <Card
            noPadding
            className="overflow-hidden min-w-0"
            title="Linked Deposit Wallets"
            subtitle="On-chain deposit addresses mapped to this customer"
          >
            {user.wallets.length === 0 ? (
              <EmptyState
                compact
                icon={Wallet}
                title="No deposit wallets yet"
                hint="Deposit addresses are provisioned automatically when the user activates a chain."
              />
            ) : (
              <div className="divide-y divide-border">
                {user.wallets.map((w, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-muted/30 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs text-foreground">{w.chain}</span>
                        <Badge variant="outline">{w.custodyType || 'PRIVY_SERVER'}</Badge>
                      </div>
                      <p
                        className="font-mono text-[11px] text-muted-foreground truncate mt-1"
                        title={w.address}
                      >
                        {w.address}
                      </p>
                    </div>
                    <CopyButton value={w.address} label={`Copy ${w.chain} address`} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card
            noPadding
            className="overflow-hidden min-w-0"
            title="Dedicated Virtual NGN Accounts"
            subtitle="Direct deposit bank accounts issued for NGN funding"
          >
            {user.virtualAccounts.length === 0 ? (
              <EmptyState
                compact
                icon={Landmark}
                title="No virtual accounts issued"
                hint="Dedicated NGN funding accounts are issued after Tier 1/2 KYC verification."
              />
            ) : (
              <div className="divide-y divide-border">
                {user.virtualAccounts.map((va, i) => (
                  <div
                    key={i}
                    className="px-5 py-3.5 space-y-1.5 hover:bg-muted/30 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-foreground">{va.bankName}</span>
                      <Badge variant="success" dot>
                        ACTIVE
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-foreground tabular-nums">
                          {va.accountNumber}
                        </span>
                        <CopyButton value={va.accountNumber} label="Copy account number" />
                      </div>
                      <span className="text-[11px] text-muted-foreground truncate">
                        {va.accountName}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </StaggerItem>

      {/* Customer Activity & Ledger History */}
      <StaggerItem index={3}>
        <Card
          noPadding
          className="overflow-hidden min-w-0"
          title="Customer Activity & Ledger History"
          subtitle="Recent fiat spends, on-chain withdrawals, confirmed deposits, and immutable float ledger entries"
          headerAction={
            <div
              role="tablist"
              className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5"
            >
              {(
                [
                  { id: 'spends', label: 'Fiat Spends', count: user.recentSpends?.length ?? 0 },
                  { id: 'withdrawals', label: 'On-Chain Out', count: user.recentWithdrawals?.length ?? 0 },
                  { id: 'deposits', label: 'Deposits', count: user.recentDeposits?.length ?? 0 },
                  { id: 'ledger', label: 'Ledger', count: user.recentLedger?.length ?? 0 },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activityTab === tab.id}
                  onClick={() => setActivityTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring inline-flex items-center gap-1.5 ${
                    activityTab === tab.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className="rounded bg-muted px-1 py-0.2 text-[9.5px] text-muted-foreground tabular-nums">
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </div>
          }
        >
          {activityTab === 'spends' &&
            (!user.recentSpends || user.recentSpends.length === 0 ? (
              <EmptyState
                compact
                icon={Receipt}
                title="No spend payouts recorded"
                hint="Bank disbursements initiated by this customer will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5">Reference</th>
                      <th className="px-3 py-2.5">Beneficiary</th>
                      <th className="px-3 py-2.5 text-right">USDC</th>
                      <th className="px-3 py-2.5 text-right">NGN</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-5 py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {user.recentSpends.map((s) => (
                      <tr
                        key={s.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td
                          className="px-5 py-3 font-mono text-[11px] text-foreground whitespace-nowrap"
                          title={s.reference}
                        >
                          {truncateReference(s.reference)}
                        </td>
                        <td className="px-3 py-3 text-muted-foreground whitespace-nowrap">
                          {s.recipientAccountName} ({s.recipientAccountNumber})
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatUSDC(s.amountUSDC)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          {formatNGN(s.amountNGN)}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge
                            dot
                            variant={
                              s.status === 'SUCCESS'
                                ? 'success'
                                : s.status === 'PENDING'
                                  ? 'warning'
                                  : 'destructive'
                            }
                          >
                            {s.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <RelativeTime value={s.createdAt} showAbsolute />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {activityTab === 'withdrawals' &&
            (!user.recentWithdrawals || user.recentWithdrawals.length === 0 ? (
              <EmptyState
                compact
                icon={ArrowUpRight}
                title="No on-chain withdrawals recorded"
                hint="Outgoing stablecoin transfers to external wallets will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5">Reference</th>
                      <th className="px-3 py-2.5 text-center">Chain</th>
                      <th className="px-3 py-2.5">Destination</th>
                      <th className="px-3 py-2.5 text-right">Amount (USDC)</th>
                      <th className="px-3 py-2.5">Tx Hash</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-5 py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {user.recentWithdrawals.map((w) => {
                      const upperStatus = (w.status || '').toUpperCase();
                      const statusVariant =
                        upperStatus === 'SUCCESS' || upperStatus === 'CONFIRMED' || upperStatus === 'COMPLETED'
                          ? 'success'
                          : upperStatus === 'PENDING' || upperStatus === 'PROCESSING'
                            ? 'warning'
                            : 'destructive';
                      return (
                        <tr
                          key={w.id}
                          className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                        >
                          <td
                            className="px-5 py-3 font-mono text-[11px] text-foreground whitespace-nowrap"
                            title={w.reference}
                          >
                            {truncateReference(w.reference)}
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <Badge variant="outline">{w.chain}</Badge>
                          </td>
                          <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <span title={w.toAddress}>{truncateHash(w.toAddress, 8, 6)}</span>
                              <CopyButton value={w.toAddress} label="Copy destination address" />
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-bold text-foreground tabular-nums whitespace-nowrap">
                            <div>{formatUSDC(w.amountUSDC)}</div>
                            {typeof w.feeUSDC === 'number' && w.feeUSDC > 0 && (
                              <div className="text-[10px] font-normal text-muted-foreground">
                                Fee {formatUSDC(w.feeUSDC)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            {w.txHash ? (
                              <div className="inline-flex items-center gap-1">
                                <span title={w.txHash}>{truncateHash(w.txHash, 8, 6)}</span>
                                <CopyButton value={w.txHash} label="Copy transaction hash" />
                              </div>
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <div className="flex flex-col items-center gap-0.5">
                              <Badge dot variant={statusVariant}>
                                {w.status}
                              </Badge>
                              {w.failureReason && (
                                <span
                                  className="max-w-[140px] truncate text-[10px] text-red-700 dark:text-destructive"
                                  title={w.failureReason}
                                >
                                  {w.failureReason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                            <RelativeTime value={w.createdAt} showAbsolute />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}

          {activityTab === 'deposits' &&
            (!user.recentDeposits || user.recentDeposits.length === 0 ? (
              <EmptyState
                compact
                icon={Wallet}
                title="No on-chain deposits recorded"
                hint="Confirmed stablecoin deposits for this customer will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5">Chain / Token</th>
                      <th className="px-3 py-2.5">Tx Hash</th>
                      <th className="px-3 py-2.5 text-right">Amount</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-5 py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {user.recentDeposits.map((d) => (
                      <tr
                        key={d.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td className="px-5 py-3 font-bold text-foreground whitespace-nowrap">
                          {d.chain} · {d.token}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <span title={d.txHash}>{truncateHash(d.txHash, 10, 6)}</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                          {formatUSDC(d.amount, { signed: true, suffix: d.token })}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge variant="success" dot>
                            {d.status}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <RelativeTime value={d.createdAt} showAbsolute />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {activityTab === 'ledger' &&
            (!user.recentLedger || user.recentLedger.length === 0 ? (
              <EmptyState
                compact
                icon={Receipt}
                title="No ledger entries recorded"
                hint="Immutable float credit and debit entries will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Reference</th>
                      <th className="px-3 py-2.5 text-right">Delta (USDC)</th>
                      <th className="px-3 py-2.5 text-right">Resulting Balance</th>
                      <th className="px-5 py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {user.recentLedger.map((l) => (
                      <tr
                        key={l.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td className="px-5 py-3 font-mono text-[11px] font-bold text-foreground whitespace-nowrap">
                          {l.type}
                        </td>
                        <td
                          className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap"
                          title={l.referenceId}
                        >
                          {truncateReference(l.referenceId)}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            l.amountUSDC >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-destructive'
                          }`}
                        >
                          {formatUSDC(l.amountUSDC, { signed: true })}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-foreground tabular-nums whitespace-nowrap">
                          {formatUSDC(l.resultingBalanceUSDC)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <RelativeTime value={l.createdAt} showAbsolute />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </Card>
      </StaggerItem>

      {/* Danger Action Confirmation Modal (Freeze / Unfreeze) */}
      <ModalDialog
        isOpen={confirmFreezeOpen}
        onClose={() => setConfirmFreezeOpen(false)}
        maxWidthClass="max-w-md"
        title={isFrozen ? 'Unfreeze Customer Account?' : 'Freeze Customer Account?'}
        subtitle={`${user.fullName} (${user.email})`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmFreezeOpen(false)}>
              Cancel
            </Button>
            <Button
              variant={isFrozen ? 'primary' : 'destructive'}
              size="sm"
              loading={busy}
              onClick={handleToggleFreeze}
            >
              {isFrozen ? 'Confirm Unfreeze' : 'Confirm Freeze'}
            </Button>
          </>
        }
      >
        <p className="text-xs text-muted-foreground leading-relaxed">
          {isFrozen
            ? 'Re-enabling this account will immediately restore spend payouts and wallet access. This action is recorded in the administrative audit log.'
            : 'Freezing this account will immediately block outgoing NGN spend payouts and custody withdrawals until manually unfrozen. This action is recorded in the administrative audit log.'}
        </p>
      </ModalDialog>
    </PageReveal>
  );
}
