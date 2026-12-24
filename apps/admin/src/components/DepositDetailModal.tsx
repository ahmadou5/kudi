'use client';

import React from 'react';
import {
  AdminChainItem,
  AdminDeposit,
  normalizeSweepStatus,
} from '@/lib/admin-data';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DrawerPanel, CopyButton } from '@/components/motion/primitives';
import { formatUSDC, getExplorerTxUrl, truncateHash } from '@/lib/format';
import {
  ExternalLink,
  AlertTriangle,
  RotateCcw,
  RefreshCw,
  Info,
  CheckCircle2,
} from 'lucide-react';

interface DepositDetailModalProps {
  deposit: AdminDeposit | null;
  chains?: AdminChainItem[];
  onClose: () => void;
  onRequeue: (txHash: string) => Promise<void>;
  onRecheck: (txHash: string) => Promise<void>;
  isRequeueing?: boolean;
  isRechecking?: boolean;
}

function getCreditStatusMeta(status: string): {
  label: string;
  variant: 'success' | 'warning' | 'destructive';
} {
  const upper = (status || '').toUpperCase();
  if (upper === 'CONFIRMED' || upper === 'CREDITED' || upper === 'SUCCESS') {
    return { label: 'CREDITED', variant: 'success' };
  }
  if (upper === 'FAILED' || upper === 'REJECTED') {
    return { label: upper, variant: 'destructive' };
  }
  return { label: upper || 'PENDING', variant: 'warning' };
}

export function DepositDetailModal({
  deposit,
  chains,
  onClose,
  onRequeue,
  onRecheck,
  isRequeueing = false,
  isRechecking = false,
}: DepositDetailModalProps) {
  if (!deposit) return null;

  const explorerUrl = getExplorerTxUrl(deposit.chain, deposit.txHash, chains);
  const sweepExplorerUrl = deposit.sweepTxHash
    ? getExplorerTxUrl(deposit.chain, deposit.sweepTxHash, chains)
    : null;

  const normalizedSweep = normalizeSweepStatus(deposit.sweepStatus);
  const isSwept = normalizedSweep === 'SWEPT';
  const isProcessing = normalizedSweep === 'PROCESSING';
  const isFailedOrBlocked = normalizedSweep === 'FAILED' || normalizedSweep === 'BLOCKED';

  const hasServerKey =
    Boolean(deposit.privyWalletId) || deposit.walletCustody === 'SERVER_CUSTODY';
  const isFloatModel =
    !hasServerKey && deposit.walletCustody === 'NO_SERVER_KEY' && !isSwept;

  const custodyLabel = hasServerKey
    ? 'Server Custody (Privy KMS)'
    : isFloatModel
      ? 'Self-Custody (Float Model)'
      : 'Custody Unknown';

  const attempts = deposit.sweepAttemptCount || 0;
  const creditMeta = getCreditStatusMeta(deposit.status);

  const guidance: { tone: 'info' | 'warn'; title: string; body: string; retrySafe: boolean } | null =
    isSwept
      ? null
      : isFloatModel
        ? {
            tone: 'info',
            title: 'Float Model Active — do not retry',
            body: 'This deposit address was created without a Privy server-side key authority (user-controlled key). Kudi credited the off-chain ledger so the customer can spend immediately, while on-chain funds safely remain in the user’s deposit address.',
            retrySafe: false,
          }
        : isProcessing
          ? {
              tone: 'warn',
              title: 'Sweep owned by the worker — do not retry',
              body: 'A sweep broadcast for this deposit is currently owned by the sweep worker. Use Recheck Status to verify on-chain state; only requeue if the worker reports it stale or failed.',
              retrySafe: false,
            }
          : isFailedOrBlocked
            ? attempts >= 4
              ? {
                  tone: 'warn',
                  title: 'Retry exhausted — retry-safe but escalate',
                  body: `This sweep failed ${attempts} time(s) and needs operator review. Re-queueing resets the attempt counter and clears the error; if it fails again, check treasury gas runway and Privy sponsorship.`,
                  retrySafe: true,
                }
              : {
                  tone: 'info',
                  title: 'Retry-safe: sweep failed or blocked',
                  body: `The automated sweep hit an error (${attempts} attempt(s)). Click Retry Sweep to trigger an immediate requeue.`,
                  retrySafe: true,
                }
            : normalizedSweep === 'PENDING'
              ? {
                  tone: 'info',
                  title: 'Queued for sweep — no action needed',
                  body: 'This deposit is queued and the worker will pick it up automatically.',
                  retrySafe: true,
                }
              : {
                  tone: 'info',
                  title: 'Awaiting sweep — recheck is safe',
                  body: 'This deposit has not been swept yet. Use Recheck Status to verify on-chain state.',
                  retrySafe: hasServerKey,
                };

  const canRetry = !isSwept && (!guidance || guidance.retrySafe || isFailedOrBlocked) && !isFloatModel;

  return (
    <DrawerPanel
      isOpen={Boolean(deposit)}
      onClose={onClose}
      title="Deposit & Sweep Details"
      subtitle={`ID: ${deposit.id} · ${deposit.chain}`}
      headerBadge={
        <Badge
          dot
          variant={
            isSwept
              ? 'success'
              : isProcessing
                ? 'silver'
                : isFailedOrBlocked
                  ? 'destructive'
                  : 'warning'
          }
        >
          {normalizedSweep}
        </Badge>
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={isRechecking}
              onClick={() => onRecheck(deposit.txHash)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Recheck</span>
            </Button>
            {canRetry && (
              <Button
                variant="primary"
                size="sm"
                loading={isRequeueing}
                onClick={() => onRequeue(deposit.txHash)}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Retry Sweep</span>
              </Button>
            )}
          </div>
        </>
      }
    >
      <div className="space-y-5 text-xs">
        {/* Hero Amount + Status Summary (flat divider strip) */}
        <div className="grid grid-cols-2 divide-x divide-border border-b border-border pb-4">
          <div className="pr-4">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
              Deposit Amount
            </span>
            <p className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              {formatUSDC(deposit.amount, { signed: true, suffix: deposit.token })}
            </p>
            <span className="text-[11px] font-mono text-muted-foreground">
              {deposit.confirmations} confirmations
            </span>
          </div>
          <div className="pl-4 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground block">
              Custody &amp; Ledger
            </span>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant={creditMeta.variant} dot>
                {creditMeta.label}
              </Badge>
              <Badge variant={hasServerKey ? 'secondary' : 'outline'}>{custodyLabel}</Badge>
            </div>
          </div>
        </div>

        {/* Metadata Rows */}
        <div className="divide-y divide-border">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-muted-foreground">Customer</span>
            <span className="font-bold text-foreground text-right">
              {deposit.userName} ({deposit.userId})
            </span>
          </div>

          {deposit.walletAddress && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-muted-foreground shrink-0">Deposit Wallet</span>
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-[11px] text-foreground truncate" title={deposit.walletAddress}>
                  {truncateHash(deposit.walletAddress, 10, 8)}
                </span>
                <CopyButton value={deposit.walletAddress} label="Copy wallet address" />
              </div>
            </div>
          )}

          {deposit.privyWalletId && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-muted-foreground shrink-0">Privy Wallet ID</span>
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-[11px] text-foreground truncate">{deposit.privyWalletId}</span>
                <CopyButton value={deposit.privyWalletId} label="Copy Privy wallet ID" />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-muted-foreground shrink-0">Deposit Hash</span>
            <div className="flex items-center gap-1 min-w-0">
              <span className="font-mono text-[11px] text-foreground truncate" title={deposit.txHash}>
                {truncateHash(deposit.txHash, 10, 8)}
              </span>
              <CopyButton value={deposit.txHash} label="Copy deposit hash" />
              {explorerUrl && (
                <a
                  href={explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open on block explorer"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>

          {deposit.sweepTxHash && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="text-muted-foreground shrink-0">Sweep Hash</span>
              <div className="flex items-center gap-1 min-w-0">
                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 truncate" title={deposit.sweepTxHash}>
                  {truncateHash(deposit.sweepTxHash, 10, 8)}
                </span>
                <CopyButton value={deposit.sweepTxHash} label="Copy sweep hash" />
                {sweepExplorerUrl && (
                  <a
                    href={sweepExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open sweep on explorer"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-muted-foreground">Sweep Attempts</span>
            <span className="font-mono font-bold text-foreground tabular-nums">{attempts} / 5</span>
          </div>
        </div>

        {/* Sweep Error Trace */}
        {deposit.sweepError ? (
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Sweep Error Trace</span>
              </span>
              <CopyButton value={deposit.sweepError} label="Copy error trace" />
            </div>
            <pre className="rounded-lg border border-amber-600/30 bg-amber-500/10 p-3 font-mono text-[11px] text-amber-900 dark:text-amber-300 whitespace-pre-wrap break-all leading-relaxed max-h-40 overflow-y-auto">
              {deposit.sweepError}
            </pre>
            {guidance && (
              <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
                <div className="font-bold text-foreground flex items-center gap-1.5">
                  <Info className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span>{guidance.title}</span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{guidance.body}</p>
              </div>
            )}
          </div>
        ) : isSwept ? (
          <div className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 p-3.5 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-emerald-800 dark:text-emerald-400 block">Sweep Completed</span>
              <span className="text-[11px] text-muted-foreground">
                This deposit has been swept to Kudi&apos;s central treasury.
              </span>
            </div>
          </div>
        ) : guidance ? (
          <div className="rounded-lg border border-border bg-muted/40 p-3.5 flex items-start gap-2.5">
            <Info className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-foreground block">{guidance.title}</span>
              <span className="text-[11px] text-muted-foreground leading-relaxed">{guidance.body}</span>
            </div>
          </div>
        ) : null}
      </div>
    </DrawerPanel>
  );
}
