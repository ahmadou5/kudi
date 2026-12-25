'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, TableSkeleton } from '@/components/ui/skeleton';
import {
  ModalDialog,
  MorphActionButton,
  PageReveal,
  RelativeTime,
  RollingNumber,
  SharedTabGroup,
  StaggerItem,
} from '@/components/motion/primitives';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Mail,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';

interface EarlyAccessSignup {
  id: string;
  email: string;
  fullName: string | null;
  platform: 'ANDROID' | 'IOS' | 'BOTH' | string;
  source: string;
  status: 'WAITLISTED' | 'INVITED' | 'ACTIVE' | string;
  notes: string | null;
  lastEmailedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EarlyAccessSummary {
  total: number;
  waitlisted: number;
  invited: number;
  active: number;
  android: number;
  ios: number;
}

interface EmailCampaignRecord {
  id: string;
  subject: string;
  body: string;
  audience: string;
  targeted: number;
  sent: number;
  failed: number;
  markInvited: boolean;
  sentAt: string;
}

type StatusFilter = 'ALL' | 'WAITLISTED' | 'INVITED' | 'ACTIVE';
type PlatformFilter = 'ALL' | 'ANDROID' | 'IOS' | 'BOTH';

export default function EarlyAccessPage() {
  const [signups, setSignups] = useState<EarlyAccessSignup[]>([]);
  const [summary, setSummary] = useState<EarlyAccessSummary>({
    total: 0,
    waitlisted: 0,
    invited: 0,
    active: 0,
    android: 0,
    ios: 0,
  });
  const [emailHistory, setEmailHistory] = useState<EmailCampaignRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Email composer modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [emailAudience, setEmailAudience] = useState<string>('ALL');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [markInvited, setMarkInvited] = useState(false);

  const loadData = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/early-access', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        throw new Error(json?.message || `Failed to load early access list (${res.status})`);
      }
      const payload = json?.data || {};
      setSignups(Array.isArray(payload.signups) ? payload.signups : []);
      if (payload.summary) setSummary(payload.summary);
      setEmailHistory(Array.isArray(payload.emailHistory) ? payload.emailHistory : []);
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load early access signups');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return signups.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (platformFilter !== 'ALL' && s.platform !== platformFilter) return false;
      if (!q) return true;
      return (
        s.email.toLowerCase().includes(q) ||
        (s.fullName || '').toLowerCase().includes(q) ||
        s.platform.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q)
      );
    });
  }, [signups, search, statusFilter, platformFilter]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((s) => selectedIds.has(s.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((s) => s.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStatusChange = async (id: string, nextStatus: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/early-access/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        throw new Error(json?.message || 'Failed to update status');
      }
      await loadData();
      setNotice(`Updated status to ${nextStatus}`);
      setTimeout(() => setNotice(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update signup');
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/admin/early-access/${id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        throw new Error(json?.message || 'Failed to delete signup');
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await loadData();
      setNotice('Removed early access entry');
      setTimeout(() => setNotice(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete signup');
    }
  };

  const handleExportCsv = () => {
    const rows = [
      ['Email', 'Full Name', 'Platform', 'Status', 'Source', 'Last Emailed', 'Signed Up'],
      ...filtered.map((s) => [
        s.email,
        s.fullName || '',
        s.platform,
        s.status,
        s.source,
        s.lastEmailedAt || '',
        s.createdAt,
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kudi-early-access-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openComposer = () => {
    setEmailAudience(selectedIds.size > 0 ? 'SELECTED' : 'ALL');
    setComposerOpen(true);
  };

  const handleSendEmailUpdate = async (): Promise<boolean> => {
    if (!emailSubject.trim() || !emailBody.trim()) {
      setError('Please provide both an email subject and message body.');
      return false;
    }
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        subject: emailSubject.trim(),
        body: emailBody.trim(),
        markInvited,
      };
      if (emailAudience === 'SELECTED' && selectedIds.size > 0) {
        payload.recipientIds = Array.from(selectedIds);
      } else {
        payload.audience = emailAudience === 'SELECTED' ? 'ALL' : emailAudience;
      }

      const res = await fetch('/api/admin/early-access/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        throw new Error(json?.message || 'Failed to send email update');
      }

      await loadData();
      setNotice(json?.message || 'Email update dispatched.');
      setEmailSubject('');
      setEmailBody('');
      setMarkInvited(false);
      setTimeout(() => {
        setComposerOpen(false);
      }, 700);
      setTimeout(() => setNotice(null), 6000);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send email update');
      return false;
    }
  };

  const statusBadgeVariant = (status: string) => {
    if (status === 'ACTIVE') return 'success';
    if (status === 'INVITED') return 'info';
    return 'warning';
  };

  return (
    <PageReveal className="space-y-6">
      <PageHeader
        title="Early Access Waitlist"
        subtitle="Review users who requested early access and send release updates directly to their inbox"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <MorphActionButton
              variant="outline"
              label="Refresh"
              successLabel="Synced"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onAction={loadData}
            />
            <Button
              variant="primary"
              size="sm"
              onClick={openComposer}
              disabled={signups.length === 0}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>
                {selectedIds.size > 0
                  ? `Email Selected (${selectedIds.size})`
                  : 'Send Email Update'}
              </span>
            </Button>
          </div>
        }
      />

      {notice && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/35 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StaggerItem index={0}>
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="uppercase tracking-wider font-mono text-[10px]">Total Signups</span>
              <Users className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-foreground">
              <RollingNumber value={String(summary.total)} />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              All unique waitlist emails
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem index={1}>
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="uppercase tracking-wider font-mono text-[10px]">Waitlisted</span>
              <Sparkles className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-foreground">
              <RollingNumber value={String(summary.waitlisted)} />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Waiting for first invite
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem index={2}>
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="uppercase tracking-wider font-mono text-[10px]">Invited / Active</span>
              <Mail className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-foreground">
              <RollingNumber value={String(summary.invited + summary.active)} />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {summary.invited} invited · {summary.active} active
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem index={3}>
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="uppercase tracking-wider font-mono text-[10px]">Platform Demand</span>
              <Smartphone className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-foreground">
              {summary.android} / {summary.ios}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Android vs iOS interest
            </p>
          </Card>
        </StaggerItem>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by email, name, or platform..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SharedTabGroup
              layoutId="ea-status-filter"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'WAITLISTED', label: 'Waitlisted' },
                { value: 'INVITED', label: 'Invited' },
                { value: 'ACTIVE', label: 'Active' },
              ]}
            />
            <SharedTabGroup
              layoutId="ea-platform-filter"
              value={platformFilter}
              onChange={setPlatformFilter}
              options={[
                { value: 'ALL', label: 'All OS' },
                { value: 'ANDROID', label: 'Android' },
                { value: 'IOS', label: 'iOS' },
                { value: 'BOTH', label: 'Both' },
              ]}
            />
          </div>
        </div>
      </Card>

      {/* Signups Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-4">
            <TableSkeleton rows={5} />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title="No early access signups yet"
            description="When visitors submit the Early Access form on the landing or download page, their email and platform preference will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all signups"
                      className="h-3.5 w-3.5 rounded border-border accent-emerald-500 cursor-pointer"
                    />
                  </th>
                  <th className="px-4 py-3">Subscriber</th>
                  <th className="px-4 py-3">Platform</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Emailed</th>
                  <th className="px-4 py-3">Signed Up</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors hover:bg-muted/30 ${
                        checked ? 'bg-emerald-500/5' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(item.id)}
                          aria-label={`Select ${item.email}`}
                          className="h-3.5 w-3.5 rounded border-border accent-emerald-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-foreground">{item.email}</div>
                        {item.fullName && (
                          <div className="text-[11px] text-muted-foreground">{item.fullName}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{item.platform}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={statusBadgeVariant(item.status) as any}>
                          {item.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {item.lastEmailedAt ? (
                          <RelativeTime value={item.lastEmailedAt} />
                        ) : (
                          <span className="font-mono text-[11px]">Never</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <RelativeTime value={item.createdAt} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {item.status !== 'INVITED' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleStatusChange(item.id, 'INVITED')}
                            >
                              Mark Invited
                            </Button>
                          )}
                          {item.status !== 'ACTIVE' && (
                            <Button
                              variant="success"
                              size="sm"
                              onClick={() => void handleStatusChange(item.id, 'ACTIVE')}
                            >
                              Active
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${item.email}`}
                            onClick={() => void handleDelete(item.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Sent Email Update History */}
      {emailHistory.length > 0 && (
        <Card className="p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-foreground">Recent Email Updates</h2>
            <p className="text-[11px] text-muted-foreground">
              History of product updates and invites sent to your early access list
            </p>
          </div>
          <div className="divide-y divide-border">
            {emailHistory.slice(0, 10).map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">{item.subject}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{item.body}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline">{item.audience}</Badge>
                  <Badge variant={item.sent > 0 ? 'success' : 'warning'}>
                    {item.sent}/{item.targeted} sent
                  </Badge>
                  <RelativeTime value={item.sentAt} className="text-[11px] text-muted-foreground" />
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Email Update Composer Modal */}
      <ModalDialog
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        title="Send Early Access Email Update"
        subtitle="Compose a product update or release invite and deliver it to your waitlist"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setComposerOpen(false)}>
              Cancel
            </Button>
            <MorphActionButton
              variant="primary"
              label="Send Update"
              successLabel="Sent"
              icon={<Send className="h-3.5 w-3.5" />}
              onAction={handleSendEmailUpdate}
            />
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
              Recipients
            </label>
            <select
              value={emailAudience}
              onChange={(e) => setEmailAudience(e.target.value)}
              className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {selectedIds.size > 0 && (
                <option value="SELECTED">Selected subscribers ({selectedIds.size})</option>
              )}
              <option value="ALL">All early access subscribers ({summary.total})</option>
              <option value="WAITLISTED">Waitlisted only ({summary.waitlisted})</option>
              <option value="INVITED">Invited only ({summary.invited})</option>
              <option value="ANDROID">Android interested ({summary.android})</option>
              <option value="IOS">iOS interested ({summary.ios})</option>
            </select>
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
              Subject
            </label>
            <Input
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              placeholder="Kudi Android Early Access is live!"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
              Message
            </label>
            <textarea
              rows={6}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder="Write your release update, APK download link, or TestFlight instructions..."
              className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={markInvited}
              onChange={(e) => setMarkInvited(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border accent-emerald-500"
            />
            <span>Automatically mark emailed recipients as Invited</span>
          </label>
        </div>
      </ModalDialog>
    </PageReveal>
  );
}

