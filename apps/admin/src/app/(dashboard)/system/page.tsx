'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/skeleton';
import {
  MorphActionButton,
  PageReveal,
  RollingNumber,
  SPRING_INTERACTIVE,
  STAGGER_STEP_S,
  SharedTabGroup,
  StaggerItem,
  ToggleSwitch,
} from '@/components/motion/primitives';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  GitBranch,
  GitCommit,
  HardDrive,
  Maximize2,
  Minimize2,
  RefreshCw,
  Rocket,
  Search,
  Server,
  SlidersHorizontal,
  Terminal,
  XCircle,
} from 'lucide-react';

interface Pm2Process {
  name: string;
  pmId: number | null;
  status: string;
  pid: number | null;
  uptimeMs: number | null;
  startedAt: string | null;
  restarts: number;
  cpuPercent: number;
  memoryBytes: number;
  isKudi?: boolean;
}

interface HostProcess {
  pid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  memoryBytes: number;
  command: string;
}

interface WorkerHeartbeat {
  id: string;
  role: string;
  hostname: string | null;
  pid: number | null;
  updatedAt: string;
  ageSeconds: number;
  healthy: boolean;
}

interface DeploymentRecord {
  commitSha: string;
  shortSha: string;
  branch: string;
  author: string;
  message: string;
  source: string;
  runUrl: string | null;
  deployedAt: string;
  durationSeconds: number | null;
  nodeVersion: string | null;
}

interface SystemStatusResponse {
  success: boolean;
  timestamp: string;
  api: {
    status: string;
    pid: number;
    nodeVersion: string;
    nodeEnv: string;
    hostname: string;
    port?: string;
    apiBaseUrl?: string | null;
    activePaymentProvider?: string;
    redisEnabled?: boolean;
    startedAt?: string;
    uptimeSeconds: number;
    memoryRssBytes: number;
    memoryHeapUsedBytes: number;
    memoryHeapTotalBytes: number;
  };
  dependencies: {
    database: { healthy: boolean; latencyMs: number | null };
    redis: { healthy: boolean; latencyMs: number | null };
  };
  host: {
    platform: string;
    arch: string;
    cpuCount: number;
    loadAvg1m: number;
    loadAvg5m: number;
    loadAvg15m: number;
    uptimeSeconds: number;
    memoryTotalBytes: number;
    memoryUsedBytes: number;
    memoryFreeBytes: number;
    memoryUsedPercent: number;
    disk: {
      totalBytes: number;
      usedBytes: number;
      availableBytes: number;
      usedPercent: number;
    } | null;
  };
  deployment?: {
    current: DeploymentRecord | null;
    history: DeploymentRecord[];
    artifacts: {
      apiBuiltAt: string | null;
      apiBundleBytes: number | null;
      workerBuiltAt: string | null;
      workerBundleBytes: number | null;
    };
  };
  dbPulse?: {
    usersCount: number;
    deposits24h: number;
    payouts24h: number;
    conversions24h: number;
    openAlerts: number;
  } | null;
  pm2: {
    available: boolean;
    processes: Pm2Process[];
  };
  vpsProjects?: {
    available: boolean;
    processes: Pm2Process[];
    topHostProcesses: HostProcess[];
  };
  heartbeats: WorkerHeartbeat[];
}

interface SystemLogsResponse {
  success: boolean;
  service: 'kudi-api' | 'kudi-worker';
  stream: 'out' | 'error';
  level?: 'all' | 'error' | 'warn';
  fileName: string;
  exists: boolean;
  fileSizeBytes: number;
  updatedAt: string | null;
  lineCount: number;
  lines: string[];
}

type PollIntervalOption = 'off' | '5' | '15' | '30';
type SectionKey = 'deployments' | 'pulse' | 'processes' | 'vpsProjects' | 'logs';

const DEFAULT_SECTIONS: Record<SectionKey, boolean> = {
  deployments: true,
  pulse: true,
  processes: true,
  vpsProjects: true,
  logs: true,
};

const SECTIONS_STORAGE_KEY = 'kudi-admin-system-sections-v1';

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds < 0) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatTimeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (!Number.isFinite(diffSec)) return '—';
  return `${formatDuration(diffSec)} ago`;
}

export default function SystemHealthPage() {
  const [status, setStatus] = useState<SystemStatusResponse | null>(null);
  const [logs, setLogs] = useState<SystemLogsResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [pollInterval, setPollInterval] = useState<PollIntervalOption>('5');
  const [sections, setSections] = useState<Record<SectionKey, boolean>>(DEFAULT_SECTIONS);
  const [showCustomize, setShowCustomize] = useState(false);
  const [showAllDeploys, setShowAllDeploys] = useState(false);
  const [vpsViewTab, setVpsViewTab] = useState<'pm2' | 'host'>('pm2');

  const [service, setService] = useState<'kudi-api' | 'kudi-worker'>('kudi-api');
  const [stream, setStream] = useState<'out' | 'error'>('out');
  const [logLevel, setLogLevel] = useState<'all' | 'error' | 'warn'>('all');
  const [lineLimit, setLineLimit] = useState<number>(200);
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [wrapLines, setWrapLines] = useState(true);
  const [expandedLogs, setExpandedLogs] = useState(false);

  const logContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SECTIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          setSections({ ...DEFAULT_SECTIONS, ...parsed });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleSection = (key: SectionKey) => {
    setSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(SECTIONS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const fetchStatus = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/system/status', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Failed to load system status (${res.status})`);
      }
      setStatus(data);
      setStatusError(null);
      return true;
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to fetch server status');
      return false;
    }
  }, []);

  const fetchLogs = useCallback(async (): Promise<boolean> => {
    try {
      const params = new URLSearchParams({
        service,
        stream,
        level: logLevel,
        lines: String(lineLimit),
      });
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/admin/system/logs?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Failed to load logs (${res.status})`);
      }
      setLogs(data);
      setLogsError(null);
      return true;
    } catch (err: any) {
      setLogsError(err?.message || 'Unable to fetch server logs');
      return false;
    }
  }, [service, stream, logLevel, lineLimit, search]);

  const refreshAll = useCallback(async (): Promise<boolean> => {
    setRefreshing(true);
    const [okStatus, okLogs] = await Promise.all([fetchStatus(), fetchLogs()]);
    setLoading(false);
    setRefreshing(false);
    return okStatus && okLogs;
  }, [fetchStatus, fetchLogs]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (pollInterval === 'off') return;
    const ms = Number(pollInterval) * 1000;
    const timer = setInterval(() => {
      void fetchStatus();
      if (sections.logs) void fetchLogs();
    }, ms);
    return () => clearInterval(timer);
  }, [pollInterval, sections.logs, fetchStatus, fetchLogs]);

  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs?.lines, autoScroll]);

  const handleCopyLogs = async (): Promise<boolean> => {
    if (!logs?.lines?.length) return false;
    await navigator.clipboard.writeText(logs.lines.join('\n'));
    return true;
  };

  const handleDownloadLogs = () => {
    if (!logs?.lines?.length) return;
    const blob = new Blob([logs.lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = logs.fileName || `${service}-${stream}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const primaryHeartbeat =
    status?.heartbeats?.find((hb) => hb.id === 'worker-main') ||
    status?.heartbeats?.find((hb) => hb.healthy) ||
    status?.heartbeats?.[0] ||
    null;

  const currentDeploy = status?.deployment?.current ?? null;
  const deployHistory = status?.deployment?.history ?? [];
  const visibleDeploys = showAllDeploys ? deployHistory : deployHistory.slice(0, 5);

  return (
    <PageReveal className="space-y-6">
      {/* Header & Flexible Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <PageHeader
          title="Server Health & Deployments"
          subtitle="Live VPS telemetry, deployment history & timestamps, PM2 processes, and real-time logs"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <SharedTabGroup
            layoutId="sys-poll-interval"
            value={pollInterval}
            onChange={setPollInterval}
            options={[
              { value: 'off', label: 'Paused' },
              { value: '5', label: '5s' },
              { value: '15', label: '15s' },
              { value: '30', label: '30s' },
            ]}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowCustomize((prev) => !prev)}
          >
            <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
            Panels
          </Button>
          <MorphActionButton
            label="Refresh"
            successLabel="Synced"
            retryLabel="Retry"
            icon={<RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />}
            onAction={refreshAll}
          />
        </div>
      </div>

      {/* Collapsible Panel Customizer */}
      <AnimatePresence initial={false}>
        {showCustomize && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING_INTERACTIVE}
            className="overflow-hidden"
          >
            <Card className="p-4 flex flex-wrap items-center justify-between gap-4 border-white/15 bg-white/[0.03]">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Visible Dashboard Panels
              </span>
              <div className="flex flex-wrap items-center gap-5">
                {(
                  [
                    { key: 'deployments', label: 'Deployments & Builds' },
                    { key: 'pulse', label: 'Runtime & DB Pulse' },
                    { key: 'processes', label: 'PM2 & Heartbeats' },
                    { key: 'vpsProjects', label: 'VPS Projects & RAM' },
                    { key: 'logs', label: 'Live Logs' },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="inline-flex items-center gap-2 text-xs text-zinc-200">
                    <span>{item.label}</span>
                    <ToggleSwitch
                      checked={sections[item.key]}
                      onChange={() => toggleSection(item.key)}
                      label={`Toggle ${item.label}`}
                    />
                  </div>
                ))}
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {statusError && (
        <Card className="border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{statusError}</span>
          </div>
        </Card>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StaggerItem index={0}>
          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                API Server
              </span>
              <Server className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xl font-semibold text-white">
                {loading ? 'Loading…' : status ? 'Online' : 'Unreachable'}
              </span>
              {status && <Badge variant="success">{status.api.nodeEnv}</Badge>}
            </div>
            <p className="text-xs text-zinc-400">
              {status
                ? `Up ${formatDuration(status.api.uptimeSeconds)} · RSS ${formatBytes(status.api.memoryRssBytes)} · ${status.api.nodeVersion}`
                : 'Waiting for response'}
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem index={1}>
          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Database & Redis
              </span>
              <Database className="h-4 w-4 text-sky-400" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={status?.dependencies.database.healthy ? 'success' : 'destructive'}>
                DB{' '}
                {status?.dependencies.database.healthy
                  ? `${status.dependencies.database.latencyMs}ms`
                  : 'Down'}
              </Badge>
              <Badge variant={status?.dependencies.redis.healthy ? 'success' : 'warning'}>
                Redis{' '}
                {status?.dependencies.redis.healthy
                  ? `${status.dependencies.redis.latencyMs}ms`
                  : 'Offline'}
              </Badge>
            </div>
            <p className="text-xs text-zinc-400">
              {status ? `Host: ${status.api.hostname} · Port ${status.api.port ?? '4000'}` : 'Checking dependencies…'}
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem index={2}>
          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Worker Heartbeat
              </span>
              <Activity className="h-4 w-4 text-violet-400" />
            </div>
            <div className="flex items-center gap-2">
              {primaryHeartbeat?.healthy ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              ) : (
                <XCircle className="h-5 w-5 text-amber-400" />
              )}
              <span className="text-xl font-semibold text-white">
                {primaryHeartbeat
                  ? primaryHeartbeat.healthy
                    ? 'Healthy'
                    : 'Stale'
                  : 'No Data'}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              {primaryHeartbeat
                ? `Last beat ${formatDuration(primaryHeartbeat.ageSeconds)} ago · ${formatTimestamp(primaryHeartbeat.updatedAt)}`
                : 'Waiting for worker heartbeat'}
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem index={3}>
          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                VPS Resources
              </span>
              <HardDrive className="h-4 w-4 text-amber-400" />
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-xl font-semibold text-white">
                {status ? (
                  <RollingNumber value={`${status.host.memoryUsedPercent}% RAM`} />
                ) : (
                  '—'
                )}
              </span>
              {status?.host.disk && (
                <span className="text-sm text-zinc-400">
                  <RollingNumber value={`${status.host.disk.usedPercent}% Disk`} />
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              {status
                ? `Load ${status.host.loadAvg1m} / ${status.host.loadAvg5m} (${status.host.cpuCount} vCPU) · ${formatBytes(status.host.disk?.availableBytes)} free`
                : 'Loading host metrics…'}
            </p>
          </Card>
        </StaggerItem>
      </div>

      {/* Deployments & Build Timestamps */}
      <AnimatePresence initial={false}>
        {sections.deployments && (
          <motion.div
            key="panel-deployments"
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_INTERACTIVE}
          >
            <Card className="p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Rocket className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">Deployments & Build Timestamps</h2>
                  {currentDeploy?.branch && (
                    <Badge variant="outline" className="font-mono text-[11px]">
                      <GitBranch className="mr-1 h-3 w-3" />
                      {currentDeploy.branch}
                    </Badge>
                  )}
                </div>
                {currentDeploy?.runUrl && (
                  <a
                    href={currentDeploy.runUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
                  >
                    <span>View GitHub Run</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              {/* Active Release + Artifact Timestamps */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-2 lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Current Live Release
                    </span>
                    {currentDeploy && (
                      <Badge variant={currentDeploy.source === 'github-actions' ? 'success' : 'secondary'}>
                        {currentDeploy.source}
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm font-medium text-white">
                    {currentDeploy?.message || 'Running latest VPS build'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
                    {currentDeploy?.shortSha && (
                      <span className="inline-flex items-center gap-1 font-mono text-zinc-200">
                        <GitCommit className="h-3.5 w-3.5 text-emerald-400" />
                        {currentDeploy.shortSha}
                      </span>
                    )}
                    {currentDeploy?.author && <span>by {currentDeploy.author}</span>}
                    {currentDeploy?.deployedAt && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-zinc-500" />
                        {formatTimestamp(currentDeploy.deployedAt)} ({formatTimeAgo(currentDeploy.deployedAt)})
                      </span>
                    )}
                    {currentDeploy?.durationSeconds != null && (
                      <span>Build: {currentDeploy.durationSeconds}s</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-2.5 text-xs">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Compiled Artifacts
                  </span>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-zinc-300">api/dist/server.js</span>
                    <span className="text-zinc-400">
                      {formatBytes(status?.deployment?.artifacts.apiBundleBytes)}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 -mt-1.5">
                    Built: {formatTimestamp(status?.deployment?.artifacts.apiBuiltAt)}
                  </p>
                  <div className="flex items-center justify-between pt-1 border-t border-white/5">
                    <span className="font-mono text-zinc-300">worker/dist/index.js</span>
                    <span className="text-zinc-400">
                      {formatBytes(status?.deployment?.artifacts.workerBundleBytes)}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 -mt-1.5">
                    Built: {formatTimestamp(status?.deployment?.artifacts.workerBuiltAt)}
                  </p>
                </div>
              </div>

              {/* Deployment History Table */}
              {visibleDeploys.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-400">
                      Recent Deployment History ({deployHistory.length})
                    </span>
                    {deployHistory.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setShowAllDeploys((prev) => !prev)}
                        className="text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        {showAllDeploys ? 'Show fewer' : `Show all ${deployHistory.length}`}
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-500">
                          <th className="py-2 pr-4">Commit</th>
                          <th className="py-2 pr-4">Message</th>
                          <th className="py-2 pr-4">Source</th>
                          <th className="py-2 pr-4">Author</th>
                          <th className="py-2 pr-4">Duration</th>
                          <th className="py-2">Deployed At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {visibleDeploys.map((dep, idx) => (
                          <motion.tr
                            key={`${dep.deployedAt}-${dep.shortSha}-${idx}`}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ ...SPRING_INTERACTIVE, delay: idx * STAGGER_STEP_S }}
                            className="text-zinc-300"
                          >
                            <td className="py-2 pr-4 font-mono text-white">
                              {dep.runUrl ? (
                                <a
                                  href={dep.runUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                                >
                                  {dep.shortSha || 'run'}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                dep.shortSha || '—'
                              )}
                            </td>
                            <td className="py-2 pr-4 max-w-xs truncate text-zinc-200">
                              {dep.message || '—'}
                            </td>
                            <td className="py-2 pr-4">
                              <Badge variant="outline">{dep.source}</Badge>
                            </td>
                            <td className="py-2 pr-4 text-zinc-400">{dep.author || '—'}</td>
                            <td className="py-2 pr-4 font-mono text-zinc-400">
                              {dep.durationSeconds != null ? `${dep.durationSeconds}s` : '—'}
                            </td>
                            <td className="py-2 text-zinc-400 whitespace-nowrap">
                              {formatTimestamp(dep.deployedAt)}
                            </td>
                          </motion.tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Runtime & 24h DB Pulse */}
      <AnimatePresence initial={false}>
        {sections.pulse && (
          <motion.div
            key="panel-pulse"
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_INTERACTIVE}
          >
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Runtime Environment & 24h Platform Pulse</h2>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                  {status?.api.activePaymentProvider && (
                    <Badge variant="secondary">Rail: {status.api.activePaymentProvider}</Badge>
                  )}
                  {status?.api.startedAt && (
                    <span>API Booted: {formatTimestamp(status.api.startedAt)}</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {[
                  { label: 'Total Users', value: status?.dbPulse?.usersCount ?? 0 },
                  { label: '24h Deposits', value: status?.dbPulse?.deposits24h ?? 0 },
                  { label: '24h Payouts', value: status?.dbPulse?.payouts24h ?? 0 },
                  { label: '24h FX Converts', value: status?.dbPulse?.conversions24h ?? 0 },
                  { label: 'Open Alerts', value: status?.dbPulse?.openAlerts ?? 0 },
                ].map((metric, idx) => (
                  <StaggerItem key={metric.label} index={idx}>
                    <div className="rounded-xl border border-white/10 bg-black/30 p-3.5">
                      <p className="text-[11px] uppercase tracking-wider text-zinc-400">
                        {metric.label}
                      </p>
                      <p className="mt-1 text-xl font-semibold text-white">
                        <RollingNumber value={metric.value.toLocaleString()} />
                      </p>
                    </div>
                  </StaggerItem>
                ))}
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PM2 Processes & Worker Heartbeats */}
      <AnimatePresence initial={false}>
        {sections.processes && (
          <motion.div
            key="panel-processes"
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_INTERACTIVE}
          >
            <Card className="p-5 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-zinc-400" />
                  <h2 className="text-sm font-semibold text-white">PM2 Processes & Worker Heartbeats</h2>
                </div>
                {status?.timestamp && (
                  <span className="text-xs text-zinc-500">
                    Snapshot: {formatTimestamp(status.timestamp)}
                  </span>
                )}
              </div>

              {status?.pm2.available && status.pm2.processes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-zinc-400">
                        <th className="py-2 pr-4">Process</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">PID</th>
                        <th className="py-2 pr-4">Uptime</th>
                        <th className="py-2 pr-4">Started At</th>
                        <th className="py-2 pr-4">Restarts</th>
                        <th className="py-2 pr-4">CPU</th>
                        <th className="py-2">Memory</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {status.pm2.processes.map((proc) => (
                        <tr key={proc.name} className="text-zinc-200">
                          <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-white">
                            {proc.name}
                          </td>
                          <td className="py-2.5 pr-4">
                            <Badge variant={proc.status === 'online' ? 'success' : 'destructive'}>
                              {proc.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-xs text-zinc-400">
                            {proc.pid ?? '—'}
                          </td>
                          <td className="py-2.5 pr-4 text-xs">
                            {proc.uptimeMs !== null ? formatDuration(proc.uptimeMs / 1000) : '—'}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-zinc-400 whitespace-nowrap">
                            {formatTimestamp(proc.startedAt)}
                          </td>
                          <td className="py-2.5 pr-4 text-xs">{proc.restarts}</td>
                          <td className="py-2.5 pr-4 text-xs">{proc.cpuPercent}%</td>
                          <td className="py-2.5 text-xs">{formatBytes(proc.memoryBytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">
                  PM2 process metrics appear automatically when the API runs under PM2 on the VPS.
                </p>
              )}

              {status?.heartbeats && status.heartbeats.length > 0 && (
                <div className="border-t border-white/10 pt-4 space-y-2">
                  <span className="text-xs font-medium text-zinc-400">
                    Recorded Worker Heartbeats ({status.heartbeats.length})
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {status.heartbeats.map((hb) => (
                      <div
                        key={hb.id}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono font-medium text-white">{hb.id}</p>
                          <p className="text-[11px] text-zinc-500">
                            {formatTimestamp(hb.updatedAt)} · PID {hb.pid ?? '—'}
                          </p>
                        </div>
                        <Badge variant={hb.healthy ? 'success' : 'warning'}>
                          {formatDuration(hb.ageSeconds)} ago
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dedicated VPS Projects & Memory Breakdown */}
      <AnimatePresence initial={false}>
        {sections.vpsProjects && (
          <motion.div
            key="panel-vps-projects"
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_INTERACTIVE}
          >
            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-amber-400" />
                  <h2 className="text-sm font-semibold text-white">
                    VPS Projects & Memory Consumption
                  </h2>
                  {status?.vpsProjects?.processes && (
                    <Badge variant="outline">
                      {status.vpsProjects.processes.length} PM2 apps
                    </Badge>
                  )}
                </div>
                <SharedTabGroup
                  layoutId="sys-vps-projects-tab"
                  value={vpsViewTab}
                  onChange={setVpsViewTab}
                  options={[
                    {
                      value: 'pm2',
                      label: `All PM2 Projects (${status?.vpsProjects?.processes.length ?? 0})`,
                    },
                    {
                      value: 'host',
                      label: `Top Real RAM Processes (${status?.vpsProjects?.topHostProcesses.length ?? 0})`,
                    },
                  ]}
                />
              </div>

              {vpsViewTab === 'pm2' ? (
                status?.vpsProjects?.processes && status.vpsProjects.processes.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                          <th className="py-2 pr-4">Project</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4">Uptime</th>
                          <th className="py-2 pr-4">Restarts</th>
                          <th className="py-2 pr-4">CPU</th>
                          <th className="py-2 pr-4">Memory</th>
                          <th className="py-2 w-40">Share of VPS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {status.vpsProjects.processes.map((proc) => {
                          const totalMem = status.host.memoryTotalBytes || 1;
                          const pct = Math.min(100, Math.round((proc.memoryBytes / totalMem) * 1000) / 10);
                          return (
                            <tr
                              key={`${proc.pmId}-${proc.name}`}
                              className={proc.isKudi ? 'bg-emerald-500/[0.06] text-white' : 'text-zinc-300'}
                            >
                              <td className="py-2 pr-4 font-mono font-medium">
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{proc.name}</span>
                                  {proc.isKudi && <Badge variant="success">Kudi</Badge>}
                                </span>
                              </td>
                              <td className="py-2 pr-4">
                                <Badge variant={proc.status === 'online' ? 'success' : 'destructive'}>
                                  {proc.status}
                                </Badge>
                              </td>
                              <td className="py-2 pr-4 text-zinc-400">
                                {proc.uptimeMs !== null ? formatDuration(proc.uptimeMs / 1000) : '—'}
                              </td>
                              <td className="py-2 pr-4 text-zinc-400">{proc.restarts}</td>
                              <td className="py-2 pr-4 text-zinc-400">{proc.cpuPercent}%</td>
                              <td className="py-2 pr-4 font-mono text-white">
                                {formatBytes(proc.memoryBytes)}
                              </td>
                              <td className="py-2">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                                    <div
                                      style={{ width: `${Math.max(2, pct * 4)}%` }}
                                      className={`h-full rounded-full ${
                                        proc.isKudi ? 'bg-emerald-400' : 'bg-amber-400/80'
                                      }`}
                                    />
                                  </div>
                                  <span className="w-10 text-right font-mono text-[11px] text-zinc-400">
                                    {pct}%
                                  </span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-zinc-400">
                    No PM2 projects detected on this host (available when running on the VPS).
                  </p>
                )
              ) : status?.vpsProjects?.topHostProcesses &&
                status.vpsProjects.topHostProcesses.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                        <th className="py-2 pr-4">Command</th>
                        <th className="py-2 pr-4">User</th>
                        <th className="py-2 pr-4">PID</th>
                        <th className="py-2 pr-4">CPU</th>
                        <th className="py-2 pr-4">Real RAM (RSS)</th>
                        <th className="py-2 w-40">% of VPS RAM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {status.vpsProjects.topHostProcesses.map((proc) => (
                        <tr key={proc.pid} className="text-zinc-300">
                          <td className="py-2 pr-4 font-mono text-white">{proc.command}</td>
                          <td className="py-2 pr-4 text-zinc-400">{proc.user}</td>
                          <td className="py-2 pr-4 font-mono text-zinc-400">{proc.pid}</td>
                          <td className="py-2 pr-4 text-zinc-400">{proc.cpuPercent}%</td>
                          <td className="py-2 pr-4 font-mono text-white">
                            {formatBytes(proc.memoryBytes)}
                          </td>
                          <td className="py-2">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                                <div
                                  style={{ width: `${Math.min(100, Math.max(2, proc.memPercent * 4))}%` }}
                                  className="h-full rounded-full bg-sky-400"
                                />
                              </div>
                              <span className="w-10 text-right font-mono text-[11px] text-zinc-400">
                                {proc.memPercent}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">No host process metrics available.</p>
              )}
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Flexible Live Log Viewer */}
      <AnimatePresence initial={false}>
        {sections.logs && (
          <motion.div
            key="panel-logs"
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_INTERACTIVE}
          >
            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <Terminal className="h-4 w-4 text-zinc-400" />
                  <h2 className="text-sm font-semibold text-white mr-1">Live Logs</h2>

                  <SharedTabGroup
                    layoutId="sys-service-tabs"
                    value={service}
                    onChange={setService}
                    options={[
                      { value: 'kudi-api', label: 'kudi-api' },
                      { value: 'kudi-worker', label: 'kudi-worker' },
                    ]}
                  />

                  <SharedTabGroup
                    layoutId="sys-stream-tabs"
                    value={stream}
                    onChange={setStream}
                    options={[
                      {
                        value: 'out',
                        label: 'stdout',
                        activeClassName: 'bg-emerald-500/25 border border-emerald-400/30',
                      },
                      {
                        value: 'error',
                        label: 'stderr',
                        activeClassName: 'bg-rose-500/25 border border-rose-400/30',
                      },
                    ]}
                  />

                  <SharedTabGroup
                    layoutId="sys-level-tabs"
                    value={logLevel}
                    onChange={setLogLevel}
                    options={[
                      { value: 'all', label: 'All' },
                      { value: 'warn', label: 'Warns', activeClassName: 'bg-amber-500/25' },
                      { value: 'error', label: 'Errors', activeClassName: 'bg-rose-500/25' },
                    ]}
                  />

                  <select
                    value={lineLimit}
                    onChange={(e) => setLineLimit(Number(e.target.value))}
                    className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
                  >
                    <option value={100}>100 lines</option>
                    <option value={200}>200 lines</option>
                    <option value={500}>500 lines</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-48">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter log lines…"
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] text-zinc-300">
                    <span>Auto-scroll</span>
                    <ToggleSwitch
                      checked={autoScroll}
                      onChange={setAutoScroll}
                      label="Toggle log auto-scroll"
                    />
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] text-zinc-300">
                    <span>Wrap</span>
                    <ToggleSwitch
                      checked={wrapLines}
                      onChange={setWrapLines}
                      label="Toggle log line wrapping"
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setExpandedLogs((prev) => !prev)}
                    title={expandedLogs ? 'Collapse log viewer' : 'Expand log viewer'}
                  >
                    {expandedLogs ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleDownloadLogs}
                    disabled={!logs?.lines?.length}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" />
                    .log
                  </Button>
                  <MorphActionButton
                    variant="secondary"
                    label="Copy"
                    successLabel="Copied"
                    retryLabel="Retry"
                    icon={<Copy className="h-3.5 w-3.5" />}
                    onAction={handleCopyLogs}
                  />
                </div>
              </div>

              {logsError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {logsError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                <span className="font-mono">{logs?.fileName || `${service}-${stream}.log`}</span>
                <span>
                  {logs
                    ? `${logs.lineCount} lines · ${formatBytes(logs.fileSizeBytes)} · Updated ${formatTimestamp(logs.updatedAt)}`
                    : 'Loading…'}
                </span>
              </div>

              <div
                ref={logContainerRef}
                className={`${
                  expandedLogs ? 'h-[720px]' : 'h-[460px]'
                } overflow-auto rounded-xl border border-white/10 bg-[#090b0f] p-4 font-mono text-xs leading-5 text-zinc-300 transition-[height] duration-200`}
              >
                {logs?.lines && logs.lines.length > 0 ? (
                  logs.lines.map((line, idx) => {
                    const lower = line.toLowerCase();
                    const tone =
                      stream === 'error' || lower.includes('error') || lower.includes('failed')
                        ? 'text-rose-300'
                        : lower.includes('warn')
                          ? 'text-amber-300'
                          : 'text-zinc-300';
                    return (
                      <div
                        key={idx}
                        className={`${
                          wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                        } ${tone}`}
                      >
                        {line}
                      </div>
                    );
                  })
                ) : (
                  <div className="flex h-full items-center justify-center text-zinc-500">
                    {logs && !logs.exists
                      ? `Log file ${logs.fileName} not found yet.`
                      : 'No matching log lines.'}
                  </div>
                )}
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </PageReveal>
  );
}
