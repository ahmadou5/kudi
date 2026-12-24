'use client';

import React, { Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  loadTransactions,
  flagTransaction,
  normalizeSweepStatus,
  AdminSpendTransaction,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, TableSkeleton, Skeleton } from '@/components/ui/skeleton';
import { ReconciliationView } from '@/components/ReconciliationView';
import {
  PageReveal,
  StaggerItem,
  DrawerPanel,
  CopyButton,
  RelativeTime,
} from '@/components/motion/primitives';
import { formatNGN, formatUSDC, truncateHash, truncateReference } from '@/lib/format';
import {
  Search,
  Download,
  Repeat,
  FileText,
  RefreshCw,
  ArrowUpRight,
  ArrowDownLeft,
  Flag,
  Scale,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

type TxCategoryFilter = 'ALL' | 'FIAT_PAYOUT' | 'ONCHAIN_OUT' | 'DEPOSIT';
type TxStatusFilter = 'ALL' | 'SUCCESS' | 'PENDING' | 'FAILED' | 'FLAGGED';
type ActivePageTab = 'transactions' | 'reconciliation';

const CATEGORY_FILTERS: Array<{ key: TxCategoryFilter; label: string }> = [
  { key: 'ALL', label: 'All' },
  { key: 'FIAT_PAYOUT', label: 'Fiat Payouts' },
  { key: 'ONCHAIN_OUT', label: 'On-Chain Out' },
  { key: 'DEPOSIT', label: 'Deposits' },
];

function getTxCategory(tx: AdminSpendTransaction): 'FIAT_PAYOUT' | 'ONCHAIN_OUT' | 'DEPOSIT' | 'TRANSFER' {
  const raw = (tx.category || '').toUpperCase();
  if (raw === 'ONCHAIN_OUT' || raw === 'WITHDRAWAL') return 'ONCHAIN_OUT';
  if (raw === 'DEPOSIT') return 'DEPOSIT';
  if (raw === 'TRANSFER') return 'TRANSFER';
  if (raw === 'FIAT_PAYOUT') return 'FIAT_PAYOUT';
  if (tx.toAddress && tx.chain && !tx.recipientAccountNumber) return 'ONCHAIN_OUT';
  return 'FIAT_PAYOUT';
}

function normalizeTxStatus(status: string): 'SUCCESS' | 'PENDING' | 'FAILED' {
  const upper = (status || '').trim().toUpperCase();
  if (upper === 'SUCCESS' || upper === 'CONFIRMED' || upper === 'COMPLETED') return 'SUCCESS';
  if (upper === 'PENDING' || upper === 'PROCESSING') return 'PENDING';
  return 'FAILED';
}

function getStatusVariant(status: string): 'success' | 'warning' | 'destructive' {
  const grouped = normalizeTxStatus(status);
  if (grouped === 'SUCCESS') return 'success';
  if (grouped === 'PENDING') return 'warning';
  return 'destructive';
}

function TransactionsPageContent() {
  const searchParams = useSearchParams();
  const refParam = searchParams.get('ref') || '';
  const tabParam = searchParams.get('tab');

  const [activeTab, setActiveTab] = useState<ActivePageTab>(
    tabParam === 'reconciliation' ? 'reconciliation' : 'transactions'
  );
  const [transactions, setTransactions] = useState<AdminSpendTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<TxCategoryFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<TxStatusFilter>('ALL');
  const [providerFilter, setProviderFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState(refParam);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const [selectedTx, setSelectedTx] = useState<AdminSpendTransaction | null>(null);

  // Flag suspicious controls
  const [flagReasonInput, setFlagReasonInput] = useState('');
  const [flagBusy, setFlagBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const handledRefParam = useRef<string>('');

  const showBanner = (tone: 'success' | 'error', message: string) => {
    setBanner({ tone, message });
    setTimeout(() => {
      setBanner((curr) => (curr?.message === message ? null : curr));
    }, 5000);
  };

  const refreshTransactions = useCallback(async () => {
    setLoading(true);
    const data = await loadTransactions();
    setTransactions(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshTransactions();
  }, [refreshTransactions]);

  // Sync ?ref= deep-link query param into search & auto-open matching drawer
  useEffect(() => {
    if (!refParam) return;
    setSearchQuery(refParam);
    setPage(1);
    if (transactions.length > 0 && handledRefParam.current !== refParam) {
      const target = refParam.trim().toLowerCase();
      const match = transactions.find(
        (t) =>
          (t.reference || '').toLowerCase() === target ||
          (t.id || '').toLowerCase() === target ||
          (t.txHash || '').toLowerCase() === target
      );
      if (match) {
        setSelectedTx(match);
        setFlagReasonInput(match.flagReason || '');
      }
      handledRefParam.current = refParam;
    }
  }, [refParam, transactions]);

  const openTxDrawer = (tx: AdminSpendTransaction) => {
    setSelectedTx(tx);
    setFlagReasonInput(tx.flagReason || '');
  };

  const handleToggleFlag = async () => {
    if (!selectedTx) return;
    const nextFlagged = !selectedTx.flagged;
    setFlagBusy(true);
    try {
      const res = await flagTransaction(
        selectedTx.id,
        nextFlagged,
        nextFlagged ? flagReasonInput.trim() || 'Flagged for compliance review' : undefined
      );
      const updatedPatch: Partial<AdminSpendTransaction> = {
        flagged: res.flagged ?? nextFlagged,
        flagReason: nextFlagged ? (res.flagReason ?? (flagReasonInput.trim() || 'Flagged for compliance review')) : null,
        flaggedAt: res.flaggedAt ?? (nextFlagged ? new Date().toISOString() : null),
      };
      setTransactions((prev) =>
        prev.map((t) => (t.id === selectedTx.id ? { ...t, ...updatedPatch } : t))
      );
      setSelectedTx((prev) => (prev ? { ...prev, ...updatedPatch } : prev));
      if (!nextFlagged) setFlagReasonInput('');
      showBanner(
        'success',
        nextFlagged
          ? `Transaction ${truncateReference(selectedTx.reference)} flagged as suspicious.`
          : `Flag cleared on transaction ${truncateReference(selectedTx.reference)}.`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'Failed to update suspicious flag.'
      );
    } finally {
      setFlagBusy(false);
    }
  };

  const availableProviders = Array.from(
    new Set(
      transactions
        .map((t) => t.payoutProvider)
        .filter((p): p is string => Boolean(p) && p.toUpperCase() !== 'PAYSTACK')
    )
  );

  const filteredTxs = transactions.filter((tx) => {
    const cat = getTxCategory(tx);
    if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
    if (statusFilter === 'FLAGGED') {
      if (!tx.flagged) return false;
    } else if (statusFilter !== 'ALL') {
      if (normalizeTxStatus(tx.status) !== statusFilter) return false;
    }
    if (providerFilter !== 'ALL' && (tx.payoutProvider || tx.chain || '') !== providerFilter) {
      return false;
    }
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
        (tx.reference || '').toLowerCase().includes(q) ||
        (tx.userName || '').toLowerCase().includes(q) ||
        (tx.userEmail || '').toLowerCase().includes(q) ||
        (tx.recipientAccountNumber || '').includes(q) ||
        (tx.recipientBankName || '').toLowerCase().includes(q) ||
        (tx.toAddress || '').toLowerCase().includes(q) ||
        (tx.txHash || '').toLowerCase().includes(q) ||
        (tx.chain || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredTxs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedTxs = filteredTxs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const successCount = transactions.filter((t) => normalizeTxStatus(t.status) === 'SUCCESS').length;
  const pendingCount = transactions.filter((t) => normalizeTxStatus(t.status) === 'PENDING').length;
  const failedCount = transactions.filter((t) => normalizeTxStatus(t.status) === 'FAILED').length;
  const flaggedCount = transactions.filter((t) => Boolean(t.flagged)).length;

  const hasFilters =
    categoryFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    providerFilter !== 'ALL' ||
    Boolean(searchQuery.trim()) ||
    Boolean(fromDate) ||
    Boolean(toDate);

  const exportCSV = () => {
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    if (statusFilter === 'FLAGGED') {
      params.set('flagged', 'true');
    } else if (statusFilter !== 'ALL') {
      params.set('status', statusFilter);
    }
    if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
    if (providerFilter !== 'ALL') params.set('provider', providerFilter);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    const qs = params.toString();
    window.open(
      `/api/admin/reconciliation/export-csv${qs ? `?${qs}` : ''}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  return (
    <PageReveal className="space-y-5 pb-12 min-w-0">
      <PageHeader
        title="Transactions & Reconciliation"
        subtitle="Stablecoin-to-NGN disbursements, on-chain withdrawals, deposits, suspicious flagging, and financial reconciliation."
        actions={
          activeTab === 'transactions' ? (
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
              <Button variant="outline" size="sm" onClick={() => void refreshTransactions()} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
              <Button variant="primary" size="sm" onClick={exportCSV}>
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </Button>
            </div>
          ) : null
        }
      />

      {/* Top-Level Tab Switcher: Transactions | Reconciliation */}
      <div className="border-b border-border flex items-center gap-1" role="tablist">
        {(
          [
            { id: 'transactions' as const, label: 'Transactions', Icon: Repeat },
            { id: 'reconciliation' as const, label: 'Reconciliation', Icon: Scale },
          ]
        ).map(({ id, label, Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(id)}
              className={`relative inline-flex items-center gap-1.5 px-3 py-2.5 font-mono text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                selected ? 'text-foreground font-bold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
              {selected && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground" />}
            </button>
          );
        })}
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center gap-2 animate-fade-in ${
            banner.tone === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-destructive/30 bg-destructive/10 text-red-700 dark:text-destructive'
          }`}
        >
          {banner.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{banner.message}</span>
        </div>
      )}

      {activeTab === 'reconciliation' ? (
        <ReconciliationView initialFrom={fromDate} initialTo={toDate} />
      ) : (
        <>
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
            <div className="space-y-3">
              {/* Category Filter Pills */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Filter by transaction category"
                  className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5"
                >
                  {CATEGORY_FILTERS.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => {
                        setCategoryFilter(cat.key);
                        setPage(1);
                      }}
                      className={`rounded-md px-3 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        categoryFilter === cat.key
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
                  <div className="relative w-full max-w-sm">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      type="text"
                      placeholder="Search reference, customer, account, address, or tx hash..."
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
                    className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5"
                  >
                    {(['ALL', 'SUCCESS', 'PENDING', 'FAILED', 'FLAGGED'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setStatusFilter(st);
                          setPage(1);
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          statusFilter === st
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {st === 'FLAGGED' && <Flag className="h-3 w-3 text-amber-500" />}
                        <span>
                          {st}
                          {st === 'FLAGGED' && flaggedCount > 0 ? ` (${flaggedCount})` : ''}
                        </span>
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
                        <option value="MONNIFY">Monnify</option>
                        <option value="SQUAD">Squad</option>
                        <option value="BACHS">Bachs</option>
                      </>
                    )}
                  </select>
                </div>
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
                    title="No transactions found"
                    description={
                      hasFilters
                        ? 'No transactions matched your selected filters or date range.'
                        : 'Stablecoin-to-NGN bank disbursements and on-chain transfers will appear here once processed.'
                    }
                    action={
                      hasFilters ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCategoryFilter('ALL');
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
                        <Button variant="outline" size="sm" onClick={() => void refreshTransactions()}>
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
                          <th className="px-3 py-2.5">Beneficiary / Destination</th>
                          <th className="px-3 py-2.5 text-right whitespace-nowrap">USDC</th>
                          <th className="px-3 py-2.5 text-right whitespace-nowrap">Settlement / Tx</th>
                          <th className="px-3 py-2.5 text-center">Rail / Chain</th>
                          <th className="px-3 py-2.5 text-center">Status</th>
                          <th className="px-4 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {paginatedTxs.map((tx) => {
                          const cat = getTxCategory(tx);
                          const isOnChainOut = cat === 'ONCHAIN_OUT';
                          const isDeposit = cat === 'DEPOSIT';
                          const isOnChain = isOnChainOut || isDeposit;
                          return (
                            <tr
                              key={tx.id}
                              onClick={() => openTxDrawer(tx)}
                              className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors cursor-pointer"
                            >
                              <td className="px-4 py-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="font-mono font-bold text-foreground text-[11px]"
                                    title={tx.reference}
                                  >
                                    {truncateReference(tx.reference)}
                                  </span>
                                  {tx.flagged && (
                                    <Badge
                                      variant="destructive"
                                      className="text-[9px] px-1.5 py-0"
                                      title={tx.flagReason || 'Flagged as suspicious'}
                                    >
                                      <Flag className="h-2.5 w-2.5" />
                                      FLAGGED
                                    </Badge>
                                  )}
                                  {isOnChainOut && (
                                    <Badge variant="warning" className="text-[9px] px-1.5 py-0">
                                      <ArrowUpRight className="h-2.5 w-2.5" />
                                      ON-CHAIN
                                    </Badge>
                                  )}
                                  {isDeposit && (
                                    <Badge variant="success" className="text-[9px] px-1.5 py-0">
                                      <ArrowDownLeft className="h-2.5 w-2.5" />
                                      DEPOSIT
                                    </Badge>
                                  )}
                                </div>
                                <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                                  <RelativeTime value={tx.createdAt} showAbsolute />
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <div className="font-bold text-foreground whitespace-nowrap">
                                  {tx.userName}
                                </div>
                                <div
                                  className="font-mono text-[10px] text-muted-foreground truncate max-w-[155px]"
                                  title={tx.userEmail}
                                >
                                  {tx.userEmail}
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                {isOnChainOut ? (
                                  <div>
                                    <div
                                      className="font-mono font-medium text-foreground text-[11px]"
                                      title={tx.toAddress || ''}
                                    >
                                      {truncateHash(tx.toAddress, 8, 6)}
                                    </div>
                                    <div className="font-mono text-[10px] text-muted-foreground truncate max-w-[175px]">
                                      External Wallet · {tx.chain || 'On-Chain'}
                                    </div>
                                  </div>
                                ) : isDeposit ? (
                                  <div>
                                    <div className="font-medium text-foreground text-[11px]">
                                      On-Chain Deposit
                                    </div>
                                    <div
                                      className="font-mono text-[10px] text-muted-foreground truncate max-w-[175px]"
                                      title={tx.txHash || ''}
                                    >
                                      {tx.txHash
                                        ? truncateHash(tx.txHash, 8, 6)
                                        : tx.chain || 'Custody Wallet'}
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <div className="font-medium text-foreground truncate max-w-[165px]">
                                      {tx.recipientBankName}
                                    </div>
                                    <div className="font-mono text-[10px] text-muted-foreground truncate max-w-[165px]">
                                      {tx.recipientAccountNumber} · {tx.recipientAccountName}
                                    </div>
                                  </>
                                )}
                              </td>
                              <td className="px-3 py-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                                {formatUSDC(tx.amountUSDC)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                                {isOnChain ? (
                                  <div>
                                    <div className="font-bold text-foreground text-[11px]">
                                      {isOnChainOut ? 'On-Chain Out' : 'On-Chain In'}
                                    </div>
                                    <div
                                      className="text-[10px] text-muted-foreground"
                                      title={tx.txHash || undefined}
                                    >
                                      {tx.txHash ? `Tx ${truncateHash(tx.txHash, 6, 4)}` : 'Pending hash'}
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <div className="font-bold text-emerald-700 dark:text-emerald-400">
                                      {formatNGN(tx.amountNGN)}
                                    </div>
                                    <div className="text-[10px] text-muted-foreground">
                                      @ {formatNGN(tx.exchangeRateNGN, { decimals: 2 })} · Fee{' '}
                                      {formatNGN(tx.feeNGN)}
                                    </div>
                                  </>
                                )}
                              </td>
                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                <Badge variant={isOnChain ? 'silver' : 'outline'}>
                                  {isOnChain
                                    ? tx.chain || tx.payoutProvider || 'ON-CHAIN'
                                    : tx.payoutProvider}
                                </Badge>
                              </td>
                              <td className="px-3 py-3 text-center whitespace-nowrap">
                                <Badge dot variant={getStatusVariant(tx.status)}>
                                  {tx.status}
                                </Badge>
                              </td>
                              <td
                                className="px-4 py-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Button variant="ghost" size="sm" onClick={() => openTxDrawer(tx)}>
                                  Details
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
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
        </>
      )}

      {/* Transaction Audit Trail — Right-side Drawer */}
      <DrawerPanel
        isOpen={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title="Transaction Audit Trail"
        subtitle={
          selectedTx?.reference ? (
            <span className="font-mono" title={selectedTx.reference}>
              {truncateReference(selectedTx.reference)}
            </span>
          ) : undefined
        }
        headerBadge={
          selectedTx ? (
            <div className="flex items-center gap-1.5">
              {selectedTx.flagged && (
                <Badge variant="destructive" dot>
                  FLAGGED
                </Badge>
              )}
              <Badge dot variant={getStatusVariant(selectedTx.status)}>
                {selectedTx.status}
              </Badge>
            </div>
          ) : null
        }
        footer={
          selectedTx ? (
            <>
              {getTxCategory(selectedTx) === 'FIAT_PAYOUT' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    window.open(
                      '/api/admin/payout/receipt/' + encodeURIComponent(selectedTx.reference),
                      '_blank',
                      'noopener,noreferrer'
                    )
                  }
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Digital Receipt</span>
                </Button>
              )}
              <Button variant="primary" size="sm" onClick={() => setSelectedTx(null)}>
                Close
              </Button>
            </>
          ) : null
        }
      >
        {selectedTx &&
          (() => {
            const selectedCat = getTxCategory(selectedTx);
            const isSelectedOnChain = selectedCat === 'ONCHAIN_OUT' || selectedCat === 'DEPOSIT';
            const normSweep = selectedTx.sweepStatus
              ? normalizeSweepStatus(selectedTx.sweepStatus)
              : null;

            return (
              <div className="space-y-5 text-xs">
                {/* Hero Amount & Rail/Chain */}
                <div className="grid grid-cols-2 divide-x divide-border border-b border-border pb-4">
                  <div className="pr-4">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                      {isSelectedOnChain ? 'On-Chain Amount' : 'Disbursed Amount'}
                    </span>
                    <p className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                      {isSelectedOnChain
                        ? formatUSDC(selectedTx.amountUSDC, { suffix: 'USDC' })
                        : formatNGN(selectedTx.amountNGN)}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground mt-0.5 tabular-nums">
                      {isSelectedOnChain
                        ? selectedCat === 'ONCHAIN_OUT'
                          ? 'Outgoing On-Chain Withdrawal'
                          : 'Confirmed On-Chain Deposit'
                        : `${formatUSDC(selectedTx.amountUSDC)} @ ${formatNGN(selectedTx.exchangeRateNGN, { decimals: 2 })}`}
                    </p>
                  </div>
                  <div className="pl-4">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                      {isSelectedOnChain ? 'Network / Chain' : 'Rail & Router'}
                    </span>
                    <p className="font-mono text-xl font-bold text-foreground mt-1">
                      {isSelectedOnChain
                        ? selectedTx.chain || selectedTx.payoutProvider || 'ON-CHAIN'
                        : selectedTx.payoutProvider}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground mt-0.5 tabular-nums">
                      {isSelectedOnChain
                        ? `Category: ${selectedCat}`
                        : `Fee: ${formatNGN(selectedTx.feeNGN)}`}
                    </p>
                  </div>
                </div>

                {/* Suspicious Activity Flagging (SRS FR-8.2) */}
                <div
                  className={`rounded-lg border p-3.5 space-y-2.5 ${
                    selectedTx.flagged
                      ? 'border-destructive/40 bg-destructive/10'
                      : 'border-border bg-muted/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-foreground">
                      <Flag
                        className={`h-3.5 w-3.5 ${
                          selectedTx.flagged ? 'text-destructive' : 'text-muted-foreground'
                        }`}
                      />
                      <span>Compliance &amp; Fraud Review</span>
                    </span>
                    {selectedTx.flagged && (
                      <Badge variant="destructive" dot>
                        Flagged
                      </Badge>
                    )}
                  </div>
                  {selectedTx.flagged && selectedTx.flagReason && (
                    <p className="text-[11.5px] text-red-700 dark:text-destructive">
                      Reason: {selectedTx.flagReason}
                    </p>
                  )}
                  {!selectedTx.flagged && (
                    <Input
                      value={flagReasonInput}
                      onChange={(e) => setFlagReasonInput(e.target.value)}
                      placeholder="Reason for flagging (e.g., velocity anomaly, disputed beneficiary)..."
                      className="h-8 text-xs"
                    />
                  )}
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant={selectedTx.flagged ? 'outline' : 'destructive'}
                      loading={flagBusy}
                      onClick={() => void handleToggleFlag()}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      <span>{selectedTx.flagged ? 'Clear Suspicious Flag' : 'Flag Suspicious'}</span>
                    </Button>
                  </div>
                </div>

                {normSweep && (
                  <div className="border-b border-border pb-4 space-y-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Sweep / Treasury Backing
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        dot
                        variant={
                          normSweep === 'SWEPT'
                            ? 'success'
                            : normSweep === 'PROCESSING'
                              ? 'silver'
                              : normSweep === 'FAILED' || normSweep === 'BLOCKED'
                                ? 'destructive'
                                : 'warning'
                        }
                      >
                        {normSweep}
                      </Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        attempts: {selectedTx.sweepAttemptCount || 0}
                      </span>
                    </div>
                    {selectedTx.sweepTxHash && (
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 truncate"
                          title={selectedTx.sweepTxHash}
                        >
                          {truncateHash(selectedTx.sweepTxHash, 10, 8)}
                        </span>
                        <CopyButton value={selectedTx.sweepTxHash} label="Copy sweep hash" />
                      </div>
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
                      <span
                        className="font-mono font-bold text-foreground truncate"
                        title={selectedTx.reference}
                      >
                        {truncateReference(selectedTx.reference, { head: 10, tail: 8 })}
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
                  {isSelectedOnChain ? (
                    <>
                      {selectedTx.chain && (
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <span className="text-muted-foreground">Chain</span>
                          <Badge variant="outline">{selectedTx.chain}</Badge>
                        </div>
                      )}
                      {selectedTx.toAddress && (
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <span className="text-muted-foreground">Destination Address</span>
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className="font-mono font-bold text-foreground truncate"
                              title={selectedTx.toAddress}
                            >
                              {truncateHash(selectedTx.toAddress, 10, 8)}
                            </span>
                            <CopyButton value={selectedTx.toAddress} label="Copy destination address" />
                          </div>
                        </div>
                      )}
                      {selectedTx.txHash && (
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          <span className="text-muted-foreground">Transaction Hash</span>
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className="font-mono text-emerald-700 dark:text-emerald-400 truncate"
                              title={selectedTx.txHash}
                            >
                              {truncateHash(selectedTx.txHash, 10, 8)}
                            </span>
                            <CopyButton value={selectedTx.txHash} label="Copy transaction hash" />
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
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
                          <CopyButton
                            value={selectedTx.recipientAccountNumber}
                            label="Copy account number"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <span className="text-muted-foreground">Account Name</span>
                        <span className="text-foreground font-medium text-right">
                          {selectedTx.recipientAccountName}
                        </span>
                      </div>
                    </>
                  )}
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
            );
          })()}
      </DrawerPanel>
    </PageReveal>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-5 pb-12" aria-busy="true">
          <Skeleton className="h-6 w-52" />
          <TableSkeleton rows={6} />
        </div>
      }
    >
      <TransactionsPageContent />
    </Suspense>
  );
}
