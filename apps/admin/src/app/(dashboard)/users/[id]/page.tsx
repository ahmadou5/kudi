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
import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  Copy,
  CheckCircle2,
  AlertCircle,
  Lock,
  Unlock,
  RefreshCw,
} from 'lucide-react';

export default function UserDetailPage() {
  const params = useParams();
  const userId = params?.id as string;
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activityTab, setActivityTab] = useState<'spends' | 'deposits' | 'ledger'>('spends');

  const refreshUser = useCallback(async () => {
    setLoading(true);
    const data = await getUserDetail(userId);
    setUser(data);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const copyToClipboard = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedAddress(text);
    setTimeout(() => setCopiedAddress(null), 2000);
  };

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
      setActionNotice(`Account status changed to ${res.status} and recorded in audit log.`);
      setTimeout(() => setActionNotice(null), 4000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update account status');
    } finally {
      setBusy(false);
    }
  };

  if (loading || !user) {
    return <div className="p-8 text-center text-xs text-muted-foreground">Loading customer profile...</div>;
  }

  const liveRate = user.liveRateNGN && user.liveRateNGN > 0 ? user.liveRateNGN : 1585.5;
  const isFrozen = user.status === 'FROZEN' || user.status === 'SUSPENDED';

  return (
    <div className="space-y-6 pb-12">
      {/* Back link & refresh */}
      <div className="flex items-center justify-between">
        <Link href="/users" className="inline-flex items-center gap-1.5 text-xs text-silver-300 hover:text-foreground font-semibold">
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Users Directory</span>
        </Link>
        <Button variant="outline" size="sm" onClick={refreshUser} className="gap-1.5 text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {actionNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-400 font-semibold flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionNotice}</span>
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400 font-semibold flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* User Header Profile Card */}
      <Card className="p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="grid h-16 w-16 place-items-center rounded-2xl border border-silver-400/30 bg-silver-500/10 font-display text-3xl font-bold text-foreground">
              {user.fullName.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-2xl font-bold text-foreground">{user.fullName}</h2>
                <span className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                  user.role === 'ADMIN'
                    ? 'border border-amber-500/40 bg-amber-500/10 text-amber-400'
                    : 'border border-border bg-muted text-muted-foreground'
                }`}>
                  {user.role || 'USER'}
                </span>
                <Badge variant={isFrozen ? 'destructive' : 'success'} className="text-[10px]">
                  {user.status || 'ACTIVE'}
                </Badge>
                <Badge variant={user.kycStatus === 'VERIFIED' ? 'success' : 'warning'}>
                  {user.kycStatus}
                </Badge>
                <span className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[10px] font-bold">
                  {user.kycTier}
                </span>
              </div>
              <p className="font-mono text-xs text-muted-foreground mt-1">
                {user.email} · {user.phoneNumber || 'No phone'} · Member since {new Date(user.createdAt).toLocaleDateString()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant={isFrozen ? 'primary' : 'destructive'}
              size="sm"
              disabled={busy}
              onClick={handleToggleFreeze}
            >
              {isFrozen ? (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  <span>Unfreeze</span>
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>Freeze</span>
                </>
              )}
            </Button>
            <Button
              variant={user.role === 'ADMIN' ? 'secondary' : 'outline'}
              size="sm"
              disabled={busy}
              onClick={() => handleUpdateRole(user.role === 'ADMIN' ? 'USER' : 'ADMIN')}
            >
              {user.role === 'ADMIN' ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                  <span>Demote</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                  <span>Make Admin</span>
                </>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => handleUpdateKyc('VERIFIED', 'TIER_2')}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Tier 2</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => handleUpdateKyc('VERIFIED', 'TIER_1')}
            >
              Tier 1
            </Button>
          </div>
        </div>
      </Card>

      {/* Unified Financial Metrics Strip */}
      <div className="rounded-xl border border-border bg-card grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
        <div className="p-4">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">
            Current Spendable Float
          </span>
          <p className="text-xl font-bold text-foreground mt-1">
            ${user.balanceUSDC.toFixed(2)} USDC
          </p>
          <span className="text-[11px] text-muted-foreground">
            ≈ ₦{(user.balanceUSDC * liveRate).toLocaleString('en-NG', { maximumFractionDigits: 0 })} (@ ₦{liveRate.toFixed(2)})
          </span>
        </div>

        <div className="p-4">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">
            Total Fiat Disbursed
          </span>
          <p className="text-xl font-bold text-emerald-400 mt-1">
            ₦{user.totalSpendNGN.toLocaleString('en-NG')}
          </p>
          <span className="text-[11px] text-muted-foreground">{user.spendCount} total transactions</span>
        </div>

        <div className="p-4">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground block">
            Daily Transfer Limit
          </span>
          <p className="text-xl font-bold text-foreground mt-1">
            {user.kycTier === 'TIER_2' ? '₦5,000,000' : user.kycTier === 'TIER_1' ? '₦50,000' : '₦0'}
          </p>
          <span className="text-[11px] text-muted-foreground">Enforced via SEC/CBN KYC tiers</span>
        </div>
      </div>

      {/* Linked Custody Wallets and Virtual Accounts */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Linked Deposit Wallets" subtitle="On-chain deposit addresses mapped to this customer">
          {user.wallets.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">No deposit wallets provisioned yet.</div>
          ) : (
            <div className="space-y-3">
              {user.wallets.map((w, i) => (
                <div key={i} className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/40 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-foreground">{w.chain}</span>
                      <span className="text-[10px] font-mono text-muted-foreground">{w.custodyType || 'Deposit Rail'}</span>
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground truncate mt-1">{w.address}</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => copyToClipboard(w.address)}
                    className="shrink-0 h-8 px-2 text-silver-300 hover:text-foreground"
                  >
                    {copiedAddress === w.address ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Dedicated Virtual NGN Accounts" subtitle="Direct deposit bank accounts issued for NGN funding">
          {user.virtualAccounts.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No virtual accounts issued for this user yet.
            </div>
          ) : (
            <div className="space-y-3">
              {user.virtualAccounts.map((va, i) => (
                <div key={i} className="rounded-xl border border-border/70 bg-muted/40 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-xs text-foreground">{va.bankName}</span>
                    <Badge variant="success" className="text-[10px]">ACTIVE</Badge>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between font-mono">
                    <span className="text-sm font-bold text-foreground">{va.accountNumber}</span>
                    <span className="text-[11px] text-muted-foreground">{va.accountName}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Customer Activity Tabs: Spends / Deposits / Ledger */}
      <Card
        title="Customer Activity & Ledger History"
        subtitle="Recent spend payouts, confirmed deposits, and immutable float ledger entries"
        headerAction={
          <div className="inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5">
            {(['spends', 'deposits', 'ledger'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActivityTab(tab)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-bold capitalize cursor-pointer transition-colors ${
                  activityTab === tab
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        }
      >
        {activityTab === 'spends' && (
          !user.recentSpends || user.recentSpends.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">No spend payouts recorded for this customer.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border/70 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="pb-2">Reference</th>
                    <th className="pb-2">Beneficiary</th>
                    <th className="pb-2 text-right">USDC</th>
                    <th className="pb-2 text-right">NGN</th>
                    <th className="pb-2 text-center">Status</th>
                    <th className="pb-2 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {user.recentSpends.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/30">
                      <td className="py-2.5 font-mono text-[11px] text-foreground">{s.reference}</td>
                      <td className="py-2.5 text-muted-foreground">{s.recipientAccountName} ({s.recipientAccountNumber})</td>
                      <td className="py-2.5 text-right font-mono">${s.amountUSDC.toFixed(2)}</td>
                      <td className="py-2.5 text-right font-mono text-emerald-400">₦{s.amountNGN.toLocaleString('en-NG')}</td>
                      <td className="py-2.5 text-center">
                        <Badge variant={s.status === 'SUCCESS' ? 'success' : s.status === 'PENDING' ? 'warning' : 'destructive'} className="text-[10px]">
                          {s.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right font-mono text-[11px] text-muted-foreground">{new Date(s.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {activityTab === 'deposits' && (
          !user.recentDeposits || user.recentDeposits.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">No on-chain deposits recorded for this customer.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border/70 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="pb-2">Chain / Token</th>
                    <th className="pb-2">Tx Hash</th>
                    <th className="pb-2 text-right">Amount</th>
                    <th className="pb-2 text-center">Status</th>
                    <th className="pb-2 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {user.recentDeposits.map((d) => (
                    <tr key={d.id} className="hover:bg-muted/30">
                      <td className="py-2.5 font-semibold text-foreground">{d.chain} · {d.token}</td>
                      <td className="py-2.5 font-mono text-[11px] text-muted-foreground">{d.txHash.slice(0, 14)}...</td>
                      <td className="py-2.5 text-right font-mono text-emerald-400">${d.amount.toFixed(2)}</td>
                      <td className="py-2.5 text-center"><Badge variant="success" className="text-[10px]">{d.status}</Badge></td>
                      <td className="py-2.5 text-right font-mono text-[11px] text-muted-foreground">{new Date(d.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {activityTab === 'ledger' && (
          !user.recentLedger || user.recentLedger.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">No ledger entries recorded for this customer.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border/70 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="pb-2">Type</th>
                    <th className="pb-2">Reference</th>
                    <th className="pb-2 text-right">Delta (USDC)</th>
                    <th className="pb-2 text-right">Resulting Balance</th>
                    <th className="pb-2 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {user.recentLedger.map((l) => (
                    <tr key={l.id} className="hover:bg-muted/30">
                      <td className="py-2.5 font-mono text-[11px] font-semibold text-foreground">{l.type}</td>
                      <td className="py-2.5 font-mono text-[11px] text-muted-foreground">{l.referenceId.slice(0, 22)}</td>
                      <td className={`py-2.5 text-right font-mono font-bold ${l.amountUSDC >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {l.amountUSDC >= 0 ? '+' : ''}{l.amountUSDC.toFixed(2)}
                      </td>
                      <td className="py-2.5 text-right font-mono text-foreground">${l.resultingBalanceUSDC.toFixed(2)}</td>
                      <td className="py-2.5 text-right font-mono text-[11px] text-muted-foreground">{new Date(l.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </Card>
    </div>
  );
}
