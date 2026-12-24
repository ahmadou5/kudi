'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { loadUsers, AdminUser } from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BlobatarAvatar } from '@/components/ui/BlobatarAvatar';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, TableSkeleton } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem, AnimatedNumber } from '@/components/motion/primitives';
import { formatNGN, formatUSDC, pluralize } from '@/lib/format';
import { Search, Users, ArrowRight } from 'lucide-react';

export default function UsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState('ALL');

  useEffect(() => {
    loadUsers().then((data) => {
      setUsers(data);
      setLoading(false);
    });
  }, []);

  const filtered = users.filter((u) => {
    if (tierFilter !== 'ALL' && u.kycTier !== tierFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        (u.fullName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phoneNumber || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const tier2Count = users.filter((u) => u.kycTier === 'TIER_2').length;
  const tier1Count = users.filter((u) => u.kycTier === 'TIER_1').length;
  const unverifiedCount = users.filter((u) => u.kycTier === 'UNVERIFIED').length;
  const totalFloatUSDC = users.reduce((acc, u) => acc + u.balanceUSDC, 0);
  const hasFilters = tierFilter !== 'ALL' || searchQuery.trim().length > 0;

  return (
    <PageReveal className="space-y-5 pb-12 min-w-0">
      <PageHeader
        title="Users & Wallets"
        subtitle="Customer directory, KYC tier status, multi-chain deposit addresses, and USDC float balances."
      />

      {/* Unified 3-Column Metric Strip */}
      <StaggerItem index={0}>
        <section className="rounded-xl border border-border bg-card grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden">
          <div className="p-4">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground block">
              Registered Users
            </span>
            <p className="font-mono text-[24px] font-bold text-foreground mt-1.5 leading-none tabular-nums">
              <AnimatedNumber value={users.length} format={(n) => Math.round(n).toLocaleString()} />
            </p>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground block">
              Tier 2 Verified (BVN/NIN)
            </span>
            <p className="font-mono text-[24px] font-bold text-emerald-700 dark:text-emerald-400 mt-1.5 leading-none tabular-nums">
              <AnimatedNumber value={tier2Count} format={(n) => Math.round(n).toLocaleString()} />
            </p>
          </div>
          <div className="p-4">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground block">
              Total Float Balance
            </span>
            <p className="font-mono text-[24px] font-bold text-foreground mt-1.5 leading-none tabular-nums">
              <AnimatedNumber
                value={totalFloatUSDC}
                format={(n) => `${formatUSDC(n)} USDC`}
              />
            </p>
          </div>
        </section>
      </StaggerItem>

      {/* Tier Distribution Segmented Bar */}
      {users.length > 0 && (
        <StaggerItem index={1}>
          <div className="rounded-xl border border-border bg-card px-5 py-3.5">
            <SegmentedDistributionBar
              ariaLabel="User KYC tier distribution"
              segments={[
                { key: 'tier2', label: 'Tier 2', value: tier2Count, tone: 'success' },
                { key: 'tier1', label: 'Tier 1', value: tier1Count, tone: 'warning' },
                { key: 'unverified', label: 'Unverified', value: unverifiedCount, tone: 'muted' },
              ]}
            />
          </div>
        </StaggerItem>
      )}

      {/* Search & Segmented Tier Filter */}
      <StaggerItem index={2}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative flex-1 max-w-md min-w-0">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search by customer name, email, or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>

          <div
            role="group"
            aria-label="Filter users by KYC tier"
            className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5 self-start sm:self-auto"
          >
            {['ALL', 'TIER_2', 'TIER_1', 'UNVERIFIED'].map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  tierFilter === tier
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>
      </StaggerItem>

      {/* Users Table */}
      <StaggerItem index={3}>
        {loading && users.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : (
          <Card noPadding className="overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No users found"
                description="No customer accounts matched your filter criteria."
                action={
                  hasFilters ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setTierFilter('ALL');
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
                <table className="w-full min-w-[860px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Customer Profile</th>
                      <th className="px-3 py-2.5 text-center">Role</th>
                      <th className="px-3 py-2.5">Phone Number</th>
                      <th className="px-3 py-2.5 text-center">KYC Tier</th>
                      <th className="px-3 py-2.5 text-center">KYC Status</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Float Balance</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Total NGN Spent</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Wallets</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((u) => (
                      <tr
                        key={u.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <BlobatarAvatar
                              avatarUrl={u.avatarUrl}
                              seed={u.id || u.email || u.fullName}
                              size={36}
                              alt={u.fullName}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-foreground whitespace-nowrap">
                                  {u.fullName}
                                </span>
                                {u.username && (
                                  <span className="font-mono text-[10px] text-muted-foreground whitespace-nowrap">
                                    @{u.username}
                                  </span>
                                )}
                              </div>
                              <div
                                className="font-mono text-[10.5px] text-muted-foreground truncate max-w-[190px]"
                                title={u.email}
                              >
                                {u.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge variant={u.role === 'ADMIN' ? 'warning' : 'silver'}>
                            {u.role || 'USER'}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums">
                          {u.phoneNumber}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge variant="outline">{u.kycTier}</Badge>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge
                            dot
                            variant={
                              u.kycStatus === 'VERIFIED'
                                ? 'success'
                                : u.kycStatus === 'PENDING'
                                  ? 'warning'
                                  : 'secondary'
                            }
                          >
                            {u.kycStatus}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                          {formatUSDC(u.balanceUSDC)} USDC
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                          {formatNGN(u.totalSpendNGN)}
                        </td>
                        <td className="px-3 py-3 text-center font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {pluralize(u.walletCount ?? u.wallets.length, 'wallet')}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <Link href={`/users/${u.id}`}>
                            <Button variant="ghost" size="sm">
                              <span>Manage</span>
                              <ArrowRight className="h-3 w-3" />
                            </Button>
                          </Link>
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
    </PageReveal>
  );
}
