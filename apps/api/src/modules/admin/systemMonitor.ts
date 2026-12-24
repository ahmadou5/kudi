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
  restarts: number;
  cpuPercent: number;
  memoryBytes: number;
}

async function getKudiPm2Processes(): Promise<{ available: boolean; processes: Pm2ProcessSnapshot[] }> {
  try {
    const { stdout } = await execFileAsync('pm2', ['jlist'], {
      timeout: 3500,
      maxBuffer: 2 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout);
    if (!Array.isArray(parsed)) {
      return { available: false, processes: [] };
    }

    const now = Date.now();
    const processes: Pm2ProcessSnapshot[] = parsed
      .filter((proc: any) => typeof proc?.name === 'string' && ALLOWED_PM2_PROCESSES.has(proc.name))
      .map((proc: any) => {
        const pmUptime = typeof proc?.pm2_env?.pm_uptime === 'number' ? proc.pm2_env.pm_uptime : null;
        const status = String(proc?.pm2_env?.status || 'unknown');
        return {
          name: proc.name,
          pmId: typeof proc?.pm_id === 'number' ? proc.pm_id : null,
          status,
          pid: typeof proc?.pid === 'number' && proc.pid > 0 ? proc.pid : null,
          uptimeMs: pmUptime && status === 'online' ? Math.max(0, now - pmUptime) : null,
          restarts: typeof proc?.pm2_env?.restart_time === 'number' ? proc.pm2_env.restart_time : 0,
          cpuPercent: typeof proc?.monit?.cpu === 'number' ? proc.monit.cpu : 0,
          memoryBytes: typeof proc?.monit?.memory === 'number' ? proc.monit.memory : 0,
        };
      });

    return { available: true, processes };
  } catch {
    return { available: false, processes: [] };
  }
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

async function readTailLines(
  filePath: string,
  maxLines: number,
  search?: string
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

    // Drop the first potentially truncated line if we started mid-file
    if (startOffset > 0 && rawLines.length > 1) {
      rawLines = rawLines.slice(1);
    }

    // Remove trailing empty line from final newline
    if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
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

    // 3. Worker heartbeats from Postgres
    let heartbeats: Array<{
      id: string;
      role: string;
      hostname: string | null;
      pid: number | null;
      updatedAt: string;
      ageSeconds: number;
      healthy: boolean;
    }> = [];
    try {
      const rows = await prisma.workerHeartbeat.findMany({
        orderBy: { lastSeen: 'desc' },
        take: 10,
      });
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
    } catch {
      heartbeats = [];
    }

    // 4. PM2 (Kudi processes only) + disk + host metrics
    const [pm2Info, disk] = await Promise.all([getKudiPm2Processes(), getRootDiskUsage()]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const procMem = process.memoryUsage();
    const loadAvg = os.loadavg();

    return reply.send({
      success: true,
      timestamp: new Date().toISOString(),
      api: {
        status: 'online',
        pid: process.pid,
        nodeVersion: process.version,
        nodeEnv: process.env.NODE_ENV || 'development',
        hostname: os.hostname(),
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
      pm2: pm2Info,
      heartbeats,
    });
  };

  const getSystemLogs = async (request: FastifyRequest, reply: FastifyReply) => {
    const query = (request.query || {}) as {
      service?: string;
      stream?: string;
      lines?: string;
      search?: string;
    };

    const service: LogService = query.service === 'kudi-worker' ? 'kudi-worker' : 'kudi-api';
    const stream: LogStream = query.stream === 'error' ? 'error' : 'out';
    const parsedLines = Number(query.lines);
    const linesCount = Number.isFinite(parsedLines)
      ? Math.min(500, Math.max(10, Math.floor(parsedLines)))
      : 150;

    const pm2LogDir = process.env.PM2_LOG_DIR?.trim() || path.join(os.homedir(), '.pm2', 'logs');
    const fileName = LOG_FILE_ALLOWLIST[service][stream];
    const filePath = path.join(pm2LogDir, fileName);

    const result = await readTailLines(filePath, linesCount, query.search);

    return reply.send({
      success: true,
      service,
      stream,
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

