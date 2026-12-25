'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/skeleton';
import { ConfirmActionModal } from '@/components/ui/ConfirmActionModal';
import { PageReveal, MorphActionButton, RelativeTime } from '@/components/motion/primitives';
import {
  Briefcase,
  ExternalLink,
  Mail,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
  CheckCircle2,
  AlertCircle,
  Save,
} from 'lucide-react';

interface CareerPosition {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  compensation: string | null;
  description: string;
  requirements: string | null;
  status: 'OPEN' | 'DRAFT' | 'CLOSED';
  applicantCount: number;
  createdAt: string;
  updatedAt: string;
}

interface CareerApplication {
  id: string;
  positionId: string | null;
  position: {
    id: string;
    title: string;
    department: string;
    status: string;
  } | null;
  fullName: string;
  email: string;
  roleFocus: string | null;
  portfolioUrl: string | null;
  message: string | null;
  status: 'NEW' | 'REVIEWING' | 'INTERVIEWING' | 'HIRED' | 'ARCHIVED';
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

const APP_STATUSES: Array<CareerApplication['status']> = [
  'NEW',
  'REVIEWING',
  'INTERVIEWING',
  'HIRED',
  'ARCHIVED',
];

const POSITION_STATUSES: Array<CareerPosition['status']> = ['OPEN', 'DRAFT', 'CLOSED'];

const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'];

function appStatusBadge(status: CareerApplication['status']) {
  switch (status) {
    case 'NEW':
      return <Badge variant="warning" dot live>NEW</Badge>;
    case 'REVIEWING':
      return <Badge variant="default" dot>REVIEWING</Badge>;
    case 'INTERVIEWING':
      return <Badge variant="success" dot>INTERVIEWING</Badge>;
    case 'HIRED':
      return <Badge variant="success">HIRED</Badge>;
    case 'ARCHIVED':
      return <Badge variant="silver">ARCHIVED</Badge>;
  }
}

function posStatusBadge(status: CareerPosition['status']) {
  switch (status) {
    case 'OPEN':
      return <Badge variant="success" dot live>OPEN</Badge>;
    case 'DRAFT':
      return <Badge variant="warning" dot>DRAFT</Badge>;
    case 'CLOSED':
      return <Badge variant="silver">CLOSED</Badge>;
  }
}

const EMPTY_FORM = {
  title: '',
  department: 'Engineering',
  location: 'Remote (Nigeria / Global)',
  employmentType: 'Full-time',
  compensation: '',
  description: '',
  requirements: '',
  status: 'OPEN' as CareerPosition['status'],
};

export default function CareersAdminPage() {
  const [tab, setTab] = useState<'applications' | 'positions'>('applications');
  const [positions, setPositions] = useState<CareerPosition[]>([]);
  const [applications, setApplications] = useState<CareerApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'ALL' | CareerApplication['status']>('ALL');
  const [search, setSearch] = useState('');

  // Position editor modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPosition, setEditingPosition] = useState<CareerPosition | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [savingPosition, setSavingPosition] = useState(false);

  // Application inline notes state
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [savingAppId, setSavingAppId] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: 'position'; id: string; label: string } | { kind: 'application'; id: string; label: string } | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [posRes, appRes] = await Promise.all([
        fetch('/api/admin/careers/positions', { cache: 'no-store' }),
        fetch('/api/admin/careers/applications', { cache: 'no-store' }),
      ]);

      const posJson = await posRes.json().catch(() => null);
      const appJson = await appRes.json().catch(() => null);

      if (!posRes.ok || posJson?.success === false) {
        throw new Error(posJson?.error?.message || posJson?.message || 'Failed to load positions');
      }
      if (!appRes.ok || appJson?.success === false) {
        throw new Error(appJson?.error?.message || appJson?.message || 'Failed to load applications');
      }

      const posList: CareerPosition[] = posJson?.data?.positions || [];
      const appList: CareerApplication[] = appJson?.data?.applications || [];
      setPositions(posList);
      setApplications(appList);
      setNotesDraft(
        Object.fromEntries(appList.map((a) => [a.id, a.adminNotes || '']))
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to load careers data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4000);
  };

  // ─── POSITION CRUD ──────────────────────────────────────────────────────────

  const openCreateModal = () => {
    setEditingPosition(null);
    setForm(EMPTY_FORM);
    setEditorOpen(true);
  };

  const openEditModal = (pos: CareerPosition) => {
    setEditingPosition(pos);
    setForm({
      title: pos.title,
      department: pos.department,
      location: pos.location,
      employmentType: pos.employmentType,
      compensation: pos.compensation || '',
      description: pos.description,
      requirements: pos.requirements || '',
      status: pos.status,
    });
    setEditorOpen(true);
  };

  const handleSavePosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || form.description.trim().length < 10) {
      setError('Please enter a title and description (at least 10 characters).');
      return;
    }

    setSavingPosition(true);
    setError(null);

    try {
      const url = editingPosition
        ? `/api/admin/careers/positions/${editingPosition.id}`
        : '/api/admin/careers/positions';
      const method = editingPosition ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.trim(),
          department: form.department.trim() || 'Engineering',
          location: form.location.trim() || 'Remote (Nigeria / Global)',
          employmentType: form.employmentType,
          compensation: form.compensation.trim() || null,
          description: form.description.trim(),
          requirements: form.requirements.trim() || null,
          status: form.status,
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Could not save position');
      }

      const saved = json?.data?.position as CareerPosition;
      if (editingPosition) {
        setPositions((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        showNotice(`Updated "${saved.title}".`);
      } else {
        setPositions((prev) => [saved, ...prev]);
        showNotice(`Published "${saved.title}".`);
      }
      setEditorOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to save position');
    } finally {
      setSavingPosition(false);
    }
  };

  const handleQuickTogglePosition = async (pos: CareerPosition) => {
    const nextStatus: CareerPosition['status'] = pos.status === 'OPEN' ? 'CLOSED' : 'OPEN';
    setError(null);
    try {
      const res = await fetch(`/api/admin/careers/positions/${pos.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Failed to update status');
      }
      const updated = json?.data?.position as CareerPosition;
      setPositions((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showNotice(`"${updated.title}" marked as ${nextStatus}.`);
    } catch (err: any) {
      setError(err?.message || 'Could not update position status');
    }
  };

  // ─── APPLICATION UPDATES ────────────────────────────────────────────────────

  const handleUpdateApplication = async (
    id: string,
    patch: { status?: CareerApplication['status']; adminNotes?: string }
  ) => {
    setSavingAppId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/careers/applications/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Failed to update application');
      }
      const updated = json?.data?.application as CareerApplication;
      setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      showNotice(
        patch.status
          ? `Moved ${updated.fullName} to ${patch.status}.`
          : `Saved notes for ${updated.fullName}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Could not update application');
    } finally {
      setSavingAppId(null);
    }
  };

  // ─── DELETE HANDLER ─────────────────────────────────────────────────────────

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      const endpoint =
        deleteTarget.kind === 'position'
          ? `/api/admin/careers/positions/${deleteTarget.id}`
          : `/api/admin/careers/applications/${deleteTarget.id}`;

      const res = await fetch(endpoint, { method: 'DELETE' });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        throw new Error(json?.error?.message || json?.message || 'Delete failed');
      }

      if (deleteTarget.kind === 'position') {
        setPositions((prev) => prev.filter((p) => p.id !== deleteTarget.id));
        showNotice(`Deleted position "${deleteTarget.label}".`);
      } else {
        setApplications((prev) => prev.filter((a) => a.id !== deleteTarget.id));
        showNotice(`Removed submission from ${deleteTarget.label}.`);
      }
      setDeleteTarget(null);
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  // ─── DERIVED METRICS & FILTERING ────────────────────────────────────────────

  const openPositionsCount = useMemo(
    () => positions.filter((p) => p.status === 'OPEN').length,
    [positions]
  );
  const newAppsCount = useMemo(
    () => applications.filter((a) => a.status === 'NEW').length,
    [applications]
  );
  const interviewingCount = useMemo(
    () => applications.filter((a) => a.status === 'INTERVIEWING').length,
    [applications]
  );

  const filteredApplications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        (a.roleFocus || '').toLowerCase().includes(q) ||
        (a.position?.title || '').toLowerCase().includes(q) ||
        (a.message || '').toLowerCase().includes(q)
      );
    });
  }, [applications, statusFilter, search]);

  return (
    <PageReveal className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PageHeader
          title="Careers & Talent Network"
          subtitle="Publish open roles to kudi web and review candidate introductions"
        />
        <div className="flex items-center gap-2 shrink-0">
          <MorphActionButton
            variant="secondary"
            label="Refresh"
            successLabel="Synced"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            onAction={loadAll}
          />
          <Button variant="primary" size="sm" onClick={openCreateModal}>
            <Plus className="h-3.5 w-3.5" />
            <span>Publish Position</span>
          </Button>
        </div>
      </div>

      {/* Notices & Errors */}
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

      {/* Summary KPI Row */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Open Positions
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {openPositionsCount}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {positions.length} total roles
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Submissions
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {applications.length}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Direct + Talent Network
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            New / Unreviewed
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-500">
            {newAppsCount}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Awaiting triage
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Interviewing
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-500">
            {interviewingCount}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Active pipeline
          </p>
        </Card>
      </div>

      {/* Tab Switcher */}
      <div className="flex items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setTab('applications')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
            tab === 'applications'
              ? 'bg-foreground text-background'
              : 'bg-secondary text-muted-foreground hover:text-foreground'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>Applications ({applications.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('positions')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
            tab === 'positions'
              ? 'bg-foreground text-background'
              : 'bg-secondary text-muted-foreground hover:text-foreground'
          }`}
        >
          <Briefcase className="h-3.5 w-3.5" />
          <span>Open Positions ({positions.length})</span>
        </button>
      </div>

      {/* ─── TAB 1: APPLICATIONS ─── */}
      {tab === 'applications' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', ...APP_STATUSES] as const).map((st) => (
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
                  {st}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search candidates…"
                className="pl-8 h-9 text-xs"
              />
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="h-24 rounded-xl border border-border bg-card animate-pulse" />
              <div className="h-24 rounded-xl border border-border bg-card animate-pulse" />
            </div>
          ) : filteredApplications.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No candidate submissions yet"
              description="When people introduce themselves or apply on the Kudi Careers page, their profiles appear here."
            />
          ) : (
            <div className="space-y-3">
              {filteredApplications.map((app) => {
                const isExpanded = expandedAppId === app.id;
                const busy = savingAppId === app.id;
                return (
                  <Card key={app.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-foreground">{app.fullName}</h3>
                          {appStatusBadge(app.status)}
                          {app.position ? (
                            <Badge variant="outline">{app.position.title}</Badge>
                          ) : app.roleFocus ? (
                            <Badge variant="secondary">{app.roleFocus}</Badge>
                          ) : (
                            <Badge variant="silver">General Talent Network</Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <a
                            href={`mailto:${app.email}`}
                            className="inline-flex items-center gap-1 hover:text-foreground underline-offset-2 hover:underline"
                          >
                            <Mail className="h-3 w-3" />
                            <span>{app.email}</span>
                          </a>
                          {app.portfolioUrl && (
                            <a
                              href={app.portfolioUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span className="truncate max-w-[240px]">
                                {app.portfolioUrl.replace(/^https?:\/\//, '')}
                              </span>
                            </a>
                          )}
                          <span className="text-[11px]">
                            <RelativeTime value={app.createdAt} />
                          </span>
                        </div>

                        {app.message && (
                          <p className="pt-1 text-xs text-foreground/90 leading-relaxed whitespace-pre-line">
                            {app.message}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Status for ${app.fullName}`}
                          value={app.status}
                          disabled={busy}
                          onChange={(e) =>
                            void handleUpdateApplication(app.id, {
                              status: e.target.value as CareerApplication['status'],
                            })
                          }
                          className="h-8 rounded-md border border-border bg-background px-2 text-[11px] font-mono font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30 cursor-pointer"
                        >
                          {APP_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setExpandedAppId(isExpanded ? null : app.id)}
                        >
                          {isExpanded ? 'Hide Notes' : 'Notes'}
                        </Button>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'application',
                              id: app.id,
                              label: app.fullName,
                            })
                          }
                          aria-label={`Delete ${app.fullName}`}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-border pt-3 space-y-2">
                        <label className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                          Internal Review Notes
                        </label>
                        <textarea
                          rows={2}
                          value={notesDraft[app.id] ?? ''}
                          onChange={(e) =>
                            setNotesDraft((prev) => ({ ...prev, [app.id]: e.target.value }))
                          }
                          placeholder="Add interview feedback, next steps, or recruiter notes…"
                          className="w-full rounded-lg border border-border bg-background p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30"
                        />
                        <div className="flex justify-end">
                          <Button
                            variant="primary"
                            size="sm"
                            loading={busy}
                            onClick={() =>
                              void handleUpdateApplication(app.id, {
                                adminNotes: notesDraft[app.id] ?? '',
                              })
                            }
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>Save Notes</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── TAB 2: OPEN POSITIONS ─── */}
      {tab === 'positions' && (
        <div className="space-y-3">
          {loading ? (
            <div className="h-28 rounded-xl border border-border bg-card animate-pulse" />
          ) : positions.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No positions published yet"
              description="Publish your first open role and it will appear immediately on the Kudi Careers page."
              action={
                <Button variant="primary" size="sm" onClick={openCreateModal}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Publish Position</span>
                </Button>
              }
            />
          ) : (
            positions.map((pos) => (
              <Card key={pos.id} className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-foreground">{pos.title}</h3>
                      {posStatusBadge(pos.status)}
                      <Badge variant="secondary">{pos.department}</Badge>
                      <Badge variant="outline">
                        {pos.applicantCount} applicant{pos.applicantCount === 1 ? '' : 's'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {pos.location}
                      </span>
                      <span>· {pos.employmentType}</span>
                      {pos.compensation && (
                        <span className="font-semibold text-foreground">· {pos.compensation}</span>
                      )}
                      <span>
                        · Updated <RelativeTime value={pos.updatedAt} />
                      </span>
                    </div>

                    <p className="pt-1 text-xs text-muted-foreground leading-relaxed line-clamp-3 whitespace-pre-line">
                      {pos.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleQuickTogglePosition(pos)}
                    >
                      {pos.status === 'OPEN' ? 'Close' : 'Publish'}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => openEditModal(pos)}>
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setDeleteTarget({
                          kind: 'position',
                          id: pos.id,
                          label: pos.title,
                        })
                      }
                      aria-label={`Delete ${pos.title}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* ─── PUBLISH / EDIT POSITION MODAL ─── */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 animate-fade-in"
          onClick={() => !savingPosition && setEditorOpen(false)}
        >
          <div
            className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-border bg-popover p-5 sm:p-6 shadow-glow space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-base font-bold text-foreground">
                  {editingPosition ? 'Edit Position' : 'Publish Open Position'}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Positions set to OPEN appear live on the Kudi Careers page.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingPosition && setEditorOpen(false)}
                className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePosition} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">Role Title *</label>
                <Input
                  required
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="Senior React Native Engineer"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Department</label>
                  <Input
                    value={form.department}
                    onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                    placeholder="Engineering, Design, Operations…"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Location</label>
                  <Input
                    value={form.location}
                    onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                    placeholder="Remote (Nigeria / Global)"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Type</label>
                  <select
                    value={form.employmentType}
                    onChange={(e) => setForm((f) => ({ ...f, employmentType: e.target.value }))}
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30"
                  >
                    {EMPLOYMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, status: e.target.value as CareerPosition['status'] }))
                    }
                    className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs font-mono font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30"
                  >
                    {POSITION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Compensation</label>
                  <Input
                    value={form.compensation}
                    onChange={(e) => setForm((f) => ({ ...f, compensation: e.target.value }))}
                    placeholder="Optional (e.g. $4k–$6k/mo)"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">Role Description *</label>
                <textarea
                  required
                  rows={4}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Describe the impact, ownership, and day-to-day work for this role…"
                  className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30 resize-y"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">
                  Requirements (optional)
                </label>
                <textarea
                  rows={3}
                  value={form.requirements}
                  onChange={(e) => setForm((f) => ({ ...f, requirements: e.target.value }))}
                  placeholder="Key skills, experience, or traits we look for…"
                  className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/30 resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditorOpen(false)}
                  disabled={savingPosition}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" loading={savingPosition}>
                  {editingPosition ? 'Save Changes' : 'Publish Position'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── DELETE CONFIRMATION MODAL ─── */}
      <ConfirmActionModal
        isOpen={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === 'position' ? 'Delete Open Position?' : 'Delete Application?'
        }
        description={
          deleteTarget?.kind === 'position'
            ? `Remove "${deleteTarget.label}" from Kudi Careers? Existing candidate submissions will be preserved.`
            : `Permanently delete the submission from ${deleteTarget?.label}? This cannot be undone.`
        }
        confirmText="Delete"
        variant="destructive"
        isLoading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </PageReveal>
  );
}
