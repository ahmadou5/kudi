import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

function collectEnvCandidates(): string[] {
  const seen = new Set<string>();
  const candidates: string[] = [];

  const addUpwardFrom = (startDir: string, maxDepth = 5) => {
    let dir = path.resolve(startDir);
    for (let depth = 0; depth <= maxDepth; depth++) {
      const candidate = path.join(dir, '.env');
      if (!seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(candidate);
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  };

  addUpwardFrom(process.cwd());
  if (typeof __dirname === 'string' && __dirname.length > 0) {
    addUpwardFrom(__dirname);
  }

  return candidates;
}

function getDatabaseUrl(): string | undefined {
  const current = process.env.DATABASE_URL;
  if (current && !current.includes('host:5432') && current !== 'postgresql://user:pass@host:5432/dbname') {
    return current;
  }
  try {
    for (const envPath of collectEnvCandidates()) {
      if (fs.existsSync(envPath)) {
        const lines = fs.readFileSync(envPath, 'utf8').split('\n');
        for (const line of lines) {
          const match = line.match(/^DATABASE_URL=["']?(.*?)["']?$/);
          if (match && match[1] && !match[1].includes('host:5432')) {
            process.env.DATABASE_URL = match[1];
            return match[1];
          }
        }
      }
    }
  } catch {
    // Fall back to existing process.env.DATABASE_URL when filesystem lookup fails
  }
  return current;
}

const resolvedUrl = getDatabaseUrl();

export * from '@prisma/client';

export * from './drips';

export const prisma = new PrismaClient(
  resolvedUrl ? { datasources: { db: { url: resolvedUrl } } } : undefined
);
