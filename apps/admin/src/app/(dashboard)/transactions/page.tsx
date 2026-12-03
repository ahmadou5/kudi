'use client';

import React, { useState, useEffect } from 'react';
import { loadTransactions, AdminSpendTransaction } from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, TableSkeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  StaggerItem,
  DrawerPanel,
  CopyButton,
  RelativeTime,
} from '@/components/motion/primitives';
import { formatNGN, formatUSDC } from '@/lib/format';
import {
  Search,
  Download,
  Repeat,
  FileText,
  RefreshCw,
} from 'lucide-react';

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<AdminSpendTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED'>('ALL');
  const [providerFilter, setProviderFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const [selectedTx, setSelectedTx] = useState<AdminSpendTransaction | null>(null);

  const refreshTransactions = async () => {
    setLoading(true);
    const data = await loadTransactions();
    setTransactions(data);
    setLoading(false);
  };

  useEffect(() => {
    void refreshTransactions();
  }, []);

  const availableProviders = Array.from(
    new Set(transactions.map((t) => t.payoutProvider).filter(Boolean))
  );

  const filteredTxs = transactions.filter((tx) => {
    if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
    if (providerFilter !== 'ALL' && tx.payoutProvider !== providerFilter) return false;
    if (fromDate || toDate) {
      const txTime = new Date(tx.createdAt).getTime();
      if (!Number.isNaN(txTime)) {
        if (fromDate && txTime < new Date(fromDate).getTime()) return false;
        if (toDate && txTime > new Date(toDate + 'T23:59:59').getTime()) return false;
      }
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        tx.reference.toLowerCase().includes(q) ||
        tx.userName.toLowerCase().includes(q) ||
        tx.recipientAccountNumber.includes(q) ||
        tx.recipientBankName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredTxs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedTxs = filteredTxs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const successCount = transactions.filter((t) => t.status === 'SUCCESS').length;
  const pendingCount = transactions.filter((t) => t.status === 'PENDING').length;
  const failedCount = transactions.filter((t) => t.status === 'FAILED').length;

  const hasFilters =
    statusFilter !== 'ALL' ||
    providerFilter !== 'ALL' ||
    Boolean(searchQuery.trim()) ||
    Boolean(fromDate) ||
    Boolean(toDate);

  const exportCSV = () => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    const qs = params.toString();
    window.open(`/api/admin/reconciliation/export-csv${qs ? `?${qs}` : ''}`, '_blank');
  };

  return (
    <PageReveal className="space-y-5 pb-12 min-w-0">
      {/* Header with single wrapping-safe control cluster (no awkward second-row Export orphan) */}
      <PageHeader
        title="Spend Payouts"
        subtitle="Stablecoin-to-NGN bank disbursements with rate audit trail and CSV reconciliation."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border bg-card px-2 h-8 gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="w-[110px] bg-transparent font-mono text-[11px] text-foreground focus:outline-none"
                aria-label="From date"
              />
              <span className="text-muted-foreground text-[10px]">→</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="w-[110px] bg-transparent font-mono text-[11px] text-foreground focus:outline-none"
                aria-label="To date"
              />
            </div>
            <Button variant="outline" size="sm" onClick={refreshTransactions} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button variant="primary" size="sm" onClick={exportCSV}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
          </div>
        }
      />

      {/* Status Distribution Strip */}
      {transactions.length > 0 && (
        <StaggerItem index={0}>
          <div className="rounded-xl border border-border bg-card px-5 py-3.5">
            <SegmentedDistributionBar
              ariaLabel="Spend payout status distribution"
              segments={[
                { key: 'success', label: 'Success', value: successCount, tone: 'success' },
                { key: 'pending', label: 'Pending', value: pendingCount, tone: 'warning' },
                { key: 'failed', label: 'Failed', value: failedCount, tone: 'destructive' },
              ]}
            />
          </div>
        </StaggerItem>
      )}

      {/* Filter Toolbar */}
      <StaggerItem index={1}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Search reference, customer, or account..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div
              role="group"
              aria-label="Filter by payout status"
              className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5"
            >
              {(['ALL', 'SUCCESS', 'PENDING', 'FAILED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    statusFilter === st
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
            <label htmlFor="tx-rail-filter" className="font-mono text-[11px]">
              Rail:
            </label>
            <select
              id="tx-rail-filter"
              value={providerFilter}
              onChange={(e) => {
                setProviderFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-card px-2.5 font-mono text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="ALL">All Providers</option>
              {availableProviders.length > 0 ? (
                availableProviders.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))
              ) : (
                <>
                  <option value="SQUAD">Squad</option>
                  <option value="BACHS">Bachs</option>
                  <option value="PAYSTACK">Paystack</option>
                  <option value="MONNIFY">Monnify</option>
                </>
              )}
            </select>
          </div>
        </div>
      </StaggerItem>

      {/* Master Payouts Table */}
      <StaggerItem index={2}>
        {loading && transactions.length === 0 ? (
          <TableSkeleton rows={6} />
        ) : (
          <Card noPadding className="overflow-hidden">
            {filteredTxs.length === 0 ? (
              <EmptyState
                icon={Repeat}
                title="No spend payouts found"
                description={
                  hasFilters
                    ? 'No spend transactions matched your selected filters or date range.'
                    : 'Stablecoin-to-NGN bank disbursements will appear here once processed.'
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setProviderFilter('ALL');
                        setSearchQuery('');
                        setFromDate('');
                        setToDate('');
                        setPage(1);
                      }}
                    >
                      Reset filters
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={refreshTransactions}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Refresh</span>
                    </Button>
                  )
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5">Reference</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Beneficiary</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">USDC</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">NGN Disbursed</th>
                      <th className="px-3 py-2.5 text-center">Rail</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {paginatedTxs.map((tx) => (
                      <tr
                        key={tx.id}
                        onClick={() => setSelectedTx(tx)}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-foreground text-[11px]">
                            {tx.reference}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                            <RelativeTime value={tx.createdAt} showAbsolute />
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-foreground whitespace-nowrap">
                            {tx.userName}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground truncate max-w-[155px]" title={tx.userEmail}>
                            {tx.userEmail}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-medium text-foreground truncate max-w-[165px]">
                            {tx.recipientBankName}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground truncate max-w-[165px]">
                            {tx.recipientAccountNumber} · {tx.recipientAccountName}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                          {formatUSDC(tx.amountUSDC)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                          <div className="font-bold text-emerald-700 dark:text-emerald-400">
                            {formatNGN(tx.amountNGN)}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            @ {formatNGN(tx.exchangeRateNGN, { decimals: 2 })} · Fee {formatNGN(tx.feeNGN)}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge variant="outline">{tx.payoutProvider}</Badge>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <Badge
                            dot
                            variant={
                              tx.status === 'SUCCESS'
                                ? 'success'
                                : tx.status === 'PENDING'
                                  ? 'warning'
                                  : 'destructive'
                            }
                          >
                            {tx.status}
                          </Badge>
                        </td>
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button variant="ghost" size="sm" onClick={() => setSelectedTx(tx)}>
                            Details
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {filteredTxs.length > PAGE_SIZE && (
                  <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      Showing {(safePage - 1) * PAGE_SIZE + 1}–
                      {Math.min(safePage * PAGE_SIZE, filteredTxs.length)} of {filteredTxs.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <span className="font-mono tabular-nums">
                        {safePage} / {totalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>
        )}
      </StaggerItem>

      {/* Transaction Audit Trail — Right-side Drawer */}
      <DrawerPanel
        isOpen={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title="Transaction Audit Trail"
        subtitle={selectedTx?.reference}
        headerBadge={
          selectedTx ? (
            <Badge
              dot
              variant={
                selectedTx.status === 'SUCCESS'
                  ? 'success'
                  : selectedTx.status === 'PENDING'
                    ? 'warning'
                    : 'destructive'
              }
            >
              {selectedTx.status}
            </Badge>
          ) : null
        }
        footer={
          selectedTx ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  window.open(`http://localhost:4000/api/v1/payout/receipt/${selectedTx.reference}`, '_blank')
                }
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Digital Receipt</span>
              </Button>
              <Button variant="primary" size="sm" onClick={() => setSelectedTx(null)}>
                Close
              </Button>
            </>
          ) : null
        }
      >
        {selectedTx && (
          <div className="space-y-5 text-xs">
            {/* Hero Disbursed Amount & Rail */}
            <div className="grid grid-cols-2 divide-x divide-border border-b border-border pb-4">
              <div className="pr-4">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                  Disbursed Amount
                </span>
                <p className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                  {formatNGN(selectedTx.amountNGN)}
                </p>
                <p className="text-[11px] font-mono text-muted-foreground mt-0.5 tabular-nums">
                  {formatUSDC(selectedTx.amountUSDC)} @ {formatNGN(selectedTx.exchangeRateNGN, { decimals: 2 })}
                </p>
              </div>
              <div className="pl-4">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                  Rail &amp; Router
                </span>
                <p className="font-mono text-xl font-bold text-foreground mt-1">
                  {selectedTx.payoutProvider}
                </p>
                <p className="text-[11px] font-mono text-muted-foreground mt-0.5 tabular-nums">
                  Fee: {formatNGN(selectedTx.feeNGN)}
                </p>
              </div>
            </div>

            {selectedTx.sweepStatus && (
              <div className="border-b border-border pb-4 space-y-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                  Sweep / Treasury Backing
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    dot
                    variant={
                      selectedTx.sweepStatus === 'SWEPT'
                        ? 'success'
                        : selectedTx.sweepStatus === 'SWEEP_PROCESSING'
                          ? 'silver'
                          : 'warning'
                    }
                  >
                    {selectedTx.sweepStatus}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    attempts: {selectedTx.sweepAttemptCount || 0}
                  </span>
                </div>
                {selectedTx.sweepTxHash && (
                  <p className="break-all font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    {selectedTx.sweepTxHash}
                  </p>
                )}
                {selectedTx.sweepError && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-400">
                    {selectedTx.sweepError}
                  </p>
                )}
              </div>
            )}

            <div className="divide-y divide-border">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted-foreground">Reference</span>
                <div className="flex items-center gap-1 min-w-0">
                  <span className="font-mono font-bold text-foreground truncate">
                    {selectedTx.reference}
                  </span>
                  <CopyButton value={selectedTx.reference} label="Copy reference" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted-foreground">Customer</span>
                <span className="font-bold text-foreground text-right">
                  {selectedTx.userName} ({selectedTx.userEmail})
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted-foreground">Beneficiary Bank</span>
                <span className="text-foreground text-right">
                  {selectedTx.recipientBankName} ({selectedTx.recipientBankCode})
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted-foreground">Account Number</span>
                <div className="flex items-center gap-1">
                  <span className="font-mono font-bold text-foreground">
                    {selectedTx.recipientAccountNumber}
                  </span>
                  <CopyButton value={selectedTx.recipientAccountNumber} label="Copy account number" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted-foreground">Account Name</span>
                <span className="text-foreground font-medium text-right">
                  {selectedTx.recipientAccountName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-muted-foreground">Created At</span>
                <RelativeTime value={selectedTx.createdAt} showAbsolute className="text-foreground" />
              </div>
            </div>

            {selectedTx.failureReason && (
              <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3 text-red-700 dark:text-destructive">
                <span className="font-bold block mb-1">Failure Reason</span>
                <p className="leading-relaxed">{selectedTx.failureReason}</p>
              </div>
            )}
          </div>
        )}
      </DrawerPanel>
    </PageReveal>
  );
}
