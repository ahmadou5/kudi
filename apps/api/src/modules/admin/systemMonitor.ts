import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../../lib/prisma';

const execFileAsync = promisify(execFile);

const ALLOWED_PM2_PROCESSES = new Set(['kudi-api', 'kudi-worker']);
const MAX_LOG_READ_BYTES = 256 * 1024;

type LogService = 'kudi-api' | 'kudi-worker';
type LogStream = 'out' | 'error';

const LOG_FILE_ALLOWLIST: Record<LogService, Record<LogStream, string>> = {
  'kudi-api': {
    out: 'kudi-api-out.log',
    error: 'kudi-api-error.log',
  },
  'kudi-worker': {
    out: 'kudi-worker-out.log',
    error: 'kudi-worker-error.log',
  },
};

export interface Pm2ProcessSnapshot {
  name: string;
  pmId: number | null;
  status: string;
  pid: number | null;
  uptimeMs: number | null;
  startedAt: string | null;
  restarts: number;
  cpuPercent: number;
  memoryBytes: number;
  isKudi: boolean;
}

export interface HostProcessSnapshot {
  pid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  memoryBytes: number;
  command: string;
}

export interface DeploymentRecord {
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

async function getPm2Processes(): Promise<{
  available: boolean;
  kudiProcesses: Pm2ProcessSnapshot[];
  allProcesses: Pm2ProcessSnapshot[];
}> {
  try {
    const { stdout } = await execFileAsync('pm2', ['jlist'], {
      timeout: 3500,
      maxBuffer: 4 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout);
    if (!Array.isArray(parsed)) {
      return { available: false, kudiProcesses: [], allProcesses: [] };
    }

    const now = Date.now();
    const allProcesses: Pm2ProcessSnapshot[] = parsed
      .filter((proc: any) => typeof proc?.name === 'string')
      .map((proc: any) => {
        const pmUptime = typeof proc?.pm2_env?.pm_uptime === 'number' ? proc.pm2_env.pm_uptime : null;
        const status = String(proc?.pm2_env?.status || 'unknown');
        return {
          name: proc.name,
          pmId: typeof proc?.pm_id === 'number' ? proc.pm_id : null,
          status,
          pid: typeof proc?.pid === 'number' && proc.pid > 0 ? proc.pid : null,
          uptimeMs: pmUptime && status === 'online' ? Math.max(0, now - pmUptime) : null,
          startedAt: pmUptime ? new Date(pmUptime).toISOString() : null,
          restarts: typeof proc?.pm2_env?.restart_time === 'number' ? proc.pm2_env.restart_time : 0,
          cpuPercent: typeof proc?.monit?.cpu === 'number' ? proc.monit.cpu : 0,
          memoryBytes: typeof proc?.monit?.memory === 'number' ? proc.monit.memory : 0,
          isKudi: ALLOWED_PM2_PROCESSES.has(proc.name),
        };
      })
      .sort((a, b) => b.memoryBytes - a.memoryBytes);

    const kudiProcesses = allProcesses.filter((p) => p.isKudi);

    return { available: true, kudiProcesses, allProcesses };
  } catch {
    return { available: false, kudiProcesses: [], allProcesses: [] };
  }
}

async function getTopHostProcesses(): Promise<HostProcessSnapshot[]> {
  try {
    const { stdout } = await execFileAsync(
      'ps',
      ['-eo', 'pid,user,%cpu,%mem,rss,comm', '--sort=-rss'],
      { timeout: 2500, maxBuffer: 1024 * 1024 }
    );
    const lines = stdout.trim().split('\n').slice(1, 16);
    const results: HostProcessSnapshot[] = [];
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 6) continue;
      const pid = Number(parts[0]);
      const user = parts[1];
      const cpuPercent = Number(parts[2]);
      const memPercent = Number(parts[3]);
      const rssKb = Number(parts[4]);
      const command = parts.slice(5).join(' ');
      if (!Number.isFinite(pid) || !Number.isFinite(rssKb)) continue;
      results.push({
        pid,
        user,
        cpuPercent: Number.isFinite(cpuPercent) ? cpuPercent : 0,
        memPercent: Number.isFinite(memPercent) ? memPercent : 0,
        memoryBytes: rssKb * 1024,
        command,
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function resolveMonorepoRoot(): Promise<string> {
  let dir = process.cwd();
  for (let i = 0; i < 5; i += 1) {
    const hasWorkspace = await fs
      .stat(path.join(dir, 'pnpm-workspace.yaml'))
      .then(() => true)
      .catch(() => false);
    if (hasWorkspace) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

async function getRootDiskUsage(): Promise<{
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  usedPercent: number;
} | null> {
  try {
    const { stdout } = await execFileAsync('df', ['-k', '/'], { timeout: 2000 });
    const lines = stdout.trim().split('\n');
    if (lines.length < 2) return null;
    const parts = lines[lines.length - 1].trim().split(/\s+/);
    if (parts.length < 5) return null;
    const totalKb = Number(parts[1]);
    const usedKb = Number(parts[2]);
    const availKb = Number(parts[3]);
    if (!Number.isFinite(totalKb) || totalKb <= 0) return null;
    return {
      totalBytes: totalKb * 1024,
      usedBytes: usedKb * 1024,
      availableBytes: availKb * 1024,
      usedPercent: Math.round((usedKb / totalKb) * 1000) / 10,
    };
  } catch {
    return null;
  }
}

async function getStatInfo(filePath: string): Promise<{ mtime: string; sizeBytes: number } | null> {
  try {
    const st = await fs.stat(filePath);
    return { mtime: st.mtime.toISOString(), sizeBytes: st.size };
  } catch {
    return null;
  }
}

async function getDeploymentMetadata(): Promise<{
  current: DeploymentRecord | null;
  history: DeploymentRecord[];
  artifacts: {
    apiBuiltAt: string | null;
    apiBundleBytes: number | null;
    workerBuiltAt: string | null;
    workerBundleBytes: number | null;
  };
}> {
  const rootDir = await resolveMonorepoRoot();
  const metaPath = path.join(rootDir, '.deploy-meta.json');
  const historyPath = path.join(rootDir, '.deploy-history.json');

  const [apiStat, workerStat] = await Promise.all([
    getStatInfo(path.join(rootDir, 'apps/api/dist/server.js')),
    getStatInfo(path.join(rootDir, 'apps/worker/dist/index.js')),
  ]);

  let current: DeploymentRecord | null = null;
  let history: DeploymentRecord[] = [];

  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      current = parsed as DeploymentRecord;
    }
  } catch {
    // Fallback to git info if available
    try {
      const [{ stdout: shaOut }, { stdout: branchOut }, { stdout: msgOut }, { stdout: authorOut }] =
        await Promise.all([
          execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, timeout: 1500 }),
          execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: rootDir, timeout: 1500 }),
          execFileAsync('git', ['log', '-1', '--pretty=%s'], { cwd: rootDir, timeout: 1500 }),
          execFileAsync('git', ['log', '-1', '--pretty=%an'], { cwd: rootDir, timeout: 1500 }),
        ]);
      const sha = shaOut.trim();
      current = {
        commitSha: sha,
        shortSha: sha.slice(0, 7),
        branch: branchOut.trim(),
        author: authorOut.trim(),
        message: msgOut.trim().slice(0, 140),
        source: 'git-local',
        runUrl: null,
        deployedAt: apiStat?.mtime || new Date(Date.now() - process.uptime() * 1000).toISOString(),
        durationSeconds: null,
        nodeVersion: process.version,
      };
    } catch {
      if (apiStat) {
        current = {
          commitSha: '',
          shortSha: 'build',
          branch: 'main',
          author: os.userInfo().username || 'devuser',
          message: 'Artifact deployed to VPS',
          source: 'artifact',
          runUrl: null,
          deployedAt: apiStat.mtime,
          durationSeconds: null,
          nodeVersion: process.version,
        };
      }
    }
  }

  try {
    const rawHist = await fs.readFile(historyPath, 'utf8');
    const parsedHist = JSON.parse(rawHist);
    if (Array.isArray(parsedHist)) {
      history = parsedHist.slice(0, 20);
    }
  } catch {
    if (current) history = [current];
  }

  return {
    current,
    history,
    artifacts: {
      apiBuiltAt: apiStat?.mtime ?? null,
      apiBundleBytes: apiStat?.sizeBytes ?? null,
      workerBuiltAt: workerStat?.mtime ?? null,
      workerBundleBytes: workerStat?.sizeBytes ?? null,
    },
  };
}

async function readTailLines(
  filePath: string,
  maxLines: number,
  search?: string,
  level?: string
): Promise<{ exists: boolean; fileSizeBytes: number; updatedAt: string | null; lines: string[] }> {
  let handle: fs.FileHandle | null = null;
  try {
    const stat = await fs.stat(filePath);
    const readSize = Math.min(stat.size, MAX_LOG_READ_BYTES);
    const startOffset = Math.max(0, stat.size - readSize);

    handle = await fs.open(filePath, 'r');
    const buffer = Buffer.alloc(readSize);
    if (readSize > 0) {
      await handle.read(buffer, 0, readSize, startOffset);
    }

    let rawLines = buffer
      .toString('utf8')
      .replace(/\r\n/g, '\n')
      .split('\n');

    if (startOffset > 0 && rawLines.length > 1) {
      rawLines = rawLines.slice(1);
    }

    if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }

    if (level === 'error') {
      rawLines = rawLines.filter((line) => {
        const l = line.toLowerCase();
        return l.includes('error') || l.includes('failed') || l.includes('exception') || l.includes('fatal');
      });
    } else if (level === 'warn') {
      rawLines = rawLines.filter((line) => {
        const l = line.toLowerCase();
        return l.includes('warn') || l.includes('timeout') || l.includes('retry');
      });
    }

    const query = search?.trim().toLowerCase();
    if (query) {
      rawLines = rawLines.filter((line) => line.toLowerCase().includes(query));
    }

    return {
      exists: true,
      fileSizeBytes: stat.size,
      updatedAt: stat.mtime.toISOString(),
      lines: rawLines.slice(-maxLines),
    };
  } catch (err: any) {
    if (err?.code === 'ENOENT') {
      return { exists: false, fileSizeBytes: 0, updatedAt: null, lines: [] };
    }
    throw err;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

export function createSystemMonitorHandlers(server: FastifyInstance) {
  const getSystemStatus = async (_request: FastifyRequest, reply: FastifyReply) => {
    // 1. Database ping
    let dbHealthy = false;
    let dbLatencyMs: number | null = null;
    try {
      const t0 = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - t0;
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }

    // 2. Redis ping (if attached)
    let redisHealthy = false;
    let redisLatencyMs: number | null = null;
    const redisClient = (server as any).redis;
    if (redisClient && typeof redisClient.ping === 'function') {
      try {
        const t0 = Date.now();
        await redisClient.ping();
        redisLatencyMs = Date.now() - t0;
        redisHealthy = true;
      } catch {
        redisHealthy = false;
      }
    }

    // 3. Worker heartbeats + DB pulse counts
    let heartbeats: Array<{
      id: string;
      role: string;
      hostname: string | null;
      pid: number | null;
      updatedAt: string;
      ageSeconds: number;
      healthy: boolean;
    }> = [];

    let dbPulse: {
      usersCount: number;
      deposits24h: number;
      payouts24h: number;
      conversions24h: number;
      openAlerts: number;
    } | null = null;

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    try {
      const [rows, usersCount, deposits24h, payouts24h, conversions24h, openAlerts] =
        await Promise.all([
          prisma.workerHeartbeat.findMany({
            orderBy: { lastSeen: 'desc' },
            take: 12,
          }),
          prisma.user.count(),
          prisma.deposit.count({ where: { createdAt: { gte: since24h } } }),
          prisma.spendTransaction.count({ where: { createdAt: { gte: since24h } } }),
          prisma.ledgerEntry.count({ where: { type: 'FX_CONVERT', createdAt: { gte: since24h } } }),
          prisma.operatorAlert.count({ where: { status: 'OPEN' } }),
        ]);

      const now = Date.now();
      heartbeats = rows.map((row) => {
        const ageSeconds = Math.max(0, Math.round((now - row.lastSeen.getTime()) / 1000));
        return {
          id: row.id,
          role: row.role,
          hostname: row.hostname ?? null,
          pid: row.pid ?? null,
          updatedAt: row.lastSeen.toISOString(),
          ageSeconds,
          healthy: ageSeconds < 180,
        };
      });

      dbPulse = {
        usersCount,
        deposits24h,
        payouts24h,
        conversions24h,
        openAlerts,
      };
    } catch {
      heartbeats = [];
    }

    // 4. PM2 (Kudi + all VPS projects) + top host processes + disk + deployment metadata
    const [pm2Info, topHostProcesses, disk, deployment] = await Promise.all([
      getPm2Processes(),
      getTopHostProcesses(),
      getRootDiskUsage(),
      getDeploymentMetadata(),
    ]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const procMem = process.memoryUsage();
    const loadAvg = os.loadavg();
    const apiStartedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();

    return reply.send({
      success: true,
      timestamp: new Date().toISOString(),
      api: {
        status: 'online',
        pid: process.pid,
        nodeVersion: process.version,
        nodeEnv: process.env.NODE_ENV || 'development',
        hostname: os.hostname(),
        port: process.env.PORT || '4000',
        apiBaseUrl: process.env.API_BASE_URL || null,
        activePaymentProvider: process.env.ACTIVE_PAYMENT_PROVIDER || 'BACHS',
        redisEnabled: process.env.ENABLE_REDIS === 'true',
        startedAt: apiStartedAt,
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssBytes: procMem.rss,
        memoryHeapUsedBytes: procMem.heapUsed,
        memoryHeapTotalBytes: procMem.heapTotal,
      },
      dependencies: {
        database: { healthy: dbHealthy, latencyMs: dbLatencyMs },
        redis: { healthy: redisHealthy, latencyMs: redisLatencyMs },
      },
      host: {
        platform: os.platform(),
        arch: os.arch(),
        cpuCount: os.cpus().length,
        loadAvg1m: Math.round(loadAvg[0] * 100) / 100,
        loadAvg5m: Math.round(loadAvg[1] * 100) / 100,
        loadAvg15m: Math.round(loadAvg[2] * 100) / 100,
        uptimeSeconds: Math.round(os.uptime()),
        memoryTotalBytes: totalMem,
        memoryUsedBytes: usedMem,
        memoryFreeBytes: freeMem,
        memoryUsedPercent: Math.round((usedMem / totalMem) * 1000) / 10,
        disk,
      },
      deployment,
      dbPulse,
      pm2: {
        available: pm2Info.available,
        processes: pm2Info.kudiProcesses,
      },
      vpsProjects: {
        available: pm2Info.available,
        processes: pm2Info.allProcesses,
        topHostProcesses,
      },
      heartbeats,
    });
  };

  const getSystemLogs = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as {
      service?: string;
      stream?: string;
      lines?: string;
      search?: string;
      level?: string;
    };

    const service: LogService = query.service === 'kudi-worker' ? 'kudi-worker' : 'kudi-api';
    const stream: LogStream = query.stream === 'error' ? 'error' : 'out';
    const level = query.level === 'error' || query.level === 'warn' ? query.level : 'all';
    const parsedLines = Number(query.lines);
    const linesCount = Number.isFinite(parsedLines)
      ? Math.min(500, Math.max(10, Math.floor(parsedLines)))
      : 150;

    const pm2LogDir = process.env.PM2_LOG_DIR?.trim() || path.join(os.homedir(), '.pm2', 'logs');
    const fileName = LOG_FILE_ALLOWLIST[service][stream];
    const filePath = path.join(pm2LogDir, fileName);

    const result = await readTailLines(filePath, linesCount, query.search, level);

    return reply.send({
      success: true,
      service,
      stream,
      level,
      fileName,
      exists: result.exists,
      fileSizeBytes: result.fileSizeBytes,
      updatedAt: result.updatedAt,
      lineCount: result.lines.length,
      lines: result.lines,
    });
  };

  return { getSystemStatus, getSystemLogs };
}
