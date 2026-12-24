'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem } from '@/components/motion/primitives';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Search,
  Server,
  Terminal,
  XCircle,
} from 'lucide-react';

interface Pm2Process {
  name: string;
  pmId: number | null;
  status: string;
  pid: number | null;
  uptimeMs: number | null;
  restarts: number;
  cpuPercent: number;
  memoryBytes: number;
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

interface SystemStatusResponse {
  success: boolean;
  timestamp: string;
  api: {
    status: string;
    pid: number;
    nodeVersion: string;
    nodeEnv: string;
    hostname: string;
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
  pm2: {
    available: boolean;
    processes: Pm2Process[];
  };
  heartbeats: WorkerHeartbeat[];
}

interface SystemLogsResponse {
  success: boolean;
  service: 'kudi-api' | 'kudi-worker';
  stream: 'out' | 'error';
  fileName: string;
  exists: boolean;
  fileSizeBytes: number;
  updatedAt: string | null;
  lineCount: number;
  lines: string[];
}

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

export default function SystemHealthPage() {
  const [status, setStatus] = useState<SystemStatusResponse | null>(null);
  const [logs, setLogs] = useState<SystemLogsResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [service, setService] = useState<'kudi-api' | 'kudi-worker'>('kudi-api');
  const [stream, setStream] = useState<'out' | 'error'>('out');
  const [lineLimit, setLineLimit] = useState<number>(200);
  const [search, setSearch] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);

  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/system/status', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Failed to load system status (${res.status})`);
      }
      setStatus(data);
      setStatusError(null);
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to fetch server status');
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        service,
        stream,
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
    } catch (err: any) {
      setLogsError(err?.message || 'Unable to fetch server logs');
    }
  }, [service, stream, lineLimit, search]);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchStatus(), fetchLogs()]);
    setLoading(false);
    setRefreshing(false);
  }, [fetchStatus, fetchLogs]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void fetchStatus();
      void fetchLogs();
    }, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchStatus, fetchLogs]);

  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs?.lines, autoScroll]);

  const handleCopyLogs = async () => {
    if (!logs?.lines?.length) return;
    try {
      await navigator.clipboard.writeText(logs.lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const primaryHeartbeat =
    status?.heartbeats?.find((hb) => hb.id === 'kudi-background-worker') ||
    status?.heartbeats?.[0] ||
    null;

  return (
    <PageReveal className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          title="Server Health & Logs"
          subtitle="Live VPS metrics, PM2 processes, worker heartbeats, and real-time log tailing"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setAutoRefresh((prev) => !prev)}
          >
            {autoRefresh ? (
              <>
                <Pause className="mr-1.5 h-3.5 w-3.5" />
                Live (5s)
              </>
            ) : (
              <>
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Paused
              </>
            )}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void refreshAll()}
            disabled={refreshing}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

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
        <StaggerItem>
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
              {status && (
                <Badge variant="success">{status.api.nodeEnv}</Badge>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              {status
                ? `Up ${formatDuration(status.api.uptimeSeconds)} · RSS ${formatBytes(status.api.memoryRssBytes)} · ${status.api.nodeVersion}`
                : 'Waiting for response'}
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Database & Redis
              </span>
              <Database className="h-4 w-4 text-sky-400" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={status?.dependencies.database.healthy ? 'success' : 'destructive'}>
                DB {status?.dependencies.database.healthy ? `${status.dependencies.database.latencyMs}ms` : 'Down'}
              </Badge>
              <Badge variant={status?.dependencies.redis.healthy ? 'success' : 'warning'}>
                Redis {status?.dependencies.redis.healthy ? `${status.dependencies.redis.latencyMs}ms` : 'Offline'}
              </Badge>
            </div>
            <p className="text-xs text-zinc-400">
              {status ? `Host: ${status.api.hostname}` : 'Checking dependencies…'}
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem>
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
                ? `Last beat ${formatDuration(primaryHeartbeat.ageSeconds)} ago (PID ${primaryHeartbeat.pid ?? '—'})`
                : 'Waiting for worker heartbeat'}
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                VPS Resources
              </span>
              <HardDrive className="h-4 w-4 text-amber-400" />
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-xl font-semibold text-white">
                {status ? `${status.host.memoryUsedPercent}% RAM` : '—'}
              </span>
              {status?.host.disk && (
                <span className="text-sm text-zinc-400">
                  {status.host.disk.usedPercent}% Disk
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

      {/* PM2 Processes */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">PM2 Processes</h2>
          </div>
          {status?.timestamp && (
            <span className="text-xs text-zinc-500">
              Updated {new Date(status.timestamp).toLocaleTimeString()}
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
            PM2 process metrics are shown automatically when the API is running under PM2 on the VPS.
          </p>
        )}
      </Card>

      {/* Live Log Viewer */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Terminal className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-white mr-2">Live Logs</h2>

            <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5">
              {(['kudi-api', 'kudi-worker'] as const).map((svc) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => setService(svc)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${service === svc
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                  {svc}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5">
              {(['out', 'error'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStream(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${stream === st
                      ? st === 'error'
                        ? 'bg-rose-500/25 text-rose-200'
                        : 'bg-emerald-500/25 text-emerald-200'
                      : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                  {st === 'out' ? 'stdout' : 'stderr'}
                </button>
              ))}
            </div>

            <select
              value={lineLimit}
              onChange={(e) => setLineLimit(Number(e.target.value))}
              className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              <option value={100}>Last 100 lines</option>
              <option value={200}>Last 200 lines</option>
              <option value={500}>Last 500 lines</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter log lines…"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAutoScroll((prev) => !prev)}
            >
              {autoScroll ? 'Auto-scroll: ON' : 'Auto-scroll: OFF'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleCopyLogs()}>
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>

        {logsError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {logsError}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span className="font-mono">{logs?.fileName || `${service}-${stream}.log`}</span>
          <span>
            {logs
              ? `${logs.lineCount} lines shown · ${formatBytes(logs.fileSizeBytes)} total`
              : 'Loading…'}
          </span>
        </div>

        <div
          ref={logContainerRef}
          className="h-[460px] overflow-auto rounded-xl border border-white/10 bg-[#090b0f] p-4 font-mono text-xs leading-5 text-zinc-300"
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
                <div key={idx} className={`whitespace-pre-wrap break-all ${tone}`}>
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
    </PageReveal>
  );
}
