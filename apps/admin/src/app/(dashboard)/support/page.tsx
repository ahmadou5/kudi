'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/skeleton';
import { ConfirmActionModal } from '@/components/ui/ConfirmActionModal';
import { PageReveal, MorphActionButton, RelativeTime } from '@/components/motion/primitives';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  LifeBuoy,
  Mail,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User as UserIcon,
} from 'lucide-react';

interface SupportMessage {
  id: string;
  ticketId: string;
  senderType: 'USER' | 'ADMIN' | 'SYSTEM';
  senderId: string | null;
  senderName: string;
  body: string;
  createdAt: string;
}

interface SupportTicket {
  id: string;
  ticketNumber: string;
  userId: string | null;
  user: {
    id: string;
    fullName: string | null;
    email: string | null;
    phoneNumber: string | null;
    kycTier: string;
    status: string;
  } | null;
  fullName: string;
  email: string;
  category: string;
  subject: string;
  transactionRef: string | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_ON_USER' | 'RESOLVED' | 'CLOSED';
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  source: string;
  lastMessageAt: string;
  createdAt: string;
  messages: SupportMessage[];
}

const STATUSES: Array<SupportTicket['status']> = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_ON_USER',
  'RESOLVED',
  'CLOSED',
];

const PRIORITIES: Array<SupportTicket['priority']> = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

function statusBadge(status: SupportTicket['status']) {
  switch (status) {
    case 'OPEN':
      return <Badge variant="warning" dot live>OPEN</Badge>;
    case 'IN_PROGRESS':
      return <Badge variant="default" dot>IN PROGRESS</Badge>;
    case 'WAITING_ON_USER':
      return <Badge variant="secondary" dot>WAITING</Badge>;
    case 'RESOLVED':
      return <Badge variant="success">RESOLVED</Badge>;
    case 'CLOSED':
      return <Badge variant="silver">CLOSED</Badge>;
  }
}

function priorityBadge(priority: SupportTicket['priority']) {
  switch (priority) {
    case 'URGENT':
      return <Badge variant="destructive">URGENT</Badge>;
    case 'HIGH':
      return <Badge variant="warning">HIGH</Badge>;
    case 'NORMAL':
      return <Badge variant="outline">NORMAL</Badge>;
    case 'LOW':
      return <Badge variant="silver">LOW</Badge>;
  }
}

function SupportDeskContent() {
  const searchParams = useSearchParams();
  const initialTicketId = searchParams.get('ticket');

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialTicketId);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SupportTicket['status']>('ALL');
  const [search, setSearch] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState<SupportTicket['status']>('WAITING_ON_USER');
  const [sending, setSending] = useState(false);
  const [updatingMeta, setUpdatingMeta] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupportTicket | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/support/tickets', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Failed to load support tickets');
      }
      const list: SupportTicket[] = json?.data?.tickets || [];
      setTickets(list);
      setSelectedId((curr) => {
        if (initialTicketId && list.some((t) => t.id === initialTicketId)) return initialTicketId;
        if (curr && list.some((t) => t.id === curr)) return curr;
        return list[0]?.id ?? null;
      });
    } catch (err: any) {
      setError(err?.message || 'Could not load support tickets');
    } finally {
      setLoading(false);
    }
  }, [initialTicketId]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4000);
  };

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.fullName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.transactionRef || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, search]);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.id === selectedId) ?? filteredTickets[0] ?? null,
    [tickets, selectedId, filteredTickets]
  );

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${activeTicket.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: replyText.trim(),
          status: replyStatus,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Could not send reply');
      }
      const updated = json?.data?.ticket as SupportTicket;
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReplyText('');
      showNotice(
        updated.userId
          ? `Reply sent to ${updated.fullName} (in-app notification delivered).`
          : `Reply recorded on #${updated.ticketNumber}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Could not send reply');
    } finally {
      setSending(false);
    }
  };

  const handleUpdateTicket = async (
    ticketId: string,
    patch: { status?: SupportTicket['status']; priority?: SupportTicket['priority'] }
  ) => {
    setUpdatingMeta(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${ticketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Failed to update ticket');
      }
      const updated = json?.data?.ticket as SupportTicket;
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      showNotice(`Ticket #${updated.ticketNumber} updated.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to update ticket');
    } finally {
      setUpdatingMeta(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Delete failed');
      }
      setTickets((prev) => prev.filter((t) => t.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) setSelectedId(null);
      showNotice(`Deleted ticket #${deleteTarget.ticketNumber}.`);
      setDeleteTarget(null);
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const openCount = useMemo(
    () => tickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length,
    [tickets]
  );
  const txIssuesCount = useMemo(
    () =>
      tickets.filter(
        (t) =>
          (t.category === 'TRANSACTION_ISSUE' || t.category === 'PAYOUT' || t.category === 'DEPOSIT') &&
          t.status !== 'RESOLVED' &&
          t.status !== 'CLOSED'
      ).length,
    [tickets]
  );

  return (
    <PageReveal className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageHeader
          title="Support Desk"
          subtitle="Resolve customer transaction issues and reply directly to in-app support tickets"
        />
        <MorphActionButton
          variant="secondary"
          label="Refresh"
          successLabel="Synced"
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          onAction={loadTickets}
        />
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-destructive/35 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Open Queue
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-500">{openCount}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Needs operator action</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Transaction Issues
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{txIssuesCount}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Active deposit/payout disputes</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Total Tickets
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{tickets.length}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">App + Web submissions</p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Resolved
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-500">
            {tickets.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED').length}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Completed tickets</p>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-foreground text-background'
                  : 'bg-secondary text-muted-foreground hover:text-foreground'
              }`}
            >
              {st.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticket #, user, or tx ref…"
            className="pl-8 h-9 text-xs"
          />
        </div>
      </div>

      {/* Split Inbox */}
      {loading ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5 h-96 rounded-xl border border-border bg-card animate-pulse" />
          <div className="lg:col-span-7 h-96 rounded-xl border border-border bg-card animate-pulse" />
        </div>
      ) : filteredTickets.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title="No support tickets"
          description="Customer transaction issues and support messages from the wallet app and website will appear here."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-12 items-start">
          {/* Left: Ticket List */}
          <div className="lg:col-span-5 space-y-2 max-h-[680px] overflow-y-auto pr-1">
            {filteredTickets.map((t) => {
              const selected = activeTicket?.id === t.id;
              const latest = t.messages[t.messages.length - 1];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                    selected
                      ? 'border-emerald-500/60 bg-card shadow-sm'
                      : 'border-border bg-card/60 hover:bg-card'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-mono text-[11px] font-bold text-foreground">
                      #{t.ticketNumber}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {priorityBadge(t.priority)}
                      {statusBadge(t.status)}
                    </div>
                  </div>
                  <p className="text-xs font-bold text-foreground truncate">{t.subject}</p>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {t.fullName} · {t.category.replace(/_/g, ' ')}
                    {t.transactionRef ? ` · Ref ${t.transactionRef}` : ''}
                  </p>
                  {latest && (
                    <p className="text-[11px] text-muted-foreground/80 line-clamp-1 mt-1.5">
                      {latest.senderType === 'ADMIN' ? 'You: ' : ''}
                      {latest.body}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{t.source}</span>
                    <RelativeTime value={t.lastMessageAt} />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Active Conversation & Controls */}
          {activeTicket && (
            <Card className="lg:col-span-7 p-5 space-y-4">
              {/* Ticket Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-border pb-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-emerald-500">
                      #{activeTicket.ticketNumber}
                    </span>
                    {statusBadge(activeTicket.status)}
                    <Badge variant="secondary">{activeTicket.category.replace(/_/g, ' ')}</Badge>
                    <Badge variant="outline">{activeTicket.source}</Badge>
                  </div>
                  <h2 className="text-base font-bold text-foreground">{activeTicket.subject}</h2>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <UserIcon className="h-3 w-3" />
                      {activeTicket.fullName}
                    </span>
                    <a
                      href={`mailto:${activeTicket.email}`}
                      className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                    >
                      <Mail className="h-3 w-3" />
                      {activeTicket.email}
                    </a>
                    {activeTicket.userId && (
                      <Link
                        href={`/users/${activeTicket.userId}`}
                        className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                      >
                        <span>View User</span>
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>

                  {activeTicket.transactionRef && (
                    <div className="pt-1 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        TX REF: {activeTicket.transactionRef}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(activeTicket.transactionRef || '');
                          showNotice('Copied transaction reference.');
                        }}
                        className="text-muted-foreground hover:text-foreground cursor-pointer"
                        title="Copy reference"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <Link
                        href={`/transactions?ref=${encodeURIComponent(activeTicket.transactionRef)}`}
                        className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        Check Payouts →
                      </Link>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label="Ticket status"
                    value={activeTicket.status}
                    disabled={updatingMeta}
                    onChange={(e) =>
                      void handleUpdateTicket(activeTicket.id, {
                        status: e.target.value as SupportTicket['status'],
                      })
                    }
                    className="h-8 rounded-md border border-border bg-background px-2 text-[11px] font-mono font-bold text-foreground cursor-pointer"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Ticket priority"
                    value={activeTicket.priority}
                    disabled={updatingMeta}
                    onChange={(e) =>
                      void handleUpdateTicket(activeTicket.id, {
                        priority: e.target.value as SupportTicket['priority'],
                      })
                    }
                    className="h-8 rounded-md border border-border bg-background px-2 text-[11px] font-mono font-bold text-foreground cursor-pointer"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(activeTicket)}
                    aria-label="Delete ticket"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Message Thread */}
              <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                {activeTicket.messages.map((m) => {
                  const isAdmin = m.senderType === 'ADMIN';
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          isAdmin
                            ? 'bg-emerald-500/15 border border-emerald-500/30 text-foreground'
                            : 'bg-secondary border border-border text-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1 text-[10px] font-mono text-muted-foreground">
                          <span className="font-bold text-foreground">
                            {isAdmin ? `${m.senderName} (Admin)` : m.senderName}
                          </span>
                          <RelativeTime value={m.createdAt} />
                        </div>
                        <p className="whitespace-pre-line">{m.body}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Direct Reply Composer */}
              <form onSubmit={handleSendReply} className="border-t border-border pt-4 space-y-3">
                <textarea
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply directly to ${activeTicket.fullName}…`}
                  className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30 resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>Set status after reply:</span>
                    <select
                      value={replyStatus}
                      onChange={(e) => setReplyStatus(e.target.value as SupportTicket['status'])}
                      className="h-8 rounded-md border border-border bg-background px-2 text-[11px] font-mono font-bold text-foreground cursor-pointer"
                    >
                      <option value="WAITING_ON_USER">WAITING ON USER</option>
                      <option value="IN_PROGRESS">IN PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                    </select>
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={sending}
                    disabled={!replyText.trim()}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Send Reply</span>
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </div>
      )}

      <ConfirmActionModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Support Ticket?"
        description={`Permanently delete ticket #${deleteTarget?.ticketNumber} (${deleteTarget?.subject}) and its conversation history?`}
        confirmText="Delete"
        variant="destructive"
        isLoading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </PageReveal>
  );
}

export default function SupportAdminPage() {
  return (
    <Suspense fallback={<div className="h-96 rounded-xl border border-border bg-card animate-pulse" />}>
      <SupportDeskContent />
    </Suspense>
  );
}
