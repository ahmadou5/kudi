'use client';

import React, { useState, useEffect } from 'react';
import { loadTransactions, AdminSpendTransaction } from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Search,
  Download,
  Filter,
  Repeat,
  CheckCircle2,
  Clock,
  AlertCircle,
  ExternalLink,
  X,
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

  const availableProviders = Array.from(new Set(transactions.map((t) => t.payoutProvider).filter(Boolean)));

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

  const exportCSV = () => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    const qs = params.toString();
    window.open(`/api/admin/reconciliation/export-csv${qs ? `?${qs}` : ''}`, '_blank');
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-tight text-foreground">Spend Payouts</h1>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Stablecoin-to-NGN bank disbursements with rate audit trail and CSV reconciliation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
            className="h-8 w-[132px] rounded-md border border-input bg-card px-2 font-mono text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            aria-label="From date"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => { setToDate(e.target.value); setPage(1); }}
            className="h-8 w-[132px] rounded-md border border-input bg-card px-2 font-mono text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            aria-label="To date"
          />
          <Button variant="outline" size="sm" onClick={refreshTransactions}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={exportCSV}>
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search reference, customer, or account..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="pl-9 h-8 text-xs"
            />
          </div>
          <div className="inline-flex items-center rounded-md border border-border bg-muted/60 p-0.5">
            {(['ALL', 'SUCCESS', 'PENDING', 'FAILED'] as const).map((st) => (
              <button
                key={st}
                onClick={() => { setStatusFilter(st); setPage(1); }}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer ${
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

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono text-[11px]">Rail:</span>
          <select
            value={providerFilter}
            onChange={(e) => { setProviderFilter(e.target.value); setPage(1); }}
            className="h-8 rounded-md border border-border bg-card px-2.5 font-mono text-[11px] text-foreground focus:outline-none"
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

      {/* Transaction Table */}
      <Card className="overflow-hidden p-0">
        {filteredTxs.length === 0 ? (
          <EmptyState
            icon={Repeat}
            title="No transactions found"
            description="No spend transactions matched your selected filters or search query."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 font-mono text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Beneficiary</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">USDC</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">NGN Disbursed</th>
                  <th className="px-3 py-2.5 text-center">Rail</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginatedTxs.map((tx) => (
                  <tr key={tx.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-3 py-3">
                      <div className="font-mono font-bold text-foreground text-[11px] whitespace-nowrap">
                        {tx.reference}
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-0.5 whitespace-nowrap">
                        {tx.createdAt}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-foreground whitespace-nowrap">{tx.userName}</div>
                      <div className="font-mono text-[10px] text-muted-foreground truncate max-w-[155px]">{tx.userEmail}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-foreground truncate max-w-[160px]">{tx.recipientBankName}</div>
                      <div className="font-mono text-[10px] text-muted-foreground truncate max-w-[160px]">
                        {tx.recipientAccountNumber} · {tx.recipientAccountName}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-foreground whitespace-nowrap">
                      ${tx.amountUSDC.toFixed(2)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                      <div>₦{tx.amountNGN.toLocaleString('en-NG')}</div>
                      <div className="text-[10px] font-normal text-muted-foreground">
                        @ ₦{tx.exchangeRateNGN.toFixed(2)} · Fee ₦{tx.feeNGN}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <Badge variant="outline">{tx.payoutProvider}</Badge>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <Badge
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
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedTx(tx)}
                        className="text-xs"
                      >
                        Details
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredTxs.length > PAGE_SIZE && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredTxs.length)} of {filteredTxs.length}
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
                  <span className="font-mono">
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

      {/* Transaction Detail Drawer / Modal */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md animate-fade-in">
          <div className="fixed inset-0" onClick={() => setSelectedTx(null)} />
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-border/80 bg-card p-6 shadow-glow backdrop-blur-xl z-10 animate-slide-up">
            <div className="flex items-center justify-between pb-4 border-b border-border/70">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-muted-foreground" />
                <h3 className="font-display text-xl font-bold text-foreground">Transaction Audit Trail</h3>
              </div>
              <button
                onClick={() => setSelectedTx(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex items-center justify-between rounded-xl bg-muted/40 p-3">
                <span className="text-muted-foreground font-semibold">Status:</span>
                <Badge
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
              </div>

              {selectedTx.sweepStatus ? (
                <div className="rounded-xl border border-border/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                    Sweep / Treasury Backing
                  </span>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge variant={selectedTx.sweepStatus === 'SWEPT' ? 'success' : selectedTx.sweepStatus === 'SWEEP_PROCESSING' ? 'silver' : 'warning'}>
                      {selectedTx.sweepStatus}
                    </Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">attempts {selectedTx.sweepAttemptCount || 0}</span>
                  </div>
                  {selectedTx.sweepTxHash ? (
                    <p className="mt-2 break-all font-mono text-[11px] text-emerald-300">{selectedTx.sweepTxHash}</p>
                  ) : null}
                  {selectedTx.sweepError ? (
                    <p className="mt-2 text-[11px] text-amber-300">{selectedTx.sweepError}</p>
                  ) : null}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-border/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                    Disbursed Amount
                  </span>
                  <p className="font-mono text-lg font-bold text-emerald-400 mt-1">
                    ₦{selectedTx.amountNGN.toLocaleString('en-NG')}
                  </p>
                  <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                    ${selectedTx.amountUSDC.toFixed(2)} USDC @ ₦{selectedTx.exchangeRateNGN.toFixed(2)}
                  </p>
                </div>

                <div className="rounded-xl border border-border/60 p-3">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                    Rail & Router
                  </span>
                  <p className="font-mono text-lg font-bold text-foreground mt-1">
                    {selectedTx.payoutProvider}
                  </p>
                  <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
                    Transaction Fee: ₦{selectedTx.feeNGN}
                  </p>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border/60 p-3.5">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Reference:</span>
                  <span className="font-mono font-bold text-foreground">{selectedTx.reference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Customer:</span>
                  <span className="font-semibold text-foreground">{selectedTx.userName} ({selectedTx.userEmail})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Beneficiary Bank:</span>
                  <span className="text-foreground">{selectedTx.recipientBankName} ({selectedTx.recipientBankCode})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Account Number:</span>
                  <span className="font-mono text-foreground font-bold">{selectedTx.recipientAccountNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Account Name:</span>
                  <span className="text-foreground font-medium">{selectedTx.recipientAccountName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Created At:</span>
                  <span className="font-mono text-foreground">{selectedTx.createdAt}</span>
                </div>
                {selectedTx.failureReason && (
                  <div className="mt-2 rounded-lg bg-destructive/10 border border-destructive/20 p-2.5 text-destructive">
                    <span className="font-bold block">Failure Reason:</span>
                    {selectedTx.failureReason}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={() => window.open(`http://localhost:4000/api/v1/payout/receipt/${selectedTx.reference}`, '_blank')}
                  className="gap-1.5"
                >
                  <FileText className="h-4 w-4" />
                  <span>Digital Receipt</span>
                </Button>
                <Button variant="primary" onClick={() => setSelectedTx(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
